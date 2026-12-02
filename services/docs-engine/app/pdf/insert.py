"""insert_line for PDF: one new line on the last page that has room for it
(the last page first, then each page before it), next to the footer (form
code, gender note) or in its bottom margin or a free gap, in the footer's
own embedded font and size, only where the page is truly empty, and tagged
as a new paragraph when the PDF is tagged."""

from __future__ import annotations

import re
import statistics

import pymupdf

from ..health import FORM_CODE, VERSION_LABEL
from . import bidiutil
from . import content as cs
from . import editor as ed
from . import fallback
from . import fonts as fl
from .textmodel import PageModel, Segment, SPACE_CHARS
from .visibility import Coverage


class InsertError(Exception):
    def __init__(self, reason: str, reason_he: str, code: str = "insert_no_font"):
        super().__init__(reason)
        self.reason = reason
        self.reason_he = reason_he
        self.code = code


def _font_order(fonts: fl.PageFonts, page: pymupdf.Page, anchor: Segment, text: str = "") -> list[fl.FontInfo]:
    """Fonts to draw the new line with, best first: the one covering most of
    its letters, regular before bold, Arial before others, the neighbour's
    own font winning ties. Mixing is kept to what a subset lacks."""
    infos: list[fl.FontInfo] = []
    seen: set[int] = set()
    for xref, resource, base in fonts.entries:
        info = fonts.load(xref, resource, base)
        if info is not None and info.xref not in seen and not _styled(info.family):
            seen.add(info.xref)
            infos.append(info)
    letters = [c for c in text if c != " "]
    own = anchor.chars[0].span.font.split("+", 1)[-1]

    def key(info: fl.FontInfo):
        name = info.family.lower()
        covered = sum(1 for c in letters if info.from_unicode.get(c) is not None)
        bold = "bold" in name or name.endswith(",b")
        return (-covered, bold, not name.startswith("arial"), info.family != own, name)

    return sorted(infos, key=key)


def _styled(family: str) -> bool:
    """Bold or italic: the new line is always set in a regular weight."""
    n = family.lower().replace(" ", "")
    return any(k in n for k in ("bold", "black", "heavy", "italic", "oblique")) or n.endswith((",b", ",i", ",bi"))


def _runs(order: list[fl.FontInfo], visual: str, size: float):
    """Per character, the first font that has it; spaces are advanced over.
    Returns [(font, [(char, code, advance)])] runs, or raises."""
    runs: list[tuple[fl.FontInfo | None, list]] = []
    for ch in visual:
        if ch == " ":
            font = runs[-1][0] if runs else None
            code = font.from_unicode.get(" ") if font else None
            adv = font.advance(code) * size / 1000.0 if (font and code is not None) else 0.278 * size
            if runs:
                runs[-1][1].append((ch, code, adv))
            else:
                runs.append((None, [(ch, None, adv)]))
            continue
        font = next((f for f in order if f.from_unicode.get(ch) is not None), None)
        if font is None:
            raise InsertError(f"no embedded font has {ch!r}", "אין במסמך גופן מוטמע עם כל האותיות של השורה החדשה",
                              "insert_no_font")
        code = font.from_unicode[ch]
        adv = font.advance(code) * size / 1000.0
        if runs and runs[-1][0] is font:
            runs[-1][1].append((ch, code, adv))
        elif runs and runs[-1][0] is None:
            runs[-1] = (font, runs[-1][1] + [(ch, code, adv)])
        else:
            runs.append((font, [(ch, code, adv)]))
    return runs


# Placement (README, "insert_line"): the first of these slots that is truly
# empty. Every slot keeps CLEARANCE points from anything drawn and stays
# EDGE from the page edges; the line takes the neighbouring footer's size.
PLACEMENTS = ("above_form_code", "above_gender_note", "below_gender_note", "bottom_margin", "free_gap")
CLEARANCE = 2.0
EDGE = 8 * 72 / 25.4  # 8 mm: printable on any office printer
ASCENT, DESCENT = 0.78, 0.24  # ink above and below the baseline, in em (Hebrew, digits, Latin)
GENDER_NOTE = "בלשון זכר"


def _ink(baseline: float, x0: float, x1: float, size: float) -> pymupdf.Rect:
    return pymupdf.Rect(x0, baseline - ASCENT * size, x1, baseline + DESCENT * size)


def _grow(r: pymupdf.Rect, d: float) -> pymupdf.Rect:
    return pymupdf.Rect(r.x0 - d, r.y0 - d, r.x1 + d, r.y1 + d)


class Occupancy:
    """Everything drawn on the page: text, vector paths, images, annotations
    and form fields, with a rendering of the page as the last word."""

    def __init__(self, page: pymupdf.Page, model: PageModel):
        self.page = page
        self.items: list[pymupdf.Rect] = []
        self.graphics: list[pymupdf.Rect] = []  # the items that are not text
        self.texts: list[tuple[float, float, float]] = []  # baseline, x0, x1 of every text line
        for seg in model.segments:
            for c in seg.chars:
                if c.c in SPACE_CHARS or not c.c.strip():
                    continue
                y = c.origin[1]
                self.items.append(pymupdf.Rect(c.bbox[0], y - ASCENT * c.size, c.bbox[2], y + DESCENT * c.size))
            self.texts.append((seg.baseline, seg.x0, seg.x1))
        area = abs(page.rect)
        try:
            drawings = page.get_drawings()
        except Exception:  # noqa: BLE001
            drawings = []
        for d in drawings:
            r = pymupdf.Rect(d.get("rect") or (0, 0, 0, 0))
            fill, stroke = d.get("fill"), d.get("color")
            if fill is not None and not _white(fill) and not (abs(r & page.rect) > 0.5 * area and _light(fill)):
                self.items.append(r)  # a visible fill: shading, a gray bar, a filled box
            if stroke is None:
                # A white fill without an outline is invisible on a white
                # page (Word puts one behind tables and text boxes); the
                # rendering check below still sees anything under it.
                continue
            # An outline occupies only its strokes: a frame round the page
            # leaves the page inside it free.
            w = max(float(d.get("width") or 1.0), 0.5) / 2
            for item in d.get("items", []):
                op = item[0]
                if op == "l":
                    edges = [pymupdf.Rect(item[1], item[2])]
                elif op in ("re", "qu"):
                    q = pymupdf.Rect(item[1]) if op == "re" else item[1].rect
                    edges = [pymupdf.Rect(q.x0, q.y0, q.x1, q.y0), pymupdf.Rect(q.x0, q.y1, q.x1, q.y1),
                             pymupdf.Rect(q.x0, q.y0, q.x0, q.y1), pymupdf.Rect(q.x1, q.y0, q.x1, q.y1)]
                else:  # a curve: its control polygon's bounds
                    pts = [pt for pt in item[1:] if isinstance(pt, pymupdf.Point)]
                    edges = [pymupdf.Rect(min(p.x for p in pts), min(p.y for p in pts),
                                          max(p.x for p in pts), max(p.y for p in pts))] if pts else []
                for e in edges:
                    e.normalize()
                    self.items.append(pymupdf.Rect(e.x0 - w, e.y0 - w, e.x1 + w, e.y1 + w))
        try:
            self.items.extend(pymupdf.Rect(i["bbox"]) for i in page.get_image_info())
        except Exception:  # noqa: BLE001
            pass
        for annots in (page.annots(), page.widgets()):
            try:
                self.items.extend(pymupdf.Rect(a.rect) for a in annots)
            except Exception:  # noqa: BLE001
                pass
        n_text = sum(1 for seg in model.segments for c in seg.chars if c.c not in SPACE_CHARS and c.c.strip())
        self.graphics = self.items[n_text:]
        self.printable = pymupdf.Rect(page.rect.x0 + EDGE, page.rect.y0 + EDGE,
                                      page.rect.x1 - EDGE, page.rect.y1 - EDGE)
        # Next to the footer, the form's own print area counts as printable:
        # many footers sit closer than 8 mm to the edge.
        drawn = pymupdf.Rect(self.printable)
        for r in self.items:
            drawn |= r
        self.footer_bounds = drawn & page.rect

    def free(self, ink: pymupdf.Rect, bounds: pymupdf.Rect | None = None) -> bool:
        """The line's ink box, with CLEARANCE all round, touches nothing and
        stays inside the bounds (the printable area by default)."""
        box = _grow(ink, CLEARANCE)
        if not (bounds if bounds is not None else self.printable).contains(box):
            return False
        for r in self.items:
            if r.x0 < box.x1 and box.x0 < r.x1 and r.y0 < box.y1 and box.y0 < r.y1:
                return False
        if self.page.rotation:
            return True  # the rendering is rotated; the geometry above stands
        try:
            pix = self.page.get_pixmap(clip=box, dpi=150, alpha=False, annots=True)
        except Exception:  # noqa: BLE001
            return False
        return min(pix.samples) >= 250 if pix.samples else True

    def bottom(self) -> float:
        """The lowest point of anything drawn on the page."""
        return max((r.y1 for r in self.items), default=self.page.rect.y0)

    def gaps(self, x0: float, x1: float, height: float) -> list[tuple[float, float]]:
        """Bands at least `height` tall that nothing crosses between x0 and
        x1 (the full width of the text column), lowest first."""
        spans = sorted((max(r.y0, self.printable.y0), min(r.y1, self.printable.y1)) for r in self.items
                       if r.x0 < x1 and x0 < r.x1 and r.y1 > self.printable.y0 and r.y0 < self.printable.y1)
        out: list[tuple[float, float]] = []
        cursor = None  # the top margin, above everything, is not a gap in the form
        for y0, y1 in spans:
            if cursor is not None and y0 - cursor >= height:
                out.append((cursor, y0))
            cursor = y1 if cursor is None else max(cursor, y1)
        if cursor is not None and self.printable.y1 - cursor >= height:
            out.append((cursor, self.printable.y1))
        return sorted(out, key=lambda g: -g[1])


def _white(color) -> bool:
    return all(v >= 0.98 for v in color) if color else False


def _light(color) -> bool:
    # A page-sized background tint; the rendering check still applies.
    return all(v >= 0.9 for v in color) if color else False


def _column(model: PageModel, page: pymupdf.Page) -> tuple[float, float]:
    """The form's text column: where its lines start (the right edge, for
    Hebrew) and end, inside the printable bounds."""
    lines = [s for s in model.segments if len(s.text.strip()) >= 8] or [s for s in model.segments if s.text.strip()]
    rights = sorted(s.x1 for s in lines)
    lefts = sorted(s.x0 for s in lines)
    right = rights[int(0.9 * (len(rights) - 1))] if rights else page.rect.x1 - EDGE
    left = lefts[int(0.1 * (len(lefts) - 1))] if lefts else page.rect.x0 + EDGE
    # the line's ink, with its clearance, inside the printable bounds: a column
    # running to the edge (an A5 page) left a line flush with it, and refused
    inset = EDGE + CLEARANCE + 0.01  # a hair more: the line's width, added back, must not round past the bound
    return max(left, page.rect.x0 + inset), min(right, page.rect.x1 - inset)


def _dark_grey(color: int) -> bool:
    """Black or a dark grey (an sRGB integer): its channels within 24 of each
    other, none above 0x80. Not white, not a colour."""
    r, g, b = (color >> 16) & 255, (color >> 8) & 255, color & 255
    return max(r, g, b) - min(r, g, b) <= 24 and max(r, g, b) <= 0x80


def _pale_text(color: int) -> bool:
    """Text too light to read on white (an sRGB integer): white, or a pale
    tint (luminance over 0.6)."""
    r, g, b = (color >> 16) & 255, (color >> 8) & 255, color & 255
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.6


def _size(seg: Segment) -> float:
    return max(8.0, min(seg.size, 11.0))


PAGE_NUMBER = re.compile(r"\s*(?:-\s*)?(?:עמוד|עמ['׳’]|page)?\s*\d{1,3}(?:\s*(?:מתוך|/|of)\s*\d{1,3})?\s*(?:-\s*)?",
                         re.IGNORECASE)
SCANNING = ("סריקה", "לשימוש פנימי")
SCANNING_WORDS = re.compile(r"לשימוש\s+פנימי(?:\s+בלבד)?|סריקה")


# The words a footer's form-code line may carry besides its code and version
# label (a page number, «טופס», an edition or a branch), apostrophe forms included.
FOOTER_WORDS = re.compile(r"עמוד|עמ['׳’]|מתוך|טופס|מס['׳’]|גרסה|מהדורה|עדכון|סניף|page|of|form", re.IGNORECASE)


def footer_like(seg: Segment) -> bool:
    """A form-code line that is a footer, not a sentence citing a form: with
    its code, version label and footer words (FOOTER_WORDS) taken out, no
    letter remains («בל/360 (04.2020) עמ׳ 2 מתוך 3» is one; «ראה טופס
    בל/360» or «יש לצרף טופס בל/360» is a sentence). A real footer it turns
    away only makes that page refuse the line, never a false green."""
    text = FOOTER_WORDS.sub(" ", VERSION_LABEL.sub(" ", FORM_CODE.sub(" ", seg.text)))
    return not any(c.isalpha() for c in text)


def _scanning_box(text: str, strict: bool) -> bool:
    """The scanning box's words («לשימוש פנימי בלבד (סריקה)»); `strict`: with
    no other letter on the line («ניתן להגיש בסריקה», «המידע ישמש לשימוש
    פנימי בלבד» are sentences)."""
    if not any(k in text for k in SCANNING):
        return False
    return not strict or not any(c.isalpha() for c in SCANNING_WORDS.sub(" ", text))


def footer_text(seg: Segment, strict: bool = False) -> bool:
    """Footer material: the form code, the gender note, a page number or the
    scanning box. `strict` (a page before the last): a form-code or scanning
    line only when it looks like a footer (footer_like, _scanning_box)."""
    text = seg.text
    return ((bool(FORM_CODE.search(text)) and (not strict or footer_like(seg))) or GENDER_NOTE in text
            or PAGE_NUMBER.fullmatch(text) is not None or _scanning_box(text, strict))


def _only_footer_below(model: PageModel, occ: Occupancy, y: float,
                       column: tuple[float, float] | None = None) -> bool:
    """Everything drawn below y is footer material: footer text, and rules or
    boxes around it. With the text `column` (a page before the last), a thin
    rule across half of it or more is the form's (a line to write on), not
    the footer's."""
    below = [s for s in model.segments if s.text.strip() and s.top >= y - 0.5]
    if not all(footer_text(s, strict=column is not None) for s in below):
        return False
    frame = None
    for s in below:
        r = pymupdf.Rect(s.x0, s.top, s.x1, s.bottom)
        frame = r if frame is None else frame | r
    for g in occ.graphics:
        if g.y0 < y - 0.5:
            continue
        if g.height <= 2.5:
            if column is not None and g.width >= 0.5 * (column[1] - column[0]):
                return False  # a line to write on, across the column
            continue  # a rule, or the bottom edge of a frame
        if g.width <= 2.5 and frame is not None and g.y0 < frame.y1 and frame.y0 < g.y1:
            continue  # a side of a box round the footer row
        if frame is not None and _grow(frame, 6.0).contains(g):
            continue  # a box round the footer text (the scanning box)
        return False
    return True


EARLIER_BAND = 0.85  # on a page before the last, the line's anchor is in the page's last 15%


def _slots(model: PageModel, page: pymupdf.Page, occ: Occupancy, width_at, code: Segment | None,
           note: Segment | None, footer_size: float, earlier: bool = False):
    """Candidate positions in order of preference:
    (placement, baseline, x0, size, bounds). On a page before the last
    (`earlier`), the slots were not made for it: a form code in the header or
    cited by a sentence, a gender note under the title, a gap above a line to
    write on are no footer. There, a slot's anchor (the code, the note, the
    slot itself) must be in the page's last 15%, and only footer material may
    lie below the slot, a rule across the column counting as the form's."""
    band = page.rect.y0 + EARLIER_BAND * page.rect.height
    column = _column(model, page)

    def fits(anchor: float, baseline: float, size: float) -> bool:
        return not earlier or (anchor >= band and _only_footer_below(model, occ, baseline - ASCENT * size, column))

    if code is not None:
        size = _size(code)
        baseline = code.baseline - 1.45 * max(size, code.size)
        if fits(code.baseline, baseline, size):
            yield "above_form_code", baseline, code.x1 - width_at(size), size, occ.footer_bounds
    if note is not None:
        size = _size(note)
        x0 = (note.x0 + note.x1) / 2 - width_at(size) / 2
        for placement, baseline in (("above_gender_note", note.baseline - 1.45 * max(size, note.size)),
                                    ("below_gender_note", note.baseline + 1.45 * size)):
            if fits(note.baseline, baseline, size):
                yield placement, baseline, x0, size, occ.footer_bounds
    if page.rotation:
        return
    size = footer_size
    left, right = column
    x0 = right - width_at(size)
    if x0 < page.rect.x0 + EDGE:
        return  # wider than the printable width
    left = min(left, x0)
    # Below everything on the page, one line step under its last line.
    last = max((b for b, _x0, _x1 in occ.texts), default=None)
    baseline = occ.bottom() + CLEARANCE + ASCENT * size + 0.01
    if last is not None:
        baseline = max(baseline, last + 1.45 * size)
    if fits(baseline, baseline, size):
        yield "bottom_margin", baseline, x0, size, occ.printable
    # A gap across the whole column, nearest the bottom of the page, after
    # all of the form's body: only footer material below it. Contact details
    # belong with the footer, never between sections of the form.
    need = (ASCENT + DESCENT) * size + 2 * CLEARANCE + 0.02
    half = page.rect.y0 + page.rect.height / 2
    for g0, g1 in occ.gaps(left, right, need):
        if g1 - need < half or not _only_footer_below(model, occ, g1):
            continue
        if g1 - g0 <= 3 * need:
            top = (g0 + g1) / 2 - (ASCENT + DESCENT) * size / 2
        else:
            # With the footer, half a line above it, not after the body.
            top = g1 - CLEARANCE - 0.5 * size - (ASCENT + DESCENT) * size
        if fits(top + ASCENT * size, top + ASCENT * size, size):
            yield "free_gap", top + ASCENT * size, x0, size, occ.printable


NO_ROOM_ANYWHERE_HE = "אין מקום לשורה החדשה באף עמוד בלי להזיז את תוכן הטופס"
MAX_PAGES_BACK = 12  # the last page and the 11 before it: an 80-page form with no room stays inside its time


def no_room_anywhere(errors: list[InsertError]) -> InsertError:
    """What to report when no page took the line (errors: the last page's
    first): a last page with no text to align with says why (turned, shapes,
    a picture); else no room, when some page had text but no free slot; else
    the last page's own reason (no font)."""
    if errors[0].code != "insert_no_anchor" and any(e.code == "insert_no_space" for e in errors):
        return InsertError("no empty space for the new line on any page", NO_ROOM_ANYWHERE_HE, "insert_no_space")
    return errors[0]


def plan_insert(doc: pymupdf.Document, model: PageModel, text: str,
                convention: str = bidiutil.VISUAL, earlier: bool = False) -> tuple[list[ed.Write], pymupdf.Rect, str]:
    """The new line's glyphs, its box and the placement chosen. `earlier`: a
    page before the last (the last had no room), held to the stricter slots."""
    page = doc[model.page]
    lines = [s for s in model.segments if s.text.strip()]
    if not lines:
        if model.rotated_chars:
            # T652, T623: a page set sideways, its text drawn turned
            raise InsertError("the last page's text is turned (a page set sideways): no line to align the new one with",
                              "העמוד האחרון מסובב לרוחב והטקסט בו מסובב איתו, ולכן אין שורה ליישר אליה את השורה החדשה",
                              "insert_no_anchor")
        try:
            outlined = len(page.get_drawings()) > 50
        except Exception:  # noqa: BLE001
            outlined = False
        if outlined:
            # T112: every letter of the form drawn as a shape, no text to read
            raise InsertError("the last page draws its text as shapes: no line to align the new one with",
                              "בעמוד האחרון הטקסט מצויר כצורות ולא כאותיות, ולכן אין שורה ליישר אליה את השורה החדשה",
                              "insert_no_anchor")
        if model.image_area > 0:
            # t7827's text version: its last page a picture of its text
            raise InsertError("the last page holds a picture and no text: no line to align the new one with",
                              "בעמוד האחרון אין טקסט אלא תמונה, ולכן אין שורה ליישר אליה את השורה החדשה",
                              "insert_no_anchor")
        raise InsertError("the last page has no text to align the new line with", "לא נמצאה שורת תחתית למקם מעליה",
                          "insert_no_anchor")
    # A footer painted over by a later white box (a hidden duplicate) is not
    # a neighbour to align with.
    cov = Coverage(page)
    visible = [s for s in lines if cov.hidden_share(s.chars) < 0.5] or lines
    codes = [s for s in visible if FORM_CODE.search(s.text)]
    notes = [s for s in visible if GENDER_NOTE in s.text]
    if earlier:
        # on a page before the last only a footer at its foot is one: not a code
        # in the header or cited by a sentence, not a gender note under the title
        band = page.rect.y0 + EARLIER_BAND * page.rect.height
        codes = [s for s in codes if s.baseline >= band and footer_like(s)]
        notes = [s for s in notes if s.baseline >= band]
    code = max(codes, key=lambda s: s.baseline) if codes else None
    note = max(notes, key=lambda s: s.baseline) if notes else None
    lowest = max(visible, key=lambda s: s.baseline)
    # The footer's size (the form code's, else the gender note's); a page
    # without a footer gets its body size, at most 10 pt.
    footer = code or note
    footer_size = _size(footer) if footer is not None else max(8.0, min(10.0, statistics.median(
        s.size for s in visible)))
    style = note or code or lowest  # its colour; the font is always a regular weight
    visual = bidiutil.visual(text, convention)
    fonts = fl.PageFonts(doc, page)
    ranked = _font_order(fonts, page, style, visual)
    primary = ranked[0] if ranked else None
    letters = {c for c in visual if c.strip()}
    missing = {c for c in letters if primary is None or primary.from_unicode.get(c) is None}
    if not missing:
        order = [primary]
    elif all(fallback.is_ascii(c) for c in missing):
        # Hebrew from the file's own font; the digits or punctuation its
        # subset lacks from Liberation Sans, which has Arial's widths for them.
        extra = fallback.embed(doc, page, missing, convention=convention)
        if extra is None:
            raise InsertError("no font for " + "".join(sorted(missing)),
                              "אין במסמך גופן מוטמע עם כל האותיות של השורה החדשה")
        order = [f for f in (primary, extra) if f is not None]
    else:
        # A Hebrew letter is missing: the whole new line in the fallback font,
        # never a word mixed from two typefaces.
        extra = fallback.embed(doc, page, letters, convention=convention)
        if extra is None:
            raise InsertError("no font for " + "".join(sorted(missing)),
                              "אין במסמך גופן מוטמע עם כל האותיות של השורה החדשה")
        order = [extra]
    unit_runs = _runs(order, visual, 1.0)
    unit_width = sum(adv for _font, items in unit_runs for _c, _code, adv in items)
    occ = Occupancy(page, model)
    color = style.chars[0].span.color
    if (footer is None and not _dark_grey(color)) or _pale_text(color):
        # No footer to match: the lowest line may be a coloured heading or link
        # (t7827's blue title), and a contact line in its colour reads as one;
        # a white or pale one would not be seen at all.
        color = 0
    for placement, baseline, x0, size, bounds in _slots(model, page, occ, lambda sz: unit_width * sz, code, note,
                                                         footer_size, earlier):
        width = unit_width * size
        ink = _ink(baseline, x0, x0 + width, size)
        if not occ.free(ink, bounds):
            continue
        writes, x = [], x0
        for font, items in unit_runs:
            xs, codes_, drawn = [], [], []
            for ch, cd, adv in items:
                if cd is not None:
                    xs.append(x)
                    codes_.append(cd)
                    drawn.append(ch)
                x += adv * size
            if codes_:
                writes.append(ed.Write(font, codes_, xs, baseline, size, color, None, False, "".join(drawn), new=True))
        return writes, _grow(ink, 1.0), placement
    raise InsertError("no empty space for the new line on the last page", "אין מקום פנוי לשורה החדשה בעמוד האחרון",
                      "insert_no_space")


def _max_mcid(data: bytes) -> int:
    found = [int(m) for m in re.findall(rb"/MCID\s+(\d+)", data)]
    return max(found) if found else -1


def _tag(doc: pymupdf.Document, page: pymupdf.Page, mcid: int, role: str = "P", alt: str | None = None) -> bool:
    """Add a P structure element for the new marked content and register it
    in the ParentTree. False when the structure tree has an unexpected shape."""
    cat = doc.pdf_catalog()
    kind, root = doc.xref_get_key(cat, "StructTreeRoot")
    if kind != "xref":
        return False
    root_xref = int(root.split()[0])
    kind, sp = doc.xref_get_key(page.xref, "StructParents")
    if kind != "int":
        return False
    kind, pt = doc.xref_get_key(root_xref, "ParentTree")
    if kind != "xref":
        return False
    pt_xref = int(pt.split()[0])
    kind, nums = doc.xref_get_key(pt_xref, "Nums")
    if kind != "array":
        return False
    # The page's entry: a reference to an array of the elements its marked
    # content belongs to, or (LibreOffice writes it so) the array itself.
    inline = None
    m = re.search(rf"(?<![\d.]){int(sp)}\s+(\d+)\s+0\s+R", nums)
    if m:
        arr_xref = int(m.group(1))
        arr = doc.xref_object(arr_xref, compressed=True).strip()
    else:
        inline = re.search(rf"(?<![\d.]){int(sp)}\s*\[([^\[\]]*)\]", nums)
        if not inline:
            return False
        arr = "[" + inline.group(1) + "]"
    if not arr.startswith("["):
        return False
    refs = re.findall(r"\d+\s+0\s+R|null", arr)
    if len(refs) > mcid:
        return False
    # The parent: the element the page's existing content hangs from (usually /Document).
    parent = None
    for r in refs:
        if r != "null":
            k, p = doc.xref_get_key(int(r.split()[0]), "P")
            if k == "xref":
                parent = int(p.split()[0])
                break
    if parent is None:
        return False
    elem = doc.get_new_xref()
    alt_entry = f" /Alt {pymupdf.get_pdf_str(alt)}" if alt else ""
    doc.update_object(elem, f"<< /Type /StructElem /S /{role} /P {parent} 0 R /Pg {page.xref} 0 R /K {mcid}{alt_entry} >>")
    k, kids = doc.xref_get_key(parent, "K")
    if k == "array":
        doc.xref_set_key(parent, "K", kids.rstrip()[:-1] + f" {elem} 0 R]")
    elif k in ("xref", "int", "dict"):
        doc.xref_set_key(parent, "K", f"[{kids} {elem} 0 R]")
    else:
        doc.xref_set_key(parent, "K", f"[{elem} 0 R]")
    refs += ["null"] * (mcid - len(refs))
    refs.append(f"{elem} 0 R")
    if inline is None:
        doc.update_object(arr_xref, "[" + " ".join(refs) + "]")
    else:
        doc.xref_set_key(pt_xref, "Nums", nums[:inline.start()] + f"{int(sp)} [" + " ".join(refs) + "]"
                         + nums[inline.end():])
    return True


def execute_insert(doc: pymupdf.Document, page: pymupdf.Page, writes: list[ed.Write], tagged: bool) -> bool:
    """Append the line to the page; returns whether it was tagged."""
    body = ed._snippet(writes, ~page.transformation_matrix, cs.IDENTITY)
    tagged_ok = False
    if tagged:
        data = b"\n".join(doc.xref_stream(x) or b"" for x in page.get_contents())
        mcid = _max_mcid(data) + 1
        if _tag(doc, page, mcid):
            body = f"/P <</MCID {mcid}>> BDC".encode() + body + b"EMC\n"
            tagged_ok = True
    if not page.is_wrapped:
        page.wrap_contents()
    xref = doc.get_new_xref()
    doc.update_object(xref, "<<>>")
    doc.update_stream(xref, body)
    contents = page.get_contents()
    doc.xref_set_key(page.xref, "Contents", "[" + " ".join(f"{x} 0 R" for x in contents + [xref]) + "]")
    return tagged_ok
