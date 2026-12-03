#!/bin/sh

set -eu

ROOT_DIR=$(cd -- "$(dirname "$0")/.." && pwd)
. "$ROOT_DIR/scripts/codex-worktree-lib.sh"

"$ROOT_DIR/scripts/codex-worktree-up.sh"
"$ROOT_DIR/scripts/codex-worktree-reset-db.sh"
select_node_runtime

cd "$ROOT_DIR/client"
# payments-cardcom.spec.ts runs only against the pretend Cardcom.
if codex_cardcom_fake_enabled; then
  PLAYWRIGHT_CARDCOM_FAKE_URL="$CODEX_CARDCOM_URL"
  export PLAYWRIGHT_CARDCOM_FAKE_URL
fi
PLAYWRIGHT_NO_WEB_SERVER=1 \
PLAYWRIGHT_DEV_SERVER=1 \
PLAYWRIGHT_BASE_URL="$CODEX_APP_URL" \
PLAYWRIGHT_API_BASE_URL="$CODEX_API_BASE_URL" \
"$CODEX_NPM_BIN" exec -- playwright test "$@"
