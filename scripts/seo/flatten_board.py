#!/usr/bin/env python3
"""Fold a rich SEO brief board into the 5-column shape seo_board.py accepts.

seo_board.py enforces FIELDS = id,status,title,description,notes and its write()
rebuilds every row as {k: row.get(k, "") for k in FIELDS} — so any extra column
is silently destroyed the first time the board is mutated. The competitive and
organic boards carry ~20 columns of brief material that must survive that.

This script merges the extra columns into `notes` as labelled blocks, so an
agent reading the flattened board still gets the full brief and nothing is lost
when the board is next written.

Usage:
    python3 scripts/seo/flatten_board.py docs/seo/seo-competitor-attack-board-2026-08.csv
    python3 scripts/seo/flatten_board.py <in.csv> --out /path/to/board.csv --prefix CMP

The flattened file is written next to the source as <name>.flat.csv unless
--out is given.
"""

import argparse
import csv
import pathlib
import sys

BOARD_FIELDS = ["id", "status", "title", "description", "notes"]

# Order matters — this is the order an agent reads the brief in.
FOLDED = [
    ("context", "CONTEXT"),
    ("seen_on_competitors", "SEEN ON COMPETITORS"),
    ("urls", "URLS"),
    ("target_url", "TARGET URL"),
    ("primary_keyword", "PRIMARY KEYWORD"),
    ("secondary_keywords", "SECONDARY KEYWORDS"),
    ("intent", "INTENT"),
    ("cluster", "CLUSTER"),
    ("priority", "PRIORITY"),
    ("effort", "EFFORT"),
    ("differentiator", "DIFFERENTIATOR"),
    ("proof_points", "PROOF POINTS"),
    ("cta", "CTA"),
    ("internal_links", "INTERNAL LINKS"),
    ("success_metric", "SUCCESS METRIC"),
    ("notes", "NOTES"),
]


def flatten(row, prefix=None):
    blocks = []
    for key, label in FOLDED:
        value = (row.get(key) or "").strip()
        if value:
            blocks.append(f"{label}: {value}")

    row_id = row.get("id", "").strip()
    if prefix and not row_id.startswith(prefix):
        row_id = f"{prefix}-{row_id}"

    return {
        "id": row_id,
        "status": (row.get("status") or "todo").strip(),
        "title": (row.get("title") or "").strip(),
        "description": (row.get("description") or "").strip(),
        "notes": "\n\n".join(blocks),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=pathlib.Path)
    parser.add_argument("--out", type=pathlib.Path, default=None)
    parser.add_argument(
        "--prefix",
        default=None,
        help="Prepend to every id, to keep ids unique when merging into a shared board.",
    )
    args = parser.parse_args(argv)

    if not args.source.exists():
        parser.error(f"no such file: {args.source}")

    with args.source.open(encoding="utf-8", newline="") as fh:
        rows = [flatten(row, args.prefix) for row in csv.DictReader(fh)]

    ids = [r["id"] for r in rows]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        print(f"warning: duplicate ids after flattening: {sorted(duplicates)}", file=sys.stderr)

    out = args.out or args.source.with_suffix(".flat.csv")
    with out.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=BOARD_FIELDS, quoting=csv.QUOTE_MINIMAL, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)

    print(f"{out}: {len(rows)} rows flattened to {len(BOARD_FIELDS)} columns")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
