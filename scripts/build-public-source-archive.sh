#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

OUTPUT_DIR="${1:-dist/source}"
VERSION="${2:-$(git rev-parse --verify HEAD)}"
ARCHIVE_BASENAME="formy-source-${VERSION}"
ARCHIVE_PATH="${OUTPUT_DIR}/${ARCHIVE_BASENAME}.tar.gz"
TMP_DIR="$(mktemp -d /tmp/formy-source-archive.XXXXXX)"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

mkdir -p "$OUTPUT_DIR"

if ! git diff --quiet || ! git diff --cached --quiet; then
  cat >&2 <<'EOF'
Refusing to build a public source archive from a dirty worktree.
Commit or stash changes first so the archive contents match the advertised git commit.
EOF
  exit 1
fi

# Through a file, not a pipe: bsdtar (macOS) stops reading at the
# end-of-archive marker, so when git archive's last write (the record padding)
# lands after that, git archive dies of SIGPIPE and pipefail fails the build
# with no message. It happens under load, as in a local preflight.
git archive --format=tar --prefix="${ARCHIVE_BASENAME}/" --output="${TMP_DIR}/source.tar" HEAD
tar -x -C "$TMP_DIR" -f "${TMP_DIR}/source.tar"
rm -f "${TMP_DIR}/source.tar"

SNAPSHOT_DIR="${TMP_DIR}/${ARCHIVE_BASENAME}"

# Keep the AGPL-covered application source complete while excluding private ops,
# business/growth material, agent-local metadata, and generated runtime artifacts.
# AGPL "Corresponding Source" is what is needed to generate, install and run the
# deployed program; commercial strategy documents and infrastructure state are
# not part of it, so they stay internal.
EXCLUDED_PATHS=(
  # Agent/editor metadata and generated dependency caches
  .cursor
  node_modules
  client/node_modules
  # Private CI and deployment infrastructure
  .github
  infra
  # Internal business, growth, and operational-security material
  docs/seo
  docs/competitive
  docs/seo-gsc-opportunity-loop.md
  docs/seo-indexability.md
  docs/morning-integration-runbook.md
  # PDF image repair: the operator runbook for the repair command
  docs/pdf-image-repair-runbook.md
  # Payments in forms: the operator runbook, and the staff guide while the
  # integration is not open to customers
  docs/cardcom-payments-runbook.md
  docs/cardcom-payments-admin-guide-he.md
  # Enterprise contracts: a named customer's commercial terms and provisioning
  docs/enterprise-contracts-runbook.md
  # Customer-story outreach and consent process, marketplace account steps and
  # listing drafts, and the data report's production runbook and press pitch
  docs/customers
  docs/marketplaces
  docs/reports
  # The partner program's internal operations (statements, payouts, recruiting)
  docs/growth
  # Signing service operations: the owner guide and its open items, runbooks
  # (break-glass included), compliance records, legal drafts and unpublished
  # doc drafts. Nothing that builds or runs the program reads them.
  ops
)

for excluded in "${EXCLUDED_PATHS[@]}"; do
  rm -rf "${SNAPSHOT_DIR:?}/${excluded}"
done

# Internal planning/prompt documents (roadmap material, never Corresponding Source)
find "$SNAPSHOT_DIR" -maxdepth 1 -type f -name '*.prompt.md' -delete

find "$SNAPSHOT_DIR" -type d -name '__pycache__' -prune -exec rm -rf {} +
find "$SNAPSHOT_DIR" -type f \( -name '*.pyc' -o -name '.env' \) -delete

cat > "${SNAPSHOT_DIR}/SOURCE-RELEASE.txt" <<EOF
Formy public source release

Git commit: ${VERSION}
Generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)

This archive is intended to satisfy the AGPL source-availability obligation for
the corresponding deployed Formy build. It includes the application source,
local Formy modifications, dependency manifests/lockfiles, build scripts, Docker
assets, LICENSE, UPSTREAM.md, and PATCHES.md.

Excluded from this source archive: private CI/deployment workflows, Terraform
infrastructure, internal business/growth and operational-security documents,
internal planning prompts, local agent/editor metadata, generated dependency
caches, compiled bytecode, and runtime .env files/secrets. None of these are
part of the Corresponding Source needed to build or run the deployed program.
EOF

tar -C "$TMP_DIR" -czf "$ARCHIVE_PATH" "$ARCHIVE_BASENAME"

# Check the archive itself, not the snapshot: nothing excluded may be in what
# gets published.
leaked="$(tar -tzf "$ARCHIVE_PATH" | awk -v prefix="${ARCHIVE_BASENAME}/" \
  -v list="$(IFS=:; printf '%s' "${EXCLUDED_PATHS[*]}")" '
  BEGIN { n = split(list, excluded, ":") }
  {
    path = $0
    if (index(path, prefix) == 1) path = substr(path, length(prefix) + 1)
    sub(/\/$/, "", path)
    for (i = 1; i <= n; i++) {
      if (excluded[i] != "" && (path == excluded[i] || index(path, excluded[i] "/") == 1)) { print path; next }
    }
    if (path ~ /^[^\/]*\.prompt\.md$/) print path
  }')"
if [ -n "$leaked" ]; then
  rm -f "$ARCHIVE_PATH"
  {
    echo "Refusing to publish: the source archive contains excluded paths:"
    printf '%s\n' "$leaked" | head -20
  } >&2
  exit 1
fi

printf 'Wrote %s\n' "$ARCHIVE_PATH"
