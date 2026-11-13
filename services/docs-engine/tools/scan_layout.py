"""Find edited PDFs whose lines came apart: a word split by a gap («למקו   ם»),
or an underline left away from its text. Compares each version with the file
it was made from, so it needs no plan and no engine run.

    python tools/scan_layout.py <original.pdf> <version.pdf> [<version.pdf> ...]
    python tools/scan_layout.py --pairs pairs.json      # [{"id", "original", "version"}, ...]

Prints one JSON line per version: {"id", "version", "torn_words": [...],
"underlines": [...], "defect": bool}. Read-only.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import pymupdf  # noqa: E402

from app.pdf import qa, textmodel  # noqa: E402


def _lines(page: pymupdf.Page) -> list[list]:
    chars = textmodel.extract_chars(page)[0]
    return [line for line in textmodel._baselines(chars) if line]


def _words(line: list) -> list[str]:
    words, cur = [], ""
    for ch, brk in qa._read_with_breaks(line):
        if brk and cur:
            words.append(cur)
            cur = ""
        cur += ch
    if cur:
        words.append(cur)
    return words


def scan(original: bytes, version: bytes) -> dict:
    before, after = pymupdf.open(stream=original, filetype="pdf"), pymupdf.open(stream=version, filetype="pdf")
    torn, underlines = [], []
    for pno in range(min(before.page_count, after.page_count)):
        known = {w for line in _lines(before[pno]) for w in _words(line)}
        for line in _lines(after[pno]):
            ws = _words(line)
            for a, b in zip(ws, ws[1:]):
                if a + b in known and not (a in known and b in known):
                    torn.append({"page": pno + 1, "word": a + b, "read_as": f"{a} {b}"})
        # every underline of the original still under the same text
        bline = {round(statistics.median(c.origin[1] for c in ln), 1): ln for ln in _lines(before[pno])}
        aline = {round(statistics.median(c.origin[1] for c in ln), 1): ln for ln in _lines(after[pno])}
        b_rules = textmodel.drawn_lines(before[pno])
        a_rules = textmodel.drawn_lines(after[pno])
        for y, ln in bline.items():
            size = statistics.median(c.size for c in ln)
            other = next((al for ay, al in aline.items() if abs(ay - y) <= 0.6), None)
            if other is None:
                continue
            for rule in textmodel.underlines_of(b_rules, ln, y, size):
                text = qa._under_text(rule, ln, y, size)
                ry = (rule.y0 + rule.y1) / 2
                if text and not any(abs((r.y0 + r.y1) / 2 - ry) <= 0.3 and abs(r.width - rule.width) <= 0.6
                                    and qa._under_text(r, other, y, size) == text for r in a_rules):
                    underlines.append({"page": pno + 1, "text": text})
    return {"torn_words": torn, "underlines": underlines, "defect": bool(torn or underlines)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("original", nargs="?")
    ap.add_argument("versions", nargs="*")
    ap.add_argument("--pairs", help="a JSON list of {id, original, version} paths")
    args = ap.parse_args()
    if args.pairs:
        pairs = json.loads(Path(args.pairs).read_text())
    else:
        pairs = [{"id": Path(v).name, "original": args.original, "version": v} for v in args.versions]
    for p in pairs:
        res = scan(Path(p["original"]).read_bytes(), Path(p["version"]).read_bytes())
        print(json.dumps({"id": p.get("id"), "version": p["version"], **res}, ensure_ascii=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
