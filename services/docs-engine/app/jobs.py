"""Job implementations. These run inside worker processes (see pool.py)."""

from __future__ import annotations

from . import formats, office
from .errors import EngineError, bad_request


def run(name: str, payload: dict) -> dict:
    handler = _JOBS.get(name)
    if handler is None:
        raise EngineError("not_found", f"unknown job {name}", 404, "פעולה לא מוכרת")
    return handler(payload)


def _ping(payload: dict) -> dict:
    import os
    import tempfile

    testing = os.environ.get("DOCS_ENGINE_TEST_JOBS") == "1"
    delay = float(payload.get("sleep", 0))
    if testing and payload.get("spawn"):
        # Stand-in for a hung LibreOffice: a child in its own session, a
        # temp file, then the worker overruns its timeout.
        import subprocess

        from . import office

        child = subprocess.Popen(["sleep", "120"], start_new_session=True)
        if office.CHILD_GROUP is not None:
            office.CHILD_GROUP.value = child.pid
        with open(payload["spawn"], "w") as fh:
            fh.write(f"{child.pid}\n{tempfile.mkdtemp(prefix='lo-')}")
    if delay and testing:
        import time

        time.sleep(delay)
    return {"pong": True, "pid": os.getpid(), "tmp": tempfile.gettempdir()}


def _inspect(payload: dict) -> dict:
    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    if fmt == "pdf":
        from .pdf import inspect as pdf_inspect

        return pdf_inspect.inspect(data)
    from .docx import inspect as docx_inspect

    if fmt == "doc":
        docx = office.convert(data, "doc", "docx")
        result = docx_inspect.inspect(docx, source_format="doc", filename=payload.get("filename"))
        result["converted_from"] = "doc"
        return result
    return docx_inspect.inspect(data, filename=payload.get("filename"))


def _guard_docx(data: bytes, fmt: str) -> None:
    """Zip-bomb and entry limits before LibreOffice or python-docx inflate it."""
    if fmt == "docx":
        from .docx.package import Package

        Package(data)


def _render(payload: dict) -> dict:
    from .pdf import render

    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    _guard_docx(data, fmt)
    if fmt != "pdf":
        data = office.convert(data, fmt, "pdf")
    return render.render_pages(data, payload.get("pages") or [1], float(payload.get("dpi") or 110),
                               payload.get("clip"))


def _convert(payload: dict) -> dict:
    data: bytes = payload["data"]
    target = payload.get("to")
    if target not in ("docx", "pdf", "doc"):
        raise bad_request("'to' must be docx, doc or pdf")
    fmt = formats.sniff(data, payload.get("filename"))
    _guard_docx(data, fmt)
    if fmt == target:
        raise bad_request(f"the input is already {target}")
    if fmt == "pdf":
        raise EngineError("unsupported_conversion", "PDF to Word conversion is not supported", 422,
                          "המרה מ-PDF ל-Word אינה נתמכת")
    if target == "doc":
        # Export of a document uploaded as .doc: the edited DOCX back to Word
        # 97, with the check that nothing was lost on the way.
        from . import convert_check

        out = office.convert(data, "docx", "doc")
        return {"format": "doc", "_output": out, "check": convert_check.doc_check(data, out)}
    if fmt == "doc" and target == "pdf" and payload.get("via_docx", True):
        data = office.convert(data, "doc", "docx")
        fmt = "docx"
    out = office.convert(data, fmt, target, pdfua=bool(payload.get("pdfua", True)), pdfa=payload.get("pdfa"))
    result = {"format": target, "_output": out}
    if target == "pdf":
        from .pdf import inspect as pdf_inspect

        doc = pdf_inspect.open_pdf(out)
        try:
            result["page_count"] = doc.page_count
            result["tagged"] = pdf_inspect.is_tagged(doc)
        finally:
            doc.close()
    return result


def _match(payload: dict) -> dict:
    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    if fmt == "pdf":
        from .pdf import apply as pdf_apply

        return pdf_apply.match(data, payload.get("plan") or {})
    from .docx import apply as docx_apply

    if fmt == "doc":
        data = office.convert(data, "doc", "docx")
    result = docx_apply.match(data, payload.get("plan") or {})
    result["format"] = fmt
    return result


def _apply(payload: dict) -> dict:
    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    plan = payload.get("plan") or {}
    decisions = payload.get("decisions") or {}
    assets = payload.get("assets") or {}
    previews = bool(payload.get("previews", True))
    if fmt == "pdf":
        from .pdf import apply as pdf_apply

        return pdf_apply.apply(data, plan, decisions, assets, previews)
    from .docx import apply as docx_apply

    converted = False
    if fmt == "doc":
        data = office.convert(data, "doc", "docx")
        converted = True
    result = docx_apply.apply(data, plan, decisions, assets, previews, converted_from_doc=converted)
    if converted:
        result["converted_from"] = "doc"
    return result


def _concordance(payload: dict) -> dict:
    from . import concordance

    return concordance.run(payload["docs"], payload["terms"], int(payload.get("max_contexts") or 5))


def _search(payload: dict) -> dict:
    from . import concordance

    return concordance.search(payload["docs"], payload["phrases"], payload.get("variants_of") or [],
                              int(payload.get("max_contexts") or 5))


def _locate(payload: dict) -> dict:
    from . import locate

    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    _guard_docx(data, fmt)
    return locate.locate(data, payload.get("filename"), payload["phrases"])


def _generate(payload: dict) -> dict:
    try:
        from .generate import r2
    except ImportError:
        raise EngineError("not_implemented", "generate is not implemented in this engine version", 501,
                          "הפעולה עדיין אינה זמינה") from None
    template = payload.get("template")
    if template and formats.sniff(template, "template") != "docx":
        raise EngineError("unsupported_format", "the template must be a DOCX: analyze a .doc first and send the "
                          "docx_b64 it returns", 422, "תבנית הטופס צריכה להיות קובץ Word מסוג DOCX")
    parts: dict = {k: [str(v) for v in payload.get(k) or []] for k in ("remove_blocks", "header_blocks", "footer_blocks")
                   if payload.get(k)}
    if payload.get("roles"):
        parts["roles"] = {str(k): str(v) for k, v in payload["roles"].items()}
    return r2.generate(payload.get("spec") or {}, template, payload.get("assets") or {},
                       insert_at=payload.get("insert_at"), parts=parts or None)


def _template_analyze(payload: dict) -> dict:
    """A customer's Word file as the template of new forms: its blocks, insert
    points, fonts, header and footer, and page images. A .doc is converted
    first; the DOCX it became is returned, to be stored as the template."""
    import hashlib

    from .generate import template as template_mod

    data: bytes = payload["data"]
    fmt = formats.sniff(data, payload.get("filename"))
    if fmt == "pdf":
        raise EngineError("unsupported_format", "a template must be a Word file (DOCX or DOC)", 422,
                          "התבנית צריכה להיות קובץ Word")
    converted = None
    if fmt == "doc":
        data = office.convert(data, "doc", "docx")
        converted = "doc"
    else:
        _guard_docx(data, fmt)
    result = template_mod.analyze(data, previews=bool(payload.get("previews", True)))
    result["converted_from"] = converted
    result["template_sha256"] = hashlib.sha256(data).hexdigest()
    if converted:
        result["_docx"] = data
    return result


def _bands_analyze(payload: dict) -> dict:
    from . import bands

    return bands.analyze(payload["data"], payload.get("filename"), int(payload.get("page") or 1),
                         float(payload.get("dpi") or bands.ANALYZE_DPI), payload.get("form_code"), payload.get("title"))


def _bands_crop(payload: dict) -> dict:
    from . import bands

    return bands.crop(payload["data"], payload.get("filename"), int(payload.get("page") or 1),
                      payload.get("header"), payload.get("footer"), bool(payload.get("remove", True)),
                      payload.get("form_code"), payload.get("title"))


def _review_pdf(payload: dict) -> bytes:
    data: bytes = payload["data"]
    if formats.sniff(data, payload.get("filename")) != "pdf":
        raise EngineError("unsupported_format", "a proposal to review must be a PDF", 415, "אפשר לבדוק רק קובצי PDF")
    return data


def _review_prepare(payload: dict) -> dict:
    from .review import prepare

    return prepare.prepare(_review_pdf(payload), float(payload.get("dpi") or 150), payload.get("image_format") or "jpeg",
                           int(payload.get("quality") or 82), int(payload.get("thumb_width") or 160),
                           payload.get("render_pages"), bool(payload.get("words", True)), bool(payload.get("trim", False)))


def _review_render(payload: dict) -> dict:
    from .review import prepare

    return prepare.render(_review_pdf(payload), payload.get("pages") or [], float(payload.get("dpi") or 150),
                          payload.get("image_format") or "jpeg", int(payload.get("quality") or 82),
                          bool(payload.get("trim", False)))


def _review_crop(payload: dict) -> dict:
    from .review import prepare

    return prepare.crops(_review_pdf(payload), payload.get("crops") or [], float(payload.get("dpi") or 300),
                         payload.get("image_format") or "jpeg", int(payload.get("quality") or 86))


def _review_whiteout(payload: dict) -> dict:
    from .review import prepare

    return prepare.whiteout(_review_pdf(payload), payload.get("rects") or [])


def _not_yet(name: str):
    def handler(payload: dict) -> dict:
        raise EngineError("not_implemented", f"{name} is not implemented in this engine version", 501,
                          "הפעולה עדיין אינה זמינה")

    return handler


_JOBS = {
    "ping": _ping,
    "inspect": _inspect,
    "render": _render,
    "convert": _convert,
    "concordance": _concordance,
    "search": _search,
    "locate": _locate,
    "match": _match,
    "apply": _apply,
    "generate": _generate,
    "template_analyze": _template_analyze,
    "bands_analyze": _bands_analyze,
    "bands_crop": _bands_crop,
    "review_prepare": _review_prepare,
    "review_render": _review_render,
    "review_crop": _review_crop,
    "review_whiteout": _review_whiteout,
}
