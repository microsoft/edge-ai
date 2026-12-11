#!/usr/bin/env bash
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

# Build Leak Detection Images
# Builds the leak-detection pipeline images locally without publishing them.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
readonly REPO_ROOT
IMAGE_TAG="latest"

usage() {
  cat <<EOF
Usage: $(basename "$0") [OPTIONS]

Build the leak-detection pipeline container images for local validation.
This script never signs or publishes images.

Options:
  --tag TAG   Local image tag (default: latest)
  -h, --help  Show this help message
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --tag)
        [[ -n "${2:-}" && "${2}" != --* ]] || {
          echo "ERROR: --tag requires a value" >&2
          usage
          exit 1
        }
        IMAGE_TAG="$2"
        shift 2
        ;;
      -h | --help)
        usage
        exit 0
        ;;
      *)
        echo "ERROR: Unknown option: $1" >&2
        usage
        exit 1
        ;;
    esac
  done
}

readonly -a COMPONENTS=(
  "ai-edge-inference|\
src/500-application/507-ai-inference/\
services/ai-edge-inference/Dockerfile.acr|\
src/500-application/507-ai-inference/\
services/ai-edge-inference"
  "sse-server|\
src/500-application/509-sse-connector/\
services/sse-server/Dockerfile|\
src/500-application/509-sse-connector/\
services/sse-server"
  "media-capture-service|\
src/500-application/503-media-capture-service/\
services/media-capture-service/Dockerfile|\
src/500-application/503-media-capture-service/\
services/media-capture-service"
)

build_images() {
  local build_count=0
  local fail_count=0
  local entry
  local img_name
  local dockerfile
  local context
  local dockerfile_path
  local context_path

  command -v docker &>/dev/null || {
    echo "ERROR: docker is required" >&2
    exit 1
  }

  for entry in "${COMPONENTS[@]}"; do
    IFS='|' read -r img_name dockerfile context <<<"${entry}"
    dockerfile_path="${REPO_ROOT}/${dockerfile}"
    context_path="${REPO_ROOT}/${context}"

    if [[ ! -f "${dockerfile_path}" ]]; then
      echo "WARN: Dockerfile not found: ${dockerfile_path}" >&2
      echo "  Skipping ${img_name}"
      ((fail_count += 1))
      continue
    fi

    echo "=== Building ${img_name}:${IMAGE_TAG} ==="
    if docker build \
      -t "${img_name}:${IMAGE_TAG}" \
      -f "${dockerfile_path}" \
      "${context_path}"; then
      ((build_count += 1))
    else
      echo "ERROR: Build failed for ${img_name}" >&2
      ((fail_count += 1))
    fi
  done

  echo ""
  echo "=== Build Summary ==="
  echo "  Succeeded: ${build_count}"
  echo "  Failed:    ${fail_count}"

  if ((fail_count > 0)); then
    return 1
  fi

  echo "=== Local image build completed; no images were published ==="
}

main() {
  parse_args "$@"
  build_images
}

main "$@"
