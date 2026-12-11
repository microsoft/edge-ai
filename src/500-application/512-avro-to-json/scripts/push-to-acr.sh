#!/usr/bin/env bash
# Copyright (c) 2026 Microsoft Corporation. All rights reserved.
# SPDX-License-Identifier: MIT

set -euo pipefail

main() {
  echo "Direct ACR publication is disabled; use the protected GitHub release builder." >&2
  exit 1
}

main "$@"
