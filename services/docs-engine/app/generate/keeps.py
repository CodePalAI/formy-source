"""Template content kept together on a page, in the rendering only (0.5.3.15): a short list or checklist (a
lead-in and up to six items) and two or more memo-head lines in a row («Date: ____», «To: …»), where a page
break falls inside them. Seen on real templates: a checklist split two and two under a page break, and «Date:»
left alone at the foot of a page with «To:» on the next one.

The DOCX keeps the template's blocks byte for byte (`template.check_groups` holds it to that), and Word
paginates it itself. Only the copy LibreOffice renders changes: it marks every body block with a hidden
bookmark (`_R2_kb<child>`), and on the pass that keeps a run together gives all its blocks but the last
keep-with-next. generate() keeps that rendering only when it has as many pages, every block outside the runs
is on the page it was on, and each run is now on one page.
"""

from __future__ import annotations

from lxml import etree

from ..docx.package import Package, qn
from . import layout as layout_mod

MARK = layout_mod.PREFIX + "kb"
MAX_ITEMS = 6


def mark_name(child: int) -> str:
    return f"{MARK}{child}"


_OFF = ("0", "false", "off")


def _on(el) -> bool:
    return el is not None and (el.get(qn("w:val")) or "1") not in _OFF


def _break_styles(tpl) -> set[str]:
    """Paragraph styles that start a new page (pageBreakBefore, through their basedOn chain)."""
    styles = tpl.pkg.xml("word/styles.xml") if tpl.pkg.has("word/styles.xml") else None
    by_id = {st.get(qn("w:styleId")): st for st in (styles.findall(qn("w:style")) if styles is not None else [])
             if st.get(qn("w:type")) == "paragraph" and st.get(qn("w:styleId"))}

    def breaks(sid, depth=0) -> bool:
        st = by_id.get(sid)
        if st is None or depth > 12:
            return False
        own = st.find(f"{qn('w:pPr')}/{qn('w:pageBreakBefore')}")
        if own is not None:
            return _on(own)
        based = st.find(qn("w:basedOn"))
        return breaks(based.get(qn("w:val")), depth + 1) if based is not None else False

    return {sid for sid in by_id if breaks(sid)}


def _page_brs(el) -> tuple[bool, bool]:
    """(a page break before the paragraph's first text, one after it or in a paragraph with no text)."""
    before = after = seen = False
    for node in el.iter(qn("w:br"), qn("w:t")):
        if node.tag == qn("w:t"):
            seen = seen or bool((node.text or "").strip())
        elif node.get(qn("w:type")) == "page":
            before, after = (before or not seen), (after or seen)
    return before, after if seen else (after or before)


def _break_before(el, styles: set[str]) -> bool:
    """The paragraph starts on a new page: pageBreakBefore (its own or its style's), or a page break
    before its text."""
    if el.tag != qn("w:p"):
        return False
    ppr = el.find(qn("w:pPr"))
    own = ppr.find(qn("w:pageBreakBefore")) if ppr is not None else None
    style = ppr.find(qn("w:pStyle")) if ppr is not None else None
    if own is not None:
        if _on(own):
            return True
    elif style is not None and style.get(qn("w:val")) in styles:
        return True
    before, _after = _page_brs(el)
    return before and bool(_text_of(el))


def _break_in_or_after(el) -> bool:
    """A page break after the paragraph's text (or in an empty one), or a section ending with it."""
    ppr = el.find(qn("w:pPr")) if el.tag == qn("w:p") else None
    _before, after = _page_brs(el)
    return after or (ppr is not None and ppr.find(qn("w:sectPr")) is not None)


def _text_of(el) -> str:
    return "".join(t.text or "" for t in el.iter(qn("w:t"))).strip()


def runs_of(data: bytes) -> list[list[int]]:
    """The runs to keep together, as body child indices in document order: a group (template.py) that
    opens with a lead-in («סמן ליד כל מסמך:») and has one to six items; two to six memo-head lines in a row,
    with at most one empty line between two of them. A page break inside ends a run there: what the
    template itself puts on another page is never pulled together (a Hebrew letter's closing «העתק:» and
    the English memo after it are two heads, not one)."""
    from . import template as template_mod

    try:
        tpl = template_mod.Template(data)
    except Exception:  # noqa: BLE001 - a document the analysis cannot read has nothing to keep
        return []
    out: list[list[int]] = []
    styles = _break_styles(tpl)
    groups: dict[str, list] = {}
    for b in tpl.blocks:
        if b.group is not None:
            groups.setdefault(b.group, []).append(b)
    for members in groups.values():
        first = members[0]
        lead = first.kind == "paragraph" and tpl._num_of(first.el) is None and not tpl._starts_with_box(first.el) \
            and template_mod.LEAD_IN.search(first.text or "")
        broken = any(_break_in_or_after(b.el) for b in members[:-1]) or \
            any(_break_before(b.el, styles) for b in members[1:])
        if lead and not broken and 1 <= len(members) - 1 <= MAX_ITEMS:
            out.append([b.child for b in members])
    memo: list[int] = []
    lines = 0
    pending: list[int] = []

    def close() -> None:
        nonlocal memo, lines, pending
        if 2 <= lines <= MAX_ITEMS:
            out.append(memo)
        memo, lines, pending = [], 0, []

    for b in tpl.blocks + [None]:
        para = b is not None and b.kind == "paragraph"
        if para and memo and _break_before(b.el, styles):
            close()
        if para and template_mod.MEMO.match(b.text or ""):
            memo += pending + [b.child]
            pending, lines = [], lines + 1
            if _break_in_or_after(b.el):
                close()
            continue
        if para and memo and not (b.text or "").strip() and not pending and not _break_in_or_after(b.el):
            pending.append(b.child)  # one empty line inside a head
            continue
        close()
    return sorted(out)


def _keep_next(par) -> None:
    ppr = par.find(qn("w:pPr"))
    if ppr is None:
        ppr = etree.Element(qn("w:pPr"))
        par.insert(0, ppr)
    keep = ppr.find(qn("w:keepNext"))
    if keep is None:
        keep = etree.Element(qn("w:keepNext"))
        style = ppr.find(qn("w:pStyle"))
        ppr.insert(list(ppr).index(style) + 1 if style is not None else 0, keep)  # its place in the schema
    keep.set(qn("w:val"), "1")


def mark(data: bytes, keep: set[int] | None = None) -> bytes:
    """The render copy: a hidden bookmark at the start of every body block, and keep-with-next on every
    paragraph of the blocks in `keep` (body child indices)."""
    pkg = Package(data)
    root = pkg.xml("word/document.xml")
    body = root.find(qn("w:body"))
    if body is None:
        return data
    ids = [int(b.get(qn("w:id"))) for b in root.iter(qn("w:bookmarkStart"))
           if (b.get(qn("w:id")) or "").lstrip("-").isdigit()]
    next_id = max(ids + [8999]) + 1
    for child, el in enumerate(list(body)):
        par = el if el.tag == qn("w:p") else next(el.iter(qn("w:p")), None)
        if par is None:
            continue
        start, end = etree.Element(qn("w:bookmarkStart")), etree.Element(qn("w:bookmarkEnd"))
        start.set(qn("w:id"), str(next_id))
        start.set(qn("w:name"), mark_name(child))
        end.set(qn("w:id"), str(next_id))
        at = 1 if par.find(qn("w:pPr")) is not None else 0
        par.insert(at, start)
        par.insert(at + 1, end)
        next_id += 1
        if keep and child in keep:
            for p in ([el] if el.tag == qn("w:p") else list(el.iter(qn("w:p")))):
                _keep_next(p)
    pkg.mark_dirty("word/document.xml")
    return pkg.save()


def form_marks(data: bytes, units: list, anchor: str | None, lead: int) -> tuple[str | None, list[str]]:
    """In a template, two things `mark` gives the rendering (0.5.3.16), from one reading of the DOCX: the mark
    of the form's first line (`form_start`), and those of the template's own body blocks: every block but the
    form's, which runs from that line through its end mark, then from the first approval placed after the
    template's own part through the last (the parts and sections never reach into one of the template's)."""
    body = Package(data).xml("word/document.xml").find(qn("w:body"))
    kids = list(body) if body is not None else []
    names = {u.name for u in units} | ({anchor} if anchor else set())
    where: dict[str, int] = {}
    for child, el in enumerate(kids):
        for b in el.iter(qn("w:bookmarkStart")):
            if b.get(qn("w:name")) in names:
                where.setdefault(b.get(qn("w:name")), child)
    start = where[anchor] - lead if anchor in where and where[anchor] >= lead else None
    placed = [(u, where[u.name]) for u in units if u.name in where]
    end = next((i for i, (u, _c) in enumerate(placed) if u.kind == "end"), len(placed) - 1)
    form: set[int] = set()
    if placed:
        form |= set(range(min([placed[0][1]] + ([start] if start is not None else [])), placed[end][1] + 1))
        if end + 1 < len(placed):  # approvals placed after the template's own part
            form |= set(range(placed[end + 1][1], placed[-1][1] + 1))
    own = [mark_name(c) for c, el in enumerate(kids) if c not in form
           and (el.tag == qn("w:p") or next(el.iter(qn("w:p")), None) is not None)]
    return (mark_name(start) if start is not None else None), own


def content(data: bytes, names: list[str]) -> list[str]:
    """Of the template's own body blocks (their marks, as form_marks gives them), those with something to see:
    text, a table or a picture (0.5.3.17). Never an empty line, nor the empty line the engine puts before the
    form to clear a header's boxes."""
    body = Package(data).xml("word/document.xml").find(qn("w:body"))
    kids = list(body) if body is not None else []
    out = []
    for name in names:
        child = name[len(MARK):]
        if not (name.startswith(MARK) and child.isdigit() and int(child) < len(kids)):
            continue
        el = kids[int(child)]
        if el.tag == qn("w:tbl") or "".join(t.text or "" for t in el.iter(qn("w:t"))).strip() or \
                next(el.iter(qn("w:drawing"), qn("w:pict"), qn("w:object")), None) is not None:
            out.append(name)
    return out


def form_start(data: bytes, anchor: str, lead: int) -> str | None:
    """The mark `mark` gives the form's first line in a template (0.5.3.16): the body block `lead` blocks
    before the one holding the bookmark `anchor` (the form's first marked block; its title and אל/מאת come
    before it), so never the empty lines before the form that clear a header's boxes. None when not found."""
    body = Package(data).xml("word/document.xml").find(qn("w:body"))
    for child, el in enumerate(list(body) if body is not None else []):
        if any(b.get(qn("w:name")) == anchor for b in el.iter(qn("w:bookmarkStart"))):
            return mark_name(child - lead) if child >= lead else None
    return None
