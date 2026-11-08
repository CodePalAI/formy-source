"""Which digit a font's code really draws, read from its rendering.

A PDF's /ToUnicode map is what text extraction reads, and the editor encodes
new text through it; the font program's own cmap can be wrong too (t20480's
ArialMT lists «o» as «m»). Some producers scramble the digits' ToUnicode:
T90659's Arial maps the glyph «two» to «0», so a «0» written through it drew
«2» while every extractor read «0». The only truth is the drawing: each code
is drawn alone with the page's own font resource on a scratch page, rendered,
and matched against the shapes of the digits in Helvetica, Times and the
bundled Liberation Sans.
A code is judged `agree` (it draws the digit), `wrong` (it draws another
digit, or nothing) or `unsure` (a shape like no reference). An unsure code is
trusted only when its /ToUnicode and the font program's own cmap agree on it
(the code's glyph is the program's glyph for that digit): either map alone
can be wrong, the two agreeing on an odd-looking digit is the normal case.
"""

from __future__ import annotations

import numpy
import pymupdf

SIZE = 100.0  # pt the code is drawn at
BOX = 28  # px of the normalized shape
DIGITS = "0123456789"
MIN_SCORE = 0.55
MIN_MARGIN = 0.08

_REFS: dict[str, list[numpy.ndarray]] | None = None


def _shape(pix: pymupdf.Pixmap) -> numpy.ndarray | None:
    """The ink of a rendering, cropped and fit into a BOX x BOX square."""
    return _ink(pix)[0]


def _ink(pix: pymupdf.Pixmap) -> tuple[numpy.ndarray | None, float]:
    """The normalized shape of a rendering's ink, and how tall the ink is in
    em (a rendering at SIZE pt, 72 dpi: SIZE px to the em)."""
    shape, height, _width = _ink_box(pix)
    return shape, height


# Where the scratch page and the references draw the baseline: a code drawn at
# PDF y 60 on a 200 pt page, a reference inserted at y 140, 72 dpi.
BASELINE_ROW = 140


def _ink_box(pix: pymupdf.Pixmap) -> tuple[numpy.ndarray | None, float, float]:
    """The normalized shape of a rendering's ink, and its height and width in em."""
    shape, geo = _ink_geometry(pix)
    return shape, geo["height"], geo["width"]


def _ink_geometry(pix: pymupdf.Pixmap) -> tuple[numpy.ndarray | None, dict]:
    """The normalized shape of a rendering's ink and where the ink is, in em:
    height, width, top and bottom against the baseline (below it negative),
    and how many separate runs of rows it makes (a colon two, a period one)."""
    from PIL import Image

    gray = numpy.frombuffer(pix.samples, dtype=numpy.uint8).reshape(pix.height, pix.width, pix.n)[:, :, 0]
    ink = gray < 128
    rows, cols = numpy.where(ink)
    if len(rows) < 1:
        return None, {"height": 0.0, "width": 0.0, "top": 0.0, "bottom": 0.0, "runs": 0, "run_heights": []}
    filled = numpy.flatnonzero(ink.any(axis=1))
    breaks = numpy.flatnonzero(numpy.diff(filled) > 1)
    starts = numpy.concatenate(([filled[0]], filled[breaks + 1]))
    ends = numpy.concatenate((filled[breaks], [filled[-1]]))
    geo = {"height": float((rows.max() - rows.min() + 1) / SIZE), "width": float((cols.max() - cols.min() + 1) / SIZE),
           "top": float((BASELINE_ROW - rows.min()) / SIZE), "bottom": float((BASELINE_ROW - rows.max() - 1) / SIZE),
           "runs": int(len(starts)), "run_heights": [float((e - b + 1) / SIZE) for b, e in zip(starts, ends)]}
    height, width = geo["height"], geo["width"]
    if len(rows) < 4:
        return None, geo
    crop = ink[rows.min():rows.max() + 1, cols.min():cols.max() + 1]
    h, w = crop.shape
    scale = (BOX - 2) / max(h, w)
    img = Image.fromarray((crop * 255).astype(numpy.uint8)).resize(
        (max(1, round(w * scale)), max(1, round(h * scale))), Image.BILINEAR)
    out = numpy.zeros((BOX, BOX), dtype=numpy.float32)
    a = numpy.asarray(img, dtype=numpy.float32) / 255.0
    y0, x0 = (BOX - a.shape[0]) // 2, (BOX - a.shape[1]) // 2
    out[y0:y0 + a.shape[0], x0:x0 + a.shape[1]] = a
    return out, geo


def _blur(a: numpy.ndarray) -> numpy.ndarray:
    """A 3x3 box blur, twice: a one-pixel shift of a thin stroke is no mismatch."""
    for _ in range(2):
        p = numpy.pad(a, 1, mode="constant")
        a = sum(p[dy:dy + a.shape[0], dx:dx + a.shape[1]] for dy in range(3) for dx in range(3)) / 9.0
    return a


def _similarity(a: numpy.ndarray, b: numpy.ndarray) -> float:
    a, b = _blur(a), _blur(b)
    return float(numpy.minimum(a, b).sum() / max(numpy.maximum(a, b).sum(), 1e-6))


def _references() -> dict[str, list[numpy.ndarray]]:
    global _REFS
    if _REFS is None:
        from .fallback import font_path

        refs: dict[str, list[numpy.ndarray]] = {d: [] for d in DIGITS + SHAPED + LOOKALIKE}
        # sans and serif, regular and bold: MuPDF's own Helvetica and Times, and the bundled font
        faces: list[tuple[str, str | None]] = [("helv", None), ("hebo", None), ("tiro", None), ("tibo", None)]
        faces += [("R", path) for path in (font_path(False), font_path(True)) if path]
        for name, path in faces:
            for d in DIGITS + SHAPED + LOOKALIKE:
                doc = pymupdf.open()
                page = doc.new_page(width=200, height=200)
                if path:
                    page.insert_font(fontname=name, fontfile=path)
                page.insert_text((40, 140), d, fontname=name, fontsize=SIZE)
                shape = _shape(page.get_pixmap(alpha=False, colorspace=pymupdf.csGRAY))
                if shape is not None:
                    refs[d].append(shape)
        _REFS = refs
    return _REFS


_BLURRED: dict[str, numpy.ndarray] | None = None


def _blurred_references() -> dict[str, numpy.ndarray]:
    """Each digit's reference shapes, blurred once, stacked: (faces, BOX, BOX)."""
    global _BLURRED
    if _BLURRED is None:
        _BLURRED = {d: numpy.stack([_blur(r) for r in rs]) for d, rs in _references().items() if rs}
    return _BLURRED


def scores(shape: numpy.ndarray | None, keys: str = DIGITS) -> dict[str, float]:
    """How like each of `keys` (the digits, by default) in the reference fonts
    a shape is (0 to 1)."""
    if shape is None:
        return {d: 0.0 for d in keys}
    q = _blur(shape)[None, :, :]
    out = {}
    for d, refs in _blurred_references().items():
        if d not in keys:
            continue
        inter = numpy.minimum(q, refs).sum(axis=(1, 2))
        union = numpy.maximum(q, refs).sum(axis=(1, 2))
        out[d] = float((inter / numpy.maximum(union, 1e-6)).max())
    return out


def classify(shape: numpy.ndarray | None, keys: str = DIGITS) -> str | None:
    """The one of `keys` (a digit, by default) a shape clearly is, or None."""
    ranked = sorted(((v, d) for d, v in scores(shape, keys).items()), reverse=True)
    (best, digit), (second, _d) = ranked[0], ranked[1]
    return digit if best >= MIN_SCORE and best - second >= MIN_MARGIN else None


# A match must beat every other key by this much: a near-tie between two
# digits is unsure (the maps decide), never a match for both.
TIE_MARGIN = 0.02


def looks_like(shape: numpy.ndarray | None, digit: str, keys: str = DIGITS) -> bool:
    """Whether a shape draws `digit`: close to its reference, and ahead of
    every other key by TIE_MARGIN. A dot, a letter or another digit does not."""
    s = scores(shape, keys)
    own = s.get(digit, 0.0)
    return own >= MIN_SCORE and own >= max(v for d, v in s.items() if d != digit) + TIE_MARGIN


AGREE, UNSURE, WRONG = "agree", "unsure", "wrong"
# The marks numbers and labels are written with («10.2026», «08-6060606»,
# «12:30», «04/2026», «*6050», «+972», «(08)», «#3»), judged by where their ink
# is: the scrambled fonts that draw «2» for «0» draw «1» for «.» too (t70,
# T90659, t295; «0» in t3222). «/» and «#» are a digit's size and are matched
# against reference shapes like the digits; the others by their runs of ink
# and their place against the baseline.
SHAPED = "/#"
# Marks a digit's height: matched against their own shapes and the digits', so a
# digit never passes as one (Times «0 2 3 4 6 7 8» fit «+» by size and place).
LOOKALIKE = "+()*:,"  # «,» too: a subscript or inferior digit a map calls a comma
DASHES = "-\u2010\u2011"
EN_DASH = "\u2013"
PUNCT = ".,:*+()" + SHAPED + DASHES + EN_DASH
# A right-to-left run draws a bracket's mirror image (Unicode bidi mirroring).
MIRROR = {"(": ")", ")": "("}


def judge_punct(height: float, width: float, ch: str, top: float | None = None, bottom: float | None = None,
                runs: int | None = None, run_heights: list[float] | None = None) -> str:
    """AGREE when a mark's ink has that mark's size, runs and place (when
    known: `top` and `bottom` against the baseline, in em; `runs` of rows and
    each run's height), else WRONG."""
    if height <= 0 or width <= 0:
        return WRONG
    place = top is not None and bottom is not None
    mid = (top + bottom) / 2 if place else None

    def on_baseline() -> bool:
        return not place or -0.04 <= bottom <= 0.07

    def one_run() -> bool:
        return runs is None or runs == 1

    if ch == ".":
        ok = (0.04 <= height <= 0.2 and 0.04 <= width <= 0.25 and 0.4 <= width / height <= 2.5
              and one_run() and on_baseline())
    elif ch == ",":
        ok = (0.08 <= height <= 0.4 and width <= 0.25 and one_run()
              and (not place or (bottom < -0.02 and top <= 0.22)))
    elif ch in DASHES:
        ok = height <= 0.15 and 1.5 * height <= width <= 0.5 and one_run() and (not place or 0.12 <= mid <= 0.45)
    elif ch == EN_DASH:
        ok = height <= 0.15 and 0.4 <= width <= 0.75 and one_run() and (not place or 0.12 <= mid <= 0.45)
    elif ch == ":":
        # two dots: «!», «i» and «;» are two runs too, but one of them is no dot
        ok = (0.25 <= height <= 0.75 and width <= 0.25 and (runs is None or runs == 2) and on_baseline()
              and (run_heights is None or (len(run_heights) == 2 and all(0.03 <= h <= 0.2 for h in run_heights))))
    elif ch in "()":
        ok = height >= 0.7 and width <= 0.4 and one_run() and (not place or (bottom <= -0.08 and top >= 0.6))
    elif ch == "*":
        ok = 0.15 <= height <= 0.5 and 0.15 <= width <= 0.6 and (not place or bottom >= 0.2)
    elif ch == "+":
        ok = (0.3 <= height <= 0.7 and 0.3 <= width <= 0.7 and one_run()
              and (not place or (bottom >= -0.02 and 0.15 <= mid <= 0.5)))
    else:
        ok = False
    return AGREE if ok else WRONG


def judge_mark(shape: numpy.ndarray | None, ch: str, geo: dict) -> str:
    """AGREE, WRONG or UNSURE for a code that should draw the mark `ch`: WRONG
    when it draws nothing or clearly a digit (or, for «/» and «#», clearly
    another of them), UNSURE when it is not that mark's shape or place."""
    if shape is None and geo.get("height", 0.0) <= 0:
        return WRONG
    if ch in SHAPED:
        keys = DIGITS + SHAPED
        if shape is not None and looks_like(shape, ch, keys):
            return AGREE
        other = classify(shape, keys) if shape is not None else None
        return WRONG if other is not None and other != ch else UNSURE
    digit_sized = shape is not None and geo.get("height", 0.0) >= MIN_HEIGHT
    if ch in LOOKALIKE and digit_sized:
        # Marks whose size and place a digit can have («+ ( ) * :»): matched
        # against their own shapes (a bracket may be drawn as its mirror, as
        # right-to-left fonts do) and the digits'. The others' size windows
        # leave no digit in (a comma is at most 0.4 em: David's, 0.31 em tall,
        # reads as «1» once scaled up, and is a comma).
        own = ch + MIRROR.get(ch, "")
        best = classify(shape, DIGITS + own)
        if best is not None and best not in (ch, MIRROR.get(ch, ch)):
            return WRONG  # clearly a digit, not this mark
    if judge_punct(geo["height"], geo["width"], ch, geo.get("top"), geo.get("bottom"), geo.get("runs"),
                   geo.get("run_heights")) == AGREE:
        return AGREE
    return WRONG if shape is None or (digit_sized and classify(shape) is not None) else UNSURE


# Below this, a shape is like no digit at all (a letter, a symbol): wrong, not unsure.
NO_DIGIT = 0.35
# A digit's ink is at least this tall (old-style figures about 0.45 em): a dot,
# a comma or a dash is not one, whatever its normalized shape looks like.
MIN_HEIGHT = 0.3


def judge(shape: numpy.ndarray | None, digit: str, height: float | None = None) -> str:
    """AGREE when the shape draws `digit`, WRONG when it draws nothing, another
    digit clearly, something far shorter than a digit or nothing like one,
    else UNSURE. `height` is the ink's height in em, when known."""
    if shape is None or (height is not None and height < MIN_HEIGHT):
        return WRONG
    if looks_like(shape, digit):
        return AGREE
    s = scores(shape)
    if max(s.values()) < NO_DIGIT:
        return WRONG
    other = classify(shape)
    return WRONG if other is not None and other != digit else UNSURE


class DigitReader:
    """Reads what a code of a page's font draws, by drawing it alone with the
    page's own font resource (fonts of the page's form XObjects too)."""

    def __init__(self, doc: pymupdf.Document, pno: int):
        self.doc = doc
        self.pno = pno
        self._scratch: pymupdf.Document | None | bool = None
        self._fonts: dict[str, tuple[int, str]] = {}  # resource name -> (scratch xref, basefont)
        self._cache: dict[tuple[str, str], tuple[numpy.ndarray | None, int | None, dict]] = {}
        self._programs: dict[str, pymupdf.Font | None] = {}

    def _page(self) -> pymupdf.Page | None:
        """The scratch page; None when the page cannot be copied (then no code
        can be drawn: every verdict is unsure and no maps agree)."""
        if self._scratch is False:
            return None
        if self._scratch is None:
            try:
                return self._build()
            except Exception:  # noqa: BLE001 - a page MuPDF cannot copy: nothing is known about its codes
                self._scratch, self._fonts = False, {}
                return None
        return self._scratch[0]

    def _build(self) -> pymupdf.Page:
        scratch = pymupdf.open()
        # widgets=False: with widgets, insert_pdf rewrites the SOURCE's /AcroForm
        # (t268's widgets then hang outside it: qpdf warns, the edit grades red)
        scratch.insert_pdf(self.doc, from_page=self.pno, to_page=self.pno, annots=False, links=False, widgets=False)
        page = scratch[0]
        # The page's own fonts first, then those only its form XObjects name.
        for xref, _ext, _type, basefont, name, _enc, *rest in sorted(
                page.get_fonts(full=True), key=lambda f: bool(f[6] if len(f) > 6 else 0)):
            if name and name not in self._fonts:
                self._fonts[name] = (xref, basefont)
        fonts = " ".join(f"/{n} {x} 0 R" for n, (x, _b) in self._fonts.items())
        # a direct /Resources of fonts only: nothing inherited or shared is touched
        scratch.xref_set_key(page.xref, "Resources", f"<</Font <<{fonts}>>>>")
        scratch.xref_set_key(page.xref, "MediaBox", "[0 0 200 200]")
        for key in ("CropBox", "TrimBox", "BleedBox", "ArtBox", "Annots", "Group"):
            scratch.xref_set_key(page.xref, key, "null")
        scratch.xref_set_key(page.xref, "Rotate", "0")
        contents = scratch.get_new_xref()
        scratch.update_object(contents, "<<>>")
        scratch.update_stream(contents, b" ")
        scratch.xref_set_key(page.xref, "Contents", f"{contents} 0 R")
        self._contents = contents
        self._scratch = scratch
        return scratch[0]

    def knows(self, resource: str, basefont: str | None = None) -> bool:
        """Whether the page's resource name is this font (by its BaseFont when given)."""
        self._page()
        got = self._fonts.get(resource)
        return got is not None and (basefont is None or got[1] == basefont)

    def _draw(self, resource: str, hexcode: str) -> tuple[numpy.ndarray | None, int | None, dict]:
        """(shape, glyph id, ink geometry: _ink_geometry) of one code drawn alone."""
        key = (resource, hexcode)
        if key not in self._cache:
            shape, gid, geo = None, None, {"height": 0.0, "width": 0.0, "top": 0.0, "bottom": 0.0, "runs": 0}
            try:
                page = self._page()
                if page is None:
                    raise ValueError("no scratch page")
                stream = f"q 0 g BT /{resource} {SIZE:g} Tf 1 0 0 1 40 60 Tm 0 Tr <{hexcode}> Tj ET Q".encode()
                self._scratch.update_stream(self._contents, stream)
                page = self._scratch.reload_page(page)
                shape, geo = _ink_geometry(page.get_pixmap(alpha=False, colorspace=pymupdf.csGRAY))
                gids = [ch[1] for span in page.get_texttrace() for ch in span["chars"]]
                gid = gids[0] if len(gids) == 1 and gids[0] > 0 else None
            except Exception:  # noqa: BLE001 - a code that cannot be drawn here draws nothing we know
                pass
            self._cache[key] = (shape, gid, geo)
        return self._cache[key]

    def shape(self, resource: str, hexcode: str) -> numpy.ndarray | None:
        """The normalized shape a code of the page's font resource draws."""
        return self._draw(resource, hexcode)[0]

    def read(self, resource: str, hexcode: str) -> str | None:
        return classify(self.shape(resource, hexcode))

    def draws(self, resource: str, hexcode: str, digit: str) -> bool:
        return looks_like(self.shape(resource, hexcode), digit)

    def verdict(self, resource: str, hexcode: str, digit: str, basefont: str | None = None) -> str:
        """AGREE, WRONG or UNSURE for a code that should draw `digit` (or one
        of PUNCT); UNSURE when the resource is not this font on the page
        (nothing to draw it with). A mark whose font program gives that mark
        another glyph is UNSURE even when its drawing passes."""
        if not self.knows(resource, basefont):
            return UNSURE
        shape, _gid, geo = self._draw(resource, hexcode)
        if digit in PUNCT:
            v = judge_mark(shape, digit, geo)
            if v == AGREE and self.maps_conflict(resource, hexcode, digit):
                return UNSURE
            return v
        return judge(shape, digit, geo["height"])

    def _program(self, resource: str) -> pymupdf.Font | None:
        """The embedded font program, read by MuPDF (FreeType: lenient with
        the damaged cmap tables of some Word subsets); None without one."""
        if resource not in self._programs:
            font = None
            try:
                xref = self._fonts[resource][0]
                _name, _ext, _type, data = self._scratch.extract_font(xref)
                if data:
                    font = pymupdf.Font(fontbuffer=data)
            except Exception:  # noqa: BLE001 - no readable program: the maps cannot agree
                font = None
            self._programs[resource] = font
        return self._programs[resource]

    def _program_gids(self, resource: str, char: str) -> set[int]:
        """The glyphs the font program's own cmap gives `char` (a bracket's
        mirror too: right-to-left text draws it); empty when it has none. A
        symbolic font's cmap (3,0) is keyed U+F000 + code: there a code that
        is the character itself (WinAnsi codes, T652's David) agrees, and a
        re-encoded subset's other codes (Bullzip) disagree, never the reverse."""
        font = self._program(resource)
        if font is None:
            return set()
        out = set()
        for c in (char, MIRROR.get(char, char)):
            for cp in (ord(c), 0xF000 + ord(c)):
                gid = font.has_glyph(cp)
                if gid:
                    out.add(gid)
        return out

    def maps_agree(self, resource: str, hexcode: str, char: str, basefont: str | None = None) -> bool:
        """Whether the glyph a code draws is the font program's own glyph for
        `char` (the code's /ToUnicode says `char`). False when either is unknown."""
        if not self.knows(resource, basefont):
            return False
        gid = self._draw(resource, hexcode)[1]
        return gid is not None and gid in self._program_gids(resource, char)

    def maps_conflict(self, resource: str, hexcode: str, char: str) -> bool:
        """Whether the font program gives `char` a glyph, and not the one the
        code draws (a program without `char` is no conflict)."""
        gid = self._draw(resource, hexcode)[1]
        want = self._program_gids(resource, char)
        return bool(want) and gid is not None and gid not in want

    def trusted(self, resource: str, hexcode: str, digit: str, basefont: str | None = None) -> bool:
        """A code may write `digit`: its rendering agrees, or is unsure while
        its /ToUnicode and the font program's cmap agree."""
        v = self.verdict(resource, hexcode, digit, basefont)
        return v == AGREE or (v == UNSURE and self.maps_agree(resource, hexcode, digit, basefont))
