#!/usr/bin/env bash
#
# CI guard: no production/runtime Formy code — or test code — may ship or
# reference the proprietary OpnForm Enterprise namespace. Tests are scanned
# too so an orphaned Enterprise test (whose source classes were removed) is
# caught here instead of only surfacing as a broken test suite.
#
# Exits 0 if clean, non-zero on any match.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ -d "api/app/Enterprise" ] && find api/app/Enterprise -type f -print -quit | grep -q .; then
  echo "check-no-enterprise: FAIL — api/app/Enterprise contains proprietary OpnForm Enterprise files." >&2
  echo "Remove these files from the Formy runtime/release tree or obtain a valid OpnForm Enterprise license." >&2
  exit 1
fi

SCAN_PREFIXES=(
  "api/app"
  "api/bootstrap"
  "api/config"
  "api/routes"
  "client/api"
  "client/components"
  "client/composables"
  "client/layouts"
  "client/lib"
  "client/middleware"
  "client/pages"
  "client/plugins"
  "client/server"
  "client/stores"
  "client/app.vue"
  "client/error.vue"
  "api/tests"
  "client/test"
)

CANDIDATES=()
while IFS= read -r file; do
  [ -f "$file" ] || continue
  CANDIDATES+=("$file")
done < <(
  for prefix in "${SCAN_PREFIXES[@]}"; do
    [ -e "$prefix" ] || continue
    git ls-files -- "$prefix"
  done \
    | grep -E '\.(php|js|ts|vue)$' \
    | grep -v '^api/app/Enterprise/' \
    | sort -u || true
)

if [ ${#CANDIDATES[@]} -eq 0 ]; then
  echo "check-no-enterprise: OK — no runtime paths to scan yet."
  exit 0
fi

# Match both namespaced uses (App\Enterprise) and FE JS hints (@enterprise).
PATTERN='App\\Enterprise|@enterprise'

if matches=$(grep -nHE "$PATTERN" "${CANDIDATES[@]}" 2>/dev/null); then
  echo "check-no-enterprise: FAIL — Formy runtime/test code references Enterprise modules:" >&2
  echo "$matches" >&2
  echo "" >&2
  echo "OpnForm Enterprise code must not be reachable from Formy runtime or test paths." >&2
  exit 1
fi

echo "check-no-enterprise: OK — scanned ${#CANDIDATES[@]} file(s), no App\\Enterprise references."
