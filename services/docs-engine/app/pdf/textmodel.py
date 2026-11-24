"""A geometric text model of a PDF page.

MuPDF's own line structure splits and merges RTL text unpredictably (a
prefix letter on its own "line", two table cells in one). So the model is
rebuilt from characters:

  chars (rawdict)  ->  baselines  ->  segments (split at big gaps and
  vertical rules)  ->  logical order (visual order reversed for RTL, LTR
  runs such as numbers kept, brackets mirrored)  ->  flows (segments of
  one paragraph linked top to bottom).

Hebrew is stored in visual order in these PDFs, so x-order is the ground
truth; nothing here depends on content-stream order.
"""

from __future__ import annotations

import re
import statistics
import unicodedata
from dataclasses import dataclass, field

import pymupdf

RTL_CHARS = ("\u0590", "\u08ff")  # Hebrew, Arabic, Syriac, Thaana...
LTR_JOINERS = set(".,:/-+%'\"_")
ARABIC_MARKS = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]")
SPACE_CHARS = set(" \u00a0\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u202f")

TEXT_FLAGS = (
    pymupdf.TEXT_PRESERVE_WHITESPACE
    | pymupdf.TEXT_PRESERVE_LIGATURES
    | pymupdf.TEXT_MEDIABOX_CLIP
)


def is_rtl_char(c: str) -> bool:
    return RTL_CHARS[0] <= c <= RTL_CHARS[1] or "\ufb1d" <= c <= "\ufefc"


def is_ltr_strong(c: str) -> bool:
    if c.isdigit():
        return True
    cat = unicodedata.category(c)
    return cat.startswith("L") and not is_rtl_char(c)


@dataclass
class Span:
    font: str
    size: float
    flags: int
    color: int
    ascender: float
    descender: float
    bidi: int = 0


@dataclass
class Char:
    c: str
    bbox: tuple[float, float, float, float]
    origin: tuple[float, float]
    span: Span
    seq: int  # order in rawdict (content order)
    twins: list["Char"] = field(default_factory=list)

    @property
    def x0(self) -> float:
        return self.bbox[0]

    @property
    def x1(self) -> float:
        return self.bbox[2]

    @property
    def size(self) -> float:
        return self.span.size


@dataclass
class Segment:
    page: int
    baseline: float
    chars: list[Char]  # visual order, left to right
    rtl: bool = True
    text: str = ""
    logical: list[Char | None] = field(default_factory=list)  # aligned with text; None = inferred space
    index: int = 0
    next: "Segment | None" = None
    prev: "Segment | None" = None

    @property
    def x0(self) -> float:
        return self.chars[0].x0

    @property
    def x1(self) -> float:
        return max(c.x1 for c in self.chars)

    @property
    def top(self) -> float:
        return min(c.bbox[1] for c in self.chars)

    @property
    def bottom(self) -> float:
        return max(c.bbox[3] for c in self.chars)

    @property
    def size(self) -> float:
        return statistics.median(c.size for c in self.chars)

    @property
    def rect(self) -> pymupdf.Rect:
        return pymupdf.Rect(self.x0, self.top, self.x1, self.bottom)


@dataclass
class Flow:
    page: int
    segments: list[Segment]
    text: str = ""
    # For each text offset: (segment index within flow, offset within segment
    # text), or None for the "\n" joining two segments.
    offsets: list[tuple[int, int] | None] = field(default_factory=list)

    def chars_for(self, start: int, end: int) -> list[tuple[Segment, int, Char | None]]:
        out = []
        for pos in range(start, end):
            ref = self.offsets[pos]
            if ref is None:
                continue
            si, ti = ref
            seg = self.segments[si]
            out.append((seg, ti, seg.logical[ti]))
        return out


@dataclass
class Rules:
    vertical: list[tuple[float, float, float]]  # x, y0, y1
    horizontal: list[tuple[float, float, float]]  # y, x0, x1
    boxes: list[pymupdf.Rect]


def page_rules(page: pymupdf.Page) -> Rules:
    """Lines that separate text: stroked lines and rectangle outlines, and
    filled rectangles thin enough to be a border (Word draws table borders
    as thin filled rectangles). Edges of filled areas (shading, the gray
    section bars, per-line paragraph shading) are not separators."""
    vertical, horizontal, boxes = [], [], []
    try:
        drawings = page.get_drawings()
    except Exception:  # noqa: BLE001
        drawings = []
    for d in drawings:
        stroked = "s" in (d.get("type") or "")
        for item in d.get("items", []):
            op = item[0]
            if op == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.x - p2.x) < 1.0 and abs(p1.y - p2.y) > 3:
                    vertical.append((p1.x, min(p1.y, p2.y), max(p1.y, p2.y)))
                elif abs(p1.y - p2.y) < 1.0 and abs(p1.x - p2.x) > 3:
                    horizontal.append((p1.y, min(p1.x, p2.x), max(p1.x, p2.x)))
                continue
            if op == "re":
                r = pymupdf.Rect(item[1])
            elif op == "qu":
                r = item[1].rect
            else:
                continue
            boxes.append(r)
            if stroked:
                if r.height > 3:
                    vertical.append((r.x0, r.y0, r.y1))
                    vertical.append((r.x1, r.y0, r.y1))
                if r.width > 3:
                    horizontal.append((r.y0, r.x0, r.x1))
                    horizontal.append((r.y1, r.x0, r.x1))
            elif r.width < 2.5 and r.height > 3:
                vertical.append(((r.x0 + r.x1) / 2, r.y0, r.y1))
            elif r.height < 2.5 and r.width > 3:
                horizontal.append(((r.y0 + r.y1) / 2, r.x0, r.x1))
    return Rules(vertical, horizontal, boxes)


DECO_MAX_THICK = 1.6  # an underline or strike-through is at most this thick (pt)


def drawn_lines(page: pymupdf.Page) -> list[pymupdf.Rect]:
    """Thin horizontal lines the page paints in a visible colour (not white):
    underlines, strike-throughs, rules."""
    out = []
    try:
        drawings = page.get_drawings()
    except Exception:  # noqa: BLE001
        return out
    for d in drawings:
        paint = d.get("fill") if d.get("fill") is not None else d.get("color")
        if paint is None or all(v >= 0.98 for v in paint):
            continue  # nothing painted, or white
        for item in d.get("items", []):
            if item[0] == "re":
                r = pymupdf.Rect(item[1])
            elif item[0] == "l" and abs(item[1].y - item[2].y) < 0.3:
                w = d.get("width") or 0.0
                r = pymupdf.Rect(min(item[1].x, item[2].x), item[1].y - w / 2, max(item[1].x, item[2].x),
                                 item[1].y + w / 2)
            else:
                continue
            if 0 <= r.height <= DECO_MAX_THICK and r.width > 2.0:
                out.append(r)
    return out


def underlines_of(lines: list[pymupdf.Rect], chars: list["Char"], baseline: float, size: float) -> list[pymupdf.Rect]:
    """Of `lines`, the ones that mark this line's text: just under or through
    it, starting and ending at its glyphs' edges (a table rule runs on)."""
    ink = [c for c in chars if c.c not in SPACE_CHARS and c.c.strip()]
    out = []
    for r in lines:
        y = (r.y0 + r.y1) / 2
        if not (baseline - 0.45 * size <= y <= baseline + 0.35 * size):
            continue
        if any(abs(r.x0 - c.x0) <= 1.5 for c in ink) and any(abs(r.x1 - c.x1) <= 1.5 for c in ink):
            out.append(r)
    return out


def extract_chars(page: pymupdf.Page) -> tuple[list[Char], int]:
    """Horizontal characters of a page, de-duplicated; also count rotated ones."""
    rd = page.get_text("rawdict", flags=TEXT_FLAGS)
    chars: list[Char] = []
    rotated = 0
    seq = 0
    for block in rd.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            horizontal = abs(line["dir"][0] - 1) < 1e-3 and abs(line["dir"][1]) < 1e-3
            for s in line.get("spans", []):
                span = Span(s["font"], round(s["size"], 2), s["flags"], s["color"], s.get("ascender", 0.9),
                            s.get("descender", -0.2), s.get("bidi", 0))
                for ch in s.get("chars", []):
                    c = ch["c"]
                    if not horizontal:
                        rotated += 1
                        continue
                    chars.append(Char(c, tuple(ch["bbox"]), tuple(ch["origin"]), span, seq))
                    seq += 1
    return _dedupe(chars), rotated


def _dedupe(chars: list[Char]) -> list[Char]:
    """Drop the second copy of glyphs drawn twice (fake bold, Word's text
    shadow) and the invisible spaces Word draws on top of letters.

    The copy drawn last (on top) is kept; the others are remembered on it as
    twins so an edit can remove them too.
    """
    by_seq = sorted(chars, key=lambda ch: ch.seq, reverse=True)
    kept: list[Char] = []
    grid: dict[tuple[str, int, int], list[Char]] = {}
    for ch in by_seq:
        key = (ch.c, int(ch.x0 // 2), int(ch.origin[1] // 2))
        twin = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other in grid.get((ch.c, key[1] + dx, key[2] + dy), ()):
                    if abs(other.x0 - ch.x0) <= 0.75 and abs(other.origin[1] - ch.origin[1]) <= 0.75:
                        twin = other
                        break
                if twin:
                    break
            if twin:
                break
        if twin is not None:
            twin.twins.append(ch)
            continue
        grid.setdefault(key, []).append(ch)
        kept.append(ch)
    # Invisible spaces drawn over letters confuse the visual order.
    solid = [c for c in kept if c.c not in SPACE_CHARS]
    solid.sort(key=lambda c: c.x0)
    import bisect

    xs = [c.x0 for c in solid]
    out = []
    for ch in kept:
        if ch.c in SPACE_CHARS:
            width = max(ch.x1 - ch.x0, 0.01)
            lo = bisect.bisect_left(xs, ch.x0 - 30)
            hidden = False
            for other in solid[lo:]:
                if other.x0 > ch.x1:
                    break
                if abs(other.origin[1] - ch.origin[1]) > 0.5 * ch.size:
                    continue
                ov = min(ch.x1, other.x1) - max(ch.x0, other.x0)
                if ov > 0.4 * width:
                    hidden = True
                    break
            if hidden:
                continue
        out.append(ch)
    out.sort(key=lambda c: c.seq)
    return out


def _has_vertical_rule(rules: Rules, xa: float, xb: float, ymid: float) -> bool:
    lo, hi = min(xa, xb), max(xa, xb)
    for x, y0, y1 in rules.vertical:
        if lo - 0.3 <= x <= hi + 0.3 and y0 - 0.5 <= ymid <= y1 + 0.5:
            return True
    return False


def _has_horizontal_rule(rules: Rules, x0: float, x1: float, ya: float, yb: float) -> bool:
    lo, hi = min(ya, yb), max(ya, yb)
    for y, rx0, rx1 in rules.horizontal:
        if lo < y < hi and rx0 < x1 - 1 and rx1 > x0 + 1:
            return True
    return False


def _baselines(chars: list[Char]) -> list[list[Char]]:
    """Group characters by baseline. A glyph more than twice as large or
    small as the line (an emblem drawn as a 36 pt font glyph next to 13 pt
    text) gets a line of its own."""
    groups: list[list[Char]] = []
    keys: list[float] = []
    sizes: list[float] = []
    for ch in sorted(chars, key=lambda c: c.origin[1]):
        y = ch.origin[1]
        placed = False
        for gi in range(len(groups) - 1, max(-1, len(groups) - 4), -1):
            tol = max(0.8, 0.18 * min(ch.size, sizes[gi]))
            ratio = ch.size / sizes[gi] if sizes[gi] else 1.0
            if abs(y - keys[gi]) <= tol and 0.5 <= ratio <= 2.0:
                groups[gi].append(ch)
                keys[gi] += (y - keys[gi]) / len(groups[gi])
                placed = True
                break
            if abs(y - keys[gi]) > 3 * max(ch.size, sizes[gi]):
                break
        if not placed:
            groups.append([ch])
            keys.append(y)
            sizes.append(ch.size)
    return groups


def _segments(page_no: int, line: list[Char], rules: Rules) -> list[Segment]:
    line.sort(key=lambda c: (c.x0, c.x1))
    segs: list[list[Char]] = [[line[0]]]
    for prev, ch in zip(line, line[1:]):
        size = max(prev.size, ch.size)
        gap = ch.x0 - prev.x1
        ymid = ch.origin[1] - 0.35 * ch.size
        if gap > 3.0 * size or (gap > 0.15 * size and _has_vertical_rule(rules, prev.x1, ch.x0, ymid)):
            segs.append([ch])
        else:
            segs[-1].append(ch)
    out = []
    for chars in segs:
        if all(c.c in SPACE_CHARS for c in chars):
            continue
        baseline = statistics.median(c.origin[1] for c in chars)
        out.append(Segment(page_no, baseline, chars))
    return out


def _logical(seg: Segment, rtl: bool | None = None) -> None:
    """Fill seg.text/seg.logical (logical order) from the visual chars; the
    paragraph direction is the majority script's unless `rtl` says.

    An Arabic mark (a shadda, a tanwin) is drawn over its letter, and MuPDF
    reads it at a place of its own: it takes no part in the order or the
    word gaps, and follows the letter it is drawn over."""
    marks = [ch for ch in seg.chars if ARABIC_MARKS.match(ch.c)]
    vis: list[Char | None] = []
    prev = None
    for ch in seg.chars:
        if marks and ARABIC_MARKS.match(ch.c):
            continue
        if prev is not None:
            gap = ch.x0 - prev.x1
            if gap > 0.24 * max(ch.size, prev.size) and ch.c not in SPACE_CHARS and prev.c not in SPACE_CHARS:
                vis.append(None)
        vis.append(ch)
        prev = ch
    rtl_base = rtl
    rtl = sum(1 for c in seg.chars if is_rtl_char(c.c))
    ltr = sum(1 for c in seg.chars if is_ltr_strong(c.c) and not c.c.isdigit())
    seg.rtl = (rtl > 0 and rtl >= ltr) if rtl_base is None else rtl_base
    if not seg.rtl:
        seq = vis
        # Embedded RTL runs inside an LTR line are visually reversed.
        seq = _reverse_runs(seq, lambda c: c is not None and is_rtl_char(c.c))
    else:
        seq = list(reversed(vis))
        seq = _reverse_runs(seq, lambda c: c is not None and is_ltr_strong(c.c))
    if marks:
        seq = _with_marks(seq, marks)
    seg.logical = seq
    # No bracket mirroring: Word's ToUnicode already maps the mirrored glyph
    # to the logical character (the glyph drawn as "(" at the left end of
    # "(סריקה)" reads as ")").
    seg.text = "".join(" " if c is None else c.c for c in seq)


def _with_marks(seq: list, marks: list[Char]) -> list:
    """Each Arabic mark right after the letter it is drawn over (the nearest
    one); after the last letter when there is none."""
    letters = [c for c in seq if c is not None and c.c not in SPACE_CHARS]
    after: dict[int, list[Char]] = {}
    for m in sorted(marks, key=lambda c: c.seq):
        mid = (m.x0 + m.x1) / 2
        best = min(letters, key=lambda c: 0.0 if c.x0 <= mid <= c.x1 else min(abs(c.x0 - mid), abs(c.x1 - mid)),
                   default=None)
        after.setdefault(id(best) if best is not None else -1, []).append(m)
    out: list = []
    for c in seq:
        out.append(c)
        if c is not None:
            out.extend(after.pop(id(c), []))
    for rest in after.values():
        out.extend(rest)
    return out


def _reverse_runs(seq: list, strong) -> list:
    """Reverse maximal runs that start and end with a strong char of the
    other direction (digits, Latin words with their inner punctuation)."""
    out = list(seq)
    n = len(out)

    def joiner(c) -> bool:
        return c is None or c.c in LTR_JOINERS or c.c in SPACE_CHARS

    i = 0
    while i < n:
        if not strong(out[i]):
            i += 1
            continue
        j = i
        k = i + 1
        while k < n:
            if strong(out[k]):
                j = k
                k += 1
                continue
            m = k
            while m < n and not strong(out[m]) and joiner(out[m]):
                m += 1
            if m < n and m > k and strong(out[m]) and _joiner_ok(out[k:m]):
                k = m
                continue
            break
        run = out[i:j + 1]
        run.reverse()
        for c in run:
            if c is not None:
                c.run_reversed = True  # type: ignore[attr-defined]
        out[i:j + 1] = run
        i = j + 1
    return out


def _joiner_ok(between: list) -> bool:
    # "04.2026", "Microsoft Word", "050-1234567"; but never across more than
    # two spaces (two separate numbers in an RTL sentence stay separate).
    spaces = sum(1 for c in between if c is None or c.c in SPACE_CHARS)
    return len(between) <= 3 and spaces <= 1


def _link_flows(segs: list[Segment], rules: Rules) -> None:
    order = sorted(segs, key=lambda s: (s.baseline, -s.x1))
    for s in order:
        best = None
        best_dy = None
        for t in order:
            if t is s or t.baseline <= s.baseline + 0.5:
                continue
            dy = t.baseline - s.baseline
            size = max(s.size, t.size)
            if dy > 2.0 * size:
                continue
            ov = min(s.x1, t.x1) - max(s.x0, t.x0)
            narrow = min(s.x1 - s.x0, t.x1 - t.x0)
            aligned = abs(s.x1 - t.x1) < 1.5 * size if s.rtl else abs(s.x0 - t.x0) < 1.5 * size
            if ov <= 0 and not aligned:
                continue
            if ov < 0.3 * narrow and not aligned:
                continue
            if best_dy is not None and dy > best_dy + 0.5:
                continue
            best, best_dy = t, dy
        if best is None or best.prev is not None:
            continue
        t = best
        if t.rtl != s.rtl:
            continue
        ratio = t.size / s.size if s.size else 1
        if not 0.75 <= ratio <= 1.34:
            continue
        x0, x1 = max(s.x0, t.x0), min(s.x1, t.x1)
        if x1 <= x0:
            x0, x1 = min(s.x0, t.x0), max(s.x1, t.x1)
        if _has_horizontal_rule(rules, x0, x1, s.baseline + 0.15 * s.size, t.baseline - 0.75 * t.size):
            continue
        s.next, t.prev = t, s


@dataclass
class PageModel:
    page: int
    width: float
    height: float
    segments: list[Segment]
    flows: list[Flow]
    rules: Rules
    rotated_chars: int
    image_area: float


@dataclass
class DocModel:
    pages: list[PageModel]

    @property
    def flows(self) -> list[Flow]:
        return [f for p in self.pages for f in p.flows]

    @property
    def scanned_pages(self) -> int:
        n = 0
        for p in self.pages:
            nchars = sum(len(s.chars) for s in p.segments)
            if nchars < 20 and p.image_area > 0.5 * p.width * p.height:
                n += 1
        return n

    def plain_text(self) -> str:
        return "\n\n".join("\n\n".join(f.text for f in p.flows) for p in self.pages)

    def page_offsets(self) -> list[int]:
        """Where each page starts in plain_text()."""
        out, pos = [], 0
        for i, p in enumerate(self.pages):
            out.append(pos)
            pos += len("\n\n".join(f.text for f in p.flows)) + 2  # the page's text, then the "\n\n" joint
        return out

    def title_guess(self) -> str | None:
        if not self.pages:
            return None
        import re

        skip = re.compile(r"מוסד\s+ל?ביטוח|הביטוח\s+הלאומי|בל\s*/|/\s*בל|^\W*$|מינהל|מנהל\s|אגף|לשימוש|"
                          r"פנימי|סריקה|חותמת|עמוד\s*\d|בלשון\s+זכר")
        best = None
        for seg in self.pages[0].segments:
            heb = sum(1 for c in seg.text if "\u05d0" <= c <= "\u05ea")
            # A box label wrapped over two lines ("חותמת / קבלה") is not a title.
            near = " ".join(x.text for x in (seg.prev, seg.next) if x is not None)
            if heb < 4 or skip.search(seg.text) or re.search(r"חותמת|לשימוש|סריקה", near):
                continue
            from ..health import NOT_A_TITLE

            if NOT_A_TITLE.search(seg.text):
                continue  # the head office's address or phone, not the form's name
            key = (round(seg.size, 1), -seg.baseline)
            if best is None or key > best[0]:
                best = (key, seg)
        if best is None:
            return None
        seg = best[1]
        text = seg.text
        nxt = seg.next
        while nxt is not None and abs(nxt.size - seg.size) < 0.6 and len(text) < 120:
            text += " " + nxt.text
            nxt = nxt.next
        return " ".join(text.split())[:200] or None


def build_page(page: pymupdf.Page) -> PageModel:
    chars, rotated = extract_chars(page)
    rules = page_rules(page)
    segs: list[Segment] = []
    for line in _baselines(chars):
        segs.extend(_segments(page.number, line, rules))
    for seg in segs:
        _logical(seg)
    segs = [s for s in segs if s.text.strip()]
    segs.sort(key=lambda s: (round(s.baseline, 1), -s.x1))
    for i, s in enumerate(segs):
        s.index = i
    _link_flows(segs, rules)
    flows: list[Flow] = []
    for s in segs:
        if s.prev is not None:
            continue
        chain = []
        cur = s
        while cur is not None and len(chain) < 500:
            chain.append(cur)
            cur = cur.next
        flows.append(_make_flow(page.number, chain))
    image_area = 0.0
    try:
        for img in page.get_images(full=True):
            for r in page.get_image_rects(img[0]):
                image_area = max(image_area, abs(r & page.rect))
    except Exception:  # noqa: BLE001
        pass
    return PageModel(page.number, page.rect.width, page.rect.height, segs, flows, rules, rotated, image_area)


def _make_flow(page_no: int, chain: list[Segment]) -> Flow:
    parts, offsets = [], []
    for si, seg in enumerate(chain):
        if si:
            parts.append("\n")
            offsets.append(None)
        parts.append(seg.text)
        offsets.extend((si, ti) for ti in range(len(seg.text)))
    return Flow(page_no, chain, "".join(parts), offsets)


def build(doc: pymupdf.Document) -> DocModel:
    return DocModel([build_page(p) for p in doc])


OPEN_BRACKETS = "([{"
CLOSE_BRACKETS = ")]}"


def bracket_convention(model: DocModel, producer: str = "") -> str:
    """How the file maps a mirrored bracket glyph to Unicode (see
    bidiutil): "logical" (Word) or "visual" (printer drivers).

    Decided from the brackets right next to a word in right-to-left lines: a
    bracket on the left of a word is drawn "(" whatever its code reads. The
    producer breaks a tie (a file without such brackets).
    """
    votes = {"logical": 0, "visual": 0}
    for page in model.pages:
        for seg in page.segments:
            if not seg.rtl:
                continue
            chars = seg.chars
            for i, ch in enumerate(chars):
                if ch.c not in OPEN_BRACKETS and ch.c not in CLOSE_BRACKETS:
                    continue
                right = chars[i + 1] if i + 1 < len(chars) else None
                left = chars[i - 1] if i > 0 else None
                near = 0.3 * ch.size
                r_word = right is not None and right.c.isalnum() and right.x0 - ch.x1 < near
                l_word = left is not None and left.c.isalnum() and ch.x0 - left.x1 < near
                if r_word == l_word:
                    continue
                looks_open = r_word
                reads_open = ch.c in OPEN_BRACKETS
                votes["visual" if looks_open == reads_open else "logical"] += 1
    if votes["logical"] != votes["visual"]:
        return max(votes, key=lambda k: votes[k])
    return "logical" if "word" in producer.lower() else "visual"


def logical_text(chars: list[Char], rtl: bool | None = None) -> str:
    """Logical text of one line's characters, read the way build() reads a
    segment (in a right-to-left paragraph when `rtl`)."""
    if not chars:
        return ""
    ordered = sorted(chars, key=lambda c: (c.x0, c.x1))
    seg = Segment(0, statistics.median(c.origin[1] for c in ordered), ordered)
    _logical(seg, rtl)
    return seg.text
