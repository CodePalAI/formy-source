"""R2: build a new printable form (DOCX, then tagged PDF) in BTL's visual
language from the chat-compiled JSON spec (SPEC §6).

The document is right-to-left throughout: paragraphs carry w:bidi, runs
w:rtl with complex-script size/bold/font set, field grids are visually RTL
tables (w:bidiVisual), and the 9-digit ID boxes are a left-to-right table so
digits run the way they are written.
"""

from __future__ import annotations

import contextvars
import copy
import io
import re
import time
from dataclasses import dataclass, replace

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt
from lxml import etree

from .. import office
from ..errors import EngineError, bad_request
from . import layout as layout_mod

FONT = "Arial"
SYMBOL_FONT = "Arial"  # □ (and the circled digits' fallback) exist in Arial and Liberation Sans
GRAY = "D9D9D9"


@dataclass(frozen=True)
class _Style:
    """How the body is drawn: its own page (an 18 cm column, Arial at the
    sizes below) or inside a customer's template (its column width, its own
    font inherited from its styles, sizes scaled to its base size); and the
    template settings' look (accent, numbering, framed or open sections)."""

    width_cm: float = 18.0
    scale: float = 1.0
    font: str | None = FONT  # None: no rFonts, the template's font applies
    bar_fill: str = GRAY  # the section bars
    ink: str | None = None  # the accent's ink: the title, badges, open-style lines (None: today's black)
    numbering: str = "badge"  # badge (❶) | plain ("1.")
    boxes: bool = True  # framed field grids (today) or open sections


_STYLE: contextvars.ContextVar[_Style] = contextvars.ContextVar("r2_style", default=_Style())


def _width() -> float:
    return _STYLE.get().width_cm


def _widths(*cm: float) -> list[float]:
    """Column widths drawn for the 18 cm column, scaled to the template's
    (the very same numbers on our own page: its bytes never change)."""
    width = _width()
    return list(cm) if width == 18.0 else [c * width / 18.0 for c in cm]


LIGHT = "F2F2F2"
CHECKBOX = "\u25a1"  # □ exists in Arial and Liberation Sans at the same width
# Section numbers as on the originals: a black circle with a white digit
# (❶–❿, ⓫–⓴), in a symbol font Word and LibreOffice both have or substitute.
BADGES = {**{i: chr(0x2775 + i) for i in range(1, 11)}, **{i: chr(0x24EB + i - 11) for i in range(11, 21)}}
BADGE_FONT = "Segoe UI Symbol"
DEFAULT_DECLARATION = ("אני מצהיר/ה כי כל הפרטים שמסרתי בטופס זה נכונים ומלאים, "
                       "וידוע לי כי מסירת פרטים לא נכונים היא עבירה על החוק.")
# A form with the gender note ("טופס זה מנוסח בלשון זכר…") speaks in the
# masculine throughout, as BTL's own do (117 forms "אני מצהיר", 22 "מצהיר/ה").
DEFAULT_DECLARATION_MASCULINE = DEFAULT_DECLARATION.replace("מצהיר/ה", "מצהיר", 1)
GENDER_NOTE = "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד"
DEFAULT_TEMPLATE = {
    "org_name": "הביטוח הלאומי",
    "administration_lines": [],
    "form_code_prefix": "בל/",
    "gender_note": GENDER_NOTE,
    "footer_note": "",
    "scan_box": True,
    "receipt_stamp": True,
}
# The types the engine renders. Keep this a one-level set literal: the API's
# contract test (StudioFormSpecTest) reads it from this file, so the
# form-spec prompt never offers a type the engine would draw as text.
FIELD_TYPES = {"text", "number", "phone", "email", "id_number", "date", "choice", "checkboxes", "checkbox",
               "textarea", "note", "signature", "amount"}
# Rows of tick boxes share a 12-column grid: 1, 2, 3, 4 or 6 boxes a row.
CHECK_GRID = 12
# A re-rendering for page breaks only when the first one took at most this
# long and as much time is surely left (a turn never doubles its wait).
LAYOUT_PASS_MAX_S = 20.0
MAX_SECTIONS = 30
MAX_ROWS = 60
MAX_FIELDS_PER_ROW = 6

# ----------------------------------------------------------------------------- template settings (0.5.3.3)
# Every one optional: missing (or set to its default) draws exactly what
# 0.5.3.2 drew. An unknown value falls back to the default with a warning.
HEADER_LAYOUTS = ("classic", "centered", "split")
LOGO_CM = {"s": 1.4, "m": 1.9, "l": 2.5}
_LOGO_SIZES = {"s": "s", "small": "s", "m": "m", "medium": "m", "l": "l", "large": "l"}
# Fonts that exist in Word on Windows and that our LibreOffice draws with a
# metric twin (Liberation Sans, Liberation Serif), so the PDF and the DOCX agree.
FONTS = {"arial": "Arial", "times": "Times New Roman"}
NUMBERINGS = ("badge", "plain")
# The accents (the client's swatches): a light tint for the section bars
# (black text on it, contrast >= 14:1) and an ink for the title, the badges and
# the lines of open sections (>= 4.5:1 on white, AA). "gray" is today's look.
ACCENTS = {
    "gray": (GRAY, None),
    "374151": ("DFE1E3", "374151"),
    "1d4ed8": ("DBE3F9", "1D4ED8"),
    "0f766e": ("D9E9E8", "0F766E"),
    "15803d": ("DAEBE0", "15803D"),
    "b45309": ("F3E3D8", "B45309"),
    "9f1239": ("F0D9DF", "9F1239"),
    "64748b": ("E6E9EC", "64748B"),  # slate-500, 4.8:1: the palette's light swatch since 0.5.3.3
    "94a3b8": ("EEF0F4", "475569"),  # the first light swatch, kept for stored templates (its ink: slate-600)
}
_ACCENT_NAMES = {"slate": "374151", "blue": "1d4ed8", "teal": "0f766e", "green": "15803d", "amber": "b45309",
                 "rose": "9f1239", "mist": "64748b"}


@dataclass(frozen=True)
class _Options:
    header_layout: str = "classic"
    logo_cm: float = LOGO_CM["m"]
    page_numbers: bool = False
    bar_fill: str = GRAY
    ink: str | None = None
    font: str = FONT
    numbering: str = "badge"
    boxes: bool = True
    applicant_signature: bool = True
    form_number: bool = True  # today: printed when the spec has a form code; False: never


def _options(settings: dict, warnings: list[str]) -> _Options:
    """The template's look from its settings (missing: today's)."""
    def word(key: str, allowed) -> str | None:
        value = settings.get(key)
        if value is None:
            return None
        k = str(value).strip().lower()
        if k in allowed:
            return k
        warnings.append(f"template_setting_unknown: {key}={value!r}")
        return None

    def flag(key: str) -> bool | None:
        value = settings.get(key)
        if value is None or isinstance(value, bool):
            return value
        warnings.append(f"template_setting_unknown: {key}={value!r}")
        return None

    opts = {}
    layout = word("header_layout", HEADER_LAYOUTS)
    if layout:
        opts["header_layout"] = layout
    size = word("logo_size", _LOGO_SIZES)
    if size:
        opts["logo_cm"] = LOGO_CM[_LOGO_SIZES[size]]
    accent = settings.get("accent")
    if accent is not None:
        key = str(accent).strip().lower().lstrip("#")
        key = _ACCENT_NAMES.get(key, key)
        if key in ACCENTS:
            opts["bar_fill"], opts["ink"] = ACCENTS[key]
        else:
            warnings.append(f"template_setting_unknown: accent={accent!r}")
    font = word("font", FONTS)
    if font:
        opts["font"] = FONTS[font]
    numbering = word("numbering", NUMBERINGS)
    if numbering:
        opts["numbering"] = numbering
    for key, name in (("page_numbers", "page_numbers"), ("section_boxes", "boxes"),
                      ("applicant_signature", "applicant_signature"), ("form_number", "form_number")):
        value = flag(key)
        if value is not None:
            opts[name] = value
    return _Options(**opts)


# ----------------------------------------------------------------------------- XML helpers


# Child order of the elements this module writes (ECMA-376 sequences). Word
# rejects a file whose children are out of order, so new children are slotted
# into place rather than appended.
_ORDER = {
    "pPr": ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr",
            "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap",
            "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd", "snapToGrid",
            "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc", "textDirection",
            "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr", "sectPr", "pPrChange"],
    "rPr": ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline",
            "shadow", "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w",
            "kern", "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign",
            "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath"],
    "tcPr": ["cnfStyle", "tcW", "gridSpan", "hMerge", "vMerge", "tcBorders", "shd", "noWrap", "tcMar",
             "textDirection", "tcFitText", "vAlign", "hideMark"],
    "tblPr": ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize", "tblStyleColBandSize",
              "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd", "tblLayout", "tblCellMar", "tblLook",
              "tblCaption", "tblDescription"],
    "trPr": ["cnfStyle", "divId", "gridBefore", "gridAfter", "wBefore", "wAfter", "cantSplit", "trHeight",
             "tblHeader", "tblCellSpacing", "jc", "hidden"],
    "sectPr": ["headerReference", "footerReference", "footnotePr", "endnotePr", "type", "pgSz", "pgMar",
               "paperSrc", "pgBorders", "lnNumType", "pgNumType", "cols", "formProt", "vAlign", "noEndnote",
               "titlePg", "textDirection", "bidi", "rtlGutter", "docGrid", "printerSettings", "sectPrChange"],
    "tblBorders": ["top", "left", "start", "bottom", "right", "end", "insideH", "insideV"],
    "tcBorders": ["top", "left", "start", "bottom", "right", "end", "insideH", "insideV", "tl2br", "tr2bl"],
    "tblCellMar": ["top", "left", "start", "bottom", "right", "end"],
    "tcMar": ["top", "left", "start", "bottom", "right", "end"],
}
_W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _local(tag: str) -> str | None:
    return tag[len(_W_NS):] if isinstance(tag, str) and tag.startswith(_W_NS) else None


def _set(el, tag: str, **attrs) -> etree._Element:
    child = el.find(qn(tag))
    if child is None:
        child = OxmlElement(tag)
        order = _ORDER.get(_local(el.tag) or "")
        name = tag.split(":", 1)[1]
        if order and name in order:
            rank = order.index(name)
            for i, existing in enumerate(el):
                loc = _local(existing.tag)
                if loc in order and order.index(loc) > rank:
                    el.insert(i, child)
                    break
            else:
                el.append(child)
        else:
            el.append(child)
    for k, v in attrs.items():
        child.set(qn(k), str(v))
    return child


def _rtl_paragraph(p, align: str = "right", space_after: float = 2, space_before: float = 0,
                   keep_next: bool = False) -> None:
    ppr = p._p.get_or_add_pPr()
    _set(ppr, "w:bidi")
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.space_before = Pt(space_before)
    if keep_next:
        p.paragraph_format.keep_with_next = True
    # `align` is where the text sits on the page. In a w:bidi paragraph Word
    # (and LibreOffice after it) reads jc "left"/"right" as start/end, so the
    # visual right of a Hebrew paragraph is jc "left" (measured: jc "right"
    # put every label at the left of its cell).
    jc = {"right": "left", "left": "right", "center": "center", "both": "both"}[align]
    _set(ppr, "w:jc", **{"w:val": jc})


def _run(p, text: str, size: float = 10, bold: bool = False, rtl: bool = True, color: str | None = None,
         font: str | None = None):
    style = _STYLE.get()
    font = font or style.font
    size = size * style.scale
    run = p.add_run(text)
    rpr = run._r.get_or_add_rPr()
    if font:
        _set(rpr, "w:rFonts", **{"w:ascii": font, "w:hAnsi": font, "w:cs": font})
    if bold:
        _set(rpr, "w:b")
        _set(rpr, "w:bCs")
    if color:
        _set(rpr, "w:color", **{"w:val": color})
    half = str(int(round(size * 2)))
    _set(rpr, "w:sz", **{"w:val": half})
    _set(rpr, "w:szCs", **{"w:val": half})
    if rtl:
        _set(rpr, "w:rtl")
    _set(rpr, "w:lang", **{"w:val": "he-IL", "w:bidi": "he-IL"})
    return run


def _cell_text(cell, text: str, size: float = 9, bold: bool = False, align: str = "right",
               shade: str | None = None) -> None:
    p = cell.paragraphs[0]
    _rtl_paragraph(p, align=align, space_after=0)
    if text:
        _run(p, text, size=size, bold=bold, rtl=not _is_ltr(text))
    if shade:
        _shade(cell, shade)


def _shade(cell, fill: str) -> None:
    tcpr = cell._tc.get_or_add_tcPr()
    _set(tcpr, "w:shd", **{"w:val": "clear", "w:color": "auto", "w:fill": fill})


def _cell_width(cell, cm: float) -> None:
    tcpr = cell._tc.get_or_add_tcPr()
    _set(tcpr, "w:tcW", **{"w:w": str(int(cm * 567)), "w:type": "dxa"})


def _valign(cell, val: str = "center") -> None:
    tcpr = cell._tc.get_or_add_tcPr()
    _set(tcpr, "w:vAlign", **{"w:val": val})


def _borders(table, size: int = 4, inside: bool = True, color: str = "000000") -> None:
    tblpr = table._tbl.tblPr
    b = _set(tblpr, "w:tblBorders")
    for edge in ("top", "left", "bottom", "right") + (("insideH", "insideV") if inside else ()):
        _set(b, f"w:{edge}", **{"w:val": "single", "w:sz": str(size), "w:space": "0", "w:color": color})
    if not inside:
        for edge in ("insideH", "insideV"):
            _set(b, f"w:{edge}", **{"w:val": "nil"})


def _box(cell, size: int = 4, color: str = "000000", left_size: int | None = None) -> None:
    """A bordered character box inside a borderless table."""
    tcpr = cell._tc.get_or_add_tcPr()
    b = _set(tcpr, "w:tcBorders")
    for edge in ("top", "left", "bottom", "right"):
        sz = left_size if edge == "left" and left_size else size
        _set(b, f"w:{edge}", **{"w:val": "single", "w:sz": str(sz), "w:space": "0", "w:color": color})


def _no_borders(table) -> None:
    tblpr = table._tbl.tblPr
    b = _set(tblpr, "w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        _set(b, f"w:{edge}", **{"w:val": "nil"})


def _table(doc_or_cell, rows: int, cols: int, widths_cm: list[float], rtl: bool = True, borders: bool = True):
    return _format_table(doc_or_cell.add_table(rows=rows, cols=cols), widths_cm, rtl, borders)


def _format_table(table, widths_cm: list[float], rtl: bool = True, borders: bool = True):
    tblpr = table._tbl.tblPr
    if rtl:
        _set(tblpr, "w:bidiVisual")
    _set(tblpr, "w:tblW", **{"w:w": str(int(sum(widths_cm) * 567)), "w:type": "dxa"})
    _set(tblpr, "w:tblLayout", **{"w:type": "fixed"})
    cm = _set(tblpr, "w:tblCellMar")
    for edge, val in (("left", 57), ("right", 57)):
        _set(cm, f"w:{edge}", **{"w:w": str(val), "w:type": "dxa"})
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    grid = table._tbl.tblGrid
    for gc, w in zip(grid.findall(qn("w:gridCol")), widths_cm):
        gc.set(qn("w:w"), str(int(w * 567)))
    for row in table.rows:
        for cell, w in zip(row.cells, widths_cm):
            _cell_width(cell, w)
    if borders:
        _borders(table)
    else:
        _no_borders(table)
    return table


def _row_height(row, cm: float, exact: bool = False) -> None:
    cm *= max(1.0, _STYLE.get().scale)  # a larger template font needs taller rows
    trpr = row._tr.get_or_add_trPr()
    _set(trpr, "w:trHeight", **{"w:val": str(int(cm * 567)), "w:hRule": "exact" if exact else "atLeast"})
    _set(trpr, "w:cantSplit")


def _is_ltr(text: str) -> bool:
    return not re.search("[\u0590-\u05ff\u0600-\u06ff]", text)


def _spacer(doc, pt: float = 4):
    p = doc.add_paragraph()
    _rtl_paragraph(p, space_after=0)
    p.paragraph_format.line_spacing = Pt(pt)
    return p


def _page_break(doc) -> None:
    """A 1 pt paragraph that starts a new page (Word ignores a page break
    inside a table, so it sits before the block)."""
    p = doc.add_paragraph()
    _rtl_paragraph(p, space_after=0)
    _set(p._p.get_or_add_pPr(), "w:pageBreakBefore")
    p.paragraph_format.line_spacing = Pt(1)


def _breaks_page(el) -> bool:
    """A page break of the plan's (_page_break): an empty paragraph that starts a new page."""
    return el.tag == qn("w:p") and el.find(f"{qn('w:pPr')}/{qn('w:pageBreakBefore')}") is not None \
        and not "".join(t.text or "" for t in el.iter(qn("w:t"))).strip()


def _keep_with_next(*elements) -> None:
    """keepNext on every paragraph of these tables and paragraphs: Word keeps
    a table row with the next one when its paragraphs carry it."""
    for el in elements:
        root = el._tbl if hasattr(el, "_tbl") else el._p
        for par in root.iter(qn("w:p")):
            ppr = par.find(qn("w:pPr"))
            if ppr is None:
                ppr = OxmlElement("w:pPr")
                par.insert(0, ppr)
            _set(ppr, "w:keepNext", **{"w:val": "1"})


class _Marks:
    """Hidden bookmarks (a leading underscore) at the start of each block;
    LibreOffice exports them as named destinations (see layout.py)."""

    def __init__(self, start: int = 9000) -> None:
        self.units: list[layout_mod.Unit] = []
        self._id = start
        self.signers_spaced = False  # a space went above a further applicant signer's role

    def add(self, element, kind: str, est: float, section: int | None = None, group: int | None = None) -> None:
        par = element._tbl.find(".//" + qn("w:p")) if hasattr(element, "_tbl") else element._p
        name = f"{layout_mod.PREFIX}{kind}{len(self.units)}"
        start, end = OxmlElement("w:bookmarkStart"), OxmlElement("w:bookmarkEnd")
        start.set(qn("w:id"), str(self._id))
        start.set(qn("w:name"), name)
        end.set(qn("w:id"), str(self._id))
        at = 1 if par.find(qn("w:pPr")) is not None else 0
        par.insert(at, start)
        par.insert(at + 1, end)
        self._id += 1
        self.units.append(layout_mod.Unit(name, kind, section, group, est))


# ----------------------------------------------------------------------------- building blocks


def header_block(doc, settings: dict, logo_png: bytes | None, opts: _Options | None = None) -> None:
    """Logo and organisation on the right, receipt stamp in the middle, the
    internal-use scanning box on the left (as on t972/t100). `opts`: the
    template's layout ("centered", "split") and logo size."""
    opts = opts or _Options()
    if opts.header_layout == "centered":
        return _header_centered(doc, settings, logo_png, opts)
    if opts.header_layout == "split":
        return _header_split(doc, settings, logo_png, opts)
    widths = [6.6, 4.6, 6.8]
    t = _table(doc, 1, 3, widths, rtl=True, borders=False)
    right, middle, left = t.rows[0].cells
    _row_height(t.rows[0], 2.6)
    # Right: logo + org name + administration lines.
    logo_w = 2.0 if opts.logo_cm <= LOGO_CM["m"] else round(opts.logo_cm + 0.2, 2)  # today's cell for s and m
    inner = _table(right, 1, 2, [4.4, 2.0] if logo_w == 2.0 else [6.4 - logo_w, logo_w], rtl=True, borders=False)
    name_cell, logo_cell = inner.rows[0].cells
    _valign(name_cell, "center")
    _org_lines(name_cell, settings)
    if logo_png:
        _logo(logo_cell.paragraphs[0], settings, logo_png, opts.logo_cm)
    # Middle: receipt stamp box.
    if settings.get("receipt_stamp", True):
        _stamp(middle)
    # Left: internal use (scanning) box.
    if settings.get("scan_box", True):
        scan_box(left)
    for cell in (right, middle, left):
        _drop_leading_empty(cell)


def _org_lines(cell, settings: dict, align: str = "right") -> None:
    p = cell.paragraphs[0]
    _rtl_paragraph(p, align=align, space_after=1)
    _run(p, settings["org_name"], size=14, bold=True)
    for line in settings.get("administration_lines") or []:
        q = cell.add_paragraph()
        _rtl_paragraph(q, align=align, space_after=0)
        _run(q, line, size=10.5)


def _logo(p, settings: dict, logo_png: bytes, width_cm: float, align: str = "center") -> None:
    _rtl_paragraph(p, align=align, space_after=0)
    run = p.add_run()
    run.add_picture(io.BytesIO(logo_png), width=Cm(width_cm))
    _alt_text(run, settings.get("logo_alt") or f"סמל {settings['org_name']}")


def _stamp(cell) -> None:
    stamp = _table(cell, 1, 1, [4.0], rtl=True, borders=True)
    _row_height(stamp.rows[0], 2.2, exact=True)
    _cell_text(stamp.rows[0].cells[0], "חותמת קבלה", size=9, bold=True, align="center")


def _header_rule(table) -> None:
    """A line under the header, in the accent's ink."""
    style = _STYLE.get()
    b = _set(table._tbl.tblPr, "w:tblBorders")
    _set(b, "w:bottom", **{"w:val": "single", "w:sz": "8", "w:space": "0", "w:color": style.ink or "000000"})


def _header_centered(doc, settings: dict, logo_png: bytes | None, opts: _Options) -> None:
    """The logo centred above the organisation's name and lines; the stamp
    (right) and the scanning box (left), when on, beside them in one band."""
    stamp, scan = settings.get("receipt_stamp", True), settings.get("scan_box", True)
    side = 6.8 if scan else 4.4 if stamp else 0.0
    if side:
        t = _table(doc, 1, 3, [side, 18.0 - 2 * side, side], rtl=True, borders=False)
        right, middle, left = t.rows[0].cells
        _row_height(t.rows[0], 2.6)
        _valign(middle)
    else:
        t = _table(doc, 1, 1, [18.0], rtl=True, borders=False)
        right = left = None
        middle = t.rows[0].cells[0]
    if logo_png:
        _logo(middle.paragraphs[0], settings, logo_png, opts.logo_cm)
        middle.add_paragraph()
    _org_lines_into(middle, settings, "center", first=not logo_png)
    if stamp and right is not None:
        _stamp(right)
        _valign(right)
    if scan and left is not None:
        scan_box(left)
        _valign(left)
    for cell in (right, left):
        if cell is not None:
            _drop_leading_empty(cell)
    _header_rule(t)
    _spacer(doc, 4)


def _org_lines_into(cell, settings: dict, align: str, first: bool) -> None:
    p = cell.paragraphs[0] if first else cell.paragraphs[-1]
    _rtl_paragraph(p, align=align, space_after=1)
    _run(p, settings["org_name"], size=14, bold=True)
    for line in settings.get("administration_lines") or []:
        q = cell.add_paragraph()
        _rtl_paragraph(q, align=align, space_after=0)
        _run(q, line, size=10.5)


def _header_split(doc, settings: dict, logo_png: bytes | None, opts: _Options) -> None:
    """The organisation's name and lines at the start (right), the logo at
    the end (left), a line under them; the stamp and the scanning box, when
    on, in a band below."""
    t = _table(doc, 1, 2, [11.0, 7.0], rtl=True, borders=False)
    name_cell, logo_cell = t.rows[0].cells
    _row_height(t.rows[0], max(1.6, opts.logo_cm + 0.3))
    _valign(name_cell)
    _valign(logo_cell)
    _org_lines(name_cell, settings)
    if logo_png:
        _logo(logo_cell.paragraphs[0], settings, logo_png, opts.logo_cm, align="left")
    _header_rule(t)
    stamp, scan = settings.get("receipt_stamp", True), settings.get("scan_box", True)
    if stamp or scan:
        _spacer(doc, 3)
        band = _table(doc, 1, 3, [4.4, 6.8, 6.8], rtl=True, borders=False)
        right, _middle, left = band.rows[0].cells
        _row_height(band.rows[0], 2.4)
        if stamp:
            _stamp(right)
        if scan:
            scan_box(left)
        for cell in (right, left):
            _drop_leading_empty(cell)
    _spacer(doc, 4)


def scan_box(cell) -> None:
    """"לשימוש פנימי בלבד (סריקה)" as on t972/t8003: the label stacked in a
    narrow column on the right; on its left the nine ID/passport boxes (the
    check digit set off by a heavier line), then the pages and "סוג המסמך"
    boxes, the latter pre-filled "0 0"."""
    outer = _table(cell, 1, 2, [1.5, 5.2], rtl=True, borders=True)
    label, body = outer.rows[0].cells
    _valign(label)
    for k, word in enumerate(("לשימוש", "פנימי", "בלבד", "(סריקה)")):
        q = label.paragraphs[0] if k == 0 else label.add_paragraph()
        _rtl_paragraph(q, align="center", space_after=0)
        _run(q, word, size=8.5)
    _valign(body)
    ids = _table(body, 1, 9, [0.48] * 9, rtl=False, borders=False)
    _row_height(ids.rows[0], 0.45, exact=True)
    for i, c in enumerate(ids.rows[0].cells):
        _box(c, left_size=12 if i == 8 else None)
        _cell_text(c, "", size=9, align="center")
    q = body.paragraphs[-1]  # the paragraph python-docx adds after a nested table
    _rtl_paragraph(q, align="center", space_after=1, space_before=1)
    _run(q, "מס' זהות / דרכון", size=8)
    widths = [0.45, 0.45, 0.85, 0.15, 1.6, 0.45, 0.45]
    low = _table(body, 1, len(widths), widths, rtl=True, borders=False)
    tail = body.paragraphs[-1]  # Word needs a paragraph to close the cell: keep it 1 pt high
    _rtl_paragraph(tail, space_after=0)
    tail.paragraph_format.line_spacing = Pt(1)
    _row_height(low.rows[0], 0.45, exact=True)
    cells = low.rows[0].cells
    for c in (cells[0], cells[1]):  # pages
        _box(c)
        _cell_text(c, "", size=9, align="center")
    _cell_text(cells[2], "דפים", size=8, align="center")
    _cell_text(cells[3], "", size=8)
    _cell_text(cells[4], "סוג המסמך", size=8, align="center")
    _set(cells[4]._tc.get_or_add_tcPr(), "w:noWrap")  # one line: the row is 0.45 cm exactly
    for c in (cells[5], cells[6]):  # document type, pre-filled
        _box(c)
        _cell_text(c, "0", size=9, bold=True, align="center")
    for c in cells:
        _valign(c)
    _drop_leading_empty(body)


def _drop_leading_empty(cell) -> None:
    """A cell starts with an empty paragraph; before a nested table it only adds space."""
    first = cell._tc.find(qn("w:p"))
    nxt = first.getnext() if first is not None else None
    if first is not None and nxt is not None and nxt.tag == qn("w:tbl") and not "".join(first.itertext()).strip():
        cell._tc.remove(first)


def _alt_text(run, text: str) -> None:
    for doc_pr in run._r.iter(qn("wp:docPr")):
        doc_pr.set("descr", text)
        doc_pr.set("title", text)


def title_block(doc, spec: dict, default_title: str | None = "טופס") -> None:
    title = spec.get("title") or default_title
    if title:
        p = doc.add_paragraph()
        _rtl_paragraph(p, align="center", space_before=6, space_after=4)
        _run(p, title, size=15, bold=True, color=_STYLE.get().ink)
    if spec.get("subtitle"):
        q = doc.add_paragraph()
        _rtl_paragraph(q, align="center", space_after=4)
        _run(q, spec["subtitle"], size=11)
    for key, label in (("to", "אל"), ("from", "מאת")):
        if spec.get(key):
            q = doc.add_paragraph()
            _rtl_paragraph(q, space_after=2)
            _run(q, f"{label}: ", size=10.5, bold=True)
            _run(q, spec[key], size=10.5)


def section_bar(doc, n: int | None, title: str):
    """The numbered gray bar that opens every section; returns it and the
    spacer after it."""
    t = _table(doc, 1, 2, [0.9, 17.1] if _width() == 18.0 else [0.9, _width() - 0.9], rtl=True, borders=False)
    num, text = t.rows[0].cells
    _row_height(t.rows[0], 0.62)
    style = _STYLE.get()
    if style.numbering == "plain":
        _cell_text(num, f"{n}." if n is not None else "", size=10.5, bold=True, align="center", shade=style.bar_fill)
    elif n in BADGES:
        p = num.paragraphs[0]
        _rtl_paragraph(p, align="center", space_after=0)
        _run(p, BADGES[n], size=14, rtl=False, color=style.ink or "000000", font=BADGE_FONT)
    else:
        _cell_text(num, str(n) if n is not None else "", size=10.5, bold=True, align="center",
                   shade=style.ink or "000000")
        for r in num.paragraphs[0].runs:
            _set(r._r.get_or_add_rPr(), "w:color", **{"w:val": "FFFFFF"})
    _cell_text(text, title, size=10.5, bold=True, shade=style.bar_fill)
    _valign(num)
    _valign(text)
    return t, _spacer(doc, 3)


def _id_boxes(cell, label: str, check_digit: bool = True) -> None:
    """Nine LTR digit boxes, then ס"ב (the check digit) in its own box."""
    p = cell.paragraphs[0]
    _rtl_paragraph(p, space_after=1)
    _run(p, label, size=8.5)
    n = 9
    widths = [0.5] * (n - 1) + [0.25, 0.5] if check_digit else [0.5] * n
    t = _table(cell, 2 if check_digit else 1, len(widths), widths, rtl=False, borders=False)
    row = t.rows[0]
    _row_height(row, 0.5, exact=True)
    for i, c in enumerate(row.cells):
        if check_digit and i == n - 1:  # the spacer column
            continue
        tcpr = c._tc.get_or_add_tcPr()
        b = _set(tcpr, "w:tcBorders")
        for edge in ("top", "left", "bottom", "right"):
            _set(b, f"w:{edge}", **{"w:val": "single", "w:sz": "4", "w:space": "0", "w:color": "000000"})
        _cell_text(c, "", size=9, align="center")
    if check_digit:
        lab = t.rows[1].cells
        _row_height(t.rows[1], 0.35, exact=True)
        # ס"ב on one line under its box: no cell margins (the 0.5 cm box is
        # wider than the label without them) and no wrapping.
        tcpr = lab[-1]._tc.get_or_add_tcPr()
        _set(tcpr, "w:noWrap")
        mar = _set(tcpr, "w:tcMar")
        for edge in ("left", "right"):
            _set(mar, f"w:{edge}", **{"w:w": "0", "w:type": "dxa"})
        _cell_text(lab[-1], "ס\"ב", size=7, align="center")
        for c in lab[:-1]:
            _cell_text(c, "", size=6)


def _date_boxes(cell, label: str) -> None:
    p = cell.paragraphs[0]
    _rtl_paragraph(p, space_after=1)
    _run(p, label, size=8.5)
    t = _table(cell, 2, 3, [0.9, 0.9, 1.4], rtl=True, borders=True)
    for c, text in zip(t.rows[0].cells, ("יום", "חודש", "שנה")):
        _cell_text(c, text, size=7, align="center", shade=LIGHT)
    _row_height(t.rows[0], 0.38, exact=True)
    _row_height(t.rows[1], 0.55, exact=True)
    for c in t.rows[1].cells:
        _cell_text(c, "", size=9)


NBSP = "\u00a0"


def _unbreakable(text: str) -> str:
    """An option never wraps inside itself ("יום ראשון") or away from its box."""
    return NBSP + NBSP.join(text.split())


def _choice(cell, label: str, options: list[str]) -> None:
    """The label, then the options as □ boxes; in a narrow cell they wrap
    between options only."""
    p = cell.paragraphs[0]
    _rtl_paragraph(p, space_after=1)
    _run(p, label, size=8.5)
    q = cell.add_paragraph()
    _rtl_paragraph(q, space_after=0)
    for k, opt in enumerate(options[:12]):
        if k:
            _run(q, "    ", size=10)
        _run(q, CHECKBOX, size=11, rtl=False, font=SYMBOL_FONT)
        _run(q, _unbreakable(opt), size=10)


def _checkbox(cell, label: str) -> None:
    """One tick box with its label: "□ label"."""
    p = cell.paragraphs[0]
    _rtl_paragraph(p, space_after=0)
    _run(p, CHECKBOX, size=11, rtl=False, font=SYMBOL_FONT)
    _run(p, _unbreakable(label), size=10)


def _checkbox_only(fields: list[dict]) -> bool:
    return bool(fields) and all(f.get("type") == "checkbox" for f in fields) and CHECK_GRID % len(fields) == 0


def checkbox_rows(doc, rows: list[list[dict]]):
    """Consecutive rows of single tick boxes ("□ יום ראשון  □ יום שני"): one
    box with a compact line per row and no rules between the items, the
    items of each row spread over a 12-column grid. Returns the table and
    the spacer after it."""
    boxes = _STYLE.get().boxes
    t = _table(doc, len(rows), CHECK_GRID, [_width() / CHECK_GRID] * CHECK_GRID, rtl=True, borders=boxes)
    if boxes:
        _borders(t, inside=False)
    for row, fields in zip(t.rows, rows):
        _row_height(row, 0.62)
        span = CHECK_GRID // len(fields)
        cells = row.cells
        merged = [cells[k * span].merge(cells[(k + 1) * span - 1]) if span > 1 else cells[k * span]
                  for k in range(len(fields))]
        for cell, f in zip(merged, fields):
            _checkbox(cell, str(f.get("label") or "").strip())
            _valign(cell)
    return t, _spacer(doc, 3)


def _text_field(cell, label: str, lines: int = 1) -> None:
    p = cell.paragraphs[0]
    _rtl_paragraph(p, space_after=1)
    _run(p, label, size=8.5)
    for _ in range(max(0, lines - 1)):
        q = cell.add_paragraph()
        _rtl_paragraph(q, space_after=0)
        _run(q, " ", size=11)


def field_row(doc, fields: list[dict], warnings: list[str]):
    """One row of fields side by side; returns the table and the spacer
    after it (None, None for an empty row)."""
    fields = fields[:MAX_FIELDS_PER_ROW]
    if not fields:
        return None, None
    for f in fields:
        if (f.get("type") or "text") not in FIELD_TYPES:
            warnings.append(f"unknown_field_type: {f.get('type')!r} rendered as text")
            f["type"] = "text"
    weights = []
    for f in fields:
        t = f.get("type")
        weights.append(2.6 if t == "id_number" else 1.6 if t in ("choice", "checkboxes", "textarea") else
                       1.25 if t == "date" else 1.0)
    total_w = _width()
    widths = [total_w * w / sum(weights) for w in weights]
    style = _STYLE.get()
    t = _table(doc, 1, len(fields), widths, rtl=True, borders=style.boxes)
    row = t.rows[0]
    if not style.boxes:  # open sections: a line under each field to write on
        for cell, f in zip(row.cells, fields):
            if (f.get("type") or "text") not in ("note", "checkbox", "id_number", "date", "choice", "checkboxes"):
                b = _set(cell._tc.get_or_add_tcPr(), "w:tcBorders")
                _set(b, "w:bottom", **{"w:val": "single", "w:sz": "4", "w:space": "0",
                                       "w:color": style.ink or "000000"})
    tall = any(f.get("type") == "textarea" for f in fields)
    _row_height(row, 2.2 if tall else 1.05)
    for cell, f in zip(row.cells, fields):
        ftype = f.get("type") or "text"
        label = str(f.get("label") or "").strip()
        if ftype == "checkbox":
            _checkbox(cell, label)
            _valign(cell)
            continue
        if ftype == "id_number":
            _id_boxes(cell, label or "מספר זהות", bool(f.get("check_digit", True)))
        elif ftype == "date":
            _date_boxes(cell, label or "תאריך")
        elif ftype in ("choice", "checkboxes"):
            _choice(cell, label, [str(o) for o in (f.get("options") or []) if str(o).strip()] or ["כן", "לא"])
        elif ftype == "textarea":
            _text_field(cell, label, lines=4)
        elif ftype == "note":
            _cell_text(cell, label, size=9)
        else:
            _text_field(cell, label)
        _valign(cell, "top")
    return t, _spacer(doc, 3)


def declaration_block(doc, text: str):
    """The declaration, never split over two pages and kept with the first
    signature row."""
    p = doc.add_paragraph()
    _rtl_paragraph(p, align="both", space_before=6, space_after=6)
    _run(p, "הצהרה: ", size=10.5, bold=True)
    _run(p, text, size=10.5)
    p.paragraph_format.keep_together = True
    p.paragraph_format.keep_with_next = True
    return p


SIGN_LINE = 16  # underscores after each label: the line to write on
SIGN_ROW_PT = 38.5  # a signer's two rows: the role, then the line row


def _sign_line(label: str, cell_cm: float, size_pt: float) -> str:
    """SIGN_LINE underscores, fewer when a narrow column (a customer's
    template at a larger size) would wrap them under their label."""
    em_cm = size_pt / 72 * 2.54
    room = cell_cm - 0.2 - (len(label) * 0.6 + 0.3) * em_cm  # the cell margins, the label and its space
    return "_" * max(6, min(SIGN_LINE, int(room / (0.556 * em_cm)) - 1))


def signature_block(doc, signatures: list[dict], gap_pt: float = 0.0) -> list:
    """One small table per signer, never split over two pages: the role in
    bold on its own line, then «שם ____  תאריך ____  חתימה ____» on one line,
    the three spread evenly over the column, each label on the baseline of
    its line. `gap_pt`: space above each further signer's role, so a role
    reads as its own line's, not as the line just above it. Returns the
    tables."""
    sigs = signatures or [{"role": "המבקש"}]
    tables = []
    widths = _widths(6.0, 6.0, 6.0)
    size = 10 * _STYLE.get().scale
    for sig in sigs[:6]:
        role = str(sig.get("role") or "").strip()
        t = _table(doc, 2, 3, widths, rtl=True, borders=False)
        top, low = t.rows
        role_cell = top.cells[0].merge(top.cells[2])
        _cell_text(role_cell, role, size=10, bold=True)
        if tables and gap_pt:
            role_cell.paragraphs[0].paragraph_format.space_before = Pt(gap_pt)
        _keep_with_next(role_cell.paragraphs[0])  # the role stays with its line
        _row_height(top, 0.45)
        _row_height(low, 0.9)
        for c, lab, w in zip(low.cells, ("שם", "תאריך", "חתימה"), widths):
            p = c.paragraphs[0]
            _rtl_paragraph(p, space_after=0)
            _run(p, f"{lab} ", size=10)
            _run(p, _sign_line(lab, w, size), size=10, rtl=False)
            _set(c._tc.get_or_add_tcPr(), "w:noWrap")
            _valign(c, "bottom")
        tables.append(t)
    return tables


def form_code_label(form_code: str | None, version: str | None) -> str:
    """"בל/ 972 (04.2026)", spaced as on the originals. Read in a
    right-to-left paragraph it shows "בל/" at the right, then the number,
    then the date in brackets, as on t972 and t8003."""
    text = re.sub(r"^(\S+/)\s*(?=\d)", r"\1 ", (form_code or "").strip())
    if version:
        text = f"{text} ({version})".strip()
    return text


def footer_block(section, settings: dict, form_code: str | None, version: str | None,
                 page_numbers: bool = False) -> None:
    footer = section.footer
    p = footer.paragraphs[0]
    _rtl_paragraph(p, align="center", space_after=2)
    if settings.get("gender_note"):
        _run(p, settings["gender_note"], size=9)
    if settings.get("footer_note"):
        q = footer.add_paragraph()
        _rtl_paragraph(q, align="center", space_after=2)
        _run(q, settings["footer_note"], size=8)
    if page_numbers:
        # The last line: the form code at the start (right), «עמוד X מתוך Y» at
        # the end (left), never over each other; the footer does not grow.
        _numbers_line(footer, form_code, version)
        tail = footer.add_paragraph()  # a story ends with a paragraph: 1 pt high
        _rtl_paragraph(tail, space_after=0)
        tail.paragraph_format.line_spacing = Pt(1)
    elif form_code or version:
        # Small, at the start (right) of the last line, as on the originals.
        q = footer.add_paragraph()
        _rtl_paragraph(q, align="right", space_after=0)
        _run(q, form_code_label(form_code, version), size=7)


def _numbers_line(footer, form_code: str | None, version: str | None):
    """One footer line: the form code at the start (right), «עמוד X מתוך Y»
    at the end (left)."""
    t = _format_table(footer.add_table(1, 2, Cm(18.0)), [9.0, 9.0], rtl=True, borders=False)
    code_cell, page_cell = t.rows[0].cells
    q = code_cell.paragraphs[0]
    _rtl_paragraph(q, align="right", space_after=0)
    if form_code or version:
        _run(q, form_code_label(form_code, version), size=7)
    q = page_cell.paragraphs[0]
    _rtl_paragraph(q, align="left", space_after=0)
    _run(q, "עמוד ", size=7)
    _field(q, "PAGE", "1", size=7)
    _run(q, " מתוך ", size=7)
    _field(q, "NUMPAGES", "1", size=7)
    return t


# ----------------------------------------------------------------------------- headers and footers from a file (0.5.3.4)
# A band cropped from a page (bands.crop) goes back where it was: the page's
# full width, at its height on the page. Any other picture is a banner: the
# text width. Either keeps its aspect, up to a share of the page's height.
PAGE_W_CM, PAGE_H_CM, SIDE_CM = 21.0, 29.7, 1.5
BAND_GAP_CM = 0.25  # between a band and the body
BANNER_DISTANCE_CM = 0.6  # a banner's distance from the page's edge
NUMBERS_LINE_CM = 0.45
MAX_BAND_FRAC = {"header_image": 0.40, "footer_image": 0.30}
BAND_ALT_HE = {"header_image": "כותרת עליונה של הטופס", "footer_image": "כותרת תחתונה של הטופס"}


@dataclass(frozen=True)
class _Slot:
    """Where the source's own number was on a band (bands.crop took it out): on our page, in cm."""

    kind: str  # page_number | form_code
    x0: float
    x1: float
    top: float
    bottom: float
    size: float  # pt, the type size it had


@dataclass(frozen=True)
class _Band:
    data: bytes
    alt: str
    page: bool  # a page band: the page's width, where it was; else a banner at the text width
    y0: float
    y1: float
    width_cm: float
    height_cm: float
    distance_cm: float  # from the page's top (header) or bottom (footer) edge
    slots: tuple = ()


def _band_image(settings: dict, assets: dict | None, key: str, warnings: list[str]) -> _Band | None:
    ref = settings.get(key)
    if not ref:
        return None
    asset = (assets or {}).get(str(ref))
    size = None
    from .. import bands

    if asset:
        from PIL import Image

        try:
            size = Image.open(io.BytesIO(asset["data"]), formats=bands.USER_IMAGE_FORMATS).size
        except Exception:  # noqa: BLE001 - not a picture: drawn as if unset, with a warning
            size = None
    if not size or not size[0] or not size[1]:
        warnings.append(f"template_setting_unknown: {key}={ref!r}")
        return None

    meta = bands.band_of(asset["data"]) or {}
    page = meta.get("kind") == "page"
    width = PAGE_W_CM if page else PAGE_W_CM - 2 * SIDE_CM
    height = width * size[1] / size[0]
    cap = MAX_BAND_FRAC[key] * PAGE_H_CM
    if height > cap:
        width, height = width * cap / height, cap
    y0, y1 = float(meta.get("y0", 0.0)), float(meta.get("y1", 1.0))
    if page:
        distance = y0 * PAGE_H_CM if key == "header_image" else (1.0 - y1) * PAGE_H_CM
    else:
        distance = BANNER_DISTANCE_CM
    width, height, distance = round(width, 3), round(height, 3), round(min(distance, 5.0), 3)
    slots: tuple = ()
    if page and meta.get("slots") and y1 > y0:
        left = (PAGE_W_CM - width) / 2
        top = distance if key == "header_image" else PAGE_H_CM - distance - height
        per = height / (y1 - y0)  # cm on our page for a fraction of its page's height
        slots = tuple(_Slot(sl["kind"], round(left + sl["x0"] * width, 3), round(left + sl["x1"] * width, 3),
                            round(top + (sl["y0"] - y0) * per, 3), round(top + (sl["y1"] - y0) * per, 3),
                            round(min(14.0, max(6.0, sl["size"] * Cm(width).pt)), 1))
                      for sl in meta["slots"] if y0 - 0.001 <= sl["y0"] < sl["y1"] <= y1 + 0.001)
    return _Band(asset["data"], asset.get("alt_he") or BAND_ALT_HE[key], page, y0, y1, width, height, distance,
                 slots)


def _band_paragraph(p, band: _Band) -> None:
    """The band's picture, centred; a page band spans the page's width."""
    _rtl_paragraph(p, align="center", space_after=0)
    if band.page:
        p.paragraph_format.left_indent = p.paragraph_format.right_indent = Cm(-SIDE_CM)
    run = p.add_run()
    run.add_picture(io.BytesIO(band.data), width=Cm(band.width_cm))
    _alt_text(run, band.alt)


def _band_box(band: _Band, top_cm: float) -> tuple[float, float, float, float]:
    """(y0, y1, x0, x1) in pt on the page."""
    left = (PAGE_W_CM - band.width_cm) / 2
    return (Cm(top_cm).pt, Cm(top_cm + band.height_cm).pt, Cm(left).pt, Cm(left + band.width_cm).pt)


def image_footer_block(section, band: _Band, form_code: str | None, version: str | None,
                       page_numbers: bool) -> None:
    """The footer from a file: the form number and the page numbers (when on)
    on one line, the picture under them."""
    footer = section.footer
    first = footer.paragraphs[0]
    if page_numbers:
        _numbers_line(footer, form_code, version)
        first._p.getparent().remove(first._p)
        picture = footer.add_paragraph()
    elif form_code or version:
        _rtl_paragraph(first, align="right", space_after=0)
        _run(first, form_code_label(form_code, version), size=7)
        picture = footer.add_paragraph()
    else:
        picture = first
    _band_paragraph(picture, band)


def _slot_of(on: bool, kind: str, *bands, beside: tuple[str, _Slot] | None = None) -> tuple[str, _Slot] | None:
    """Where one of our numbers goes: the first place of its kind on the bands, in their order,
    that is not on the line of `beside` (one line holds one of ours)."""
    if not on:
        return None
    for name, band in bands:
        for slot in band.slots if band else ():
            if slot.kind == kind and not (beside and beside[0] == name and slot.top < beside[1].bottom
                                          and beside[1].top < slot.bottom):
                return name, slot
    return None


def _place(x0: float, x1: float) -> tuple[str, float]:
    """How a line sits on x0..x1 (cm across the page): centred near the middle, else against the
    end it is nearer to; with one indent for both sides (an RTL paragraph's start and end
    then mean the same)."""
    middle = (x0 + x1) / 2
    if abs(middle - PAGE_W_CM / 2) <= 1.5:
        return "center", 0.0
    if middle > PAGE_W_CM / 2:
        return "right", PAGE_W_CM - SIDE_CM - x1
    return "left", x0 - SIDE_CM


def _page_numbers_run(p, size: float) -> None:
    _run(p, "עמוד ", size=size)
    _field(p, "PAGE", "1", size=size)
    _run(p, " מתוך ", size=size)
    _field(p, "NUMPAGES", "1", size=size)


def _anchor_behind(run, x_cm: float, y_cm: float) -> None:
    """The run's picture floats behind the text at (x, y) on the page instead of taking a line."""
    inline = run._r.find(f".//{qn('wp:inline')}")
    anchor = OxmlElement("wp:anchor")
    for k, v in (("distT", "0"), ("distB", "0"), ("distL", "0"), ("distR", "0"), ("simplePos", "0"),
                 ("relativeHeight", "251658240"), ("behindDoc", "1"), ("locked", "0"), ("layoutInCell", "1"),
                 ("allowOverlap", "1")):
        anchor.set(k, v)
    simple = OxmlElement("wp:simplePos")
    simple.set("x", "0")
    simple.set("y", "0")
    anchor.append(simple)
    for tag, cm in (("wp:positionH", x_cm), ("wp:positionV", y_cm)):
        pos = OxmlElement(tag)
        pos.set("relativeFrom", "page")
        off = OxmlElement("wp:posOffset")
        off.text = str(int(Cm(cm)))
        pos.append(off)
        anchor.append(pos)
    anchor.append(inline.find(qn("wp:extent")))
    effect = OxmlElement("wp:effectExtent")
    for k in "ltrb":
        effect.set(k, "0")
    anchor.append(effect)
    anchor.append(OxmlElement("wp:wrapNone"))
    for child in list(inline):
        if child.tag in (qn("wp:docPr"), qn("wp:cNvGraphicFramePr"), qn("a:graphic")):
            anchor.append(child)
    inline.getparent().replace(inline, anchor)


def overlay_band(story, band: _Band, band_top_cm: float, lines: list) -> None:
    """A band with our numbers where the source's were: its picture behind the text, where it
    sits on the page, and each number a line of the header or footer at its place. `lines`:
    (top, bottom, (align, indent), fill) in cm; the caller puts the story's first line at the
    first top (header) or its last at the last bottom (footer)."""
    prev = None
    for i, (top, bottom, (align, indent), fill) in enumerate(sorted(lines, key=lambda line: line[0])):
        p = story.paragraphs[0] if i == 0 else story.add_paragraph()
        _rtl_paragraph(p, align=align, space_after=0, space_before=0.0 if prev is None else Cm(max(0.0, top - prev)).pt)
        p.paragraph_format.left_indent = p.paragraph_format.right_indent = Cm(indent)
        p.paragraph_format.line_spacing = Pt(round(Cm(bottom - top).pt, 1))
        if i == 0:
            run = p.add_run()
            run.add_picture(io.BytesIO(band.data), width=Cm(band.width_cm))
            _alt_text(run, band.alt)
            _anchor_behind(run, (PAGE_W_CM - band.width_cm) / 2, band_top_cm)
        fill(p)
        prev = bottom


def _slot_line(slot: _Slot, fill) -> tuple:
    """A slot's line: as tall as the number was (at least its type), where it was."""
    bottom = max(slot.bottom, slot.top + Pt(slot.size * 1.1).cm)
    return slot.top, bottom, _place(slot.x0, slot.x1), fill


def _field(p, instr: str, placeholder: str, size: float) -> None:
    """A field (PAGE, NUMPAGES) that Word and LibreOffice fill in on every page."""
    run = _run(p, placeholder, size=size, rtl=False)
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), f" {instr} ")
    run._r.addprevious(fld)
    fld.append(run._r)


# ----------------------------------------------------------------------------- sections and page breaks

# Estimated block heights in pt (the measured ones replace them, see
# layout.py): rows by their tallest field and minimum height, plus the 3 pt
# spacer after every block.
_FIELD_PT = {"id_number": 35.0, "date": 37.2, "choice": 23.8, "checkboxes": 23.8, "textarea": 48.9,
             "checkbox": 13.0}


def _est_row(fields: list[dict]) -> float:
    content = max((_FIELD_PT.get(f.get("type"), 9.8) for f in fields), default=9.8)
    minimum = 62.4 if any(f.get("type") == "textarea" for f in fields) else 29.8
    return max(minimum, content + 2.0) + 3.0


def _row_groups(rows: list[list[dict]]) -> list[tuple[str, list[list[dict]]]]:
    """Rows in order; consecutive rows of single tick boxes form one group."""
    groups: list[tuple[str, list[list[dict]]]] = []
    for row in rows:
        row = row[:MAX_FIELDS_PER_ROW]
        if _checkbox_only(row):
            if groups and groups[-1][0] == "checks":
                groups[-1][1].append(row)
            else:
                groups.append(("checks", [row]))
        elif row:
            groups.append(("row", [row]))
    return groups


def _section(doc, si: int, sec: dict, plan: layout_mod.Layout, marks: _Marks, warnings: list[str],
             page_room: float = 1e9, closing: str | None = None) -> None:
    """A section: its bar, its intro text and its rows, kept together on one
    page (keep-with-next on all but its last row). A section estimated
    taller than a page is not chained (it would only be pushed to a new page
    and break there anyway): only its bar keeps with its first row. The
    page-break plan may start it on a new page, or continue it under a
    "(המשך)" bar. `closing`: the role whose signature row closes the section
    (an approval), kept with its last row."""
    if si in plan.break_before:
        _page_break(doc)
    continued = plan.continue_at.get(si, set())
    groups = _row_groups(sec["rows"])
    tall = 20.6 + sum(17.6 * len(rows) + 3.0 if kind == "checks" else _est_row(rows[0])
                      for kind, rows in groups) > 0.9 * page_room

    def keep(elements, lead, closed=False):
        # the bar (and the intro text: `lead` elements) always stay with the first row;
        # a closing signature row stays with the last one
        if closed:
            _keep_with_next(*(elements[:lead] + elements[-3:-1] if tall else elements[:-1]))
        else:
            _keep_with_next(*(elements[:lead] if tall else elements[:-2]))

    bar, spacer = section_bar(doc, sec["n"], sec["title"])
    marks.add(bar, "bar", 20.6, si)
    chunk = [bar, spacer]
    if sec.get("text"):
        p = doc.add_paragraph()
        _rtl_paragraph(p, align="both", space_after=4)
        _run(p, sec["text"], size=10)
        marks.add(p, "text", 11.5 * (1 + len(sec["text"]) // 95) + 4.0, si)
        chunk.append(p)
    lead = len(chunk)
    for gi, (kind, rows) in enumerate(groups):
        if gi in continued:
            keep(chunk, lead)
            _page_break(doc)
            chunk = list(section_bar(doc, sec["n"], f"{sec['title']} (המשך)"))
            marks.add(chunk[0], "cbar", 20.6, si)
            lead = len(chunk)
        if kind == "checks":
            table, spacer = checkbox_rows(doc, rows)
            est = 17.6 * len(rows) + 3.0
        else:
            table, spacer = field_row(doc, rows[0], warnings)
            est = _est_row(rows[0])
        if table is None:
            continue
        marks.add(table, "group", est, si, gi)
        chunk += [table, spacer]
    if closing:
        (row,) = signature_block(doc, [{"role": closing}])
        marks.add(row, "sigrow", SIGN_ROW_PT, si)
        keep(chunk + [row], lead, closed=True)
        marks.add(_spacer(doc, 6), "after", 0.0, si)  # where an approval ends (whatever a template has after it)
    else:
        keep(chunk, lead)


# ----------------------------------------------------------------------------- entry point


def _normalize(spec: dict, settings: dict) -> tuple[dict, list[str]]:
    if not isinstance(spec, dict):
        raise bad_request("spec must be an object")
    warnings: list[str] = []
    sections = spec.get("sections") or []
    if not isinstance(sections, list):
        raise bad_request("spec.sections must be a list")
    if len(sections) > MAX_SECTIONS:
        raise bad_request(f"at most {MAX_SECTIONS} sections")
    out_sections = []
    ids: set[str] = set()
    for i, sec in enumerate(sections):
        if not isinstance(sec, dict):
            continue
        rows = sec.get("rows") or []
        if len(rows) > MAX_ROWS:
            raise bad_request(f"section {i + 1} has more than {MAX_ROWS} rows")
        clean_rows = []
        for row in rows:
            if isinstance(row, dict):
                row = [row]
            if isinstance(row, list):
                clean_rows.append([f for f in row if isinstance(f, dict)])
        signer = sec.get("signer")
        if isinstance(signer, dict):
            signer = signer.get("role")
        signer = str(signer).strip() if isinstance(signer, (str, int)) else ""
        sid = sec.get("id")
        sid = str(sid) if isinstance(sid, (str, int)) and not isinstance(sid, bool) else None
        # as the API reads it: an id longer than 100 or one already used (the first keeps it) is no id, never one
        # cut or doubled into an id that matches the wrong section
        sid = sid if sid and len(sid) <= 100 and sid not in ids else None
        if sid:
            ids.add(sid)
        out_sections.append({"n": sec.get("n", i + 1), "title": str(sec.get("title") or ""), "rows": clean_rows,
                             "text": str(sec.get("text") or ""), "signer": signer or None, "id": sid, "slot": i})
    code = str(spec.get("form_code") or "").strip()
    # "" means no prefix (a workspace that is not BTL); a missing setting keeps the default.
    prefix = str(settings.get("form_code_prefix") or "")
    if code and prefix and not code.startswith(prefix) and re.fullmatch(r"\d{2,5}[א-ת]?", code):
        code = prefix + code
    version = str(spec.get("version_label") or "").strip() or None
    if version and not re.fullmatch(r"(0?[1-9]|1[0-2])[./](19|20)\d{2}", version):
        warnings.append(f"version_label_format: {version!r} is not MM.YYYY")
    return {**spec, "sections": out_sections, "section_slots": len(sections), "form_code": code or None,
            "version_label": version}, warnings


def _role(sig: dict) -> str:
    return str(sig.get("role") or "").strip()


def _body(doc, spec: dict, plan: layout_mod.Layout, marks: _Marks, warnings: list[str], page_room: float,
          own_declaration: bool = False, own_signatures: bool = False, signers_apart: bool = False,
          masculine: bool = False, applicant_signature: bool = True, spaced_ok: bool = True) -> int:
    """The sections, the declaration and the signature rows, then the end
    mark. `own_*`: the template already has its own (they stay; the spec's
    are not drawn twice).

    Sections with a `signer` (approvals) come after the declaration and the
    applicant's rows (the `signatures` no section claims), each closed by
    its signer's row. `signers_apart`: they go elsewhere in a template (after
    its own declaration or signatures), so they come after the end mark.
    `masculine`: the form carries the gender note, so the default
    declaration reads "אני מצהיר". `spaced_ok`: the body ends the document,
    so `plan.signer_gap` may put its spaces in (a template with content of
    its own after the body keeps the rows flush). Returns how many body
    elements come before the approvals."""
    sections = list(enumerate(spec["sections"]))
    claimed = {sec["signer"] for _si, sec in sections if sec.get("signer")}
    for si, sec in sections:
        if not sec.get("signer"):
            _section(doc, si, sec, plan, marks, warnings, page_room)
    decl = spec.get("declaration")
    if decl and own_declaration:
        warnings.append("declaration_in_template: the template's own declaration is kept, the spec's is not drawn")
        decl = None
    if decl:
        text = (DEFAULT_DECLARATION_MASCULINE if masculine else DEFAULT_DECLARATION) if decl == "default" else str(decl)
        if plan.decl_break:
            _page_break(doc)
        marks.add(declaration_block(doc, text), "decl", 12.1 * (1 + (len(text) + 8) // 100) + 12.0)
    if (spec.get("signatures") is not None or decl) and applicant_signature:
        sigs = [s for s in (spec.get("signatures") or []) if isinstance(s, dict)]
        applicant = [s for s in sigs if _role(s) not in claimed]
        if own_signatures:
            warnings.append("signatures_in_template: the template's own signature block is kept, the spec's "
                            "is not drawn")
        elif not claimed or applicant or decl:
            if plan.decl_break and not decl:
                _page_break(doc)  # no declaration to start the page: the signature rows start it together
            gap = layout_mod.SIGNER_GAP_PT * max(1.0, _STYLE.get().scale) if plan.signer_gap and spaced_ok else 0.0
            tables = signature_block(doc, applicant, gap)
            marks.signers_spaced = bool(gap) and len(tables) > 1
            for t in tables:
                marks.add(t, "sig", SIGN_ROW_PT)

    def approvals() -> None:
        for si, sec in sections:
            if sec.get("signer"):
                _section(doc, si, sec, plan, marks, warnings, page_room, closing=sec["signer"])

    if not signers_apart:
        approvals()
    marks.add(_spacer(doc, 1), "end", 0.0)
    split = sum(1 for el in doc.element.body if el.tag != qn("w:sectPr"))
    if signers_apart:
        approvals()
    return split


def build_docx(spec: dict, template: bytes | None = None, assets: dict | None = None,
               layout: layout_mod.Layout | None = None, info: dict | None = None,
               insert_at: str | None = None, parts: dict | None = None) -> tuple[bytes, list[str]]:
    """The DOCX and the warnings. `layout` is the page-break plan of a second
    rendering; `info`, when given, receives the blocks and page geometry
    that plan is made from. With a `template` (the customer's own DOCX) the
    body goes into it at `insert_at` (see template.py) and nothing else of
    it changes."""
    settings = dict(DEFAULT_TEMPLATE)
    settings.update({k: v for k, v in (spec.get("template") or {}).items() if v is not None})
    spec, warnings = _normalize(spec, settings)
    opts = _options(settings, warnings)
    if template:
        return _build_in_template(spec, template, layout, info, insert_at, warnings, opts, parts)
    logo_png = None
    asset = (assets or {}).get(settings.get("logo") or "") if settings.get("logo") else None
    if asset:
        logo_png = asset["data"]
    elif settings.get("logo", "builtin:btl_emblem") is not False:
        from ..pdf.logo import builtin_asset

        logo_png = builtin_asset()
    doc = Document()
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width, section.page_height = Cm(21.0), Cm(29.7)
    section.left_margin = section.right_margin = Cm(1.5)
    section.top_margin, section.bottom_margin = Cm(1.2), Cm(1.4)
    section.footer_distance = Cm(0.6)
    sect_pr = section._sectPr
    _set(sect_pr, "w:bidi")
    font = opts.font
    normal = doc.styles["Normal"]
    normal.font.name = font
    normal.font.size = Pt(10)
    rpr = normal.element.get_or_add_rPr()
    _set(rpr, "w:rFonts", **{"w:ascii": font, "w:hAnsi": font, "w:cs": font, "w:eastAsia": font})
    _set(rpr, "w:szCs", **{"w:val": "20"})
    _set(rpr, "w:lang", **{"w:val": "he-IL", "w:bidi": "he-IL"})
    ppr = normal.element.get_or_add_pPr()
    _set(ppr, "w:bidi")
    header_band = _band_image(settings, assets, "header_image", warnings)
    footer_band = _band_image(settings, assets, "footer_image", warnings)
    code, version = spec.get("form_code"), spec.get("version_label")
    if not opts.form_number:
        code = version = None
    # The source's own numbers came out of the bands (bands.crop): ours print where they were.
    code_at = _slot_of(bool(code or version), "form_code", ("footer", footer_band), ("header", header_band))
    page_at = _slot_of(opts.page_numbers, "page_number", ("header", header_band), ("footer", footer_band),
                       beside=code_at)
    page_numbers = opts.page_numbers and page_at is None  # ours where they always go
    fcode, fversion = (code, version) if code_at is None else (None, None)
    slot_lines: dict = {"header": [], "footer": []}
    if page_at:
        size = page_at[1].size
        slot_lines[page_at[0]].append(_slot_line(page_at[1], lambda p: _page_numbers_run(p, size)))
    if code_at:
        code_size = code_at[1].size
        slot_lines[code_at[0]].append(
            _slot_line(code_at[1], lambda p: _run(p, form_code_label(code, version), size=code_size)))
    bands_pt: dict = {}
    if header_band:
        section.header_distance = Cm(max(0.0, min([header_band.distance_cm] if not slot_lines["header"] else
                                                   [top for top, *_rest in slot_lines["header"]])))
        section.top_margin = Cm(header_band.distance_cm + header_band.height_cm + BAND_GAP_CM)
        if not slot_lines["header"]:
            _band_paragraph(section.header.paragraphs[0], header_band)
        bands_pt["header"] = _band_box(header_band, header_band.distance_cm)
    if footer_band:
        line = NUMBERS_LINE_CM if (fcode or fversion or page_numbers) else 0.0
        section.footer_distance = Cm(footer_band.distance_cm)
        section.bottom_margin = Cm(footer_band.distance_cm + footer_band.height_cm + line + BAND_GAP_CM)
        top = PAGE_H_CM - footer_band.distance_cm - footer_band.height_cm - line
        y0, y1, x0, x1 = _band_box(footer_band, top + line)
        bands_pt["footer"] = (Cm(top).pt, y1, min(x0, Cm(SIDE_CM).pt) if line else x0,
                              max(x1, Cm(PAGE_W_CM - SIDE_CM).pt) if line else x1)
        if slot_lines["footer"]:
            if line:  # the one of ours that had no place on the band: on its line above it, as always
                slot_lines["footer"].append(
                    (top, top + line, ("left", 0.0), lambda p: _page_numbers_run(p, 7)) if page_numbers else
                    (top, top + line, ("right", 0.0), lambda p: _run(p, form_code_label(fcode, fversion), size=7)))
            section.footer_distance = Cm(max(0.0, PAGE_H_CM - max(bottom for _t, bottom, *_rest in slot_lines["footer"])))
    token = _STYLE.set(_Style(font=font, bar_fill=opts.bar_fill, ink=opts.ink, numbering=opts.numbering,
                              boxes=opts.boxes))
    try:
        if not header_band:
            header_block(doc, settings, logo_png, opts)
        elif slot_lines["header"]:
            overlay_band(section.header, header_band, header_band.distance_cm, slot_lines["header"])
        title_block(doc, spec)
        plan = layout or layout_mod.Layout()
        marks = _Marks()
        section0 = doc.sections[0]
        page_room = section0.page_height.pt - section0.top_margin.pt - section0.bottom_margin.pt
        _body(doc, spec, plan, marks, warnings, page_room, masculine=bool(settings.get("gender_note")),
              applicant_signature=opts.applicant_signature)
        if info is not None:
            info["units"] = marks.units
            info["titles"] = {si: sec["title"] for si, sec in enumerate(spec["sections"])}
            info["body_bottom"] = section0.page_height.pt - section0.bottom_margin.pt
            info["signers_spaced"] = marks.signers_spaced
            info["sections"] = _section_meta(spec)
            info["body_x"] = (section0.left_margin.pt, section0.page_width.pt - section0.right_margin.pt)
            info["body_w"] = section0.page_width.pt
            info["own_page"] = True
            if bands_pt:
                info["bands"] = bands_pt
        if footer_band and slot_lines["footer"]:
            overlay_band(doc.sections[0].footer, footer_band,
                         PAGE_H_CM - footer_band.distance_cm - footer_band.height_cm, slot_lines["footer"])
        elif footer_band:
            image_footer_block(doc.sections[0], footer_band, fcode, fversion, page_numbers)
        else:
            footer_block(doc.sections[0], settings, fcode, fversion, page_numbers=page_numbers)
    finally:
        _STYLE.reset(token)
    for part_root in [doc.element.body] + [s_.footer._element for s_ in doc.sections] + \
            [s_.header._element for s_ in doc.sections]:
        for par in part_root.iter(qn("w:p")):
            ppr = par.find(qn("w:pPr"))
            if ppr is None:
                ppr = OxmlElement("w:pPr")
                par.insert(0, ppr)
            _set(ppr, "w:bidi")
    props = doc.core_properties
    props.title = str(spec.get("title") or "")[:250]
    props.subject = (spec.get("form_code") or "")[:250]
    props.author = settings["org_name"]
    props.language = "he-IL"
    buf = io.BytesIO()
    doc.save(buf)
    return _pinned_times(buf.getvalue()), warnings


ZIP_TIME = (2026, 1, 1, 0, 0, 0)


def _pinned_times(data: bytes) -> bytes:
    """The same zip with every entry dated ZIP_TIME (python-docx dates them
    with the clock), so the same request gives the same bytes."""
    import zipfile

    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as zin, zipfile.ZipFile(out, "w") as zout:
        for info in zin.infolist():
            zi = zipfile.ZipInfo(info.filename, date_time=ZIP_TIME)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zout.writestr(zi, zin.read(info.filename))
    return out.getvalue()


def _template_style(tpl, geo, opts: _Options | None = None) -> _Style:
    """The body drawn in the template's text column, in the font its text is
    set in (no rFonts when that is what an unstyled paragraph inherits
    anyway) at sizes scaled to its text's size (10 pt draws as on our own
    page); the accent, numbering and section frames from the settings."""
    fonts = tpl.fonts
    opts = opts or _Options()
    return _Style(width_cm=round(geo.text_width_cm, 3), scale=min(max(fonts["size_pt"] / 10.0, 0.9), 1.2),
                  font=None if fonts["family"] == fonts["inherited_family"] else fonts["family"],
                  bar_fill=opts.bar_fill, ink=opts.ink, numbering=opts.numbering, boxes=opts.boxes)


def _fit_to_template(elements: list, snap_off: bool) -> None:
    """Every paragraph of the body right-to-left, at single line spacing and
    with no indent unless it sets its own: the template's default paragraph
    style (1.5 lines, a first-line indent, a document grid) would otherwise
    stretch the field grids."""
    for el in elements:
        for par in el.iter(qn("w:p")):
            ppr = par.find(qn("w:pPr"))
            if ppr is None:
                ppr = OxmlElement("w:pPr")
                par.insert(0, ppr)
            _set(ppr, "w:bidi")
            if snap_off:
                _set(ppr, "w:snapToGrid", **{"w:val": "0"})
            spacing = _set(ppr, "w:spacing")
            if spacing.get(qn("w:line")) is None:
                spacing.set(qn("w:line"), "240")
                spacing.set(qn("w:lineRule"), "auto")
            if ppr.find(qn("w:ind")) is None:
                _set(ppr, "w:ind", **{"w:left": "0", "w:right": "0", "w:firstLine": "0"})


def _build_in_template(spec: dict, template: bytes, layout: layout_mod.Layout | None, info: dict | None,
                       insert_at: str | None, warnings: list[str],
                       opts: _Options | None = None, parts: dict | None = None) -> tuple[bytes, list[str]]:
    from . import template as template_mod

    tpl = template_mod.load(template)
    warnings.extend(tpl.apply_roles((parts or {}).get("roles")))
    point = tpl.resolve(insert_at)
    if tpl.moved:
        warnings.append(f"insert_moved: {tpl.moved[0]} -> {tpl.moved[1]} (not inside a list)")
    geo = tpl.geometry(point.child)
    # header boxes over the body: the form starts below them (clear_header_boxes, first_page_room)
    clearance = tpl.header_clearance()
    sect = tpl.section_of(point.child)
    clear = next((c for sp, c in zip(tpl.sect_prs(), clearance) if sp is sect), None)
    body_top = max(geo.top_pt, clear[0]) if clear else geo.top_pt
    grid = tpl.section_of(point.child)
    grid = grid.find(qn("w:docGrid")) if grid is not None else None
    snap_off = grid is not None and grid.get(qn("w:type")) in ("lines", "linesAndChars", "snapToChars")
    roles = {b.role for b in tpl.blocks}
    # Approvals (sections with a signer) go after the template's own declaration
    # or signatures when that part comes at or after the body; else after the body.
    signers = tpl.signers_point(point) if any(sec.get("signer") for sec in spec["sections"]) else None
    # The signer spaces only where the body ends the document: the template's own content after it, or
    # approvals placed elsewhere, could move to another page, and only a second rendering would tell.
    gone = {i for key in ("remove_blocks", "header_blocks", "footer_blocks") for i in (parts or {}).get(key) or []}
    trailing = any(b.role != "empty" and b.id not in gone and (b.child > point.child if point.replace
                                                               else b.child >= point.child) for b in tpl.blocks)
    opts = opts or _Options()
    token = _STYLE.set(_template_style(tpl, geo, opts))
    try:
        doc = Document()
        title_block(doc, spec, default_title=None)
        titled = any(el.tag != qn("w:sectPr") for el in doc.element.body)  # a title, a subtitle, אל/מאת
        plan = layout or layout_mod.Layout()
        marks = _Marks(start=max(tpl.max_bookmark_id() + 1, 9000))
        split = _body(doc, spec, plan, marks, warnings, geo.height_pt - body_top - geo.bottom_pt,
                      own_declaration="declaration" in roles, own_signatures="signatures" in roles,
                      signers_apart=signers is not None, masculine=tpl.has_gender_note(),
                      applicant_signature=opts.applicant_signature, spaced_ok=signers is None and not trailing)
        elements = [el for el in doc.element.body if el.tag != qn("w:sectPr")]
        _fit_to_template(elements, snap_off)
        scale = _STYLE.get().scale
    finally:
        _STYLE.reset(token)
    # the form's first block with a mark, and how many of its lines come before it (its title, אל/מאת):
    # where the form starts is read from it in the render copy (keeps.form_start, template_parts)
    lead, anchor = next(((i, bm.get(qn("w:name"))) for i, el in enumerate(elements)
                         for bm in el.iter(qn("w:bookmarkStart"))
                         if (bm.get(qn("w:name")) or "").startswith(layout_mod.PREFIX)), (0, None))
    lead = lead if titled else 0  # with no lines of its own before them, a page break is no first line
    if plan.title_with_first and lead > 1 and _breaks_page(elements[lead - 1]):
        # the plan starts the form's first block on a new page: its own lines start that page with it, never
        # alone at the foot of the page before (0.5.3.17; decided from the first rendering: _title_with_first)
        elements.insert(0, elements.pop(lead - 1))
    if lead and not _breaks_page(elements[lead - 1]):
        # and they keep with it (in Word too); not where a page break follows them, which keeps nothing
        for el in elements[:lead]:
            if not _breaks_page(el):
                for par in (el.iter(qn("w:p")) if el.tag != qn("w:p") else (el,)):
                    ppr = par.find(qn("w:pPr"))
                    if ppr is None:
                        ppr = OxmlElement("w:pPr")
                        par.insert(0, ppr)
                    _set(ppr, "w:keepNext", **{"w:val": "1"})
    # the words of the form, and of the template's own headers and footers: a line of a footer that stands above
    # the bottom margin is told from the form's own by them (Ink.block_foot)
    form_words = set().union(*(_words(el) for el in elements))
    band_words = set().union(*(_words(tpl.pkg.xml(name)) for name in tpl.pkg.story_parts()
                               if name.startswith(("word/header", "word/footer"))))
    if spec.get("form_code") or spec.get("version_label"):
        warnings.append("form_code_not_placed: the template's own header and footer are kept as they are")
    groups = [(point, elements[:split])] + ([(signers, elements[split:])] if signers is not None else [])
    groups, markers = tpl.without_other_markers(groups)
    parts = parts or {}
    remove = list(parts.get("remove_blocks") or [])
    by_id = {b.id: b for b in tpl.blocks}
    # a block moved into a header whose boxes reach over the body: the header now clears them, so the
    # empty lines that cleared them on the first page go (the content starts under it, as on later pages)
    remove += template_mod.Template.padding_under_moved(
        tpl, parts.get("header_blocks") or [], point.child,
        {p.child for p, els in groups if p.replace and not els} | {by_id[i].child for i in remove if i in by_id})
    groups, moves, part_warnings = template_mod.part_options(tpl, groups, remove or None,
                                                             parts.get("header_blocks"), parts.get("footer_blocks"))
    warnings.extend(part_warnings)
    band_words |= set().union(*(_words(b.el) for b, _kind, _parts in moves))  # blocks moved into them: theirs too
    # a form starting on its section's first page, under that page's header boxes: room before it; and
    # before a block of the template that the blocks left out moved up under them
    # (a block moved into that header makes the header itself clear them)
    room, before = 0.0, {}
    if groups[0][1] and not any(kind == "header" and tpl.section_of(b.child) is sect for b, kind, _p in moves):
        before, room = tpl.first_page_room(point, {p.child for p, els in groups if p.replace and not els})
        at = {p.child: i for i, (p, _e) in enumerate(groups)}
        for child, pt in sorted(before.items()):
            block = next(b for b in tpl.blocks if b.child == child)
            if child in at:
                p_, els = groups[at[child]]
                groups[at[child]] = (p_, [template_mod.spacer_paragraph(pt)] + list(els))
            else:
                groups.append((template_mod.Point(f"{block.id}:before", child, False),
                               [template_mod.spacer_paragraph(pt)]))
            warnings.append(f"body_moved_below_header: page 1 ({block.id} starts {pt / 72 * 2.54:.1f} cm lower, "
                            f"the blocks above it left out)")
        if room > 0:
            groups[0] = (groups[0][0], [template_mod.spacer_paragraph(room)] + list(groups[0][1]))
            warnings.append(f"body_moved_below_header: page 1 (the form starts {room / 72 * 2.54:.1f} cm lower)")
    out, check = template_mod.insert_groups(tpl, groups, title=str(spec.get("title") or "") or None, moves=moves)
    check["markers_removed"] = markers
    if not check["ok"]:
        warnings.append("template_check_failed: " + "; ".join(check["problems"][:3]))
    sects = tpl.sect_prs()
    form_sections = {i for p, els in groups if els for i, sp in enumerate(sects) if sp is tpl.section_of(p.child)}
    out, cleared = template_mod.clear_header_boxes(out, form_sections)
    warnings.extend(cleared)
    if room or cleared or before:
        check["below_header"] = {"first_page_pt": round(room, 1), "headers": len(cleared),
                                 **({"blocks_pt": {f"b{next(b.index for b in tpl.blocks if b.child == c)}": round(pt, 1)
                                                   for c, pt in before.items()}} if before else {})}
    if info is not None:
        info["units"] = marks.units
        info["titles"] = {si: sec["title"] for si, sec in enumerate(spec["sections"])}
        info["body_bottom"] = geo.height_pt - geo.bottom_pt
        info["signers_spaced"] = marks.signers_spaced
        info["sections"] = _section_meta(spec)
        info["body_x"] = (geo.left_pt, geo.width_pt - geo.right_pt)
        info["body_w"] = geo.width_pt
        info["form_anchor"] = (anchor, lead) if anchor else None
        info["scale"] = scale  # the form's sizes in the template's (its blocks' estimates are at 1.0)
        info["band_words"] = (band_words - form_words, form_words)
        info["template"] = {"insert_at": point.id, "signers_at": signers.id if signers is not None else None,
                            "check": check}
    return out, warnings


def _render(spec: dict, template: bytes | None, assets: dict | None, plan: layout_mod.Layout | None = None,
            insert_at: str | None = None, parts: dict | None = None, keeps: set[int] | None = None):
    info: dict = {}
    docx, warnings = build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info, insert_at=insert_at,
                                parts=parts)
    t0 = time.time()
    rendered = docx
    if template:
        from . import symbols

        # symbols LibreOffice cannot draw (Wingdings 2...): mapped or left out, never a box
        rendered = symbols.render_copy(docx)
        warnings += symbols.report(docx, dropped_only=True)
        from . import keeps as keeps_mod

        # the template's runs a page break must not split, marked (and on the keeping pass kept) in the copy only
        info["keep_runs"] = keeps_mod.runs_of(docx)
        rendered = keeps_mod.mark(rendered, keeps)
        # of those marks: the form's first line's (below the empty lines that clear a header's boxes), and the
        # template's own blocks' (parts and sections never reach into one)
        try:
            info["form_start"], info["template_marks"] = keeps_mod.form_marks(
                docx, info.get("units") or [], *(info.get("form_anchor") or (None, 0)))
            info["template_content"] = keeps_mod.content(docx, info["template_marks"])
        except Exception:  # noqa: BLE001 - frames only: without them a run starts at the form's first block
            info["form_start"], info["template_marks"], info["template_content"] = None, [], []
    info["layout"] = plan  # what this rendering was built with: a keeping pass builds the very same DOCX
    pdf = office.convert(rendered, "docx", "pdf", pdfua=True, destinations=True)
    return docx, warnings, pdf, info, time.time() - t0


def generate(spec: dict, template: bytes | None = None, assets: dict | None = None,
             with_pdf: bool = True, previews: bool = True, insert_at: str | None = None,
             parts: dict | None = None) -> dict:
    """DOCX, tagged PDF and page images. A section the first rendering split
    over two pages gets one re-rendering with page breaks (layout.py), when
    the first one was quick and there is surely time for a second. When
    those breaks push the closing block (the declaration and the signature
    rows) over two pages, it gets one more, starting on a new page. Each
    further applicant signer's role has a space above it from the first
    rendering; one where that may have cost a page is done again with the
    rows flush (layout.signer_gap_kept)."""
    if not (with_pdf and office.soffice_available()):
        info: dict = {}
        docx, warnings = build_docx(copy.deepcopy(spec), template, assets, info=info, insert_at=insert_at,
                                    parts=parts)
        if with_pdf:
            warnings.append("pdf_unavailable: LibreOffice is not installed here")
        result = {"_docx": docx, "warnings": warnings, "page_count": None, "previews": []}
        if "template" in info:
            result["template"] = info["template"]
        return result
    # The space above each further applicant signer's role goes in from the first rendering and stays
    # wherever it costs nothing (layout.signer_gap_kept); a rendering where it may have cost a page is
    # done again with the rows flush, before anything is planned from it.
    docx, warnings, pdf, info, took = _render(spec, template, assets, layout_mod.Layout(signer_gap=True),
                                              insert_at=insert_at, parts=parts)
    pos = layout_mod.positions(pdf)
    spaced = True
    if info.get("signers_spaced") and not layout_mod.signer_gap_kept(info["units"], pos, _page_count(pdf) - 1):
        flush = _flush_signers(spec, template, assets, None, insert_at, parts, took)
        if flush is not None:
            docx, warnings, pdf, info, took = flush
            pos, spaced = layout_mod.positions(pdf), False
    plan = layout_mod.plan(info["units"], pos, info["body_bottom"])
    if plan is not None and template:
        plan.title_with_first = _title_with_first(info, pos, plan)
    layout_pass = False
    if plan is not None:
        plan.signer_gap = spaced
        left = office.DEADLINE - time.time() if office.DEADLINE else None
        if took <= LAYOUT_PASS_MAX_S and (left is None or left > 2 * took + 5):
            docx, warnings, pdf, info, took = _render(spec, template, assets, plan, insert_at=insert_at, parts=parts)
            pos = layout_mod.positions(pdf)
            layout_pass = True
            docx, warnings, pdf, info, took, pos = _settle_signers(spec, template, assets, plan, insert_at, parts,
                                                                  (docx, warnings, pdf, info, took), pos)
            again = layout_mod.plan(info["units"], pos, info["body_bottom"]) \
                if not plan.decl_break or plan.title_with_first else None
            # in a template, the form's title moved to the page of its first section may push a later section
            # over a page: that one starts a page too, as the plan starts any (0.5.3.17); nothing else re-plans
            pushed = again.break_before - plan.break_before if again is not None and plan.title_with_first else set()
            decl = again is not None and again.decl_break and not plan.decl_break
            left = office.DEADLINE - time.time() if office.DEADLINE else None
            if (pushed or decl) and took <= LAYOUT_PASS_MAX_S and (left is None or left > 2 * took + 5):
                plan.break_before |= pushed
                plan.decl_break = plan.decl_break or decl  # the breaks above moved the signers apart: they
                # start a page together
                docx, warnings, pdf, info, took = _render(spec, template, assets, plan, insert_at=insert_at,
                                                          parts=parts)
                pos = layout_mod.positions(pdf)
                docx, warnings, pdf, info, took, pos = _settle_signers(spec, template, assets, plan, insert_at,
                                                                      parts, (docx, warnings, pdf, info, took), pos)
        else:
            warnings.append("layout_pass_skipped: no time left for the page-break pass")
            plan = None
    if template:
        docx, warnings, pdf, info, took, pos = _keep_runs(spec, template, assets, plan, insert_at, parts,
                                                          (docx, warnings, pdf, info, took), pos)
    warnings += layout_mod.splits(info["units"], pos, plan, info["titles"])
    from ..pdf import tagfix

    # PDF/UA 7.2-43: the column spans LibreOffice tags an uneven grid with, made to add up (tags only)
    pdf, _fixed = tagfix.fix_table_spans(pdf)
    result: dict = {"_docx": docx, "_pdf": pdf, "warnings": warnings, "page_count": None, "previews": [],
                    "layout_pass": layout_pass}
    if "template" in info:
        result["template"] = info["template"]
    if info.get("own_page"):
        result["parts"] = preview_parts(pdf, info["units"], pos, info["body_bottom"], info.get("bands"))
    elif "template" in info:
        try:
            result["parts"] = template_parts(pdf, info, pos)
        except Exception as exc:  # noqa: BLE001 - the frames help a preview; they are never worth the form itself
            warnings.append(f"parts_unavailable: {type(exc).__name__}: {exc}"[:200])
    try:
        result["sections"] = section_boxes(pdf, info, pos, result.get("parts"))
    except Exception as exc:  # noqa: BLE001 - the boxes help a preview; they are never worth the form itself
        result["sections"] = section_entries(info)
        warnings.append(f"sections_unavailable: {type(exc).__name__}: {exc}"[:200])
    from ..pdf.inspect import is_tagged, open_pdf

    d = open_pdf(pdf)
    try:
        result["page_count"] = d.page_count
        result["tagged"] = is_tagged(d)
        if previews:
            for page in d:
                pix = page.get_pixmap(dpi=80, alpha=False)
                result["previews"].append({"page": page.number + 1, "width": pix.width,
                                           "height": pix.height, "png": pix.tobytes("png")})
    finally:
        d.close()
    return result


_PART_OF = {"bar": "body", "cbar": "body", "group": "body", "text": "body", "sigrow": "body", "decl": "declaration",
            "sig": "signatures"}
PAGE_TOP_PT, PAGE_SIDE_PT = Cm(1.2).pt, Cm(1.5).pt


def _title_with_first(info: dict, pos: dict, plan: layout_mod.Layout) -> bool:
    """In a template, whether the plan's page break before the form's first block goes before the form's own
    lines (its title, subtitle, אל/מאת) instead (0.5.3.17), so they start the new page with the block they
    head rather than stay alone at the foot of the page before (18-technion, 21-huji, 22-biu). Only when, on
    the first rendering, a block of the template's own with something to see (text, a table, a picture:
    keeps.content; never an empty line nor the engine's line that clears a header's boxes) stands above them on
    their page, so the page they leave keeps it; and only when the block still fits a fresh page with those
    lines above it, by the plan's own test, so it is never split for them. `pos` is the first rendering's."""
    units = info.get("units") or []
    lead = (info.get("form_anchor") or (None, 0))[1]
    start = pos.get(info.get("form_start") or "")
    if "template" not in info or not lead or not units or start is None:
        return False
    first = units[0]
    if first.kind == "bar" and first.section in plan.break_before:
        blocks = layout_mod._sections(units).get(first.section, [])
    elif first.kind in ("decl", "sig") and plan.decl_break:
        blocks = [u for u in units if u.kind in ("decl", "sig")]
    else:
        return False
    pages = sorted({pos[u.name][0] for u in blocks if u.name in pos})
    if len(pages) < 2:
        return False
    page, y = start
    heights, tops = layout_mod._heights(units, pos), layout_mod._page_tops(units, pos)
    need = sum(heights[u.name] for u in blocks)
    room = info["body_bottom"] - min(tops.get(p, info["body_bottom"]) for p in pages[1:])
    own = pos[first.name][1] - y if first.name in pos and pos[first.name][0] == page else 30.0 * lead
    if need + own + layout_mod.SAFETY_PT > room:
        return False
    return any(at[0] == page and at[1] < y - 1 for name in info.get("template_content") or ()
               if (at := pos.get(name)) is not None)


def _flush_signers(spec: dict, template: bytes | None, assets: dict | None, plan: layout_mod.Layout | None,
                   insert_at: str | None, parts: dict | None, took: float):
    """The same rendering with the signature rows flush (no space above a
    further signer's role), when there is surely time for it. None when
    there is not, or when it fails: the spaced one stands."""
    left = office.DEADLINE - time.time() if office.DEADLINE else None
    if took > LAYOUT_PASS_MAX_S or (left is not None and left <= 2 * took + 5):
        return None
    try:
        return _render(spec, template, assets, replace(plan, signer_gap=False) if plan is not None else None,
                       insert_at=insert_at, parts=parts)
    except EngineError:
        return None


def _settle_signers(spec, template, assets, plan: layout_mod.Layout, insert_at, parts, rendered: tuple, pos: dict):
    """A planned rendering with the spaces kept where they cost nothing,
    else done again flush (`plan.signer_gap` then off for what follows)."""
    if not (plan.signer_gap and rendered[3].get("signers_spaced")) or \
            layout_mod.signer_gap_kept(rendered[3]["units"], pos, _page_count(rendered[2]) - 1):
        return (*rendered, pos)
    flush = _flush_signers(spec, template, assets, plan, insert_at, parts, rendered[4])
    if flush is None:
        return (*rendered, pos)
    plan.signer_gap = False
    return (*flush, layout_mod.positions(flush[2]))


def _section_meta(spec: dict) -> dict:
    """What `sections` says of each spec section, by its slot in the spec."""
    return {"slots": spec.get("section_slots", len(spec["sections"])),
            "by_slot": {sec.get("slot", i): {"id": sec.get("id"), "n": sec.get("n"), "title": sec["title"], "index": i}
                        for i, sec in enumerate(spec["sections"])}}


SECTION_KINDS = ("bar", "cbar", "group", "text", "sigrow")
_WORD = re.compile(r"[\u05D0-\u05EA]{2,}|[\u0621-\u064A]{2,}|[A-Za-z]{2,}|\d{2,}")


def _words(el) -> set[str]:
    """The words (Hebrew, Arabic, Latin, numbers; two characters or more) of an element's text."""
    return set(_WORD.findall(" ".join(t.text or "" for t in el.iter(qn("w:t")))))

BLOCK_GAP_PT = 12.0  # beyond a block's own height: wider than its own leading, narrower than an empty line


def section_entries(info: dict) -> list[dict]:
    """One entry per spec section, in spec order, every one with `boxes: []` (where none could be read)."""
    meta = info.get("sections") or {"slots": 0, "by_slot": {}}
    out = [{"id": None, "n": None, "title": "", "boxes": []} for _ in range(meta["slots"])]
    for slot, m in meta["by_slot"].items():
        if 0 <= slot < len(out):
            out[slot] = {"id": m["id"], "n": m["n"], "title": m["title"], "boxes": []}
    return out


class _Ink:
    """What a rendered PDF draws, page by page (read once): its drawings' boxes and its text lines, and
    where a block really starts."""

    def __init__(self, doc) -> None:
        self.doc, self._shapes, self._lines, self._texts, self._dirs = doc, {}, {}, {}, {}

    def drawn(self, page: int) -> list:
        import pymupdf

        if page not in self._shapes:
            try:
                self._shapes[page] = [pymupdf.Rect(d["rect"]) for d in self.doc[page].get_drawings() if d.get("rect")]
            except Exception:  # noqa: BLE001 - a page whose drawings cannot be read: its text only
                self._shapes[page] = []
        return self._shapes[page]

    def lines(self, page: int) -> list:
        if page not in self._lines:
            found = [(ln["bbox"], "".join(sp["text"] for sp in ln["spans"]), tuple(ln.get("dir", (1.0, 0.0))))
                     for b in self.doc[page].get_text("dict")["blocks"]
                     for ln in b.get("lines", []) if any(sp["text"].strip() for sp in ln["spans"])]
            self._lines[page] = [bbox for bbox, _t, _d in found]
            self._texts[page] = [text for _b, text, _d in found]
            self._dirs[page] = [d for _b, _t, d in found]
        return self._lines[page]

    def top_of(self, page: int, y: float) -> float:
        """A block's top: its bookmark sits on its first line, inside its bar's fill or its table's first row."""
        return min([y - 1.0] + [r.y0 for r in self.drawn(page) if r.y0 - 0.5 <= y <= r.y1 + 0.5
                                and r.height < 60 and r.y0 >= y - 30])

    def foot(self, page: int, y: float, limit: float) -> float | None:
        """The foot of what is drawn from a block's bookmark down to `limit`, where it ends the page (a table's
        borders start a little above its first line's bookmark; never a page frame); None where nothing is."""
        tall = 0.8 * self.doc[page].rect.height
        foot = [b[3] for b in self.lines(page) if b[1] >= y - 2 and b[3] <= limit] + \
               [r.y1 for r in self.drawn(page) if r.y0 >= y - 6 and r.y1 > y and r.y1 <= limit and r.height < tall]
        return max(foot) + 1.0 if foot else None

    def band_top(self, page: int, y: float, limit: float, words: tuple[set, set],
                 column: tuple[float, float] | None = None) -> float | None:
        """The top of the first line below `y` that is the template's own header or footer: more of its words
        are of those parts than of the form (so never a line of the form's). Only a line across the text
        column counts: never a watermark or a strip set sideways, nor a note beside the column."""
        band, form = words
        if not band:
            return None
        lines = self.lines(page)
        for b, text, d in sorted(zip(lines, self._texts[page], self._dirs[page]), key=lambda btd: btd[0][1]):
            if b[1] < y + 2 or b[3] > limit + 20 or abs(d[0] - 1.0) > 1e-3 or abs(d[1]) > 1e-3:
                continue
            if column is not None and (b[2] <= column[0] or b[0] >= column[1]):
                continue
            found = set(_WORD.findall(text))
            if found and len(found & band) * 2 > len(found) and len(found & band) > len(found & form):
                return b[1]
        return None

    def block_foot(self, page: int, y: float, limit: float, own: float = 0.0,
                   words: tuple[set, set] | None = None, column: tuple[float, float] | None = None) -> float | None:
        """In a template, the foot of the block a bookmark starts where it ends the page: what is drawn from the
        bookmark down through the block's own height (`own`, its estimate: an open field's row has only its
        label at its top and its line at its foot, a signature row its role, then its line a row lower), and
        on from there with no gap as wide as an empty line (a table's rows and borders, a paragraph's lines).
        Never what lies beyond such a gap: a template's footer may stand well above its bottom margin (an
        address block 2 cm under the form's last row), and never a line of that footer (`words`: the
        template's header and footer words, and the form's) however close it stands; None where nothing is."""
        band = self.band_top(page, y, limit, words, column) if words else None
        limit = min(limit, band - 1.0) if band is not None else limit
        tall = 0.8 * self.doc[page].rect.height
        items = sorted([(b[1], b[3]) for b in self.lines(page) if b[1] >= y - 2 and b[3] <= limit] +
                       [(r.y0, r.y1) for r in self.drawn(page)
                        if r.y0 >= y - 6 and r.y1 > y and r.y1 <= limit and r.height < tall])
        bottom = None
        for top, foot in items:
            if top > max(y if bottom is None else bottom, y + own) + BLOCK_GAP_PT:
                break
            bottom = foot if bottom is None else max(bottom, foot)
        return bottom + 1.0 if bottom is not None else None


def section_boxes(pdf: bytes, info: dict, pos: dict, parts: list[dict] | None = None) -> list[dict]:
    """Where each section of the spec landed (0.5.3.15), for lighting it on the page images: one entry per
    spec section, in spec order (one the engine could not draw keeps its slot), {id, n, title, boxes}.
    `boxes` are [{page, x, y, w, h}], fractions of the page from its top-left, sorted by page, at most one a
    page (a section continued under "(המשך)" has one on each of its pages). Every box has the same width:
    the text column, widened to any bar or table drawn past it. On a page a box runs from the top of the
    section's first block there (its gray bar's fill included) to the top of the next block, or to the foot
    of its last line when it ends the page. Boxes never overlap each other, nor the declaration and
    signature parts: they may touch. A section the PDF gives no position for has boxes []."""
    import pymupdf

    meta = info.get("sections") or {"slots": 0, "by_slot": {}}
    out = section_entries(info)
    placed = [(u, pos[u.name]) for u in info.get("units") or [] if u.name in pos]
    if not placed or not out:
        return out
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    try:
        ink = _Ink(doc)
        drawn, top_of = ink.drawn, ink.top_of
        bottom_limit = info["body_bottom"] + 2
        walls = _walls(info, pos) if "template" in info else {}
        runs: dict[int, list[list[float]]] = {}  # section index -> [[page, top, bottom]]
        for i, (u, (page, y)) in enumerate(placed):
            if u.section is None or u.kind not in SECTION_KINDS:
                continue
            nxt = placed[i + 1] if i + 1 < len(placed) else None
            if nxt is not None and nxt[1][0] == page:
                bottom = top_of(page, nxt[1][1])
            else:  # the section ends the page (or the body): the foot of what is drawn below it (in a
                # template, of its own block only: the template's footer may stand above its bottom margin)
                foot = ink.block_foot(page, y, bottom_limit, u.est * info.get("scale", 1.0), info.get("band_words"),
                                      _column(info, doc[page].rect)) if "template" in info else ink.foot(page, y, bottom_limit)
                bottom = foot if foot is not None else y + u.est
            wall = min((w for w in walls.get(page, ()) if w > y + 1.0), default=None)
            if wall is not None:  # in a template, never into its own block below (were a mark of the form lost)
                bottom = min(bottom, top_of(page, wall))
            top = top_of(page, y)
            mine = runs.setdefault(u.section, [])
            if mine and mine[-1][0] == page:
                mine[-1][1], mine[-1][2] = min(mine[-1][1], top), max(mine[-1][2], bottom)
            else:
                mine.append([page, top, bottom])
        # no overlaps: a box ends where the next one starts, and gives way to the declaration and signatures
        by_page: dict[int, list[list[float]]] = {}
        for run in (r for rs in runs.values() for r in rs):
            by_page.setdefault(int(run[0]), []).append(run)
        for page, rs in by_page.items():
            rs.sort(key=lambda r: r[1])
            for a, b in zip(rs, rs[1:]):
                a[2] = min(a[2], b[1])
            height = doc[page].rect.height
            for part in parts or []:
                if part.get("kind") not in ("declaration", "signatures") or part.get("page") != page + 1:
                    continue
                p0, p1 = part["box"]["y"] * height, (part["box"]["y"] + part["box"]["h"]) * height
                for r in rs:
                    if r[1] < p1 and p0 < r[2]:
                        if p0 >= r[1]:
                            r[2] = min(r[2], p0)
                        else:
                            r[1] = max(r[1], p1)
        # one steady width per page size: the column, widened to whatever is drawn past it beside a section
        # (a landscape page of a template never widens the portrait pages' boxes)
        widths: dict[int, list[float]] = {}
        for page, rs in by_page.items():
            rect = doc[page].rect
            key = round(rect.width)
            if key not in widths:
                column = info.get("body_x") if abs(rect.width - info.get("body_w", rect.width)) < 1 else None
                widths[key] = list(column or (PAGE_SIDE_PT, rect.width - PAGE_SIDE_PT))
            for r in drawn(page):
                if any(r.y0 >= run[1] - 1 and r.y1 <= run[2] + 1 for run in rs) and r.width < rect.width:
                    widths[key] = [min(widths[key][0], r.x0), max(widths[key][1], r.x1)]
        slot_of = {m["index"]: slot for slot, m in meta["by_slot"].items()}
        for si, rs in runs.items():
            slot = slot_of.get(si)
            if slot is None or not 0 <= slot < len(out):
                continue
            boxes = []
            for page, top, bottom in sorted(rs):
                rect = doc[int(page)].rect
                x0, x1 = widths[round(rect.width)]
                left, right = max(0.0, x0), min(rect.width, x1)
                top, bottom = max(0.0, top), min(rect.height, bottom)
                if bottom - top < 2 or right <= left:
                    continue
                # each edge rounded, the size from the rounded edges: boxes that touch still touch exactly
                x, x_end = round(left / rect.width, 4), round(right / rect.width, 4)
                y, y_end = round(top / rect.height, 4), round(bottom / rect.height, 4)
                boxes.append({"page": int(page) + 1, "x": x, "y": y, "w": round(x_end - x, 4), "h": round(y_end - y, 4)})
            out[slot]["boxes"] = boxes
        return out
    finally:
        doc.close()


def _keep_runs(spec, template, assets, plan, insert_at, parts, rendered: tuple, pos: dict):
    """A template's short list with its lead-in, or its memo's head lines, that a page break split (keeps.py):
    one more rendering with them kept together in the copy LibreOffice renders, when there is surely time
    for it. It stands only when it has as many pages, every block outside those runs is on the page it was
    on, and each run is now on one page; otherwise, or when it fails, the rendering before it stands."""
    from . import keeps as keeps_mod

    info, took = rendered[3], rendered[4]

    def pages(run, where):
        return {where[keeps_mod.mark_name(c)][0] for c in run if keeps_mod.mark_name(c) in where}

    split = [run for run in info.get("keep_runs") or [] if len(pages(run, pos)) > 1]
    left = office.DEADLINE - time.time() if office.DEADLINE else None
    if not split or took > LAYOUT_PASS_MAX_S or (left is not None and left <= 2 * took + 5):
        return (*rendered, pos)
    try:
        # the standing rendering's own layout (its signer spaces too): only the render copy may differ
        kept = _render(spec, template, assets, info.get("layout"), insert_at=insert_at, parts=parts,
                       keeps={c for run in split for c in run[:-1]})
    except EngineError:
        return (*rendered, pos)
    kpos = layout_mod.positions(kept[2])
    inside = {keeps_mod.mark_name(c) for run in split for c in run}
    if _page_count(kept[2]) == _page_count(rendered[2]) and \
            all(name in kpos and kpos[name][0] == page for name, (page, _y) in pos.items() if name not in inside) and \
            all(len(pages(run, kpos)) == 1 for run in split):
        return (*kept, kpos)
    return (*rendered, pos)


def _column(info: dict, rect) -> tuple[float, float] | None:
    """The template's text column on a page of its width (a landscape page has none of it)."""
    return info.get("body_x") if abs(rect.width - info.get("body_w", rect.width)) < 1 else None


def _walls(info: dict, pos: dict) -> dict[int, list[float]]:
    """Where the template's own body blocks start, by page (their marks in the rendering: keeps.form_marks)."""
    walls: dict[int, list[float]] = {}
    for name in info.get("template_marks") or ():
        if name in pos:
            walls.setdefault(pos[name][0], []).append(pos[name][1])
    return walls


def _page_count(pdf: bytes) -> int:
    import pymupdf

    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        return doc.page_count


def template_parts(pdf: bytes, info: dict, pos: dict) -> list[dict]:
    """Where the form itself landed in a customer's Word template (0.5.3.16), for a sample that frames it: its
    body (its title, אל/מאת and sections; the approvals placed after the template's own part are a run of
    their own there, one for all of them on a page), and its declaration and signature rows when it draws
    them, as `preview_parts` gives them on our own page: {kind, page, box: {x, y, w, h}}, one a run of a part
    on a page, sorted by page and height, never overlapping. Nothing of the template's own: a run starts at the
    form's first line (never the empty lines before it that clear a header's boxes) or where its block starts.
    A block ends where the form's next placed block starts (an approval's end mark bounds its rows, and the
    next approval follows it in the same run); the form's end mark closes the run, the template's content
    may follow it. A block that ends a page, or whose end mark was lost, ends at the foot of its own block
    (Ink.block_foot: never a line of the template's own header or footer). No run passes the template's next
    body block (its mark in the rendering)."""
    import pymupdf

    # every unit in order, its position or None (a mark the PDF lost still ends what comes before it)
    seq: list = [(u, pos.get(u.name)) for u in info.get("units") or []]
    first = next((at for _u, at in seq if at is not None), None)
    start = pos.get(info.get("form_start") or "")
    if first is not None and start is not None and (info.get("form_anchor") or (None, 0))[1] and start < first:
        seq.insert(0, (None, start))  # the form's lines before its first marked block: title, אל/מאת
    if first is None:
        return []
    walls = _walls(info, pos)
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    try:
        ink = _Ink(doc)
        limit = info["body_bottom"] + 2
        runs: list[list] = []  # [kind, page, top, bottom]
        growing = False  # the last run takes the next block of its kind on its page (no end mark between)
        for i, (u, at) in enumerate(seq):
            kind = "body" if u is None else _PART_OF.get(u.kind)
            if kind is None or at is None:  # an end mark bounds the block before it; the form's own closes its
                # run (the template's content may follow it), an approval's does not (the next one follows it)
                growing = growing and (u is None or u.kind != "end")
                continue
            page, y = at
            nxt = seq[i + 1][1] if i + 1 < len(seq) else None
            if nxt is None:  # its next mark was lost: the next one placed, unless the form's end comes first
                for u2, at2 in seq[i + 2:] if i + 1 < len(seq) and seq[i + 1][0].kind != "end" else ():
                    if at2 is not None:
                        nxt = at2
                        break
                    if u2.kind == "end":  # a lost end: the template's content may follow it
                        break
            if nxt is not None and nxt[0] == page:
                bottom = ink.top_of(page, nxt[1])
            else:  # it ends the page (or the form's end mark was lost): the foot of its own block
                foot = ink.block_foot(page, y, limit, u.est * info.get("scale", 1.0) if u is not None else 0.0,
                                      info.get("band_words"), _column(info, doc[page].rect))
                bottom = foot if foot is not None else y + (u.est if u is not None else 14.0)
            wall = min((w for w in walls.get(page, ()) if w > y + 1.0), default=None)
            if wall is not None:  # never into the template's own block below it
                bottom = min(bottom, ink.top_of(page, wall))
            top = y - 1.0 if u is None else ink.top_of(page, y)
            if growing and runs[-1][0] == kind and runs[-1][1] == page:
                runs[-1][3] = max(runs[-1][3], bottom)
            else:
                runs.append([kind, page, top, bottom])
            growing = True
        out = []
        for kind, page, y0, y1 in runs:
            rect = doc[page].rect
            x0, x1 = _column(info, rect) or (PAGE_SIDE_PT, rect.width - PAGE_SIDE_PT)
            x0, x1 = max(0.0, x0), min(rect.width, x1)
            y0, y1 = max(0.0, y0), min(rect.height, y1)
            if y1 - y0 < 2 or x1 <= x0:
                continue
            # each edge rounded, the size from the rounded edges: runs that touch still touch exactly
            x, x_end = round(x0 / rect.width, 4), round(x1 / rect.width, 4)
            y, y_end = round(y0 / rect.height, 4), round(y1 / rect.height, 4)
            out.append({"kind": kind, "page": page + 1,
                        "box": {"x": x, "y": y, "w": round(x_end - x, 4), "h": round(y_end - y, 4)}})
        out.sort(key=lambda p: (p["page"], p["box"]["y"]))
        return out
    finally:
        doc.close()


def preview_parts(pdf: bytes, units: list, pos: dict, body_bottom: float, bands: dict | None = None) -> list[dict]:
    """Where each part of a form on our own page landed: header (page 1),
    body (the title and the sections), declaration, signatures (the
    applicant's rows) and footer, as {x, y, w, h} fractions from the
    top-left; one box per run of a part on a page (the approvals after the
    signatures are a second body box). Read from the layout marks and the
    rendered text, so the DOCX carries nothing extra."""
    import pymupdf

    doc = pymupdf.open(stream=pdf, filetype="pdf")
    try:
        lines = []
        for page in doc:
            found = []
            for block in page.get_text("dict")["blocks"]:
                for line in block.get("lines", []):
                    if any(s["text"].strip() for s in line["spans"]):
                        found.append((line["bbox"], max(s["size"] for s in line["spans"])))
            lines.append(found)
        ink = _Ink(doc)
        placed = [(u, pos[u.name]) for u in units if u.name in pos]
        runs: list[list] = []  # [kind, page, y0, y1]
        for i, (u, (page, y)) in enumerate(placed):
            kind = _PART_OF.get(u.kind)
            # a run ends where the next block starts, its bar's fill or its table's top included (0.5.3.15)
            nxt = next((ink.top_of(pp, py) for _u, (pp, py) in placed[i + 1:i + 2] if pp == page), None)
            if nxt is None:
                below = [b[3] for b, _s in lines[page] if b[1] >= y - 2 and b[3] <= body_bottom + 2]
                nxt = max(below) + 2 if below else y + u.est
            if kind is None:
                continue
            if runs and runs[-1][0] == kind and runs[-1][1] == page:
                runs[-1][3] = max(runs[-1][3], nxt)
            else:
                runs.append([kind, page, ink.top_of(page, y), nxt])
        first_y = placed[0][1][1] if placed and placed[0][1][0] == 0 else None
        title = next((b for b, size in (lines[0] if lines else []) if 14.6 <= size <= 15.6
                      and (first_y is None or b[1] < first_y)), None)
        bands = bands or {}
        start = ink.top_of(0, first_y) if first_y is not None else None  # where the first block really starts
        top = title[1] - 2 if title is not None else start
        if top is not None:
            if top - PAGE_TOP_PT > 8 and "header" not in bands:
                runs.insert(0, ["header", 0, PAGE_TOP_PT, top - 2])
            if title is not None:
                body = next((r for r in runs if r[0] == "body" and r[1] == 0), None)
                if body is not None and body is runs[1 if runs[0][0] == "header" else 0]:
                    body[2] = top
                else:
                    runs.insert(1 if runs and runs[0][0] == "header" else 0,
                                ["body", 0, top, start if start is not None else top + 20])
        for page, found in enumerate(lines):
            foot = [b for b, _s in found if b[1] >= body_bottom - 1]
            if foot and "footer" not in bands:
                runs.append(["footer", page, min(b[1] for b in foot) - 1, max(b[3] for b in foot) + 1])
        spans = {}
        for kind, box in bands.items():  # a band from a file: on every page
            for page in range(len(lines)):
                runs.append([kind, page, box[0], box[1]])
                spans[(kind, page)] = (box[2], box[3])
        out = []
        for kind, page, y0, y1 in runs:
            rect = doc[page].rect
            if y1 - y0 < 2:
                continue
            x0, x1 = spans.get((kind, page), (PAGE_SIDE_PT, rect.width - PAGE_SIDE_PT))
            y0, y1 = max(0.0, y0), min(rect.height, y1)
            # each edge rounded, the size from the rounded edges: runs that touch still touch exactly
            x, x_end = round(x0 / rect.width, 4), round(x1 / rect.width, 4)
            y, y_end = round(y0 / rect.height, 4), round(y1 / rect.height, 4)
            out.append({"kind": kind, "page": page + 1,
                        "box": {"x": x, "y": y, "w": round(x_end - x, 4), "h": round(y_end - y, 4)}})
        out.sort(key=lambda p: (p["page"], p["box"]["y"]))
        return out
    finally:
        doc.close()


_ = (WD_ALIGN_PARAGRAPH,)
