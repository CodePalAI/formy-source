#!/usr/bin/env python3
"""Smoke-test a running docs-engine (local container or a deployed task).

    python tools/smoke.py --url http://localhost:8080
    python tools/smoke.py --url http://docs.<namespace>:8080 --token "$DOCS_ENGINE_TOKEN"

Checks /healthz, then inspect, match and apply on the bundled t972 sample;
a new form (R2) on our own page; a customer's Word template analyzed (DOCX,
and a .doc converted on the way) and a form generated into it; and a DOCX
exported as .doc with its conversion check. Prints one line per step and
exits non-zero on the first failure. Uses only the standard library, so it
runs from any task with Python 3.
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
FIXTURE = FIXTURES / "t972.pdf"
PLAN = {"rules": [
    {"id": "r1", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
     "morphology": "he_definite_np"},
    {"id": "r2", "type": "replace_logo", "asset": "studio_asset:new_logo"},
]}


def call(url: str, path: str, body: dict | None, token: str | None, timeout: float = 300) -> dict:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url.rstrip("/") + path, data=data, method="GET" if body is None else "POST",
                                 headers={"Content-Type": "application/json"})
    if token:
        req.add_header("X-Docs-Engine-Token", token)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return {"_status": exc.code, **json.loads(exc.read().decode("utf-8") or "{}")}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8080")
    ap.add_argument("--token", default=None)
    args = ap.parse_args()
    pdf = base64.b64encode(FIXTURE.read_bytes()).decode("ascii")
    b64 = lambda name: base64.b64encode((FIXTURES / name).read_bytes()).decode("ascii")  # noqa: E731
    template, docx, doc = b64("template-letterhead-marker.docx"), b64("t8422.docx"), b64("t8422.doc")
    spec = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text("utf-8"))
    steps = [
        ("healthz", "/healthz", None, lambda r: r.get("status") == "ok"),
        ("inspect", "/v1/inspect", {"input_b64": pdf, "filename": "t972.pdf"},
         lambda r: r.get("form_code") == "972" and r.get("health", {}).get("old_logo") is True),
        ("match", "/v1/match", {"input_b64": pdf, "filename": "t972.pdf", "plan": PLAN},
         lambda r: r.get("counts", {}).get("r1", {}).get("total", 0) >= 1),
        ("apply", "/v1/apply", {"input_b64": pdf, "filename": "t972.pdf", "plan": PLAN, "previews": False},
         lambda r: r.get("qa", {}).get("grade") == "green" and r.get("output_b64")),
        ("generate", "/v1/generate", {"spec": spec},
         lambda r: r.get("docx_b64") and r.get("pdf_b64") and r.get("tagged") is True),
        ("tpl_analyze", "/v1/template/analyze", {"input_b64": template, "filename": "template.docx"},
         lambda r: r.get("suggested_insert_at") == "b5:replace" and r.get("pages")
         and "static_page_count: עמוד 1 מתוך 4" in r.get("warnings", [])),
        ("tpl_doc", "/v1/template/analyze", {"input_b64": doc, "filename": "t8422.doc", "previews": False},
         lambda r: r.get("converted_from") == "doc" and r.get("docx_b64") and r.get("blocks")),
        ("tpl_generate", "/v1/generate", {"spec": spec, "template_b64": template, "insert_at": "b5:replace"},
         lambda r: r.get("template", {}).get("check", {}).get("ok") is True and r.get("pdf_b64")
         and r.get("tagged") is True),
        ("to_doc", "/v1/convert", {"input_b64": docx, "filename": "t8422.docx", "to": "doc"},
         lambda r: r.get("output_format") == "doc" and r.get("output_b64") and r.get("check", {}).get("ok") is True),
    ]
    for name, path, body, ok in steps:
        t0 = time.time()
        res = call(args.url, path, body, args.token)
        dt = time.time() - t0
        good = bool(ok(res))
        detail = res.get("engine_version") if good else json.dumps(res, ensure_ascii=False)[:300]
        print(f"{'ok  ' if good else 'FAIL'} {name:12s} {dt:5.2f}s {detail}")
        if not good:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
