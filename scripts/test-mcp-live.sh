#!/bin/sh
set -eu

# This affects only the harness and its children, not host trust or global settings.
ulimit -c 0
ROOT_DIR=$(cd -- "$(dirname "$0")/.." && pwd)
cd "$ROOT_DIR"
NODE="${CODEX_NODE_BIN:-/opt/homebrew/opt/node@22/bin/node}"
exec "$NODE" scripts/mcp-live/browser.mjs
