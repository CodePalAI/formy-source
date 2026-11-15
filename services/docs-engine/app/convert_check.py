"""The check that comes with a DOCX converted to Word 97 (.doc) for export.

- Text: the words of the .doc (read back into a DOCX) against the words of
  the DOCX, in every part (body, headers and footers, text boxes), as a
  multiset. Fill-in lines are left out (where they wrap is layout).
- Pages, both files rendered by LibreOffice:
  - the count and size;
  - every picture still there, at about the same place and size;
  - the share of each page inked in one rendering and not in the other,
    each band of the page matched where it fits best within a few lines up
    or down (lines that all sit a little lower are no change; a block that
    went missing, sideways or to another page is);
  - every word found again on its page where its neighbours went (a table
    drawn mirrored moves its words sideways, which ink alone may not show),
    the page counter («עמוד 1 מתוך 3») left out: it may wrap differently.
A conversion that lost or moved something says so; the .doc is returned
either way.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter

from . import office
from .errors import EngineError

RENDER_DPI = 50
INK_LEVEL = 160  # gray (0-255) darker than this is ink
NEAR_PT = 3.0  # ink this close in the other rendering is the same ink
BAND_PT = 17.0  # the page is compared band by band, about a line each
DRIFT_PT = 35.0  # a band may sit this much higher or lower
# The largest share of a page that may change. The BTL Word forms' round trips
# stay below it; a lost line of text or a logo goes above (README, "Export as .doc").
RENDER_THRESHOLD = 0.002
IMAGE_SLACK_PT = 12.0  # a picture may move or grow this much
WORD_X_PT = 20.0  # a word may sit this much to either side
WORD_Y_PT = 12.0  # ... and this much above or below where its neighbours went
MISPLACED_MAX = 0.01  # the share of words that may sit elsewhere on their page
_INVISIBLE = dict.fromkeys(map(ord, "\u200e\u200f\u200b\u200c\u200d\u202a\u202b\u202c\u202d\u202e\ufeff\u00ad"))
_FILL = re.compile(r"[_.\-\u2010-\u2015\u2026]{4,}")

SUMMARY_HE = {
    "ok": "ההמרה ל-DOC נבדקה: הטקסט זהה והעמודים נראים כמו במקור.",
    "doc_text_changed": "בהמרה ל-DOC השתנה טקסט ({n} מילים).",
    "doc_images_lost": "בהמרה ל-DOC חסרות תמונות ({n}).",
    "doc_page_count_changed": "בהמרה ל-DOC השתנה מספר העמודים ({before} ← {after}).",
    "doc_render_changed": "בהמרה ל-DOC השתנה מראה העמודים (עד {pct} מעמוד).",
    "doc_words_moved": "בהמרה ל-DOC זזו מילים למקום אחר בעמוד ({n}).",
    "doc_check_unavailable": "לא ניתן היה לבדוק את ההמרה ל-DOC.",
}


def words(text: str) -> list[str]:
    """The words, fill-in lines left out (their length and where they wrap
    are layout; a lost one shows on the page)."""
    out = []
    for word in unicodedata.normalize("NFC", text).translate(_INVISIBLE).split():
        word = _FILL.sub("____", word)
        if word.strip("_"):
            out.append(word)
    return out


def _pdf_words(pdf) -> list[str]:
    return [w for page in pdf for raw in page.get_text("words") for w in words(raw[4])]


def docx_words(docx: bytes) -> list[str]:
    from .docx.package import Package
    from .docx.textmap import map_document, visible_text

    return words(visible_text(map_document(Package(docx))))


def text_check(before: list[str], after: list[str]) -> dict:
    a, b = Counter(before), Counter(after)
    missing, added = a - b, b - a
    differences = sum(missing.values()) + sum(added.values())
    first = None
    if differences:
        first = {"missing": next((w for w in before if w in missing), None),
                 "added": next((w for w in after if w in added), None)}
    return {"ok": differences == 0, "words": len(before), "differences": differences, "first_difference": first}


def _gray(page, dpi: int):
    import numpy as np
    import pymupdf

    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY, alpha=False)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.stride)[:, :pix.width]


def _near(mask, r: int):
    """Every pixel within r (horizontally and vertically) of a set pixel."""
    import numpy as np

    h, w = mask.shape
    padded = np.pad(mask, r)
    rows = np.zeros((h + 2 * r, w), dtype=bool)
    for dx in range(2 * r + 1):
        rows |= padded[:, dx:dx + w]
    out = np.zeros((h, w), dtype=bool)
    for dy in range(2 * r + 1):
        out |= rows[dy:dy + h, :]
    return out


def page_diff(a, b, dpi: int = RENDER_DPI) -> float:
    """The share of the page inked in one rendering with no ink near it in
    the other, each band matched at its best height within DRIFT_PT."""
    import numpy as np

    px = lambda pt: max(1, round(pt * dpi / 72.0))  # noqa: E731
    near, band, drift = px(NEAR_PT), px(BAND_PT), px(DRIFT_PT)
    h, w = min(a.shape[0], b.shape[0]), min(a.shape[1], b.shape[1])
    ink_a, ink_b = a[:h, :w] < INK_LEVEL, b[:h, :w] < INK_LEVEL
    near_a, near_b = _near(ink_a, near), _near(ink_b, near)
    ink_b = np.pad(ink_b, ((drift, drift), (0, 0)))
    near_b = np.pad(near_b, ((drift, drift), (0, 0)))
    changed = 0
    for y0 in range(0, h, band):
        y1 = min(h, y0 + band)
        sa, sna = ink_a[y0:y1], near_a[y0:y1]
        if not sa.any() and not ink_b[y0:y1 + 2 * drift].any():
            continue
        changed += min(int((sa & ~near_b[y0 + s:y1 + s]).sum()) + int((ink_b[y0 + s:y1 + s] & ~sna).sum())
                       for s in range(2 * drift + 1))
    return changed / float(h * w or 1)


def _images(page) -> list[tuple[float, float, float, float]]:
    out = []
    for info in page.get_image_info():
        x0, y0, x1, y1 = info["bbox"]
        if (x1 - x0) * (y1 - y0) >= 64:  # not a hairline or a dot
            out.append((x0, y0, x1, y1))
    return out


def _lost_images(before: list, after: list) -> int:
    return sum(1 for box in before
               if not any(all(abs(p - q) <= IMAGE_SLACK_PT for p, q in zip(box, other)) for other in after))


_PAGE_WORD = re.compile(r"^(?:עמוד|עמ'|דף|page)$", re.IGNORECASE)
_OF_WORD = re.compile(r"^(?:מתוך|of|/)$", re.IGNORECASE)


def _counter(tokens: list[str]) -> bool:
    """"עמוד 1 מתוך 3", "עמוד 3", "page 1 of 3", in either reading order."""
    pages = [t for t in tokens if _PAGE_WORD.match(t)]
    digits = [t for t in tokens if t.isdigit()]
    ofs = [t for t in tokens if _OF_WORD.match(t)]
    return (len(tokens) == 4 and len(pages) == 1 and len(digits) == 2 and len(ofs) == 1) or \
        (len(tokens) == 2 and len(pages) == 1 and len(digits) == 1)


def _placed_words(page) -> list[tuple[str, float, float]]:
    """The page's words and where they are, the page counter left out: typed
    or a field, it wraps differently from one rendering to the other (B's
    8422: «עמוד 1 מתוך 3» on one line in the .doc, over two in the DOCX)."""
    found = []
    for x0, y0, x1, y1, raw, *_ in page.get_text("words"):
        for word in words(raw):
            found.append((word, (x0 + x1) / 2, (y0 + y1) / 2))
    out, i = [], 0
    while i < len(found):
        for size in (4, 2):
            if _counter([w for w, _x, _y in found[i:i + size]]):
                i += size
                break
        else:
            out.append(found[i])
            i += 1
    return out


def word_places(page_before, page_after) -> dict:
    """Each word of the page found again on the other rendering's page, at
    about the same x, and at about the y its neighbours moved to (the
    vertical drift is read from the words that occur once on both pages).
    `misplaced`: on the page, elsewhere; `elsewhere`: not on the page."""
    import bisect

    a, b = _placed_words(page_before), _placed_words(page_after)
    count_a, count_b = Counter(w for w, _x, _y in a), Counter(w for w, _x, _y in b)
    where_b: dict[str, list[tuple[float, float]]] = {}
    for w, x, y in b:
        where_b.setdefault(w, []).append((x, y))
    anchors = sorted((y, where_b[w][0][1] - y) for w, x, y in a
                     if count_a[w] == 1 and count_b.get(w) == 1 and abs(where_b[w][0][0] - x) <= WORD_X_PT)
    ys = [y for y, _dy in anchors]
    misplaced, elsewhere, first = 0, 0, None
    for w, x, y in a:
        places = where_b.get(w)
        if not places:
            elsewhere += 1
            continue
        if anchors:
            k = bisect.bisect_left(ys, y)
            near = [anchors[j] for j in (k - 1, k) if 0 <= j < len(anchors)]
            dy = min(near, key=lambda item: abs(item[0] - y))[1]
            tol = WORD_Y_PT
        else:
            dy, tol = 0.0, DRIFT_PT
        if not any(abs(px - x) <= WORD_X_PT and abs(py - (y + dy)) <= tol for px, py in places):
            misplaced += 1
            first = first or {"word": w, "x": round(x, 1), "y": round(y, 1)}
    return {"words": len(a), "misplaced": misplaced, "elsewhere": elsewhere, "first_misplaced": first}


def render_check(pdf_before, pdf_after, dpi: int = RENDER_DPI, threshold: float = RENDER_THRESHOLD) -> dict:
    pages_before, pages_after = pdf_before.page_count, pdf_after.page_count
    diffs, lost = [], 0
    placed = {"words": 0, "misplaced": 0, "elsewhere": 0, "first_misplaced": None}
    images = sum(len(_images(p)) for p in pdf_before)
    for i in range(min(pages_before, pages_after)):
        pa, pb = pdf_before[i], pdf_after[i]
        lost += _lost_images(_images(pa), _images(pb))
        page_words = word_places(pa, pb)
        for key in ("words", "misplaced", "elsewhere"):
            placed[key] += page_words[key]
        if page_words["first_misplaced"] and not placed["first_misplaced"]:
            placed["first_misplaced"] = {"page": i + 1, **page_words["first_misplaced"]}
        if abs(pa.rect.width - pb.rect.width) > 2 or abs(pa.rect.height - pb.rect.height) > 2:
            diffs.append(1.0)  # another page size
            continue
        diffs.append(round(page_diff(_gray(pa, dpi), _gray(pb, dpi), dpi), 5))
    worst = max(diffs, default=0.0)
    misplaced_share = placed["misplaced"] / placed["words"] if placed["words"] else 0.0
    ok = pages_before == pages_after and worst <= threshold and not lost and misplaced_share <= MISPLACED_MAX
    return {"ok": ok, "pages_before": pages_before, "pages_after": pages_after, "max_page_diff": worst,
            "page_diffs": diffs, "threshold": threshold, "images": images, "images_lost": lost,
            "words_placed": placed["words"], "words_misplaced": placed["misplaced"],
            "words_on_another_page": placed["elsewhere"], "first_misplaced": placed["first_misplaced"],
            "misplaced_max": MISPLACED_MAX, "dpi": dpi}


def verdict(text: dict, render: dict) -> dict:
    codes = []
    if not text["ok"]:
        codes.append("doc_text_changed")
    if render["images_lost"]:
        codes.append("doc_images_lost")
    if render["pages_before"] != render["pages_after"]:
        codes.append("doc_page_count_changed")
    elif render["max_page_diff"] > render["threshold"]:
        codes.append("doc_render_changed")
    if render["words_placed"] and render["words_misplaced"] / render["words_placed"] > render["misplaced_max"]:
        codes.append("doc_words_moved")
    return {"ok": not codes, "text": text, "render": render, "reason_codes": codes,
            "summary_he": _summary(codes, text, render)}


def compare_pdfs(before: bytes, after: bytes, text_before: list[str] | None = None,
                 text_after: list[str] | None = None) -> dict:
    """Two renderings compared; the words are the rendered ones unless given."""
    import pymupdf

    a = pymupdf.open(stream=before, filetype="pdf")
    b = pymupdf.open(stream=after, filetype="pdf")
    try:
        text = text_check(_pdf_words(a) if text_before is None else text_before,
                          _pdf_words(b) if text_after is None else text_after)
        render = render_check(a, b)
    finally:
        a.close()
        b.close()
    return verdict(text, render)


def _summary(codes: list[str], text: dict, render: dict) -> str:
    if not codes:
        return SUMMARY_HE["ok"]
    out = []
    for code in codes:
        if code == "doc_text_changed":
            out.append(SUMMARY_HE[code].format(n=text["differences"]))
        elif code == "doc_images_lost":
            out.append(SUMMARY_HE[code].format(n=render["images_lost"]))
        elif code == "doc_page_count_changed":
            out.append(SUMMARY_HE[code].format(before=render["pages_before"], after=render["pages_after"]))
        elif code == "doc_words_moved":
            out.append(SUMMARY_HE[code].format(n=render["words_misplaced"]))
        else:
            out.append(SUMMARY_HE[code].format(pct=f"{render['max_page_diff'] * 100:.1f}%"))
    return " ".join(out)


def doc_check(docx: bytes, doc: bytes) -> dict:
    """The .doc against the DOCX it was converted from."""
    try:
        before = office.convert(docx, "docx", "pdf", pdfua=False)
        after = office.convert(doc, "doc", "pdf", pdfua=False)
        reread = office.convert(doc, "doc", "docx")
        text_before, text_after = docx_words(docx), docx_words(reread)
    except EngineError as exc:
        return {"ok": False, "text": None, "render": None, "reason_codes": ["doc_check_unavailable"],
                "summary_he": SUMMARY_HE["doc_check_unavailable"], "error": exc.code}
    return compare_pdfs(before, after, text_before, text_after)
