"""The PDF surgical editor.

For every line that carries an approved edit:

1. Lay the line out again from its characters: the replacement is anchored at
   the old right edge and baseline (Hebrew is right-aligned), the rest of
   the sentence to its left moves by the width difference (punctuation
   included), and a fill-in run of underscores absorbs the difference when
   there is one, so the far end of the line does not move.
2. Remove exactly the affected glyphs with a text-only redaction (graphics
   and images untouched).
3. Write the new glyphs with the document's own font resources (see
   fonts.py), in visual order, inside the marked-content section (MCID) the
   old glyphs came from, so tagged PDFs stay tagged.

A line that cannot be laid out safely is not touched; the occurrence is
reported as skipped with a Hebrew reason.
"""

from __future__ import annotations

import bisect
import hashlib
from dataclasses import dataclass, field

import pymupdf
from .. import arabic
from . import arabicwrite as aw
from . import bidiutil
from . import content as cs
from . import fonts as fl
from . import surgery
from . import pagecontent as pc
from .pagecontent import GlyphRef, JoinedContent, PageContent
from .match import PdfOccurrence
from .textmodel import Char, PageModel, Segment, SPACE_CHARS, drawn_lines, underlines_of

FILL_CHARS = set("_.…")
# Faux bold: the regular glyph stroked with its own colour at this fraction
# of the font size, on top of the fill (close to Arial Bold at form sizes).
FAUX_BOLD_STROKE = 0.035
FALLBACK_DIGITS_NOTE = "ספרות שחסרו בגופן המסמך נכתבו בגופן Liberation Sans, הזהה ל-Arial במידותיו"


def _numeric(text: str) -> bool:
    """A number as written: digits with the usual phone punctuation."""
    return any(c.isdigit() for c in text) and all(c.isdigit() or c in " -+*()./#\u2010\u2011\u2013" for c in text)


def _arial_like(font: str) -> bool:
    n = font.split("+", 1)[-1].lower().replace(" ", "")
    return n.startswith(("arial", "helvetica", "liberationsans"))


FAUX_BOLD_NOTE = "אותיות מודגשות שחסרו בגופן המודגש נכתבו מהגופן הרגיל של המסמך בהדגשה"
ARABIC_UNWRITABLE_HE = "בנוסח החדש בערבית יש ניקוד או אותיות שאי אפשר לכתוב בבטחה – מסומן לבדיקה ידנית"
ARABIC_LINE_REVIEW_HE = "שורה בערבית – מסומנת לבדיקה ידנית ואינה משתנה"
ARABIC_DIGITS_SLACK = 0.5  # pt (about 0.18 mm) a number on an Arabic line may grow or shrink by, nothing else moving
STOP_GAP_EM = 1.6
WORD_GAP_EM = 0.24  # a gap this wide between two glyphs reads as a word break (textmodel)
MAX_GROWTH_INTO_MARGIN = 0.0


@dataclass
class Write:
    font: fl.FontInfo
    codes: list[int]
    xs: list[float]  # left origin of each glyph, page space
    baseline: float
    size: float
    color: int
    mcid: int | None
    artifact: bool
    text: str  # visual order, for logs and QA
    shadow: bool = False  # the offset copy of a text drawn twice (Word's shadow effect)
    stroke: float = 0.0  # points of outline for faux bold (0: plain fill)
    # Horizontal and vertical factors on `size` (condensed text: Tz 80 or a
    # narrow Tm); both 1.0 for plain text.
    hs: float = 1.0
    vs: float = 1.0
    # The content-stream instruction of the glyph this write replaces or
    # moves (before removal), and the ET that closes its text object: the
    # write is drawn right there, keeping its place in the painting order.
    anchor: int | None = None
    et: int | None = None
    new: bool = False  # glyphs of new text (a replacement, an inserted line), not moved original glyphs

    def chars(self) -> list[tuple[float, str]]:
        return list(zip(self.xs, self.text))


@dataclass
class Skip:
    occurrence: PdfOccurrence
    reason: str
    reason_he: str
    code: str = "line_edit_failed"
    requested: bool = True  # False: made moot by another edit (its line is deleted)


@dataclass
class LineResult:
    seg: Segment
    remove: list[Char] = field(default_factory=list)
    writes: list[Write] = field(default_factory=list)
    boxes: list[pymupdf.Rect] = field(default_factory=list)
    ops: list[dict] = field(default_factory=list)
    expected: list[tuple[float, str]] = field(default_factory=list)
    # The line as the plan says it should read, in logical order: a kept
    # original character, or a requested new text (str).
    logical: list = field(default_factory=list)
    # The same with the original's word breaks: a kept character, a new text
    # (str), or None where the original reads a space it does not draw.
    words: list = field(default_factory=list)
    # Underlines (and strike-throughs) drawn as their own lines, moved with
    # the text they mark: (rect on the page, dx).
    decorations: list = field(default_factory=list)
    # Characters read from a glyph another character draws (the alef of a
    # lam-alef ligature): where they will read from, (x, char).
    riders: list = field(default_factory=list)
    arabic: bool = False  # the line has an Arabic edit
    # Arabic mark glyphs, moved with their letter (glyph, letter, dx) or gone with it
    mark_moves: list = field(default_factory=list)
    mark_removes: list = field(default_factory=list)
    arabic_fallback: bool = False  # an Arabic word written in the bundled font
    # Original glyphs redrawn further along the line: (character, dx). The QA
    # holds each to the visibility it had (hidden stays hidden, and so on).
    moves: list = field(default_factory=list)


class LineError(Exception):
    def __init__(self, reason: str, reason_he: str, deficit: float = 0.0, code: str = "line_edit_failed"):
        super().__init__(reason)
        self.reason = reason
        self.reason_he = reason_he
        self.deficit = deficit  # points of room missing, when that is the problem
        self.code = code  # stable reason_code (README, "Reason codes")


@dataclass
class PartEdit:
    occ: PdfOccurrence
    chars: list[Char]
    new_text: str
    is_cross_line: bool = False
    # Arabic (arabicwrite): only the part that changes is drawn; the op
    # reports the whole occurrence part, before and as written.
    arabic: bool = False
    before: str = ""
    after: str = ""
    glyphs: list | None = None  # the new text's (letters, form), shaped in its line (arabicwrite.Edit)


@dataclass
class TraceInfo:
    """Per-character link to its text-showing operator (MCID, artifact)."""

    by_char: dict[int, tuple[int | None, bool]]
    mapped: bool


def trace_info(page: pymupdf.Page, model: PageModel) -> TraceInfo:
    """Link each character to the marked-content section of the operator that
    drew it.

    A MuPDF span is matched to a text-showing operator by font and by where
    the operator starts drawing (Word positions every run with Tm), with
    MuPDF's sequence number only as a tie-breaker: the two counts drift on
    some files.
    """
    try:
        ops, _sections, _ = cs.walk(page.read_contents())
        fonts = {f[4]: f[3].split("+", 1)[-1] for f in page.get_fonts(full=True)}
        trace = page.get_texttrace()
    except Exception:  # noqa: BLE001
        return TraceInfo({}, False)
    to_page = page.transformation_matrix
    grid: dict[tuple[int, int], list[tuple[cs.TextOp, float, float]]] = {}
    for op in ops:
        if op.origin is None:
            continue
        pt = pymupdf.Point(op.origin) * to_page
        grid.setdefault((int(pt.x // 2), int(pt.y // 2)), []).append((op, pt.x, pt.y))
    index: dict[tuple[int, int, int], tuple[int | None, bool]] = {}
    # MuPDF splits one operator into several spans (by bidi run); they share
    # the operator's sequence number, and the leftmost glyph of the group is
    # where the operator starts.
    groups: dict[int, list[dict]] = {}
    for span in trace:
        if span["chars"]:
            groups.setdefault(span["seqno"], []).append(span)
    matched = 0
    for seqno, spans in groups.items():
        chars = [c for sp in spans for c in sp["chars"]]
        font = spans[0]["font"]
        sx = min(c[2][0] for c in chars)
        sy = chars[0][2][1]
        best = None
        for gx in (-1, 0, 1):
            for gy in (-1, 0, 1):
                for op, x, y in grid.get((int(sx // 2) + gx, int(sy // 2) + gy), ()):
                    if abs(x - sx) > 1.0 or abs(y - sy) > 1.0 or fonts.get(op.font, "") != font:
                        continue
                    score = abs(op.seqno - seqno)
                    if best is None or score < best[0]:
                        best = (score, op)
        if best is None:
            continue
        matched += 1
        op = best[1]
        for ucs, _gid, origin, _bbox in chars:
            index[(ucs, round(origin[0] * 4), round(origin[1] * 4))] = (op.mcid, op.artifact)
    mapped = bool(groups) and matched >= 0.9 * len(groups)
    # Exact glyph positions, where font metrics are known, win over the
    # span-level match above.
    exact = _glyph_index(page)
    by_char: dict[int, tuple[int | None, bool]] = {}
    for seg in model.segments:
        for ch in seg.chars:
            hit = None
            rx, ry = round(ch.origin[0] * 4), round(ch.origin[1] * 4)
            for dx in (0, -1, 1):
                for dy in (0, -1, 1):
                    hit = exact.get((ch.c, rx + dx, ry + dy))
                    if hit is not None:
                        break
                if hit is not None:
                    break
            if hit is None:
                hit = index.get((ord(ch.c), rx, ry))
            if hit is not None:
                by_char[id(ch)] = hit
    total = sum(len(seg.chars) for seg in model.segments)
    mapped = mapped or (total > 0 and len(by_char) >= 0.9 * total)
    return TraceInfo(by_char, mapped)


def _glyph_index(page: pymupdf.Page) -> dict[tuple[str, int, int], tuple[int | None, bool]]:
    doc = page.parent
    metrics, unicode_of = {}, {}
    pf = fl.PageFonts(doc, page)
    for xref, _ext, _type, base, resource, _enc, *_ in page.get_fonts(full=True):
        metrics[resource] = surgery.load_metrics(doc, xref)
        info = pf.load(xref, resource, base)
        unicode_of[resource] = info.to_unicode if info else {}
    out: dict[tuple[str, int, int], tuple[int | None, bool]] = {}
    to_page = page.transformation_matrix
    for sxref in page.get_contents():
        data = doc.xref_stream(sxref) or b""
        ops, _sections, instrs = cs.walk(data)
        by_start = {op.instr.start: (op.mcid, op.artifact) for op in ops}
        for idx, glyphs, font in surgery.glyphs_of(instrs, metrics, to_page):
            if not glyphs:
                continue
            tag = by_start.get(instrs[idx].start, (None, False))
            umap = unicode_of.get(font or "", {})
            for g in glyphs:
                uni = umap.get(g.code)
                if uni is None or len(uni) != 1:
                    continue
                out[(uni, round(g.origin[0] * 4), round(g.origin[1] * 4))] = tag
    return out


def split_new_text(new_text: str, old_parts: list[str]) -> list[str]:
    """Distribute replacement words over the lines the old text spanned,
    head on the first line."""
    if len(old_parts) == 1:
        return [new_text]
    words = new_text.split()
    old_counts = [len(p.split()) for p in old_parts]
    out = []
    remaining = words
    for i, count in enumerate(old_counts):
        lines_left = len(old_counts) - i - 1
        if lines_left == 0:
            take = len(remaining)
        else:
            take = max(1 if remaining else 0, min(count, len(remaining) - lines_left))
        out.append(" ".join(remaining[:take]))
        remaining = remaining[take:]
    return out


class PageEditor:
    def __init__(self, doc: pymupdf.Document, page: pymupdf.Page, model: PageModel, tagged: bool,
                 convention: str = bidiutil.VISUAL, arabic_glyphs: aw.ArabicGlyphs | None = None):
        self.convention = convention
        self.arabic_glyphs = arabic_glyphs
        self._moving_arabic = False  # the line being planned has an Arabic edit: its Arabic glyphs move
        self._riders: set[int] = set()  # ids of characters drawn by another character's glyph
        self.doc = doc
        self.page = page
        self.model = model
        self.tagged = tagged
        self.fonts = fl.PageFonts(doc, page)
        self.content = PageContent(doc, page, self.fonts)
        self._refs: dict[int, GlyphRef | None] = {}
        self._taken: set[tuple[int, int]] = set()  # glyphs already given to a character
        self._trace: TraceInfo | None = None
        self._cover = None  # visibility.Coverage of the page, on first need
        self.removal_method = ""
        self.tag_regressions = 0  # glyphs from tagged content written outside any tag
        self.notes_he: list[str] = []
        self.lines: list[LineResult] = []
        self.skipped: list[Skip] = []
        self.applied: list[PdfOccurrence] = []
        xs = [s.x0 for s in model.segments if s.text.strip()]
        self.text_left = min(xs) if xs else page.rect.x0 + 36

    # ------------------------------------------------------------------ planning

    def plan(self, occurrences: list[PdfOccurrence]) -> None:
        line_deletes = [o for o in occurrences if o.scope == "line"]
        occurrences = [o for o in occurrences if o.scope != "line"]
        doomed: dict[int, tuple[Segment, list[PdfOccurrence]]] = {}
        for occ in line_deletes:
            parts = occ.parts
            if not parts:
                self.skipped.append(Skip(occ, "no characters", "לא נמצאו התווים של המופע", "chars_not_found"))
                continue
            for seg, _chars in parts:
                doomed.setdefault(id(seg), (seg, []))[1].append(occ)
        if doomed:
            # A line that goes takes every other edit on it along.
            keep = []
            for occ in occurrences:
                if any(id(seg) in doomed for seg, _c in occ.parts):
                    self.skipped.append(Skip(occ, "the line is deleted", "השורה כולה נמחקת", "overlaps_other_edit",
                                             requested=False))
                else:
                    keep.append(occ)
            occurrences = keep
        self._plan_regular(occurrences)
        for seg, occs in doomed.values():
            self.lines.append(self._plan_line_delete(seg, occs))
        self.applied.extend(o for o in line_deletes if o.parts)

    def _plan_line_delete(self, seg: Segment, occs: list[PdfOccurrence]) -> LineResult:
        """delete_text with scope "line": every glyph of the line goes; the
        space it took stays blank."""
        res = LineResult(seg)
        res.remove = list(seg.chars) + [t for c in seg.chars for t in c.twins]
        ink = [c for c in seg.chars if c.c not in SPACE_CHARS]
        size = max((c.size for c in ink), default=seg.size)
        box = _ink(pymupdf.Rect(min(c.bbox[0] for c in seg.chars), min(c.bbox[1] for c in seg.chars),
                                max(c.bbox[2] for c in seg.chars), max(c.bbox[3] for c in seg.chars)), size)
        res.boxes.append(box)
        for occ in occs:
            res.ops.append({
                "occurrence_id": occ.id, "rule_id": occ.rule_id, "type": "delete_text", "scope": "line",
                "page": self.page.number + 1, "before": seg.text.strip(), "after": "", "bbox": _rect_list(box),
                "method": "removed_line", "font": None, "cross_line": len(occ.parts) > 1, **occ.pair_fields(),
            })
        res.expected = []
        res.logical = []
        return res

    def _plan_regular(self, occurrences: list[PdfOccurrence]) -> None:
        by_seg: dict[int, list[PartEdit]] = {}
        segs: dict[int, Segment] = {}
        occ_segs: dict[str, list[int]] = {}
        for occ in occurrences:
            parts = occ.parts
            if not parts:
                self.skipped.append(Skip(occ, "no characters", "לא נמצאו התווים של המופע", "chars_not_found"))
                continue
            old_texts = [_logical_text(seg, chars) for seg, chars in parts]
            new_parts = split_new_text(occ.replacement or "", old_texts)
            occ_segs[occ.id] = []
            for (seg, chars), new_text in zip(parts, new_parts):
                if self.arabic_glyphs is not None and arabic.is_arabic(occ.text):
                    part = self._arabic_part(occ, seg, chars, new_text, len(parts) > 1)
                    if part is None:
                        continue  # this line of the occurrence reads as planned already
                else:
                    part = PartEdit(occ, chars, new_text, len(parts) > 1)
                by_seg.setdefault(id(seg), []).append(part)
                segs[id(seg)] = seg
                occ_segs[occ.id].append(id(seg))
        failed_occ: dict[str, LineError] = {}
        results: dict[int, LineResult] = {}
        for key, parts in by_seg.items():
            try:
                try:
                    results[key] = self._plan_line(segs[key], parts)
                except LineError as err:
                    if err.deficit <= 0:
                        raise
                    # Make room by tightening the word gaps before the edit, as a
                    # justified line would.
                    results[key] = self._plan_line(segs[key], parts, extra_right=err.deficit + 0.4)
            except LineError as err:
                for part in parts:
                    failed_occ.setdefault(part.occ.id, err)
        # An occurrence split over two lines is all-or-nothing.
        changed = True
        while changed:
            changed = False
            for occ_id, keys in occ_segs.items():
                if occ_id in failed_occ:
                    for key in keys:
                        if key in results:
                            res = results.pop(key)
                            for op in res.ops:
                                if op["occurrence_id"] != occ_id:
                                    failed_occ.setdefault(op["occurrence_id"], LineError(
                                        "line shared with a failed edit", "השורה משותפת לשינוי שנכשל",
                                        code="line_shared_with_failed_edit"))
                            changed = True
        seen = set()
        for occ in occurrences:
            if occ.id in seen:
                continue
            seen.add(occ.id)
            if occ.id in failed_occ:
                err = failed_occ[occ.id]
                self.skipped.append(Skip(occ, err.reason, err.reason_he, err.code))
            elif occ.id in occ_segs:
                self.applied.append(occ)
        self.lines = list(results.values())

    def _plan_line(self, seg: Segment, parts: list[PartEdit], extra_right: float = 0.0) -> LineResult:
        if not seg.rtl:
            raise LineError("left-to-right line", "שורה בכיוון משמאל לימין אינה נתמכת", code="ltr_line")
        chars = seg.chars
        index = {id(c): i for i, c in enumerate(chars)}
        self._moving_arabic = any(p.arabic for p in parts)
        spans = []
        for part in parts:
            idx = sorted(index[id(c)] for c in part.chars if id(c) in index)
            gaps = idx[-1] - idx[0] + 1 - len(idx) if idx else 0
            if part.arabic and idx and gaps:
                # an Arabic mark MuPDF reads among the letters is no gap
                gaps -= sum(1 for i in range(idx[0], idx[-1] + 1)
                            if pc.ARABIC_MARK.match(chars[i].c) and i not in set(idx))
            if not idx or gaps:
                raise LineError("match is not contiguous on the line", "המופע אינו רציף בשורה",
                                code="match_not_contiguous")
            a, b = idx[0], idx[-1]
            if part.new_text == "" :
                # The whole word moves to the other line: take one adjacent space with it.
                if a > 0 and chars[a - 1].c in SPACE_CHARS:
                    a -= 1
                elif b + 1 < len(chars) and chars[b + 1].c in SPACE_CHARS:
                    b += 1
            spans.append((a, b, part))
        spans.sort(key=lambda t: -t[0])
        for (a1, _b1, _p1), (_a2, b2, _p2) in zip(spans, spans[1:]):
            if b2 >= a1:
                raise LineError("overlapping edits", "שינויים חופפים בשורה", code="overlapping_edits")
        res = LineResult(seg)
        shadow_writes: list[Write] = []
        shift = 0.0
        moved: list[tuple[Char, float]] = []
        cursor = spans[0][1] + 1  # chars right of the first edit stay put
        keep_right = list(range(cursor, len(chars)))
        anchor_gain = 0.0
        if extra_right > 0:
            moved.extend(self._compress_right(chars, keep_right, extra_right))
            anchor_gain = extra_right
        for k, (a, b, part) in enumerate(spans):
            if k > 0:
                prev_a = spans[k - 1][0]
                shift = self._move_between(chars, b, prev_a, shift, moved)
            old = chars[a:b + 1]
            right = max(c.x1 for c in old)
            seen = self._visible_right(old) if k == 0 else None
            if seen is not None:
                right = seen
            x_right = right + shift + (anchor_gain if k == 0 else 0.0)
            x_left_old = min(c.x0 for c in old) + shift
            if part.arabic and not part.new_text and a > 0 and chars[a - 1].c not in SPACE_CHARS \
                    and old[0].c not in SPACE_CHARS and old[-1].c not in SPACE_CHARS:
                # A deleted word with no space glyph beside it: the gap before it
                # (the word break the extraction infers) closes too, or two
                # breaks would read as one wide one.
                gap = chars[a].x0 - chars[a - 1].x1
                if gap > WORD_GAP_EM * max(chars[a].size, chars[a - 1].size):
                    x_left_old -= gap
            if part.new_text:
                ref = _style_char(old)
                hs, vs = self._hv(ref)
                if part.arabic:
                    choice, visual = self._arabic_choice(part.new_text, old, ref, _space_advance(old, ref.size) / hs,
                                                         part.glyphs)
                    why = ""
                    if choice.method == "fallback_font":
                        res.arabic_fallback = True
                else:
                    visual = bidiutil.visual(part.new_text, self.convention)
                    choice, why = fl.choose(self.fonts, ref.span.font, visual, ref.size,
                                            _space_advance(old, ref.size) / hs)
                if part.occ.arabic_digits and (choice is None or choice.method != "embedded_font"):
                    raise LineError("a number on an Arabic line the run's own font cannot draw",
                                    ARABIC_LINE_REVIEW_HE, code="arabic_review_only")
                if choice is None and part.occ.kind == "version_label":
                    choice = self._fallback_choice(visual, ref)
                elif choice is None and _numeric(part.new_text) and _arial_like(ref.span.font):
                    # A new phone number in an Arial line: digits the subset
                    # lacks are drawn in Liberation Sans, Arial's metric twin.
                    choice = self._fallback_choice(visual, ref, note=FALLBACK_DIGITS_NOTE)
                if choice is None:
                    raise LineError(why, "הגופן המוטמע במסמך חסר אותיות הדרושות לנוסח החדש",
                                    code="font_missing_glyphs")
                advances = [a * hs for a in choice.advances]
                x0 = x_right - sum(advances)
                xs, codes, drawn, x = [], [], [], x0
                ink_boxes = []
                for ch, code, adv in zip(visual, choice.codes, advances):
                    if code is not None:
                        xs.append(x)
                        codes.append(code)
                        drawn.append(ch)
                        if ch.strip():
                            ink_boxes.append((x, x + adv))
                    x += adv
                self._check_unburied(old, ref, ink_boxes, ref.size * vs)
                mcid, artifact = self._mcid(old)
                stroke = FAUX_BOLD_STROKE * ref.size if choice.faux_bold else 0.0
                if choice.faux_bold:
                    self.notes_he.append(FAUX_BOLD_NOTE)
                twin = _twin_style(old)
                if twin is not None:
                    tdx, tdy, tch = twin
                    tmcid, tart = self._tag_of(tch)
                    shadow_writes.append(Write(choice.font, list(codes), [x + tdx for x in xs], ref.origin[1] + tdy,
                                               ref.size * getattr(choice, "size_scale", 1.0), tch.span.color,
                                               tmcid, tart, "".join(drawn), shadow=True,
                                               stroke=stroke, hs=hs, vs=vs, anchor=self._anchor(tch)))
                res.writes.append(Write(choice.font, codes, xs, ref.origin[1],
                                        ref.size * getattr(choice, "size_scale", 1.0), ref.span.color,
                                        mcid, artifact, "".join(drawn), stroke=stroke, hs=hs, vs=vs,
                                        anchor=self._anchor(ref), new=True))
                new_left = x0
                method = choice.method
                font_name = choice.font.family
            else:
                new_left = x_right
                method, font_name = "removed", None
            res.remove.extend(old)
            res.remove.extend(t for c in old for t in c.twins)
            delta = new_left - x_left_old
            if part.occ.arabic_digits:
                # On an Arabic line nothing else moves: a number as wide as the
                # old one (within ARABIC_DIGITS_SLACK) is drawn over it, the line stays put.
                if abs(delta) > ARABIC_DIGITS_SLACK:
                    raise LineError(f"a number on an Arabic line {delta:+.2f} pt wider than the old one",
                                    ARABIC_LINE_REVIEW_HE, code="arabic_review_only")
                delta = 0.0
            size = max(c.size for c in old)
            res.boxes.append(_ink(pymupdf.Rect(min(c.bbox[0] for c in old), min(c.bbox[1] for c in old),
                                               max(c.bbox[2] for c in old), max(c.bbox[3] for c in old)), size))
            res.boxes.append(_ink(pymupdf.Rect(min(new_left, x_right), min(c.bbox[1] for c in old),
                                               max(new_left, x_right), max(c.bbox[3] for c in old)), size))
            res.ops.append({
                "occurrence_id": part.occ.id, "rule_id": part.occ.rule_id,
                "type": ("bump_version_label" if part.occ.kind == "version_label"
                         else "delete_text" if part.occ.scope else "replace_text"),
                **({"scope": part.occ.scope} if part.occ.scope else {}),
                "page": self.page.number + 1, "before": part.before if part.arabic else _logical_text(seg, old),
                "after": part.after if part.arabic else part.new_text,
                "bbox": _rect_list(res.boxes[-2] | res.boxes[-1]), "method": method, "font": font_name,
                "cross_line": part.is_cross_line, **part.occ.pair_fields(),
            })
            shift += delta
        # The rest of the sentence, to the left of the last edit. It never
        # leaves the clip region (often an invisible table cell) the edited
        # text is drawn in.
        edit_ref = self.ref(chars[spans[-1][0]])
        edit_clip = edit_ref.clip if edit_ref is not None else None
        last_a = spans[-1][0]
        rest = list(range(last_a - 1, -1, -1))
        stop = -1
        absorber: tuple[int, int] | None = None
        i_iter = 0
        while i_iter < len(rest):
            i = rest[i_iter]
            ch = chars[i]
            right_neighbor = chars[i + 1]
            gap = right_neighbor.x0 - ch.x1
            if gap > STOP_GAP_EM * max(ch.size, right_neighbor.size) and not (ch.c in SPACE_CHARS):
                stop = i
                break
            ref = self.ref(ch)
            if ref is not None and edit_clip is not None and ref.clip is not None and \
                    not _same_clip(ref.clip, edit_clip) and ch.c not in SPACE_CHARS:
                stop = i
                break
            if not self._movable(ch, chars[i - 1] if i > 0 else None):
                # Arabic glyphs are shaped (one letter, several glyphs), so they are
                # never redrawn; neither is a glyph whose code cannot be recovered.
                # A glyph the engine cannot redraw (e.g. a Wingdings checkbox) ends the
                # movable part of the line; what lies beyond it stays where it is.
                stop = i
                break
            if ch.c in FILL_CHARS:
                j = i
                while j - 1 >= 0 and chars[j - 1].c == ch.c and chars[j].x0 - chars[j - 1].x1 < 0.6 * ch.size:
                    j -= 1
                if i - j + 1 >= 3:
                    absorber = (j, i)
                    stop = j - 1
                    break
            moved.append((ch, shift))
            i_iter += 1
        if shift > 0.01 and stop >= 0 and absorber is None:
            # The rest of the line closes up towards the shorter text, but stops
            # at a glyph that cannot move: never inside a word, or the word
            # comes apart («למקו   ם»). Its part that could move stays too.
            stop, moved = self._stop_between_words(chars, stop, last_a, moved)
        stop, moved = self._carry_decorations(seg, chars, stop, last_a, moved, res)
        if abs(shift) > 0.01 and absorber is None:
            # Trailing whitespace at the far end does not need to move.
            while moved and moved[-1][0].c in SPACE_CHARS and moved[-1][1] == shift:
                moved.pop()
        # A number drawn over a number on an Arabic line (within ARABIC_DIGITS_SLACK of its
        # width, nothing moving) takes no room the old one did not have.
        in_place = all(part.occ.arabic_digits for _a, _b, part in spans)
        try:
            if not in_place:
                self._check_room(seg, res.writes, moved, absorber, stop, edit_clip)
        except LineError as room_err:
            if not (shift < -0.01 and absorber is None):
                raise
            # Not enough room to push the rest of the line out: tighten its word
            # gaps instead, so its far end stays where it was. If that cannot
            # work either, the original error (with its deficit) lets the
            # caller try tightening the words before the edit.
            rest_ids = {id(chars[i]) for i in range(0, last_a)}
            try:
                squeezed = self._compress_left([c for c, _dx in moved if id(c) in rest_ids], shift)
            except LineError:
                raise room_err from None
            moved = [(c, dx) for c, dx in moved if id(c) not in rest_ids] + squeezed
            self._check_room(seg, res.writes, moved, absorber, stop, edit_clip)
        self._check_moves_keep_visibility(moved)
        if any(p.occ.arabic_digits for _a, _b, p in spans) and \
                any(abs(dx) > 0.01 and ch.c.strip() for ch, dx in moved):
            raise LineError("a glyph of an Arabic line would move", ARABIC_LINE_REVIEW_HE, code="arabic_review_only")
        if absorber is not None and abs(shift) > 0.01:
            j, i = absorber
            run = chars[j:i + 1]
            if any(c.twins for c in run):
                raise LineError("fill-in line drawn twice", "קו מילוי מעוצב", code="styled_fill_line")
            x0 = run[0].x0
            x1 = run[-1].x1 + shift
            if x1 - x0 < max(3 * (run[0].x1 - run[0].x0), 0.4 * (run[-1].x1 - run[0].x0)):
                raise LineError("fill-in line would become too short", "קו המילוי יתקצר יותר מדי",
                                code="fill_line_too_short")
            res.remove.extend(run)
            res.writes.extend(self._fill_run(run, x0, x1))
            res.boxes.append(_ink(pymupdf.Rect(x0, min(c.bbox[1] for c in run), max(run[-1].x1, x1),
                                               max(c.bbox[3] for c in run)), run[0].size))
        shifted: list[Write] = []
        in_order = sorted(moved, key=lambda t: t[0].x0)
        if self._moving_arabic:
            in_order = self._drawing_order(in_order)
            # Arabic marks go by their glyphs: MuPDF reads a mark at a place of
            # its own, or not at all. Each moves or goes with the letter it is
            # drawn over.
            for c in res.remove:
                if pc.ARABIC_MARK.match(c.c):
                    self._riders.add(id(c))
            res.mark_moves, res.mark_removes = self._mark_glyphs(seg, moved, res.remove)
            if any(self.ref(c) is None for c in res.remove if c.c not in SPACE_CHARS and id(c) not in self._riders):
                raise LineError("an Arabic glyph that cannot be found in the drawing", ARABIC_UNWRITABLE_HE,
                                code="arabic_review_only")
        for ch, dx in in_order:
            if abs(dx) <= 0.01:
                continue
            if id(ch) in self._riders:
                res.remove.append(ch)
                res.riders.append((ch.x0 + dx, ch.c))
                continue
            if self._moving_arabic and pc.ARABIC_MARK.match(ch.c):
                self._riders.add(id(ch))  # its glyph is moved by _mark_glyphs, not by the character
                continue
            for twin in ch.twins:
                shadow_writes.append(self._rewrite_char(twin, dx, shadow=True))
                res.remove.append(twin)
            if ch.c in SPACE_CHARS and self.ref(ch) is None and \
                    fl.choose(self.fonts, ch.span.font, ch.c, ch.size)[0] is None:
                continue  # a space MuPDF inferred from a gap: nothing is drawn there
            w = self._rewrite_char(ch, dx)
            last = shifted[-1] if shifted else None
            if (last is not None and last.font is w.font and last.size == w.size and last.color == w.color
                    and last.mcid == w.mcid and abs(last.baseline - w.baseline) < 0.01
                    and (last.hs, last.vs) == (w.hs, w.vs) and last.anchor == w.anchor and last.new == w.new):
                last.codes.extend(w.codes)
                last.xs.extend(w.xs)
                last.text += w.text
            else:
                shifted.append(w)
            res.remove.append(ch)
            res.moves.append((ch, dx))
            res.boxes.append(_ink(pymupdf.Rect(ch.bbox) | pymupdf.Rect(ch.bbox[0] + dx, ch.bbox[1], ch.bbox[2] + dx,
                                                                         ch.bbox[3]), ch.size))
        res.writes.extend(shifted)
        for ref, letter, dx in res.mark_moves:
            font = self.fonts.by_resource(ref.resource)
            label = self.content.unicode_of.get(ref.resource, {}).get(ref.code)
            if font is None or not label:
                raise LineError("an Arabic mark that cannot be redrawn", ARABIC_UNWRITABLE_HE,
                                code="arabic_review_only")
            hs, vs = self._hv(letter)
            res.writes.append(Write(font, [ref.code], [ref.origin[0] + dx], ref.origin[1], letter.size,
                                    letter.span.color, ref.mcid, ref.artifact, label, hs=hs, vs=vs,
                                    anchor=ref.instr))
            res.boxes.append(_ink(pymupdf.Rect(ref.origin[0] - 1, letter.bbox[1], ref.origin[0] + dx + 1,
                                               letter.bbox[3]), letter.size))
        # Shadows first: the original drew them under the main text.
        res.writes = shadow_writes + res.writes
        removed = {id(c) for c in res.remove}
        expected = [(c.x0, c.c) for c in chars if id(c) not in removed] + list(res.riders)
        for w in res.writes:
            if not w.shadow:
                expected.extend(w.chars())
        res.expected = sorted(expected)
        res.logical = _logical_tokens(seg, [(chars[a:b + 1], part.new_text) for a, b, part in spans])
        res.arabic = self._moving_arabic
        res.words = _logical_tokens(seg, [(chars[a:b + 1], part.new_text) for a, b, part in spans], breaks=True)
        del keep_right
        return res

    def _move_between(self, chars: list[Char], b: int, prev_a: int, shift: float,
                      moved: list[tuple[Char, float]]) -> float:
        """Move the characters between two edits of a line by the right one's
        change, as far as the clip region (a table cell) that edit is drawn
        in: a Hebrew cell and the Arabic cell beside it on one baseline are
        laid out apart, and a glyph pushed out of its cell's clip would not
        show. The left edit itself in another cell than the right one (each
        name at its own cell's inner edge, nothing of either cell between
        them) does not move either. Returns the shift that applies from there
        to the left."""
        cell = self._clip_from(chars, prev_a, 1)
        for i in range(prev_a - 1, b, -1):
            ch = chars[i]
            own = self.ref(ch)
            if cell is not None and own is not None and own.clip is not None and ch.c not in SPACE_CHARS \
                    and not _same_clip(own.clip, cell):
                for j in range(i, b, -1):
                    moved.append((chars[j], 0.0))
                return 0.0
            if cell is not None and shift < -0.01 and ch.c not in SPACE_CHARS and ch.x0 + shift < cell[0] - 0.5:
                raise LineError("no room in the table cell for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                                code="no_room")
            moved.append((ch, shift))
        left = self._clip_from(chars, b, -1)
        if cell is not None and left is not None and not _same_clip(left, cell):
            return 0.0
        return shift

    def _clip_from(self, chars: list[Char], start: int, step: int) -> tuple | None:
        """The clip region of the first drawn glyph from `start` on, going
        `step` (+1 rightwards into an edit that starts there, -1 leftwards
        into one that ends there)."""
        i = start
        while 0 <= i < len(chars):
            ch = chars[i]
            if ch.c not in SPACE_CHARS:
                ref = self.ref(ch)
                return ref.clip if ref is not None else None
            i += step
        return None

    def _coverage(self):
        if self._cover is None:
            from .visibility import Coverage

            self._cover = Coverage(self.page)
        return self._cover

    def _visible_right(self, old: list[Char]) -> float | None:
        """Where the visible part of the old text ends on the right, when a
        picture or box painted later hides its right end (an emblem placed
        over the first word of the heading beside it): the new text ends
        there, or the picture would hide its first letters too. None when
        nothing hides the right end, or when the whole text is hidden (it
        stays hidden)."""
        ink = sorted((c for c in old if c.c.strip()), key=lambda c: c.x1)
        if not ink:
            return None
        cover = self._coverage()
        if not cover.hidden(ink[-1]):
            return None
        free = [c for c in ink if not cover.glyph_covers(c)]
        if not free:
            return None
        return max(c.x1 for c in free)

    def _check_unburied(self, old: list[Char], ref: Char, glyphs: list[tuple[float, float]], size: float) -> None:
        """No letter of the new text is hidden more than the old text was by a
        picture or box the page paints over the line: a third of a letter out
        of sight is a letter the reader misses. Text the page covers evenly
        (a box over the bottom of a whole label) stays as covered as it was;
        text it hides wholly stays hidden."""
        cover = self._coverage()
        if not cover.fills:
            return
        seq = cover.seqno(ref)
        if seq is None:
            return
        ink = [c for c in old if c.c.strip()]
        if ink and all(cover.hidden(c) for c in ink):
            return
        was = min((cover.glyph_share(c) for c in ink), default=0.0)
        y = ref.origin[1]
        for gx0, gx1 in glyphs:
            now = cover.share(pymupdf.Rect(gx0, y - 0.78 * size, gx1, y + 0.24 * size), seq)
            if now >= 0.3 and now > was + 0.05:
                raise LineError("the new text would be drawn under something painted over the line",
                                "אין מקום לנוסח החדש: משהו שמצויר על השורה היה מסתיר חלק ממנו", code="no_room")

    def _check_moves_keep_visibility(self, moved: list[tuple[Char, float]]) -> None:
        """The rest of the line moves with the edit only if no glyph of it
        comes out from under something painted over the line, or goes under
        it: words an emblem was put over stay hidden, and visible ones stay
        visible (t5619: «המקרים» under the emblem, a longer name before it).
        By how much of each glyph is covered: one that ends up (or started) a
        third covered may change by no more than 5 points."""
        from .visibility import moved_cover_change

        cover = self._coverage()
        if not cover.fills:
            return
        for ch, dx in moved:
            if abs(dx) <= 0.01 or not ch.c.strip() or pc.ARABIC_MARK.match(ch.c):
                continue
            if cover.hidden(ch) != cover.hidden(ch, dx) or \
                    moved_cover_change(cover.glyph_share(ch), cover.glyph_share(ch, dx)):
                raise LineError("the rest of the line would move from under, or under, something painted over it",
                                "אין מקום לנוסח החדש: שאר השורה היה זז אל מתחת למשהו שמצויר עליה, או יוצא מתחתיו",
                                code="no_room")

    def _stop_between_words(self, chars: list[Char], stop: int, last_a: int,
                            moved: list[tuple[Char, float]]) -> tuple[int, list[tuple[Char, float]]]:
        """When the walk stopped inside a word, the whole word stays put: the
        new stop is the word's last glyph towards the edit."""
        def joined(i: int) -> bool:  # chars[i] and chars[i + 1] belong to one word
            a, b = chars[i], chars[i + 1]
            if a.c in SPACE_CHARS or b.c in SPACE_CHARS:
                return False
            if pc.ARABIC_MARK.match(a.c) or pc.ARABIC_MARK.match(b.c):
                return True  # a mark sits on a letter of the word
            return b.x0 - a.x1 <= WORD_GAP_EM * max(a.size, b.size) and _is_arabic(a.c) == _is_arabic(b.c)

        if stop + 1 >= last_a or not joined(stop):
            return stop, moved
        end = stop
        while end + 1 < last_a and joined(end):
            end += 1
        keep = {id(chars[i]) for i in range(stop + 1, end + 1)}
        return end, [(c, dx) for c, dx in moved if id(c) not in keep]

    def _carry_decorations(self, seg: Segment, chars: list[Char], stop: int, last_a: int,
                           moved: list[tuple[Char, float]], res: LineResult):
        """An underline drawn as its own line under moving text moves with it.
        One that cannot (its drawing not found, or the text under it moving
        apart) keeps its text where it is: the rest of the line stops at that
        text's word."""
        index = {id(c): i for i, c in enumerate(chars)}
        removed = {id(c) for c in res.remove}
        for rect in self._decorations(seg):
            under = [i for i, c in enumerate(chars)
                     if c.c not in SPACE_CHARS and rect.x0 < (c.x0 + c.x1) / 2 < rect.x1]
            if not under:
                continue
            if any(id(chars[i]) in removed for i in under):
                raise LineError("the edited text is underlined", "לא ניתן לשנות טקסט מסומן בקו תחתון",
                                code="styled_text")
            dx_of = {id(c): dx for c, dx in moved}
            shifts = {round(dx_of.get(id(chars[i]), 0.0), 3) for i in under}
            if shifts == {0.0}:
                continue
            if len(shifts) == 1 and self._decoration_ref(rect) is not None:
                dx = shifts.pop()
                size = max(chars[i].size for i in under)
                res.decorations.append((rect, dx))
                res.boxes.append(_ink(rect, size))
                res.boxes.append(_ink(pymupdf.Rect(rect.x0 + dx, rect.y0, rect.x1 + dx, rect.y1), size))
                continue
            # The underlined text cannot move with its line: it stays where it
            # is, and so does the rest of the line beyond it.
            inside = [i for i in under if i < last_a]
            if not inside:
                raise LineError("underlined text would move apart from its line",
                                "לא ניתן לשנות טקסט מסומן בקו תחתון", code="styled_text")
            stop = max(stop, max(inside))
            moved = [(c, dx) for c, dx in moved if index.get(id(c), last_a) > stop]
            if stop + 1 < last_a:
                stop, moved = self._stop_between_words(chars, stop, last_a, moved)
        return stop, moved

    def _decorations(self, seg: Segment) -> list[pymupdf.Rect]:
        """Underlines and strike-throughs of this line's text, drawn as lines."""
        if not hasattr(self, "_drawn_lines"):
            self._drawn_lines = drawn_lines(self.page)
        return underlines_of(self._drawn_lines, seg.chars, seg.baseline, seg.size)

    def _decoration_ref(self, rect: pymupdf.Rect):
        """The content-stream operators drawing `rect`, if they can be moved."""
        return self.content.find_rule(rect)

    def _check_room(self, seg: Segment, writes: list[Write], moved, absorber, stop: int,
                    clip: tuple | None = None) -> None:
        """Text may grow to the left only into free space: never across a table
        rule, another field on the same baseline or the page's text margin."""
        if absorber is not None:
            return
        xs = [c.x0 + dx for c, dx in moved if c.c not in SPACE_CHARS and abs(dx) > 0.01]
        xs.extend(min(w.xs) for w in writes if w.xs)
        if not xs:
            return
        left = min(xs)
        solid = [c.x0 for c in seg.chars if c.c not in SPACE_CHARS]
        orig_left = min(solid) if solid else seg.x0
        if stop < 0 and left >= orig_left - 0.05:
            return
        limit = self._left_limit(seg, stop, clip)
        if left < limit - 0.05:
            raise LineError("no room on the line for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                            deficit=limit - left, code="no_room")

    def _compress_right(self, chars: list[Char], idxs: list[int], gain: float) -> list[tuple[Char, float]]:
        """Shift the words right of the first edit towards the line start by
        shrinking every word gap in proportion, so the edit gains `gain` pt."""
        if not idxs:
            raise LineError("no room on the line for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                            code="no_room")
        gaps: list[tuple[int, float]] = []  # (index of the char left of the gap, width)
        first = idxs[0]
        prev = chars[first - 1] if first > 0 else None
        for j in idxs:
            ch = chars[j]
            if ch.c in SPACE_CHARS:
                gaps.append((j, max(ch.x1 - ch.x0, 0.0)))
            elif prev is not None and prev.c not in SPACE_CHARS and ch.x0 - prev.x1 > 0.15 * ch.size:
                gaps.append((j - 1, ch.x0 - prev.x1))
            prev = ch
        # the gap between the edit and the first word right of it counts too
        lead = chars[first].x0 - chars[first - 1].x1 if first > 0 else 0.0
        if lead > 0.15 * chars[first].size and chars[first].c not in SPACE_CHARS:
            gaps.append((first - 1, lead))
        total = sum(w for _j, w in gaps)
        if total <= 0 or gain > 0.35 * total:
            raise LineError("no room on the line for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                            code="no_room")
        f = gain / total
        out = []
        for j in idxs:
            # every gap at or right of this char closes a little, pulling it right
            dx = f * sum(w for gj, w in gaps if gj >= j)
            if dx > 0.01:
                out.append((chars[j], dx))
        return out

    def _compress_left(self, rest: list[Char], shift: float) -> list[tuple[Char, float]]:
        """Move the rest of a line left by up to |shift| without moving its far
        (left) end: each word gap gives up the same fraction of its width."""
        rest = sorted(rest, key=lambda c: c.x0)
        if not rest:
            raise LineError("no room on the line for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                            code="no_room")
        gaps_left: list[float] = []  # cumulative gap width left of each char
        total = 0.0
        prev = None
        for ch in rest:
            if prev is not None:
                if ch.c in SPACE_CHARS:
                    total += max(ch.x1 - ch.x0, 0.0)
                elif prev.c not in SPACE_CHARS and ch.x0 - prev.x1 > 0.15 * ch.size:
                    total += ch.x0 - prev.x1
            gaps_left.append(total)
            prev = ch
        need = -shift
        if total <= 0 or need > 0.35 * total:
            raise LineError("no room on the line for the longer text", "אין מספיק מקום בשורה לנוסח הארוך יותר",
                            code="no_room")
        return [(ch, shift * g / total) for ch, g in zip(rest, gaps_left) if abs(shift * g / total) > 0.01]

    def _left_limit(self, seg: Segment, stop: int, clip: tuple | None = None) -> float:
        limit = max(self.page.rect.x0 + 18.0, self.text_left - MAX_GROWTH_INTO_MARGIN)
        if stop >= 0:
            limit = max(limit, seg.chars[stop].x1 + 0.3 * seg.size)
        ymid = seg.baseline - 0.35 * seg.size
        for x, y0, y1 in self.model.rules.vertical:
            if x < seg.x0 and y0 - 0.5 <= ymid <= y1 + 0.5:
                limit = max(limit, x + 0.25 * seg.size)
        for other in self.model.segments:
            if other is seg or abs(other.baseline - seg.baseline) > 0.6 * seg.size:
                continue
            if other.x1 <= seg.x0 + 0.5:
                limit = max(limit, other.x1 + 0.3 * seg.size)
        # New and moved glyphs are drawn where the edited ones were, under
        # the same clip (a table cell, or Word's rectangle round one run):
        # nothing may grow past its left edge. (The rest of the line beyond
        # that clip never moves; see _plan_line.)
        if clip:
            limit = max(limit, clip[0] + 0.2)
        return limit

    def ref(self, ch: Char) -> GlyphRef | None:
        key = id(ch)
        if self._moving_arabic and pc.ARABIC_MARK.match(ch.c):
            return None  # an Arabic mark goes by its glyph (_mark_glyphs), never by where MuPDF reads it
        if key not in self._refs:
            ref = self.content.locate(ch, self._taken)
            if ref is not None:
                self._taken.add((ref.instr, ref.glyph))
            self._refs[key] = ref
        return self._refs[key]

    @property
    def trace(self) -> TraceInfo:
        if self._trace is None:
            self._trace = trace_info(self.page, self.model) if self.tagged else TraceInfo({}, False)
        return self._trace

    def _tag_of(self, ch: Char) -> tuple[int | None, bool]:
        ref = self.ref(ch)
        if ref is not None:
            return ref.mcid, ref.artifact
        if not self.tagged:
            return None, False
        return self.trace.by_char.get(id(ch), (None, False))

    def _mcid(self, chars: list[Char]) -> tuple[int | None, bool]:
        for ch in reversed(chars):
            tag = self._tag_of(ch)
            if tag[0] is not None or tag[1]:
                return tag
        return (None, False)

    def _fallback_choice(self, visual: str, ref: Char, note: str | None = None) -> fl.Choice | None:
        """A new version label is new text: digits the subset lacks come from
        the bundled fallback font (Liberation Sans has Arial's digit widths)."""
        from . import fallback

        missing = {c for c in visual if c.strip()}
        bold = "bold" in ref.span.font.lower()
        info = fallback.embed(self.doc, self.page, missing, bold=bold, convention=self.convention)
        if info is None:
            return None
        codes = [info.from_unicode.get(c) for c in visual]
        if any(c is None for c, ch in zip(codes, visual) if ch.strip()):
            return None
        advances = [info.advance(c) * ref.size / 1000.0 if c is not None else 0.278 * ref.size
                    for c in codes]
        self.notes_he.append(note or fallback.NOTE_HE)
        return fl.Choice(info, "fallback_font", codes, advances, sum(advances))

    # ------------------------------------------------------------------ Arabic (arabicwrite)

    def _arabic_part(self, occ: PdfOccurrence, seg: Segment, chars: list[Char], new_text: str,
                     cross: bool) -> PartEdit | None:
        """One line of an Arabic occurrence as the edit that changes only what
        changes; None when that line reads as planned already."""
        ids = {id(c) for c in chars}
        pos = [k for k, c in enumerate(seg.logical) if c is not None and id(c) in ids]
        seq = seg.logical[pos[0]:pos[-1] + 1] if pos else []
        before = " ".join(arabic.fold_presentation("".join(
            " " if c is None else c.c for c in seq if c is None or not aw.is_mark(c.c))).split())
        edit = aw.minimal_edit(seq, new_text, seg.chars)
        if edit is not None and not edit.chars and not edit.text:
            return None
        if edit is not None and edit.text and self._arabic_codes(edit.text, edit.chars, 10.0, 2.0, edit.glyphs) is None:
            # The document's font cannot draw the change: the words it touches
            # are written whole, in the bundled font.
            words = aw.minimal_edit(seq, new_text, seg.chars, whole_words=True)
            if words is not None and words.chars:
                return PartEdit(occ, words.chars, words.text, cross, True, before, words.written, words.glyphs)
            return PartEdit(occ, [c for c in chars if not aw.is_mark(c.c)], edit.written, cross, True, before,
                            edit.written)
        letters = [c for c in chars if not aw.is_mark(c.c)]  # marks go by their glyphs (_mark_glyphs)
        if edit is None:
            return PartEdit(occ, letters, new_text, cross, True, before, new_text)
        return PartEdit(occ, edit.chars, edit.text, cross, True, before, edit.written, edit.glyphs)

    def _arabic_resource(self, old: list[Char]) -> str | None:
        counts: dict[str, int] = {}
        for c in old:
            if _is_arabic(c.c) and not aw.is_mark(c.c):
                ref = self.ref(c)
                if ref is not None:
                    counts[ref.resource] = counts.get(ref.resource, 0) + 1
        return max(counts.items(), key=lambda kv: kv[1])[0] if counts else None

    def _arabic_codes(self, text: str, old: list[Char], size: float, space_adv: float, glyphs: list | None = None):
        """`text` drawn with the font of the old Arabic glyphs, each letter in
        its form (`glyphs`, shaped in the line; else `text` shaped alone) by
        the codes the document itself draws them with: (font, codes, what each
        reads as, advances) in visual order; None when the font has no code
        for one of the forms."""
        res = self._arabic_resource(old)
        font = self.fonts.by_resource(res) if res is not None else None
        if font is None or self.arabic_glyphs is None:
            return None
        glyphs = glyphs if glyphs is not None else aw.glyphs_of(text)
        shaped = aw.presentation(glyphs)
        codes: list[int | None] = []
        labels: list[str] = []
        adv: list[float] = []
        for k in aw.visual_order(shaped, self.convention):
            letters, form = glyphs[k]
            if letters in SPACE_CHARS or letters.isspace():
                code = font.from_unicode.get(" ")
                codes.append(code)
                labels.append(" ")
                adv.append(font.advance(code) * size / 1000.0 if code is not None else space_adv)
                continue
            if form is None:
                code, label = font.from_unicode.get(letters), letters
            else:
                code, label = self.arabic_glyphs.code(font.xref, letters, form, self.page.number)
            if code is None or label is None:
                return None
            codes.append(code)
            labels.append(label)
            adv.append(font.advance(code) * size / 1000.0)
        return font, codes, "".join(labels), adv

    def _arabic_choice(self, text: str, old: list[Char], ref: Char, space_adv: float,
                       glyphs: list | None = None) -> tuple[fl.Choice, str]:
        """New Arabic text: the document's own glyphs, else the bundled font.
        Returns the choice and what each glyph reads as (visual order)."""
        if arabic.has_marks(text) or arabic.unshapeable(text):
            raise LineError("Arabic text with diacritics or letters the shaper does not know",
                            ARABIC_UNWRITABLE_HE, code="arabic_review_only")
        glyphs = glyphs if glyphs is not None else aw.glyphs_of(text)
        got = self._arabic_codes(text, old, ref.size, space_adv, glyphs)
        if got is not None:
            font, codes, labels, adv = got
            return fl.Choice(font, "embedded_font", codes, adv, sum(adv)), labels
        shaped = aw.presentation(glyphs)
        order = aw.visual_order(shaped, self.convention)
        serif, bold = aw.is_serif(ref.span.font), "bold" in ref.span.font.lower()
        info = aw.embed_fallback(self.doc, self.page, set(shaped), serif, bold)
        if info is None:
            raise LineError("no font has the Arabic letter forms", "הגופן המוטמע במסמך חסר אותיות הדרושות לנוסח החדש",
                            code="font_missing_glyphs")
        codes = [info.from_unicode.get(shaped[k]) for k in order]
        if any(c is None for c, k in zip(codes, order) if shaped[k] not in SPACE_CHARS):
            raise LineError("no font has the Arabic letter forms", "הגופן המוטמע במסמך חסר אותיות הדרושות לנוסח החדש",
                            code="font_missing_glyphs")
        scale = self._fallback_scale(glyphs, text, old, info)
        adv = [info.advance(c) * ref.size * scale / 1000.0 if c is not None else space_adv for c in codes]
        choice = fl.Choice(info, "fallback_font", codes, adv, sum(adv))
        choice.size_scale = scale  # type: ignore[attr-defined]
        return choice, "".join(shaped[k] for k in order)

    def _fallback_scale(self, glyphs: list, text: str, old: list[Char], info: fl.FontInfo) -> float:
        """The bundled font at the document's size draws wider letters than
        most document fonts: scaled so the letters both fonts have take the
        width the document's own take (0.7 to 1.05)."""
        res = self._arabic_resource(old)
        font = self.fonts.by_resource(res) if res is not None else None
        if font is None or self.arabic_glyphs is None:
            return 1.0
        doc_w = fb_w = 0.0
        n = 0
        for letters, form in glyphs:
            if form is None:
                continue
            code, _label = self.arabic_glyphs.code(font.xref, letters, form, self.page.number)
            gid = info.from_unicode.get(arabic.PRESENTATION.get((letters, form), letters))
            if code is None or gid is None:
                continue
            doc_w += font.advance(code)
            fb_w += info.advance(gid)
            n += 1
        if n < 3 or fb_w <= 0:
            return 1.0
        return max(0.7, min(1.05, doc_w / fb_w))

    def _mark_glyphs(self, seg: Segment, moved: list[tuple[Char, float]], removed: list[Char]):
        """The Arabic mark glyphs of the line, each with the letter it is drawn
        over: those over a moving letter move with it, those over a removed
        letter go. Returns ([(glyph, letter, dx)], [glyph]). A mark over no
        letter, inside the part of the line that changes, cannot be placed:
        the line is not edited."""
        letters = [c for c in seg.chars if c.c not in SPACE_CHARS and not pc.ARABIC_MARK.match(c.c)]
        if not letters:
            return [], []
        shift = {id(c): dx for c, dx in moved if abs(dx) > 0.01}
        gone = {id(c) for c in removed}
        changing = [c for c in letters if id(c) in shift or id(c) in gone]
        lo = min((c.x0 for c in changing), default=0.0) - 0.5
        hi = max((c.x1 for c in changing), default=0.0) + 0.5
        size = max(c.size for c in letters)
        moves, removes = [], []
        for ref in self.content.mark_refs:
            if (ref.instr, ref.glyph) in self._taken or abs(ref.origin[1] - seg.baseline) > 0.4 * size:
                continue
            if not (seg.x0 - 0.5 <= ref.origin[0] <= seg.x1 + 0.5):
                continue
            over = [c for c in letters if c.x0 - 0.3 <= ref.origin[0] <= c.x1 + 0.3]
            if not over:
                # drawn beside its letter (a mark placed by a negative advance): the nearest one
                near = min(letters, key=lambda o: min(abs(o.x0 - ref.origin[0]), abs(o.x1 - ref.origin[0])))
                if min(abs(near.x0 - ref.origin[0]), abs(near.x1 - ref.origin[0])) <= 0.6 * near.size:
                    over = [near]
                elif changing and lo <= ref.origin[0] <= hi:
                    raise LineError("an Arabic mark over no letter", ARABIC_UNWRITABLE_HE, code="arabic_review_only")
                else:
                    continue
            c = min(over, key=lambda o: abs((o.x0 + o.x1) / 2 - ref.origin[0]))
            if id(c) in gone:
                self._taken.add((ref.instr, ref.glyph))
                removes.append(ref)
            elif id(c) in shift:
                self._taken.add((ref.instr, ref.glyph))
                moves.append((ref, c, shift[id(c)]))
        return moves, removes

    def _is_rider(self, ch: Char, left: Char | None) -> bool:
        """A character read from the glyph of the one before it (the alef of a
        lam-alef ligature that maps to two letters): it moves with that glyph."""
        if left is None or ch.x1 - ch.x0 > 0.05 or abs(left.x1 - ch.x0) > 0.3:
            return False
        ref = self.ref(left)
        if ref is None:
            return False
        label = self.content.unicode_of.get(ref.resource, {}).get(ref.code) or ""
        if len(label) > 1 and ch.c in label[1:]:
            self._riders.add(id(ch))
            return True
        return False

    def _movable(self, ch: Char, left: Char | None = None) -> bool:
        if ch.c in SPACE_CHARS:
            return True
        if _is_arabic(ch.c):
            # Moved glyph for glyph (the very code, by its font resource) on a
            # line with an Arabic edit; never otherwise.
            if not self._moving_arabic:
                return False
            if pc.ARABIC_MARK.match(ch.c):
                return True  # its glyph moves with the letter it is drawn over (_mark_glyphs)
            ref = self.ref(ch)
            if ref is not None:
                return self.fonts.by_resource(ref.resource) is not None
            return self._is_rider(ch, left)
        if self.ref(ch) is not None and self.fonts.by_resource(self.ref(ch).resource) is not None:
            return True
        return fl.choose(self.fonts, ch.span.font, ch.c, ch.size)[0] is not None

    def _rewrite_char(self, ch: Char, dx: float, shadow: bool = False) -> Write:
        mcid, artifact = self._tag_of(ch)
        ref = self.ref(ch)
        hs, vs = self._hv(ch)
        font = self.fonts.drawable(ref.resource) if ref is not None else None
        if ref is not None and font is not None:
            # The very glyph that was there: same font resource, same code. An
            # Arabic mark at its glyph's own origin (MuPDF reads it elsewhere).
            mark = pc.ARABIC_MARK.match(ch.c)
            x, y = (ref.origin if mark else ch.origin)
            return Write(font, [ref.code], [x + dx], y, ch.size, ch.span.color, mcid,
                         artifact, ch.c, shadow, hs=hs, vs=vs, anchor=ref.instr)
        if ref is not None:
            # its code is known, its font is not: never another glyph in its place
            raise LineError(f"cannot redraw {ch.c!r}: font {ref.resource} unreadable",
                            "לא ניתן להזיז תו בשורה (גופן)", code="glyph_not_reencodable")
        same = [e for e in self.fonts.entries if e[2] == ch.span.font or e[2].split("+", 1)[-1] == ch.span.font]
        altered = [info for info in self.fonts.by_basefont(ch.span.font) if ch.c in info.altered]
        if altered:
            # A digit or mark of a font whose map the drawing check altered
            # (T90659's «.» draws «1»): new text never takes that code, but the
            # glyph moved here is the one the original drew with it. Only when
            # that is certain: one font of that name on the page, one code for
            # the character; else which glyph was there is not known.
            info = altered[0]
            if len({e[0] for e in same}) == 1 and sum(1 for u in info.to_unicode.values() if u == ch.c) == 1:
                return Write(info, [info.altered[ch.c]], [ch.origin[0] + dx], ch.origin[1], ch.size,
                             ch.span.color, mcid, artifact, ch.c, shadow, hs=hs, vs=vs, anchor=self._anchor(ch))
            raise LineError(f"cannot re-encode {ch.c!r}: which glyph of {ch.span.font} drew it is unknown",
                            "לא ניתן להזיז תו בשורה (גופן)", code="glyph_not_reencodable")
        from .glyphshape import DIGITS, PUNCT

        if ch.c in DIGITS or ch.c in PUNCT:
            # A digit or mark re-encoded through the map: only when the glyph
            # that was there is certain, one font of that name with one code
            # for it. Duplicates draw other digits (T90659 F7's «1»: «one» and
            # «six»; t91517 Arial,Bold «1»: «one», «five», «seven»).
            # one font object, however many resource dicts name it (the page and a form XObject)
            infos = self.fonts.by_basefont(ch.span.font)
            if (len({e[0] for e in same}) != 1 or len({i.xref for i in infos}) != 1
                    or sum(1 for u in infos[0].to_unicode.values() if u == ch.c) != 1):
                raise LineError(f"cannot re-encode {ch.c!r}: {ch.span.font} has no single code for it",
                                "לא ניתן להזיז תו בשורה (גופן)", code="glyph_not_reencodable")
        choice, why = fl.choose(self.fonts, ch.span.font, ch.c, ch.size)
        if choice is None or choice.codes[0] is None:
            raise LineError(f"cannot re-encode {ch.c!r}: {why}", "לא ניתן להזיז תו בשורה (גופן)",
                            code="glyph_not_reencodable")
        # re-encoded through the map: its digits and marks are read by the QA like new text
        return Write(choice.font, [choice.codes[0]], [ch.origin[0] + dx], ch.origin[1], ch.size, ch.span.color,
                     mcid, artifact, ch.c, shadow, hs=hs, vs=vs, anchor=self._anchor(ch), new=True)

    def _drawn_at(self, ch: Char) -> tuple:
        if pc.ARABIC_MARK.match(ch.c):
            return (1 << 30, ch.seq)  # read by MuPDF at a place of its own: never located
        ref = self.ref(ch)
        return (ref.instr, ref.glyph) if ref is not None else (1 << 30, ch.seq)

    def _drawing_order(self, items: list[tuple[Char, float]]) -> list[tuple[Char, float]]:
        """Glyphs that share a position (an Arabic mark and its letter): the
        letter first, then its mark, otherwise as they were drawn. MuPDF reads
        a mark from the glyph drawn before it, and drops one that opens a
        text object."""
        out: list[tuple[Char, float]] = []
        k = 0
        while k < len(items):
            e = k + 1
            while e < len(items) and items[e][0].x0 - items[e - 1][0].x0 < 0.05:
                e += 1
            cluster = items[k:e]
            if len(cluster) > 1:
                cluster = sorted(cluster, key=lambda t: (bool(pc.ARABIC_MARK.match(t[0].c)), self._drawn_at(t[0])))
            out.extend(cluster)
            k = e
        return out

    def _anchor(self, ch: Char) -> int | None:
        ref = self.ref(ch)
        return ref.instr if ref is not None else None

    def _hv(self, ch: Char) -> tuple[float, float]:
        """Horizontal and vertical factors of the glyph's text matrix on its
        nominal size: (1, 1) for plain text, narrower for condensed text."""
        ref = self.ref(ch)
        shape = ref.shape if ref is not None else None
        if not shape or ch.size <= 0:
            return 1.0, 1.0
        a, b, c, d = shape
        if abs(b) > 1e-6 * abs(a) or abs(c) > 1e-6 * abs(d) or a <= 0 or d <= 0:
            return 1.0, 1.0  # rotated, skewed or mirrored: written as before
        hs, vs = a / ch.size, d / ch.size
        if abs(hs - 1.0) < 0.005 and abs(vs - 1.0) < 0.005:
            return 1.0, 1.0
        return hs, vs

    def _fill_run(self, run: list[Char], x0: float, x1: float) -> list[Write]:
        ch = run[0]
        hs, vs = self._hv(ch)
        choice, why = fl.choose(self.fonts, ch.span.font, ch.c, ch.size)
        if choice is None:
            raise LineError(f"cannot redraw the fill-in line: {why}", "לא ניתן לצייר מחדש את קו המילוי",
                            code="fill_line_unredrawable")
        adv = choice.width * hs
        if adv <= 0.1 or choice.codes[0] is None:
            raise LineError("fill character has no width", "לא ניתן לצייר מחדש את קו המילוי",
                            code="fill_line_unredrawable")
        n = max(1, int((x1 - x0) / adv + 0.999))
        # Evenly spaced, each step at most one advance: a continuous line with
        # no two glyphs stacked almost on top of each other.
        step = (x1 - adv - x0) / (n - 1) if n > 1 else 0.0
        xs = [x0 + k * step for k in range(n)]
        mcid, artifact = self._tag_of(ch)
        return [Write(choice.font, choice.codes * n, sorted(xs), ch.origin[1], ch.size, ch.span.color, mcid,
                      artifact, ch.c * n, hs=hs, vs=vs, anchor=self._anchor(ch))]

    # ------------------------------------------------------------------ execution

    def execute(self) -> None:
        if not self.lines:
            return
        page = self.page
        writes = [w for line in self.lines for w in line.writes]
        # The ET closing each anchor's text object, counted from the start:
        # removal rewrites text operators but never adds or drops a BT/ET.
        ets = [i for i, ins in enumerate(self.content.instrs) if ins.op == "ET"]
        for w in writes:
            if w.anchor is None:
                continue
            glyphs = self.content.glyphs.get(w.anchor)
            # every clip the drawing knows, a rectangle drawn as lines included
            clip = (glyphs[0].path_clip or glyphs[0].clip) if glyphs else None
            if clip is not None and not _inside_clip(w, clip):
                # Its text object's clip (Word clips each run) would cut it:
                # draw it on top of the page instead, as before.
                w.anchor = None
                continue
            k = bisect.bisect_left(ets, w.anchor)
            w.et = k if k < len(ets) else None
        for line in self.lines:
            # A removed letter drawn by the glyph before it (the alef of a
            # lam-alef ligature) has no glyph of its own: that glyph goes, when
            # it is removed too.
            chars = line.seg.chars
            at = {id(c): i for i, c in enumerate(chars)}
            gone = {id(c) for c in line.remove}
            for ch in line.remove:
                i = at.get(id(ch))
                if i and id(ch) not in self._riders and ch.c not in SPACE_CHARS and self.ref(ch) is None \
                        and id(chars[i - 1]) in gone:
                    self._is_rider(ch, chars[i - 1])
        targets = [ch for line in self.lines for ch in line.remove if id(ch) not in self._riders]
        refs = [self.ref(ch) for ch in targets]
        marks = [ref for line in self.lines for ref, _c, _dx in line.mark_moves] + \
            [ref for line in self.lines for ref in line.mark_removes]
        if all(r is not None or ch.c in SPACE_CHARS for r, ch in zip(refs, targets)):
            self.content.remove([r for r in refs if r is not None] + marks)
            done, why = True, ""
        else:
            if marks:
                # Arabic marks go by their glyphs whatever removes the letters:
                # a redaction never takes a zero-width mark (t92655 kept the
                # shadda of «مؤسّسة» over the new «للتأمين»).
                self.content.remove(marks)
            done, why = surgery.remove_chars(self.doc, page, targets, self.fonts)
        self.removal_method = "content_stream"
        if not done:
            # Fall back to MuPDF's text redaction; it rewrites the whole page
            # stream, which the raster check then has to vouch for.
            self.removal_method = f"redaction ({why})"
            for ch in targets:
                page.add_redact_annot(_shrink(ch), fill=False)
            page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE,
                                  graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                                  text=pymupdf.PDF_REDACT_TEXT_REMOVE)
        self._ensure_fonts(writes)
        self._emit(writes)

    def _ensure_fonts(self, writes: list[Write]) -> None:
        """Redaction drops font resources that no longer draw anything; put
        back the ones the new text uses."""
        present = {f[4] for f in self.page.get_fonts(full=True)}
        for w in writes:
            name = w.font.resource
            if name in present:
                continue
            self.doc.xref_set_key(self.page.xref, f"Resources/Font/{name}", f"{w.font.xref} 0 R")
            present.add(name)

    def _emit(self, writes: list[Write]) -> None:
        """Draw the writes where their glyphs were drawn: right after the text
        object (ET) of the glyph each one replaces or moves, so anything the
        page paints later still paints over it (a white box over a hidden
        duplicate label, a table cell over a footer). In a tagged file that
        place must lie inside the write's marked-content section; when it
        does not, the write goes at the end of its section. Writes with no
        known place are appended to the page."""
        doc, page = self.doc, self.page
        page_to_pdf = ~page.transformation_matrix
        joined = JoinedContent(doc, page)
        _ops, sections, instrs = cs.walk(joined.data)
        ets = [ins for ins in instrs if ins.op == "ET"]
        ctm_at = _ctm_before(instrs)
        stream_ok = self.removal_method == "content_stream"
        after_et: dict[int, list[Write]] = {}
        at_emc: dict[int, list[Write]] = {}
        loose: list[Write] = []
        for w in writes:
            et = ets[w.et] if stream_ok and w.et is not None and w.et < len(ets) else None
            if self.tagged and w.mcid is not None:
                sec = cs.section_by_mcid(sections, w.mcid)
                if sec is None or sec.emc_start is None:
                    # the section was not found after removal: tagged text goes untagged
                    if not w.shadow:
                        self.tag_regressions += len(w.codes)
                    loose.append(w)
                elif et is not None and sec.bdc_end <= et.start and et.end <= sec.emc_start:
                    after_et.setdefault(w.et, []).append(w)
                else:
                    at_emc.setdefault(w.mcid, []).append(w)
            elif not self.tagged and et is not None:
                after_et.setdefault(w.et, []).append(w)
            elif self.tagged and w.artifact and et is not None and _in_artifact(sections, et):
                after_et.setdefault(w.et, []).append(w)  # inside the same /Artifact section
            else:
                loose.append(w)
        inserts: list[tuple[int, int, bytes]] = []
        for k, group in sorted(after_et.items()):
            et = ets[k]
            ctm = ctm_at.get(et.start, cs.IDENTITY)
            plain = [w for w in group if not (w.artifact and not self.tagged)]
            art = [w for w in group if w.artifact and not self.tagged]
            body = b""
            if plain:
                body += _snippet(plain, page_to_pdf, ctm)
            if art:
                body += b"/Artifact BMC" + _snippet(art, page_to_pdf, ctm) + b"EMC\n"
            inserts.append((et.end, et.end, body))
        for mcid, group in at_emc.items():
            sec = cs.section_by_mcid(sections, mcid)
            ctm = ctm_at.get(sec.emc_start, cs.IDENTITY)
            inserts.append((sec.emc_start, sec.emc_start, _snippet(group, page_to_pdf, ctm)))
        # Underlines move with their text: the very operator that drew each one,
        # its x shifted.
        line_ctm = pc.ctm_before(instrs)
        for line in self.lines:
            for rect, dx in line.decorations:
                found = pc.find_rule_ops(instrs, line_ctm, page.transformation_matrix, rect)
                for ins, kind, xs in found or []:
                    try:
                        v = [float(o) for o in ins.operands]
                    except (TypeError, ValueError):
                        continue
                    v[0] += dx * xs
                    inserts.append((ins.start, ins.end, (" ".join(_fmt(o) for o in v) + f" {kind}").encode()))
        if inserts:
            joined.apply(inserts)
        if loose:
            artifact = [w for w in loose if w.artifact]
            plain = [w for w in loose if not w.artifact]
            body = b""
            if plain:
                body += _snippet(plain, page_to_pdf, cs.IDENTITY)
            if artifact:
                body += b"/Artifact BMC\n" + _snippet(artifact, page_to_pdf, cs.IDENTITY) + b"EMC\n"
            if not page.is_wrapped:
                page.wrap_contents()
            xref = doc.get_new_xref()
            doc.update_object(xref, "<<>>")
            doc.update_stream(xref, body)
            contents = page.get_contents()
            doc.xref_set_key(page.xref, "Contents", "[" + " ".join(f"{x} 0 R" for x in contents + [xref]) + "]")


def _inside_clip(w: Write, clip: tuple) -> bool:
    if not w.xs:
        return True
    x0 = min(w.xs)
    x1 = max(x + w.font.advance(code) * w.size * w.hs / 1000.0 for x, code in zip(w.xs, w.codes))
    return x0 >= clip[0] - 0.5 and x1 <= clip[2] + 0.5 and clip[1] - 0.5 <= w.baseline <= clip[3] + 0.5


def _in_artifact(sections: list[cs.Section], ins: cs.Instr) -> bool:
    return any(sec.tag == "Artifact" and sec.emc_start is not None and sec.bdc_end <= ins.start
               and ins.end <= sec.emc_start for sec in sections)


def _ctm_before(instrs: list[cs.Instr]) -> dict[int, tuple]:
    """CTM in effect at the start of each instruction."""
    out = {}
    stack: list[tuple] = []
    ctm = cs.IDENTITY
    for ins in instrs:
        out[ins.start] = ctm
        if ins.op == "q":
            stack.append(ctm)
        elif ins.op == "Q":
            if stack:
                ctm = stack.pop()
        elif ins.op == "cm" and len(ins.operands) == 6:
            try:
                ctm = cs.mat_mul(tuple(float(v) for v in ins.operands), ctm)
            except (TypeError, ValueError):
                pass
    return out


def _invert(m: tuple) -> tuple:
    a, b, c, d, e, f = m
    det = a * d - b * c
    if abs(det) < 1e-12:
        return cs.IDENTITY
    ia, ib, ic, id_ = d / det, -b / det, -c / det, a / det
    return (ia, ib, ic, id_, -(e * ia + f * ic), -(e * ib + f * id_))


def _fmt(v: float) -> str:
    s = f"{v:.4f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _snippet(writes: list[Write], page_to_pdf: pymupdf.Matrix, ctm: tuple) -> bytes:
    inv = _invert(ctm)
    # line width is in user space: undo the CTM's scale
    scale = abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) ** 0.5 or 1.0
    lines = ["q", "BT", "0 Tc 0 Tw 100 Tz 0 Ts 0 Tr"]
    current = None
    mode = 0
    for w in writes:
        r, g, b = ((w.color >> 16) & 255) / 255.0, ((w.color >> 8) & 255) / 255.0, (w.color & 255) / 255.0
        if current != (w.font.resource, w.color):
            lines.append(f"/{w.font.resource} 1 Tf")
            lines.append(f"{_fmt(r)} {_fmt(g)} {_fmt(b)} rg")
            current = (w.font.resource, w.color)
        if w.stroke > 0:
            lines.append(f"{_fmt(r)} {_fmt(g)} {_fmt(b)} RG {_fmt(w.stroke / scale)} w 0 j 2 Tr")
            mode = 2
        elif mode:
            lines.append("0 Tr")
            mode = 0
        # Consecutive glyphs at their natural advance share one Tm.
        runs: list[tuple[float, list[int]]] = []
        expect = None
        for x, code in zip(w.xs, w.codes):
            if expect is not None and abs(x - expect) < 0.01 and runs:
                runs[-1][1].append(code)
            else:
                runs.append((x, [code]))
            expect = x + w.font.advance(code) * w.size * w.hs / 1000.0
        for x, codes in runs:
            p = pymupdf.Point(x, w.baseline) * page_to_pdf
            trm = (w.size * w.hs, 0.0, 0.0, w.size * w.vs, p.x, p.y)
            tm = cs.mat_mul(trm, inv)
            lines.append(" ".join(_fmt(v) for v in tm) + f" Tm <{w.font.hex(codes)}> Tj")
    lines += ["ET", "Q", ""]
    return ("\n" + "\n".join(lines)).encode("latin-1")


def _twin_style(chars: list[Char]) -> tuple[float, float, Char] | None:
    """Offset and style of the second copy when text is drawn twice (shadow).

    None when no character has a twin; LineError when only some do or the
    offsets disagree (that is not a shadow the engine can reproduce).
    """
    solid = [c for c in chars if c.c not in SPACE_CHARS]
    with_twin = [c for c in solid if c.twins]
    if not with_twin:
        return None
    if len(with_twin) != len(solid):
        raise LineError("text drawn twice only in part", "טקסט מעוצב (צל או הדגשה כפולה)", code="styled_text")
    first = with_twin[0].twins[0]
    dx = first.origin[0] - with_twin[0].origin[0]
    dy = first.origin[1] - with_twin[0].origin[1]
    for c in with_twin:
        t = c.twins[0]
        if abs(t.origin[0] - c.origin[0] - dx) > 0.1 or abs(t.origin[1] - c.origin[1] - dy) > 0.1:
            raise LineError("inconsistent shadow", "טקסט מעוצב (צל או הדגשה כפולה)", code="styled_text")
    return dx, dy, first


def _same_clip(a: tuple, b: tuple) -> bool:
    return all(abs(x - y) < 0.5 for x, y in zip(a, b))


def _ink(r: pymupdf.Rect, size: float) -> pymupdf.Rect:
    """A glyph's ink can leave its metric box (lamed's ascender, final
    letters' descenders, anti-aliasing): widen edit regions accordingly."""
    return pymupdf.Rect(r.x0 - 0.6, r.y0 - 0.2 * size, r.x1 + 0.6, r.y1 + 0.2 * size)


def _is_arabic(c: str) -> bool:
    return "\u0600" <= c <= "\u06ff" or "\u0750" <= c <= "\u077f" or "\ufb50" <= c <= "\ufdff" or \
        "\ufe70" <= c <= "\ufefc"


def _logical_tokens(seg: Segment, edits: list[tuple[list[Char], str]], breaks: bool = False) -> list:
    """The edited line in logical order: kept characters, and each edit's
    requested text where its first character stood. `breaks`: also None where
    the original reads a word break it does not draw."""
    edit_of = {id(c): k for k, (old, _new) in enumerate(edits) for c in old}
    out: list = []
    done: set[int] = set()
    for tok in seg.logical:
        if tok is None:
            if breaks:
                out.append(None)
            continue
        k = edit_of.get(id(tok))
        if k is None:
            out.append(tok)
        elif k not in done:
            done.add(k)
            if edits[k][1]:
                out.append(edits[k][1])
    return out


def _space_advance(chars: list[Char], size: float) -> float:
    """Word spacing of the old text: its space glyphs, or the gaps between words."""
    widths = [c.x1 - c.x0 for c in chars if c.c in SPACE_CHARS and c.x1 - c.x0 > 0.05]
    if widths:
        widths.sort()
        return widths[len(widths) // 2]
    gaps = [b.x0 - a.x1 for a, b in zip(chars, chars[1:]) if b.x0 - a.x1 > 0.15 * size]
    if gaps:
        gaps.sort()
        return gaps[len(gaps) // 2]
    return 0.278 * size


def _shrink(ch: Char) -> pymupdf.Rect:
    x0, y0, x1, y1 = ch.bbox
    w, h = x1 - x0, y1 - y0
    return pymupdf.Rect(x0 + 0.3 * w, y0 + 0.3 * h, x1 - 0.3 * w, y1 - 0.25 * h)


def _style_char(chars: list[Char]) -> Char:
    """The character whose style the replacement inherits: the logical start
    (rightmost) letter, unless most of the match uses another font."""
    counts: dict[tuple[str, float], int] = {}
    for c in chars:
        if c.c in SPACE_CHARS:
            continue
        key = (c.span.font, c.size)
        counts[key] = counts.get(key, 0) + 1
    best = max(counts.items(), key=lambda kv: kv[1])[0] if counts else None
    for c in reversed(chars):
        if best is None or (c.span.font, c.size) == best:
            return c
    return chars[-1]


def _logical_text(seg: Segment, chars: list[Char]) -> str:
    ids = {id(c) for c in chars}
    return "".join(c.c for c in seg.logical if c is not None and id(c) in ids)


def _rect_list(r: pymupdf.Rect) -> list[float]:
    return [round(r.x0, 2), round(r.y0, 2), round(r.x1, 2), round(r.y1, 2)]


def op_id(base_sha: str, op: dict) -> str:
    raw = f"{base_sha}|{op.get('rule_id')}|{op.get('occurrence_id')}|{op.get('after')}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
