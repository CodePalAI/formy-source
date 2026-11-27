#!/usr/bin/env bash
#
# CI guard: verify the upstream remote and pinned commit declared in
# UPSTREAM.md are consistent and resolvable on upstream/main.
#
# Pin scheme: rolling SHA pin against upstream/main (no tag).
# UPSTREAM.md must contain a line `- Pinned commit: \`<full-sha>\`` and a line
# `- Reviewed through: \`<full-sha>\``. The second is the one a reviewer acts
# on: lag from the pin counts commits the last migration already absorbed, so
# it only grows and stops meaning anything.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

EXPECTED_REMOTE_URL="https://github.com/OpnForm/OpnForm.git"
UPSTREAM_DOC="UPSTREAM.md"

if [ ! -f "$UPSTREAM_DOC" ]; then
  echo "check-upstream-pin: FAIL — missing $UPSTREAM_DOC." >&2
  exit 1
fi

if ! git remote | grep -qx "upstream"; then
  echo "check-upstream-pin: FAIL — git remote 'upstream' is not configured." >&2
  echo "hint: git remote add upstream $EXPECTED_REMOTE_URL" >&2
  exit 1
fi

ACTUAL_REMOTE_URL="$(git remote get-url upstream)"
if [ "$ACTUAL_REMOTE_URL" != "$EXPECTED_REMOTE_URL" ]; then
  echo "check-upstream-pin: FAIL — upstream remote mismatch." >&2
  echo "  expected: $EXPECTED_REMOTE_URL" >&2
  echo "  actual:   $ACTUAL_REMOTE_URL" >&2
  exit 1
fi

PINNED_COMMIT="$(sed -nE 's/^- Pinned commit: `([0-9a-f]{40})`/\1/p' "$UPSTREAM_DOC" | head -n1)"

if [ -z "$PINNED_COMMIT" ]; then
  echo "check-upstream-pin: FAIL — could not parse a 40-char Pinned commit from $UPSTREAM_DOC." >&2
  exit 1
fi

if ! git rev-parse "${PINNED_COMMIT}^{commit}" >/dev/null 2>&1; then
  echo "check-upstream-pin: FAIL — pinned commit '$PINNED_COMMIT' is not available locally." >&2
  echo "hint: git fetch upstream" >&2
  exit 1
fi

# Verify the pinned commit is reachable from upstream/main on the remote.
REMOTE_MAIN_SHA="$(git ls-remote upstream refs/heads/main | awk '{print $1}' | head -n1)"
if [ -z "$REMOTE_MAIN_SHA" ]; then
  echo "check-upstream-pin: FAIL — could not resolve upstream/main on remote." >&2
  exit 1
fi

# Make sure remote main is fetched so the merge-base check below works.
if ! git rev-parse "${REMOTE_MAIN_SHA}^{commit}" >/dev/null 2>&1; then
  if ! git fetch upstream main --quiet 2>/dev/null; then
    echo "check-upstream-pin: WARN — remote upstream/main ($REMOTE_MAIN_SHA) is not in local cache and could not auto-fetch; reachability not verified." >&2
  fi
fi

COMMIT_LAG="unknown"
if git rev-parse "${REMOTE_MAIN_SHA}^{commit}" >/dev/null 2>&1; then
  if ! git merge-base --is-ancestor "$PINNED_COMMIT" "$REMOTE_MAIN_SHA"; then
    echo "check-upstream-pin: FAIL — pinned commit is not reachable from upstream/main." >&2
    echo "  pinned:        $PINNED_COMMIT" >&2
    echo "  upstream/main: $REMOTE_MAIN_SHA" >&2
    exit 1
  fi
  COMMIT_LAG="$(git rev-list --count "${PINNED_COMMIT}..${REMOTE_MAIN_SHA}")"
fi

# The review marker is what makes the lag actionable, so it is verified rather
# than trusted. Two ways it can lie: it can point at something upstream/main
# cannot reach (a rebased or fabricated SHA), or it can sit behind the pin,
# which would claim less has been reviewed than was actually imported. Both are
# hard failures — a ledger nobody checks is worse than no ledger, because it
# reads as reassurance.
REVIEWED_COMMIT="$(sed -nE 's/^- Reviewed through: `([0-9a-f]{40})`/\1/p' "$UPSTREAM_DOC" | head -n1)"
UNTRIAGED_LAG="unknown"

if [ -z "$REVIEWED_COMMIT" ]; then
  echo "check-upstream-pin: FAIL — could not parse a 40-char 'Reviewed through:' commit from $UPSTREAM_DOC." >&2
  echo "hint: add a line '- Reviewed through: \`<full-sha>\`' under '## Review status'." >&2
  exit 1
fi

if ! git rev-parse "${REVIEWED_COMMIT}^{commit}" >/dev/null 2>&1; then
  echo "check-upstream-pin: FAIL — reviewed-through commit '$REVIEWED_COMMIT' is not available locally." >&2
  echo "hint: git fetch upstream" >&2
  exit 1
fi

if ! git merge-base --is-ancestor "$PINNED_COMMIT" "$REVIEWED_COMMIT"; then
  echo "check-upstream-pin: FAIL — reviewed-through is behind the pin." >&2
  echo "  pinned:           $PINNED_COMMIT" >&2
  echo "  reviewed through: $REVIEWED_COMMIT" >&2
  echo "hint: bumping the pin means reviewing what it imported; move the marker forward too." >&2
  exit 1
fi

if git rev-parse "${REMOTE_MAIN_SHA}^{commit}" >/dev/null 2>&1; then
  if ! git merge-base --is-ancestor "$REVIEWED_COMMIT" "$REMOTE_MAIN_SHA"; then
    echo "check-upstream-pin: FAIL — reviewed-through commit is not reachable from upstream/main." >&2
    echo "  reviewed through: $REVIEWED_COMMIT" >&2
    echo "  upstream/main:    $REMOTE_MAIN_SHA" >&2
    exit 1
  fi
  UNTRIAGED_LAG="$(git rev-list --count "${REVIEWED_COMMIT}..${REMOTE_MAIN_SHA}")"
fi

echo "check-upstream-pin: OK — pinned SHA is reachable from upstream/main."
echo "  pinned:           $PINNED_COMMIT"
echo "  reviewed through: $REVIEWED_COMMIT"
echo "  upstream/main:    $REMOTE_MAIN_SHA"
echo "  commits behind:   $COMMIT_LAG"
echo "  un-triaged:       $UNTRIAGED_LAG"
