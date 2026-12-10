#!/usr/bin/env python3
"""Cover boards that are wider than the core five columns.

The competitive boards (docs/seo/seo-competitor-attack-board-2026-08.csv and its
organic-growth sibling) carry 20 columns and semantic ids such as CMP-TOFSY.
Two properties have to hold or a wave of agents destroys the board on its first
claim:

1. Every extra column survives a read-modify-write. `write()` originally wrote
   the five core FIELDS unconditionally, silently deleting the 15 columns that
   carry the actual research context.
2. Semantic ids sort and claim without raising. The claim path originally did
   `int(row["id"])`, which raises ValueError on CMP-TOFSY, so no agent could
   claim any row at all.
"""
from __future__ import annotations

import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "seo" / "seo_board.py"

WIDE_FIELDS = [
    "id", "status", "priority", "cluster", "intent", "title", "description",
    "context", "seen_on_competitors", "urls", "target_url", "primary_keyword",
    "secondary_keywords", "differentiator", "proof_points", "cta",
    "internal_links", "success_metric", "effort", "notes",
]


def wide_row(row_id: str, status: str = "todo") -> dict[str, str]:
    values = {field: f"{field}-{row_id}" for field in WIDE_FIELDS}
    values["id"] = row_id
    values["status"] = status
    values["notes"] = ""
    return values


def wide_board(tmp: Path, ids: list[str]) -> Path:
    path = tmp / "wide.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=WIDE_FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(wide_row(i) for i in ids)
    return path


def run(path: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--board", str(path), *args],
        capture_output=True, text=True,
    )


def read(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


class WideBoardTests(unittest.TestCase):
    def test_claim_survives_semantic_ids(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = wide_board(Path(tmp), ["CMP-TOFSY", "CMP-WIXFORMS"])
            result = run(path, "claim", "--agent", "a1")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("CLAIMED", result.stdout)

    def test_claim_preserves_every_column(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = wide_board(Path(tmp), ["CMP-TOFSY", "VERT-HR"])
            run(path, "claim", "--agent", "a1")
            rows = read(path)
            self.assertEqual(len(rows[0]), len(WIDE_FIELDS))
            for field in WIDE_FIELDS:
                if field in {"id", "status", "notes"}:
                    continue
                self.assertTrue(
                    all(r[field] for r in rows),
                    f"column {field} was emptied by a claim",
                )

    def test_claim_prints_the_research_columns(self):
        """An agent that cannot see `context` writes content the row forbids."""
        with tempfile.TemporaryDirectory() as tmp:
            path = wide_board(Path(tmp), ["CMP-TOFSY"])
            out = run(path, "claim", "--agent", "a1").stdout
            for field in ("context", "seen_on_competitors", "urls", "differentiator"):
                self.assertIn(f"{field}:", out, f"{field} missing from claim output")

    def test_random_claim_still_yields_distinct_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            ids = [f"CMP-{n}" for n in range(12)]
            path = wide_board(Path(tmp), ids)
            claimed = set()
            for n in range(12):
                out = run(path, "claim", "--agent", f"a{n}", "--random").stdout
                claimed.add(out.splitlines()[0])
            self.assertEqual(len(claimed), 12, "a row was handed out twice")

    def test_full_lifecycle_keeps_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = wide_board(Path(tmp), ["CMP-TOFSY"])
            run(path, "claim", "--agent", "a1")
            result = run(path, "done", "--id", "CMP-TOFSY", "--agent", "a1",
                         "--notes", "PR https://example.invalid/pr/1")
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = read(path)
            self.assertEqual(rows[0]["status"], "done")
            self.assertEqual(len(rows[0]), len(WIDE_FIELDS))
            self.assertTrue(rows[0]["urls"])

    def test_add_generates_a_non_colliding_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = wide_board(Path(tmp), ["CMP-TOFSY", "VERT-HR"])
            result = run(path, "add", "--agent", "a1", "--title", "T",
                         "--description", "D")
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = read(path)
            self.assertEqual(len({r["id"] for r in rows}), len(rows))
            self.assertEqual(len(rows[-1]), len(WIDE_FIELDS))

    def test_narrow_board_is_unaffected(self):
        """The original 5-column master board must keep working unchanged."""
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "narrow.csv"
            fields = ["id", "status", "title", "description", "notes"]
            with path.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
                writer.writeheader()
                writer.writerow({"id": "1", "status": "todo", "title": "T",
                                 "description": "D", "notes": ""})
            run(path, "claim", "--agent", "a1")
            rows = read(path)
            self.assertEqual(list(rows[0].keys()), fields)
            self.assertEqual(rows[0]["status"], "in progress")


if __name__ == "__main__":
    unittest.main()
