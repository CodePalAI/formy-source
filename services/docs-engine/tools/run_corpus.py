#!/usr/bin/env python3
"""Proof at scale: apply the standard BTL rebrand plan to a whole corpus.

    python tools/run_corpus.py --corpus /path/to/corpus/files --out out/corpus --jobs 8

For every document it runs inspect, apply (rename + logo, no decisions: short
references and bare names are kept, as a reviewer would leave them by default)
and the idempotency re-apply, then writes:

    report.json / report.csv   one row per document
    summary.json / summary.md  grade distribution, failures by reason, seconds per doc
    sheets/index.html          contact sheets: before/after crops of every edit

Grades are the engine's own QA verdicts; nothing here re-grades them.
"""

from __future__ import annotations

import argparse
import base64
import collections
import csv
import html
import io
import json
import os
import random
import statistics
import sys
import time
import traceback
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

STANDARD_PLAN = {
    "rules": [
        {"id": "r1", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
         "morphology": "he_definite_np", "extra_variants": ["המוסד לביטוח הלאומי", "מוסד ביטוח לאומי"],
         "exceptions": ["חוק הביטוח הלאומי", "דמי ביטוח לאומי"],
         "ambiguous": [
             {"pattern": "המוסד", "morphology": "he_definite_np", "proposed_replace": "הביטוח הלאומי"},
             {"pattern": "ביטוח לאומי", "morphology": "he_bare_np", "proposed_replace": "הביטוח הלאומי"}],
         "enabled": True},
        {"id": "r2", "type": "replace_logo", "asset": "studio_asset:new_logo", "match": "header_logo",
         "enabled": True},
    ]
}


# The full demo plan: the rebrand plus the WhatsApp line and a version bump.
DEMO_PLAN = {"rules": STANDARD_PLAN["rules"] + [
    {"id": "r3", "type": "insert_line", "text": "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000",
     "placement": "above_footer_code", "enabled": True},
    {"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": True, "enabled": True},
]}
# Generic requests from the golden set (golden-requests.md, C2-C5).
GENERIC_PLANS = {
    "c2": {"rules": [{"id": "c2", "type": "replace_text", "pairs": [{"find": "04-8812345", "replace": "08-6060606"}],
                      "digits_flexible": True}]},
    "c3": {"rules": [{"id": "c3", "type": "replace_text", "pairs": [{"find": "בדואר, בפקס או", "replace": "בדואר או"}]}]},
    "c4": {"rules": [{"id": "c4", "type": "replace_text", "pairs": [{"find": "מס' זהות", "replace": "מספר זהות"}]}]},
    "c5": {"rules": [{"id": "c5", "type": "replace_text",
                      "pairs": [{"find": "אני הח\"מ", "replace": "אני החתום/ה מטה"}]}]},
}
PLANS = {"standard": STANDARD_PLAN, "demo": DEMO_PLAN, **GENERIC_PLANS}


def accept_all(path: str, data: bytes, plan: dict) -> dict:
    """Decisions that accept every suggestion: each occurrence waiting for a
    person is replaced, as when a user approves all of the AI's proposals."""
    from app import jobs

    m = jobs.run("match", {"data": data, "filename": path, "plan": plan})
    return {x["occurrence_id"]: "replace" for x in m.get("matches", []) if x.get("needs_decision")}


def process(path: str, want_crops: bool, plan_name: str = "standard", accept: bool = False) -> dict:
    from app import jobs
    from app.errors import EngineError

    row: dict = {"file": os.path.basename(path), "size": os.path.getsize(path)}
    data = Path(path).read_bytes()
    t0 = time.time()
    try:
        ins = jobs.run("inspect", {"data": data, "filename": path, "preview": False})
        h = ins.get("health", {})
        row.update({
            "format": ins.get("format"), "pages": ins.get("page_count"), "language": ins.get("language"),
            "producer": (ins.get("producer") or "")[:40], "tagged": ins.get("tagged"),
            "form_code": ins.get("form_code"), "version_label": ins.get("version_label"),
            "old_name": h.get("old_name", 0), "short_refs": h.get("short_refs", 0),
            "bare_name": h.get("bare_name", 0), "cross_line": h.get("cross_line_hits", 0),
            "old_logo": h.get("old_logo"), "arabic_old_name": h.get("arabic_old_name", 0),
            "scanned_pages": h.get("scanned_pages", 0),
        })
    except EngineError as exc:
        row.update({"grade": "error", "error": f"inspect: {exc.code}: {exc.message}"[:300]})
        row["seconds"] = round(time.time() - t0, 2)
        return row
    t1 = time.time()
    decisions = {}
    if accept:
        try:
            decisions = accept_all(path, data, PLANS[plan_name])
        except EngineError:
            decisions = {}
    row["decisions_replace"] = len(decisions)
    try:
        res = jobs.run("apply", {"data": data, "filename": path, "plan": PLANS[plan_name], "decisions": decisions,
                                 "previews": False})
    except EngineError as exc:
        row.update({"grade": "error", "error": f"apply: {exc.code}: {exc.message}"[:300]})
        row["seconds"] = round(time.time() - t0, 2)
        return row
    except Exception as exc:  # noqa: BLE001
        row.update({"grade": "error", "error": f"crash: {type(exc).__name__}: {exc}"[:300],
                    "trace": traceback.format_exc()[-1500:]})
        row["seconds"] = round(time.time() - t0, 2)
        return row
    row["apply_seconds"] = round(time.time() - t1, 2)
    qa = res.get("qa", {})
    row["grade"] = qa.get("grade")
    row["changed"] = res.get("changed")
    row["ops"] = len(res.get("ops", []))
    row["text_ops"] = sum(1 for o in res.get("ops", []) if o.get("type") == "replace_text")
    row["logo_ops"] = sum(1 for o in res.get("ops", []) if o.get("type") == "replace_logo")
    row["failed_checks"] = [c["id"] for c in qa.get("checks", []) if not c.get("ok")]
    row["check_details"] = {c["id"]: c.get("detail", "")[:200] for c in qa.get("checks", []) if not c.get("ok")}
    requested = [s for s in res.get("skipped", []) if s.get("requested")]
    row["skipped_requested"] = len(requested)
    row["skip_reasons"] = sorted({s.get("reason_code") or s.get("reason", "")[:80] for s in requested})
    row["reasons_he"] = qa.get("reasons_he", [])
    row["reason_codes"] = qa.get("reason_codes", [])
    row["note_codes"] = qa.get("note_codes", [])
    vis = next((c for c in qa.get("checks", []) if c.get("id") == "visibility"), None)
    row["hidden_lines_edited"] = (vis or {}).get("data", {}).get("hidden_lines", 0)
    row["insert_placement"] = next((o.get("placement") for o in res.get("ops", []) if o.get("type") == "insert_line"),
                                   None)
    out = res.get("_output")
    if out is not None:
        try:
            again = jobs.run("apply", {"data": out, "filename": path, "plan": PLANS[plan_name], "decisions": decisions,
                                       "previews": False})
            row["idempotent"] = (not again.get("changed")) and not again.get("ops")
        except Exception as exc:  # noqa: BLE001
            row["idempotent"] = False
            row["idempotency_error"] = str(exc)[:200]
        if want_crops and row.get("format") == "pdf":
            row["crops"] = crops(data, out, res.get("ops", []))
    row["seconds"] = round(time.time() - t0, 2)
    return row


def crops(before: bytes, after: bytes, ops: list[dict], dpi: int = 100, limit: int = 6) -> list[dict]:
    import pymupdf

    a = pymupdf.open(stream=before, filetype="pdf")
    b = pymupdf.open(stream=after, filetype="pdf")
    out = []
    try:
        for op in ops[:limit]:
            page = op["page"] - 1
            r = pymupdf.Rect(op["bbox"])
            clip = pymupdf.Rect(r.x0 - 60, r.y0 - 10, r.x1 + 60, r.y1 + 10) & a[page].rect
            pa = a[page].get_pixmap(dpi=dpi, clip=clip, alpha=False).tobytes("png")
            pb = b[page].get_pixmap(dpi=dpi, clip=clip, alpha=False).tobytes("png")
            out.append({"page": op["page"], "type": op.get("type"), "before_text": op.get("before"),
                        "after_text": op.get("after"), "before": base64.b64encode(pa).decode(),
                        "after": base64.b64encode(pb).decode()})
    finally:
        a.close()
        b.close()
    return out


def is_affected_hebrew(row: dict) -> bool:
    return row.get("language") in ("he", "mixed") and (row.get("old_name", 0) > 0 or bool(row.get("old_logo")))


def summarize(rows: list[dict]) -> dict:
    affected = [r for r in rows if is_affected_hebrew(r)]
    grades_all = collections.Counter(r.get("grade") for r in rows)
    grades_aff = collections.Counter(r.get("grade") for r in affected)
    failures = collections.Counter()
    for r in rows:
        for c in r.get("failed_checks", []):
            failures[f"check:{c}"] += 1
        for s in r.get("skip_reasons", []):
            failures[f"skip:{s}"] += 1
        if r.get("grade") == "error":
            failures[f"error:{(r.get('error') or '')[:60]}"] += 1
    secs = [r["seconds"] for r in rows if "seconds" in r]
    apply_secs = [r["apply_seconds"] for r in rows if "apply_seconds" in r]
    changed = [r for r in rows if r.get("changed")]
    non_idem = [r["file"] for r in changed if r.get("idempotent") is False]
    raster_clean = sum(1 for r in changed if "raster" not in r.get("failed_checks", []))
    n_aff = len(affected) or 1
    return {
        "documents": len(rows),
        "affected_hebrew": len(affected),
        "grades_all": dict(grades_all),
        "grades_affected_hebrew": dict(grades_aff),
        "green_rate_affected_hebrew": round(grades_aff.get("green", 0) / n_aff, 4),
        "failures": dict(failures.most_common()),
        "seconds_per_doc": {"mean": round(statistics.mean(secs), 2) if secs else None,
                            "median": round(statistics.median(secs), 2) if secs else None,
                            "p95": round(sorted(secs)[int(0.95 * (len(secs) - 1))], 2) if secs else None,
                            "max": round(max(secs), 2) if secs else None},
        "apply_seconds_per_doc": {"mean": round(statistics.mean(apply_secs), 2) if apply_secs else None,
                                  "p95": round(sorted(apply_secs)[int(0.95 * (len(apply_secs) - 1))], 2)
                                  if apply_secs else None},
        "text_ops": sum(r.get("text_ops", 0) for r in rows),
        "logo_ops": sum(r.get("logo_ops", 0) for r in rows),
        "skipped_requested": sum(r.get("skipped_requested", 0) for r in rows),
        "insert_placements": dict(collections.Counter(r["insert_placement"] for r in affected
                                                      if r.get("insert_placement")).most_common()),
        "documents_with_hidden_text_edited": sum(1 for r in rows if r.get("hidden_lines_edited")),
        "note_codes": dict(collections.Counter(c for r in rows for c in r.get("note_codes", []))),
        "overlap_or_visibility_failures": sorted(r["file"] for r in rows
                                                 if {"overlap", "visibility"} & set(r.get("failed_checks", []))),
        "changed_documents": len(changed),
        "changed_with_zero_pixels_outside_edits": raster_clean,
        "not_idempotent": non_idem,
    }


def write_reports(rows: list[dict], summary: dict, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    slim = [{k: v for k, v in r.items() if k not in ("crops", "trace")} for r in rows]
    (out / "report.json").write_text(json.dumps(slim, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf-8")
    cols = ["file", "format", "language", "pages", "producer", "tagged", "form_code", "version_label", "old_name",
            "short_refs", "bare_name", "cross_line", "old_logo", "grade", "changed", "ops", "text_ops",
            "logo_ops", "skipped_requested", "failed_checks", "skip_reasons", "idempotent", "seconds", "error"]
    with open(out / "report.csv", "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(cols)
        for r in slim:
            w.writerow([";".join(r.get(c)) if isinstance(r.get(c), list) else r.get(c, "") for c in cols])
    lines = ["# Corpus run", "", f"Documents: {summary['documents']}  ",
             f"Affected Hebrew forms (old name or old logo): {summary['affected_hebrew']}  ",
             f"Green rate on affected Hebrew forms: {summary['green_rate_affected_hebrew'] * 100:.1f}%", "",
             "| Grade | All | Affected Hebrew |", "|---|---|---|"]
    for g in ("green", "yellow", "red", "unchanged", "error"):
        lines.append(f"| {g} | {summary['grades_all'].get(g, 0)} | {summary['grades_affected_hebrew'].get(g, 0)} |")
    lines += ["", f"Changed documents: {summary['changed_documents']}; with zero changed pixels outside edit "
                  f"regions: {summary['changed_with_zero_pixels_outside_edits']}", "",
              f"Seconds per document: {summary['seconds_per_doc']}", "", "## Failures by reason", "",
              "| Reason | Documents |", "|---|---|"]
    for k, v in summary["failures"].items():
        lines.append(f"| {k} | {v} |")
    if summary["not_idempotent"]:
        lines += ["", "Not idempotent: " + ", ".join(summary["not_idempotent"])]
    (out / "summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_sheets(rows: list[dict], out: Path, per_page: int = 40) -> None:
    sheets = out / "sheets"
    sheets.mkdir(parents=True, exist_ok=True)
    with_crops = [r for r in rows if r.get("crops")]
    pages = [with_crops[i:i + per_page] for i in range(0, len(with_crops), per_page)]
    index = ["<!doctype html><meta charset=utf-8><title>Contact sheets</title><body dir=rtl style='font-family:sans-serif'>",
             "<h1>גיליונות השוואה</h1><ul>"]
    for n, chunk in enumerate(pages, 1):
        name = f"sheet-{n:02d}.html"
        index.append(f"<li><a href='{name}'>{name}</a> ({len(chunk)} מסמכים)</li>")
        body = ["<!doctype html><meta charset=utf-8><body dir=rtl style='font-family:sans-serif'>",
                "<style>img{border:1px solid #ccc;max-width:100%}td{vertical-align:top;padding:4px}"
                ".green{color:#0a0}.yellow{color:#b80}.red{color:#c00}</style>"]
        for r in chunk:
            g = html.escape(str(r.get("grade")))
            body.append(f"<h3>{html.escape(r['file'])} <span class='{g}'>{g}</span></h3><table>")
            for c in r["crops"]:
                body.append("<tr><td>לפני<br><img src='data:image/png;base64," + c["before"] + "'></td>"
                            "<td>אחרי<br><img src='data:image/png;base64," + c["after"] + "'></td>"
                            f"<td>{html.escape(str(c.get('before_text')))} ← {html.escape(str(c.get('after_text')))}</td></tr>")
            body.append("</table>")
        (sheets / name).write_text("\n".join(body), encoding="utf-8")
    index.append("</ul>")
    (sheets / "index.html").write_text("\n".join(index), encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--out", default=str(ROOT / "out" / "corpus"))
    ap.add_argument("--jobs", type=int, default=max(1, (os.cpu_count() or 2) - 2))
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--sample", type=int, default=0, help="a random sample of this many documents (by --seed)")
    ap.add_argument("--only", default="")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--crops", type=int, default=60, help="documents to include in the contact sheets (0 = all)")
    ap.add_argument("--plan", choices=sorted(PLANS), default="standard",
                    help="standard: rename + logo; demo: also the WhatsApp line and a version bump")
    ap.add_argument("--accept-all", action="store_true",
                    help="replace every occurrence that waits for a decision (all AI suggestions accepted)")
    args = ap.parse_args()
    files = sorted(str(p) for p in Path(args.corpus).iterdir()
                   if p.suffix.lower() in (".pdf", ".doc", ".docx") and args.only in p.name)
    if args.limit:
        files = files[:args.limit]
    rnd = random.Random(args.seed)
    if args.sample and args.sample < len(files):
        files = sorted(rnd.sample(files, args.sample))
    crop_set = set(files) if args.crops == 0 else set(rnd.sample(files, min(args.crops, len(files))))
    rows: list[dict] = []
    t0 = time.time()
    with ProcessPoolExecutor(max_workers=args.jobs) as pool:
        futs = {pool.submit(process, f, f in crop_set, args.plan, args.accept_all): f for f in files}
        for i, fut in enumerate(as_completed(futs), 1):
            f = futs[fut]
            try:
                row = fut.result()
            except Exception as exc:  # noqa: BLE001
                row = {"file": os.path.basename(f), "grade": "error", "error": f"worker: {exc}"[:300]}
            rows.append(row)
            if i % 25 == 0 or i == len(files):
                print(f"[{i}/{len(files)}] {time.time() - t0:.0f}s", flush=True)
    rows.sort(key=lambda r: r["file"])
    summary = summarize(rows)
    summary["wall_seconds"] = round(time.time() - t0, 1)
    summary["jobs"] = args.jobs
    out = Path(args.out)
    write_reports(rows, summary, out)
    write_sheets(rows, out)
    print(json.dumps({k: summary[k] for k in ("documents", "affected_hebrew", "grades_affected_hebrew",
                                              "green_rate_affected_hebrew", "seconds_per_doc", "wall_seconds")},
                     ensure_ascii=False, indent=1))
    print(json.dumps(dict(list(summary["failures"].items())[:25]), ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
