"""Symbol fonts a Word file uses that the engine cannot draw, what an
analysis reports about them, and the copy LibreOffice renders instead, so
no missing-glyph box (tofu) ever reaches a preview or a PDF.

LibreOffice draws Wingdings and Symbol itself (through OpenSymbol): those
are left alone. Wingdings 2, Wingdings 3 and Webdings it cannot: it shows a
box or another symbol. The DOCX itself is never changed (Word on the
person's machine has these fonts); only the copy rendered here maps each
such symbol to its Unicode equivalent in Noto Sans Symbols2 (a check mark,
a ballot box), and leaves out one with no known equivalent (never guessed),
reporting it.

The same copy prints a blank line to write on where a content control still
shows its placeholder prompt («Click or tap to enter a date.», «לחץ כאן
להזנת טקסט.»): Word shows the prompt in grey for the person to click; on a
printed form it is a line to fill in. The DOCX keeps the control as it is.
"""

from __future__ import annotations

from lxml import etree

from ..docx.package import Package, qn

FALLBACK = "Noto Sans Symbols2"
# Low byte of the symbol's code (Word stores them as U+F0xx) -> Unicode.
SYMBOLS: dict[str, dict[int, str]] = {
    # by the font's own glyph names: check, xmark, boxcheck, boxxbld, box1, telephone, printer
    "Wingdings 2": {0x50: "\u2714", 0x4F: "\u2718", 0x52: "\u2611", 0x54: "\u2612", 0xA3: "\u25a1",
                    0x27: "\u260e", 0x36: "\U0001f5a8"},
    "Wingdings 3": {},
    "Webdings": {},
}


def _symbol_font(run) -> str | None:
    """The symbol font a run draws its Latin and symbol codes in (rFonts
    ascii/hAnsi), if any; its Hebrew and Arabic go by w:cs, untouched."""
    rf = run.find(f"{qn('w:rPr')}/{qn('w:rFonts')}")
    if rf is None:
        return None
    return next((f for f in (rf.get(qn("w:ascii")), rf.get(qn("w:hAnsi"))) if f in SYMBOLS), None)


def _set_font(run, font: str) -> None:
    rpr = run.find(qn("w:rPr"))
    if rpr is None:
        rpr = etree.Element(qn("w:rPr"))
        run.insert(0, rpr)
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = etree.Element(qn("w:rFonts"))
        rpr.insert(0, rf)
    for a in ("ascii", "hAnsi"):
        rf.set(qn(f"w:{a}"), font)
    for a in ("asciiTheme", "hAnsiTheme", "hint"):
        rf.attrib.pop(qn(f"w:{a}"), None)


def _is_symbol_code(ch: str) -> bool:
    return not ch.isspace() and (ord(ch) < 0x100 or 0xF000 <= ord(ch) <= 0xF0FF)


def _where(part: str) -> str:
    return "header" if "header" in part else "footer" if "footer" in part else "body"


def _visit(pkg: Package, change: bool) -> dict:
    """{font: {"mapped": n, "dropped": n, "where": set}} for every symbol
    character in a symbol font; with `change`, mapped and dropped in place."""
    found: dict[str, dict] = {}

    def note(font: str, mapped: bool, part: str) -> None:
        f = found.setdefault(font, {"mapped": 0, "dropped": 0, "where": set()})
        f["mapped" if mapped else "dropped"] += 1
        f["where"].add(_where(part))

    for part in pkg.story_parts():
        root = pkg.xml(part)
        dirty = False
        for sym in list(root.iter(qn("w:sym"))):
            font = sym.get(qn("w:font")) or ""
            if font not in SYMBOLS:
                continue
            try:
                code = int(sym.get(qn("w:char")) or "0", 16) & 0xFF
            except ValueError:
                code = -1
            uni = SYMBOLS[font].get(code)
            note(font, uni is not None, part)
            if not change:
                continue
            run = sym.getparent()
            if uni is not None and run is not None and run.tag == qn("w:r"):
                t = etree.Element(qn("w:t"))
                t.text = uni
                sym.addprevious(t)
                _set_font(run, FALLBACK)
            sym.getparent().remove(sym)
            dirty = True
        for run in root.iter(qn("w:r")):
            font = _symbol_font(run)
            if font is None:
                continue
            touched = False
            for t in run.iter(qn("w:t")):
                text = t.text or ""
                out = []
                for ch in text:
                    if not _is_symbol_code(ch):
                        out.append(ch)
                        continue
                    uni = SYMBOLS[font].get(ord(ch) & 0xFF)
                    note(font, uni is not None, part)
                    touched = True
                    if uni is not None:
                        out.append(uni)
                if change and touched:
                    t.text = "".join(out)
            if change and touched:
                _set_font(run, FALLBACK)
                dirty = True
        if dirty:
            pkg.mark_dirty(part)
    return found


def report(data: bytes, dropped_only: bool = False) -> list[str]:
    """Warnings: `missing_glyphs: Wingdings 2 (10 characters, footer)`; with
    `dropped_only`, only fonts some of whose symbols are left out."""
    out = []
    for font, f in sorted(_visit(Package(data), False).items()):
        if dropped_only and not f["dropped"]:
            continue
        n = f["mapped"] + f["dropped"]
        where = ", ".join(w for w in ("header", "body", "footer") if w in f["where"])
        detail = f"{font} ({n} characters, {where})"
        if f["dropped"]:
            detail += f"; {f['dropped']} with no equivalent are left out of the preview and the PDF"
        out.append(f"missing_glyphs: {detail}")
    return out


# A placeholder prompt's run properties that make it look like one (grey, a placeholder style)
_PROMPT_LOOK = ("rStyle", "color")


UNDERSCORE_EM = 0.556  # an underscore's advance in Arial (Times: 0.5): the wider, so a line never overflows
CELL_MARGINS_PT = 2 * 5.4 + 2.0  # Word's default left and right cell margins, and a little to spare


# One length per kind of control alone on its line in a table cell (0.5.3.15), so the lines of one column match:
# sized by their prompts, a date's line was 208 px beside drop-downs' 112 px (sweep-12). A date or a choice is short;
# text runs longest. A line among others on its line, or outside a table, keeps its prompt's length, as before: a row
# of fields in one paragraph («שם משפחה ___ שם פרטי ___ מין ___», 16-holon) was laid out by its author for those
# lengths, and longer ones wrapped.
FILL_LENGTH = {"date": 14, "choice": 14, "text": 20}
# Where the line is left out (on a cell's bottom border) nothing stands in: an empty text or date control is drawn
# empty. A drop-down is never left out: LibreOffice makes one that wraps its table cell a drop-down field, which shows
# its first item («Choose an item.», 12-israc) when it is empty, and an invisible space in it stood a row taller (the
# container gates of 82c561fa7 and d2b0ddfa8). It keeps its fill line. (One inside its paragraph, as in 18-technion,
# was drawn empty; one rule for every drop-down leaves nothing to how LibreOffice reads it.)
BLANK = ""


def _control_kind(pr) -> str:
    """date, choice (a drop-down list or a combo box) or text, by the control's properties."""
    if pr.find(qn("w:date")) is not None:
        return "date"
    if pr.find(qn("w:dropDownList")) is not None or pr.find(qn("w:comboBox")) is not None:
        return "choice"
    return "text"


def _fill_line(kind: str, width_pt: float | None = None, size_pt: float = 11.0, prompt: str = "",
               alone: bool = True) -> str:
    """The kind's length of underscores for a control alone on its line in a
    table cell (`width_pt`), so the lines of a column match; otherwise (with
    other controls on its line, or outside a table) about as long as the
    prompt it replaces (8 to 30), as 0.5.3.14 drew them. Never wider than
    the cell, so the line never wraps into a stray piece on the next line."""
    if width_pt and alone:
        n = FILL_LENGTH.get(kind, FILL_LENGTH["text"])
    else:
        n = max(8, min(30, round(len(prompt.strip()) * 0.9)))
    if width_pt:
        n = min(n, int((width_pt - CELL_MARGINS_PT) / (UNDERSCORE_EM * size_pt)))
    return "_" * max(3, n)


_NO_BORDER = ("nil", "none")


def _up(el, tag: str):
    """The nearest ancestor of `el` with this tag, else None."""
    el = el.getparent()
    while el is not None and el.tag != qn(tag):
        el = el.getparent()
    return el


def _border(borders, side: str) -> bool | None:
    """True or False when `borders` sets that side, else None."""
    el = borders.find(qn(f"w:{side}")) if borders is not None else None
    return None if el is None else (el.get(qn("w:val")) or "single") not in _NO_BORDER


def _style_borders(styles, style_id: str | None, side: str) -> bool | None:
    seen = set()
    while styles is not None and style_id and style_id not in seen:
        seen.add(style_id)
        st = next((x for x in styles.findall(qn("w:style")) if x.get(qn("w:styleId")) == style_id), None)
        if st is None:
            return None
        found = _border(st.find(f"{qn('w:tblPr')}/{qn('w:tblBorders')}"), side)
        if found is not None:
            return found
        based = st.find(qn("w:basedOn"))
        style_id = based.get(qn("w:val")) if based is not None else None
    return None


def _last_visible(p, sdt) -> bool:
    """Nothing shows after the control `sdt` in paragraph `p`: no text, no other control."""
    inside, after = set(sdt.iter()), False
    for el in p.iter():
        if el is sdt:
            after = True
        elif after and el not in inside and (el.tag == qn("w:sdt") or
                                             (el.tag == qn("w:t") and (el.text or "").strip())):
            return False
    return True


def _on_bottom_border(para, styles, size_pt: float, sdt=None) -> bool:
    """Whether a line written in `para` (for the control `sdt`) would sit
    on its cell's bottom border: the last thing in the cell (its last
    paragraph, nothing showing after the control), the cell bordered below
    (by itself, its table or the table's style), and the row no taller than
    about two lines (by its set height, a fuller cell beside it, or rows
    merged down) unless the cell's text sits at its bottom. A line drawn
    there doubles the border (sweep-12's double rule, sweep-18's «נא לפרט»)."""
    tc = _up(para, "w:tc")
    p = para if para.tag == qn("w:p") else _up(para, "w:p")  # a control inside a paragraph: that paragraph
    if tc is None or p is None or list(tc.iter(qn("w:p")))[-1] is not p:
        return False
    if sdt is not None and _up(sdt, "w:p") is p and not _last_visible(p, sdt):
        return False
    tr = _up(tc, "w:tr")
    tbl = _up(tr, "w:tbl") if tr is not None else None
    if tbl is None:
        return False
    rows = [r for r in tbl.iter(qn("w:tr")) if _up(r, "w:tbl") is tbl]  # not a nested table's
    side = "bottom" if rows[-1] is tr else "insideH"
    tpr = tbl.find(qn("w:tblPr"))
    found = _border(tc.find(f"{qn('w:tcPr')}/{qn('w:tcBorders')}"), "bottom")
    if found is None:
        found = _border(tpr.find(qn("w:tblBorders")) if tpr is not None else None, side)
    if found is None:
        style = tpr.find(qn("w:tblStyle")) if tpr is not None else None
        found = _style_borders(styles, style.get(qn("w:val")) if style is not None else None, side)
    if not found:
        return False
    height = tr.find(f"{qn('w:trPr')}/{qn('w:trHeight')}")
    valign = tc.find(f"{qn('w:tcPr')}/{qn('w:vAlign')}")
    merged = tc.find(f"{qn('w:tcPr')}/{qn('w:vMerge')}")
    mine = len(list(tc.iter(qn("w:p"))))
    beside = max((len(list(c.iter(qn("w:p")))) for c in tr.iter(qn("w:tc")) if _up(c, "w:tr") is tr), default=mine)
    tall = (height is not None and (height.get(qn("w:val")) or "").isdigit() and
            int(height.get(qn("w:val"))) / 20 > 2.5 * size_pt) or beside > mine or \
        (merged is not None and merged.get(qn("w:val")) == "restart")
    return not tall or (valign is not None and valign.get(qn("w:val")) == "bottom")


def _half_points(rpr) -> float | None:
    sizes = [int(el.get(qn("w:val"))) / 2 for tag in ("w:sz", "w:szCs") for el in
             ([rpr.find(qn(tag))] if rpr is not None else []) if el is not None and (el.get(qn("w:val")) or "").isdigit()]
    return max(sizes) if sizes else None


def _default_size(pkg: Package) -> float:
    if pkg.has("word/styles.xml"):
        rpr = pkg.xml("word/styles.xml").find(f"{qn('w:docDefaults')}/{qn('w:rPrDefault')}/{qn('w:rPr')}")
        size = _half_points(rpr)
        if size:
            return size
    return 11.0


def _cell_width_pt(el) -> float | None:
    """The width (pt) of the table cell `el` is in: its own width in twips,
    else its columns' in the table's grid. None outside a table or when the
    file gives no width."""
    tc = el
    while tc is not None and tc.tag != qn("w:tc"):
        tc = tc.getparent()
    if tc is None:
        return None
    tcw = tc.find(f"{qn('w:tcPr')}/{qn('w:tcW')}")
    if tcw is not None and tcw.get(qn("w:type")) in (None, "dxa") and (tcw.get(qn("w:w")) or "").isdigit() \
            and int(tcw.get(qn("w:w"))) > 0:
        return int(tcw.get(qn("w:w"))) / 20
    row = tc.getparent()
    while row is not None and row.tag != qn("w:tr"):
        row = row.getparent()
    tbl = row.getparent() if row is not None else None
    while tbl is not None and tbl.tag != qn("w:tbl"):
        tbl = tbl.getparent()
    if tbl is None:
        return None
    cols = [int(c.get(qn("w:w"))) for c in tbl.iter(qn("w:gridCol")) if (c.get(qn("w:w")) or "").isdigit()]
    col = 0
    for cell in row.iter(qn("w:tc")):
        span = cell.find(f"{qn('w:tcPr')}/{qn('w:gridSpan')}")
        n = int(span.get(qn("w:val"))) if span is not None and (span.get(qn("w:val")) or "").isdigit() else 1
        if cell is tc:
            return sum(cols[col:col + n]) / 20 if cols[col:col + n] else None
        col += n
    return None


def _blank_placeholders(pkg: Package) -> bool:
    """Every content control still showing its placeholder prompt (text,
    date, drop-down: not a picture) gets a line to fill in instead, in the
    prompt's own font, not grey. Returns whether anything changed."""
    changed = False
    base = _default_size(pkg)
    styles = pkg.xml("word/styles.xml") if pkg.has("word/styles.xml") else None
    for part in pkg.story_parts():
        root = pkg.xml(part)
        dirty = False
        for sdt in list(root.iter(qn("w:sdt"))):
            pr, content = sdt.find(qn("w:sdtPr")), sdt.find(qn("w:sdtContent"))
            if pr is None or content is None or pr.find(qn("w:showingPlcHdr")) is None:
                continue
            if pr.find(qn("w:picture")) is not None or any(True for _ in content.iter(qn("w:drawing"))):
                continue
            kind = _control_kind(pr)
            paras = [p for p in content.iter(qn("w:p"))] or [content]
            for para in paras:
                runs = [r for r in para.iter(qn("w:r")) if r.find(qn("w:t")) is not None]
                if not runs:
                    continue
                text = "".join(t.text or "" for r in runs for t in r.iter(qn("w:t")))
                if not text.strip():
                    continue
                first = runs[0]
                for t in list(first.iter(qn("w:t")))[1:]:
                    t.getparent().remove(t)
                t = first.find(qn("w:t"))
                rpr = first.find(qn("w:rPr"))
                size = _half_points(rpr) or base
                # on a cell's bottom border the border is the line: the prompt goes, no second line
                host = para if para.tag == qn("w:p") else _up(para, "w:p")
                alone = host is None or _up(sdt, "w:p") is not host or sum(1 for _ in host.iter(qn("w:sdt"))) < 2
                on_border = kind != "choice" and _on_bottom_border(para, styles, size, sdt)
                t.text = BLANK if on_border else _fill_line(kind, _cell_width_pt(para), size, text, alone)
                if rpr is not None:
                    for tag in _PROMPT_LOOK:
                        for el in rpr.findall(qn(f"w:{tag}")):
                            rpr.remove(el)
                for r in runs[1:]:
                    for t in list(r.iter(qn("w:t"))):
                        t.getparent().remove(t)
                dirty = True
        if dirty:
            pkg.mark_dirty(part)
            changed = True
    return changed


def render_copy(data: bytes) -> bytes:
    """The copy LibreOffice renders: symbols mapped or left out, and a line
    to fill in where a content control shows its placeholder prompt. The
    same bytes when the file has neither."""
    pkg = Package(data)
    mapped = bool(_visit(pkg, True))
    blanked = _blank_placeholders(pkg)
    if not (mapped or blanked):
        return data
    return pkg.save()
