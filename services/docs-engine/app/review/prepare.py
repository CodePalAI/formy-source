"""Pages of a proposal as a person sees them, plus the text layer as a helper.

Coordinates leave the engine normalised to 0..1000 of the page as displayed
(rotation applied), origin top-left — the same frame a vision model's answer
and the browser's viewer use, whatever the page size.
"""

from __future__ import annotations

import io

import pymupdf

from ..errors import EngineError, bad_request
from ..pdf.inspect import open_pdf
from . import hebrew

MIN_DPI = 72
# Proposal review shares the engine's workers with Document Studio (0.5.3.5):
# every review call stays small whatever the caller asks, and a request past a
# cap is refused with a stable code (`review_limit` or `review_too_many_pages`,
# 422) instead of being worked on.
MAX_DPI = 150  # pages drawn by prepare and render
MAX_CROP_DPI = 300  # zoomed crops
MAX_PAGES = 12  # a longer proposal is not checked
MAX_RENDERS_PER_CALL = 12


def review_limit(message: str, message_he: str) -> EngineError:
    return EngineError("review_limit", message, 422, message_he)


def _check_dpi(dpi: float, cap: int) -> None:
    if dpi < MIN_DPI:
        raise bad_request(f"dpi must be at least {MIN_DPI}")
    if dpi > cap:
        raise review_limit(f"dpi must be at most {cap} for a proposal review", f"רזולוציה גבוהה מ־{cap} DPI אינה נתמכת בבדיקת הצעה")


def _check_pages(count: int) -> None:
    if count > MAX_PAGES:
        raise EngineError("review_too_many_pages", f"a proposal review handles at most {MAX_PAGES} pages ({count} given)", 422,
                          f"ניתן לבדוק כרגע עד {MAX_PAGES} עמודים")
THUMB_MIN, THUMB_MAX = 48, 320


def _norm(rect: pymupdf.Rect, page_rect: pymupdf.Rect) -> list[int]:
    w = page_rect.width or 1.0
    h = page_rect.height or 1.0
    return [
        max(0, min(1000, round((rect.x0 - page_rect.x0) * 1000 / w))),
        max(0, min(1000, round((rect.y0 - page_rect.y0) * 1000 / h))),
        max(0, min(1000, round((rect.x1 - page_rect.x0) * 1000 / w))),
        max(0, min(1000, round((rect.y1 - page_rect.y0) * 1000 / h))),
    ]


def display_rect(page: pymupdf.Page, box: list[float]) -> pymupdf.Rect:
    """A 0..1000 box as a rectangle of the displayed page (what clip expects)."""
    if len(box) != 4:
        raise bad_request("a box is [x0, y0, x1, y1] in 0..1000")
    x0, y0, x1, y1 = (float(v) for v in box)
    if not (0 <= x0 < x1 <= 1000 and 0 <= y0 < y1 <= 1000):
        raise bad_request("a box must satisfy 0 <= x0 < x1 <= 1000 and 0 <= y0 < y1 <= 1000")
    r = page.rect
    return pymupdf.Rect(r.x0 + x0 * r.width / 1000, r.y0 + y0 * r.height / 1000,
                        r.x0 + x1 * r.width / 1000, r.y0 + y1 * r.height / 1000)


def encode_image(pix: pymupdf.Pixmap, fmt: str, quality: int) -> bytes:
    if fmt == "png":
        return pix.tobytes("png")
    if pix.alpha or pix.n not in (1, 3):
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix, 0)
    return pix.tobytes("jpeg", jpg_quality=max(40, min(95, int(quality))))


def render_page(page: pymupdf.Page, dpi: float, fmt: str = "jpeg", quality: int = 82,
                clip: pymupdf.Rect | None = None) -> dict:
    pix = page.get_pixmap(dpi=int(dpi), clip=clip, alpha=False)
    return {"width": pix.width, "height": pix.height, "format": fmt, "image": encode_image(pix, fmt, quality)}


def content_rect(page: pymupdf.Page, pad: float = 0.015) -> pymupdf.Rect:
    """The part of the displayed page that has anything on it, plus a margin.

    A vision model is billed by the pixels it is sent, and a form's white
    margins are a fifth of them. Found on a coarse grey rendering; a page
    that is blank, or whose content reaches its edges, is returned whole.
    """
    full = page.rect
    pix = page.get_pixmap(dpi=36, colorspace=pymupdf.csGRAY, alpha=False)
    w, h, samples = pix.width, pix.height, pix.samples
    if not w or not h:
        return full
    rows = [y for y in range(h) if min(samples[y * w:(y + 1) * w]) < 235]
    if not rows:
        return full
    cols = [x for x in range(w) if min(samples[x::w]) < 235]
    x0, x1, y0, y1 = cols[0] / w, (cols[-1] + 1) / w, rows[0] / h, (rows[-1] + 1) / h
    x0, y0 = max(0.0, x0 - pad), max(0.0, y0 - pad)
    x1, y1 = min(1.0, x1 + pad), min(1.0, y1 + pad)
    if (x1 - x0) * (y1 - y0) > 0.97:
        return full
    return pymupdf.Rect(full.x0 + x0 * full.width, full.y0 + y0 * full.height,
                        full.x0 + x1 * full.width, full.y0 + y1 * full.height)


def render_for_reading(page: pymupdf.Page, dpi: float, fmt: str, quality: int, trim: bool) -> dict:
    """A page drawn for the model, white margins trimmed when asked; `clip`
    says which part of the page (0..1000) the image covers."""
    clip = content_rect(page) if trim else page.rect
    rendered = render_page(page, dpi, fmt, quality, clip=clip if clip != page.rect else None)
    rendered["clip"] = _norm(clip, page.rect)
    return rendered


def _thumb(page: pymupdf.Page, width: int) -> dict:
    zoom = width / (page.rect.width or 1.0)
    pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
    return {"width": pix.width, "height": pix.height, "image": encode_image(pix, "jpeg", 70)}


def page_words(page: pymupdf.Page) -> tuple[list[dict], list[dict]]:
    """Words and lines in logical order, boxes normalised to the displayed page.

    Built from the characters rather than the extractor's words: where each
    glyph was drawn is the only reliable sign of reading order, and form
    generators store Hebrew both logically and visually (left to right).
    """
    rot = page.rotation_matrix if page.rotation else None
    words: list[dict] = []
    lines_out: list[dict] = []
    raw = page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_RAWDICT)
    for block in raw.get("blocks", []):
        for line in block.get("lines", []):
            line_words: list[tuple[pymupdf.Rect, str]] = []
            current: list[tuple[str, pymupdf.Rect]] = []

            def flush() -> None:
                if not current:
                    return
                encoded = any(hebrew.is_offset_letter(ch) for ch, _ in current)
                text = hebrew.reading_order([(hebrew.decode_chars(ch), r.x0) for ch, r in current])
                rect = pymupdf.Rect(current[0][1])
                for _, r in current[1:]:
                    rect |= r
                if rot is not None:
                    rect = rect * rot
                current.clear()
                if text.strip():
                    words.append({"text": text, "bbox": _norm(rect, page.rect), "encoded": encoded})
                    line_words.append((rect, text))

            for span in line.get("spans", []):
                for ch in span.get("chars", []):
                    c = ch.get("c", "")
                    if not c or c.isspace() or c in hebrew.SPACE_GLYPHS:
                        flush()
                        continue
                    current.append((c, pymupdf.Rect(ch["bbox"])))
                flush()
            if line_words:
                union = pymupdf.Rect(line_words[0][0])
                for rect, _ in line_words[1:]:
                    union |= rect
                lines_out.append({"text": hebrew.join_line([(rect.x0, text) for rect, text in line_words]),
                                  "bbox": _norm(union, page.rect)})
    lines_out.sort(key=lambda ln: (ln["bbox"][1], -ln["bbox"][2]))
    return words, lines_out


def _image_cover(page: pymupdf.Page) -> float:
    """The largest share of the page one image covers (1.0 for a scan)."""
    area = (page.rect.width * page.rect.height) or 1.0
    best = 0.0
    try:
        infos = page.get_image_info()
    except Exception:  # noqa: BLE001 - a broken image list is not a reason to fail
        return 0.0
    for info in infos:
        r = pymupdf.Rect(info.get("bbox") or (0, 0, 0, 0)) & page.rect
        best = max(best, (r.width * r.height) / area)
    return round(best, 3)


def prepare(data: bytes, dpi: float = 150, image_format: str = "jpeg", quality: int = 82,
            thumb_width: int = 160, render_pages: list[int] | None = None, words: bool = True,
            trim: bool = False) -> dict:
    _check_dpi(dpi, MAX_DPI)
    if image_format not in ("jpeg", "png"):
        raise bad_request("image_format must be jpeg or png")
    if not THUMB_MIN <= thumb_width <= THUMB_MAX:
        raise bad_request(f"thumb_width must be between {THUMB_MIN} and {THUMB_MAX}")
    doc = open_pdf(data)
    try:
        count = doc.page_count
        _check_pages(count)
        wanted = list(range(1, min(count, MAX_RENDERS_PER_CALL) + 1)) if render_pages is None else render_pages
        if len(wanted) > MAX_RENDERS_PER_CALL:
            raise bad_request(f"at most {MAX_RENDERS_PER_CALL} renders per call")
        for number in wanted:
            if not isinstance(number, int) or not 1 <= number <= count:
                raise bad_request(f"page {number} is out of range 1..{count}")
        pages, renders, all_words, all_lines = [], [], [], []
        for index, page in enumerate(doc, start=1):
            page_w, page_l = page_words(page)
            cover = _image_cover(page)
            thumb = _thumb(page, thumb_width)
            pages.append({
                "page": index,
                "width": round(page.rect.width, 2),
                "height": round(page.rect.height, 2),
                "rotation": page.rotation,
                "words": len(page_w),
                "image_cover": cover,
                "scanned": not page_w and cover >= 0.6,
                "thumb": thumb,
            })
            if words:
                all_words.extend({"page": index, **w} for w in page_w)
                all_lines.extend({"page": index, **ln} for ln in page_l)
            if index in wanted:
                renders.append({"page": index, "dpi": int(dpi), **render_for_reading(page, dpi, image_format, quality, trim)})
        text_pages = sum(1 for p in pages if p["words"] > 0)
        meta = doc.metadata or {}
        return {
            "page_count": count,
            "pages": pages,
            "renders": renders,
            "words": all_words,
            "lines": all_lines,
            "text_layer": "none" if text_pages == 0 else ("full" if text_pages == count else "partial"),
            "scanned": all(p["scanned"] for p in pages),
            "producer": (meta.get("producer") or "")[:200],
            "creator": (meta.get("creator") or "")[:200],
        }
    finally:
        doc.close()


def render(data: bytes, pages: list[int], dpi: float = 150, image_format: str = "jpeg", quality: int = 82,
           trim: bool = False) -> dict:
    _check_dpi(dpi, MAX_DPI)
    if not pages or len(pages) > MAX_RENDERS_PER_CALL:
        raise bad_request(f"pages must hold 1..{MAX_RENDERS_PER_CALL} page numbers")
    doc = open_pdf(data)
    try:
        _check_pages(doc.page_count)
        out = []
        for number in pages:
            if not isinstance(number, int) or not 1 <= number <= doc.page_count:
                raise bad_request(f"page {number} is out of range 1..{doc.page_count}")
            out.append({"page": number, "dpi": int(dpi), **render_for_reading(doc[number - 1], dpi, image_format, quality, trim)})
        return {"page_count": doc.page_count, "renders": out}
    finally:
        doc.close()


def _outline(image: bytes, fmt: str, quality: int, box: list[float]) -> bytes:
    """A dashed magenta rectangle (in image pixels) drawn over the crop."""
    from PIL import Image, ImageDraw

    img = Image.open(io.BytesIO(image), formats=("PNG", "JPEG")).convert("RGB")
    draw = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    width = max(3, round(img.width / 300))
    dash, gap = 10, 6
    color = (219, 39, 119)

    def dashed(p0, p1):
        (ax, ay), (bx, by) = p0, p1
        length = max(abs(bx - ax), abs(by - ay))
        pos = 0.0
        while pos < length:
            end = min(length, pos + dash)
            t0, t1 = pos / length if length else 0, end / length if length else 0
            draw.line([(ax + (bx - ax) * t0, ay + (by - ay) * t0), (ax + (bx - ax) * t1, ay + (by - ay) * t1)],
                      fill=color, width=width)
            pos = end + gap

    dashed((x0, y0), (x1, y0))
    dashed((x1, y0), (x1, y1))
    dashed((x1, y1), (x0, y1))
    dashed((x0, y1), (x0, y0))
    out = io.BytesIO()
    if fmt == "png":
        img.save(out, "PNG")
    else:
        img.save(out, "JPEG", quality=max(40, min(95, int(quality))), subsampling=0)
    return out.getvalue()


MAX_CROPS = 40
MAX_CROP_PIXELS = 2600 * 2600


def crops(data: bytes, items: list[dict], dpi: float = 300, image_format: str = "jpeg", quality: int = 86) -> dict:
    """Zoomed regions: each item {id, page, bbox (0..1000), dpi?, outline? (0..1000)}.

    `outline`, when given, is drawn on the crop as a dashed magenta frame so a
    model (or a person) knows which spot inside the region is in question.
    The frame is clipped to the crop.
    """
    _check_dpi(dpi, MAX_CROP_DPI)
    if not items or len(items) > MAX_CROPS:
        raise bad_request(f"crops must hold 1..{MAX_CROPS} items")
    if image_format not in ("jpeg", "png"):
        raise bad_request("image_format must be jpeg or png")
    doc = open_pdf(data)
    try:
        out = []
        for item in items:
            number = item.get("page")
            if not isinstance(number, int) or not 1 <= number <= doc.page_count:
                raise bad_request(f"page {number} is out of range 1..{doc.page_count}")
            page = doc[number - 1]
            clip = display_rect(page, item.get("bbox") or [])
            item_dpi = float(item.get("dpi") or dpi)
            _check_dpi(item_dpi, MAX_CROP_DPI)
            # Never a crop larger than MAX_CROP_PIXELS: lower the dpi instead.
            scale = item_dpi / 72.0
            pixels = (clip.width * scale) * (clip.height * scale)
            if pixels > MAX_CROP_PIXELS:
                item_dpi = max(MIN_DPI, item_dpi * (MAX_CROP_PIXELS / pixels) ** 0.5)
            rendered = render_page(page, item_dpi, image_format, quality, clip=clip)
            outline = item.get("outline")
            if outline:
                o = display_rect(page, outline)
                sx = rendered["width"] / (clip.width or 1)
                sy = rendered["height"] / (clip.height or 1)
                box = [max(0, (o.x0 - clip.x0) * sx), max(0, (o.y0 - clip.y0) * sy),
                       min(rendered["width"] - 1, (o.x1 - clip.x0) * sx),
                       min(rendered["height"] - 1, (o.y1 - clip.y0) * sy)]
                if box[2] > box[0] and box[3] > box[1]:
                    rendered["image"] = _outline(rendered["image"], image_format, quality, box)
                    rendered["outline_px"] = [round(v) for v in box]
            out.append({"id": str(item.get("id", len(out))), "page": number, "bbox": _norm(clip, page.rect),
                        "dpi": round(item_dpi, 1), **rendered})
        return {"page_count": doc.page_count, "crops": out}
    finally:
        doc.close()


MAX_WHITEOUTS = 60


def whiteout(data: bytes, rects: list[dict]) -> dict:
    """Paint white rectangles over regions (evaluation tooling: a known error
    is planted in a valid proposal the way an incomplete one looks)."""
    if not rects or len(rects) > MAX_WHITEOUTS:
        raise bad_request(f"rects must hold 1..{MAX_WHITEOUTS} items")
    doc = open_pdf(data)
    try:
        for item in rects:
            number = item.get("page")
            if not isinstance(number, int) or not 1 <= number <= doc.page_count:
                raise bad_request(f"page {number} is out of range 1..{doc.page_count}")
            page = doc[number - 1]
            rect = display_rect(page, item.get("bbox") or [])
            if page.rotation:
                rect = rect * page.derotation_matrix
            page.draw_rect(rect, color=(1, 1, 1), fill=(1, 1, 1), width=0, overlay=True)
        return {"page_count": doc.page_count, "_output": doc.tobytes(garbage=0, deflate=True)}
    finally:
        doc.close()
