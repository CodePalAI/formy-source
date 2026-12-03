#!/usr/bin/env python3
"""Atomic task-board operations for the SEO action-plan CSV.

This tool exists to let MANY agents work the same action-plan CSV at once
WITHOUT races. Every read-modify-write is serialized behind an exclusive
advisory file lock (fcntl.flock LOCK_EX), so two agents can never claim the
same row or clobber each other's writes.

CSV schema (columns):
    id, status, title, task, additional information

    id      : stable 1-based counter, never reused (assigned by `migrate`).
    status  : ''            -> available (claimable)
              'in progress' -> claimed by an agent
              'done'        -> completed
              'error'       -> failed, needs a human
              'added by agent' -> a suggestion an agent appended (not started)

The CLAIM step picks a RANDOM available row (defence-in-depth on top of the
lock) and atomically flips it to 'in progress', printing the full row so the
agent needs only one call to claim + read its task.

Usage (run from the repo root):
    python3 scripts/seo/plan_task.py migrate
    python3 scripts/seo/plan_task.py claim  --agent <AGENT_ID>
    python3 scripts/seo/plan_task.py done   --id <N> --agent <AGENT_ID>
    python3 scripts/seo/plan_task.py error  --id <N> --agent <AGENT_ID>
    python3 scripts/seo/plan_task.py add    --title "..." --task "..." --info "..."
    python3 scripts/seo/plan_task.py status
    python3 scripts/seo/plan_task.py reset-inprogress      # ONLY between batches
    ( cd client && node scripts/seo-opportunity-loop.mjs --json ) \
        | python3 scripts/seo/plan_task.py triage            # dry-run: GSC loop -> plan
    ( cd client && node scripts/seo-opportunity-loop.mjs --json ) \
        | python3 scripts/seo/plan_task.py triage --apply --agent <AGENT_ID>

The `triage` step closes the weekly loop: it reads the striking-distance JSON
emitted by `client/scripts/seo-opportunity-loop.mjs` and decides, for each
Hebrew query in the pos 8-25 band, whether the action plan already OWNS it
(its canonical page or exact term already appears in a row) or whether it is a
genuine gap. Owned queries are skipped (recrawl + monitor); real gaps become
'added by agent' rows — but only with `--apply`. Default is a dry-run so a
human reviews before the board grows. Idempotent: a term written into a row is
recognised as owned on the next run, so re-running weekly never duplicates.

Exit codes: 0 ok / no-op, 2 refused (state mismatch), 3 nothing available.
"""
from __future__ import annotations

import argparse
import csv
import fcntl
import io
import json
import os
import random
import sys

DEFAULT_FILE = "docs/seo/seo-action-plan-100-2026-06-28.csv"
COLUMNS = ["id", "status", "title", "task", "additional information"]
LEGACY_COLUMNS = ["status", "title", "task", "additional information"]

AVAILABLE = ""
IN_PROGRESS = "in progress"
DONE = "done"
ERROR = "error"
ADDED = "added by agent"


def _detect_lineterminator(raw: bytes) -> str:
    return "\r\n" if b"\r\n" in raw else "\n"


def _parse(text: str) -> list[list[str]]:
    # Drop fully-empty rows (e.g. a trailing blank line) so they never get an id.
    return [r for r in csv.reader(io.StringIO(text)) if r and any(c.strip() for c in r)]


def _serialize(rows: list[list[str]], lineterminator: str) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator=lineterminator, quoting=csv.QUOTE_MINIMAL)
    writer.writerows(rows)
    return buf.getvalue()


def _open_locked(path: str):
    if not os.path.exists(path):
        sys.exit(f"ERROR: file not found: {path} (run from the repo root)")
    f = open(path, "r+", encoding="utf-8", newline="")
    fcntl.flock(f, fcntl.LOCK_EX)
    return f


def _read_all(f) -> tuple[list[list[str]], str]:
    f.seek(0)
    text = f.read()
    raw = text.encode("utf-8")
    return _parse(text), _detect_lineterminator(raw)


def _write_all(f, rows: list[list[str]], lineterminator: str) -> None:
    out = _serialize(rows, lineterminator)
    f.seek(0)
    f.write(out)
    f.truncate()
    f.flush()
    os.fsync(f.fileno())


def _is_migrated(rows: list[list[str]]) -> bool:
    return bool(rows) and rows[0][:5] == COLUMNS


def _require_migrated(rows: list[list[str]]) -> None:
    if not _is_migrated(rows):
        sys.exit("ERROR: CSV not migrated yet. Run: python3 scripts/seo/plan_task.py migrate")


def _status_of(row: list[str]) -> str:
    return row[1] if len(row) > 1 else ""


def _validate(rows: list[list[str]]) -> None:
    bad = [i for i, r in enumerate(rows) if len(r) != len(COLUMNS)]
    if bad:
        sys.exit(f"ERROR: rows with wrong column count at indices {bad[:10]} (expected {len(COLUMNS)})")


# --------------------------------------------------------------------------- #
# subcommands
# --------------------------------------------------------------------------- #
def cmd_migrate(args) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        if not rows:
            sys.exit("ERROR: empty CSV")
        if _is_migrated(rows):
            header, data = rows[0], rows[1:]
        elif rows[0][:4] == LEGACY_COLUMNS:
            header = COLUMNS[:]
            data = [["", *r] for r in rows[1:]]
        else:
            sys.exit(f"ERROR: unrecognised header: {rows[0]!r}")
        # (Re)assign a clean, sequential, 1-based id to every data row.
        for i, r in enumerate(data, start=1):
            r[0] = str(i)
        new_rows = [header, *data]
        _validate(new_rows)
        _write_all(f, new_rows, lt)
        print(f"migrated: {len(data)} data rows numbered 1..{len(data)} (lineterminator={lt!r})")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def cmd_claim(args) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_migrated(rows)
        data = rows[1:]
        available = [r for r in data if _status_of(r) == AVAILABLE]
        if not available:
            print("NOCLAIM")
            return 3
        row = random.choice(available)
        row[1] = IN_PROGRESS
        _write_all(f, rows, lt)
        payload = {
            "claimed": int(row[0]),
            "agent": args.agent,
            "title": row[2],
            "task": row[3],
            "info": row[4],
        }
        print(f"CLAIMED {row[0]}")
        print(json.dumps(payload, ensure_ascii=False))
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def _set_status(args, target_id: int, new_status: str, allowed_from: set[str]) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_migrated(rows)
        match = next((r for r in rows[1:] if r and r[0] == str(target_id)), None)
        if match is None:
            sys.exit(f"ERROR: no row with id {target_id}")
        current = _status_of(match)
        if current == new_status:
            print(f"NOOP {target_id} already {new_status}")
            return 0
        if current not in allowed_from:
            print(f"REFUSED {target_id} is '{current}', expected one of {sorted(allowed_from)}")
            return 2
        match[1] = new_status
        _write_all(f, rows, lt)
        print(f"{new_status.upper().replace(' ', '_')} {target_id} (agent={args.agent})")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def cmd_done(args) -> int:
    return _set_status(args, args.id, DONE, allowed_from={IN_PROGRESS})


def cmd_error(args) -> int:
    return _set_status(args, args.id, ERROR, allowed_from={IN_PROGRESS, AVAILABLE})


def cmd_add(args) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_migrated(rows)
        max_id = max((int(r[0]) for r in rows[1:] if r and r[0].isdigit()), default=0)
        new_id = max_id + 1
        rows.append([str(new_id), ADDED, args.title, args.task, args.info])
        _validate(rows)
        _write_all(f, rows, lt)
        print(f"ADDED {new_id}")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def cmd_status(args) -> int:
    if not os.path.exists(args.file):
        sys.exit(f"ERROR: file not found: {args.file}")
    f = open(args.file, "r", encoding="utf-8", newline="")
    fcntl.flock(f, fcntl.LOCK_SH)
    try:
        rows = _parse(f.read())
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()
    _require_migrated(rows)
    data = rows[1:]
    from collections import Counter

    counts = Counter(_status_of(r) for r in data)
    labels = {AVAILABLE: "available", IN_PROGRESS: "in progress", DONE: "done", ERROR: "error", ADDED: "added by agent"}
    print(f"total data rows: {len(data)}")
    for key in (AVAILABLE, IN_PROGRESS, DONE, ERROR, ADDED):
        print(f"  {labels[key]:14}: {counts.get(key, 0)}")
    avail_ids = [r[0] for r in data if _status_of(r) == AVAILABLE]
    print(f"available ids (first 15): {avail_ids[:15]}")
    return 0


def cmd_reset_inprogress(args) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_migrated(rows)
        n = 0
        for r in rows[1:]:
            if _status_of(r) == IN_PROGRESS:
                r[1] = AVAILABLE
                n += 1
        _write_all(f, rows, lt)
        print(f"reset {n} 'in progress' row(s) back to available")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


# --------------------------------------------------------------------------- #
# triage: bridge the weekly GSC striking-distance loop into the task board
# --------------------------------------------------------------------------- #
def _norm(s: str) -> str:
    """Lowercase + collapse whitespace for stable substring matching."""
    return " ".join(str(s or "").lower().split())


def _row_text(row: list[str]) -> str:
    return _norm(f"{row[2]} {row[3]} {row[4]}") if len(row) >= 5 else ""


def _row_covering(data: list[list[str]], needle: str) -> str | None:
    """Return the id of the first row whose text contains `needle`, else None."""
    needle = _norm(needle)
    if not needle:
        return None
    for r in data:
        if needle in _row_text(r):
            return r[0]
    return None


def classify_loop_queries(queries: list[dict], data: list[list[str]]):
    """Split GSC-loop striking-distance queries into owned / candidate / unmapped.

    A query is *already owned* when its canonical page OR its exact term already
    appears in any plan row — so a re-run never re-adds it (idempotent). A query
    with a canonical page but no covering row is a *candidate* (real gap on a
    known page). A query with no canonical owner is *unmapped* (decide owner).
    """
    owned, candidate, unmapped = [], [], []
    for q in queries:
        if not isinstance(q, dict):
            continue
        term = q.get("term", "")
        canonical = q.get("canonical") or ""
        match = _row_covering(data, canonical) if canonical else None
        if match is None:
            match = _row_covering(data, term)
        if match is not None:
            owned.append({**q, "matchedId": match})
        elif canonical:
            candidate.append(q)
        else:
            unmapped.append(q)
    return owned, candidate, unmapped


def _triage_task_row(q: dict) -> tuple[str, str, str]:
    """Build a concise (title, task, info) for a striking-distance gap query."""
    term = q.get("term", "")
    canonical = q.get("canonical") or ""
    impr = q.get("impressions")
    pos = q.get("position")
    action = q.get("action") or ""
    pos_s = f"{pos:.1f}" if isinstance(pos, (int, float)) else "?"
    impr_s = str(impr) if isinstance(impr, (int, float)) else "?"
    if canonical:
        title = f"GSC striking distance: lift '{term}' on {canonical}"
        task = (
            f"Query '{term}' sits in the striking-distance band (pos {pos_s}) on "
            f"{canonical} with no dedicated plan row. Apply the loop action "
            f"'{action}': front-load the Hebrew intent + year in the title/meta, "
            f"tighten the H1 and visible FAQ, and add inbound contextual links. "
            f"Keep one canonical owner (no cannibalization)."
        )
    else:
        title = f"GSC striking distance: assign an owner for '{term}'"
        task = (
            f"Query '{term}' is in the striking-distance band (pos {pos_s}) with no "
            f"canonical owner in keyword-map.json. Decide the owner (existing page "
            f"vs net-new) and apply '{action}', avoiding cannibalization."
        )
    info = (
        f"Auto-triaged from `npm run seo:gsc:loop`. ~{impr_s} impr, pos {pos_s}, "
        f"CTR <1%. Promote via docs/seo/decision-log/<date>.md before editing. "
        f"Canonical: {canonical or 'unmapped'}."
    )
    return title, task, info


def cmd_triage(args) -> int:
    # Read the loop's --json payload from a file (--in) or stdin.
    src = getattr(args, "infile", "-")
    try:
        if src and src != "-":
            with open(src, encoding="utf-8") as fh:
                payload = json.load(fh)
        else:
            payload = json.load(sys.stdin)
    except (json.JSONDecodeError, OSError) as exc:
        sys.exit(f"ERROR: could not read loop JSON ({src!r}): {exc}")

    if not isinstance(payload, dict):
        sys.exit("ERROR: loop JSON must be an object (run seo:gsc:loop --json)")
    if payload.get("ok") is False:
        print(f"NOLOOP reason={payload.get('reason')!r} — no GSC dump to triage")
        return 0
    queries = [q for q in payload.get("queries", []) if isinstance(q, dict)]
    meta = payload.get("meta", {}) if isinstance(payload.get("meta"), dict) else {}

    if args.apply and not args.agent:
        sys.exit("ERROR: --apply requires --agent for attribution")

    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_migrated(rows)
        owned, candidate, unmapped = classify_loop_queries(queries, rows[1:])
        to_add = candidate + unmapped
        if isinstance(args.max, int) and args.max >= 0:
            to_add = to_add[: args.max]

        added_ids: list[int] = []
        if args.apply and to_add:
            max_id = max((int(r[0]) for r in rows[1:] if r and r[0].isdigit()), default=0)
            seen: set[str] = set()
            for q in to_add:
                key = _norm(q.get("canonical") or q.get("term"))
                if not key or key in seen:
                    continue
                # Final guard against a concurrent run that just covered it.
                if _row_covering(rows[1:], q.get("canonical") or q.get("term")):
                    continue
                seen.add(key)
                title, task, info = _triage_task_row(q)
                max_id += 1
                rows.append([str(max_id), ADDED, title, task, info])
                added_ids.append(max_id)
            if added_ids:
                _validate(rows)
                _write_all(f, rows, lt)
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()

    summary = {
        "latest": meta.get("latest"),
        "queries": len(queries),
        "owned": len(owned),
        "candidate": len(candidate),
        "unmapped": len(unmapped),
        "applied": bool(args.apply),
        "added_ids": added_ids,
    }
    if args.json:
        print(json.dumps(
            {"summary": summary, "owned": owned, "candidate": candidate, "unmapped": unmapped},
            ensure_ascii=False, indent=2,
        ))
        return 0

    state = f"APPLIED {added_ids}" if args.apply else "(dry-run)"
    print(
        f"TRIAGE latest={summary['latest']} queries={summary['queries']} "
        f"owned={summary['owned']} candidate={summary['candidate']} "
        f"unmapped={summary['unmapped']} {state}"
    )
    for q in owned:
        print(f"  owned     | {q['term']}  (row {q['matchedId']} -> {q.get('canonical') or '?'})")
    for q in candidate:
        print(f"  candidate | {q['term']}  -> {q.get('canonical')}")
    for q in unmapped:
        print(f"  unmapped  | {q['term']}  -> assign owner")
    if not args.apply and to_add:
        print(
            f"  (dry-run: re-run with `--apply --agent <id>` to append "
            f"{len(to_add)} 'added by agent' row(s))"
        )
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Atomic task-board ops for the SEO action-plan CSV.")
    p.add_argument("--file", default=DEFAULT_FILE, help=f"CSV path (default: {DEFAULT_FILE})")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("migrate", help="add/normalise the 'id' counter column").set_defaults(func=cmd_migrate)

    c = sub.add_parser("claim", help="atomically claim a random available row")
    c.add_argument("--agent", required=True, help="unique agent id, e.g. agent-03")
    c.set_defaults(func=cmd_claim)

    d = sub.add_parser("done", help="mark a row done")
    d.add_argument("--id", type=int, required=True)
    d.add_argument("--agent", required=True)
    d.set_defaults(func=cmd_done)

    e = sub.add_parser("error", help="mark a row error")
    e.add_argument("--id", type=int, required=True)
    e.add_argument("--agent", required=True)
    e.set_defaults(func=cmd_error)

    a = sub.add_parser("add", help="append a new 'added by agent' suggestion row")
    a.add_argument("--title", required=True)
    a.add_argument("--task", required=True)
    a.add_argument("--info", required=True)
    a.set_defaults(func=cmd_add)

    sub.add_parser("status", help="print a status summary").set_defaults(func=cmd_status)

    t = sub.add_parser("triage", help="bridge GSC loop striking-distance JSON into task-board rows")
    t.add_argument("--in", dest="infile", default="-", help="loop --json file ('-' or omit = stdin)")
    t.add_argument("--apply", action="store_true", help="append 'added by agent' rows (default: dry-run)")
    t.add_argument("--agent", default=None, help="agent id (required with --apply)")
    t.add_argument("--max", type=int, default=None, help="cap how many new rows to append")
    t.add_argument("--json", action="store_true", help="machine-readable triage output")
    t.set_defaults(func=cmd_triage)

    sub.add_parser(
        "reset-inprogress", help="reset all 'in progress' rows to available (run only when no agents are active)"
    ).set_defaults(func=cmd_reset_inprogress)
    return p


def main(argv: list[str]) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
