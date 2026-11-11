"""Page rendering to PNG."""

from __future__ import annotations

import pymupdf

from ..errors import bad_request
from .inspect import open_pdf

MAX_DPI = 200
MAX_PAGES_PER_CALL = 10


def render_pages(data: bytes, pages: list[int], dpi: float = 110, clip: list[float] | None = None) -> dict:
    if not 36 <= dpi <= MAX_DPI:
        raise bad_request(f"dpi must be between 36 and {MAX_DPI}")
    if len(pages) > MAX_PAGES_PER_CALL:
        raise bad_request(f"at most {MAX_PAGES_PER_CALL} pages per call")
    doc = open_pdf(data)
    try:
        out = []
        for number in pages:
            if not isinstance(number, int) or not 1 <= number <= doc.page_count:
                raise bad_request(f"page {number} is out of range 1..{doc.page_count}")
            page = doc[number - 1]
            rect = pymupdf.Rect(clip) & page.rect if clip else page.rect
            pix = page.get_pixmap(dpi=int(dpi), clip=rect, alpha=False)
            out.append({"page": number, "width": pix.width, "height": pix.height, "png": pix.tobytes("png")})
        return {"page_count": doc.page_count, "pages": out}
    finally:
        doc.close()
