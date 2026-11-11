#!/usr/bin/env bash
#
# Append currently-violating upstream files to PATCHES.md as a new seam
# entry, so `scripts/check-patches.sh` accepts them on the next run.
#
# Usage:
#   scripts/allowlist-patch.sh "<seam title>" "<rationale paragraph>"
#
# Example:
#   scripts/allowlist-patch.sh "test localized strings (2026-05-01)" \
#     "Update assertions to match new Hebrew error messages routed via trans()."
#
# The script:
#   1. Runs check-patches.sh to discover violating upstream files.
#   2. Appends a new "### Seam: <title>" section to PATCHES.md listing
#      each violating file as a backticked bullet.
#   3. Re-runs check-patches.sh to confirm clean.
#
# Since check-patches.sh now unions its inline ALLOWLIST with backticked
# paths parsed from PATCHES.md, no edit to the script is needed.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ "$#" -lt 2 ]; then
  echo "usage: $0 \"<seam title>\" \"<rationale>\"" >&2
  exit 2
fi

TITLE="$1"
RATIONALE="$2"

# Capture violations from check-patches output without failing this script.
guard_rc=0
output="$(bash scripts/check-patches.sh 2>&1)" || guard_rc=$?
violations=()
while IFS= read -r line; do
  [ -n "$line" ] && violations+=("$line")
done < <(printf '%s\n' "$output" | sed -n 's/^  - //p')

if [ "${#violations[@]}" -eq 0 ]; then
  if [ "$guard_rc" -ne 0 ]; then
    # The guard failed without naming a file: it could not compare at all
    # (for example, the upstream pin is not fetched).
    printf '%s\n' "$output" >&2
    exit "$guard_rc"
  fi
  echo "allowlist-patch: nothing to do — check-patches is already clean."
  exit 0
fi

date_stamp="$(date +%Y-%m-%d)"

{
  printf '\n### Seam: %s\n\n' "$TITLE"
  printf '%s\n\n' "$RATIONALE"
  printf 'Touched files:\n\n'
  for f in "${violations[@]}"; do
    printf -- '- `%s`\n' "$f"
  done
  printf '\nAdded %s via `scripts/allowlist-patch.sh`.\n' "$date_stamp"
} >> PATCHES.md

echo "allowlist-patch: appended ${#violations[@]} file(s) to PATCHES.md under \"Seam: $TITLE\"."

# Verify clean.
bash scripts/check-patches.sh
