#!/usr/bin/env python3
from __future__ import annotations

import csv
import json
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "seo" / "growth_board.py"

spec = __import__("importlib.util").util.spec_from_file_location("growth_board", SCRIPT)
growth_board = __import__("importlib.util").util.module_from_spec(spec)
spec.loader.exec_module(growth_board)


def row(row_id: int, **overrides: str) -> dict[str, str]:
    values = {column: "" for column in growth_board.BOARD_COLUMNS}
    values.update({
        "id": str(row_id),
        "status": "available",
        "priority": "P1",
        "lane": "technical-seo",
        "category": "investigation",
        "title": f"Task {row_id}",
        "task": f"Investigate task {row_id}",
        "evidence": "Source inspection identifies a falsifiable gap.",
        "acceptance_criteria": "Evidence and recommendation recorded.",
        "validation": "Run the named focused check.",
        "conflict_keys": f"route:/test/{row_id}",
        "created_at": "2026-07-14T00:00:00Z",
    })
    values.update(overrides)
    return values


class GrowthBoardCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.board = Path(self.temp.name) / "board.csv"

    def tearDown(self) -> None:
        self.temp.cleanup()

    def write(self, rows: list[dict[str, str]]) -> None:
        with open(self.board, "w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=growth_board.BOARD_COLUMNS, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)

    def run_cli(self, *args: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(SCRIPT), "--board", str(self.board), *args],
            text=True,
            capture_output=True,
        )

    def test_twenty_parallel_claims_are_unique(self) -> None:
        self.write([row(index) for index in range(1, 21)])

        def claim(index: int) -> subprocess.CompletedProcess:
            return self.run_cli("claim", "--agent", f"agent-{index:02d}")

        with ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(claim, range(1, 21)))

        self.assertTrue(all(result.returncode == 0 for result in results), results)
        claimed = [json.loads(result.stdout)["row"] for result in results]
        self.assertEqual(len({item["id"] for item in claimed}), 20)
        self.assertEqual(len({item["claim_token"] for item in claimed}), 20)
        self.assertEqual(self.run_cli("doctor").returncode, 0)

    def test_conflict_key_blocks_second_claim(self) -> None:
        self.write([
            row(1, conflict_keys="file:client/data/seo/blog-posts.js"),
            row(2, conflict_keys="file:client/data/seo/blog-posts.js"),
        ])
        first = self.run_cli("claim", "--agent", "agent-a")
        second = self.run_cli("claim", "--agent", "agent-b")
        self.assertEqual(first.returncode, 0, first.stderr)
        self.assertEqual(second.returncode, 3, second.stderr)
        self.assertEqual(second.stdout.strip(), "NOCLAIM")

    def test_parent_conflict_scope_blocks_child(self) -> None:
        self.write([
            row(1, conflict_keys="family:templates/**"),
            row(2, conflict_keys="family:templates/form-101"),
        ])
        self.assertEqual(self.run_cli("claim", "--agent", "agent-a").returncode, 0)
        self.assertEqual(self.run_cli("claim", "--agent", "agent-b").returncode, 3)

    def test_dependency_must_be_done(self) -> None:
        self.write([
            row(1, status="blocked"),
            row(2, depends_on="1"),
            row(3),
        ])
        claimed = json.loads(self.run_cli("claim", "--agent", "agent-a").stdout)["row"]
        self.assertEqual(claimed["id"], "3")

    def test_wrong_token_is_refused(self) -> None:
        self.write([row(1)])
        claimed = json.loads(self.run_cli("claim", "--agent", "agent-a").stdout)["row"]
        result = self.run_cli(
            "start", "--id", claimed["id"], "--agent", "agent-a", "--token", "wrong-token",
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("REFUSED", result.stderr)

    def test_claim_start_submit_done_lifecycle(self) -> None:
        self.write([row(1)])
        claimed = json.loads(self.run_cli("claim", "--agent", "agent-a").stdout)["row"]
        owner = ("--id", "1", "--agent", "agent-a", "--token", claimed["claim_token"])
        self.assertEqual(self.run_cli("start", *owner).returncode, 0)
        self.assertEqual(self.run_cli("heartbeat", *owner).returncode, 0)
        self.assertEqual(self.run_cli("submit", *owner, "--result", "commit abc123; tests green").returncode, 0)
        self.assertEqual(self.run_cli("done", *owner).returncode, 0)
        self.assertEqual(self.run_cli("doctor").returncode, 0)

    def test_expired_claim_requires_explicit_reap(self) -> None:
        self.write([row(
            1,
            status="investigating",
            claim_agent="dead-agent",
            claim_token="dead-token",
            claimed_at="2026-07-13T00:00:00Z",
            heartbeat_at="2026-07-13T00:00:00Z",
            lease_expires_at="2026-07-13T00:30:00Z",
            worktree="/tmp/dead-worktree",
            branch="seo/dead-agent",
        )])
        inspection = self.run_cli("reap-expired")
        self.assertEqual(inspection.returncode, 2)
        self.assertIn('"id": "1"', inspection.stdout)
        self.assertEqual(self.run_cli("reap-expired", "--force").returncode, 0)
        replacement = self.run_cli("claim", "--agent", "replacement-agent")
        self.assertEqual(replacement.returncode, 0, replacement.stderr)


class ConflictTests(unittest.TestCase):
    def test_unrelated_keys_do_not_overlap(self) -> None:
        self.assertFalse(growth_board.conflict_keys_overlap("route:/tools/a", "route:/tools/b"))

    def test_exact_and_parent_keys_overlap(self) -> None:
        self.assertTrue(growth_board.conflict_keys_overlap("config:nuxt", "config:nuxt"))
        self.assertTrue(growth_board.conflict_keys_overlap("family:tools/**", "family:tools/signature-maker"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
