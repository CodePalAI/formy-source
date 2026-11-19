#!/bin/sh
#
# The CashCow dev harness: CashCow's store admin and a storefront, faked
# locally, around this worktree's Formy stack (scripts/codex-worktree-up.sh)
# running against the pretend CashCow store (CASHCOW_DRIVER=fake).
#
#   scripts/cashcow-dev.sh            serve the harness and print its links
#   scripts/cashcow-dev.sh --links    print fresh links only (a launch link
#                                     is good for 15 minutes)
#
# Place an order and watch it go through:
#   (cd api && php artisan cashcow:dev-order --env=codex)

set -eu

ROOT_DIR=$(cd -- "$(dirname "$0")/.." && pwd)
. "$ROOT_DIR/scripts/codex-worktree-lib.sh"

# One of the local origins client/lib/cashcow/framing.js lets frame the page
# outside production.
PORT="${CASHCOW_DEV_PORT:-4173}"
HARNESS="http://127.0.0.1:$PORT"

if ! curl -fsS "$CODEX_API_HEALTH_URL" >/dev/null 2>&1; then
  echo "The worktree stack is not running. Start it first: scripts/codex-worktree-up.sh" >&2
  exit 1
fi

launch=$(cd "$ROOT_DIR/api" && php artisan cashcow:dev-launch-url --env=codex)
encode() {
  python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
}

echo
echo "CashCow admin (Formy inside the frame):"
echo "  $HARNESS/host.html?src=$(encode "$launch")"
echo "  $HARNESS/host.html?width=mobile&src=$(encode "$launch")"
echo
echo "Storefront with the Formy loader:"
echo "  $HARNESS/store.html?page=product&app=$(encode "$CODEX_APP_URL")&api=$(encode "$CODEX_API_BASE_URL")"
echo
echo "Place an order and send the payment-completed nudge:"
echo "  (cd api && php artisan cashcow:dev-order --env=codex)"
echo

if [ "${1:-}" = "--links" ]; then
  exit 0
fi

echo "Serving the harness on $HARNESS (Ctrl-C to stop)."
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT_DIR/scripts/cashcow-dev"
