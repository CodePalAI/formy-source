#!/usr/bin/env bash
# Pulls Docker official images for CI from whichever registry serves them, and
# tags each under its plain name (postgres:16-alpine) for the steps that run
# it, some of which refuse to pull (`docker run --pull never`).
#
#   bash scripts/ci/pull-image.sh postgres:16-alpine [nginx:1.28-alpine ...]
#
# Docker Hub alone is a single point of failure: it now and then answers with
# `unauthorized` or a 5xx, and it limits anonymous pulls per address, which a
# runner outside GitHub's own fleet (FORMY_CI_RUNNER in formy-ci.yml) can
# reach. The other registries below serve the same official-image digests: ECR
# Public, which turns an address away once it has pulled 500 GB in a month,
# and Google's Docker Hub mirror. Every round tries each of them, and the
# rounds are spaced out. Glim's CI does the same (CodePalAI/snappy,
# scripts/ci-start-postgres.sh).
#
# Env:
#   FORMY_PULL_RETRY_PAUSE  seconds before the second round, doubled before
#                           the third (default 15)
set -euo pipefail

registries=(
  docker.io/library
  public.ecr.aws/docker/library
  mirror.gcr.io/library
)
pause="${FORMY_PULL_RETRY_PAUSE:-15}"

if [ "$#" -eq 0 ]; then
  echo "usage: bash scripts/ci/pull-image.sh IMAGE:TAG..." >&2
  exit 2
fi
case "$pause" in
  '' | *[!0-9]*)
    echo "::error::FORMY_PULL_RETRY_PAUSE must be a whole number of seconds" >&2
    exit 2
    ;;
esac
for image in "$@"; do
  if ! [[ "$image" =~ ^[a-z0-9]+([._-][a-z0-9]+)*:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]; then
    echo "::error::$image is not an official image with a tag, such as postgres:16" >&2
    exit 2
  fi
done

# A pull can hang rather than fail. Runners have GNU timeout; a Mac may not.
bounded() {
  if command -v timeout >/dev/null 2>&1; then
    timeout -k 10 120 "$@"
  else
    "$@"
  fi
}

pull() {
  local image="$1" round registry
  for round in 1 2 3; do
    for registry in "${registries[@]}"; do
      if bounded docker pull -q "$registry/$image" >/dev/null; then
        # Docker names docker.io/library images by their plain name already.
        if [ "$registry" != docker.io/library ]; then
          docker tag "$registry/$image" "$image"
        fi
        echo "Pulled $image from $registry"
        return 0
      fi
      echo "::warning::docker pull $registry/$image failed (round $round of 3)" >&2
    done
    if [ "$round" != 3 ]; then
      sleep $((round * pause))
    fi
  done
  echo "::error::Could not pull $image from any registry" >&2
  return 1
}

for image in "$@"; do
  pull "$image"
done
