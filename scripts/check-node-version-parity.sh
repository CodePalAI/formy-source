#!/usr/bin/env bash
#
# CI guard: every Formy-owned workflow and the client image must run the same
# major version of Node, sourced from client/.nvmrc.
#
# This existed as a silent split: CI tested on Node 20, the deploy's sitemap
# step ran Node 22.17.0, and docker/Dockerfile.client both built and served on
# node:24-alpine. So the runtime that actually ships to users was the one
# nothing tested, and a Node-24-only failure would sail through a green CI and
# only blow up inside the deploy's image build — after main had already been
# declared good.
#
# client/.nvmrc is the single source of truth. Workflows consume it via
# `node-version-file:`; the Dockerfile can't read it, so its `FROM node:<major>`
# is asserted here instead.
#
# .github/workflows/ci-cd.yml is exempt: it is the upstream OpnForm pipeline,
# kept byte-close to upstream and muted with `if: false` (see PATCHES.md).
#
# Exits 0 if everything agrees, non-zero otherwise.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

NVMRC="client/.nvmrc"
DOCKERFILE="docker/Dockerfile.client"

if [ ! -f "$NVMRC" ]; then
  echo "check-node-version-parity: FAIL — $NVMRC is missing; it is the single" \
       "source of truth for the Node major version." >&2
  exit 1
fi

WANT="$(tr -d ' \t\r\n' < "$NVMRC" | sed 's/^v//')"
WANT_MAJOR="${WANT%%.*}"

if ! printf '%s' "$WANT_MAJOR" | grep -qE '^[0-9]+$'; then
  echo "check-node-version-parity: FAIL — $NVMRC does not start with a numeric" \
       "major version (read '$WANT')." >&2
  exit 1
fi

failures=()

# 1. Every `FROM node:<tag>` in the client image must be on the same major.
while IFS= read -r tag; do
  [ -n "$tag" ] || continue
  major="${tag%%.*}"
  major="${major%%-*}"
  if [ "$major" != "$WANT_MAJOR" ]; then
    failures+=("$DOCKERFILE pins 'node:$tag' but $NVMRC says $WANT_MAJOR")
  fi
done < <(grep -oE '^FROM +(--platform=[^ ]+ +)?node:[^ ]+' "$DOCKERFILE" | sed -E 's/^FROM +(--platform=[^ ]+ +)?node://')

# 2. No Formy-owned workflow may hardcode a Node version; they must read the
#    .nvmrc so there is exactly one place to bump.
for wf in .github/workflows/*.yml; do
  case "$wf" in
    .github/workflows/ci-cd.yml) continue ;;
  esac
  if grep -nE '^\s*node-version:' "$wf" >/dev/null 2>&1; then
    while IFS= read -r hit; do
      failures+=("$wf:$hit hardcodes a Node version; use 'node-version-file: $NVMRC'")
    done < <(grep -nE '^\s*node-version:' "$wf" | sed 's/:[[:space:]]*/: /')
  fi
done

# 3. Anything that does reference a version file must reference *this* one.
while IFS= read -r hit; do
  file="${hit%%:*}"
  value="$(printf '%s' "$hit" | sed 's/.*node-version-file:[[:space:]]*//' | tr -d '"'"'"' \r')"
  if [ "$value" != "$NVMRC" ]; then
    failures+=("$file points node-version-file at '$value'; expected '$NVMRC'")
  fi
done < <(grep -rnE 'node-version-file:' .github/workflows/ || true)

if [ "${#failures[@]}" -gt 0 ]; then
  echo "check-node-version-parity: FAIL — Node version is not consistent." >&2
  for f in "${failures[@]}"; do
    echo "  - $f" >&2
  done
  echo >&2
  echo "CI must run the same Node major that docker/Dockerfile.client builds and" >&2
  echo "serves, otherwise a green CI says nothing about the image that ships." >&2
  echo "Bump $NVMRC and the Dockerfile's FROM together." >&2
  exit 1
fi

echo "check-node-version-parity: OK — workflows and $DOCKERFILE all on Node $WANT_MAJOR."
