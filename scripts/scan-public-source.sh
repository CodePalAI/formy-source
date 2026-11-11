#!/usr/bin/env bash
#
# Scan HEAD's public source archive the way deploy-prod.yml's prepare-source
# job does before anything deploys: build it with
# scripts/build-public-source-archive.sh, unpack it, and run gitleaks over it
# with the repository's .gitleaks.toml, at the gitleaks version that job pins.
#
# A finding there stops every deploy from main until a fix lands, and it is
# found only after the push: on 2026-10-20 13a8bb66b passed preflight, and its
# deploy stopped on five test-token literals. scripts/preflight.sh runs this
# in its guardrails job, so a finding stops the push instead.
#
# Usage: scripts/scan-public-source.sh [work-dir]
#   work-dir  where the archive is built and unpacked, then removed (default:
#             $TMPDIR). Docker must be able to mount it when Docker runs the
#             scan; colima mounts only your home directory by default.
# Exit status: 0 clean, 1 gitleaks found something, 2 the scan could not run.
#
# gitleaks runs from PATH when its version is the one deploy-prod.yml pins,
# and otherwise from that image in Docker. Findings are printed redacted, with
# their file, line and rule. The commit must be committed: the archive script
# refuses a dirty worktree.
#
# Only gitleaks is mirrored. The job's TruffleHog scan checks candidates
# against the live services they belong to, so it stays in the deploy.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

WORKFLOW=.github/workflows/deploy-prod.yml
IMAGES="$(grep -oE 'zricethezav/gitleaks:v[0-9]+(\.[0-9]+)*' "$WORKFLOW" 2>/dev/null | sort -u || true)"
if [ -z "$IMAGES" ] || [ "$(printf '%s\n' "$IMAGES" | wc -l | tr -d ' ')" != 1 ]; then
  echo "scan-public-source: expected exactly one zricethezav/gitleaks image in $WORKFLOW, found: ${IMAGES:-none}" >&2
  exit 2
fi
IMAGE="$IMAGES"
PINNED="${IMAGE##*:v}"
# gitleaks exits 1 on a fatal error too, so findings get a code of their own.
LEAKS_EXIT=3

COMMIT="$(git rev-parse --verify HEAD)"
BASE="${1:-${TMPDIR:-/tmp}}"
mkdir -p "$BASE"
WORK="$(cd "$BASE" && pwd)/public-source-scan.$$"
rm -rf "$WORK"
trap 'cd / && rm -rf "$WORK"' EXIT

bash scripts/build-public-source-archive.sh "$WORK/archive" "$COMMIT" >/dev/null || {
  echo "scan-public-source: could not build the public source archive of $COMMIT (see above)." >&2
  exit 2
}
mkdir -p "$WORK/scan"
tar -xzf "$WORK/archive/formy-source-$COMMIT.tar.gz" -C "$WORK/scan"
rm -rf "$WORK/archive"
# Beside the archive, so Docker needs to mount nothing outside the work dir.
cp .gitleaks.toml "$WORK/gitleaks.toml"

local_version="$(gitleaks version 2>/dev/null | sed 's/^v//' || true)"
if [ "$local_version" = "$PINNED" ]; then
  echo "scanning the public source archive of $COMMIT with gitleaks $PINNED"
  # From inside the unpacked archive, so findings name repository paths.
  cd "$WORK/scan"
  scan=(gitleaks dir . --config "$WORK/gitleaks.toml")
elif command -v docker >/dev/null 2>&1 && docker version --format '{{.Server.Version}}' >/dev/null 2>&1; then
  echo "scanning the public source archive of $COMMIT with $IMAGE${local_version:+ (gitleaks $local_version on PATH is not the pinned version)}"
  scan=(docker run --rm -v "$WORK/scan:/scan:ro" -v "$WORK/gitleaks.toml:/config/.gitleaks.toml:ro"
    "$IMAGE" dir /scan --config /config/.gitleaks.toml)
else
  cat >&2 <<EOF
scan-public-source: cannot run gitleaks $PINNED, the version $WORKFLOW pins.
Install it (brew install gitleaks) or start a Docker daemon (colima start).
EOF
  exit 2
fi

rc=0
"${scan[@]}" --redact --no-banner --verbose --exit-code "$LEAKS_EXIT" || rc=$?
case "$rc" in
  0) ;;
  "$LEAKS_EXIT")
    cat >&2 <<EOF

scan-public-source: gitleaks reports secrets in the public source archive of $COMMIT.
deploy-prod.yml's prepare-source job runs this scan on every deploy, and a
finding there stops every deploy from main until a fix lands.
- A real credential: take it out, rotate it, and tell the release owner.
- A test value that only looks like one: make it plainly fake (repetitive, low
  entropy, such as 'pay_1111111111111111') rather than allowlisting it in
  .gitleaks.toml.
EOF
    exit 1
    ;;
  *)
    echo "scan-public-source: gitleaks did not complete the scan (exit $rc); see its output above." >&2
    exit 2
    ;;
esac
exit "$rc"
