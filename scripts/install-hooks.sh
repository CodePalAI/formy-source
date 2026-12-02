#!/usr/bin/env bash
#
# Install Formy's repo-tracked git hooks by pointing core.hooksPath at
# scripts/hooks. Per clone: the setting is local, not committed. A Copilot
# session sets it at start too (.github/hooks/formy-paved-path.sh).
#
# Usage:
#   bash scripts/install-hooks.sh           # install
#   bash scripts/install-hooks.sh --remove  # restore default hooks path
#
set -euo pipefail

ROOT_DIR="$(git rev-parse --show-toplevel)"
cd "$ROOT_DIR"

if [ "${1:-}" = "--remove" ]; then
  git config --unset core.hooksPath || true
  echo "[install-hooks] core.hooksPath unset; git will use .git/hooks again."
  exit 0
fi

if [ ! -d scripts/hooks ]; then
  echo "[install-hooks] scripts/hooks/ not found." >&2
  exit 1
fi

chmod +x scripts/hooks/* 2>/dev/null || true
git config core.hooksPath scripts/hooks

echo "[install-hooks] core.hooksPath -> scripts/hooks"
echo "[install-hooks] active hooks:"
ls -1 scripts/hooks | sed 's/^/  - /'
echo
echo "Ship to main (verifies locally):     scripts/preflight.sh --push"
echo "  (it pushes for cloud CI by itself when this machine cannot run the suite)"
echo "Ask for cloud CI instead:            FORMY_CLOUD_CI=user git push origin HEAD:main"
echo "Skip the PATCHES.md guard once:      FORMY_SKIP_PATCH_HOOK=1 git push"
echo "Restore default hooks dir:           bash scripts/install-hooks.sh --remove"
