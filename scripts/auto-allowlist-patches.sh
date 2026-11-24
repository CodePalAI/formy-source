#!/usr/bin/env bash
#
# Record every upstream file HEAD edits outside the PATCHES.md allowlist as a
# new PATCHES.md seam, committed on HEAD as
# `chore(patches): auto-allowlist <title>`, so scripts/check-patches.sh
# passes. Does nothing when it passes already.
#
# The title is derived from the touched top-level scopes and the rationale is
# boilerplate (drafted by `gh copilot` when FORMY_HOOK_USE_COPILOT=1). Replace
# both with a curated seam entry when the edits belong to a named seam.
#
# Callers:
#   scripts/preflight.sh --push   before it verifies HEAD, so the tree it
#                                 verifies and ships already has the entry
#   scripts/hooks/pre-push        for pushes that did not go through preflight
#
# Exit status: 0 when check-patches passes, whether or not a commit was made
# (compare HEAD before and after to tell); non-zero when the guard cannot run
# or the commit fails.
#
set -euo pipefail

ROOT_DIR="$(git rev-parse --show-toplevel)"
cd "$ROOT_DIR"

guard_output="$(bash scripts/check-patches.sh 2>&1)" && exit 0
violations="$(printf '%s\n' "$guard_output" | sed -n 's/^  - //p')"
if [ -z "$violations" ]; then
  # The guard failed without naming a file: it could not run at all.
  printf '%s\n' "$guard_output" >&2
  exit 1
fi

date_stamp="$(date +%Y-%m-%d)"
file_count="$(printf '%s\n' "$violations" | grep -c . || true)"

# Heuristic scope: collapse to `top/second` segments, dedupe, take first 3.
scope="$(printf '%s\n' "$violations" \
  | awk -F'/' 'NF>=2 {print $1"/"$2}' \
  | awk '!seen[$0]++' \
  | head -3 \
  | paste -sd, -)"

title="auto-allowlist ${date_stamp}"
if [ -n "$scope" ]; then
  title="auto-allowlist ${date_stamp} (${scope})"
fi

rationale="Pre-push hook auto-allowlisted ${file_count} upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam."

# Optional: ask gh copilot for a better rationale. Off by default because
# `gh copilot` requires the extension to be installed and non-interactive
# output is not guaranteed.
if [ "${FORMY_HOOK_USE_COPILOT:-0}" = "1" ] && command -v gh >/dev/null 2>&1; then
  if gh extension list 2>/dev/null | grep -q 'gh-copilot'; then
    pin="$(grep -E '^UPSTREAM_TAG=' scripts/check-patches.sh | head -1 | sed -E 's/.*"([a-f0-9]+)".*/\1/' || true)"
    if [ -n "$pin" ]; then
      # shellcheck disable=SC2086
      diff_summary="$(git diff "$pin" -- $violations 2>/dev/null | head -400 || true)"
      drafted="$(printf 'Summarize the following git diff as a one-paragraph PATCHES.md seam rationale (plain prose, no preamble, no markdown headers):\n\n%s\n' "$diff_summary" \
        | gh copilot explain 2>/dev/null \
        | sed -n '/^[[:space:]]*$/!p' \
        | head -8)"
      if [ -n "$drafted" ]; then
        rationale="$drafted"
      fi
    fi
  fi
fi

echo "[formy/patches] check-patches detected ${file_count} unallowlisted upstream edit(s)."
echo "[formy/patches] appending seam to PATCHES.md: ${title}"

bash scripts/allowlist-patch.sh "$title" "$rationale" 1>&2

git add PATCHES.md
git commit -m "chore(patches): auto-allowlist ${title}" --no-verify >/dev/null
echo "[formy/patches] committed $(git rev-parse --short HEAD): chore(patches): auto-allowlist ${title}"
