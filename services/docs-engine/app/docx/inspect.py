"""DOCX (and converted DOC) inspection."""

from __future__ import annotations

import re

from .. import health, office
from ..errors import EngineError
from . import images, textmap
from .package import Package


def inspect(data: bytes, source_format: str = "docx", with_preview: bool = True, filename: str | None = None) -> dict:
    pkg = Package(data)
    if not pkg.has("word/document.xml"):
        raise EngineError("unsupported_format", "not a Word document", 415, "סוג הקובץ אינו נתמך")
    paras = textmap.map_document(pkg)
    flows = [p.text for p in paras if p.branch != "fallback" and p.text.strip()]
    text = textmap.visible_text(paras)
    h = health.text_health(flows)
    code, version = h.pop("_form_code"), h.pop("_version_label")
    props = textmap.docprops(pkg)
    logos = images.find_logos(pkg)
    h["old_logo"] = any(lg["kind"] == "old" for lg in logos)
    h["new_logo"] = any(lg["kind"] == "new" for lg in logos)
    h["untagged"] = False
    h["scanned_pages"] = 0
    result = {
        "format": source_format,
        "page_count": int(props["pages"]) if props.get("pages", "").isdigit() else None,
        "page_sizes": [],
        "page_size": None,
        "producer": " ".join(filter(None, [props.get("application"), props.get("appversion")])),
        "creator": props.get("creator", ""),
        "tagged": None,
        "fonts": _fonts(pkg),
        "language": health.language_of(text),
        "form_code": code,
        "version_label": version,
        "title_guess": _title(props.get("title"), paras, filename),
        "text_excerpt": text[:20000],
        "text": text[:300000],
        "health": h,
        "logos": logos,
        "docprops": props,
        "thumbnail_png": None,
    }
    if with_preview and office.soffice_available():
        try:
            from ..pdf import inspect as pdf_inspect

            pdf = office.convert(data, "docx", "pdf", pdfua=False, timeout=90)
            doc = pdf_inspect.open_pdf(pdf)
            try:
                result["page_count"] = doc.page_count
                sizes = []
                for page in doc:
                    r = page.rect
                    sizes.append({"width": round(r.width, 1), "height": round(r.height, 1),
                                  "name": pdf_inspect.page_size_name(r.width, r.height)})
                result["page_sizes"] = sizes
                names = {s["name"] for s in sizes}
                result["page_size"] = sizes[0]["name"] if len(names) == 1 else "mixed"
                result["thumbnail_png"] = pdf_inspect.thumbnail(doc[0])
            finally:
                doc.close()
        except EngineError as exc:
            result["preview_error"] = exc.code
    return result


def _fonts(pkg: Package) -> list[dict]:
    if not pkg.has("word/fontTable.xml"):
        return []
    root = pkg.xml("word/fontTable.xml")
    out = []
    for f in root.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}font"):
        name = f.get("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}name")
        if name:
            out.append({"name": name, "subset": False, "embedded": False, "type": "docx", "encoding": ""})
    return out


_ORG = re.compile(r"מוסד\s+ל?ביטוח|הביטוח\s+הלאומי|^\W*$|מינהל|אגף|לשימוש|סריקה|חותמת")


def _title(prop_title: str | None, paras: list, filename: str | None = None) -> str | None:
    """docProps' title when it is a real title (Word often keeps the
    organisation's name there), else the largest, then boldest, heading-like
    paragraph in the top third of the body, else the file's name."""
    if prop_title and not _ORG.search(prop_title) and not health.NOT_A_TITLE.search(prop_title):
        return prop_title.strip()[:200]
    body = [p for p in paras if p.part == "word/document.xml" and p.branch != "fallback" and p.text.strip()]
    top = body[: max(8, len(body) // 3)]
    best = None
    for i, para in enumerate(top):
        t = " ".join(para.text.split())
        if not (6 <= len(t) <= 120) or _ORG.search(t) or health.NOT_A_TITLE.search(t) or \
                re.search(r"בל\s*/|/\s*בל|עמוד\s*\d", t):
            continue
        size, bold = _run_style(para.el)
        key = (size, bold, -i)
        if best is None or key > best[0]:
            best = (key, t)
    if best is not None:
        return best[1][:200]
    if filename:
        import os

        return os.path.splitext(os.path.basename(filename))[0].split("__")[-1] or None
    return None


def _run_style(p) -> tuple[float, bool]:
    """The largest run size (points) in a paragraph, and whether it is bold."""
    from .package import qn

    size, bold = 0.0, False
    for rpr in p.iter(qn("w:rPr")):
        for tag in ("w:sz", "w:szCs"):
            el = rpr.find(qn(tag))
            if el is not None and (el.get(qn("w:val")) or "").isdigit():
                size = max(size, int(el.get(qn("w:val"))) / 2)
        for tag in ("w:b", "w:bCs"):
            el = rpr.find(qn(tag))
            if el is not None and el.get(qn("w:val"), "true") not in ("0", "false"):
                bold = True
    return size, bold
