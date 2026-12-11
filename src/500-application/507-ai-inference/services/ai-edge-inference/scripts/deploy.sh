#!/usr/bin/env bash
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

set -euo pipefail

################################################################################
# AI Edge Inference Service - Deployment Script
################################################################################
#
# DESCRIPTION:
#   Deploys an image already published by the protected GitHub workflow.
#   Optional local builds validate the image without publishing it.
#
# USAGE:
#   ./deploy.sh
#
# ENVIRONMENT VARIABLES:
#   ACR_NAME       - Azure Container Registry name (default: youracr)
#   IMAGE_NAME     - Container image name (default: ai-edge-inference)
#   IMAGE_VERSION  - Image version tag (default: latest)
#   NAMESPACE      - Kubernetes namespace (default: azure-iot-operations)
#
# DEPLOYMENT FLOW:
#   1. Prerequisite validation
#   2. Optional local Docker image build
#   3. Kustomize patch generation
#   4. Kubernetes manifest application
#   5. Deployment verification and health checks
#
# PREREQUISITES:
#   - Docker daemon running for --build-only
#   - kubectl configured with cluster access
#
# EXAMPLES:
#   # Deploy with defaults
#   ./deploy.sh
#
#   # Deploy with custom ACR and version
#   export ACR_NAME=\"myacr\"
#   export IMAGE_VERSION=\"v1.2.3\"
#   ./deploy.sh
#
# NOTES:
#   - Script validates all prerequisites before deployment
#   - Supports both amd64 and arm64 architectures
#   - Automatically creates Kustomize patches
#   - Monitors deployment rollout status
#
################################################################################

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
SERVICES_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
readonly SERVICES_DIR
CHARTS_DIR="$(cd "${SERVICES_DIR}/../charts" && pwd)"
readonly CHARTS_DIR

# Environment configuration with defaults
export ACR_NAME="${ACR_NAME:-youracr}"
export IMAGE_NAME="${IMAGE_NAME:-ai-edge-inference}"
export IMAGE_VERSION="${IMAGE_VERSION:-latest}"
export NAMESPACE="${NAMESPACE:-azure-iot-operations}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log_info() {
  echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
  echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
  echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
  echo -e "${RED}[ERROR]${NC} $1"
}

# Function to check if required tools are installed
check_prerequisites() {
  local mode="${1:-deploy}"

  log_info "Checking prerequisites..."

  local tools
  if [[ "${mode}" == "build" ]]; then
    tools=("docker")
  else
    tools=("kubectl")
  fi
  local missing_tools=()

  for tool in "${tools[@]}"; do
    if ! command -v "${tool}" &>/dev/null; then
      missing_tools+=("$tool")
    fi
  done

  if [[ ${#missing_tools[@]} -ne 0 ]]; then
    log_error "Missing required tools: ${missing_tools[*]}"
    log_error "Please install the missing tools and try again."
    exit 1
  fi

  log_success "All prerequisites are installed"
}

# Function to build the Docker image
build_image() {
  local image_ref="${IMAGE_NAME}:${IMAGE_VERSION}"

  log_info "Building local container image: ${image_ref}"
  if docker build \
    --no-cache \
    -f "${SERVICES_DIR}/ai-edge-inference/Dockerfile" \
    -t "${image_ref}" \
    "${SERVICES_DIR}"; then
    log_success "Container image built successfully"

    docker images "${image_ref}" \
      --format "table {{.Repository}}:{{.Tag}}\t{{.Size}}\t{{.CreatedAt}}"
  else
    log_error "Failed to build container image"
    exit 1
  fi
}

# Function to generate deployment patches
generate_patches() {
  log_info "Generating deployment configuration..."

  if [[ -f "${CHARTS_DIR}/gen-patch.sh" ]]; then
    (cd "${CHARTS_DIR}" && ./gen-patch.sh)
    log_success "Deployment patches generated"
  else
    log_warning "gen-patch.sh not found, using static configuration"
  fi
}

# Function to apply Kubernetes manifests
apply_manifests() {
  log_info "Applying Kubernetes manifests..."

  # Check if cluster is accessible
  if ! kubectl cluster-info &>/dev/null; then
    log_error "Cannot access Kubernetes cluster. Please check your kubeconfig."
    exit 1
  fi

  # Apply manifests using kustomize
  if kubectl apply -k "${CHARTS_DIR}/"; then
    log_success "Kubernetes manifests applied successfully"
  else
    log_error "Failed to apply Kubernetes manifests"
    exit 1
  fi
}

# Function to restart pods to pick up new image
restart_pods() {
  log_info "Restarting component pods to pick up new image..."

  kubectl delete pod -l app="$IMAGE_NAME" --namespace="$NAMESPACE" --ignore-not-found=true

  log_success "Pods restarted"
}

# Function to wait for deployment rollout
wait_for_rollout() {
  log_info "Waiting for deployment rollout to complete..."

  if kubectl rollout status deployment/"$IMAGE_NAME" --namespace="$NAMESPACE" --timeout=300s; then
    log_success "Deployment rollout completed successfully"
  else
    log_error "Deployment rollout failed or timed out"
    exit 1
  fi
}

# Function to verify deployment
verify_deployment() {
  log_info "Verifying deployment..."

  # Check if pods are running
  local ready_pods
  ready_pods=$(kubectl get pods -l app="$IMAGE_NAME" --namespace="$NAMESPACE" -o jsonpath='{.items[?(@.status.phase=="Running")].metadata.name}' | wc -w)

  if [[ "${ready_pods}" -gt 0 ]]; then
    log_success "Deployment verified: $ready_pods pod(s) running"

    # Show pod status
    kubectl get pods -l app="$IMAGE_NAME" --namespace="$NAMESPACE"

    # Show service endpoints
    log_info "Service endpoints:"
    kubectl get services -l app="$IMAGE_NAME" --namespace="$NAMESPACE"

  else
    log_error "No pods are running. Deployment may have failed."

    # Show pod logs for debugging
    log_info "Recent pod logs:"
    kubectl logs -l app="$IMAGE_NAME" --namespace="$NAMESPACE" --tail=20

    exit 1
  fi
}

# Function to show usage
show_usage() {
  echo "Usage: $0 [OPTIONS]"
  echo ""
  echo "Options:"
  echo "  --build-only     Build the local container image only; never publish it"
  echo "  --skip-restart   Don't restart pods after deployment"
  echo "  --help          Show this help message"
  echo ""
  echo "Environment Variables:"
  echo "  ACR_NAME         Azure Container Registry name (default: acrmodules01)"
  echo "  IMAGE_NAME       Docker image name (default: ai-edge-inference)"
  echo "  IMAGE_VERSION    Docker image version (default: latest)"
  echo "  NAMESPACE        Kubernetes namespace (default: azure-iot-operations)"
}

# Main deployment flow
main() {
  local build_only=false
  local skip_restart=false

  # Parse command line arguments
  while [[ $# -gt 0 ]]; do
    case $1 in
      --build-only)
        build_only=true
        shift
        ;;
      --skip-restart)
        skip_restart=true
        shift
        ;;
      --help)
        show_usage
        exit 0
        ;;
      *)
        log_error "Unknown option: $1"
        show_usage
        exit 1
        ;;
    esac
  done

  log_info "Starting AI Edge Inference Service deployment"
  log_info "ACR: $ACR_NAME | Image: $IMAGE_NAME:$IMAGE_VERSION | Namespace: $NAMESPACE"

  if [[ "${build_only}" == "true" ]]; then
    check_prerequisites "build"
    build_image
    log_success "Local container image build completed; no image was published"
    return 0
  fi

  check_prerequisites "deploy"
  generate_patches
  apply_manifests

  if [[ "${skip_restart}" == "false" ]]; then
    restart_pods
  fi

  wait_for_rollout
  verify_deployment

  log_success "AI Edge Inference Service deployment completed successfully!"

  echo ""
  log_info "You can check the service status with:"
  echo "  kubectl get pods -l app=\"$IMAGE_NAME\" -n \"$NAMESPACE\""
  echo "  kubectl logs -l app=\"$IMAGE_NAME\" -n \"$NAMESPACE\""
  echo ""
  log_info "Access the service endpoints:"
  echo "  Health: kubectl port-forward svc/\"$IMAGE_NAME\" 8081:8081 -n \"$NAMESPACE\""
}

# Run main function with all arguments
main "$@"
