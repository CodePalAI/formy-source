#!/usr/bin/env bash
# build-og-card.sh — regenerate client/public/img/social-preview.jpg
# from the SVG source. Idempotent. Run from anywhere; resolves paths
# relative to the repo root via the script's own dirname.
#
# Requires:
#   - librsvg   (rsvg-convert)   brew install librsvg
#   - imagemagick (magick)        brew install imagemagick
#
# After running, commit the SVG + the regenerated JPG together so the
# source-of-truth and the rendered asset stay in lockstep.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SRC="$REPO_ROOT/public/img/social-preview.svg"
DST_JPG="$REPO_ROOT/public/img/social-preview.jpg"
TMP_PNG="$(mktemp -t formy-og-XXXXXX).png"

if [[ ! -f "$SRC" ]]; then
  echo "error: source SVG not found at $SRC" >&2
  exit 1
fi

for bin in rsvg-convert magick; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "error: required binary '$bin' not on PATH (try: brew install librsvg imagemagick)" >&2
    exit 1
  fi
done

rsvg-convert -w 1200 -h 630 "$SRC" -o "$TMP_PNG"
magick "$TMP_PNG" -quality 85 -strip -interlace JPEG "$DST_JPG"
rm -f "$TMP_PNG"

echo "wrote $DST_JPG"
magick identify -format '  %wx%h  %b\n' "$DST_JPG"
