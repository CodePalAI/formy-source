#!/usr/bin/env python3
"""Cover the two triage subcommands, list and drop.

seo_board.py is the only sanctioned way to touch the shared live board, so a
capability it lacks becomes a hand-edited CSV -- which races every running
agent's read-modify-write. These tests pin the behaviour that makes triage
possible without that: reading rows, and retiring one honestly.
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

spec = __import__("importlib.util").util.spec_from_file_location("seo_board", SCRIPT)
seo_board = __import__("importlib.util").util.module_from_spec(spec)
spec.loader.exec_module(seo_board)


def board(tmp: Path, rows: list[dict[str, str]]) -> Path:
    path = tmp / "board.csv"
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=seo_board.FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    return path


def row(row_id: int, status: str = "todo", title: str = "", **over: str) -> dict[str, str]:
    values = {
        "id": str(row_id),
        "status": status,
        "title": title or f"Task {row_id}",
        "description": f"Description {row_id}",
        "notes": "",
    }
    values.update(over)
    return values


def run(path: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT), "--board", str(path), *args],
        capture_output=True, text=True,
    )


def read(path: Path) -> dict[str, dict[str, str]]:
    with path.open(encoding="utf-8") as handle:
        return {r["id"]: r for r in csv.DictReader(handle)}


class ListTest(unittest.TestCase):
    def test_filters_by_status_and_shows_every_row_by_default(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [
                row(1, "todo"), row(2, "done"), row(3, "todo (by agent)"),
            ])
            everything = run(path, "list")
            self.assertEqual(everything.returncode, 0, everything.stderr)
            self.assertIn("-- 3 row(s)", everything.stdout)

            filtered = run(path, "list", "--status", "todo,todo (by agent)")
            self.assertIn("-- 2 row(s)", filtered.stdout)
            self.assertNotIn("Task 2", filtered.stdout)

    def test_grep_matches_description_not_just_title(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [
                row(1, title="Signature cluster"),
                row(2, title="Unrelated", description="mentions signature here"),
                row(3, title="Nothing"),
            ])
            found = run(path, "list", "--grep", "SIGNATURE")
            self.assertIn("-- 2 row(s)", found.stdout)
            self.assertNotIn("Task 3", found.stdout)

    def test_long_reveals_notes_that_short_form_hides(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, notes="why it stalled")])
            self.assertNotIn("why it stalled", run(path, "list").stdout)
            self.assertIn("why it stalled", run(path, "list", "--long").stdout)


class DropTest(unittest.TestCase):
    def test_drop_records_a_decision_and_its_reason(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo (by agent)")])
            done = run(path, "drop", "--id", "1", "--agent", "coordinator",
                       "--notes", "already fixed by PR #41")
            self.assertEqual(done.returncode, 0, done.stderr)
            after = read(path)["1"]
            self.assertEqual(after["status"], "dropped")
            self.assertIn("already fixed by PR #41", after["notes"])

    def test_dropped_rows_are_never_handed_back_to_an_agent(self) -> None:
        """A dropped row that stays claimable is a row that gets worked anyway."""
        self.assertNotIn("dropped", seo_board.CLAIMABLE)
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo"), row(2, "todo")])
            run(path, "drop", "--id", "1", "--agent", "coordinator", "--notes", "no")
            for _ in range(2):
                run(path, "claim", "--agent", "a")
            self.assertEqual(read(path)["1"]["status"], "dropped")

    def test_refuses_to_drop_work_an_agent_is_holding(self) -> None:
        """Dropping live work would strand the agent's branch with no owning row."""
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "in progress")])
            blocked = run(path, "drop", "--id", "1", "--agent", "coordinator",
                          "--notes", "stale")
            self.assertNotEqual(blocked.returncode, 0)
            self.assertIn("in progress", blocked.stderr)
            self.assertEqual(read(path)["1"]["status"], "in progress")

    def test_reason_is_mandatory(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1)])
            self.assertNotEqual(run(path, "drop", "--id", "1",
                                    "--agent", "coordinator").returncode, 0)


class ReleaseTest(unittest.TestCase):
    def test_releases_a_row_held_by_someone_else(self) -> None:
        """The only interesting release is on a row the coordinator never claimed."""
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "done", notes=(
                "claimed 2026-01-01T00:00:00Z agent=seo-row-9"
                " | done 2026-01-01T09:00:00Z agent=seo-row-9"))])
            freed = run(path, "release", "--id", "1", "--agent", "coordinator",
                        "--notes", "reverted, premise was wrong")
            self.assertEqual(freed.returncode, 0, freed.stderr)
            after = read(path)["1"]
            self.assertEqual(after["status"], "todo")
            self.assertIn("was done", after["notes"])
            self.assertIn("held-by=seo-row-9", after["notes"])
            self.assertIn("reverted, premise was wrong", after["notes"])

    def test_released_row_can_be_claimed_again(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "error", notes="error agent=seo-row-1")])
            run(path, "release", "--id", "1", "--agent", "coordinator")
            run(path, "claim", "--agent", "seo-row-1b")
            self.assertEqual(read(path)["1"]["status"], "in progress")


class ListHolderTest(unittest.TestCase):
    def test_in_progress_rows_show_who_holds_them(self) -> None:
        """Row ids are unique by construction, so only the holder can reveal a
        double-claim -- the check run right after launching a wave."""
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo"), row(2, "todo")])
            run(path, "claim", "--agent", "seo-row-1", "--id", "1")
            run(path, "claim", "--agent", "seo-row-1", "--id", "2")
            out = run(path, "list", "--status", "in progress").stdout
            self.assertEqual(out.count("[seo-row-1]"), 2)

    def test_no_holder_shown_for_unclaimed_rows(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo")])
            self.assertNotIn("[", run(path, "list").stdout.splitlines()[0])


class ReapGuardTest(unittest.TestCase):
    def test_short_lease_refuses_and_changes_nothing(self) -> None:
        """reap --minutes 0 mid-wave would return every live agent's row to todo."""
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo"), row(2, "todo")])
            run(path, "claim", "--agent", "seo-row-1", "--id", "1")
            run(path, "claim", "--agent", "seo-row-2", "--id", "2")
            refused = run(path, "reap", "--minutes", "0")
            self.assertNotEqual(refused.returncode, 0)
            self.assertIn("release --id N", refused.stderr)
            after = read(path)
            self.assertEqual(after["1"]["status"], "in progress")
            self.assertEqual(after["2"]["status"], "in progress")

    def test_force_still_allows_it(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo")])
            run(path, "claim", "--agent", "seo-row-1", "--id", "1")
            forced = run(path, "reap", "--minutes", "0", "--force")
            self.assertEqual(forced.returncode, 0, forced.stderr)
            self.assertEqual(read(path)["1"]["status"], "todo")

    def test_default_lease_is_unaffected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = board(Path(tmp), [row(1, "todo")])
            run(path, "claim", "--agent", "seo-row-1", "--id", "1")
            kept = run(path, "reap")
            self.assertEqual(kept.returncode, 0, kept.stderr)
            self.assertEqual(read(path)["1"]["status"], "in progress")


if __name__ == "__main__":
    unittest.main()
