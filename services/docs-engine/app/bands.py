"""Headers and footers from an existing file (0.5.3.4).

analyze(): a page of a PDF, a Word file (through LibreOffice) or an image,
rendered for the import sheet, with the bands where its header and footer
are. crop(): the bands as 300-DPI PNGs that sit on the page where they were.

Detection is generic, so it works the same on vector, text and scanned
pages. It reads the rows of ink on the rendered bitmap: where the content
stops and starts, how wide the gaps are compared with the page's usual line
spacing, and long horizontal rules. A text page adds hints: pictures and
large type at the top, small type, page numbers, version dates and form
codes at the bottom. The header is the top of the page down to its best
split between 6% and 45% of the height; the footer runs from its best split
between 70% and 97% down to the bottom. Either is None when nothing there
reads as one.

A banner (an image less than 0.6 as tall as it is wide) is its own header.
Any other image is a page, a scan, and is read like one.
"""

from __future__ import annotations

import io
import json
import re
import unicodedata
from difflib import SequenceMatcher
from dataclasses import dataclass

import numpy as np

from . import formats, office
from .errors import EngineError, bad_request, corrupt, too_large, unsupported

ANALYZE_DPI = 130
CROP_DPI = 300
MAX_IMAGE_PIXELS = 40_000_000
# The only decoders Pillow may run on uploaded bytes: Studio accepts PNG and JPEG
# (StudioTemplateController: mimes:png,jpg,jpeg), and our own crops are PNG.
USER_IMAGE_FORMATS = ("PNG", "JPEG")
MAX_CROP_WIDTH = 3000
MIN_BAND = 0.02  # of the page height
HEADER_RANGE = (0.06, 0.45)
FOOTER_RANGE = (0.70, 0.97)
CONFIDENT = 0.35  # below it, no band
FOOTER_AIR_MM = 25.0  # text this far below the content is a footer, even in body-size type
HAIRLINE_MM = 0.6  # a run this thin is an edge, not a line of content
CLOSING_RULE_WIDTH = 0.6  # a letterhead's closing line runs across this much of the text width
CLOSING_RULE_MAX = 0.20  # in the top fifth of the page: deeper, a long line is a table's or a field's
CLOSING_RULE_ALONE_MM = 10.0  # and has no other rule this close under it
CLOSING_RULE_NEAR_MM = 5.0  # and closes lines no farther apart than this
CLOSING_RULE_CONFIDENCE = 0.6
BANNER_ASPECT = 0.6  # an image less tall than this (height / width) is a banner; any other is a page
A4_WIDTH_PT, A4_HEIGHT_PT = 595.3, 841.9
BAND_KEY = "formy-band"  # PNG text chunks of a crop: where it sits on its page
BLANK_INK = 1e-4  # a crop with less ink than this (a fraction of its pixels) is blank

_PAGE_NUMBER = re.compile(r"(?:עמוד|עמ['׳]|page)\s*\d+|\d+\s*(?:מתוך|of|/)\s*\d+|^\s*[-–]?\s*\d{1,3}\s*[-–]?\s*$",
                          re.IGNORECASE)
_VERSION = re.compile(r"(?<!\d)(?:0?[1-9]|1[0-2])[./](?:19|20)\d{2}(?!\d)|[\u0590-\u05FFA-Za-z.]{1,4}/\s*\d{2,6}")


@dataclass
class Source:
    """One page to read: a PDF page (`pdf`) or an image (`image`, PIL RGB)."""

    format: str  # pdf | docx | doc | png | jpg
    kind: str  # page | image
    page_count: int
    page: int
    width_pt: float
    height_pt: float
    pdf: object = None  # pymupdf.Document
    image: object = None  # PIL.Image (RGB)

    def close(self) -> None:
        if self.pdf is not None:
            self.pdf.close()


# --------------------------------------------------------------------------- input


def _sniff(data: bytes, filename: str | None) -> str:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(formats.OLE2_MAGIC) and "EncryptedPackage".encode("utf-16-le") in data[:200_000]:
        raise EngineError("encrypted", "the Word file is password protected", 422, "הקובץ מוגן בסיסמה. שמרו עותק בלי סיסמה והעלו אותו שוב.")
    try:
        return formats.sniff(data, filename)
    except EngineError as exc:
        raise unsupported(f"not a PDF, Word file or PNG/JPG image ({exc.message})") from exc


def _image(data: bytes):
    from PIL import Image, UnidentifiedImageError

    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        im = Image.open(io.BytesIO(data), formats=USER_IMAGE_FORMATS)
        im.load()
    except Image.DecompressionBombError as exc:
        raise too_large(f"the image is too large: {exc}") from exc
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise corrupt(f"cannot read the image: {exc}") from exc
    dpi = im.info.get("dpi")
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        flat = Image.new("RGB", im.size, (255, 255, 255))
        flat.paste(im, mask=im.split()[-1])
        im = flat
    else:
        im = im.convert("RGB")
    return im, (float(dpi[0]) if dpi and dpi[0] and float(dpi[0]) >= 50 else None)


def open_source(data: bytes, filename: str | None, page: int = 1) -> Source:
    fmt = _sniff(data, filename)
    if fmt in ("png", "jpg"):
        if page != 1:
            raise bad_request(f"page {page} is out of range 1..1")
        im, dpi = _image(data)
        w, h = im.size
        kind = "image" if h / w < BANNER_ASPECT else "page"
        if dpi:
            width_pt = w / dpi * 72
        elif kind == "page":
            width_pt = A4_WIDTH_PT if h >= w else A4_HEIGHT_PT  # no DPI: an A4 page, portrait or landscape
        else:
            width_pt = w * 0.75  # a banner without DPI: 96 DPI
        return Source(fmt, kind, 1, 1, round(width_pt, 1), round(width_pt * h / w, 1), image=im)
    from .pdf.inspect import open_pdf

    if fmt == "docx":
        from .docx.package import Package

        Package(data)  # zip-bomb and entry limits before LibreOffice opens it
    pdf_bytes = data if fmt == "pdf" else office.convert(data, fmt, "pdf", pdfua=False)
    doc = open_pdf(pdf_bytes)
    if not 1 <= page <= doc.page_count:
        count = doc.page_count
        doc.close()
        raise bad_request(f"page {page} is out of range 1..{count}")
    rect = doc[page - 1].rect
    return Source(fmt, "page", doc.page_count, page, round(rect.width, 1), round(rect.height, 1), pdf=doc)


def render(src: Source, dpi: float):
    """The page as a PIL RGB image at `dpi`."""
    from PIL import Image

    if src.pdf is not None:
        pix = src.pdf[src.page - 1].get_pixmap(dpi=int(dpi), alpha=False)
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    im = src.image
    width = max(1, round(src.width_pt / 72 * dpi))
    if src.kind == "image" or abs(width - im.width) <= 1:
        return im
    return im.resize((width, max(1, round(im.height * width / im.width))), Image.LANCZOS)


# --------------------------------------------------------------------------- detection


def _otsu(gray: np.ndarray) -> int:
    hist = np.bincount(gray.ravel(), minlength=256).astype(np.float64)
    total = gray.size
    cum = np.cumsum(hist)
    mean = np.cumsum(hist * np.arange(256))
    best, t_best = -1.0, 128
    for t in range(1, 255):
        w0, w1 = cum[t], total - cum[t]
        if w0 == 0 or w1 == 0:
            continue
        m0, m1 = mean[t] / w0, (mean[-1] - mean[t]) / w1
        between = w0 * w1 * (m0 - m1) ** 2
        if between > best:
            best, t_best = between, t
    return t_best


def ink_mask(gray: np.ndarray, scanned: bool) -> np.ndarray:
    """Dark pixels. A scan: its own threshold, specks dropped, and the dark
    bars a scanner leaves along the edges ignored."""
    if not scanned:
        return gray < 200
    t = min(max(_otsu(gray), 110), 200)
    ink = gray < t
    h, w = ink.shape
    padded = np.pad(ink, 1).astype(np.uint8)
    count = sum(padded[dy:dy + h, dx:dx + w] for dy in range(3) for dx in range(3))
    ink &= count >= 3
    edge_w, edge_h = max(1, round(w * 0.03)), max(1, round(h * 0.02))
    cols = ink.mean(axis=0)
    ink[:, :edge_w][:, cols[:edge_w] > 0.5] = False
    ink[:, w - edge_w:][:, cols[w - edge_w:] > 0.5] = False
    rows = ink.mean(axis=1)
    ink[:edge_h][rows[:edge_h] > 0.5] = False
    ink[h - edge_h:][rows[h - edge_h:] > 0.5] = False
    return ink


@dataclass
class _Run:
    top: int
    bottom: int  # exclusive
    rule: bool  # a long thin horizontal line


def _without_vertical_lines(ink: np.ndarray, min_len: int) -> np.ndarray:
    """The ink without long vertical strokes: a page frame or a table's side
    borders would otherwise join every row of the page into one block."""
    out = ink.copy()
    padded = np.zeros((ink.shape[0] + 2, ink.shape[1]), dtype=np.int8)
    padded[1:-1] = ink
    edges = np.diff(padded, axis=0)  # +1 where a vertical run starts, -1 where it ends
    starts_r, starts_c = np.nonzero(edges == 1)
    ends_r, ends_c = np.nonzero(edges == -1)
    order_s = np.lexsort((starts_r, starts_c))
    order_e = np.lexsort((ends_r, ends_c))
    for (r0, c), r1 in zip(zip(starts_r[order_s], starts_c[order_s]), ends_r[order_e]):
        if r1 - r0 >= min_len:
            out[r0:r1, c] = False
    return out


def _runs(ink: np.ndarray, px_per_mm: float) -> list[_Run]:
    h, w = ink.shape
    x0, x1 = round(w * 0.02), round(w * 0.98)
    ink = _without_vertical_lines(ink, max(8, round(9.0 * px_per_mm)))
    frac = ink[:, x0:x1].mean(axis=1)
    inked = frac > max(0.002, 1.5 / max(1, x1 - x0))
    runs: list[_Run] = []
    y = 0
    while y < h:
        if not inked[y]:
            y += 1
            continue
        top = y
        while y < h and inked[y]:
            y += 1
        thin = (y - top) <= max(2, round(1.2 * px_per_mm))
        runs.append(_Run(top, y, thin and float(frac[top:y].max()) >= 0.35))
    return runs


@dataclass
class _Text:
    """What the text layer of a PDF page says (in pixels at the bitmap's scale)."""

    spans: list  # (y0, y1, size, text)
    images: list  # (y0, y1)
    median_size: float


def _text(src: Source, scale: float) -> _Text | None:
    if src.pdf is None:
        return None
    page = src.pdf[src.page - 1]
    spans = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for s in line["spans"]:
                if s["text"].strip():
                    spans.append((s["bbox"][1] * scale, s["bbox"][3] * scale, float(s["size"]), s["text"]))
    images = []
    for info in page.get_image_info():
        x0, y0, x1, y1 = info["bbox"]
        # a logo or a picture on the page; not a background or watermark the size of the page
        if (x1 - x0) * (y1 - y0) >= 100 and y1 - y0 < 0.5 * page.rect.height and y1 > 0 and y0 < page.rect.height:
            images.append((y0 * scale, y1 * scale))
    sizes = sorted(s[2] for s in spans)
    return _Text(spans, images, sizes[len(sizes) // 2] if sizes else 0.0)


def _spans_in(text: _Text | None, y0: float, y1: float) -> list:
    """The spans whose middle is between y0 and y1 (a span's box is taller than its ink)."""
    if text is None:
        return []
    return [sp for sp in text.spans if y0 - 1 <= (sp[0] + sp[1]) / 2 <= y1 + 1]


def _inner_gap(runs: list[_Run]) -> int:
    return max((b.top - a.bottom for a, b in zip(runs, runs[1:])), default=0)


def _separation(gap: float, inner: float, px_per_mm: float) -> tuple[float, float]:
    """How clearly a gap separates a band from the page: against the widest
    gap inside the band (a band is tight), and in absolute terms."""
    sep = min(1.0, max(0.0, (gap / max(inner, 0.3 * px_per_mm) - 1.0) / 1.5))
    return sep, min(1.0, gap / (5.0 * px_per_mm))


def _tall(region: list[_Run], line_h: float, px_per_mm: float) -> bool:
    """A block taller than a line of text: a logo, a box, a picture."""
    return any(r.bottom - r.top >= max(2.2 * line_h, 5.0 * px_per_mm) for r in region)


def _header_score(runs, gi, h, px_per_mm, text: _Text | None, line_h: float = 0.0) -> float:
    a, b = runs[gi], runs[gi + 1]
    region = runs[:gi + 1]
    # a hairline first (a box's or a frame's top edge, its sides gone): the air under it is the
    # box's. Not for a split right under another edge (between two boxes).
    hairline = HAIRLINE_MM * px_per_mm
    edge_first = region[0].bottom - region[0].top <= hairline and a.bottom - a.top > hairline
    inner = _inner_gap(region[1:] if edge_first else region)
    sep, size = _separation(b.top - a.bottom, inner, px_per_mm)
    first_rule = a.rule and not any(r.rule for r in runs[:gi])  # a letterhead's line, not a table's border
    score = 0.35 * sep + 0.2 * size + (0.3 if first_rule else 0.0)
    y = a.bottom
    split = a.bottom + min((b.top - a.bottom) / 2, 4.0 * px_per_mm)
    distinct = first_rule or _tall(region, line_h, px_per_mm)
    if text is not None and text.median_size:
        large = 1.25 * text.median_size
        distinct = distinct or any(sp[2] >= large for sp in _spans_in(text, 0, y))
        if any(y1 <= split for _y0, y1 in text.images):
            score += 0.15
            distinct = True
        if any(y0 < split < y1 - px_per_mm for y0, y1 in text.images):
            score *= 0.3  # the line would cut through a picture
        below = _spans_in(text, b.top, b.bottom)
        if below and max(sp[2] for sp in below) >= large:
            score += 0.15  # a title right after: the header ends here
        ends_with_title = any(sp[2] >= large and sp[1] >= y - 4 * px_per_mm for sp in _spans_in(text, a.top, a.bottom))
        if gi >= 1 and ends_with_title and not first_rule:
            score *= 0.55  # the band would end with the source's own title
    if not distinct:
        score *= 0.5  # only ordinary lines of text above: no letterhead there
    f = y / h
    if f > 0.2:
        score *= max(0.3, 1.0 - (f - 0.2) * 3.0)
    return score


def _footer_score(runs, gi, h, px_per_mm, text: _Text | None, line_h: float = 0.0) -> float:
    a, b = runs[gi], runs[gi + 1]
    region = runs[gi + 1:]
    sep, size = _separation(b.top - a.bottom, _inner_gap(region), px_per_mm)
    last_rule = b.rule and not any(r.rule for r in runs[gi + 2:])
    score = 0.35 * sep + 0.2 * size + (0.3 if last_rule else 0.0)
    distinct = last_rule or _tall(region, line_h, px_per_mm)
    if text is not None:
        spans = _spans_in(text, b.top, h)
        joined = " ".join(sp[3] for sp in spans)
        if any(_PAGE_NUMBER.search(sp[3]) for sp in spans) or _VERSION.search(joined):
            score += 0.3
            distinct = True
        if spans and text.median_size and max(sp[2] for sp in spans) <= 0.95 * text.median_size:
            score += 0.1
            distinct = True
        if spans and b.top - a.bottom >= FOOTER_AIR_MM * px_per_mm:
            distinct = True  # lines at the foot, far below the content: a short letter's footer
    else:
        distinct = True  # a scan: no text to tell a footer's line from a body's
    if not distinct:
        score *= 0.5
    f = (h - b.top) / h
    if f > 0.12:
        score *= max(0.3, 1.0 - (f - 0.12) * 3.0)
    return score


def _long_rule(ink: np.ndarray, run: _Run, text_width: int) -> bool:
    """A line across most of the text width (two boxes' edges side by side are not one)."""
    cols = np.flatnonzero(ink[run.top:run.bottom].any(axis=0))
    if cols.size == 0:
        return False
    length = cols[-1] - cols[0] + 1
    return length >= CLOSING_RULE_WIDTH * text_width and cols.size >= 0.9 * length


def _hangs(ink: np.ndarray, run: _Run, px_per_mm: float) -> int:
    """How many vertical strokes leave the line, up or down: a table's or a box's sides and
    columns. A letterhead's line stands free."""
    d = max(2, round(3.0 * px_per_mm))
    on = ink[run.top:run.bottom].any(axis=0)
    below, above = ink[run.bottom:run.bottom + d], ink[max(0, run.top - d):run.top]
    joined = np.zeros_like(on)
    if below.shape[0] == d:
        joined |= below.all(axis=0)
    if above.shape[0] == d:
        joined |= above.all(axis=0)
    joined &= on
    return int(np.count_nonzero(joined[1:] & ~joined[:-1]) + int(joined[0]))


def _closing_rule(runs, ink: np.ndarray, h, px_per_mm, text: _Text | None, line_h: float) -> int | None:
    """The run of a letterhead's closing line: the page's first long rule (60% of the text
    width or more), in the top fifth of the page, under a picture, a title or a block taller than a
    line, right under them (no wide air between them), and not a table's or a box's edge (no
    strokes leave it, no other rule close under it). The strongest sign of where a header
    ends. None when there is no such line."""
    cols = np.flatnonzero(ink.any(axis=0))
    text_width = int(cols[-1] - cols[0] + 1) if cols.size else ink.shape[1]
    k = next((i for i, r in enumerate(runs) if r.rule and _long_rule(ink, r, text_width)), None)
    if k is None or k == 0 or k + 1 >= len(runs) or runs[k].bottom > CLOSING_RULE_MAX * h:
        return None
    rule = runs[k]
    split = rule.bottom + min((runs[k + 1].top - rule.bottom) / 2, 4.0 * px_per_mm)
    if not HEADER_RANGE[0] * h <= split <= HEADER_RANGE[1] * h:
        return None
    if any(r.rule and r.top - rule.bottom < CLOSING_RULE_ALONE_MM * px_per_mm for r in runs[k + 1:]) \
            or _hangs(ink, rule, px_per_mm) >= 2:
        return None  # a table's or a box's edge
    if _inner_gap(runs[:k + 1]) > CLOSING_RULE_NEAR_MM * px_per_mm:
        return None  # wide air above it: the letterhead ended there, the line is the body's
    above = _tall(runs[:k], line_h, px_per_mm)
    if text is not None and text.median_size:
        large = 1.25 * text.median_size
        above = above or any(y1 <= rule.top + px_per_mm for _y0, y1 in text.images) or \
            any(sp[2] >= large for sp in _spans_in(text, 0, rule.top))
    return k if above else None


def detect(ink: np.ndarray, px_per_mm: float, text: _Text | None = None) -> dict:
    """{"header": {y0, y1, confidence} | None, "footer": … | None} as fractions of the height."""
    h = ink.shape[0]
    runs = _runs(ink, px_per_mm)
    out: dict = {"header": None, "footer": None}
    if len(runs) < 2:
        return out
    air = 4.0 * px_per_mm
    heights = sorted(r.bottom - r.top for r in runs if not r.rule)
    line_h = float(heights[len(heights) // 2]) if heights else 0.0
    best = None
    if runs[0].top < 0.30 * h:
        scored = []
        for gi in range(len(runs) - 1):
            a, b = runs[gi], runs[gi + 1]
            split = a.bottom + min((b.top - a.bottom) / 2, air)
            if b.rule and not any(r.rule for r in runs[:gi + 1]) and gi + 2 < len(runs) and \
                    runs[gi + 2].top - b.bottom >= b.top - a.bottom:
                continue  # the first rule closes the header above it: never split it off
            if HEADER_RANGE[0] * h <= split <= HEADER_RANGE[1] * h:
                scored.append((_header_score(runs, gi, h, px_per_mm, text, line_h), split))
        if scored:
            top = max(s for s, _y in scored)
            # a header is the top of the page: the first split nearly as good as the best
            best = next((s, y) for s, y in scored if s >= top - 0.15)
        closing = _closing_rule(runs, ink, h, px_per_mm, text, line_h)
        if closing is not None:
            best = (max(CLOSING_RULE_CONFIDENCE, _header_score(runs, closing, h, px_per_mm, text, line_h)),
                    runs[closing].bottom + min((runs[closing + 1].top - runs[closing].bottom) / 2, air))
    if best is not None and best[0] >= CONFIDENT:
        out["header"] = {"y0": 0.0, "y1": round(best[1] / h, 4), "confidence": round(min(1.0, best[0]), 2)}
    header_end = out["header"]["y1"] * h if out["header"] else 0.0
    best = None
    for gi in range(len(runs) - 2, -1, -1):
        a, b = runs[gi], runs[gi + 1]
        split = b.top - min((b.top - a.bottom) / 2, air)
        if not FOOTER_RANGE[0] * h <= split <= FOOTER_RANGE[1] * h or a.bottom <= header_end:
            continue
        score = _footer_score(runs, gi, h, px_per_mm, text, line_h)
        if best is None or score > best[0] + 0.02:
            best = (score, split)
    if best is not None and best[0] >= CONFIDENT:
        out["footer"] = {"y0": round(best[1] / h, 4), "y1": 1.0, "confidence": round(min(1.0, best[0]), 2)}
    return out


# --------------------------------------------------------------------------- the two calls


def analyze(data: bytes, filename: str | None, page: int = 1, dpi: float = ANALYZE_DPI,
            form_code: str | None = None, title: str | None = None) -> dict:
    """The page as a picture, its bands, and `candidates`: what a crop would take out (see
    _candidates; `form_code` and `title` as for crop). None on a scan or a banner."""
    if not 72 <= dpi <= 200:
        raise bad_request("dpi must be between 72 and 200")
    src = open_source(data, filename, page)
    try:
        im = render(src, dpi)
        result = {"format": src.format, "kind": src.kind, "page_count": src.page_count, "page": src.page,
                  "page_size_pt": {"width": src.width_pt, "height": src.height_pt}, "warnings": []}
        result["candidates"] = []
        if src.kind == "image":
            result["header"] = {"y0": 0.0, "y1": 1.0, "confidence": 1.0}
            result["footer"] = None
        else:
            # always read at the same resolution: the bands do not depend on the picture asked for
            seen = im if dpi == ANALYZE_DPI else render(src, ANALYZE_DPI)
            gray = np.asarray(seen.convert("L"))
            scale = seen.height / src.height_pt  # pixels per pt
            scanned = src.pdf is None or _is_scan(src)
            no_text = _no_text_layer(src)
            bands = detect(ink_mask(gray, scanned), scale * 72 / 25.4, None if no_text else _text(src, scale))
            result.update(bands)
            if not no_text:
                result["candidates"] = _candidates(src, form_code, title)
        buf = io.BytesIO()
        im.save(buf, "PNG", optimize=False)
        result["image"] = {"png": buf.getvalue(), "width": im.width, "height": im.height,
                           "dpi": round(im.width / src.width_pt * 72) if src.kind == "page" else None}
        return result
    finally:
        src.close()


def _is_scan(src: Source) -> bool:
    """A PDF page with almost no text: a picture of a page (or drawn in
    outlines), read from its pixels alone, like a scan."""
    return len(src.pdf[src.page - 1].get_text("text").strip()) <= 40


def _no_text_layer(src: Source) -> bool:
    """Read from the pixels alone, with no text hints and nothing taken out: an image, a scan,
    or a rotated PDF page (its text layer is in the unrotated page's coordinates, and a
    number taken out by them would be the wrong one; if unsure, keep it)."""
    return src.pdf is None or src.pdf[src.page - 1].rotation % 360 != 0 or _is_scan(src)


def _band(value, name: str) -> tuple[float, float] | None:
    if value is None:
        return None
    try:
        y0, y1 = float(value["y0"]), float(value["y1"])
    except (KeyError, TypeError, ValueError) as exc:
        raise bad_request(f"{name} must be {{y0, y1}}") from exc
    if not 0.0 <= y0 < y1 <= 1.0 or y1 - y0 < MIN_BAND:
        raise bad_request(f"{name} must have 0 <= y0 < y1 <= 1 and cover at least {MIN_BAND:.0%} of the page")
    return y0, y1


def crop(data: bytes, filename: str | None, page: int = 1, header=None, footer=None, remove: bool = True,
         form_code: str | None = None, title: str | None = None) -> dict:
    """The bands as PNGs. `remove`: on a page with a text layer, the source's
    own page numbers, form code and version date in the bands are taken out
    first (they would be wrong on every page of a new form); `removed` says
    what and where. `form_code`: the source's known form number, to find its
    code even without a date beside it. `title`: the source's known title, taken out too (it
    would be the old form's on every page of the new one), with nothing in its place. A scan
    is cropped as it is."""
    bands = {"header": _band(header, "header"), "footer": _band(footer, "footer")}
    if not any(bands.values()):
        raise bad_request("give header and/or footer bands")
    src = open_source(data, filename, page)
    try:
        out: dict = {"page_size_pt": {"width": src.width_pt, "height": src.height_pt}, "removed": [], "warnings": []}
        if remove and not _no_text_layer(src):
            out["removed"] = _remove_numbers(src, bands, form_code, title)
        for name, band in bands.items():
            # where each number was: the new form prints its own there (r2)
            slots = [{"kind": x["kind"], "x0": x["slot_box"]["x"], "y0": x["slot_box"]["y"],
                      "x1": round(x["slot_box"]["x"] + x["slot_box"]["w"], 4),
                      "y1": round(x["slot_box"]["y"] + x["slot_box"]["h"], 4),
                      "size": round(x["size_pt"] / src.width_pt, 5)}
                     for x in out["removed"] if x["band"] == name and x["kind"] in ("page_number", "form_code")]
            out[name] = None if band is None else _crop_one(src, *band, slots=slots)
            if out[name] is not None and out[name].pop("blank"):
                out["warnings"].append(f"band_blank: {name}")  # nothing on it (or nothing left)
        for x in out["removed"]:
            del x["size_pt"], x["slot_box"]
        return out
    finally:
        src.close()


# --------------------------------------------------------------------------- the source's own numbers

_PAGE_WORDS = r"(?:עמוד|עמ['׳]?|דף|page|صفحة)"
_OF_WORDS = r"(?:מתוך|of|מ-?|من)"
# a page number as it reads (Hebrew, English, Arabic or two of them): «עמוד 1 מתוך 3», «עמ' 2»,
# «1 מתוך 3», "Page 2 of 7", «עמוד 1 מ-3», «עמוד 1/3», «עמוד صفحة 1 מתוך من 3»
_PAGE_FULL = re.compile(rf"^(?:(?:{_PAGE_WORDS}\s*[:.]?\s*)+\d{{1,3}}(?:\s*(?:(?:{_OF_WORDS}|/)\s*)+\d{{1,3}})?"
                        rf"|\d{{1,3}}\s*(?:{_OF_WORDS}\s*)+\d{{1,3}})[.,]?$", re.IGNORECASE)
_PAGE_ONLY = re.compile(rf"^(?:{_PAGE_WORDS}\s*[:.]?\s*)+\d{{1,3}}$", re.IGNORECASE)  # «עמוד 1», its «מתוך 3» wrapped
_OF_ONLY = re.compile(rf"^(?:{_OF_WORDS}\s*)+\d{{1,3}}[.,]?$", re.IGNORECASE)
# the outermost line of a band that is only "3", "- 3 -" or "1/3"
_LONE_NUMBER = re.compile(r"^[-–(]?\s*[1-9]\d{0,2}\s*[-–)]?$|^[1-9]\d{0,2}\s*/\s*[1-9]\d{0,2}$")
_DATE = re.compile(r"^\(?(?:(?:0?[1-9]|[12]\d|3[01])[./])?(?:0?[1-9]|1[0-2])[./](?:(?:19|20)\d{2}|\d{2})\)?$")
_CODE_PART = re.compile(r"^[()/.,\-–]+$|^_{3,}$|^/?[\u0590-\u05FFA-Za-z.\"'׳״]{1,4}/?(?:\d{1,6}[א-ת]?|_{3,})?/?$"
                        r"|^[(/]*\d{1,6}[א-ת]?(?:/\d{1,6}[א-ת]?)*[/)]*$"
                        r"|^\(?\d{1,6}[א-ת]?/[\u0590-\u05FFA-Za-z.\"'׳״]{1,4}$")  # «972/לב»: stored in visual order
# a code glued into one word: «בל/972(04.2020)», or as stored in visual order «)04.2020(972/לב»
_GLUED_CODE = re.compile(r"^(?=.*[\u0590-\u05FFA-Za-z])(?=.*/)(?=.*(?<![\d.])\d{2,6}(?![\d.]))"
                         r"(?=.*[()]\s*(?:\d{1,2}[./])?\d{1,2}[./](?:19|20)?\d{2}\s*[()])[\w/().\s\"'׳״-]+$")
_SEPARATOR = re.compile(r"^[|•·–—\-,;]+$")
_FILL_IN = re.compile(r"^_{3,}$")
_LETTERS = re.compile(r"^[\u0590-\u05FF\u0600-\u06FF]+$")
_BARE_WORD = re.compile(r"^[\u0590-\u05FFA-Za-z.\"'׳״]+$")
_GAP_PT = 8.0  # words of one number this close
_LONGEST_PAGE_NUMBER = 6  # words


def _lines(words: list) -> list[list]:
    """Words on one line (by their middle), each line in visual order."""
    lines: list[list] = []
    for w in sorted(words, key=lambda w: (w[1] + w[3]) / 2):
        mid = (w[1] + w[3]) / 2
        if lines and abs(mid - lines[-1][0]) <= 3.0:
            lines[-1][1].append(w)
        else:
            lines.append([mid, [w]])
    return [sorted(ws, key=lambda w: w[0]) for _m, ws in lines]


def _grow(line: list, i: int, ok) -> tuple[int, int]:
    """The run of words around line[i] that `ok` accepts, each close to the next."""
    a = b = i
    while a > 0 and ok(line[a - 1][4]) and line[a][0] - line[a - 1][2] <= _GAP_PT:
        a -= 1
    while b < len(line) - 1 and ok(line[b + 1][4]) and line[b + 1][0] - line[b][2] <= _GAP_PT:
        b += 1
    return a, b


def _reads(words: list, pattern: re.Pattern) -> bool:
    """Whether the words, in visual order, read as `pattern` left to right or right to left.
    Letters split into pieces («מתו» «ך», «מוד» «ע») are read as one word."""
    def norm(t: str) -> str:
        t = unicodedata.normalize("NFKC", t)  # Arabic presentation forms: ﺻﻔﺤﺔ → صفحة
        m = re.fullmatch(r"(\d{1,3})-?מ", t)
        return f"מ-{m.group(1)}" if m else t

    def text(ts: list[str]) -> str:
        out = ts[0] if ts else ""
        for prev, t in zip(ts, ts[1:]):
            out += t if _LETTERS.match(prev) and _LETTERS.match(t) else " " + t
        return out

    ts = [norm(w[4]) for w in _unique(words)]
    return bool(pattern.match(text(ts)) or pattern.match(text(ts[::-1])))


def _unique(words: list) -> list:
    """The words once each: a bold drawn as two layers gives every word twice, in one place."""
    out: list = []
    for w in words:
        if not any(k[4] == w[4] and abs(k[0] - w[0]) < 1.5 and abs(k[2] - w[2]) < 1.5 for k in out[-3:]):
            out.append(w)
    return out


def _close(words: list) -> bool:
    return all(b[0] - a[2] <= _GAP_PT for a, b in zip(words, words[1:]))


def _apart(line: list, a: int, b: int) -> tuple[int, int] | None:
    """The span with what sets it apart on its line, or None inside running text («ראה עמוד 2
    בטופס»): each neighbour is far, or a separator ("|", "–") stands between, taken with it."""
    def side(i: int, step: int) -> int | None:
        j = i + step
        if not 0 <= j < len(line):
            return i
        gap = line[j][0] - line[i][2] if step > 0 else line[i][0] - line[j][2]
        if gap > _GAP_PT or _FILL_IN.match(line[j][4]):  # far, or a field's line beside it
            return i
        return j if _SEPARATOR.match(line[j][4]) else None

    left, right = side(a, -1), side(b, 1)
    if left is None or right is None:
        return None
    if left != a and right != b:
        right = b  # a separator on both sides: one goes, one joins what is left
    return left, right


def _page_numbers(line: list, outermost: bool) -> list[tuple[int, int]]:
    """«עמוד 1 מתוך 3», «עמוד 2», «1 מתוך 3», "Page 2 of 7"; and on the band's outermost line
    (its top line in a header, its bottom line in a footer), a line that is only "3", "- 3 -"
    or "1/3": deeper in, a lone number is a section's. Only the whole pattern: "see page 4
    of the guide" stays."""
    found: list[tuple[int, int]] = []
    taken: set[int] = set()
    spans = [(a, b) for a in range(len(line)) for b in range(a, min(len(line), a + _LONGEST_PAGE_NUMBER))]
    for a, b in sorted(spans, key=lambda ab: ab[0] - ab[1]):  # the longest first
        if taken & set(range(a, b + 1)):
            continue
        words = line[a:b + 1]
        if _close(words) and _reads(words, _PAGE_FULL) and (ab := _apart(line, a, b)):
            found.append(ab)
            taken |= set(range(ab[0], ab[1] + 1))
    if outermost and not found and line and _close(line) and _reads(line, _LONE_NUMBER):
        found.append((0, len(line) - 1))
    return found


def _trim(line: list, a: int, b: int) -> tuple[int, int]:
    """A short word belongs to a code only as its prefix against the slash («בל/», «ב ל /»),
    up to 4 letters: «טופס זה» beside a code stays."""
    keep: set[int] = set()
    for i in range(a, b + 1):
        if "/" in line[i][4]:
            for step in (-1, 1):
                j, letters = i + step, 0
                while a <= j <= b and _BARE_WORD.match(line[j][4]) and letters + len(line[j][4]) <= 4:
                    letters += len(line[j][4])
                    keep.add(j)
                    j += step
    while a < b and _BARE_WORD.match(line[a][4]) and a not in keep:
        a += 1
    while b > a and _BARE_WORD.match(line[b][4]) and b not in keep:
        b -= 1
    return a, b


def _form_codes(line: list, form_code: str | None) -> list[tuple[int, int]]:
    """A code with a slash and a number (or its blank «____») beside a date in brackets
    («בל/ 972 (04.2026)», «בל/ ____ (10.2026)»), or the source's known form number with its
    prefix or date. If unsure, nothing: a date alone, a code without a date, a bare number."""
    found = []
    known = re.sub(r"\D", "", form_code or "")
    has_known = (lambda t: bool(re.search(rf"(?<!\d){known}(?!\d)", t))) if known else (lambda t: False)
    for i, w in enumerate(line):
        t = w[4]
        if _GLUED_CODE.match(t):
            if ab := _apart(line, i, i):
                found.append(ab)
            continue
        is_known = has_known(t) and bool(_CODE_PART.match(t))
        if not (_DATE.match(t) or is_known):
            continue
        a, b = _trim(line, *_grow(line, i, lambda s: bool(_CODE_PART.match(s) or _DATE.match(s))))
        group = " ".join(ww[4] for ww in line[a:b + 1])
        has_code = "/" in group and re.search(r"(?<![\d.])\d{2,6}(?![\d.])|_{3,}", group)
        has_paren = "(" in group or ")" in group
        if ((is_known and (b > a or not t.isdigit())) or (has_code and has_paren and _DATE.match(t))) \
                and (ab := _apart(line, a, b)):
            found.append(ab)
    return found


_TITLE_DROP = re.compile(r"[\"'׳״`´“”„‘’()\[\]{}.,:;!?]")
_TITLE_SPACE = re.compile(r"[\s\u05BE\-–—_/\\]+")
TITLE_SIMILARITY = 0.9


def _norm_title(text: str) -> str:
    """A title to compare: no quotes or punctuation, a maqaf or a dash as a space, one space."""
    text = _TITLE_DROP.sub("", unicodedata.normalize("NFKC", text))
    return _TITLE_SPACE.sub(" ", text).strip()


def _segments(line: list) -> list[tuple[int, int]]:
    """The runs of words on a line with no wide air between them."""
    if not line:
        return []
    heights = sorted(w[3] - w[1] for w in line)
    gap = max(_GAP_PT, 0.75 * heights[len(heights) // 2])
    out, a = [], 0
    for i in range(1, len(line)):
        if line[i][0] - line[i - 1][2] > gap:
            out.append((a, i - 1))
            a = i
    out.append((a, len(line) - 1))
    return out


def _seg_text(words: list) -> str:
    """The words as they read: right to left when they are Hebrew."""
    words = _unique(words)
    hebrew = sum(1 for w in words for ch in w[4] if "\u0590" <= ch <= "\u05FF")
    latin = sum(1 for w in words for ch in w[4] if ch.isascii() and ch.isalpha())
    return " ".join(w[4] for w in (sorted(words, key=lambda w: -w[0]) if hebrew >= latin else words))


def _continuation(lines: list, segs: list, seg: tuple) -> tuple | None:
    """The run on a following line that goes on from `seg`: right under it, across the same width."""
    k, a, b = seg
    words = lines[k][a:b + 1]
    x0, x1 = min(w[0] for w in words), max(w[2] for w in words)
    y1 = max(w[3] for w in words)
    height = y1 - min(w[1] for w in words)
    for kk, aa, bb in segs:
        ws = lines[kk][aa:bb + 1]
        if kk > k and min(w[1] for w in ws) - y1 <= 0.8 * height and \
                min(w[0] for w in ws) < x1 and max(w[2] for w in ws) > x0:
            return kk, aa, bb
    return None


def _title_spans(lines: list, title: str | None) -> list[tuple[int, int, int]]:
    """The source's known title on the band: whole runs of words, on up to three lines one under
    the other, that read as it (quotes, punctuation, maqaf and spacing aside) with a similarity
    of 0.9 or more. [(line, a, b)], or nothing when unsure."""
    want = _norm_title(title or "")
    if len(want) < 4:
        return []
    segs = [(k, a, b) for k, line in enumerate(lines) for a, b in _segments(line)]
    best = None
    for seg in segs:
        chain = [seg]
        for _ in range(3):
            text = _norm_title(" ".join(_seg_text(lines[k][a:b + 1]) for k, a, b in chain))
            if abs(len(text) - len(want)) <= 0.2 * len(want) + 2:
                ratio = SequenceMatcher(None, text, want).ratio()
                if ratio >= TITLE_SIMILARITY and (best is None or ratio > best[0]):
                    best = (ratio, list(chain))
            nxt = _continuation(lines, segs, chain[-1])
            if nxt is None or len(text) >= len(want):
                break
            chain.append(nxt)
    return best[1] if best else []


def _marks(lines: list, form_code: str | None, title: str | None, outermost: set[int]) -> list[tuple[str, list]]:
    """What is the source's own on these lines: the known title first (its words are held), then
    each line's page numbers and form codes. [(kind, [(line, a, b), ...])]. `outermost`: the
    lines where a lone number is a page number (a band's line at the page's edge)."""
    found: list[tuple[str, list]] = []
    held: dict[int, set[int]] = {}
    hits = _title_spans(lines, title)
    if hits:
        found.append(("title", hits))
        for k, a, b in hits:
            held.setdefault(k, set()).update(range(a, b + 1))
    for k, line in enumerate(lines):
        spans = [("page_number", ab) for ab in _page_numbers(line, k in outermost)] + \
            [("form_code", ab) for ab in _form_codes(line, form_code)]
        taken: set[int] = set(held.get(k, ()))
        for kind, (a, b) in spans:
            if taken & set(range(a, b + 1)):
                continue
            taken |= set(range(a, b + 1))
            parts = [(k, a, b)]
            if kind == "page_number" and (rest := _wrapped_of(lines, k, a, b, held)):
                parts.append(rest)
                held.setdefault(rest[0], set()).update(range(rest[1], rest[2] + 1))
            found.append((kind, parts))
    return found


def _wrapped_of(lines: list, k: int, a: int, b: int, held: dict) -> tuple[int, int, int] | None:
    """«עמוד 1» whose «מתוך 3» wrapped onto the next line: that run of the next line, or None.
    Right under it (a narrow frame), or, when «עמוד 1» ends its right-to-left line (its left
    end), at the start (right end) of the next. Only a run that is nothing but «מתוך N» / "of N"."""
    words = lines[k][a:b + 1]
    if not _reads(words, _PAGE_ONLY) or k + 1 >= len(lines):
        return None
    x0, x1 = min(w[0] for w in words), max(w[2] for w in words)
    y1, height = max(w[3] for w in words), max(w[3] - w[1] for w in words)
    nxt = lines[k + 1]
    segs = _segments(nxt)
    for aa, bb in segs:
        ws = nxt[aa:bb + 1]
        if held.get(k + 1, set()) & set(range(aa, bb + 1)):
            continue
        if min(w[1] for w in ws) - y1 > 0.8 * height or not _reads(ws, _OF_ONLY):
            continue
        under = min(w[0] for w in ws) < x1 + height and max(w[2] for w in ws) > x0 - height
        flowed = a == 0 and bb == len(nxt) - 1  # the end of one RTL line, the start of the next
        if under or flowed:
            return k + 1, aa, bb
    return None


def _mark_rects(lines: list, parts: list) -> list:
    import pymupdf

    rects = []
    for k, a, b in parts:
        ws = lines[k][a:b + 1]
        rects.append(pymupdf.Rect(min(w[0] for w in ws), min(w[1] for w in ws), max(w[2] for w in ws),
                                  max(w[3] for w in ws)))
    return rects


def _mark_text(lines: list, kind: str, parts: list) -> str:
    if kind == "title":
        return " ".join(_seg_text(lines[k][a:b + 1]) for k, a, b in parts)
    return " ".join(" ".join(w[4] for w in sorted(_unique(lines[k][a:b + 1]), key=lambda w: -w[0]))
                    for k, a, b in parts)


def _page_box(rect, W: float, H: float) -> dict:
    return {"x": round(rect.x0 / W, 4), "y": round(rect.y0 / H, 4), "w": round(rect.width / W, 4),
            "h": round(rect.height / H, 4)}


def _remove_numbers(src: Source, bands: dict, form_code: str | None, title: str | None = None) -> list[dict]:
    import pymupdf

    page = src.pdf[src.page - 1]
    W, H = page.rect.width, page.rect.height
    removed = []
    for name, band in bands.items():
        if band is None:
            continue
        clip = pymupdf.Rect(0, band[0] * H, W, band[1] * H)
        lines = _lines(page.get_text("words", clip=clip))
        edge = 0 if name == "header" else len(lines) - 1
        for kind, parts in _marks(lines, form_code, title, {edge}):
            rects = _mark_rects(lines, parts)
            union = pymupdf.Rect(rects[0])
            for rect in rects[1:]:
                union |= rect
            removed.append({"band": name, "kind": kind, "text": _mark_text(lines, kind, parts),
                            "box": _page_box(union, W, H), "size_pt": _type_size(page, rects[0]),
                            "slot_box": _page_box(rects[0], W, H)})
            for rect in rects:
                page.add_redact_annot(rect, fill=False, cross_out=False)
    if removed:
        # the text only: pictures and drawings (a coloured band, a rule) stay
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
    return removed


def _candidates(src: Source, form_code: str | None, title: str | None) -> list[dict]:
    """On the whole page, what a crop would take out of a band that runs from the page's top or
    bottom edge: [{kind, text, page_box}], page_box as in `removed`. A lone number counts on the
    page's first and last lines only (a header's and a footer's outermost line)."""
    import pymupdf

    page = src.pdf[src.page - 1]
    W, H = page.rect.width, page.rect.height
    lines = _lines(page.get_text("words", clip=page.rect))
    out = []
    for kind, parts in _marks(lines, form_code, title, {0, len(lines) - 1}):
        rects = _mark_rects(lines, parts)
        union = pymupdf.Rect(rects[0])
        for rect in rects[1:]:
            union |= rect
        out.append({"kind": kind, "text": _mark_text(lines, kind, parts), "page_box": _page_box(union, W, H)})
    return out


def _type_size(page, rect) -> float:
    """The type size of the text in `rect` (its spans' median), or its height's."""
    sizes = sorted(span["size"] for block in page.get_text("dict", clip=rect)["blocks"]
                   for line in block.get("lines", []) for span in line["spans"] if span["text"].strip())
    return round(float(sizes[len(sizes) // 2]) if sizes else rect.height / 1.15, 2)


def _crop_one(src: Source, y0: float, y1: float, slots: list | None = None) -> dict:
    from PIL import Image
    from PIL.PngImagePlugin import PngInfo

    meta = PngInfo()
    if src.pdf is not None:
        import pymupdf

        page = src.pdf[src.page - 1]
        clip = pymupdf.Rect(0, y0 * page.rect.height, page.rect.width, y1 * page.rect.height)
        pix = page.get_pixmap(dpi=CROP_DPI, clip=clip, alpha=False)
        im = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        dpi = CROP_DPI
    else:
        im = src.image
        im = im.crop((0, round(y0 * im.height), im.width, max(round(y0 * im.height) + 1, round(y1 * im.height))))
        if im.width > MAX_CROP_WIDTH:
            im = im.resize((MAX_CROP_WIDTH, max(1, round(im.height * MAX_CROP_WIDTH / im.width))), Image.LANCZOS)
        dpi = round(im.width / src.width_pt * 72) if src.kind == "page" else None
    meta.add_text(BAND_KEY, src.kind)
    meta.add_text(f"{BAND_KEY}-y0", f"{y0:.5f}")
    meta.add_text(f"{BAND_KEY}-y1", f"{y1:.5f}")
    if slots:
        meta.add_text(f"{BAND_KEY}-slots", json.dumps(slots, separators=(",", ":")))
    buf = io.BytesIO()
    im.save(buf, "PNG", pnginfo=meta, **({"dpi": (dpi, dpi)} if dpi else {}))
    blank = float((np.asarray(im.convert("L")) < 200).mean()) < BLANK_INK
    return {"png": buf.getvalue(), "width": im.width, "height": im.height, "dpi": dpi, "y0": y0, "y1": y1,
            "width_pt": src.width_pt, "height_pt": round((y1 - y0) * src.height_pt, 1), "blank": blank}


def band_of(png: bytes) -> dict | None:
    """What a crop says about itself: {"kind": page | image, "y0", "y1"}, with "slots" where
    the source's own numbers were taken out, or None for any other picture."""
    from PIL import Image

    try:
        im = Image.open(io.BytesIO(png), formats=USER_IMAGE_FORMATS)
        info = getattr(im, "text", None) or im.info
    except Exception:  # noqa: BLE001 - not an image we can read: no band
        return None
    kind = info.get(BAND_KEY)
    if kind not in ("page", "image"):
        return None
    try:
        out = {"kind": kind, "y0": float(info.get(f"{BAND_KEY}-y0", 0)), "y1": float(info.get(f"{BAND_KEY}-y1", 1))}
    except ValueError:
        out = {"kind": kind, "y0": 0.0, "y1": 1.0}
    slots = _slots(info.get(f"{BAND_KEY}-slots"))
    if slots:
        out["slots"] = slots
    return out


def _slots(raw) -> list[dict]:
    """Where the source's numbers were, from a crop's PNG: [{kind, x0, y0, x1, y1, size}],
    fractions of its page (size: of its width). Anything unreadable: none."""
    try:
        items = json.loads(raw) if raw else []
        return [{"kind": str(it["kind"]), **{k: float(it[k]) for k in ("x0", "y0", "x1", "y1", "size")}}
                for it in items if it.get("kind") in ("page_number", "form_code")]
    except (ValueError, TypeError, KeyError, AttributeError):
        return []
