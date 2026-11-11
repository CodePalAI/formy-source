"""Export in the original format (E2): an edited DOCX back to Word 97 (.doc),
with the check that the conversion kept the text and the pages."""

import base64

import pymupdf

from app import convert_check
from conftest import b64, fixture_bytes, needs_soffice


def _png() -> bytes:
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 24, 24), False)
    pix.clear_with(200)
    return pix.tobytes("png")


def _pdf(lines: list[str], pages: int = 1, rect: tuple | None = None, dy: float = 0.0,
         image: tuple | None = None) -> bytes:
    doc = pymupdf.open()
    for _ in range(pages):
        page = doc.new_page(width=595, height=842)
        for i, line in enumerate(lines):
            page.insert_text((72, 100 + 18 * i + dy), line, fontsize=11)
        if rect:
            page.draw_rect(pymupdf.Rect(*rect), color=(0, 0, 0), fill=(0, 0, 0))
        if image:
            page.insert_image(pymupdf.Rect(*image), stream=_png())
    out = doc.tobytes()
    doc.close()
    return out


LINES = ["Request for a travel refund", "Family name ____________ First name ____________",
         "ID number [ ][ ][ ][ ][ ][ ][ ][ ][ ]", "I declare that all the details are true."]


def test_the_same_rendering_passes():
    res = convert_check.compare_pdfs(_pdf(LINES, rect=(400, 60, 460, 120)), _pdf(LINES, rect=(400, 60, 460, 120)))
    assert res["ok"] and res["reason_codes"] == [] and res["text"]["differences"] == 0
    assert res["render"]["max_page_diff"] == 0.0 and res["summary_he"] == convert_check.SUMMARY_HE["ok"]


def test_a_one_pixel_shift_is_forgiven():
    res = convert_check.compare_pdfs(_pdf(LINES), _pdf(LINES, dy=1.0))
    assert res["ok"], res


def test_a_lost_word_fails_the_text_check():
    res = convert_check.compare_pdfs(_pdf(LINES), _pdf(LINES[:3] + ["I declare that all the details are"]))
    assert not res["ok"] and "doc_text_changed" in res["reason_codes"]
    assert res["text"]["differences"] == 1 and res["text"]["first_difference"] == {"missing": "true.",
                                                                                     "added": None}
    assert "1 מילים" in res["summary_he"]


def test_a_lost_logo_fails_the_render_check():
    res = convert_check.compare_pdfs(_pdf(LINES, rect=(400, 60, 460, 120)), _pdf(LINES))
    assert not res["ok"] and res["reason_codes"] == ["doc_render_changed"]
    assert res["render"]["max_page_diff"] > convert_check.RENDER_THRESHOLD
    assert res["text"]["ok"]


def test_a_lost_line_fails_the_text_check():
    res = convert_check.compare_pdfs(_pdf(LINES), _pdf(LINES[:2] + LINES[3:]))
    assert "doc_text_changed" in res["reason_codes"] and not res["ok"]


def test_a_lost_or_moved_picture_fails_the_render_check():
    with_logo = _pdf(LINES, image=(480, 40, 520, 80))
    assert convert_check.compare_pdfs(with_logo, with_logo)["ok"]
    assert convert_check.compare_pdfs(with_logo, _pdf(LINES, image=(484, 42, 524, 82)))["ok"]  # a few points
    for other in (_pdf(LINES), _pdf(LINES, image=(72, 40, 112, 80))):
        res = convert_check.compare_pdfs(with_logo, other)
        assert "doc_images_lost" in res["reason_codes"] and res["render"]["images_lost"] == 1
        assert "חסרות תמונות (1)" in res["summary_he"] and not res["ok"]


def test_a_block_that_moved_far_fails_the_render_check():
    box = (400, 300, 460, 360)
    for moved in ((400, 420, 460, 480), (200, 300, 260, 360)):  # 120 pt down; sideways
        res = convert_check.compare_pdfs(_pdf(LINES, rect=box), _pdf(LINES, rect=moved))
        assert res["reason_codes"] == ["doc_render_changed"], moved
    assert convert_check.compare_pdfs(_pdf(LINES, rect=box), _pdf(LINES, rect=(400, 310, 460, 370)))["ok"]


def test_lines_that_all_sit_a_little_lower_are_no_change():
    res = convert_check.compare_pdfs(_pdf(LINES), _pdf(LINES, dy=12.0))
    assert res["ok"], res["render"]


def _grid(swapped: bool, dy: float = 0.0) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    for i, (right, left) in enumerate((("Name", "Status"), ("Street", "Phone"), ("Bank", "Branch"),
                                       ("Account", "Holder"), ("Manager", "Date"), ("Decision", "Notes"))):
        if swapped:
            right, left = left, right
        page.insert_text((360, 100 + 30 * i + dy), right, fontsize=11)
        page.insert_text((100, 100 + 30 * i + dy), left, fontsize=11)
    out = doc.tobytes()
    doc.close()
    return out


def test_columns_drawn_the_other_way_round_move_words():
    res = convert_check.compare_pdfs(_grid(False), _grid(True))
    assert "doc_words_moved" in res["reason_codes"] and res["text"]["ok"]
    assert res["render"]["words_misplaced"] == 12 and res["render"]["first_misplaced"]["page"] == 1
    assert "זזו מילים" in res["summary_he"]
    res = convert_check.compare_pdfs(_grid(False), _grid(False, dy=20.0))  # all a little lower: the same
    assert res["ok"], res["render"]


def test_fill_in_lines_are_not_words():
    assert convert_check.words("שם: ______  תאריך:________ ....... ___") == ["שם:", "תאריך:____"]


def test_another_page_count_fails():
    res = convert_check.compare_pdfs(_pdf(LINES, pages=2), _pdf(LINES, pages=1))
    assert "doc_page_count_changed" in res["reason_codes"] and not res["ok"]
    assert "2 ← 1" in res["summary_he"]


def test_a_check_that_cannot_run_says_so(monkeypatch):
    from app import office
    from app.errors import EngineError

    def fail(*a, **k):
        raise EngineError("conversion_timeout", "slow", 504, "x")

    monkeypatch.setattr(office, "convert", fail)
    res = convert_check.doc_check(b"docx", b"doc")
    assert res["ok"] is False and res["reason_codes"] == ["doc_check_unavailable"] and res["error"] == "conversion_timeout"


def test_convert_to_doc_takes_a_docx_only(client):
    stub_doc = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 600 + "WordDocument".encode("utf-16-le") + b"\0" * 64
    for data, name in ((fixture_bytes("t972.pdf"), "t.pdf"), (stub_doc, "t.doc")):
        r = client.post("/v1/convert", json={"input_b64": b64(data), "filename": name, "to": "doc"})
        assert r.status_code in (400, 422), r.text


# ------------------------------------------------------------------ with LibreOffice


@needs_soffice
def test_convert_to_doc_returns_the_doc_and_a_passing_check(client):
    r = client.post("/v1/convert", json={"input_b64": b64(fixture_bytes("t8422.docx")), "filename": "t8422.docx",
                                         "to": "doc"})
    assert r.status_code == 200, r.text
    body = r.json()
    doc = base64.b64decode(body["output_b64"])
    assert body["output_format"] == "doc" and doc[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    check = body["check"]
    assert check["ok"], check
    assert check["text"]["words"] > 50 and check["render"]["pages_before"] == check["render"]["pages_after"]


@needs_soffice
def test_a_doc_that_lost_a_paragraph_fails_its_check():
    from app import office
    from app.docx.package import Package, qn

    docx = fixture_bytes("t8422.docx")
    pkg = Package(docx)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    victim = max((p for p in body.findall(qn("w:p"))), key=lambda p: len("".join(p.itertext())))
    body.remove(victim)
    pkg.mark_dirty("word/document.xml")
    lossy = office.convert(pkg.save(), "docx", "doc")
    res = convert_check.doc_check(docx, lossy)
    assert not res["ok"] and "doc_text_changed" in res["reason_codes"]
    assert res["summary_he"].startswith("בהמרה ל-DOC השתנה טקסט")


def _counter_page(wrapped: bool, swapped: bool = False) -> bytes:
    """A header line with the page counter, then a two-column grid. B's prod
    8422: the counter fits on its line in one rendering and wraps in the other."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((360, 90), "National Insurance", fontsize=11)
    if wrapped:
        page.insert_text((100, 90), "page 1", fontsize=11)
        page.insert_text((360, 104), "of 3", fontsize=11)
    else:
        page.insert_text((100, 90), "page 1 of 3", fontsize=11)
    for i, (right, left) in enumerate((("Name", "Status"), ("Street", "Phone"), ("Bank", "Branch"),
                                       ("Account", "Holder"), ("Manager", "Date"), ("Decision", "Notes"))):
        if swapped:
            right, left = left, right
        page.insert_text((360, 140 + 30 * i), right, fontsize=11)
        page.insert_text((100, 140 + 30 * i), left, fontsize=11)
    out = doc.tobytes()
    doc.close()
    return out


def test_a_page_counter_that_wraps_differently_is_not_a_moved_word():
    res = convert_check.compare_pdfs(_counter_page(True), _counter_page(False))
    assert "doc_words_moved" not in res["reason_codes"] and res["render"]["words_misplaced"] == 0
    assert res["render"]["words_placed"] == 14  # the counter's four words left out
    swapped = convert_check.compare_pdfs(_counter_page(True), _counter_page(False, swapped=True))
    assert "doc_words_moved" in swapped["reason_codes"]  # a mirrored table still is


def test_the_page_counter_patterns():
    assert convert_check._counter(["עמוד", "1", "מתוך", "3"]) and convert_check._counter(["3", "מתוך", "1", "עמוד"])
    assert convert_check._counter(["page", "2", "of", "7"]) and convert_check._counter(["עמוד", "2"])
    assert not convert_check._counter(["עמוד", "הבא"]) and not convert_check._counter(["1", "2", "3", "4"])
