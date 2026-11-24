"""Where a phrase is on the page: rectangles for highlight boxes in the viewer."""

from __future__ import annotations

from . import formats, morph, office
from .concordance import _rule


def locate(data: bytes, filename: str | None, phrases: list) -> dict:
    """Page and rectangles (PDF points, top-left origin) of every match.

    A Word file is located in its LibreOffice rendering, the same one its
    previews show.
    """
    from .pdf import match as match_mod
    from .pdf import textmodel
    from .pdf.inspect import open_pdf

    fmt = formats.sniff(data, filename)
    if fmt in ("docx", "doc"):
        data = office.convert(data, fmt, "pdf")
    specs = []
    for i, raw in enumerate(phrases):
        spec = raw if isinstance(raw, dict) else {"phrase": str(raw)}
        if morph.canonical(str(spec.get("phrase") or spec.get("term") or spec.get("find") or "")):
            specs.append(_rule(spec, f"p{i}"))
    doc = open_pdf(data)
    try:
        model = textmodel.build(doc)
        occs, _protected = match_mod.find(model, specs)
        hits = []
        for o in occs:
            rect = doc[o.page].rect
            hits.append({"phrase_key": o.rule_id, "page": o.page + 1, "rects": o.rects,
                         "text": morph.canonical(o.text), "page_width_pt": round(rect.width, 2),
                         "page_height_pt": round(rect.height, 2)})
        return {"format": fmt, "rendered_from": fmt if fmt != "pdf" else None, "hits": hits,
                "page_count": doc.page_count}
    finally:
        doc.close()
