"""Surgical glyph removal: rewrite only the text operators that draw the
glyphs being removed.

MuPDF's redaction rewrites the whole page content stream, and on some files
that re-emission is lossy (Arabic combining marks move, kerned runs shift).
Here every other byte of the stream stays as it was: inside the touched
operators each removed glyph becomes a TJ offset equal to its advance, so
the glyphs that remain do not move by a hair.
"""

from __future__ import annotations

from dataclasses import dataclass

import pymupdf

from . import content as cs
from . import fonts as fl
from .textmodel import Char, SPACE_CHARS

MATCH_TOL = 0.45


@dataclass
class Metrics:
    code_bytes: int
    widths: dict[int, float]
    default: float
    type3: bool = False


def load_metrics(doc: pymupdf.Document, xref: int) -> Metrics | None:
    subtype = (doc.xref_get_key(xref, "Subtype")[1] or "").lstrip("/")
    if subtype == "Type3":
        return Metrics(1, {}, 0.0, type3=True)
    widths: dict[int, float] = {}
    if subtype == "Type0":
        enc = (doc.xref_get_key(xref, "Encoding")[1] or "").lstrip("/")
        if enc not in ("Identity-H", "Identity-V"):
            return None  # other CMaps need a full CMap parser; not worth guessing
        dxref = fl._first_ref(doc, xref, "DescendantFonts")
        if dxref is None:
            return None
        dw = fl._resolve_number(doc, dxref, "DW")
        warr = fl._resolve_array(doc, dxref, "W") or []
        i = 0
        while i < len(warr):
            first = warr[i]
            if i + 1 < len(warr) and isinstance(warr[i + 1], list):
                for k, w in enumerate(warr[i + 1]):
                    if isinstance(w, (int, float)):
                        widths[int(first) + k] = float(w)
                i += 2
            elif i + 2 < len(warr):
                lo, hi, w = warr[i], warr[i + 1], warr[i + 2]
                if all(isinstance(v, (int, float)) for v in (lo, hi, w)):
                    for c in range(int(lo), int(hi) + 1):
                        widths[c] = float(w)
                i += 3
            else:
                break
        return Metrics(2, widths, dw if dw is not None else 1000.0)
    first = fl._resolve_number(doc, xref, "FirstChar")
    warr = fl._resolve_array(doc, xref, "Widths")
    if first is None or warr is None:
        return None
    for k, w in enumerate(warr):
        if isinstance(w, (int, float)):
            widths[int(first) + k] = float(w)
    fd = fl._first_ref(doc, xref, "FontDescriptor")
    mw = fl._resolve_number(doc, fd, "MissingWidth") if fd else None
    return Metrics(1, widths, mw if mw is not None else 0.0)


@dataclass
class Glyph:
    instr: int  # index in instrs
    code: int
    origin: tuple[float, float]  # page space
    advance_units: float  # the TJ number that replaces this glyph, negated
    clip: tuple[float, float, float, float] | None = None  # page-space clip rectangle, when rectangular
    # The glyph's text rendering matrix without translation, in PDF default
    # space: (size * Tz, 0, 0, size) for plain text, narrower for condensed text.
    shape: tuple[float, float, float, float] | None = None
    # The clip rectangle including one drawn as a closed path of lines (a
    # printer driver clipping every run): known where a new glyph is drawn
    # (editor.execute), not where text may move.
    path_clip: tuple[float, float, float, float] | None = None


@dataclass
class _State:
    font: str | None = None
    size: float = 0.0
    tc: float = 0.0
    tw: float = 0.0
    th: float = 1.0
    tl: float = 0.0
    rise: float = 0.0
    ctm: tuple = cs.IDENTITY
    clip: tuple | None = None
    path_clip: tuple | None = None

    def copy(self) -> "_State":
        return _State(self.font, self.size, self.tc, self.tw, self.th, self.tl, self.rise, self.ctm, self.clip,
                      self.path_clip)


def _rect_clip(o: list, ctm: tuple, to_page: pymupdf.Matrix) -> tuple | None:
    try:
        x, y, w, h = (float(v) for v in o[:4])
    except (TypeError, ValueError):
        return None
    pts = []
    for px, py in ((x, y), (x + w, y), (x, y + h), (x + w, y + h)):
        u = cs.mat_mul((1.0, 0.0, 0.0, 1.0, px, py), ctm)
        p = pymupdf.Point(u[4], u[5]) * to_page
        pts.append((p.x, p.y))
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return (min(xs), min(ys), max(xs), max(ys))


def _point(o: list, ctm: tuple, to_page: pymupdf.Matrix) -> tuple[float, float] | None:
    try:
        x, y = float(o[0]), float(o[1])
    except (TypeError, ValueError, IndexError):
        return None
    u = cs.mat_mul((1.0, 0.0, 0.0, 1.0, x, y), ctm)
    p = pymupdf.Point(u[4], u[5]) * to_page
    return (p.x, p.y)


def _lines_rect(points: list) -> tuple | None:
    """The rectangle a closed path of four straight, upright sides draws."""
    if None in points or len(points) not in (4, 5):
        return None
    if len(points) == 5:
        if abs(points[4][0] - points[0][0]) > 0.01 or abs(points[4][1] - points[0][1]) > 0.01:
            return None
        points = points[:4]
    for a, b in zip(points, points[1:] + points[:1]):
        if abs(a[0] - b[0]) > 0.01 and abs(a[1] - b[1]) > 0.01:
            return None
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    if max(xs) - min(xs) < 0.01 or max(ys) - min(ys) < 0.01:
        return None
    return (min(xs), min(ys), max(xs), max(ys))


def _intersect(a: tuple | None, b: tuple | None) -> tuple | None:
    if a is None:
        return b
    if b is None:
        return a
    return (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))


def _num(v) -> float:
    return float(v) if isinstance(v, (int, float)) else 0.0


def _decode(data: bytes, nbytes: int) -> list[int]:
    if nbytes == 2:
        if len(data) % 2:
            data = data + b"\x00"
        return [int.from_bytes(data[i:i + 2], "big") for i in range(0, len(data), 2)]
    return list(data)


def glyphs_of(instrs: list[cs.Instr], metrics: dict[str, Metrics | None], to_page: pymupdf.Matrix):
    """Yield (instr index, [Glyph] | None, font resource) for every
    text-showing operator; None when the font's metrics are unknown."""
    st = _State()
    stack: list[_State] = []
    tm = tlm = cs.IDENTITY
    path_rects: list[tuple | None] = []
    path_points: list = []  # m and l points of a path of straight lines; [None] once it has curves or rects
    pending_clip = False
    for idx, ins in enumerate(instrs):
        op = ins.op
        o = ins.operands
        # Clipping: a rectangle path followed by W/W* takes effect at the
        # painting operator that ends the path (usually "n").
        if op == "re" and len(o) >= 4:
            path_rects.append(_rect_clip(o, st.ctm, to_page))
            path_points.append(None)
        elif op in ("m", "l"):
            path_rects.append(None)
            path_points.append(_point(o, st.ctm, to_page) if op == "l" or not path_points else None)
        elif op in ("c", "v", "y", "h"):
            path_rects.append(None)
            if op != "h":
                path_points.append(None)
        elif op in ("W", "W*"):
            pending_clip = True
        elif op in ("n", "f", "F", "f*", "S", "s", "B", "B*", "b", "b*"):
            if pending_clip:
                if len(path_rects) == 1 and path_rects[0] is not None:
                    st.clip = _intersect(st.clip, path_rects[0])
                    st.path_clip = _intersect(st.path_clip, path_rects[0])
                else:
                    st.clip = None if st.clip is None else st.clip  # non-rectangular: keep what we know
                    lines = _lines_rect(path_points)
                    if lines is not None:
                        st.path_clip = _intersect(st.path_clip, lines)
            path_rects = []
            path_points = []
            pending_clip = False
        if op == "q":
            stack.append(st.copy())
        elif op == "Q":
            if stack:
                st = stack.pop()
        elif op == "cm" and len(o) == 6:
            st.ctm = cs.mat_mul(tuple(_num(v) for v in o), st.ctm)
        elif op == "BT":
            tm = tlm = cs.IDENTITY
        elif op == "Tf" and len(o) >= 2:
            st.font, st.size = str(o[0]), _num(o[1])
        elif op == "Tc" and o:
            st.tc = _num(o[0])
        elif op == "Tw" and o:
            st.tw = _num(o[0])
        elif op == "Tz" and o:
            st.th = _num(o[0]) / 100.0
        elif op == "TL" and o:
            st.tl = _num(o[0])
        elif op == "Ts" and o:
            st.rise = _num(o[0])
        elif op == "Tm" and len(o) == 6:
            tm = tlm = tuple(_num(v) for v in o)
        elif op in ("Td", "TD") and len(o) == 2:
            tlm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, _num(o[0]), _num(o[1])), tlm)
            tm = tlm
            if op == "TD":
                st.tl = -_num(o[1])
        elif op == "T*":
            tlm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -st.tl), tlm)
            tm = tlm
        if op not in cs.TEXT_SHOW:
            continue
        if op in ("'", '"'):
            if op == '"' and len(o) >= 3:
                st.tw, st.tc = _num(o[0]), _num(o[1])
            tlm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, -st.tl), tlm)
            tm = tlm
        m = metrics.get(st.font or "")
        if op == "TJ":
            elems = o[0] if o and isinstance(o[0], list) else []
        else:
            elems = [o[-1]] if o and isinstance(o[-1], bytes) else []
        if m is None or m.type3 or st.size == 0:
            yield idx, None, st.font
            continue
        out: list[Glyph] = []
        for e in elems:
            if isinstance(e, (int, float)):
                tx = -float(e) / 1000.0 * st.size * st.th
                tm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, tx, 0.0), tm)
                continue
            if not isinstance(e, bytes):
                continue
            for code in _decode(e, m.code_bytes):
                w0 = m.widths.get(code, m.default)
                word = st.tw if (m.code_bytes == 1 and code == 32) else 0.0
                trm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, 0.0, st.rise), cs.mat_mul(tm, st.ctm))
                p = pymupdf.Point(trm[4], trm[5]) * to_page
                units = w0 + (st.tc + word) * 1000.0 / st.size
                full = cs.mat_mul((st.size * st.th, 0.0, 0.0, st.size, 0.0, 0.0), trm)
                out.append(Glyph(idx, code, (p.x, p.y), units, st.clip, full[:4], st.path_clip))
                tx = (w0 / 1000.0 * st.size + st.tc + word) * st.th
                tm = cs.mat_mul((1.0, 0.0, 0.0, 1.0, tx, 0.0), tm)
        yield idx, out, st.font


def _hex(codes: list[int], nbytes: int) -> str:
    return "<" + "".join(f"{c:0{nbytes * 2}X}" for c in codes) + ">"


def _fmt(v: float) -> str:
    # Six decimals: renderers position glyphs at sub-pixel precision, and a
    # rounding error in a kept offset would move every glyph after it.
    s = f"{v:.6f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


def _rewrite(ins: cs.Instr, glyphs: list[Glyph], remove: set[int], nbytes: int) -> bytes:
    """New bytes for one text-showing operator with some glyphs dropped."""
    o = ins.operands
    if ins.op == "TJ":
        elems = o[0] if o and isinstance(o[0], list) else []
    else:
        elems = [o[-1]] if o and isinstance(o[-1], bytes) else []
    parts: list = []
    gi = 0
    for e in elems:
        if isinstance(e, (int, float)):
            parts.append(float(e))
            continue
        if not isinstance(e, bytes):
            continue
        run: list[int] = []
        for code in _decode(e, nbytes):
            g = glyphs[gi]
            gi += 1
            if gi - 1 in remove:
                if run:
                    parts.append(run)
                    run = []
                parts.append(-g.advance_units)
            else:
                run.append(code)
        if run:
            parts.append(run)
    merged: list = []
    for p in parts:
        if isinstance(p, float) and merged and isinstance(merged[-1], float):
            merged[-1] += p
        else:
            merged.append(p)
    body = " ".join(_fmt(p) if isinstance(p, float) else _hex(p, nbytes) for p in merged)
    prefix = ""
    if ins.op == "'":
        prefix = "T* "
    elif ins.op == '"' and len(o) >= 3:
        prefix = f"{_fmt(_num(o[0]))} Tw {_fmt(_num(o[1]))} Tc T* "
    return f"{prefix}[{body}] TJ".encode("latin-1")


def remove_chars(doc: pymupdf.Document, page: pymupdf.Page, targets: list[Char],
                 page_fonts: fl.PageFonts | None = None) -> tuple[bool, str]:
    """Remove exactly these glyphs. Returns (done, reason). Nothing is
    changed unless every target is accounted for."""
    wanted = list(targets)
    if not wanted:
        return True, ""
    metrics: dict[str, Metrics | None] = {}
    unicode_of: dict[str, dict[int, str]] = {}
    for xref, _ext, _type, base, resource, _enc, *_ in page.get_fonts(full=True):
        metrics[resource] = load_metrics(doc, xref)
        info = page_fonts.load(xref, resource, base) if page_fonts else None
        unicode_of[resource] = info.to_unicode if info else {}
    from .pagecontent import JoinedContent

    to_page = page.transformation_matrix
    claimed: set[int] = set()
    joined = JoinedContent(doc, page)
    instrs = list(cs.tokenize(joined.data))
    changes: list[tuple[int, int, bytes]] = []
    for idx, glyphs, font in glyphs_of(instrs, metrics, to_page):
        if not glyphs:
            continue
        umap = unicode_of.get(font or "", {})
        remove: set[int] = set()
        for gi, g in enumerate(glyphs):
            uni = umap.get(g.code)
            for ti, ch in enumerate(wanted):
                if ti in claimed:
                    continue
                if abs(g.origin[0] - ch.origin[0]) > MATCH_TOL or abs(g.origin[1] - ch.origin[1]) > MATCH_TOL:
                    continue
                if uni is not None and uni != ch.c:
                    continue
                remove.add(gi)
                claimed.add(ti)
                break
        if remove:
            ins = instrs[idx]
            m = metrics.get(font or "")
            changes.append((ins.start, ins.end, _rewrite(ins, glyphs, remove, m.code_bytes if m else 1)))
    missing = [ch for ti, ch in enumerate(wanted) if ti not in claimed and ch.c not in SPACE_CHARS]
    if missing:
        return False, f"{len(missing)} glyphs not located in the content stream"
    joined.apply(changes)
    return True, ""


def _font_at(instrs: list[cs.Instr], idx: int) -> str | None:
    """The font resource in effect at instruction idx (nearest Tf before it,
    honouring q/Q nesting)."""
    depth = 0
    for j in range(idx - 1, -1, -1):
        op = instrs[j].op
        if op == "Q":
            depth += 1
        elif op == "q":
            if depth:
                depth -= 1
        elif op == "Tf" and depth == 0 and instrs[j].operands:
            return str(instrs[j].operands[0])
    return None

