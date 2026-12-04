#!/usr/bin/env python3
"""Atomic referring-domains / backlink tracker for the digital-PR plan.

Companion to docs/seo/backlink-digital-pr-plan.md. Lets the SEO loop track
every link prospect from "prospect" through "won" without races: every
read-modify-write is serialized behind an exclusive advisory file lock
(fcntl.flock LOCK_EX), exactly like scripts/seo/plan_task.py.

CSV schema (docs/seo/backlinks/referring-domains.csv):
    id, vertical, target_domain, prospect, dr, link_type, formy_asset,
    pitch_angle, contact_path, status, date_contacted, date_won, live_url, notes

    id         : stable 1-based counter, never reused.
    vertical   : citeable | hr | legal | accounting | finance | realestate |
                 education | community | directory
    link_type  : citeable | resource | guest | data-pr | co-citation |
                 directory | foundational
    formy_asset: the on-site URL we want the link to point at (Appendix A).
    status     : prospect -> contacted -> followup -> won | lost | declined
    dr         : rough Domain Rating / Authority estimate (verify before pitching).

Status transitions auto-stamp dates: -> contacted stamps date_contacted,
-> won stamps date_won (today, unless already set or overridden).

Usage (run from the repo root):
    python3 scripts/seo/backlink_tracker.py add --vertical hr \
        --domain hrus.co.il --prospect "משאבי אנוש" --type resource \
        --asset /tools/tax-credit-points-calculator \
        --angle "tool mention in payroll guide" --contact "editor form"
    python3 scripts/seo/backlink_tracker.py set --id 12 --status contacted
    python3 scripts/seo/backlink_tracker.py set --id 12 --status won \
        --live-url https://hrus.co.il/guide --notes "dofollow, DR 41"
    python3 scripts/seo/backlink_tracker.py list --status prospect --vertical legal
    python3 scripts/seo/backlink_tracker.py report

Exit codes: 0 ok / no-op, 2 refused (bad state), 3 not found.
"""
from __future__ import annotations

import argparse
import csv
import datetime as _dt
import fcntl
import io
import os
import sys
from collections import Counter

DEFAULT_FILE = "docs/seo/backlinks/referring-domains.csv"
COLUMNS = [
    "id", "vertical", "target_domain", "prospect", "dr", "link_type",
    "formy_asset", "pitch_angle", "contact_path", "status",
    "date_contacted", "date_won", "live_url", "notes",
]
COL = {name: i for i, name in enumerate(COLUMNS)}

STATUSES = ["prospect", "contacted", "followup", "won", "lost", "declined"]
VERTICALS = [
    "citeable", "hr", "legal", "accounting", "finance",
    "realestate", "education", "community", "directory",
]
LINK_TYPES = [
    "citeable", "resource", "guest", "data-pr",
    "co-citation", "directory", "foundational",
]
# statuses that count as "pitched" (i.e. past prospect) for win-rate maths.
PITCHED = {"contacted", "followup", "won", "lost", "declined"}


def _today() -> str:
    return _dt.date.today().isoformat()


def _detect_lineterminator(raw: bytes) -> str:
    return "\r\n" if b"\r\n" in raw else "\n"


def _parse(text: str) -> list[list[str]]:
    return [r for r in csv.reader(io.StringIO(text)) if r and any(c.strip() for c in r)]


def _serialize(rows: list[list[str]], lineterminator: str) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator=lineterminator, quoting=csv.QUOTE_MINIMAL)
    writer.writerows(rows)
    return buf.getvalue()


def _open_locked(path: str, shared: bool = False):
    if not os.path.exists(path):
        sys.exit(f"ERROR: file not found: {path} (run from the repo root)")
    f = open(path, "r+", encoding="utf-8", newline="")
    fcntl.flock(f, fcntl.LOCK_SH if shared else fcntl.LOCK_EX)
    return f


def _read_all(f) -> tuple[list[list[str]], str]:
    f.seek(0)
    text = f.read()
    return _parse(text), _detect_lineterminator(text.encode("utf-8"))


def _write_all(f, rows: list[list[str]], lineterminator: str) -> None:
    out = _serialize(rows, lineterminator)
    f.seek(0)
    f.write(out)
    f.truncate()
    f.flush()
    os.fsync(f.fileno())


def _require_header(rows: list[list[str]]) -> None:
    if not rows or rows[0][: len(COLUMNS)] != COLUMNS:
        sys.exit(f"ERROR: unexpected header. Expected: {','.join(COLUMNS)}")


def _pad(row: list[str]) -> list[str]:
    return row + [""] * (len(COLUMNS) - len(row)) if len(row) < len(COLUMNS) else row


def _validate(rows: list[list[str]]) -> None:
    bad = [i for i, r in enumerate(rows) if len(r) != len(COLUMNS)]
    if bad:
        sys.exit(f"ERROR: rows with wrong column count at indices {bad[:10]} (expected {len(COLUMNS)})")


# --------------------------------------------------------------------------- #
# subcommands
# --------------------------------------------------------------------------- #
def cmd_add(args) -> int:
    if args.vertical not in VERTICALS:
        sys.exit(f"ERROR: --vertical must be one of {VERTICALS}")
    if args.type not in LINK_TYPES:
        sys.exit(f"ERROR: --type must be one of {LINK_TYPES}")
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_header(rows)
        data = rows[1:]
        max_id = max((int(r[0]) for r in data if r and r[0].isdigit()), default=0)
        new_id = max_id + 1
        row = [""] * len(COLUMNS)
        row[COL["id"]] = str(new_id)
        row[COL["vertical"]] = args.vertical
        row[COL["target_domain"]] = args.domain
        row[COL["prospect"]] = args.prospect
        row[COL["dr"]] = args.dr or ""
        row[COL["link_type"]] = args.type
        row[COL["formy_asset"]] = args.asset
        row[COL["pitch_angle"]] = args.angle
        row[COL["contact_path"]] = args.contact or ""
        row[COL["status"]] = "prospect"
        rows.append(row)
        _validate(rows)
        _write_all(f, rows, lt)
        print(f"ADDED {new_id} {args.domain} ({args.vertical}/{args.type})")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def cmd_set(args) -> int:
    f = _open_locked(args.file)
    try:
        rows, lt = _read_all(f)
        _require_header(rows)
        idx = next((i for i, r in enumerate(rows) if i > 0 and r and r[0] == str(args.id)), None)
        if idx is None:
            print(f"NOTFOUND {args.id}")
            return 3
        match = _pad(rows[idx])
        rows[idx] = match
        changed = []
        if args.status:
            if args.status not in STATUSES:
                sys.exit(f"ERROR: --status must be one of {STATUSES}")
            if match[COL["status"]] != args.status:
                match[COL["status"]] = args.status
                changed.append(f"status={args.status}")
                if args.status == "contacted" and not match[COL["date_contacted"]]:
                    match[COL["date_contacted"]] = args.date or _today()
                    changed.append(f"date_contacted={match[COL['date_contacted']]}")
                if args.status == "won" and not match[COL["date_won"]]:
                    match[COL["date_won"]] = args.date or _today()
                    changed.append(f"date_won={match[COL['date_won']]}")
        if args.dr is not None:
            match[COL["dr"]] = args.dr
            changed.append(f"dr={args.dr}")
        if args.live_url is not None:
            match[COL["live_url"]] = args.live_url
            changed.append("live_url")
        if args.notes is not None:
            match[COL["notes"]] = args.notes
            changed.append("notes")
        if args.asset is not None:
            match[COL["formy_asset"]] = args.asset
            changed.append("formy_asset")
        if not changed:
            print(f"NOOP {args.id} (nothing to change)")
            return 0
        _validate(rows)
        _write_all(f, rows, lt)
        print(f"SET {args.id}: {', '.join(changed)}")
        return 0
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()


def cmd_list(args) -> int:
    f = _open_locked(args.file, shared=True)
    try:
        rows, _ = _read_all(f)
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()
    _require_header(rows)
    data = [_pad(r) for r in rows[1:]]
    if args.status:
        data = [r for r in data if r[COL["status"]] == args.status]
    if args.vertical:
        data = [r for r in data if r[COL["vertical"]] == args.vertical]
    if args.type:
        data = [r for r in data if r[COL["link_type"]] == args.type]
    if not data:
        print("(no matching rows)")
        return 0
    print(f"{'id':>3}  {'status':<9} {'vertical':<11} {'type':<12} {'domain':<32} asset")
    print("-" * 100)
    for r in data:
        print(
            f"{r[COL['id']]:>3}  {r[COL['status']]:<9} {r[COL['vertical']]:<11} "
            f"{r[COL['link_type']]:<12} {r[COL['target_domain']][:31]:<32} {r[COL['formy_asset']]}"
        )
    print(f"\n{len(data)} row(s).")
    return 0


def cmd_report(args) -> int:
    f = _open_locked(args.file, shared=True)
    try:
        rows, _ = _read_all(f)
    finally:
        fcntl.flock(f, fcntl.LOCK_UN)
        f.close()
    _require_header(rows)
    data = [_pad(r) for r in rows[1:]]
    by_status = Counter(r[COL["status"]] for r in data)
    by_vertical = Counter(r[COL["vertical"]] for r in data)
    by_type = Counter(r[COL["link_type"]] for r in data)
    won = [r for r in data if r[COL["status"]] == "won"]
    pitched = [r for r in data if r[COL["status"]] in PITCHED]

    def _avg_dr(rs: list[list[str]]) -> str:
        vals = [int(r[COL["dr"]]) for r in rs if r[COL["dr"]].strip().isdigit()]
        return f"{sum(vals) / len(vals):.1f}" if vals else "n/a"

    print("=== Backlink / referring-domains report ===")
    print(f"total prospects : {len(data)}")
    print("\nby status:")
    for s in STATUSES:
        print(f"  {s:<10}: {by_status.get(s, 0)}")
    print("\nby vertical:")
    for v in VERTICALS:
        if by_vertical.get(v):
            print(f"  {v:<12}: {by_vertical[v]}")
    print("\nby link_type:")
    for t in LINK_TYPES:
        if by_type.get(t):
            print(f"  {t:<12}: {by_type[t]}")
    win_rate = (len(won) / len(pitched) * 100) if pitched else 0.0
    print("\npipeline:")
    print(f"  pitched (past prospect): {len(pitched)}")
    print(f"  won                    : {len(won)}")
    print(f"  win rate               : {win_rate:.1f}%")
    print(f"  avg DR (won)           : {_avg_dr(won)}")
    if won:
        print("\nwon referring domains:")
        for r in won:
            url = r[COL["live_url"]] or "(no live_url logged)"
            print(f"  - {r[COL['target_domain']]:<32} {url}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Atomic referring-domains / backlink tracker.")
    p.add_argument("--file", default=DEFAULT_FILE, help=f"CSV path (default: {DEFAULT_FILE})")
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("add", help="append a new link prospect")
    a.add_argument("--vertical", required=True, help=f"one of {VERTICALS}")
    a.add_argument("--domain", required=True, help="target domain, e.g. hrus.co.il")
    a.add_argument("--prospect", required=True, help="human name of the site/contact")
    a.add_argument("--type", required=True, help=f"one of {LINK_TYPES}")
    a.add_argument("--asset", required=True, help="on-site URL to earn the link to")
    a.add_argument("--angle", required=True, help="one-line pitch angle")
    a.add_argument("--contact", default="", help="contact path (form/editor/email)")
    a.add_argument("--dr", default="", help="rough DR/authority estimate")
    a.set_defaults(func=cmd_add)

    s = sub.add_parser("set", help="update a prospect's status/fields")
    s.add_argument("--id", type=int, required=True)
    s.add_argument("--status", help=f"one of {STATUSES}")
    s.add_argument("--dr")
    s.add_argument("--live-url", dest="live_url")
    s.add_argument("--notes")
    s.add_argument("--asset")
    s.add_argument("--date", help="override the auto-stamped date (YYYY-MM-DD)")
    s.set_defaults(func=cmd_set)

    li = sub.add_parser("list", help="list prospects (optionally filtered)")
    li.add_argument("--status")
    li.add_argument("--vertical")
    li.add_argument("--type")
    li.set_defaults(func=cmd_list)

    sub.add_parser("report", help="print a pipeline summary").set_defaults(func=cmd_report)
    return p


def main(argv: list[str]) -> int:
    args = build_parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
