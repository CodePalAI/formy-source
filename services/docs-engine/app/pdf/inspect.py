"""PDF inspection: properties, health and a thumbnail."""

from __future__ import annotations

import pymupdf

from .. import config, health
from ..errors import EngineError, corrupt
from . import logo, textmodel


def open_pdf(data: bytes) -> pymupdf.Document:
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception as exc:  # noqa: BLE001 - MuPDF raises plain RuntimeError/FileDataError
        raise corrupt(f"cannot open PDF: {exc}") from exc
    if doc.needs_pass:
        raise EngineError("encrypted", "the PDF is password protected", 422, "הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה והעלו אותו שוב.")
    if doc.page_count == 0:
        raise corrupt("the PDF has no pages")
    if doc.page_count > config.MAX_PAGES:
        raise EngineError("input_too_large", f"{doc.page_count} pages; the limit is {config.MAX_PAGES}", 413,
                          f"בקובץ יש {doc.page_count} עמודים, ואפשר לעבד עד {config.MAX_PAGES}")
    return doc


def page_size_name(width: float, height: float) -> str:
    w, h = sorted((width, height))
    if abs(w - 595.3) <= 3 and abs(h - 841.9) <= 3:
        return "A4"
    if abs(w - 612) <= 3 and abs(h - 792) <= 3:
        return "Letter"
    if abs(w - 612) <= 3 and abs(h - 1008) <= 3:
        return "Legal"
    return "other"


def is_tagged(doc: pymupdf.Document) -> bool:
    try:
        cat = doc.pdf_catalog()
        kind, _ = doc.xref_get_key(cat, "StructTreeRoot")
        return kind not in ("null", None)
    except Exception:  # noqa: BLE001
        return False


def font_list(doc: pymupdf.Document) -> list[dict]:
    seen: dict[str, dict] = {}
    for page in doc:
        for xref, ext, ftype, basefont, _name, encoding, *_ in page.get_fonts(full=True):
            name = basefont.split("+", 1)[-1]
            if name in seen:
                continue
            seen[name] = {
                "name": name,
                "subset": "+" in basefont,
                "embedded": ext not in ("n/a", ""),
                "type": ftype,
                "encoding": encoding,
            }
    return sorted(seen.values(), key=lambda f: f["name"])


def thumbnail(page: pymupdf.Page, width_px: int = 240) -> bytes:
    zoom = width_px / max(page.rect.width, 1)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    return pix.tobytes("png")


def inspect(data: bytes) -> dict:
    doc = open_pdf(data)
    try:
        model = textmodel.build(doc)
        flows = [f.text for f in model.flows]
        text = model.plain_text()
        h = health.text_health(flows)
        code, version = h.pop("_form_code"), h.pop("_version_label")
        sizes = []
        for page in doc:
            r = page.rect
            sizes.append({"width": round(r.width, 1), "height": round(r.height, 1),
                          "name": page_size_name(r.width, r.height)})
        names = {s["name"] for s in sizes}
        meta = doc.metadata or {}
        tagged = is_tagged(doc)
        logos = logo.find_logos(doc) + [{k: v for k, v in g.items() if k != "_char"}
                                        for g in logo.find_glyph_logos(doc)]
        h["old_logo"] = any(lg["kind"] == "old" for lg in logos)
        h["new_logo"] = any(lg["kind"] == "new" for lg in logos)
        h["untagged"] = not tagged
        h["scanned_pages"] = model.scanned_pages
        return {
            "format": "pdf",
            "page_count": doc.page_count,
            "page_sizes": sizes,
            "page_size": sizes[0]["name"] if len(names) == 1 else "mixed",
            "producer": (meta.get("producer") or "").strip(),
            "creator": (meta.get("creator") or "").strip(),
            "tagged": tagged,
            "fonts": font_list(doc),
            "language": health.language_of(text),
            "form_code": code,
            "version_label": version,
            "title_guess": model.title_guess(),
            "text_excerpt": text[:20000],
            "text": text[:300000],
            "page_offsets": [o for o in model.page_offsets() if o < 300000],
            "health": h,
            "logos": logos,
            "thumbnail_png": thumbnail(doc[0]),
        }
    finally:
        doc.close()
