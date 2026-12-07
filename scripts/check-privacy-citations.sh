#!/usr/bin/env bash
# Keep the same entry point for CI and local checks.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "check-privacy-citations: FAIL - Node is required; use the version in client/.nvmrc." >&2
  exit 1
fi

exec node "$ROOT_DIR/scripts/check-privacy-citations.mjs" "$@"
