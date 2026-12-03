#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

UPSTREAM_URL="https://github.com/OpnForm/OpnForm.git"
REPORT_PATH="${1:-upstream-drift-report.md}"
PINNED_COMMIT="$(sed -nE 's/^- Pinned commit: `([0-9a-f]{40})`/\1/p' UPSTREAM.md | head -n1)"
REVIEWED_COMMIT="$(sed -nE 's/^- Reviewed through: `([0-9a-f]{40})`/\1/p' UPSTREAM.md | head -n1)"

if [ -z "$PINNED_COMMIT" ]; then
  echo "report-upstream-drift: could not parse the pin from UPSTREAM.md" >&2
  exit 1
fi

if ! git remote | grep -qx upstream; then
  git remote add upstream "$UPSTREAM_URL"
fi

if [ "$(git remote get-url upstream)" != "$UPSTREAM_URL" ]; then
  echo "report-upstream-drift: upstream remote does not match $UPSTREAM_URL" >&2
  exit 1
fi

git fetch upstream main --tags --quiet

MAIN_COMMIT="$(git rev-parse upstream/main)"
if ! git merge-base --is-ancestor "$PINNED_COMMIT" "$MAIN_COMMIT"; then
  echo "report-upstream-drift: pin is not reachable from upstream/main" >&2
  exit 1
fi

COMMIT_LAG="$(git rev-list --count "${PINNED_COMMIT}..${MAIN_COMMIT}")"
CHANGED_PATHS="$(git diff --name-only "$PINNED_COMMIT" "$MAIN_COMMIT" | wc -l | tr -d ' ')"

# Lag from the pin counts everything the last migration absorbed plus everything
# triaged since, so it only ever grows and stops being actionable. What a
# reviewer needs is the number of commits nobody has looked at yet, which is
# measured from the review marker in UPSTREAM.md.
UNTRIAGED_LAG="$COMMIT_LAG"
UNTRIAGED_FROM="$PINNED_COMMIT"
REVIEW_NOTE="no \`Reviewed through:\` marker in UPSTREAM.md — falling back to the pin"

if [ -n "$REVIEWED_COMMIT" ]; then
  if ! git rev-parse "${REVIEWED_COMMIT}^{commit}" >/dev/null 2>&1; then
    REVIEW_NOTE="review marker \`${REVIEWED_COMMIT}\` is not a known commit"
  elif ! git merge-base --is-ancestor "$REVIEWED_COMMIT" "$MAIN_COMMIT"; then
    REVIEW_NOTE="review marker \`${REVIEWED_COMMIT}\` is not reachable from upstream/main"
  elif ! git merge-base --is-ancestor "$PINNED_COMMIT" "$REVIEWED_COMMIT"; then
    REVIEW_NOTE="review marker \`${REVIEWED_COMMIT}\` is behind the pin"
  else
    UNTRIAGED_LAG="$(git rev-list --count "${REVIEWED_COMMIT}..${MAIN_COMMIT}")"
    UNTRIAGED_FROM="$REVIEWED_COMMIT"
    REVIEW_NOTE=""
  fi
fi

LATEST_TAG="$(git tag --merged "$MAIN_COMMIT" --list 'v[0-9]*' --sort=-version:refname | head -n1)"
LATEST_TAG_COMMIT=""
if [ -n "$LATEST_TAG" ]; then
  LATEST_TAG_COMMIT="$(git rev-list -n1 "$LATEST_TAG")"
fi

HOT_PATHS="$(
  git diff --name-only "$UNTRIAGED_FROM" "$MAIN_COMMIT" \
    | grep -E '(^|/)(composer\.(json|lock)|package(-lock)?\.json|routes?|migrations?|Security|Auth|Billing|Pdf|FormSubmission|Workspace|Dockerfile)' \
    | sed -n '1,80p' \
    || true
)"

{
  echo "# OpnForm upstream drift"
  echo
  echo "Generated: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  echo
  echo "- Formy pin: \`$PINNED_COMMIT\`"
  echo "- Upstream main: \`$MAIN_COMMIT\`"
  echo "- Commits behind pin: $COMMIT_LAG"
  echo "- Changed paths since pin: $CHANGED_PATHS"
  if [ -n "$REVIEWED_COMMIT" ]; then
    echo "- Reviewed through: \`$REVIEWED_COMMIT\`"
  else
    echo "- Reviewed through: not recorded"
  fi
  echo "- **Un-triaged commits: $UNTRIAGED_LAG**"
  if [ -n "$REVIEW_NOTE" ]; then
    echo "- Review marker: $REVIEW_NOTE"
  fi
  if [ -n "$LATEST_TAG" ]; then
    echo "- Latest release: \`$LATEST_TAG\` (\`$LATEST_TAG_COMMIT\`)"
  else
    echo "- Latest release: unavailable"
  fi
  echo "- Compare: https://github.com/OpnForm/OpnForm/compare/${PINNED_COMMIT}...${MAIN_COMMIT}"
  if [ "$UNTRIAGED_LAG" -gt 0 ] && [ "$UNTRIAGED_FROM" != "$PINNED_COMMIT" ]; then
    echo "- Un-triaged only: https://github.com/OpnForm/OpnForm/compare/${UNTRIAGED_FROM}...${MAIN_COMMIT}"
  fi
  echo
  echo "## Un-triaged commits"
  echo
  if [ "$UNTRIAGED_LAG" -gt 0 ]; then
    git log --no-merges --format='- `%h` %s' "${UNTRIAGED_FROM}..${MAIN_COMMIT}" | sed -n '1,60p'
  else
    echo "None — every upstream commit has a recorded verdict in \`UPSTREAM.md\`."
  fi
  echo
  echo "## High-risk changed paths"
  echo
  echo "Scoped to the un-triaged range, so paths already accounted for in \`UPSTREAM.md\` are not re-reported."
  echo
  if [ -n "$HOT_PATHS" ]; then
    while IFS= read -r path; do
      echo "- \`$path\`"
    done <<< "$HOT_PATHS"
  else
    echo "No dependency, schema, route, security, billing, PDF, or submission hot paths changed."
  fi
  echo
  echo "This report is informational. Normal CI validates the frozen pin and does not fail solely because upstream moved."
} > "$REPORT_PATH"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  cat "$REPORT_PATH" >> "$GITHUB_STEP_SUMMARY"
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "commit_lag=$COMMIT_LAG" >> "$GITHUB_OUTPUT"
  echo "untriaged_lag=$UNTRIAGED_LAG" >> "$GITHUB_OUTPUT"
  echo "main_commit=$MAIN_COMMIT" >> "$GITHUB_OUTPUT"
  echo "pinned_commit=$PINNED_COMMIT" >> "$GITHUB_OUTPUT"
  echo "reviewed_commit=$REVIEWED_COMMIT" >> "$GITHUB_OUTPUT"
fi

echo "report-upstream-drift: wrote $REPORT_PATH ($COMMIT_LAG behind pin, $UNTRIAGED_LAG un-triaged, $CHANGED_PATHS paths)"