"""Font ladder: write new text with the fonts the PDF already embeds.

Step 1 (always tried first) reuses the original character codes of a font
resource on the page: the ToUnicode map is inverted, widths come from the
font's /W or /Widths, and the text is written as `<codes> Tj` with that very
font resource. This works for Word's Identity-H subsets and for Bullzip's
re-encoded subsets alike, adds no font to the file and cannot fall back to
another typeface. A font that lacks a needed character is never replaced by
a system font: the edit is refused and the document goes to review.
"""

from __future__ import annotations

import logging

import re
from dataclasses import dataclass, field

import pymupdf

from . import content as cs

_BFCHAR = re.compile(rb"beginbfchar(.*?)endbfchar", re.S)
_BFRANGE = re.compile(rb"beginbfrange(.*?)endbfrange", re.S)
_HEX = re.compile(rb"<([0-9A-Fa-f\s]*)>")
_RANGE_LINE = re.compile(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f\s]*>|\[[^\]]*\])")
_CHAR_LINE = re.compile(rb"<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f\s]*)>")


def _utf16(hexstr: bytes) -> str:
    raw = bytes.fromhex(re.sub(rb"\s", b"", hexstr).decode("ascii") or "")
    if len(raw) % 2:
        raw += b"\x00"
    try:
        return raw.decode("utf-16-be")
    except UnicodeDecodeError:
        return ""


def parse_tounicode(data: bytes) -> tuple[dict[int, str], int]:
    """code -> unicode string, and the code width in bytes (1 or 2)."""
    out: dict[int, str] = {}
    width = 1
    for block in _BFCHAR.findall(data):
        for src, dst in _CHAR_LINE.findall(block):
            width = max(width, (len(src) + 1) // 2)
            out[int(src, 16)] = _utf16(dst)
    for block in _BFRANGE.findall(data):
        for lo, hi, dst in _RANGE_LINE.findall(block):
            width = max(width, (len(lo) + 1) // 2)
            a, b = int(lo, 16), int(hi, 16)
            if b - a > 10000:
                continue
            if dst.startswith(b"["):
                items = _HEX.findall(dst)
                for k, item in enumerate(items):
                    if a + k <= b:
                        out[a + k] = _utf16(item)
            else:
                base = _utf16(dst[1:-1])
                if not base:
                    continue
                for k in range(b - a + 1):
                    out[a + k] = base[:-1] + chr(ord(base[-1]) + k)
    return out, width


def _parse_value(text: str):
    """Parse a PDF value string (array/number/name) with the content tokenizer."""
    instrs = list(cs.tokenize((text + " X").encode("latin-1", "replace")))
    if not instrs:
        return None
    ops = instrs[0].operands
    return ops[0] if ops else None


def _get(doc: pymupdf.Document, xref: int, key: str):
    kind, value = doc.xref_get_key(xref, key)
    if kind == "null":
        return None, None
    if kind == "xref":
        ref = int(value.split()[0])
        return "xref", ref
    return kind, value


def _resolve_array(doc: pymupdf.Document, xref: int, key: str) -> list | None:
    kind, value = _get(doc, xref, key)
    if kind is None:
        return None
    if kind == "xref":
        value = doc.xref_object(value, compressed=True)
    parsed = _parse_value(value)
    return parsed if isinstance(parsed, list) else None


def _resolve_number(doc: pymupdf.Document, xref: int, key: str) -> float | None:
    kind, value = _get(doc, xref, key)
    if kind is None:
        return None
    if kind == "xref":
        value = doc.xref_object(value, compressed=True)
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


@dataclass
class FontInfo:
    xref: int
    resource: str
    basefont: str
    subtype: str
    code_bytes: int
    to_unicode: dict[int, str]
    widths: dict[int, float]
    default_width: float
    from_unicode: dict[str, int] = field(default_factory=dict)
    # Digits and marks whose code the drawing check took out of from_unicode or
    # replaced (it draws another character), with the code the map gave them:
    # an original glyph moved along its line is redrawn with that code, the
    # very glyph that was there (editor._rewrite_char).
    altered: dict[str, int] = field(default_factory=dict)

    @property
    def family(self) -> str:
        return self.basefont.split("+", 1)[-1]

    def codes_for(self, text: str) -> list[int] | None:
        out = []
        for ch in text:
            code = self.from_unicode.get(ch)
            if code is None:
                return None
            out.append(code)
        return out

    def can_encode(self, text: str) -> bool:
        return self.codes_for(text) is not None

    def missing(self, text: str) -> list[str]:
        return sorted({ch for ch in text if ch not in self.from_unicode})

    def advance(self, code: int) -> float:
        return self.widths.get(code, self.default_width)

    def text_width(self, text: str, size: float) -> float | None:
        codes = self.codes_for(text)
        if codes is None:
            return None
        return sum(self.advance(c) for c in codes) * size / 1000.0

    def hex(self, codes: list[int]) -> str:
        return "".join(f"{c:0{self.code_bytes * 2}X}" for c in codes)


def load_font(doc: pymupdf.Document, xref: int, resource: str, basefont: str,
              used: dict[int, int] | None = None) -> FontInfo | None:
    subtype = (doc.xref_get_key(xref, "Subtype")[1] or "").lstrip("/")
    kind, tu = _get(doc, xref, "ToUnicode")
    cmap: dict[int, str] = {}
    code_bytes = 1
    if kind == "xref":
        try:
            cmap, code_bytes = parse_tounicode(doc.xref_stream(tu) or b"")
        except Exception:  # noqa: BLE001
            cmap = {}
    if not cmap and subtype in ("TrueType", "Type1"):
        enc = doc.xref_get_key(xref, "Encoding")[1] or ""
        if enc.strip("/") == "WinAnsiEncoding":
            for code in range(32, 256):
                try:
                    cmap[code] = bytes([code]).decode("cp1252")
                except UnicodeDecodeError:
                    continue
    if not cmap:
        return None
    if subtype != "Type0":
        # Simple fonts always take one-byte codes, whatever width the
        # ToUnicode CMap writes its source codes in.
        code_bytes = 1
        cmap = {c: u for c, u in cmap.items() if c <= 0xFF}
    widths: dict[int, float] = {}
    default = 1000.0
    if subtype == "Type0":
        code_bytes = 2
        dxref = _first_ref(doc, xref, "DescendantFonts")
        if dxref is None:
            return None
        dw = _resolve_number(doc, dxref, "DW")
        default = dw if dw is not None else 1000.0
        warr = _resolve_array(doc, dxref, "W") or []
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
                if isinstance(lo, (int, float)) and isinstance(hi, (int, float)) and isinstance(w, (int, float)):
                    for c in range(int(lo), int(hi) + 1):
                        widths[c] = float(w)
                i += 3
            else:
                break
    else:
        first = _resolve_number(doc, xref, "FirstChar")
        warr = _resolve_array(doc, xref, "Widths")
        if first is None or warr is None:
            return None
        for k, w in enumerate(warr):
            if isinstance(w, (int, float)):
                widths[int(first) + k] = float(w)
        fd = _first_ref(doc, xref, "FontDescriptor")
        mw = _resolve_number(doc, fd, "MissingWidth") if fd else None
        default = mw if mw is not None else 0.0
    if subtype != "Type0":
        cmap = {c: u for c, u in cmap.items() if widths.get(c, 0) > 0 or u == " "}
        if not cmap:
            return None
    info = FontInfo(xref, resource, basefont, subtype, code_bytes, cmap, widths, default)
    # Prefer the codes the document itself used for a character.
    counts = used or {}
    best: dict[str, tuple[int, int]] = {}
    for code, uni in cmap.items():
        if len(uni) != 1:
            continue
        score = counts.get(code, 0)
        prev = best.get(uni)
        if prev is None or score > prev[1] or (score == prev[1] and code < prev[0]):
            best[uni] = (code, score)
    info.from_unicode = {u: c for u, (c, _s) in best.items()}
    return info


def _first_ref(doc: pymupdf.Document, xref: int, key: str) -> int | None:
    kind, value = doc.xref_get_key(xref, key)
    if kind == "xref":
        ref = int(value.split()[0])
        obj = doc.xref_object(ref, compressed=True).strip()
        if obj.startswith("["):  # an indirect array, e.g. DescendantFonts 32 0 R -> [33 0 R]
            m = re.search(r"(\d+)\s+0\s+R", obj)
            return int(m.group(1)) if m else None
        return ref
    if kind == "array":
        m = re.search(r"(\d+)\s+0\s+R", value)
        if m:
            return int(m.group(1))
    return None


class PageFonts:
    """Fonts referenced by one page, loaded lazily."""

    def __init__(self, doc: pymupdf.Document, page: pymupdf.Page):
        self.doc = doc
        self.pno = page.number
        self._reader = None
        self.entries = []
        for xref, _ext, _type, basefont, resource, _enc, *_ in page.get_fonts(full=True):
            self.entries.append((xref, resource, basefont))
        self._cache: dict = {}

    def by_basefont(self, name: str) -> list[FontInfo]:
        out = []
        for xref, resource, basefont in self.entries:
            if basefont == name or basefont.split("+", 1)[-1] == name:
                info = self.load(xref, resource, basefont)
                if info is not None:
                    out.append(info)
        return out

    def by_resource(self, resource: str) -> FontInfo | None:
        """The font behind a resource name, even without a ToUnicode map
        (enough to redraw a glyph by its original code)."""
        for xref, res, basefont in self.entries:
            if res != resource:
                continue
            info = self.load(xref, res, basefont)
            if info is not None:
                return info
            key = ("metrics", xref)
            if key not in self._cache:
                from . import surgery

                m = surgery.load_metrics(self.doc, xref)
                self._cache[key] = None if m is None or m.type3 else FontInfo(
                    xref, res, basefont, "", m.code_bytes, {}, m.widths, m.default)
            return self._cache[key]
        return None

    def drawable(self, resource: str) -> FontInfo | None:
        """The font behind a resource name, enough to redraw a glyph by its
        original code even when by_resource has nothing for it (a Type3 font):
        its code width and metrics, no map."""
        info = self.by_resource(resource)
        if info is not None:
            return info
        for xref, res, basefont in self.entries:
            if res != resource:
                continue
            key = ("drawable", xref)
            if key not in self._cache:
                from . import surgery

                m = surgery.load_metrics(self.doc, xref)
                self._cache[key] = None if m is None else FontInfo(
                    xref, res, basefont, "Type3" if m.type3 else "", m.code_bytes, {}, m.widths, m.default)
            return self._cache[key]
        return None

    def family_of(self, name: str) -> list[FontInfo]:
        fam = _family_key(name)
        out = []
        for xref, resource, basefont in self.entries:
            if _family_key(basefont.split("+", 1)[-1]) == fam:
                info = self.load(xref, resource, basefont)
                if info is not None:
                    out.append(info)
        return out

    def load(self, xref: int, resource: str, basefont: str) -> FontInfo | None:
        if xref not in self._cache:
            try:
                self._cache[xref] = load_font(self.doc, xref, resource, basefont)
                if self._cache[xref] is not None:
                    self._check_digits(self._cache[xref])
            except Exception:  # noqa: BLE001
                self._cache[xref] = None
        return self._cache[xref]

    def _check_digits(self, info: FontInfo) -> None:
        """A digit is written only with a code whose glyph draws that digit,
        read from its rendering: some producers scramble the digits'
        ToUnicode (T90659's Arial maps the glyph «two» to «0»), and the font
        program's own cmap can be wrong too. A code whose rendering is unsure
        is trusted only when its ToUnicode and the program's cmap agree. A
        digit no code draws is missing from this font (the bundled font draws
        it, or the edit is refused)."""
        from .glyphshape import DIGITS, PUNCT, DigitReader

        # and the punctuation numbers are written with: «.» drew «1» in the same fonts
        digits = [d for d in DIGITS + PUNCT if d in info.from_unicode]
        if not digits:
            return
        # once per font object and document: every page that uses it agrees
        done = getattr(self.doc, "_formy_digit_codes", None)
        if done is None:
            done = {}
            try:
                self.doc._formy_digit_codes = done
            except AttributeError:
                pass
        verdict = done.get(info.xref)
        if verdict is None:
            if self._reader is None:
                self._reader = DigitReader(self.doc, self.pno)
            reader = self._reader

            def trusted(code: int, d: str) -> bool:
                return reader.trusted(info.resource, info.hex([code]), d, info.basefont)

            verdict = {}
            for d in digits:
                if trusted(info.from_unicode[d], d):
                    verdict[d] = info.from_unicode[d]
                    continue
                good = [c for c, u in sorted(info.to_unicode.items())
                        if u == d and c != info.from_unicode[d] and trusted(c, d)]
                verdict[d] = good[0] if good else None
            if reader._scratch is False:
                # This page could not be copied: nothing is known here, but
                # another page that uses the same font may tell, so the
                # verdict is not kept for the document.
                if not getattr(self.doc, "_formy_copy_warned", False):
                    logging.getLogger(__name__).warning("digit reader: page %d cannot be copied; its fonts' digits "
                                                        "and marks are not used", self.pno + 1)
                    try:
                        self.doc._formy_copy_warned = True
                    except AttributeError:
                        pass
            else:
                done[info.xref] = verdict
        for d, code in verdict.items():
            if code != info.from_unicode.get(d):
                info.altered[d] = info.from_unicode[d]
            if code is None:
                info.from_unicode.pop(d, None)
            else:
                info.from_unicode[d] = code


def _family_key(name: str) -> str:
    """'Arial-BoldMT' / 'Arial,Bold' -> ('arial', True)-like key as a string."""
    n = name.lower().replace(" ", "")
    if n.endswith("regular") and len(n) > 7:
        n = n[:-7]  # "Liberation Sans Regular" is the font a span calls "LiberationSans"
    bold = "bold" in n or n.endswith(",b")
    base = re.split(r"[-,]", n, maxsplit=1)[0]
    base = base.replace("mt", "").replace("psmt", "")
    return f"{base}|{'b' if bold else 'r'}"


@dataclass
class Choice:
    font: FontInfo
    method: str
    codes: list[int | None]  # None: a space the font cannot draw, advanced over instead
    advances: list[float]  # points, per character
    width: float
    faux_bold: bool = False  # draw with fill+stroke: a bold span written with the regular subset


def _encode(info: FontInfo, text: str, size: float, space_adv: float | None) -> Choice | None:
    codes: list[int | None] = []
    advances: list[float] = []
    for ch in text:
        code = info.from_unicode.get(ch)
        if code is None:
            if ch == " " and space_adv is not None:
                codes.append(None)
                advances.append(space_adv)
                continue
            return None
        codes.append(code)
        advances.append(info.advance(code) * size / 1000.0)
    return Choice(info, "", codes, advances, sum(advances))


def choose(fonts: PageFonts, span_font: str, text: str, size: float,
           space_adv: float | None = None) -> tuple[Choice | None, str]:
    """Ladder for writing `text` in the style of a span using `span_font`.

    Spaces need no glyph: when the font has none, words are placed
    `space_adv` points apart. Returns (choice, reason); reason explains a
    refusal.
    """
    candidates = fonts.by_basefont(span_font)
    for info in candidates:
        choice = _encode(info, text, size, space_adv)
        if choice is not None:
            choice.method = "embedded_font"
            return choice, ""
    for info in fonts.family_of(span_font):
        if info in candidates:
            continue
        choice = _encode(info, text, size, space_adv)
        if choice is not None:
            choice.method = "embedded_font_sibling"
            return choice, ""
    if _family_key(span_font).endswith("|b"):
        # A bold subset that lacks a letter: the same family's regular subset,
        # drawn with fill and stroke (what Word itself does for synthetic bold).
        regular = _family_key(span_font)[:-2] + "|r"
        for xref, resource, basefont in fonts.entries:
            if _family_key(basefont.split("+", 1)[-1]) != regular:
                continue
            info = fonts.load(xref, resource, basefont)
            if info is None:
                continue
            choice = _encode(info, text, size, space_adv)
            if choice is not None:
                choice.method = "embedded_font_faux_bold"
                choice.faux_bold = True
                return choice, ""
    if not candidates:
        return None, f"font {span_font} has no usable character map"
    missing = [c for c in candidates[0].missing(text) if not (c == " " and space_adv is not None)]
    return None, f"font {span_font} lacks {''.join(missing)!r}"
