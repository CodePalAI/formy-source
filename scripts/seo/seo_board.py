#!/usr/bin/env python3
"""Atomic task board for the GSC-driven SEO master board.

The board is a plain 5-column CSV (id,status,title,description,notes) so it stays
readable in a spreadsheet. Concurrency safety does NOT come from the columns, it
comes from this script: every mutation takes an exclusive advisory lock
(fcntl.flock LOCK_EX) around the whole read-modify-write cycle, so two async
agents can never claim the same row.

Never hand-edit the CSV while agents are running -- use these subcommands.

    claim   --agent ID [--id N [--force]] [--random]   pick one available row, mark it in progress
    done    --id N --agent ID     mark complete
    manual  --id N --agent ID --notes "..."   automatable work shipped; a person must finish
    error   --id N --agent ID --notes "..."
    blocked --id N --agent ID --notes "..."
    release --id N --agent ID     put a row back to todo, whoever held it
    drop    --id N --agent ID --notes "..."   retire a row nobody should work
    add     --title T --description D [--notes N] [--field col=value ...]   append an agent-found row
    show    --id N                print every column of one row
    list    [--status a,b] [--grep TEXT] [--long]   read rows, not just counts
    status                        summary counts
    reap    [--minutes 90]        return stale in-progress rows to todo
    note    --id N --agent ID --notes "..."   append evidence, no status change
    stop    (--id N | --all) --agent ID [--notes "..."]  park in-progress work

Statuses: todo | todo (by agent) | in progress | done | needs manual | error
          | blocked | stopped | dropped

    stopped means "halted on purpose, resume later" -- not a failure. Stopped
    rows are claimable, so restarting a wave is just claiming them again.

    dropped means "decided against, do not work this" -- it is deliberately NOT
    claimable. Use it instead of done (which claims work that never happened)
    or blocked (which asserts an obstacle that does not exist).

    needs manual means "everything an agent can do is shipped; the notes say
    exactly what a person still has to do". It satisfies dependencies, because
    the code a dependant builds on exists, and it is not claimable. When the
    person finishes, close it with `done --agent <holder>`.

Optional gating columns (a board without them behaves exactly as before):

    depends_on      comma-separated ids; the row is not claimable until every
                    one is `done` or `needs manual`.
    conflict_keys   comma-separated keys; the row is not claimable while any
                    `in progress` row shares a key, so two agents never edit the
                    same surface at once.

`claim --id N` honours both gates; add `--force` to override them deliberately.
"""

from __future__ import annotations

import argparse
import csv
import fcntl
import os
import random
import re
import sys
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

FIELDS = ["id", "status", "title", "description", "notes"]
CLAIMABLE = {"todo", "todo (by agent)", "stopped"}
NEEDS_MANUAL = "needs manual"
# A dependant only needs the code its dependency shipped, which `needs manual`
# guarantees; waiting for the human remainder would stall whole waves on chores.
SATISFIES_DEPENDENCY = {"done", NEEDS_MANUAL}
MANAGED_COLUMNS = {"id", "status", "notes"}

# The LIVE board deliberately lives OUTSIDE every git checkout.
#
# A git-tracked board cannot be shared: each branch/worktree gets its own copy,
# so concurrent agents would diverge and collide on merge, and board churn leaks
# into unrelated feature commits. One absolute path outside git means every
# agent - whatever branch it is on - reads, locks, and writes the same file.
# Override with --board or FORMY_SEO_BOARD.
DEFAULT_BOARD = "/Users/tomergal/repos-formy/seo-board/seo-master-board-2026-07-30.csv"


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def resolve(board: str | None) -> Path:
    """Resolve to one absolute path every agent shares.

    Precedence: --board, then $FORMY_SEO_BOARD, then DEFAULT_BOARD. A relative
    path is resolved against $FORMY_COORDINATOR_ROOT (or the repo root) so a
    stray relative value can never silently create a per-worktree board.
    """
    path = Path(board or os.environ.get("FORMY_SEO_BOARD") or DEFAULT_BOARD)
    if not path.is_absolute():
        root = os.environ.get("FORMY_COORDINATOR_ROOT")
        base = Path(root) if root else Path(__file__).resolve().parents[2]
        path = base / path
    path = path.resolve()
    if not path.exists():
        sys.exit(f"board not found: {path}")
    return path


@contextmanager
def locked(path: Path):
    """Exclusive lock held across the entire read-modify-write cycle."""
    lock_path = path.with_suffix(path.suffix + ".lock")
    with open(lock_path, "a+") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            with path.open(newline="", encoding="utf-8") as fh:
                rows = list(csv.DictReader(fh))
            yield rows
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def write(path: Path, rows: list[dict]) -> None:
    """Write via a temp file + atomic replace so a crash cannot truncate the board.

    The header is taken from the rows as they were read, NOT from FIELDS, so a
    board carrying extra columns survives a round-trip. The original version
    wrote FIELDS unconditionally, which silently deleted every column beyond the
    core five the first time any agent claimed a row on a wider board.
    """
    fieldnames = list(FIELDS)
    if rows:
        fieldnames = list(rows[0].keys())
        for row in rows[1:]:
            for key in row:
                if key not in fieldnames:
                    fieldnames.append(key)
        for key in FIELDS:
            if key not in fieldnames:
                fieldnames.append(key)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in fieldnames})
    os.replace(tmp, path)


def stamp(row: dict, text: str) -> None:
    existing = (row.get("notes") or "").strip()
    row["notes"] = f"{existing} | {text}" if existing else text


def find(rows: list[dict], row_id: str) -> dict:
    for row in rows:
        if row["id"] == str(row_id):
            return row
    sys.exit(f"no such row: {row_id}")


def sort_key(row: dict):
    """Order rows by id, tolerating BOTH numeric and semantic ids.

    The original board numbers rows 1..N; the competitive boards use semantic
    ids such as CMP-TOFSY. `int(row["id"])` crashed on the latter, so sort
    numerics first (numerically) and everything else after (alphabetically).
    """
    raw = str(row.get("id", ""))
    return (0, int(raw), "") if raw.isdigit() else (1, 0, raw)


def owns(row: dict, agent: str) -> None:
    """Match the agent token exactly.

    A plain substring test would let agent-1 close agent-12's row, so the
    marker must be followed by a delimiter or end of field.
    """
    marker = re.compile(rf"agent={re.escape(agent)}(?![\w.-])")
    if not marker.search(row.get("notes") or ""):
        sys.exit(f"row {row['id']} is not held by {agent} (status={row['status']})")


def keys_of(value: str | None) -> list[str]:
    return [part.strip() for part in re.split(r"[,;]", value or "") if part.strip()]


def gate(row: dict, rows: list[dict]) -> str | None:
    """Why this row may not be claimed right now, or None if it may.

    An unknown dependency id counts as unfinished on purpose: a typo should
    hold a row back visibly (list shows the reason), not release it early.
    """
    deps = keys_of(row.get("depends_on"))
    if deps:
        status_by_id = {str(r.get("id")): r.get("status") for r in rows}
        pending = [d for d in deps if status_by_id.get(d) not in SATISFIES_DEPENDENCY]
        if pending:
            return f"waiting on {','.join(pending)}"
    mine = set(keys_of(row.get("conflict_keys")))
    if mine:
        for other in rows:
            if other is row or other.get("status") != "in progress":
                continue
            clash = mine & set(keys_of(other.get("conflict_keys")))
            if clash:
                return f"conflicts with {other['id']} on {','.join(sorted(clash))}"
    return None


def cmd_claim(args, path: Path) -> int:
    with locked(path) as rows:
        if args.id:
            row = find(rows, args.id)
            if row["status"] not in CLAIMABLE:
                print("NOCLAIM")
                return 3
            reason = None if args.force else gate(row, rows)
            if reason:
                print(f"NOCLAIM {row['id']} {reason}")
                return 3
        else:
            avail = [r for r in rows
                     if r["status"].strip().lower() in CLAIMABLE and gate(r, rows) is None]
            if not avail:
                print("NOCLAIM")
                return 3
            if getattr(args, "random", False):
                row = random.choice(avail)
            else:
                avail.sort(key=sort_key)
                row = avail[0]
        row["status"] = "in progress"
        stamp(row, f"claimed {iso(now())} agent={args.agent}")
        write(path, rows)
        print(f"CLAIMED {row['id']}")
        # Print EVERY column. On a wide board the extra columns carry the
        # research context (evidence, competitor URLs, differentiator, claims
        # constraints); an agent that only sees title/description/notes will
        # write content the row was specifically designed to prevent.
        for key, value in row.items():
            if key in {"id", "status"} or not str(value).strip():
                continue
            print(f"{key}: {value}")
        return 0


def transition(args, path: Path, status: str) -> int:
    with locked(path) as rows:
        row = find(rows, args.id)
        owns(row, args.agent)
        row["status"] = status
        note = f"{status} {iso(now())} agent={args.agent}"
        if getattr(args, "notes", None):
            note += f": {args.notes}"
        stamp(row, note)
        write(path, rows)
        print(f"{status.upper()} {row['id']}")
        return 0


def cmd_add(args, path: Path) -> int:
    with locked(path) as rows:
        columns = list(rows[0].keys()) if rows else list(FIELDS)
        extra: dict[str, str] = {}
        for item in args.field or []:
            key, sep, value = item.partition("=")
            key = key.strip()
            if not sep or not key:
                sys.exit(f"--field expects column=value, got {item!r}")
            if key in MANAGED_COLUMNS or key in {"title", "description"}:
                sys.exit(f"--field cannot set {key}; use the dedicated option or let the script manage it")
            if key not in columns:
                sys.exit(f"--field {key}: no such column on this board ({', '.join(columns)})")
            extra[key] = value
        numeric = [int(r["id"]) for r in rows if str(r.get("id", "")).isdigit()]
        new_id = str(max(numeric, default=0) + 1)
        if any(str(r.get("id")) == new_id for r in rows):
            sys.exit(f"id collision generating {new_id}; fix the board by hand")
        rows.append({
            **extra,
            "id": new_id,
            "status": "todo (by agent)",
            "title": args.title,
            "description": args.description,
            "notes": f"added {iso(now())} agent={args.agent}"
                     + (f": {args.notes}" if args.notes else ""),
        })
        write(path, rows)
        print(f"ADDED {new_id}")
        return 0


def cmd_show(args, path: Path) -> int:
    with locked(path) as rows:
        row = find(rows, args.id)
        for key, value in row.items():
            print(f"{key}: {value}")
        if row["status"] in CLAIMABLE:
            reason = gate(row, rows)
            print(f"claimable: {'no (' + reason + ')' if reason else 'yes'}")
        return 0


def holder(row: dict) -> str:
    """The agent that last claimed this row, or '?' if it was never claimed."""
    marks = re.findall(r"claimed \S+ agent=([\w.-]+)", row.get("notes") or "")
    return marks[-1] if marks else "?"


def cmd_stop(args, path: Path) -> int:
    """Park in-progress work without pretending it failed.

    'error' and 'blocked' both assert something about the task; a halted wave
    asserts nothing, so it needs its own status. Ownership is deliberately not
    checked -- a coordinator has to be able to stop an agent that is gone. The
    previous holder is recorded so a restart can find the branch and worktree,
    and 'stopped' is claimable, so restarting is just a normal claim.
    """
    with locked(path) as rows:
        targets = ([r for r in rows if r["status"] == "in progress"]
                   if args.all else [find(rows, args.id)])
        if not targets:
            print("NONE")
            return 0
        stopped = []
        for row in targets:
            if row["status"] != "in progress":
                print(f"SKIP {row['id']} (status={row['status']})")
                continue
            note = f"stopped {iso(now())} by={args.agent} held-by={holder(row)}"
            if args.notes:
                note += f": {args.notes}"
            row["status"] = "stopped"
            stamp(row, note)
            stopped.append(row["id"])
        write(path, rows)
        print(f"STOPPED {' '.join(stopped)}" if stopped else "NONE")
        return 0


def cmd_note(args, path: Path) -> int:
    """Append evidence to any row without touching status or ownership.

    Lets a coordinator or a passing agent correct the record on a row someone
    else owns -- or on an unclaimed one -- instead of hand-editing the CSV.
    """
    with locked(path) as rows:
        row = find(rows, args.id)
        stamp(row, f"note {iso(now())} agent={args.agent}: {args.notes}")
        write(path, rows)
        print(f"NOTED {row['id']}")
        return 0


def cmd_release(args, path: Path) -> int:
    """Return a row to the pool, whoever was holding it.

    'release' is the coordinator's undo -- for a reverted change, or an agent
    that died holding a row. Enforcing ownership here would make it work only
    on rows the coordinator itself claimed, which is never the interesting
    case: an agent-completed row carries agent=seo-<n>, so the one command you
    need after a revert is the one that refuses to run. 'reap' and 'stop' skip
    the check for the same reason.
    """
    with locked(path) as rows:
        row = find(rows, args.id)
        was = row["status"]
        row["status"] = "todo"
        note = f"released {iso(now())} agent={args.agent} (was {was}, held-by={holder(row)})"
        if args.notes:
            note += f": {args.notes}"
        stamp(row, note)
        write(path, rows)
        print(f"RELEASED {row['id']} (was {was})")
        return 0


def cmd_drop(args, path: Path) -> int:
    """Retire a row nobody should ever work, without lying about why.

    Triage needs a way to say "not worth a wave slot". 'done' claims work that
    never happened and 'blocked' asserts an obstacle that does not exist, so
    both corrupt the record the next coordinator reads. 'dropped' asserts only
    a decision, and is deliberately absent from CLAIMABLE so no agent picks it
    up again. Ownership is not checked: triage acts on rows it never claimed.
    """
    with locked(path) as rows:
        row = find(rows, args.id)
        if row["status"] == "in progress":
            sys.exit(f"row {row['id']} is in progress -- stop it before dropping")
        row["status"] = "dropped"
        stamp(row, f"dropped {iso(now())} agent={args.agent}: {args.notes}")
        write(path, rows)
        print(f"DROPPED {row['id']}")
        return 0


def cmd_list(args, path: Path) -> int:
    """Read the board. Without this, triage means hand-parsing the CSV.

    'status' answers "how many"; picking rows to work needs "which". Printing
    is the only safe way to look -- opening the file directly races every
    running agent's read-modify-write.
    """
    with locked(path) as rows:
        wanted = [s.strip() for s in args.status.split(",")] if args.status else None
        shown = [r for r in rows
                 if (not wanted or r["status"] in wanted)
                 and (not args.grep or args.grep.lower() in
                      f"{r['title']} {r['description']}".lower())]
        for row in shown:
            who = f"  [{holder(row)}]" if row["status"] == "in progress" else ""
            reason = gate(row, rows) if row["status"] in CLAIMABLE else None
            held = f"  ({reason})" if reason else ""
            print(f"{row['id']:>3}  {row['status']:<16}{who}  {row['title']}{held}")
            if args.long:
                print(f"      {row['description']}")
                if row.get("notes"):
                    print(f"      notes: {row['notes']}")
        print(f"-- {len(shown)} row(s)")
        return 0


def cmd_status(args, path: Path) -> int:
    with locked(path) as rows:
        counts: dict[str, int] = {}
        for row in rows:
            counts[row["status"]] = counts.get(row["status"], 0) + 1
        for key in sorted(counts):
            print(f"{key:18s} {counts[key]}")
        print(f"{'TOTAL':18s} {len(rows)}")
        return 0


def cmd_reap(args, path: Path) -> int:
    # reap is a bulk, time-based operation: it returns EVERY in-progress row
    # whose claim is older than the cutoff. Agents run 20-60 minutes, so a
    # short lease does not reap the one dead agent you were aiming at -- it
    # reaps the whole live wave, silently, and prints a success count. Worse,
    # reaped agents keep working and can still close their row, so two agents
    # end up owning one. To free a single dead row, use release --id N.
    if args.minutes < 15 and not args.force:
        sys.exit(f"reap --minutes {args.minutes} would return every claim older than "
                 f"{args.minutes} minute(s) to todo, which mid-wave means the whole "
                 f"live wave. To free one dead row use: release --id N --agent ID. "
                 f"Pass --force if you really mean all of them.")
    cutoff = now() - timedelta(minutes=args.minutes)
    reaped = 0
    with locked(path) as rows:
        for row in rows:
            if row["status"] != "in progress":
                continue
            marker = [p for p in (row.get("notes") or "").split("|") if "claimed " in p]
            if not marker:
                continue
            try:
                when = datetime.strptime(
                    marker[-1].strip().split()[1], "%Y-%m-%dT%H:%M:%SZ"
                ).replace(tzinfo=timezone.utc)
            except (ValueError, IndexError):
                continue
            if when < cutoff:
                row["status"] = "todo"
                stamp(row, f"reaped {iso(now())} (lease expired)")
                reaped += 1
        if reaped:
            write(path, rows)
    print(f"reaped {reaped}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--board", default=None,
                        help="absolute path to the shared live board "
                             "(default: $FORMY_SEO_BOARD or the shared path)")
    sub = parser.add_subparsers(dest="cmd", required=True)

    claim = sub.add_parser("claim")
    claim.add_argument("--agent", required=True)
    claim.add_argument("--id")
    claim.add_argument("--random", action="store_true",
                       help="pick a random claimable row instead of the lowest id")
    claim.add_argument("--force", action="store_true",
                       help="with --id, ignore depends_on and conflict_keys gating")

    for name in ("done", "error", "blocked", "release"):
        node = sub.add_parser(name)
        node.add_argument("--id", required=True)
        node.add_argument("--agent", required=True)
        node.add_argument("--notes", default="")

    manual = sub.add_parser("manual")
    manual.add_argument("--id", required=True)
    manual.add_argument("--agent", required=True)
    manual.add_argument("--notes", required=True,
                        help="exactly what a person still has to do, and where")

    add = sub.add_parser("add")
    add.add_argument("--agent", required=True)
    add.add_argument("--title", required=True)
    add.add_argument("--description", required=True)
    add.add_argument("--notes", default="")
    add.add_argument("--field", action="append", default=[],
                     help="column=value for an existing extra column; repeatable")

    show = sub.add_parser("show")
    show.add_argument("--id", required=True)

    sub.add_parser("status")

    listing = sub.add_parser("list")
    listing.add_argument("--status", default=None,
                         help="comma-separated statuses, e.g. 'todo,todo (by agent)'")
    listing.add_argument("--grep", default=None, help="substring of title/description")
    listing.add_argument("--long", action="store_true", help="show description + notes")

    drop = sub.add_parser("drop")
    drop.add_argument("--id", required=True)
    drop.add_argument("--agent", required=True)
    drop.add_argument("--notes", required=True, help="why this row is not worth doing")

    reap = sub.add_parser("reap")
    reap.add_argument("--minutes", type=int, default=90)
    reap.add_argument("--force", action="store_true",
                      help="allow a lease shorter than an agent's runtime")

    note = sub.add_parser("note")
    note.add_argument("--id", required=True)
    note.add_argument("--agent", required=True)
    note.add_argument("--notes", required=True)

    stop = sub.add_parser("stop")
    stop.add_argument("--id")
    stop.add_argument("--all", action="store_true")
    stop.add_argument("--agent", required=True)
    stop.add_argument("--notes", default="")

    args = parser.parse_args()
    path = resolve(args.board)

    if args.cmd == "stop" and not args.all and not args.id:
        sys.exit("stop needs --id N or --all")

    if args.cmd == "claim":
        return cmd_claim(args, path)
    if args.cmd == "add":
        return cmd_add(args, path)
    if args.cmd == "show":
        return cmd_show(args, path)
    if args.cmd == "manual":
        if not args.notes.strip():
            sys.exit("manual needs --notes describing exactly what a person still has to do")
        return transition(args, path, NEEDS_MANUAL)
    if args.cmd == "stop":
        return cmd_stop(args, path)
    if args.cmd == "note":
        return cmd_note(args, path)
    if args.cmd == "status":
        return cmd_status(args, path)
    if args.cmd == "list":
        return cmd_list(args, path)
    if args.cmd == "drop":
        return cmd_drop(args, path)
    if args.cmd == "reap":
        return cmd_reap(args, path)
    if args.cmd == "release":
        return cmd_release(args, path)
    return transition(args, path, args.cmd)


if __name__ == "__main__":
    raise SystemExit(main())
