"""Which glyphs are painted over: text hidden under a later opaque fill.

Some forms draw a duplicate footer and then cover it with a white box. An
edit must leave such text exactly as hidden as it was (editor.py draws new
glyphs right after the text object they replace), and the QA checks it.
A picture drawn without a mask hides what is under it too: some headers
place the emblem over the first word of the name beside it, so the reader
sees «לביטוח לאומי»; the new name must end where the visible text ended.
"""

from __future__ import annotations

import pymupdf

from .textmodel import Char

COVER_SHARE = 0.8  # a glyph is hidden when a later fill covers this much of its ink box
BAND = 12.0  # pt: fills are indexed by the horizontal bands they cross


def _ink(ch: Char) -> pymupdf.Rect:
    y = ch.origin[1]
    return pymupdf.Rect(ch.bbox[0], y - 0.78 * ch.size, ch.bbox[2], y + 0.24 * ch.size)


class Coverage:
    def __init__(self, page: pymupdf.Page):
        self.fills: list[tuple[int, pymupdf.Rect]] = []
        try:
            for d in page.get_drawings():
                opacity = d.get("fill_opacity")
                if d.get("fill") is None or (1.0 if opacity is None else opacity) < 0.99:
                    continue
                items = d.get("items") or []
                # Only a solid box covers what is under it: one rectangle (or
                # quad) filled; a frame (two subpaths, even-odd) or a shape
                # with holes does not.
                if len(items) != 1 or items[0][0] not in ("re", "qu"):
                    continue
                self.fills.append((int(d.get("seqno") or 0), pymupdf.Rect(d["rect"])))
        except Exception:  # noqa: BLE001
            self.fills = []
        # Pictures: an opaque one hides its whole box, one with a soft mask
        # (the new emblem: an opaque disc on transparent corners) only where
        # the mask is opaque.
        self.alpha: dict[int, _Alpha] = {}
        for seq, r, alpha in _pictures(page):
            self.fills.append((seq, r))
            if alpha is not None:
                self.alpha[seq] = alpha
        # A fill covering 80% of a glyph's ink box spans the box's vertical
        # middle, so only the fills crossing that band are candidates.
        self.bands: dict[int, list[tuple[int, pymupdf.Rect]]] = {}
        for seq, r in self.fills:
            for k in range(int(r.y0 // BAND), int(r.y1 // BAND) + 1):
                self.bands.setdefault(k, []).append((seq, r))
        # Painting order of every glyph, by where it is drawn.
        self.seq: dict[tuple[int, int], list[tuple[float, float, int]]] = {}
        try:
            for span in page.get_texttrace():
                for item in span["chars"]:
                    x, y = item[2]
                    self.seq.setdefault((int(x // 2), int(y // 2)), []).append((x, y, span["seqno"]))
        except Exception:  # noqa: BLE001
            self.seq = {}

    def seqno(self, ch: Char) -> int | None:
        """Where in the painting order the glyph is drawn."""
        x, y = ch.origin
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for ox, oy, s in self.seq.get((int(x // 2) + dx, int(y // 2) + dy), ()):
                    d = abs(ox - x) + abs(oy - y)
                    if d < 0.3 and (best is None or d < best[0]):
                        best = (d, s)
        return best[1] if best else None

    def hidden(self, ch: Char, dx: float = 0.0) -> bool:
        """Whether the glyph is painted over; with `dx`, were it drawn that
        much further along its line at the same place in the painting order
        (a glyph the editor moves)."""
        if not self.fills:
            return False
        s = self.seqno(ch)
        if s is None:
            return False
        box = _ink(ch)
        if dx:
            box = pymupdf.Rect(box.x0 + dx, box.y0, box.x1 + dx, box.y1)
        area = abs(box) or 1.0
        mid = (box.y0 + box.y1) / 2
        return any(seq > s and r.y0 <= mid <= r.y1 and self._covered(seq, r, box) >= COVER_SHARE * area
                   for seq, r in self.bands.get(int(mid // BAND), ()))

    def _covered(self, seq: int, r: pymupdf.Rect, box: pymupdf.Rect) -> float:
        """The area of `box` the fill painted at `seq` hides."""
        part = r & box
        area = abs(part)
        if area <= 0:
            return 0.0
        alpha = self.alpha.get(seq)
        return area if alpha is None else area * alpha.mean(part)

    def covers(self, box: pymupdf.Rect, after: int, share: float = 0.05) -> list[pymupdf.Rect]:
        """The fills painted after `after` that cover more than `share` of `box`."""
        if not self.fills:
            return []
        out = []
        for k in range(int(box.y0 // BAND), int(box.y1 // BAND) + 1):
            for seq, r in self.bands.get(k, ()):
                if seq > after and self._covered(seq, r, box) > share * (abs(box) or 1.0) and r not in out:
                    out.append(r)
        return out

    def share(self, box: pymupdf.Rect, after: int) -> float:
        """The largest share of `box` one fill painted after `after` hides."""
        area = abs(box) or 1.0
        best = 0.0
        for k in range(int(box.y0 // BAND), int(box.y1 // BAND) + 1):
            for seq, r in self.bands.get(k, ()):
                if seq > after:
                    best = max(best, self._covered(seq, r, box) / area)
        return best

    def glyph_share(self, ch: Char, dx: float = 0.0) -> float:
        """The largest share of a glyph's ink box a later fill hides; with
        `dx`, were it drawn that much further along its line at the same
        place in the painting order."""
        s = self.seqno(ch)
        if s is None or not self.fills:
            return 0.0
        box = _ink(ch)
        return self.share(pymupdf.Rect(box.x0 + dx, box.y0, box.x1 + dx, box.y1) if dx else box, s)

    def glyph_covers(self, ch: Char) -> list[pymupdf.Rect]:
        """The later fills covering part of a glyph's ink box."""
        s = self.seqno(ch)
        return [] if s is None else self.covers(_ink(ch), s)

    def hidden_share(self, chars: list[Char]) -> float:
        ink = [c for c in chars if c.c.strip()]
        if not ink:
            return 0.0
        return sum(1 for c in ink if self.hidden(c)) / len(ink)


# A glyph moved with its line keeps how covered it is: one that ends up (or
# started) at least this much covered may change by no more than MOVE_SLACK.
MOVE_SHARE = 0.3
MOVE_SLACK = 0.05


def moved_cover_change(was: float, now: float) -> str | None:
    """"buried" or "uncovered" when a moved glyph's covered share changed
    too much (see MOVE_SHARE), else None."""
    if now >= MOVE_SHARE and now > was + MOVE_SLACK:
        return "buried"
    if was >= MOVE_SHARE and now < was - MOVE_SLACK:
        return "uncovered"
    return None


class _Alpha:
    """A picture's soft mask, mapped onto its box on the page."""

    def __init__(self, mask: "numpy.ndarray", box: pymupdf.Rect):
        self.mask = mask
        self.box = box

    def mean(self, part: pymupdf.Rect) -> float:
        h, w = self.mask.shape
        b = self.box
        c0 = max(0, min(w - 1, int((part.x0 - b.x0) / (b.width or 1.0) * w)))
        c1 = max(c0 + 1, min(w, int(-(-(part.x1 - b.x0) / (b.width or 1.0) * w // 1))))
        r0 = max(0, min(h - 1, int((part.y0 - b.y0) / (b.height or 1.0) * h)))
        r1 = max(r0 + 1, min(h, int(-(-(part.y1 - b.y0) / (b.height or 1.0) * h // 1))))
        return float(self.mask[r0:r1, c0:c1].mean()) / 255.0


def _soft_mask(doc: pymupdf.Document, xref: int, transform) -> _Alpha | None:
    """The soft mask of an upright picture, or None when it has none we can map."""
    import numpy

    kind, ref = doc.xref_get_key(xref, "SMask")
    if kind != "xref":
        return None
    a, b, c, d, e, f = transform
    if abs(b) > 1e-6 or abs(c) > 1e-6 or a <= 0 or d <= 0:
        return None  # rotated or flipped: not mapped
    pix = pymupdf.Pixmap(doc, int(ref.split()[0]))
    if pix.n != 1 or pix.alpha:
        pix = pymupdf.Pixmap(pymupdf.csGRAY, pix)
    mask = numpy.frombuffer(pix.samples, dtype=numpy.uint8).reshape(pix.height, pix.stride)[:, :pix.width]
    return _Alpha(mask, pymupdf.Rect(e, f, e + a, f + d))


def _pictures(page: pymupdf.Page) -> list[tuple[int, pymupdf.Rect, _Alpha | None]]:
    """Pictures that hide what was painted under them, by painting order: an
    opaque one over its box as the clip in effect at its Do cuts it, one with
    a soft mask where the mask is opaque. Only a picture painted normally
    hides anything: not one blended (Multiply, ...), drawn with less than
    full opacity or a soft-mask group, or under a clip of another shape.
    Pictures the page's own content does not draw directly (inside a form
    XObject, inline images) are not looked at."""
    try:
        if not page.get_images():
            return []
        draws = _image_draws(page)
        if not draws:
            return []
        info = page.get_image_info(xrefs=True)
        out = []
        masks: dict[int, _Alpha | None] = {}
        used: set[int] = set()
        for seq, (kind, bbox) in enumerate(page.get_bboxlog()):
            if kind != "fill-image":
                continue
            r = pymupdf.Rect(bbox)
            k = next((i for i, d in enumerate(draws) if i not in used and _same_box(d["bbox"], r)), None)
            if k is None:
                continue
            used.add(k)
            draw = draws[k]
            if not draw["normal"] or draw["clip_unknown"]:
                continue
            if draw["clip"] is not None:
                r = r & pymupdf.Rect(draw["clip"])
                if r.is_empty:
                    continue
            same = [i for i in info if _same_box(pymupdf.Rect(i["bbox"]), pymupdf.Rect(bbox))]
            if not same:
                continue
            i = same[0]
            if not i.get("has-mask"):
                out.append((seq, r, None))
                continue
            xref = int(i.get("xref") or 0)
            if xref <= 0:
                continue
            if xref not in masks:
                try:
                    masks[xref] = _soft_mask(page.parent, xref, i["transform"])
                except Exception:  # noqa: BLE001
                    masks[xref] = None
            if masks[xref] is not None:
                out.append((seq, r, masks[xref]))
        return out
    except Exception:  # noqa: BLE001
        return []


def _same_box(a: pymupdf.Rect, b: pymupdf.Rect) -> bool:
    return max(abs(a.x0 - b.x0), abs(a.y0 - b.y0), abs(a.x1 - b.x1), abs(a.y1 - b.y1)) < 0.5


def _image_draws(page: pymupdf.Page) -> list[dict]:
    """Every image XObject the page's own content draws, in order: its box,
    the rectangular clip in effect (or that the clip is of another shape),
    and whether it is painted normally (Normal blend, full opacity, no soft
    mask group). Blend mode, opacity and soft mask each stay in effect until
    a graphics state sets that one again (or Q restores it)."""
    from . import content as cs
    from . import surgery as sg
    from .pagecontent import JoinedContent

    doc = page.parent
    images = {str(img[7]): img[0] for img in page.get_images(full=True) if not img[9]}
    gstates = _ext_gstates(doc, page)
    to_page = page.transformation_matrix
    ctm, clip, clip_unknown = cs.IDENTITY, None, False
    paint = {"BM": True, "ca": True, "SMask": True}
    stack: list[tuple] = []
    path_rects: list = []
    path_points: list = []
    pending = False
    out = []
    for ins in cs.tokenize(JoinedContent(doc, page).data):
        op, o = ins.op, ins.operands
        if op == "re" and len(o) >= 4:
            path_rects.append(sg._rect_clip(o, ctm, to_page))
            path_points.append(None)
        elif op in ("m", "l"):
            path_rects.append(None)
            path_points.append(sg._point(o, ctm, to_page) if op == "l" or not path_points else None)
        elif op in ("c", "v", "y", "h"):
            path_rects.append(None)
            if op != "h":
                path_points.append(None)
        elif op in ("W", "W*"):
            pending = True
        elif op in ("n", "f", "F", "f*", "S", "s", "B", "B*", "b", "b*"):
            if pending:
                rect = path_rects[0] if len(path_rects) == 1 else sg._lines_rect(path_points)
                if rect is not None:
                    clip = sg._intersect(clip, rect)
                else:
                    clip_unknown = True
            path_rects, path_points, pending = [], [], False
        elif op == "q":
            stack.append((ctm, clip, clip_unknown, dict(paint)))
        elif op == "Q":
            if stack:
                ctm, clip, clip_unknown, paint = stack.pop()
        elif op == "cm" and len(o) == 6:
            try:
                ctm = cs.mat_mul(tuple(float(v) for v in o), ctm)
            except (TypeError, ValueError):
                pass
        elif op == "gs" and o:
            sets = gstates.get(str(o[0]))
            paint.update(sets if sets is not None else dict.fromkeys(paint, False))
        elif op == "Do" and o and str(o[0]) in images:
            corners = [pymupdf.Point(cs.mat_mul((1.0, 0.0, 0.0, 1.0, x, y), ctm)[4:6]) * to_page
                       for x, y in ((0, 0), (1, 0), (0, 1), (1, 1))]
            box = pymupdf.Rect(min(p.x for p in corners), min(p.y for p in corners),
                               max(p.x for p in corners), max(p.y for p in corners))
            out.append({"bbox": box, "clip": clip, "clip_unknown": clip_unknown, "normal": all(paint.values()),
                        "xref": images[str(o[0])]})
    return out


def _ext_gstates(doc: pymupdf.Document, page: pymupdf.Page) -> dict[str, dict[str, bool]]:
    """The page's graphics states by name: of blend mode, fill opacity and
    soft mask, the ones each sets, and whether it sets them to paint normally
    (Normal or Compatible, opacity 1, no soft mask). A state that cannot be
    read counts as not normal."""
    import re

    def value(src: str, key: str) -> str | None:
        m = re.search(rf"/{key}\s*(\[[^\]]*\]|/[^\s/<>\[\]()]+|[-+]?[\d.]+|<<.*?>>|\d+\s+0\s+R)", src, re.S)
        return m.group(1) if m else None

    def sets(src: str) -> dict[str, bool]:
        out = {}
        bm = value(src, "BM")
        if bm is not None:
            first = re.findall(r"/([^\s/\]]+)", bm)
            out["BM"] = bool(first) and first[0] in ("Normal", "Compatible")
        ca = value(src, "ca")
        if ca is not None:
            try:
                out["ca"] = float(ca) >= 0.99
            except ValueError:
                out["ca"] = False
        sm = value(src, "SMask")
        if sm is not None:
            out["SMask"] = sm == "/None"
        return out

    out: dict[str, dict[str, bool]] = {}
    try:
        kind, res = doc.xref_get_key(page.xref, "Resources")
        if kind == "xref":
            kind, eg = doc.xref_get_key(int(res.split()[0]), "ExtGState")
        elif kind == "dict":
            kind, eg = doc.xref_get_key(page.xref, "Resources/ExtGState")
        else:
            return out
        if kind == "xref":
            eg = doc.xref_object(int(eg.split()[0]), compressed=True)
        elif kind != "dict":
            return out
        body = eg.strip()[2:-2] if eg.strip().startswith("<<") else eg
        for m in re.finditer(r"/([^\s/<>\[\]()]+)\s*(\d+)\s+0\s+R", body):
            out[m.group(1)] = sets(doc.xref_object(int(m.group(2)), compressed=True))
        for m in re.finditer(r"/([^\s/<>\[\]()]+)\s*<<(.*?)>>", body, re.S):
            out[m.group(1)] = sets(m.group(2))
    except Exception:  # noqa: BLE001
        return {}
    return out
