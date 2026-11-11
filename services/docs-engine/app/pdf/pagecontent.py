"""One parse of a page's content, shared by the editor: every glyph with its
exact position, code, font resource and marked-content tag.

A page's /Contents may be several streams that split mid-text (Distiller
does this): the text state and marked-content nesting carry over from one
stream to the next, so they are parsed as one, and byte offsets are mapped
back to the stream they belong to.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

import pymupdf

from . import content as cs
from . import fonts as fl
from . import surgery
from .textmodel import Char


ARABIC_MARK = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]")


@dataclass
class GlyphRef:
    stream: int  # always 0: the joined page content
    instr: int  # index in PageContent.instrs
    glyph: int  # index within the operator's glyphs
    code: int
    resource: str
    mcid: int | None
    artifact: bool
    origin: tuple[float, float]
    clip: tuple | None = None
    shape: tuple | None = None  # text rendering matrix without translation (see surgery.Glyph)


class JoinedContent:
    """The page's content streams joined with newlines, with offset mapping."""

    def __init__(self, doc: pymupdf.Document, page: pymupdf.Page):
        self.doc = doc
        self.xrefs = page.get_contents()
        self.parts = [doc.xref_stream(x) or b"" for x in self.xrefs]
        self.bases = []
        pos = 0
        for part in self.parts:
            self.bases.append(pos)
            pos += len(part) + 1
        self.data = b"\n".join(self.parts)

    def locate(self, offset: int) -> tuple[int, int]:
        """Global byte offset -> (stream index, local offset)."""
        for i in range(len(self.bases) - 1, -1, -1):
            if offset >= self.bases[i]:
                return i, offset - self.bases[i]
        return 0, offset

    def apply(self, changes: list[tuple[int, int, bytes]]) -> None:
        """Replace global byte ranges [start, end) and write the touched streams."""
        per: dict[int, list[tuple[int, int, bytes]]] = {}
        for start, end, new in changes:
            si, ls = self.locate(start)
            si2, le = self.locate(end) if end > start else (si, ls)
            if si2 != si:
                # Streams may split between an operator's operands and the
                # operator itself: drop the tail of the first stream and write
                # the whole new instruction where the operator was.
                per.setdefault(si, []).append((ls, len(self.parts[si]), b""))
                for mid in range(si + 1, si2):
                    per.setdefault(mid, []).append((0, len(self.parts[mid]), b""))
                per.setdefault(si2, []).append((0, le, new))
                continue
            per.setdefault(si, []).append((ls, le, new))
        for si, items in per.items():
            data = self.parts[si]
            for ls, le, new in sorted(items, key=lambda t: -t[0]):
                data = data[:ls] + new + data[le:]
            self.parts[si] = data
            self.doc.update_stream(self.xrefs[si], data)


class PageContent:
    def __init__(self, doc: pymupdf.Document, page: pymupdf.Page, page_fonts: fl.PageFonts):
        self.doc = doc
        self.page = page
        self.metrics: dict[str, surgery.Metrics | None] = {}
        self.unicode_of: dict[str, dict[int, str]] = {}
        self.basefont: dict[str, str] = {}
        for xref, _ext, _type, base, resource, _enc, *_ in page.get_fonts(full=True):
            self.basefont[resource] = (base or "").split("+", 1)[-1]
            self.metrics[resource] = surgery.load_metrics(doc, xref)
            info = page_fonts.load(xref, resource, base)
            self.unicode_of[resource] = info.to_unicode if info else {}
        self.joined = JoinedContent(doc, page)
        ops, _sections, self.instrs = cs.walk(self.joined.data)
        tags = {op.instr.start: (op.mcid, op.artifact) for op in ops}
        self.glyphs: dict[int, list[surgery.Glyph]] = {}
        self.fonts: dict[int, str | None] = {}
        self.index: dict[tuple[str, int, int], list[GlyphRef]] = {}
        self.marks: dict[tuple[str, int], list[GlyphRef]] = {}  # Arabic marks by (char, baseline)
        self.mark_refs: list[GlyphRef] = []  # every Arabic mark glyph of the page
        self.unknown_ops = 0
        for idx, glyphs, font in surgery.glyphs_of(self.instrs, self.metrics, page.transformation_matrix):
            if glyphs is None:
                self.unknown_ops += 1
                continue
            self.glyphs[idx] = glyphs
            self.fonts[idx] = font
            mcid, artifact = tags.get(self.instrs[idx].start, (None, False))
            umap = self.unicode_of.get(font or "", {})
            for gi, g in enumerate(glyphs):
                uni = umap.get(g.code)
                ref = GlyphRef(0, idx, gi, g.code, font or "", mcid, artifact, g.origin, g.clip, g.shape)
                rx, ry = round(g.origin[0] * 4), round(g.origin[1] * 4)
                if uni is not None and len(uni) == 1:
                    self.index.setdefault((uni, rx, ry), []).append(ref)
                    if ARABIC_MARK.match(uni):
                        self.marks.setdefault((uni, ry), []).append(ref)
                        self.mark_refs.append(ref)
                else:
                    # A symbol font without a Unicode map (Wingdings checkboxes):
                    # MuPDF reports U+FFFD or the raw code; index both.
                    self.index.setdefault(("\ufffd", rx, ry), []).append(ref)
                    if 32 <= g.code < 0x110000:
                        self.index.setdefault((chr(g.code), rx, ry), []).append(ref)

    def locate(self, ch: Char, taken: set | None = None) -> GlyphRef | None:
        """The glyph drawn for `ch`. Text drawn twice at the very same spot (a
        bold effect by overprinting) has two glyphs there: `taken` holds the
        ones already given to the other copy, so each copy gets its own."""
        rx, ry = round(ch.origin[0] * 4), round(ch.origin[1] * 4)
        best = self._nearest(ch, ch.c, rx, ry, taken)
        if best is None and ch.c != "\ufffd":
            # A glyph its font's ToUnicode map leaves out (a subset that maps
            # only some letters, e.g. not the final forms ם ך ן ף ץ): MuPDF
            # still reads it, from the font itself. The glyph of the same font
            # drawn at that very spot is the one it read.
            best = self._nearest(ch, "\ufffd", rx, ry, taken,
                                 lambda ref: self.basefont.get(ref.resource) == ch.span.font)
        if best is None and ARABIC_MARK.match(ch.c):
            # An Arabic mark is drawn over its letter; MuPDF reads it at a
            # position of its own (the end of the glyph drawn before it): the
            # nearest such mark on the baseline, within an em.
            reach = max(1, int(ch.size * 0.3 * 4))  # a mark's glyph may sit a little off the baseline
            found = [ref for dy in range(-reach, reach + 1) for ref in self.marks.get((ch.c, ry + dy), ())
                     if taken is None or (ref.instr, ref.glyph) not in taken]
            found = [ref for ref in found if abs(ref.origin[0] - ch.origin[0]) <= max(ch.size, 1.0)]
            if found:
                best = min(found, key=lambda ref: abs(ref.origin[0] - ch.origin[0]))
        return best

    def _nearest(self, ch: Char, key: str, rx: int, ry: int, taken: set | None, accept=None) -> GlyphRef | None:
        best = None
        for dx in (0, -1, 1):
            for dy in (0, -1, 1):
                for ref in self.index.get((key, rx + dx, ry + dy), ()):
                    if taken is not None and (ref.instr, ref.glyph) in taken:
                        continue
                    if accept is not None and not accept(ref):
                        continue
                    d = abs(ref.origin[0] - ch.origin[0]) + abs(ref.origin[1] - ch.origin[1])
                    if best is None or d < best[0]:
                        best = (d, ref)
        return best[1] if best and best[0] < 0.6 else None

    def find_rule(self, rect: pymupdf.Rect):
        """The operators drawing the thin horizontal line `rect` (an underline),
        when it is drawn on the page itself, upright: else None."""
        if not hasattr(self, "_ctm_at"):
            self._ctm_at = ctm_before(self.instrs)
        return find_rule_ops(self.instrs, self._ctm_at, self.page.transformation_matrix, rect)

    def remove(self, refs: list[GlyphRef]) -> None:
        """Rewrite exactly the operators that draw these glyphs."""
        by_op: dict[int, set[int]] = {}
        for ref in refs:
            by_op.setdefault(ref.instr, set()).add(ref.glyph)
        changes = []
        for idx, gset in by_op.items():
            ins = self.instrs[idx]
            m = self.metrics.get(self.fonts.get(idx) or "")
            changes.append((ins.start, ins.end, surgery._rewrite(ins, self.glyphs[idx], gset,
                                                                  m.code_bytes if m else 1)))
        self.joined.apply(changes)


PATH_OPS = {"m", "l", "c", "v", "y", "h", "re"}
PAINT_OPS = {"S", "s", "f", "F", "f*", "B", "B*", "b", "b*"}


def ctm_before(instrs: list) -> dict[int, tuple]:
    """CTM in effect at the start of each instruction (by its start offset)."""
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


def _floats(ins, n: int) -> list[float] | None:
    if len(ins.operands) != n:
        return None
    try:
        return [float(v) for v in ins.operands]
    except (TypeError, ValueError):
        return None


def find_rule_ops(instrs: list, ctm_at: dict, page_matrix: pymupdf.Matrix, rect: pymupdf.Rect,
                  tol: float = 0.4):
    """[(instr, kind, x_scale)] drawing `rect` as one painted path: a lone
    `re` (filled or stroked), or `m` + `l` stroked. x_scale turns a shift on
    the page into one in the operator's own space. None if not found, or if
    the path is drawn rotated or skewed."""
    cy = (rect.y0 + rect.y1) / 2
    for k, ins in enumerate(instrs):
        if ins.op not in ("re", "m"):
            continue
        # the path ends in a paint operator, with nothing else in it
        j = k + 1
        if ins.op == "m":
            if j >= len(instrs) or instrs[j].op != "l":
                continue
            j += 1
        if j >= len(instrs) or instrs[j].op not in PAINT_OPS:
            continue
        m = pymupdf.Matrix(*ctm_at.get(ins.start, cs.IDENTITY)) * page_matrix
        if abs(m.b) > 1e-6 or abs(m.c) > 1e-6 or abs(m.a) < 1e-9:
            continue
        if ins.op == "re":
            v = _floats(ins, 4)
            if v is None:
                continue
            p1 = pymupdf.Point(v[0], v[1]) * m
            p2 = pymupdf.Point(v[0] + v[2], v[1] + v[3]) * m
            got = pymupdf.Rect(p1, p2).normalize()
            if abs(got.x0 - rect.x0) <= tol and abs(got.x1 - rect.x1) <= tol and abs(got.y0 - rect.y0) <= tol \
                    and abs(got.y1 - rect.y1) <= tol:
                return [(ins, "re", 1.0 / m.a)]
        else:
            a, b = _floats(ins, 2), _floats(instrs[k + 1], 2)
            if a is None or b is None:
                continue
            p1, p2 = pymupdf.Point(*a) * m, pymupdf.Point(*b) * m
            if abs(p1.y - p2.y) > 0.3 or abs((p1.y + p2.y) / 2 - cy) > tol:
                continue
            if abs(min(p1.x, p2.x) - rect.x0) <= tol and abs(max(p1.x, p2.x) - rect.x1) <= tol:
                return [(ins, "m", 1.0 / m.a), (instrs[k + 1], "l", 1.0 / m.a)]
    return None
