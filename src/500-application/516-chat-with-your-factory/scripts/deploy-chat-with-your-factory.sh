#!/usr/bin/env bash
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

# Deploy Chat With Factory
#
# Builds locally for validation or deploys an image published by the protected
# GitHub workflow. Registry publication is never performed by this script.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
readonly COMPONENT_ROOT="${SCRIPT_DIR}/.."
readonly SERVICE_DIR="${COMPONENT_ROOT}/services/chat-with-your-factory"
readonly CHART_DIR="${COMPONENT_ROOT}/charts/chat-with-your-factory"
readonly DEFAULT_IMAGE_NAME="chat-with-your-factory"
readonly DEFAULT_IMAGE_VERSION="latest"
readonly DEFAULT_NAMESPACE="default"

required_vars=(
  "ACR_NAME"
)

IMAGE_NAME="${IMAGE_NAME:-${DEFAULT_IMAGE_NAME}}"
IMAGE_VERSION="${IMAGE_VERSION:-${DEFAULT_IMAGE_VERSION}}"
NAMESPACE="${NAMESPACE:-${DEFAULT_NAMESPACE}}"
SPEECH_PROVIDER="${SPEECH_PROVIDER:-azure}"
HELM_RELEASE="${HELM_RELEASE:-chat-with-your-factory}"
AGENT_BACKEND="${AGENT_BACKEND:-foundry}"
FOUNDRY_AGENT_ID="${FOUNDRY_AGENT_ID:-}"
FABRIC_WORKSPACE_ID="${FABRIC_WORKSPACE_ID:-}"
FABRIC_LAKEHOUSE_ID="${FABRIC_LAKEHOUSE_ID:-}"
FABRIC_SQL_ENDPOINT="${FABRIC_SQL_ENDPOINT:-}"
FABRIC_LAKEHOUSE_DATABASE="${FABRIC_LAKEHOUSE_DATABASE:-}"

usage() {
  cat <<EOF
Usage: $0 [--build-only | --uninstall]

Deploy a protected Chat With Factory image to a Kubernetes cluster via Helm.

Options:
  --build-only/-b  Build the local image without publishing it
  --uninstall/-u   Remove the deployment
  -h, --help       Show this help message

Required environment variables:
  ACR_NAME        Azure Container Registry containing the protected image

Optional environment variables:
  IMAGE_NAME       Docker image name (default: ${DEFAULT_IMAGE_NAME})
  IMAGE_VERSION    Docker image version (default: ${DEFAULT_IMAGE_VERSION})
  NAMESPACE        Kubernetes namespace (default: ${DEFAULT_NAMESPACE})
  SPEECH_PROVIDER  Speech provider for client build (default: azure)
  HELM_RELEASE     Helm release name (default: chat-with-your-factory)

  Factory ontology tool (foundry backend) - read at service runtime:
  FABRIC_WORKSPACE_ID       Fabric workspace id (host discovery via Fabric REST)
  FABRIC_LAKEHOUSE_ID       Fabric lakehouse id (host discovery via Fabric REST)
  FABRIC_SQL_ENDPOINT       Explicit lakehouse SQL host (overrides discovery)
  FABRIC_LAKEHOUSE_DATABASE Lakehouse SQL database (default: RoboticsOntologyLH)

Example:
  export ACR_NAME="myacr"
  $0
EOF
}

check_prerequisites() {
  local mode="${1:-deploy}"

  echo "Checking prerequisites..."

  local -a required_tools
  if [[ "${mode}" == "build" ]]; then
    required_tools=(docker)
  else
    for var in "${required_vars[@]}"; do
      if [[ -z "${!var:-}" ]]; then
        echo "ERROR: Required environment variable ${var} is not set"
        usage
        exit 1
      fi
    done

    required_tools=(helm)
  fi
  for tool in "${required_tools[@]}"; do
    if ! command -v "${tool}" &>/dev/null; then
      echo "ERROR: ${tool} is required but not installed"
      exit 1
    fi
  done

  echo "All prerequisites met."
}

build_local_image() {
  local local_image="${IMAGE_NAME}:${IMAGE_VERSION}"
  echo "Building local image ${local_image}..."
  docker build \
    --build-arg "SPEECH_PROVIDER=${SPEECH_PROVIDER}" \
    -t "${local_image}" \
    "${SERVICE_DIR}"

  echo "Local image built successfully; it was not published."
}

# Provision the Foundry agent when targeting the foundry backend and no agent id
# was supplied. Captures the resolved id so it flows into the Helm release.
provision_agent() {
  if [[ "${AGENT_BACKEND}" != "foundry" ]]; then
    return 0
  fi

  if [[ -n "${FOUNDRY_AGENT_ID}" ]]; then
    echo "Using provided FOUNDRY_AGENT_ID; skipping provisioning."
    return 0
  fi

  echo "Provisioning Foundry agent..."
  (cd "${SERVICE_DIR}" && npm run build:server)
  FOUNDRY_AGENT_ID="$(node "${SERVICE_DIR}/dist/provisioning/provisionAgent.js")"
  echo "Resolved FOUNDRY_AGENT_ID=${FOUNDRY_AGENT_ID}"
}

deploy() {
  local acr_login_server
  acr_login_server="${ACR_NAME}.azurecr.io"

  echo "Deploying ${HELM_RELEASE} to namespace ${NAMESPACE}..."
  helm upgrade --install "${HELM_RELEASE}" "${CHART_DIR}" \
    --namespace "${NAMESPACE}" \
    --create-namespace \
    --set "image.repository=${acr_login_server}/${IMAGE_NAME}" \
    --set "image.tag=${IMAGE_VERSION}" \
    ${FOUNDRY_AGENT_ID:+--set "env.FOUNDRY_AGENT_ID=${FOUNDRY_AGENT_ID}"} \
    ${FABRIC_WORKSPACE_ID:+--set "env.FABRIC_WORKSPACE_ID=${FABRIC_WORKSPACE_ID}"} \
    ${FABRIC_LAKEHOUSE_ID:+--set "env.FABRIC_LAKEHOUSE_ID=${FABRIC_LAKEHOUSE_ID}"} \
    ${FABRIC_SQL_ENDPOINT:+--set "env.FABRIC_SQL_ENDPOINT=${FABRIC_SQL_ENDPOINT}"} \
    ${FABRIC_LAKEHOUSE_DATABASE:+--set "env.FABRIC_LAKEHOUSE_DATABASE=${FABRIC_LAKEHOUSE_DATABASE}"} \
    --wait \
    --timeout 300s

  echo "Deployment complete."
}

uninstall() {
  echo "Uninstalling ${HELM_RELEASE} from namespace ${NAMESPACE}..."
  helm uninstall "${HELM_RELEASE}" --namespace "${NAMESPACE}" || true
  echo "Uninstall complete."
}

main() {
  if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
    usage
    exit 0
  fi

  if [[ "${1:-}" == "--build-only" || "${1:-}" == "-b" ]]; then
    check_prerequisites "build"
    build_local_image
    exit 0
  fi

  if [[ "${1:-}" == "--uninstall" || "${1:-}" == "-u" ]]; then
    uninstall
    exit 0
  fi

  if [[ $# -gt 0 ]]; then
    echo "ERROR: Unknown option: $1" >&2
    usage
    exit 1
  fi

  check_prerequisites "deploy"
  provision_agent
  deploy
}

main "$@"
