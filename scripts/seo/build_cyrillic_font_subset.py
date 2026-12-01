#!/usr/bin/env python3
"""Regenerate the Rubik Cyrillic subset served to Russian-language SEO copy.

Why this exists
---------------
`client/css/fonts.css` preloads `Rubik-Hebrew-Latin-subset.woff2` and pins an
explicit `unicode-range` to it. Any codepoint outside that range makes the
browser fall through the `--font-sans` stack and download the FULL Rubik
variable face (112 KB) on the LCP critical path.

Most out-of-range characters on this site were decorative dingbats and emoji,
and those were removed (see `components/landing/LandingIcon.vue` and
`test/unit/seo-font-subset-guard.test.ts`). Cyrillic is different: the
`/templates/form-101` page carries ~500 characters of deliberate Russian copy
targeting Russian-speaking searchers in Israel ("Форма 101"). That content is
worth keeping, so it needs real glyphs — just not 112 KB of them.

This cuts the Cyrillic block out of the same Rubik variable font that ships the
other faces, keeping the weight axis intact, and emits a woff2 that
`fonts.css` binds to `unicode-range: U+0400-04FF`.

Usage (needs `pip install fonttools brotli`):

    python3 scripts/seo/build_cyrillic_font_subset.py

The output is committed, so this only needs re-running when Rubik is upgraded.
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
FONT_DIR = REPO_ROOT / "client" / "public" / "fonts" / "rubik"
SOURCE = FONT_DIR / "Rubik-VariableFont_wght.ttf"
TARGET = FONT_DIR / "Rubik-Cyrillic-subset.woff2"

# Cyrillic + Cyrillic Supplement, and the guillemets/quotes Russian copy uses
# that already live in the Latin subset are intentionally NOT duplicated here.
UNICODES = "U+0400-04FF"


def main() -> int:
    if not SOURCE.exists():
        print(f"source font missing: {SOURCE}", file=sys.stderr)
        return 1

    cmd = [
        sys.executable,
        "-m",
        "fontTools.subset",
        str(SOURCE),
        f"--unicodes={UNICODES}",
        "--layout-features=*",
        "--flavor=woff2",
        # Keep the variable weight axis so 300-900 still works without a second file.
        "--drop-tables+=DSIG",
        f"--output-file={TARGET}",
    ]
    print(" ".join(cmd))
    subprocess.run(cmd, check=True)

    size = TARGET.stat().st_size
    print(f"wrote {TARGET.relative_to(REPO_ROOT)} ({size:,} bytes)")
    if size > 40_000:
        print("WARNING: subset is unexpectedly large; check the unicode range", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
