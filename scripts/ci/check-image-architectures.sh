#!/usr/bin/env bash
# Refuses to roll out an ECS task definition onto a CPU architecture its image
# was not built for. ECS would otherwise start the task, the container would
# die with `exec format error`, and only the deployment circuit breaker would
# notice.
#
# Reads a JSON summary of the planned task definitions on stdin, produced from
# the saved plan by the terraform job in .github/workflows/deploy-prod.yml:
#
#   [{"name":"api","arch":"ARM64","images":["<registry>/formy-api-web:<sha>"]}, ...]
#
# `images` is null when Terraform cannot know the container definitions until
# apply (for example when one references a resource the same apply creates).
# The image is then derived from the task definition's name, using the same
# mapping as infra/terraform/service_*.tf and scheduler.tf; a contract test
# keeps the two in step.
#
# Env:
#   IMAGE_PLATFORMS  platforms this run built (default linux/amd64)
#   ECR_REGISTRY     registry host, for the fallback image
#   IMAGE_TAG        image tag this run built, for the fallback image
#   DOCS_IMAGE_TAG   the docs engine's tag, for its fallback image
#
# With every task definition on X86_64 and linux/amd64 among IMAGE_PLATFORMS
# this exits 0 without calling AWS: every image was just built for amd64.
set -euo pipefail

summary="$(cat)"
platforms="${IMAGE_PLATFORMS:-linux/amd64}"

if ! jq -e 'type == "array" and all(.[]; (.name | type) == "string" and (.arch | type) == "string")' >/dev/null 2>&1 <<<"$summary"; then
  echo "::error::Could not read the planned ECS task definitions."
  exit 1
fi

needs_check=false
if jq -e 'any(.[]; .arch != "X86_64")' >/dev/null <<<"$summary"; then
  needs_check=true
fi
case ",${platforms// /}," in
  *,linux/amd64,*) ;;
  *) needs_check=true ;;
esac

if [ "$needs_check" != true ]; then
  echo "All task definitions run on X86_64 and this run built linux/amd64 images; nothing to check."
  exit 0
fi

if ! jq -e 'length > 0' >/dev/null <<<"$summary"; then
  echo "::error::No planned ECS task definitions to check."
  exit 1
fi

fallback_repo() {
  case "$1" in
    api) echo formy-api-web ;;
    client) echo formy-client ;;
    queue | scheduler) echo formy-api ;;
    queue_documents) echo formy-api ;;
    docs) echo formy-python ;;
    *) return 1 ;;
  esac
}

# Every image is tagged with the commit except the docs engine's, which is
# tagged by its source tree (deploy-prod.yml, build-docs).
fallback_tag() {
  case "$1" in
    docs) echo "${DOCS_IMAGE_TAG:-}" ;;
    *) echo "${IMAGE_TAG:-}" ;;
  esac
}

failures=0
checked=0

while IFS=$'\t' read -r name arch image; do
  case "$arch" in
    ARM64) want=linux/arm64 ;;
    X86_64) want=linux/amd64 ;;
    *)
      echo "::error::Task definition ${name} plans unsupported cpu_architecture '${arch}'."
      failures=$((failures + 1))
      continue
      ;;
  esac

  if [ -z "$image" ]; then
    tag="$(fallback_tag "$name")"
    if ! repo="$(fallback_repo "$name")" || [ -z "${ECR_REGISTRY:-}" ] || [ -z "$tag" ]; then
      echo "::error::Cannot tell which image task definition ${name} will run; refusing to plan it on ${arch}."
      failures=$((failures + 1))
      continue
    fi
    image="${ECR_REGISTRY}/${repo}:${tag}"
  fi

  path="${image#*/}"
  if [[ "$path" == *@* ]]; then
    repo="${path%%@*}"
    image_id="imageDigest=${path#*@}"
  elif [[ "$path" == *:* ]]; then
    repo="${path%%:*}"
    image_id="imageTag=${path##*:}"
  else
    echo "::error::Image ${image} for ${name} has neither a tag nor a digest."
    failures=$((failures + 1))
    continue
  fi

  if ! manifest="$(aws ecr batch-get-image \
    --repository-name "$repo" \
    --image-ids "$image_id" \
    --accepted-media-types \
      application/vnd.oci.image.index.v1+json \
      application/vnd.docker.distribution.manifest.list.v2+json \
      application/vnd.oci.image.manifest.v1+json \
      application/vnd.docker.distribution.manifest.v2+json \
    --query 'images[0].imageManifest' \
    --output text)" || [ -z "$manifest" ] || [ "$manifest" = "None" ]; then
    echo "::error::Image ${image} for ${name} was not found in ECR."
    failures=$((failures + 1))
    continue
  fi

  # Single-platform manifests carry no platform; buildx always pushes an index
  # (the provenance attestation alone makes one), so treat anything else as
  # unverifiable rather than guess.
  if ! available="$(jq -r 'select(.manifests != null) | [.manifests[] | select(.platform.os != "unknown") | "\(.platform.os)/\(.platform.architecture)"] | join(",")' <<<"$manifest" 2>/dev/null)" || [ -z "$available" ]; then
    echo "::error::Image ${image} for ${name} is not a multi-platform index; cannot confirm it contains ${want}."
    failures=$((failures + 1))
    continue
  fi

  checked=$((checked + 1))
  case ",${available}," in
    *",${want},"*)
      echo "${name}: ${arch} task definition, ${image} provides ${available}."
      ;;
    *)
      echo "::error::Task definition ${name} is planned on ${arch} but ${image} only provides ${available}. Build ${want} first (FORMY_IMAGE_PLATFORMS), or remove ${name} from FORMY_ARM64_SERVICES."
      failures=$((failures + 1))
      ;;
  esac
done < <(jq -r '.[] | . as $t | (if .images == null or (.images | length) == 0 then [""] else .images end)[] | [$t.name, $t.arch, .] | @tsv' <<<"$summary")

if [ "$failures" -gt 0 ]; then
  echo "::error::${failures} task definition image(s) do not provide the planned CPU architecture; refusing to apply."
  exit 1
fi

if [ "$checked" -eq 0 ]; then
  echo "::error::No task definition images were checked."
  exit 1
fi

echo "All ${checked} planned task definition image(s) provide their planned CPU architecture."
