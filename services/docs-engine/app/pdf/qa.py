"""The QA gate for an edited PDF.

Every check compares the original and the output; the grade is green only
when all of them pass. A failed hard check makes the result red and the
output is withheld (the original is kept).
"""

from __future__ import annotations

import contextlib
import contextvars
import io
import re
import statistics
import shutil
import subprocess
import tempfile
import unicodedata
from dataclasses import dataclass, field

import numpy as np
import pymupdf

from .. import arabic, config
from . import bidiutil
from . import content as cs
from . import textmodel

RASTER_DPI = 110
# A pixel counts as changed when a channel moves by more than this (0..255).
# Untouched glyphs re-rendered a hundred-thousandth of a point away flip
# anti-aliasing by up to ~66; a moved, missing or extra glyph moves edge
# pixels by 200+.
PIXEL_TOLERANCE = 80
NOISE_FLOOR = 32
FALLBACK_FONT_MARKERS = ("noto", "droid", "helv", "tiro", "cour", "symb", "zadb")
ARABIC_FALLBACK_PREFIX = "FyArabic"  # arabicwrite.FALLBACK_PREFIX


@dataclass
class Check:
    id: str
    ok: bool
    hard: bool
    detail: str
    detail_he: str
    data: dict = field(default_factory=dict)

    def public(self) -> dict:
        out = {"id": self.id, "ok": self.ok, "detail": self.detail, "detail_he": self.detail_he}
        if self.data:
            out["data"] = self.data
        return out


@dataclass
class PageExpectation:
    page: int
    boxes: list[pymupdf.Rect]
    # (y_lo, y_hi, x_lo, x_hi, expected visual chars) for every edited line:
    # the band of baselines its characters sit on (a line can mix scripts on
    # baselines a point apart) and its horizontal extent.
    lines: list[tuple[float, float, float, float, list[tuple[float, str]]]]
    written: list  # editor.Write
    # The same bands with the line's planned logical text: kept characters
    # (textmodel.Char) and requested new texts (str).
    logical: list = field(default_factory=list)
    removed: list = field(default_factory=list)  # original glyphs taken out (textmodel.Char, before)
    # The same bands with the planned text's word breaks (editor.LineResult.words).
    words: list = field(default_factory=list)
    # Arabic marks (a shadda, a hamza, harakat) drawn over letters the edit
    # removed, by their glyph origins, and where moved ones were redrawn.
    gone_marks: list = field(default_factory=list)
    moved_marks: list = field(default_factory=list)
    # Original glyphs redrawn further along their line: (textmodel.Char, dx).
    moves: list = field(default_factory=list)

    def in_edited_line(self, ch) -> bool:
        for y_lo, y_hi, x_lo, x_hi, _exp in self.lines:
            if y_lo <= ch.origin[1] <= y_hi and x_lo - 1.0 <= ch.x0 <= x_hi + 1.0:
                return True
        return False


ARABIC_MARKS = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]")


def _same_reading(a: str | None, b: str | None) -> bool:
    """Two readings of a line agree. An Arabic mark (a shadda, a tanwin) is
    drawn over its letter, and whether and where MuPDF reads it depends on
    the order the glyphs were drawn in: marks are left to check_fonts, which
    finds each moved mark among the glyphs actually drawn."""
    if a is None or b is None:
        return a == b
    return a == b or ARABIC_MARKS.sub("", a) == ARABIC_MARKS.sub("", b)


def _drawn(page: pymupdf.Page) -> list[tuple[str, float, float]]:
    """Every glyph the page draws: (character, x, baseline), from the drawing
    itself (MuPDF's text trace), not from its reading of the text."""
    def build(pg):
        out = []
        for span in pg.get_texttrace():
            for ch in span["chars"]:
                if ch[0] > 0:
                    out.append((chr(ch[0]), ch[2][0], ch[2][1]))
        return out
    return _cached("drawn", page, build)


def _in_visual_order(items: list[tuple[float, str]]) -> str:
    """Characters by position, left to right. Characters at one position (a
    lam-alef's alef, read at the end of the ligature where the next letter
    starts; a mark on its letter) in character order, so two readings of the
    same drawing agree whatever order the extractor lists them in."""
    items = sorted(items, key=lambda t: t[0])
    out: list[str] = []
    k = 0
    while k < len(items):
        e = k + 1
        while e < len(items) and items[e][0] - items[e - 1][0] < 0.05:
            e += 1
        out.extend(sorted(c for _x, c in items[k:e]))
        k = e
    return "".join(out)


def _visual_by_baseline(chars: list[textmodel.Char], tol: float = 0.6) -> dict[float, str]:
    groups: dict[float, list[textmodel.Char]] = {}
    for ch in chars:
        if ch.c in textmodel.SPACE_CHARS or not ch.c.strip():
            continue
        key = None
        for k in groups:
            if abs(k - ch.origin[1]) <= tol:
                key = k
                break
        groups.setdefault(key if key is not None else ch.origin[1], []).append(ch)
    return {k: _in_visual_order([(c.x0, c.c) for c in v]) for k, v in groups.items()}


# One QA run reads each page's characters (and fills) once, however many
# checks look at them: run_checks() opens the cache, every check shares it.
_CACHE: contextvars.ContextVar[dict | None] = contextvars.ContextVar("qa_page_cache", default=None)


@contextlib.contextmanager
def page_cache():
    token = _CACHE.set({})
    try:
        yield
    finally:
        _CACHE.reset(token)


def _cached(kind: str, page: pymupdf.Page, build):
    cache = _CACHE.get()
    if cache is None:
        return build(page)
    key = (kind, id(page.parent), page.number)
    if key not in cache:
        cache[key] = build(page)
    return cache[key]


def _page_chars(page: pymupdf.Page) -> list[textmodel.Char]:
    """The page's characters (callers must not change the list)."""
    return _cached("chars", page, lambda pg: textmodel.extract_chars(pg)[0])


def _coverage(page: pymupdf.Page):
    from .visibility import Coverage

    return _cached("coverage", page, Coverage)


def _in_boxes(y: float, x0: float, x1: float, boxes: list[pymupdf.Rect]) -> bool:
    for b in boxes:
        if b.y0 - 1 <= y <= b.y1 + 1 and x1 >= b.x0 - 1 and x0 <= b.x1 + 1:
            return True
    return False


def page_fingerprint(doc: pymupdf.Document, pno: int) -> bytes:
    page = doc[pno]
    return b"\x00".join(doc.xref_stream(x) or b"" for x in page.get_contents())


def page_resources(doc: pymupdf.Document, pno: int) -> set[tuple[str, str]]:
    """The fonts and XObjects a page's content can name, as its resources
    resolve (inherited ones included): (kind, name) for each, a font with its
    base font. Object numbers are left out: saving renumbers them."""
    page = doc[pno]
    out = set()
    try:
        for f in page.get_fonts(full=True):
            out.add(("font", f"{f[4]}|{f[3].split('+', 1)[-1]}"))
        for x in page.get_xobjects():
            out.add(("form", str(x[1])))
        for img in page.get_images(full=True):
            out.add(("image", str(img[7])))
    except Exception:  # noqa: BLE001 - resources that do not resolve are none
        pass
    return out


def unchanged_pages(before: pymupdf.Document, after: pymupdf.Document, candidates: set[int]) -> Check:
    """Pages the editor did not touch must have byte-identical content, and
    every font and XObject that content can name must still resolve (a page
    whose resources were lost renders blank with its content unchanged)."""
    changed, lost = [], []
    for p in range(before.page_count):
        if p in candidates:
            continue
        if page_fingerprint(before, p) != page_fingerprint(after, p):
            changed.append(p + 1)
        elif not page_resources(before, p) <= page_resources(after, p):
            lost.append(p + 1)
    ok = not changed and not lost
    detail = (f"content of {before.page_count - len(candidates)} untouched pages is byte-identical" if ok
              else "; ".join(x for x in (changed and f"untouched pages changed: {changed[:10]}",
                                         lost and f"untouched pages lost fonts or images: {lost[:10]}") if x))
    return Check("untouched_pages", ok, True, detail,
                 "שאר העמודים זהים לחלוטין למקור" if ok else "עמוד שלא היה אמור להשתנות השתנה", {})


def check_text(before: pymupdf.Document, after: pymupdf.Document, expect: dict[int, PageExpectation],
               pages: set[int] | None = None) -> Check:
    problems = []
    for pno in sorted(pages) if pages is not None else range(before.page_count):
        bchars = _page_chars(before[pno])
        achars = _page_chars(after[pno])
        exp = expect.get(pno)

        def is_edited(ch) -> bool:
            return bool(exp) and exp.in_edited_line(ch)

        bmap = _visual_by_baseline([c for c in bchars if not is_edited(c) and not ARABIC_MARKS.match(c.c)])
        amap = _visual_by_baseline([c for c in achars if not is_edited(c) and not ARABIC_MARKS.match(c.c)])
        for y, text in bmap.items():
            other = next((t for k, t in amap.items() if abs(k - y) <= 0.6), None)
            if not _same_reading(other, text):
                problems.append(f"p{pno + 1} y={y:.1f}: unedited line changed")
        for y in amap:
            if not any(abs(k - y) <= 0.6 for k in bmap):
                problems.append(f"p{pno + 1} y={y:.1f}: new unexpected line")
        if exp:
            for y_lo, y_hi, x_lo, x_hi, expected in exp.lines:
                baseline = (y_lo + y_hi) / 2
                want = _in_visual_order([(x, c) for x, c in expected if c.strip() and c not in textmodel.SPACE_CHARS])
                got_chars = [c for c in achars if y_lo <= c.origin[1] <= y_hi and x_lo - 1.0 <= c.x0 <= x_hi + 1.0]
                got = _in_visual_order([(c.x0, c.c) for c in got_chars
                                        if c.c.strip() and c.c not in textmodel.SPACE_CHARS])
                if not _same_reading(got, want):
                    problems.append(f"p{pno + 1} y={baseline:.1f}: edited line reads differently "
                                    f"({got[:70]!r}, planned {want[:70]!r})")
    ok = not problems
    return Check("text_mupdf", ok, True, "; ".join(problems[:5]) or "every line matches the plan",
                 "הטקסט אחרי השינוי תואם בדיוק את התוכנית" if ok else "הטקסט שחולץ אחרי השינוי שונה מהצפוי",
                 {"problems": problems[:20]})


FILL_RUN = re.compile(r"([_.\u2026])\1+")
INVISIBLE = re.compile("[\\s\u00a0\u2000-\u200f\u202a-\u202f\u2066-\u2069]")


def _norm_line(text: str) -> str:
    # Word gaps may be inferred differently once text moved, and a fill-in
    # line absorbs the length change: neither is a change in what it says.
    # Arabic presentation forms read as the letters they show (a glyph's
    # ToUnicode may name another form of the same letter).
    return FILL_RUN.sub(r"\1", INVISIBLE.sub("", arabic.fold_presentation(text)))


@dataclass
class NewLine:
    """A whole new line (insert_line): compared in drawing order, the order the
    bidi algorithm gives the requested text, so the text model's simplified
    reading of mixed Hebrew/Latin (an e-mail address) does not matter."""

    text: str


def check_logical(after: pymupdf.Document, expect: dict[int, PageExpectation], convention: str) -> Check:
    """Re-read every edited line of the output in logical order and compare it
    with the plan: the original text with each replaced span equal to its
    requested replacement, word for word and bracket for bracket. Built from
    the plan and the original, not from what the editor wrote, so a garbled
    or mirrored write cannot pass."""
    problems = []
    for pno, exp in sorted(expect.items()):
        if not exp.logical:
            continue
        achars = _page_chars(after[pno])
        for y_lo, y_hi, x_lo, x_hi, tokens in exp.logical:
            got_chars = [c for c in achars if y_lo <= c.origin[1] <= y_hi and x_lo - 1.0 <= c.x0 <= x_hi + 1.0]
            if any(isinstance(t, NewLine) for t in tokens):
                want = "".join(bidiutil.visual(t.text, convention) for t in tokens if isinstance(t, NewLine))
                got = "".join(c.c for c in sorted(got_chars, key=lambda c: c.x0))
            else:
                want = "".join(t.c if isinstance(t, textmodel.Char) else bidiutil.extraction_view(t, convention)
                               for t in tokens)
                got = textmodel.logical_text(got_chars, rtl=True)  # every edited line is right-to-left
            if not _same_reading(_norm_line(got), _norm_line(want)):
                problems.append(f"p{pno + 1} y={(y_lo + y_hi) / 2:.1f}: reads {got.strip()[:60]!r}, "
                                f"planned {want.strip()[:60]!r}")
        problems.extend(_marks_left(after[pno], pno, exp))
    ok = not problems
    return Check("text_logical", ok, True, "; ".join(problems[:5]) or "every edited line reads as planned",
                 "כל שורה שנערכה נקראת בדיוק כמתוכנן" if ok else "שורה שנערכה אינה נקראת כמתוכנן",
                 {"problems": problems[:20]})


def _marks_left(page: pymupdf.Page, pno: int, exp: PageExpectation) -> list[str]:
    """An Arabic mark whose letter the edit removed is gone from the page: its
    glyph still drawn where it was sits over whatever letter of the new text
    landed there (t92655: the shadda of «مؤسّسة» over the new «للتأمين»).
    Extraction reads marks unreliably, so the glyphs are compared by their
    drawing origins."""
    if not exp.gone_marks:
        return []
    drawn = []
    try:
        for span in page.get_texttrace():
            for item in span["chars"]:
                if item[0] > 0 and ARABIC_MARKS.match(chr(item[0])):
                    drawn.append(item[2])
    except Exception:  # noqa: BLE001
        return []
    out = []
    for gx, gy in exp.gone_marks:
        if any(abs(x - gx) < 0.3 and abs(y - gy) < 0.3 for x, y in drawn) and \
                not any(abs(x - gx) < 0.3 and abs(y - gy) < 0.3 for x, y in exp.moved_marks):
            out.append(f"p{pno + 1} y={gy:.1f}: an Arabic mark of the removed text is still drawn at x={gx:.1f}")
    return out


WORD_GAP_EM = 0.24  # what textmodel reads as a word break between two glyphs
FILL = set("_.\u2026")


def _with_breaks(tokens: list, convention: str) -> list[tuple[str, bool]] | None:
    """Planned tokens as [(character, word break before it)]; None for a whole new line.
    Combining marks (a shadda, a dagesh) and format characters take no room of
    their own: they are left out."""
    out: list[tuple[str, bool]] = []
    brk = False
    for t in tokens:
        if isinstance(t, NewLine):
            return None
        if t is None:
            brk = True
            continue
        text = t.c if isinstance(t, textmodel.Char) else bidiutil.extraction_view(t, convention)
        for ch in text:
            if ch in textmodel.SPACE_CHARS or not ch.strip():
                brk = True
                continue
            if unicodedata.category(ch) in ("Mn", "Me", "Cf"):
                continue
            for x in arabic.fold_presentation(ch):
                out.append((x, brk))
                brk = False
    return out


def _script(ch: str) -> str:
    """The script a letter belongs to, for telling one word from two."""
    if "\u0590" <= ch <= "\u05ff" or "\ufb1d" <= ch <= "\ufb4f":
        return "hebrew"
    if "\u0600" <= ch <= "\u06ff" or "\u0750" <= ch <= "\u077f" or "\ufb50" <= ch <= "\ufdff" \
            or "\ufe70" <= ch <= "\ufefc":
        return "arabic"
    if ch.isdigit():
        return "digit"
    if ch.isalpha():
        return "latin"
    return "other"


def _read_with_breaks(chars: list) -> list[tuple[str, bool]]:
    """A line of the output read in logical order, as [(character, word break before it)].
    A space MuPDF reads over letters (where a write starts out of drawing
    order) is no word break: it is left out, as the text model leaves out
    an invisible space drawn over a letter."""
    if not chars:
        return []
    solid = [c for c in chars if c.c not in textmodel.SPACE_CHARS]
    chars = [c for c in chars if c.c not in textmodel.SPACE_CHARS or sum(
        max(0.0, min(c.x1, o.x1) - max(c.x0, o.x0)) for o in solid) <= 0.4 * max(c.x1 - c.x0, 0.01)]
    ordered = sorted(chars, key=lambda c: (c.x0, c.x1))
    seg = textmodel.Segment(0, statistics.median(c.origin[1] for c in ordered), ordered)
    textmodel._logical(seg, True)  # every edited line is right-to-left
    return _with_breaks(seg.logical, bidiutil.LOGICAL) or []


def _collapse_fill(seq: list[tuple[str, bool]]) -> list[tuple[str, bool]]:
    out: list[tuple[str, bool]] = []
    for ch, brk in seq:
        if out and ch in FILL and out[-1][0] == ch and not brk:
            continue  # a fill-in line is one run, however long
        out.append((ch, brk))
    return out


def _underlines(page: pymupdf.Page) -> list[pymupdf.Rect]:
    return _cached("drawn_lines", page, textmodel.drawn_lines)


def _under_text(rule: pymupdf.Rect, chars: list, baseline: float, size: float) -> str:
    return "".join(c.c for c in sorted(chars, key=lambda c: c.x0)
                   if c.c.strip() and c.c not in textmodel.SPACE_CHARS
                   and abs(c.origin[1] - baseline) <= 0.6 and rule.x0 < (c.x0 + c.x1) / 2 < rule.x1)


def check_line_layout(before: pymupdf.Document, after: pymupdf.Document, expect: dict[int, PageExpectation],
                      convention: str) -> Check:
    """Each edited line keeps its words whole and its underlines under their
    text: re-read from the output, no word the plan has as one word may read
    as two (a gap opened inside it, «למקו   ם»), and no underline under the
    line may end up under other text. The text checks ignore spacing, so this
    is the one that looks at it."""
    problems = []
    for pno, exp in sorted(expect.items()):
        if not exp.words:
            continue
        achars = _page_chars(after[pno])
        bchars = _page_chars(before[pno])
        for y_lo, y_hi, x_lo, x_hi, tokens in exp.words:
            want = _with_breaks(tokens, convention)
            if want is None:
                continue
            got_chars = [c for c in achars if y_lo <= c.origin[1] <= y_hi and x_lo - 1.0 <= c.x0 <= x_hi + 1.0]
            got = _collapse_fill(_read_with_breaks(got_chars))
            want = _collapse_fill(want)
            if [c for c, _b in got] != [c for c, _b in want]:
                continue  # reads differently: text_logical reports it
            for i in range(1, len(got)):
                a, b = got[i - 1][0], got[i][0]
                # one word: two letters of one script with no break in the plan
                if got[i][1] and not want[i][1] and _script(a) == _script(b) and _script(a) != "other":
                    lo, hi = max(0, i - 6), min(len(got), i + 6)
                    word = "".join(c for c, _b in want[lo:i]) + "|" + "".join(c for c, _b in want[i:hi])
                    problems.append(f"p{pno + 1} y={(y_lo + y_hi) / 2:.1f}: a gap inside a word ({word})")
                    break
        # underlines of the edited lines, still under the same text
        removed = {id(c) for c in exp.removed}
        for y_lo, y_hi, x_lo, x_hi, _tokens in exp.words:
            line = [c for c in bchars if y_lo <= c.origin[1] <= y_hi and x_lo - 1.0 <= c.x0 <= x_hi + 1.0]
            if not line:
                continue
            baseline = statistics.median(c.origin[1] for c in line)
            size = statistics.median(c.size for c in line)
            aline = [c for c in achars if y_lo <= c.origin[1] <= y_hi and x_lo - 1.0 <= c.x0 <= x_hi + 1.0]
            for rule in textmodel.underlines_of(_underlines(before[pno]), line, baseline, size):
                if any(id(c) in removed for c in line if rule.x0 < (c.x0 + c.x1) / 2 < rule.x1):
                    continue  # the editor does not change underlined text: never here
                text = _under_text(rule, line, baseline, size)
                y = (rule.y0 + rule.y1) / 2
                if text and not any(abs((r.y0 + r.y1) / 2 - y) <= 0.3 and abs(r.width - rule.width) <= 0.6
                                    and _under_text(r, aline, baseline, size) == text
                                    for r in _underlines(after[pno])):
                    problems.append(f"p{pno + 1} y={baseline:.1f}: the underline of {text[:30]!r} is not under it")
    ok = not problems
    return Check("line_layout", ok, False, "; ".join(problems[:5]) or "words whole, underlines under their text",
                 "המילים שלמות והקווים התחתונים במקומם" if ok
                 else "אחרי השינוי נוצר רווח חריג בתוך מילה או שקו תחתון זז מהטקסט שלו. כדאי לבדוק את השורה",
                 {"problems": problems[:20]})


def check_second_extractor(before_bytes: bytes, after_bytes: bytes, expect: dict[int, PageExpectation],
                           pages: set[int] | None = None, rotations: dict[int, pymupdf.Matrix] | None = None
                           ) -> Check:
    """pdfminer reads the same pages independently of MuPDF."""
    try:
        from pdfminer.converter import PDFPageAggregator
        from pdfminer.layout import LTChar
        from pdfminer.pdfinterp import PDFPageInterpreter, PDFResourceManager
        from pdfminer.pdfpage import PDFPage
    except ImportError:  # pragma: no cover
        return Check("text_pdfminer", True, False, "pdfminer unavailable", "בדיקה שנייה לא זמינה")

    numbers = sorted(pages) if pages is not None else None

    def layouts(data: bytes):
        # No layout analysis: only the characters and their positions matter.
        rsrc = PDFResourceManager(caching=True)
        device = PDFPageAggregator(rsrc, laparams=None)
        interp = PDFPageInterpreter(rsrc, device)
        for page in PDFPage.get_pages(io.BytesIO(data), pagenos=set(numbers) if numbers is not None else None):
            interp.process_page(page)
            yield device.get_result()

    def baseline_map(data: bytes) -> list[dict[float, str]]:
        out_pages = []
        for layout in layouts(data):
            height = layout.height
            chars = []

            def walk(obj):
                if isinstance(obj, LTChar):
                    txt = obj.get_text()
                    if txt.strip():
                        chars.append((round(height - obj.y0, 1), obj.x0, txt))
                    return
                if hasattr(obj, "__iter__"):
                    for child in obj:
                        walk(child)

            walk(layout)
            groups: dict[float, list] = {}
            for y, x, t in chars:
                key = next((k for k in groups if abs(k - y) <= 0.8), y)
                groups.setdefault(key, []).append((x, t))
            out_pages.append({k: "".join(t for _x, t in sorted(v)) for k, v in groups.items()})
        return out_pages

    try:
        bpages = baseline_map(before_bytes)
        apages = baseline_map(after_bytes)
    except Exception as exc:  # noqa: BLE001
        return Check("text_pdfminer", True, False, f"pdfminer could not read the file: {exc}",
                     "הבודק השני לא הצליח לקרוא את הקובץ")
    problems = []
    order = numbers if numbers is not None else list(range(len(bpages)))
    for pno, bmap, amap in zip(order, bpages, apages):
        exp = expect.get(pno)
        # pdfminer reports rotated pages in their displayed orientation
        rot = (rotations or {}).get(pno)
        boxes = [pymupdf.Rect(b) * rot if rot is not None else b for b in (exp.boxes if exp else [])]

        def near_edit(y: float) -> bool:
            return any(b.y0 - 2 <= y <= b.y1 + 4 for b in boxes)

        for y, text in bmap.items():
            if near_edit(y):
                continue
            other = next((t for k, t in amap.items() if abs(k - y) <= 0.8), None)
            if other != text:
                problems.append(f"p{pno + 1} y={y:.1f}")
    ok = not problems
    return Check("text_pdfminer", ok, True, "; ".join(problems[:5]) or "independent extraction agrees",
                 "בדיקה בכלי שני: שאר הטקסט לא השתנה" if ok else "כלי חילוץ שני מצא שינוי בטקסט שלא תוכנן",
                 {"problems": problems[:20]})


def check_fonts(before: pymupdf.Document, after: pymupdf.Document, expect: dict[int, PageExpectation]) -> Check:
    problems = []
    before_fonts = {f[3] for p in before for f in p.get_fonts(full=True)}
    for p in after:
        for f in p.get_fonts(full=True):
            name = f[3]
            if f[4].startswith(ARABIC_FALLBACK_PREFIX):
                continue  # the bundled Arabic font, written on purpose (check_arabic_glyphs)
            if name not in before_fonts and any(m in name.lower() for m in FALLBACK_FONT_MARKERS):
                problems.append(f"fallback font {name} on page {p.number + 1}")
    for pno, exp in expect.items():
        achars = _page_chars(after[pno])
        bchars = _page_chars(before[pno])
        # Condensed text (Tz, a narrow Tm) must stay condensed: the horizontal
        # scale each new glyph is drawn with, read back from the output's
        # content stream, against the scale of the line's original glyphs.
        scale_after = _scale_reader(after, pno)
        scale_before = _scale_reader(before, pno)
        shadows = [w for w in exp.written if getattr(w, "shadow", False)]
        for w in exp.written:
            if getattr(w, "shadow", False):
                continue  # de-duplicated by the text model like the original shadow
            band = next(((y_lo, y_hi, x_lo, x_hi) for y_lo, y_hi, x_lo, x_hi, _e in exp.lines
                         if y_lo <= w.baseline <= y_hi), None)
            line_scales: dict[str, list[float]] = {}
            if band is not None:
                for c in bchars:
                    if band[0] <= c.origin[1] <= band[1] and band[2] - 1.0 <= c.x0 <= band[3] + 1.0 and c.c.strip():
                        r = scale_before(c)
                        if r is not None:
                            line_scales.setdefault(_font_key(c.span.font), []).append(r)
                            line_scales.setdefault("", []).append(r)
            # A glyph drawn twice is reported once, at whichever copy came last.
            alts = [(sw.xs[i] - x0, sw.baseline - w.baseline) for sw in shadows if sw.text == w.text and sw.xs
                    for i, x0 in [(0, w.xs[0])] if w.xs]
            for x, ch in w.chars():
                if not ch.strip():
                    continue
                if ARABIC_MARKS.match(ch):
                    # MuPDF may read a mark elsewhere or not at all: it must be drawn there
                    if not any(c == ch and abs(gx - x) <= 0.15 and abs(gy - w.baseline) <= 0.15
                               for c, gx, gy in _drawn(after[pno])):
                        problems.append(f"p{pno + 1}: mark {ch!r} not drawn where written")
                    continue
                hit = None
                # an Arabic mark is read where the drawing order puts it, within its letter's reach
                for c in achars:
                    if c.c != ch:
                        continue
                    for dx, dy in [(0.0, 0.0)] + alts:
                        if abs(c.x0 - (x + dx)) <= 0.15 and abs(c.origin[1] - (w.baseline + dy)) <= 0.1:
                            hit = c
                            break
                    if hit is not None:
                        break
                if hit is None:
                    problems.append(f"p{pno + 1}: glyph {ch!r} not found where written")
                    continue
                if _font_key(hit.span.font) != _font_key(w.font.family):
                    problems.append(f"p{pno + 1}: glyph {ch!r} in {hit.span.font}, expected {w.font.family}")
                if abs(hit.size - w.size) > 0.1:
                    problems.append(f"p{pno + 1}: glyph {ch!r} size {hit.size} != {w.size}")
                got_scale = scale_after(hit)
                same = line_scales.get(_font_key(hit.span.font)) or line_scales.get("")
                line_scale = sorted(same)[len(same) // 2] if same else None
                if line_scale is not None and got_scale is not None and abs(got_scale / line_scale - 1.0) > 0.02:
                    problems.append(f"p{pno + 1}: glyph {ch!r} drawn {got_scale:.0%} wide, "
                                    f"the line {line_scale:.0%} wide")
    wrong, unsure = _digits_misdrawn(after, expect)
    problems.extend(wrong)
    if problems:
        digits_only = len(problems) == len(wrong)
        return Check("fonts", False, True, "; ".join(problems[:5]),
                     "ספרה חדשה מצוירת כספרה אחרת." if digits_only else "נמצאה אות בגופן או בגודל שגוי",
                     {"problems": problems[:20]})
    if unsure:
        # never green: the rendering cannot tell, and the font's two maps disagree
        return Check("fonts", False, False, "; ".join(unsure[:5]),
                     "לא ניתן לוודא שספרה חדשה מצוירת נכון. כדאי לבדוק את השורה.", {"problems": [], "unsure": unsure[:20]})
    return Check("fonts", True, True, "every new glyph uses the intended embedded font",
                 "כל האותיות החדשות בגופן המקורי ובגודל המקורי", {"problems": []})


def _digits_misdrawn(after: pymupdf.Document, expect: dict[int, PageExpectation]) -> tuple[list[str], list[str]]:
    """Every digit of new text draws that digit, as its rendering shows, not
    only as the ToUnicode map the extractors read: T90659's Arial drew «2»
    for each «0» of the WhatsApp line while both extractors read «0».
    Returns (wrong, unsure): a digit drawn as another digit, as nothing or as
    no digit at all (red), and one whose rendering is unsure while the font's
    ToUnicode and program cmap disagree on its glyph (at least yellow)."""
    from .glyphshape import AGREE, PUNCT, UNSURE, DigitReader

    wrong, unsure = [], []
    for pno, exp in sorted(expect.items()):
        reader = None
        for w in exp.written:
            if not getattr(w, "new", False) or getattr(w, "shadow", False) or len(w.codes) != len(w.text):
                continue
            for code, ch in zip(w.codes, w.text):
                if not ("0" <= ch <= "9" or ch in PUNCT):
                    continue
                reader = reader or DigitReader(after, pno)
                hexcode = w.font.hex([code])
                v = reader.verdict(w.font.resource, hexcode, ch)
                if v == AGREE or (v == UNSURE and reader.maps_agree(w.font.resource, hexcode, ch)):
                    continue
                if v == UNSURE:
                    unsure.append(f"p{pno + 1}: {ch!r} in {w.font.family} cannot be read from its drawing, "
                                  "and the font's maps disagree")
                else:
                    seen = reader.read(w.font.resource, hexcode)
                    wrong.append(f"p{pno + 1}: {ch!r} written with a glyph that draws {seen or 'something else'!r} "
                                 f"({w.font.family})")
    return wrong, unsure


def _written_hits(achars: list, written: list) -> list:
    """(write, x, char, the output glyph drawn there or None) for every new glyph."""
    shadows = [w for w in written if getattr(w, "shadow", False)]
    out = []
    for w in written:
        if getattr(w, "shadow", False):
            continue
        alts = [(sw.xs[0] - w.xs[0], sw.baseline - w.baseline) for sw in shadows
                if sw.text == w.text and sw.xs and w.xs]
        for x, ch in w.chars():
            if not ch.strip():
                continue
            hit = None
            for c in achars:
                if c.c != ch:
                    continue
                if any(abs(c.x0 - (x + dx)) <= 0.15 and abs(c.origin[1] - (w.baseline + dy)) <= 0.1
                       for dx, dy in [(0.0, 0.0)] + alts):
                    hit = c
                    break
            out.append((w, x, ch, hit))
    return out


_LOW_MARKS = set(".,:;_\u2026'\"`")
_HEBREW_TALL = set("ל")
_HEBREW_DESCENDING = set("ךןףץק")
_LATIN_DESCENDING = set("gjpqy")


def _glyph_box(c) -> pymupdf.Rect:
    """A glyph's ink, roughly, by kind of character: a period sits on the
    baseline, most Hebrew letters stop at about half an em, final letters
    descend. Inside its advance, with a little slack so touching neighbours
    and tightly leaded lines do not count."""
    y, s, ch = c.origin[1], c.size, c.c
    if ch in _LOW_MARKS:
        top, bottom = 0.2, 0.12
    elif "\u05d0" <= ch <= "\u05ea":
        top = 0.74 if ch in _HEBREW_TALL else 0.54
        bottom = 0.22 if ch in _HEBREW_DESCENDING else 0.0
    elif ch.isdigit() or ch.isupper():
        top, bottom = 0.72, 0.0
    elif ch in _LATIN_DESCENDING:
        top, bottom = 0.53, 0.21
    else:
        top, bottom = 0.72, 0.15
    return pymupdf.Rect(c.bbox[0] + 0.3, y - top * s + 0.2, c.bbox[2] - 0.3, y + bottom * s - 0.2)


def _overlaps(a: pymupdf.Rect, b: pymupdf.Rect, area: float = 0.5) -> bool:
    return a.x0 < b.x1 and b.x0 < a.x1 and a.y0 < b.y1 and b.y0 < a.y1 and abs(a & b) > area


def check_overlap(after: pymupdf.Document, expect: dict[int, PageExpectation]) -> Check:
    """No new or moved glyph (replacements, version labels, inserted lines)
    is drawn over a glyph that was already on the page. A neighbour the
    replaced text itself overlapped in the original is not new."""
    problems = []
    for pno, exp in sorted(expect.items()):
        if not exp.written:
            continue
        achars = _page_chars(after[pno])
        hits = _written_hits(achars, exp.written)
        mine = {id(h) for _w, _x, _c, h in hits if h is not None}
        cover = _coverage(after[pno])
        grid: dict[int, list] = {}
        for c in achars:
            if id(c) in mine or not c.c.strip() or c.c in textmodel.SPACE_CHARS:
                continue
            for k in range(int((c.origin[1] - c.size) // 8), int((c.origin[1] + c.size) // 8) + 1):
                grid.setdefault(k, []).append(c)
        before = [_glyph_box(c) for c in exp.removed if c.c.strip()]
        seen = set()
        hidden: dict[int, bool] = {}
        for _w, _x, ch, hit in hits:
            if hit is None or cover.hidden(hit):
                continue  # drawn under a later fill, as the text it replaces was
            box = _glyph_box(hit)
            for k in range(int(box.y0 // 8), int(box.y1 // 8) + 1):
                for o in grid.get(k, ()):
                    if id(o) in seen:
                        continue
                    ob = _glyph_box(o)
                    if not _overlaps(box, ob) or any(_overlaps(r, ob) for r in before):
                        continue
                    # Only a glyph the new one actually touches is looked up.
                    if id(o) not in hidden:
                        hidden[id(o)] = cover.hidden(o)
                    if hidden[id(o)]:
                        continue  # painted over (a hidden duplicate footer): nothing to see there
                    seen.add(id(o))
                    problems.append(f"p{pno + 1}: new {ch!r} at ({hit.x0:.1f}, {hit.origin[1]:.1f}) drawn over "
                                    f"{o.c!r} at ({o.x0:.1f}, {o.origin[1]:.1f})")
    ok = not problems
    return Check("overlap", ok, True, "; ".join(problems[:5]) or "no new glyph is drawn over existing text",
                 "אין טקסט חדש שנכתב על גבי טקסט קיים" if ok else "טקסט חדש נכתב על גבי טקסט קיים",
                 {"problems": problems[:20]})


class _GlyphIndex:
    """Glyphs by character and origin, for finding one again within 0.3 pt."""

    def __init__(self, chars):
        self._grid: dict[tuple, list] = {}
        for c in chars:
            self._grid.setdefault((c.c, int(c.origin[0] // 1), int(c.origin[1] // 1)), []).append(c)

    def find(self, ch: str, x: float, y: float):
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for c in self._grid.get((ch, int(x // 1) + dx, int(y // 1) + dy), ()):
                    d = abs(c.origin[0] - x) + abs(c.origin[1] - y)
                    if d <= 0.3 and (best is None or d < best[0]):
                        best = (d, c)
        return best[1] if best else None


def check_visibility(before: pymupdf.Document, after: pymupdf.Document,
                     expect: dict[int, PageExpectation],
                     logo_boxes: dict[int, list[pymupdf.Rect]] | None = None) -> Check:
    """Every glyph is exactly as visible as before, one by one and both ways:
    text the form paints over (a hidden duplicate footer under a white box,
    words under an emblem) stays hidden, and visible text is not buried. On
    an edited line, a glyph moved with the line keeps its own state, and so
    does one left in place; the new text is hidden when all the text it
    replaces was, and wholly visible when any of it could be seen. Under a
    replaced logo, every glyph keeps its state. Each also keeps how much of
    it is covered: one that ends up (or started) a third covered may change
    by no more than 5 points."""
    from .visibility import moved_cover_change

    problems = []
    hidden_lines = 0
    logo_boxes = logo_boxes or {}

    def where(pno: int, y: float) -> str:
        return f"p{pno + 1} y={y:.1f}"

    for pno in sorted(set(expect) | {p for p, boxes in logo_boxes.items() if boxes}):
        exp = expect.get(pno) or PageExpectation(pno, [], [], [])
        boxes = [pymupdf.Rect(b) + (-0.5, -0.5, 0.5, 0.5) for b in logo_boxes.get(pno, [])]
        if not exp.removed and not boxes:
            continue
        cov_b, cov_a = _coverage(before[pno]), _coverage(after[pno])
        bchars, achars = _page_chars(before[pno]), _page_chars(after[pno])
        after_at = _GlyphIndex(achars)
        removed_at = _GlyphIndex(exp.removed)
        changed: dict[str, list[str]] = {}

        def compare(old, new, what: str) -> None:
            """The same glyph before (`old`) and after (`new`): hidden or not,
            and how much of it is covered (moved_cover_change)."""
            was, now = cov_b.hidden(old), cov_a.hidden(new)
            change = ("uncovered" if was else "buried") if was != now else \
                moved_cover_change(cov_b.glyph_share(old), cov_a.glyph_share(new))
            if change:
                changed.setdefault(f"{where(pno, old.origin[1])}: {what} {change}", []).append(old.c)

        # glyphs left where they were, on an edited line or under a replaced logo
        for c in bchars:
            if not c.c.strip() or ARABIC_MARKS.match(c.c):
                continue
            box = pymupdf.Rect(c.bbox)
            in_logo = any(box.intersects(b) for b in boxes)
            if not in_logo and not exp.in_edited_line(c):
                continue
            if removed_at.find(c.c, *c.origin) is not None:
                continue
            now = after_at.find(c.c, *c.origin)
            if now is not None:
                compare(c, now, "glyphs under the new logo" if in_logo else "glyphs left in place")
        # glyphs moved with their line: by how much of each is covered
        moved_to = set()
        for c, dx in exp.moves:
            if not c.c.strip() or ARABIC_MARKS.match(c.c):
                continue
            now = after_at.find(c.c, c.origin[0] + dx, c.origin[1])
            if now is None:
                continue
            moved_to.add(id(now))
            compare(c, now, "moved glyphs")
        # the new text against the text it replaces
        moved_ids = {id(c) for c, _dx in exp.moves}
        twins = {id(t) for c in exp.removed for t in getattr(c, "twins", ())}
        hits = _written_hits(achars, exp.written) if exp.written else []
        for y_lo, y_hi, x_lo, x_hi, _e in exp.lines:
            old = [c for c in exp.removed if y_lo <= c.origin[1] <= y_hi and c.c.strip()
                   and id(c) not in moved_ids and id(c) not in twins and not ARABIC_MARKS.match(c.c)]
            new = [h for _w, _x, _c, h in hits if h is not None and y_lo <= h.origin[1] <= y_hi
                   and id(h) not in moved_to and not ARABIC_MARKS.match(h.c)]
            if not old or not new:
                continue
            was_hidden = all(cov_b.hidden(c) for c in old)
            now = [cov_a.hidden(h) for h in new]
            hidden_lines += was_hidden
            if was_hidden and not all(now):
                problems.append(f"{where(pno, (y_lo + y_hi) / 2)}: {now.count(False)} new glyphs of a hidden "
                                f"text are visible")
            elif not was_hidden and any(now):
                problems.append(f"{where(pno, (y_lo + y_hi) / 2)}: {now.count(True)} new glyphs of a visible "
                                f"text are hidden ({''.join(h.c for h, gone in zip(new, now) if gone)!r})")
        problems.extend(f"{key} ({''.join(chs)!r})" for key, chs in changed.items())
    ok = not problems
    return Check("visibility", ok, True, "; ".join(problems[:5]) or "every glyph is as visible as before",
                 "הטקסט הערוך גלוי בדיוק כמו המקור" if ok else "טקסט מוסתר נחשף או טקסט גלוי הוסתר",
                 {"problems": problems[:20], "hidden_lines": hidden_lines})


def _scale_reader(doc: pymupdf.Document, pno: int):
    """Horizontal over vertical scale of the text matrix each character is
    drawn with (1.0 for plain text), from the page's content stream."""
    from . import fonts as fl
    from .pagecontent import PageContent

    try:
        page = doc[pno]
        pc = PageContent(doc, page, fl.PageFonts(doc, page))
    except Exception:  # noqa: BLE001
        return lambda ch: None

    def scale(ch) -> float | None:
        ref = pc.locate(ch)
        if ref is None or not ref.shape:
            return None
        a, b, c, d = ref.shape
        if abs(b) > 1e-6 * abs(a) or abs(c) > 1e-6 * abs(d) or a <= 0 or d <= 0:
            return None
        return a / d

    return scale


def _is_written(c, written) -> bool:
    for w in written:
        if abs(c.origin[1] - w.baseline) > 0.3:
            continue
        for x, ch in w.chars():
            if ch == c.c and abs(c.x0 - x) <= 0.3:
                return True
    return False


def _font_key(name: str) -> str:
    """'ABCDEE+Arial-BoldMT', 'Arial Bold', 'Arial,Bold' -> 'arialbold'."""
    import re as _re

    n = name.split("+", 1)[-1].lower()
    n = _re.sub(r"[\s,_-]", "", n)
    for suffix in ("psmt", "mt", "regular", "roman"):
        if n.endswith(suffix) and len(n) > len(suffix):
            n = n[: -len(suffix)]
    return n


def _hidden_writes(page: pymupdf.Page, achars: list, written: list, cover=None) -> set[int]:
    """ids of the writes the page paints over (a hidden duplicate label kept
    hidden): nothing of them can be seen, so nothing can collide visibly."""
    cover = cover or _coverage(page)
    seen: dict[int, list[bool]] = {}
    for w, _x, _c, hit in _written_hits(achars, written):
        if hit is not None:
            seen.setdefault(id(w), []).append(cover.hidden(hit))
    return {k for k, flags in seen.items() if flags and all(flags)}  # every glyph of it hidden


def check_geometry(after: pymupdf.Document, expect: dict[int, PageExpectation]) -> Check:
    problems = []
    for pno, exp in expect.items():
        page = after[pno]
        achars = _page_chars(page)
        cover = _coverage(page)
        hidden = _hidden_writes(page, achars, exp.written, cover)
        glyph_boxes = []
        for w in exp.written:
            if getattr(w, "shadow", False) or id(w) in hidden:
                continue
            for x, code, ch in zip(w.xs, w.codes, w.text):
                adv = w.font.advance(code) * w.size / 1000.0
                if not ch.strip():
                    continue
                glyph_boxes.append(pymupdf.Rect(x + 0.2 * adv, w.baseline - 0.6 * w.size, x + 0.8 * adv,
                                                w.baseline - 0.1 * w.size))
                if x < page.rect.x0 or x + adv > page.rect.x1:
                    problems.append(f"p{pno + 1}: new text leaves the page")
        if not glyph_boxes:
            continue
        span = pymupdf.Rect(glyph_boxes[0])
        for gb in glyph_boxes[1:]:
            span |= gb
        near = [c for c in achars if c.c.strip() and pymupdf.Rect(c.bbox).intersects(span)]
        others = [c for c in near if not _is_written(c, exp.written) and not cover.hidden(c)]
        for c in others:
            r = pymupdf.Rect(c.bbox)
            core = pymupdf.Rect(r.x0 + 0.25 * r.width, r.y0 + 0.3 * r.height, r.x1 - 0.25 * r.width,
                                r.y1 - 0.3 * r.height)
            if core.is_empty:
                continue
            for gb in glyph_boxes:
                if core.intersects(gb):
                    problems.append(f"p{pno + 1}: new text overlaps {c.c!r} at x={c.x0:.1f}")
                    break
        rules = textmodel.page_rules(page)
        for gb in glyph_boxes:
            for x, y0, y1 in rules.vertical:
                if gb.x0 < x < gb.x1 and y0 < gb.y1 and y1 > gb.y0:
                    problems.append(f"p{pno + 1}: new text crosses a vertical rule at x={x:.1f}")
                    break
    ok = not problems
    return Check("geometry", ok, False, "; ".join(problems[:5]) or "baseline and size kept; no overlaps",
                 "המיקום והגודל נשמרו, ואין חפיפה עם תוכן אחר" if ok else "הטקסט החדש חופף לתוכן אחר בעמוד",
                 {"problems": problems[:20]})


def _render(page: pymupdf.Page) -> np.ndarray:
    pix = page.get_pixmap(dpi=RASTER_DPI, alpha=False, colorspace=pymupdf.csRGB)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)


def check_raster(before: pymupdf.Document, after: pymupdf.Document, boxes: dict[int, list[pymupdf.Rect]],
                 pages: set[int] | None = None) -> Check:
    total_outside = 0
    per_page = {}
    scale = RASTER_DPI / 72.0
    for pno in sorted(pages) if pages is not None else range(before.page_count):
        a = _render(before[pno])
        b = _render(after[pno])
        if a.shape != b.shape:
            return Check("raster", False, True, f"page {pno + 1} changed size", "גודל העמוד השתנה")
        raw = np.abs(a.astype(np.int16) - b.astype(np.int16)).max(axis=2)
        diff = raw > PIXEL_TOLERANCE
        mask = np.zeros(diff.shape, dtype=bool)
        rot = before[pno].rotation_matrix  # renders are rotated; geometry is not
        for r in (pymupdf.Rect(b) * rot for b in boxes.get(pno, [])):
            pad = 2.5
            x0 = max(0, int((r.x0 - pad) * scale))
            y0 = max(0, int((r.y0 - pad) * scale))
            x1 = min(diff.shape[1], int((r.x1 + pad) * scale) + 1)
            y1 = min(diff.shape[0], int((r.y1 + pad) * scale) + 1)
            mask[y0:y1, x0:x1] = True
        outside = int(np.count_nonzero(diff & ~mask))
        inside = int(np.count_nonzero(diff & mask))
        noise = int(np.count_nonzero((raw > NOISE_FLOOR) & ~diff & ~mask))
        if outside or inside or noise:
            per_page[pno + 1] = {"outside": outside, "inside": inside, "antialias_noise": noise}
        total_outside += outside
    ok = total_outside == 0
    return Check("raster", ok, True,
                 f"{total_outside} changed pixels outside the edit regions at {RASTER_DPI} dpi",
                 "אין שום שינוי חזותי מחוץ לאזורי השינוי" if ok else "נמצא שינוי חזותי מחוץ לאזורי השינוי",
                 {"pages": per_page})


def qpdf_check(data: bytes) -> tuple[int | None, str]:
    exe = shutil.which(config.QPDF_BIN)
    if exe is None:
        return None, "qpdf not installed"
    with tempfile.NamedTemporaryFile(suffix=".pdf") as fh:
        fh.write(data)
        fh.flush()
        try:
            proc = subprocess.run([exe, "--check", fh.name], capture_output=True, timeout=60)
        except subprocess.TimeoutExpired:
            return 2, "qpdf timed out"
    return proc.returncode, (proc.stdout + proc.stderr).decode("utf-8", "replace")[-400:]


def check_structure(before: pymupdf.Document, after: pymupdf.Document, before_bytes: bytes,
                    after_bytes: bytes) -> Check:
    problems = []
    if before.page_count != after.page_count:
        problems.append(f"page count {before.page_count} -> {after.page_count}")
    code_after, out_after = qpdf_check(after_bytes)
    soft = False
    if code_after is None:
        soft = True
    elif code_after == 2:
        problems.append(f"qpdf --check failed: {out_after.strip()[-200:]}")
    elif code_after == 3:
        code_before, _ = qpdf_check(before_bytes)
        if code_before == 0:
            problems.append("qpdf --check reports new warnings")
    ok = not problems
    detail = "; ".join(problems) or ("page count unchanged; qpdf --check passes" if not soft else
                                     "page count unchanged; qpdf unavailable here")
    return Check("structure", ok, True, detail,
                 "מספר העמודים לא השתנה והקובץ תקין" if ok else "מבנה הקובץ נפגע", {})


def count_untagged_text(doc: pymupdf.Document, pages: set[int] | None = None) -> int:
    n = 0
    for pno in sorted(pages) if pages is not None else range(doc.page_count):
        page = doc[pno]
        for xref in page.get_contents():
            ops, _sections, _ = cs.walk(doc.xref_stream(xref) or b"")
            n += sum(1 for op in ops if op.mcid is None and not op.artifact)
    return n


def check_tags(before: pymupdf.Document, after: pymupdf.Document, tagged: bool,
               pages: set[int] | None = None, regressions: int = 0) -> Check:
    """New text must land in the marked-content section its source text had.

    Text that was untagged in the original stays untagged; that is not a
    regression. What fails the check is tagged text that ended up outside
    any tag."""
    if not tagged:
        return Check("tags", True, False, "input is not tagged", "הקובץ המקורי אינו מתויג (נגישות)", {})
    b = count_untagged_text(before, pages)
    a = count_untagged_text(after, pages)
    ok = regressions == 0
    return Check("tags", ok, False,
                 f"{regressions} glyphs of tagged text written untagged; untagged text operators {b} -> {a}",
                 "כל הטקסט החדש משויך לתגי הנגישות" if ok else "חלק מהטקסט החדש אינו מתויג לנגישות",
                 {"before": b, "after": a, "regressions": regressions})


def check_arabic_glyphs(lines: int, fallback: int) -> Check:
    """Arabic edits (0.5.3.7): every new letter drawn by the code the document
    itself draws that letter form with. A word the document's font could not
    draw went in the bundled OFL font: made, and worth a look."""
    ok = fallback == 0
    return Check("arabic_glyphs", ok, False,
                 f"{lines} Arabic lines edited with the document's own glyphs" if ok
                 else f"{fallback} of {lines} Arabic lines written in the bundled Arabic font",
                 "האותיות בערבית נכתבו בגופן של המסמך" if ok else
                 "מילה בערבית נכתבה בגופן חלופי, כי בגופן של המסמך חסרה צורת אות. כדאי לבדוק את השורה",
                 {"lines": lines, "fallback_lines": fallback})
