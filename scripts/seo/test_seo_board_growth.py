#!/usr/bin/env python3
"""Cover the growth-board additions: needs-manual, gating, show and add --field.

The 2026-10 growth board is worked by many agents at once and ends with a
human doing the parts no agent can (verifying a property, sending outreach,
approving copy). Four behaviours make that safe:

1. `manual` records "shipped, but a person must finish" without lying that the
   row is done, and it satisfies dependants because the code they need exists.
2. `depends_on` holds a row back until its prerequisites ship, so a wave cannot
   start building on work that does not exist yet.
3. `conflict_keys` keeps two agents off the same surface at the same time,
   which otherwise ends in a rebase conflict twenty minutes into preflight.
4. `add --field` lets an agent file a follow-up with the same context columns
   the seeded rows carry, instead of a bare title nobody can act on.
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

FIELDS = ["id", "status", "priority", "title", "description", "ticket",
          "depends_on", "conflict_keys", "notes"]


def row(row_id: str, status: str = "todo", depends_on: str = "",
        conflict_keys: str = "", notes: str = "") -> dict[str, str]:
    return {
        "id": row_id,
        "status": status,
        "priority": "P1",
        "title": f"Task {row_id}",
        "description": f"Description {row_id}",
        "ticket": f"/tmp/tickets/{row_id}.md",
        "depends_on": depends_on,
        "conflict_keys": conflict_keys,
        "notes": notes,
    }


def board(tmp: Path, rows: list[dict[str, str]]) -> Path:
    path = tmp / "growth.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return path


def run(path: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--board", str(path), *args],
        capture_output=True, text=True,
    )


def read(path: Path) -> dict[str, dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as handle:
        return {r["id"]: r for r in csv.DictReader(handle)}


class NeedsManualTests(unittest.TestCase):
    def test_manual_records_status_and_the_human_remainder(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            run(path, "claim", "--agent", "a1")
            result = run(path, "manual", "--id", "1", "--agent", "a1",
                         "--notes", "verify the property in Bing Webmaster Tools")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("NEEDS MANUAL 1", result.stdout)
            got = read(path)["1"]
            self.assertEqual(got["status"], "needs manual")
            self.assertIn("verify the property in Bing Webmaster Tools", got["notes"])

    def test_manual_requires_notes(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            run(path, "claim", "--agent", "a1")
            for args in ((), ("--notes", ""), ("--notes", "   ")):
                with self.subTest(args=args):
                    result = run(path, "manual", "--id", "1", "--agent", "a1", *args)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertEqual(read(path)["1"]["status"], "in progress")

    def test_manual_is_refused_for_a_row_held_by_someone_else(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            run(path, "claim", "--agent", "a1")
            result = run(path, "manual", "--id", "1", "--agent", "a2", "--notes", "x")
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(read(path)["1"]["status"], "in progress")

    def test_needs_manual_is_not_claimable_and_can_be_closed_by_the_holder(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            run(path, "claim", "--agent", "a1")
            run(path, "manual", "--id", "1", "--agent", "a1", "--notes", "send outreach")
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a2").stdout)
            result = run(path, "done", "--id", "1", "--agent", "a1", "--notes", "owner sent it")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(read(path)["1"]["status"], "done")


class DependencyTests(unittest.TestCase):
    def test_claim_skips_a_row_whose_dependency_is_unfinished(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1", status="in progress", notes="claimed x agent=a0"),
                                     row("2", depends_on="1"), row("3")])
            out = run(path, "claim", "--agent", "a1").stdout
            self.assertIn("CLAIMED 3", out)
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a2").stdout)

    def test_done_and_needs_manual_both_release_dependants(self):
        for status in ("done", "needs manual"):
            with self.subTest(status=status), tempfile.TemporaryDirectory() as tmp:
                path = board(Path(tmp), [row("1", status=status), row("2", depends_on="1")])
                self.assertIn("CLAIMED 2", run(path, "claim", "--agent", "a1").stdout)

    def test_every_dependency_must_be_satisfied(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1", status="done"), row("2", status="error"),
                                     row("3", depends_on="1, 2")])
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a1").stdout)

    def test_unknown_dependency_holds_the_row_back(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1", depends_on="99")])
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a1").stdout)

    def test_claim_by_id_respects_gating_unless_forced(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1"), row("2", depends_on="1")])
            refused = run(path, "claim", "--agent", "a1", "--id", "2")
            self.assertEqual(refused.returncode, 3)
            self.assertIn("waiting on 1", refused.stdout)
            forced = run(path, "claim", "--agent", "a1", "--id", "2", "--force")
            self.assertEqual(forced.returncode, 0, forced.stderr)
            self.assertEqual(read(path)["2"]["status"], "in progress")


class ConflictKeyTests(unittest.TestCase):
    def test_two_agents_never_hold_the_same_surface(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1", conflict_keys="pricing-page"),
                                     row("2", conflict_keys="homepage, pricing-page"),
                                     row("3", conflict_keys="templates-detail")])
            self.assertIn("CLAIMED 1", run(path, "claim", "--agent", "a1").stdout)
            self.assertIn("CLAIMED 3", run(path, "claim", "--agent", "a2").stdout)
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a3").stdout)
            run(path, "done", "--id", "1", "--agent", "a1")
            self.assertIn("CLAIMED 2", run(path, "claim", "--agent", "a3").stdout)

    def test_random_claims_respect_the_gates(self):
        with tempfile.TemporaryDirectory() as tmp:
            rows = [row(str(n), conflict_keys="shared") for n in range(1, 6)]
            path = board(Path(tmp), rows)
            claimed = [run(path, "claim", "--agent", f"a{n}", "--random").stdout for n in range(5)]
            self.assertEqual(sum("CLAIMED" in out for out in claimed), 1)


class ShowListAddTests(unittest.TestCase):
    def test_show_prints_every_column_and_claimability(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1"), row("2", depends_on="1")])
            out = run(path, "show", "--id", "2").stdout
            for field in FIELDS:
                self.assertIn(f"{field}:", out)
            self.assertIn("claimable: no (waiting on 1)", out)

    def test_list_explains_why_a_todo_row_is_held(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1"), row("2", depends_on="1")])
            out = run(path, "list").stdout
            self.assertIn("(waiting on 1)", out)

    def test_add_fills_existing_context_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            result = run(path, "add", "--agent", "a1", "--title", "Follow-up",
                         "--description", "Why it matters",
                         "--field", "priority=P0", "--field", "ticket=/tmp/t/2.md",
                         "--field", "depends_on=1")
            self.assertEqual(result.returncode, 0, result.stderr)
            got = read(path)["2"]
            self.assertEqual(got["priority"], "P0")
            self.assertEqual(got["ticket"], "/tmp/t/2.md")
            self.assertEqual(got["status"], "todo (by agent)")
            self.assertIn("NOCLAIM", run(path, "claim", "--agent", "a2", "--id", "2").stdout)

    def test_add_refuses_unknown_and_managed_columns(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row("1")])
            for bad in ("nonexistent=1", "status=done", "id=7", "noequals"):
                with self.subTest(field=bad):
                    result = run(path, "add", "--agent", "a1", "--title", "T",
                                 "--description", "D", "--field", bad)
                    self.assertNotEqual(result.returncode, 0)
            self.assertEqual(len(read(path)), 1)

    def test_board_without_gating_columns_is_unaffected(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "narrow.csv"
            fields = ["id", "status", "title", "description", "notes"]
            with path.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
                writer.writeheader()
                writer.writerow({"id": "1", "status": "todo", "title": "T",
                                 "description": "D", "notes": ""})
            self.assertIn("CLAIMED 1", run(path, "claim", "--agent", "a1").stdout)
            with path.open(newline="", encoding="utf-8") as handle:
                self.assertEqual(list(next(csv.DictReader(handle)).keys()), fields)


if __name__ == "__main__":
    unittest.main()
