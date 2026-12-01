#!/usr/bin/env python3
"""Tests for the GSC-loop -> task-board `triage` bridge in plan_task.py.

No pytest dependency — pure stdlib unittest so it runs anywhere:

    /opt/homebrew/bin/python3 scripts/seo/test_plan_task_triage.py
    /opt/homebrew/bin/python3 -m unittest scripts.seo.test_plan_task_triage -v

Covers the operational guarantees of the weekly loop:
  * already-owned striking-distance queries are skipped (no spam rows),
  * mapped-but-uncovered queries are flagged as candidates,
  * `--apply` appends one well-formed 'added by agent' row per gap, and
  * re-running is idempotent (a written term is recognised as owned).
"""
from __future__ import annotations

import csv
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PLAN_TASK = REPO_ROOT / "scripts" / "seo" / "plan_task.py"

# plan_task.py is a script, not a package — load it by path to reach its helpers.
_spec = importlib.util.spec_from_file_location("plan_task", PLAN_TASK)
plan_task = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(plan_task)

HEADER = ["id", "status", "title", "task", "additional information"]


def _write_csv(path: Path, rows: list[list[str]]) -> None:
    with open(path, "w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
        w.writerow(HEADER)
        w.writerows(rows)


def _read_rows(path: Path) -> list[list[str]]:
    with open(path, encoding="utf-8", newline="") as fh:
        return [r for r in csv.reader(fh) if r]


class ClassifyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.data = [
            ["17", "done", "Win 'טופס 101 להדפסה'", "rewrite /templates/form-101 title", "biggest keyword"],
            ["31", "done", "form-161 severance", "Expand /blog/form-161-explained", "HR cluster"],
        ]

    def test_owned_by_canonical_path(self) -> None:
        owned, cand, unm = plan_task.classify_loop_queries(
            [{"term": "טופס 101 דיגיטלי", "canonical": "/templates/form-101"}], self.data)
        self.assertEqual([o["matchedId"] for o in owned], ["17"])
        self.assertEqual((len(cand), len(unm)), (0, 0))

    def test_owned_by_exact_term_when_canonical_missing(self) -> None:
        owned, cand, unm = plan_task.classify_loop_queries(
            [{"term": "טופס 101 להדפסה", "canonical": "/not/a/real/page"}], self.data)
        self.assertEqual(len(owned), 1)

    def test_mapped_but_uncovered_is_candidate(self) -> None:
        owned, cand, unm = plan_task.classify_loop_queries(
            [{"term": "ביטוי חדש", "canonical": "/templates/form-999"}], self.data)
        self.assertEqual((len(owned), len(cand), len(unm)), (0, 1, 0))

    def test_no_canonical_is_unmapped(self) -> None:
        owned, cand, unm = plan_task.classify_loop_queries(
            [{"term": "ביטוי בלי בעלים", "canonical": None}], self.data)
        self.assertEqual((len(owned), len(cand), len(unm)), (0, 0, 1))


class TriageCliTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.csv = Path(self._tmp.name) / "plan.csv"
        _write_csv(self.csv, [
            ["1", "done", "Win 101", "owns /templates/form-101", "x"],
            ["2", "", "Other", "owns /templates/form-116", "y"],
        ])

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _run(self, payload: dict, *extra: str) -> subprocess.CompletedProcess:
        return subprocess.run(
            [sys.executable, str(PLAN_TASK), "--file", str(self.csv), "triage", *extra],
            input=json.dumps(payload), text=True, capture_output=True,
        )

    def test_dry_run_adds_nothing(self) -> None:
        payload = {"ok": True, "meta": {"latest": "w"}, "queries": [
            {"term": "ביטוי חדש", "canonical": "/templates/form-999",
             "impressions": 50, "position": 12.3, "action": "ctr:title-meta-rewrite"}]}
        before = len(_read_rows(self.csv))
        r = self._run(payload)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("candidate=1", r.stdout)
        self.assertEqual(len(_read_rows(self.csv)), before)

    def test_apply_appends_one_row_then_is_idempotent(self) -> None:
        payload = {"ok": True, "meta": {"latest": "w"}, "queries": [
            {"term": "ביטוי חדש לגמרי", "canonical": "/templates/form-999",
             "impressions": 50, "position": 12.3, "action": "ctr:title-meta-rewrite"}]}
        before = len(_read_rows(self.csv))
        r1 = self._run(payload, "--apply", "--agent", "agent-test")
        self.assertEqual(r1.returncode, 0, r1.stderr)
        rows = _read_rows(self.csv)
        self.assertEqual(len(rows), before + 1)
        new = rows[-1]
        self.assertEqual(new[0], "3")                       # id = max + 1
        self.assertEqual(new[1], "added by agent")
        self.assertIn("form-999", " ".join(new))
        # Second run: the term now lives in a row -> owned -> never duplicated.
        r2 = self._run(payload, "--apply", "--agent", "agent-test")
        self.assertEqual(r2.returncode, 0, r2.stderr)
        self.assertIn("owned=1", r2.stdout)
        self.assertEqual(len(_read_rows(self.csv)), before + 1)

    def test_apply_requires_agent(self) -> None:
        r = self._run({"ok": True, "meta": {}, "queries": []}, "--apply")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("requires --agent", r.stderr)

    def test_failed_loop_payload_is_a_noop(self) -> None:
        before = len(_read_rows(self.csv))
        r = self._run({"ok": False, "reason": "no-dumps"})
        self.assertEqual(r.returncode, 0)
        self.assertIn("NOLOOP", r.stdout)
        self.assertEqual(len(_read_rows(self.csv)), before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
