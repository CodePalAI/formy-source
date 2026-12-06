#!/usr/bin/env python3
"""Concurrency-safe coordinator for Formy's organic-growth CSV boards."""
from __future__ import annotations

import argparse
import csv
import fcntl
import json
import os
import secrets
import sys
import tempfile
from collections import Counter
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

DEFAULT_BOARD = "docs/seo/formy-organic-growth-board-2026-07-14.csv"
STATUSES = {
    "available", "claimed", "investigating", "blocked", "review", "done",
    "wont_do", "duplicate", "error",
}
ACTIVE_STATUSES = {"claimed", "investigating", "review"}
TERMINAL_STATUSES = {"done", "wont_do", "duplicate"}
BOARD_COLUMNS = [
    "id", "status", "priority", "lane", "category", "title", "target_url",
    "route_family", "intent", "task", "evidence", "hypothesis",
    "acceptance_criteria", "validation", "impact", "effort", "confidence",
    "source", "legacy_refs", "depends_on", "conflict_keys", "file_globs",
    "claim_agent", "claim_token", "claimed_at", "heartbeat_at",
    "lease_expires_at", "worktree", "branch", "result", "notes",
    "created_at", "completed_at",
]


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


def parse_iso(value: str) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def split_values(value: str) -> list[str]:
    return [item.strip() for item in str(value or "").split(";") if item.strip()]


def conflict_keys_overlap(left: str, right: str) -> bool:
    """Treat exact keys and explicit parent scopes ending in `/**` as conflicts."""
    left_keys = split_values(left)
    right_keys = split_values(right)
    for first in left_keys:
        for second in right_keys:
            if first == second:
                return True
            if first.endswith("/**") and second.startswith(first[:-2]):
                return True
            if second.endswith("/**") and first.startswith(second[:-2]):
                return True
    return False


def resolve_board(path: str) -> Path:
    candidate = Path(path)
    if candidate.is_absolute():
        return candidate
    coordinator_root = os.environ.get("FORMY_COORDINATOR_ROOT")
    return (Path(coordinator_root) / candidate) if coordinator_root else candidate


@contextmanager
def locked_board(path: Path):
    if not path.exists():
        raise SystemExit(f"ERROR: board not found: {path}")
    lock_path = path.with_suffix(path.suffix + ".lock")
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with open(lock_path, "a+", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            rows = read_board(path)
            yield rows
        finally:
            fcntl.flock(lock, fcntl.LOCK_UN)


def read_board(path: Path) -> list[dict[str, str]]:
    with open(path, encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != BOARD_COLUMNS:
            raise SystemExit(
                f"ERROR: invalid board schema in {path}; expected {BOARD_COLUMNS}, got {reader.fieldnames}"
            )
        return [{column: row.get(column, "") for column in BOARD_COLUMNS} for row in reader]


def write_board(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=BOARD_COLUMNS, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
        directory_fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory_fd)
        finally:
            os.close(directory_fd)
    finally:
        if os.path.exists(temp_name):
            os.unlink(temp_name)


def dependency_ids(row: dict[str, str]) -> list[str]:
    return split_values(row["depends_on"])


def dependencies_done(row: dict[str, str], by_id: dict[str, dict[str, str]]) -> bool:
    return all(dep in by_id and by_id[dep]["status"] == "done" for dep in dependency_ids(row))


def lease_is_live(row: dict[str, str], current: datetime) -> bool:
    expiry = parse_iso(row["lease_expires_at"])
    return row["status"] in ACTIVE_STATUSES and expiry is not None and expiry > current


def require_owner(row: dict[str, str], args) -> None:
    if row["claim_agent"] != args.agent or row["claim_token"] != args.token:
        raise Refused(f"row {row['id']} is not owned by agent/token supplied")


def find_row(rows: list[dict[str, str]], row_id: str) -> dict[str, str]:
    match = next((row for row in rows if row["id"] == str(row_id)), None)
    if match is None:
        raise Refused(f"unknown row id {row_id}")
    return match


class Refused(Exception):
    pass


def cmd_claim(args) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        current = now_utc()
        by_id = {row["id"]: row for row in rows}
        active = [row for row in rows if lease_is_live(row, current)]
        candidates = []
        for row in rows:
            if row["status"] != "available":
                continue
            if args.lane and row["lane"] != args.lane:
                continue
            if args.priority and row["priority"] != args.priority:
                continue
            if not dependencies_done(row, by_id):
                continue
            if any(conflict_keys_overlap(row["conflict_keys"], other["conflict_keys"]) for other in active):
                continue
            candidates.append(row)
        if not candidates:
            print("NOCLAIM")
            return 3
        candidates.sort(key=lambda row: (row["priority"], int(row["id"])))
        row = candidates[0]
        token = secrets.token_urlsafe(24)
        expiry = current + timedelta(minutes=args.lease_minutes)
        row.update({
            "status": "claimed",
            "claim_agent": args.agent,
            "claim_token": token,
            "claimed_at": iso(current),
            "heartbeat_at": iso(current),
            "lease_expires_at": iso(expiry),
            "worktree": args.worktree or "",
            "branch": args.branch or "",
        })
        write_board(path, rows)
        print(json.dumps({"ok": True, "board": str(path.resolve()), "row": row}, ensure_ascii=False))
        return 0


def transition(args, allowed: set[str], target: str, *, release: bool = False) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        row = find_row(rows, args.id)
        require_owner(row, args)
        if row["status"] not in allowed:
            raise Refused(f"row {row['id']} is {row['status']}, expected {sorted(allowed)}")
        current = now_utc()
        row["status"] = target
        row["heartbeat_at"] = iso(current)
        if hasattr(args, "result") and args.result:
            row["result"] = args.result
        if hasattr(args, "notes") and args.notes:
            row["notes"] = args.notes
        if target in TERMINAL_STATUSES:
            row["completed_at"] = iso(current)
        if release:
            for field in (
                "claim_agent", "claim_token", "claimed_at", "heartbeat_at",
                "lease_expires_at", "worktree", "branch",
            ):
                row[field] = ""
        write_board(path, rows)
        print(json.dumps({"ok": True, "id": row["id"], "status": row["status"]}))
        return 0


def cmd_start(args) -> int:
    return transition(args, {"claimed"}, "investigating")


def cmd_heartbeat(args) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        row = find_row(rows, args.id)
        require_owner(row, args)
        if row["status"] not in ACTIVE_STATUSES:
            raise Refused(f"row {row['id']} is not active")
        current = now_utc()
        row["heartbeat_at"] = iso(current)
        row["lease_expires_at"] = iso(current + timedelta(minutes=args.lease_minutes))
        write_board(path, rows)
        print(json.dumps({"ok": True, "id": row["id"], "lease_expires_at": row["lease_expires_at"]}))
        return 0


def cmd_submit(args) -> int:
    return transition(args, {"claimed", "investigating"}, "review")


def cmd_block(args) -> int:
    return transition(args, {"claimed", "investigating", "review"}, "blocked")


def cmd_done(args) -> int:
    return transition(args, {"review"}, "done")


def cmd_error(args) -> int:
    return transition(args, {"claimed", "investigating", "review"}, "error")


def cmd_release(args) -> int:
    return transition(args, {"claimed", "investigating", "blocked", "error"}, "available", release=True)


def cmd_reap_expired(args) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        current = now_utc()
        stale = [
            row for row in rows
            if row["status"] in {"claimed", "investigating"}
            and parse_iso(row["lease_expires_at"]) is not None
            and parse_iso(row["lease_expires_at"]) <= current
        ]
        summary = [{
            "id": row["id"],
            "agent": row["claim_agent"],
            "branch": row["branch"],
            "worktree": row["worktree"],
            "lease_expires_at": row["lease_expires_at"],
        } for row in stale]
        if not args.force:
            print(json.dumps({"ok": not stale, "stale": summary}, ensure_ascii=False, indent=2))
            return 2 if stale else 0
        for row in stale:
            previous = f"expired claim agent={row['claim_agent']} branch={row['branch']} worktree={row['worktree']}"
            row["notes"] = f"{row['notes']} | {previous}".strip(" |")
            row["status"] = "available"
            for field in (
                "claim_agent", "claim_token", "claimed_at", "heartbeat_at",
                "lease_expires_at", "worktree", "branch",
            ):
                row[field] = ""
        if stale:
            write_board(path, rows)
        print(json.dumps({"ok": True, "reaped": summary}, ensure_ascii=False))
        return 0


def doctor_errors(rows: list[dict[str, str]]) -> list[str]:
    errors = []
    ids = [row["id"] for row in rows]
    duplicates = sorted(item for item, count in Counter(ids).items() if count > 1)
    if duplicates:
        errors.append(f"duplicate ids: {duplicates}")
    known = set(ids)
    for row in rows:
        prefix = f"row {row['id'] or '?'}"
        if not row["id"].isdigit():
            errors.append(f"{prefix}: id must be numeric")
        if row["status"] not in STATUSES:
            errors.append(f"{prefix}: invalid status {row['status']!r}")
        if row["status"] == "available" and (row["claim_agent"] or row["claim_token"]):
            errors.append(f"{prefix}: available row carries claim ownership")
        if row["status"] in ACTIVE_STATUSES and not (row["claim_agent"] and row["claim_token"]):
            errors.append(f"{prefix}: active row lacks agent/token")
        for dep in dependency_ids(row):
            if dep not in known:
                errors.append(f"{prefix}: unknown dependency {dep}")
            if dep == row["id"]:
                errors.append(f"{prefix}: self dependency")
        if row["status"] == "available":
            for required in ("task", "evidence", "acceptance_criteria", "validation", "conflict_keys"):
                if not row[required].strip():
                    errors.append(f"{prefix}: claimable row missing {required}")
    current = now_utc()
    active = [row for row in rows if lease_is_live(row, current)]
    for index, row in enumerate(active):
        for other in active[index + 1:]:
            if conflict_keys_overlap(row["conflict_keys"], other["conflict_keys"]):
                errors.append(f"active conflict overlap: rows {row['id']} and {other['id']}")
    return errors


def cmd_doctor(args) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        errors = doctor_errors(rows)
    if errors:
        print(json.dumps({"ok": False, "errors": errors}, ensure_ascii=False, indent=2))
        return 2
    print(json.dumps({"ok": True, "board": str(path.resolve()), "rows": len(rows)}))
    return 0


def cmd_status(args) -> int:
    path = resolve_board(args.board)
    with locked_board(path) as rows:
        counts = Counter(row["status"] for row in rows)
    print(json.dumps({"board": str(path.resolve()), "total": len(rows), "statuses": counts}, ensure_ascii=False))
    return 0


def add_owner_args(parser) -> None:
    parser.add_argument("--id", required=True)
    parser.add_argument("--agent", required=True)
    parser.add_argument("--token", required=True)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--board", default=DEFAULT_BOARD)
    commands = parser.add_subparsers(dest="command", required=True)

    claim = commands.add_parser("claim")
    claim.add_argument("--agent", required=True)
    claim.add_argument("--lane")
    claim.add_argument("--priority")
    claim.add_argument("--lease-minutes", type=int, default=30)
    claim.add_argument("--worktree")
    claim.add_argument("--branch")
    claim.set_defaults(func=cmd_claim)

    start = commands.add_parser("start")
    add_owner_args(start)
    start.set_defaults(func=cmd_start)

    heartbeat = commands.add_parser("heartbeat")
    add_owner_args(heartbeat)
    heartbeat.add_argument("--lease-minutes", type=int, default=30)
    heartbeat.set_defaults(func=cmd_heartbeat)

    submit = commands.add_parser("submit")
    add_owner_args(submit)
    submit.add_argument("--result", required=True)
    submit.set_defaults(func=cmd_submit)

    block = commands.add_parser("block")
    add_owner_args(block)
    block.add_argument("--notes", required=True)
    block.set_defaults(func=cmd_block)

    done = commands.add_parser("done")
    add_owner_args(done)
    done.add_argument("--result")
    done.set_defaults(func=cmd_done)

    error = commands.add_parser("error")
    add_owner_args(error)
    error.add_argument("--notes", required=True)
    error.set_defaults(func=cmd_error)

    release = commands.add_parser("release")
    add_owner_args(release)
    release.set_defaults(func=cmd_release)

    reap = commands.add_parser("reap-expired")
    reap.add_argument(
        "--force",
        action="store_true",
        help="release listed stale rows after their branch/worktree state has been inspected",
    )
    reap.set_defaults(func=cmd_reap_expired)

    commands.add_parser("doctor").set_defaults(func=cmd_doctor)
    commands.add_parser("status").set_defaults(func=cmd_status)
    return parser


def main(argv: list[str]) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except Refused as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
