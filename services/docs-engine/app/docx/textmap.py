"""Run-aware text map of every story part of a DOCX.

Covers the body, every header/footer, foot/endnotes, table cells, content
controls (w:sdt) and text boxes. A text box exists twice inside
mc:AlternateContent (DrawingML in mc:Choice, VML in mc:Fallback); both
copies are mapped, and a Fallback paragraph shares the location key of its
Choice twin so one decision covers both. Deleted text (w:delText, w:del,
w:moveFrom) and field codes (w:instrText) are not text.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from lxml import etree

from .package import NS, Package, qn

W_P = qn("w:p")
W_R = qn("w:r")
W_T = qn("w:t")
W_TAB = qn("w:tab")
W_BR = qn("w:br")
W_CR = qn("w:cr")
W_SYM = qn("w:sym")
W_NBH = qn("w:noBreakHyphen")
W_DEL = qn("w:del")
W_MOVE_FROM = qn("w:moveFrom")
MC_CHOICE = qn("mc:Choice")
MC_FALLBACK = qn("mc:Fallback")
MC_ALT = qn("mc:AlternateContent")
W_TXBX = qn("w:txbxContent")


@dataclass
class Piece:
    start: int
    end: int
    kind: str  # t | tab | br | sym
    el: etree._Element
    run: etree._Element | None


@dataclass
class Para:
    part: str
    el: etree._Element
    key: str
    branch: str  # main | choice | fallback
    text: str = ""
    pieces: list[Piece] = field(default_factory=list)


def _owner_paragraph(el: etree._Element) -> etree._Element | None:
    cur = el.getparent()
    while cur is not None:
        if cur.tag == W_P:
            return cur
        cur = cur.getparent()
    return None


def _inside(el: etree._Element, stop: etree._Element, tags: tuple[str, ...]) -> bool:
    cur = el.getparent()
    while cur is not None and cur is not stop:
        if cur.tag in tags:
            return True
        cur = cur.getparent()
    return False


def _branch(p: etree._Element) -> str:
    cur = p.getparent()
    while cur is not None:
        if cur.tag == MC_FALLBACK:
            return "fallback"
        if cur.tag == MC_CHOICE:
            return "choice"
        cur = cur.getparent()
    return "main"


def _run_of(el: etree._Element) -> etree._Element | None:
    cur = el.getparent()
    while cur is not None and cur.tag != W_P:
        if cur.tag == W_R:
            return cur
        cur = cur.getparent()
    return None


def map_paragraph(part: str, p: etree._Element, key: str, branch: str) -> Para:
    para = Para(part, p, key, branch)
    chunks: list[str] = []
    pos = 0
    for el in p.iter(W_T, W_TAB, W_BR, W_CR, W_SYM, W_NBH):
        if _owner_paragraph(el) is not p:
            continue
        if _inside(el, p, (W_DEL, W_MOVE_FROM)):
            continue
        tag = el.tag
        if tag == W_T:
            text = el.text or ""
            kind = "t"
        elif tag == W_TAB:
            if el.getparent() is not None and el.getparent().tag == qn("w:tabs"):
                continue
            text, kind = "\t", "tab"
        elif tag in (W_BR, W_CR):
            btype = el.get(qn("w:type"))
            text, kind = ("\u2029" if btype == "page" else "\n"), "br"
        elif tag == W_NBH:
            text, kind = "-", "sym"
        else:
            text, kind = "\ufffc", "sym"
        if not text:
            continue
        para.pieces.append(Piece(pos, pos + len(text), kind, el, _run_of(el)))
        chunks.append(text)
        pos += len(text)
    para.text = "".join(chunks)
    return para


def map_part(pkg: Package, part: str) -> list[Para]:
    root = pkg.xml(part)
    paras: list[Para] = []
    counter = 0
    fallback_keys: dict[int, list[str]] = {}
    pending_choice: dict[int, list[str]] = {}
    for p in root.iter(W_P):
        branch = _branch(p)
        alt = _nearest(p, MC_ALT)
        if branch == "fallback" and alt is not None:
            keys = pending_choice.get(id(alt), [])
            used = fallback_keys.setdefault(id(alt), [])
            if len(used) < len(keys):
                key = keys[len(used)]
            else:
                key = f"{part}#fb{counter}"
                counter += 1
            used.append(key)
        else:
            key = f"{part}#p{counter}"
            counter += 1
            if branch == "choice" and alt is not None:
                pending_choice.setdefault(id(alt), []).append(key)
        paras.append(map_paragraph(part, p, key, branch))
    return paras


def _nearest(el: etree._Element, tag: str) -> etree._Element | None:
    cur = el.getparent()
    while cur is not None:
        if cur.tag == tag:
            return cur
        cur = cur.getparent()
    return None


def map_document(pkg: Package) -> list[Para]:
    out: list[Para] = []
    for part in pkg.story_parts():
        out.extend(map_part(pkg, part))
    return out


def visible_text(paras: list[Para]) -> str:
    """Logical text for search/excerpts: one copy of each text box."""
    return "\n".join(p.text for p in paras if p.branch != "fallback")


def docprops(pkg: Package) -> dict:
    props: dict = {}
    if pkg.has("docProps/core.xml"):
        core = pkg.xml("docProps/core.xml")
        for tag in ("dc:title", "dc:subject", "dc:creator", "cp:keywords", "dc:description", "cp:lastModifiedBy"):
            el = core.find(tag, NS)
            if el is not None and (el.text or "").strip():
                props[tag.split(":")[1]] = el.text.strip()
    if pkg.has("docProps/app.xml"):
        app = pkg.xml("docProps/app.xml")
        for tag in ("Pages", "Company", "Application", "AppVersion"):
            el = app.find(f"ep:{tag}", NS)
            if el is not None and (el.text or "").strip():
                props[tag.lower()] = el.text.strip()
    return props
