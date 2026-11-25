"""Proposal review endpoints: prepare, render, crop, whiteout.

Synthetic documents only; the customer samples are never committed. When
DOCS_ENGINE_REVIEW_SAMPLES points at a folder of real proposals, the sample
checks at the bottom run against it too.
"""

import base64
import io
import os
from pathlib import Path

import pymupdf
import pytest
from conftest import b64

from app.review import hebrew

SAMPLES = Path(os.environ.get("DOCS_ENGINE_REVIEW_SAMPLES", "/nonexistent"))


def _pdf(rotate_second: bool = False, encrypted: bool = False) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((60, 80), "FORM 20-17", fontsize=14)
    page.insert_text((60, 120), "Policy start 01/07/2026", fontsize=11)
    page.draw_rect(pymupdf.Rect(300, 400, 500, 440), color=(0, 0, 0), width=1)
    page.draw_rect(pymupdf.Rect(310, 410, 330, 430), color=(0, 0, 0), fill=(0, 0, 0))
    second = doc.new_page(width=595, height=842)
    second.insert_text((60, 700), "SIGNATURE", fontsize=12)
    if rotate_second:
        second.set_rotation(90)
    if encrypted:
        return doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="o", user_pw="u")
    return doc.tobytes()


def _image(b64data: str):
    from PIL import Image

    return Image.open(io.BytesIO(base64.b64decode(b64data)))


def test_decode_offset_hebrew_word():
    # "טופס" written in the offset font in visual order.
    assert hebrew.decode_word("ʱʴʥʨ") == ("טופס", True)
    assert hebrew.decode_word("20-17") == ("20-17", False)
    assert hebrew.decode_word("הפניקס") == ("הפניקס", False)


def test_join_line_orders_hebrew_right_to_left():
    assert hebrew.join_line([(10.0, "ביטוח"), (50.0, "הצעה")]) == "הצעה ביטוח"
    assert hebrew.join_line([(50.0, "17"), (10.0, "Form")]) == "Form 17"


def test_reading_order_follows_glyph_positions():
    # Stored visually (left to right): ר at x=0 ... מ at x=30 reads "מספר".
    assert hebrew.reading_order([("ר", 0), ("פ", 10), ("ס", 20), ("מ", 30)]) == "מספר"
    # Stored logically: same answer.
    assert hebrew.reading_order([("מ", 30), ("ס", 20), ("פ", 10), ("ר", 0)]) == "מספר"
    # Digits inside a Hebrew word keep their own order.
    assert hebrew.reading_order([("2", 0), ("M", 6), ("ל", 20), ("י", 28), ("ג", 36)]) == "גיל2M"
    assert hebrew.decode_chars("\x11\x0f\x03") == "., "


def test_prepare_pages_renders_words(client):
    r = client.post("/v1/review/prepare", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "dpi": 100})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["page_count"] == 2 and len(body["pages"]) == 2
    first = body["pages"][0]
    assert first["width"] == 595 and first["height"] == 842 and first["words"] >= 4
    assert first["scanned"] is False and body["text_layer"] == "full"
    thumb = _image(first["thumb"]["image_b64"])
    assert thumb.format == "JPEG" and thumb.width == 160
    assert [p["page"] for p in body["renders"]] == [1, 2]
    render = _image(body["renders"][0]["image_b64"])
    assert render.format == "JPEG" and abs(render.width - round(595 / 72 * 100)) <= 1
    words = [w for w in body["words"] if w["page"] == 1]
    form = next(w for w in words if w["text"] == "FORM")
    assert all(0 <= v <= 1000 for v in form["bbox"]) and form["bbox"][0] < form["bbox"][2]
    assert form["bbox"][1] < 100  # near the top
    assert any("Policy" in line["text"] for line in body["lines"] if line["page"] == 1)


def test_prepare_selected_pages_and_png(client):
    r = client.post("/v1/review/prepare", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "render_pages": [2],
                                                "image_format": "png", "words": False})
    body = r.json()
    assert r.status_code == 200, r.text
    assert [p["page"] for p in body["renders"]] == [2]
    assert _image(body["renders"][0]["image_b64"]).format == "PNG"
    assert body["words"] == [] and body["lines"] == []


def test_prepare_rotated_page_boxes_follow_the_display(client):
    r = client.post("/v1/review/prepare", json={"input_b64": b64(_pdf(rotate_second=True)), "filename": "p.pdf"})
    body = r.json()
    second = body["pages"][1]
    assert second["rotation"] == 90 and second["width"] == 842 and second["height"] == 595
    word = next(w for w in body["words"] if w["page"] == 2 and w["text"] == "SIGNATURE")
    # Inserted near the bottom-left of the portrait page: after a 90° turn it reads near the left edge.
    assert word["bbox"][0] < 300


def test_prepare_rejects_non_pdf_and_bad_dpi(client):
    r = client.post("/v1/review/prepare", json={"input_b64": b64(b"PK\x03\x04 not a pdf"), "filename": "x.docx"})
    assert r.status_code == 415
    r = client.post("/v1/review/prepare", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "dpi": 50})
    assert r.status_code == 400


def _long_pdf(pages: int) -> bytes:
    doc = pymupdf.open()
    for n in range(pages):
        doc.new_page(width=595, height=842).insert_text((60, 80), f"PAGE {n + 1}", fontsize=14)
    return doc.tobytes()


def test_review_calls_are_capped_with_a_stable_code(client):
    # Pages: prepare and render draw at most 150 dpi.
    for path, extra in (("/v1/review/prepare", {}), ("/v1/review/render", {"pages": [1]})):
        r = client.post(path, json={"input_b64": b64(_pdf()), "filename": "p.pdf", "dpi": 151, **extra})
        assert r.status_code == 422 and r.json()["error"]["code"] == "review_limit", r.text
    assert client.post("/v1/review/prepare", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "dpi": 150}).status_code == 200
    # Crops: at most 300 dpi, asked for the call or for one crop.
    crop = {"id": "a", "page": 1, "bbox": [0, 0, 500, 500]}
    r = client.post("/v1/review/crop", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "dpi": 301, "crops": [crop]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "review_limit"
    r = client.post("/v1/review/crop", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "crops": [{**crop, "dpi": 400}]})
    assert r.status_code == 422 and r.json()["error"]["code"] == "review_limit"
    # A proposal longer than 12 pages is not prepared or drawn, and says so in Hebrew.
    for path, extra in (("/v1/review/prepare", {}), ("/v1/review/render", {"pages": [1]})):
        r = client.post(path, json={"input_b64": b64(_long_pdf(13)), "filename": "p.pdf", **extra})
        error = r.json()["error"]
        assert r.status_code == 422 and error["code"] == "review_too_many_pages", r.text
        assert "12" in error["message_he"] and "עמודים" in error["message_he"]
    assert client.post("/v1/review/prepare", json={"input_b64": b64(_long_pdf(12)), "filename": "p.pdf", "dpi": 72,
                                                   "words": False}).status_code == 200


def test_review_deadline_is_never_past_thirty_seconds():
    import time

    from app.main import ReviewCropRequest, _review_deadline

    for asked in (None, 5, 30, 600):
        req = ReviewCropRequest(input_b64=b64(_pdf()), filename="p.pdf", crops=[], deadline_seconds=asked)
        assert _review_deadline(req) - time.time() <= 30.5


def test_prepare_encrypted(client):
    r = client.post("/v1/review/prepare", json={"input_b64": b64(_pdf(encrypted=True)), "filename": "p.pdf"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "encrypted"


def test_render_pages(client):
    r = client.post("/v1/review/render", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "pages": [2], "dpi": 90})
    assert r.status_code == 200, r.text
    assert [p["page"] for p in r.json()["renders"]] == [2]
    r = client.post("/v1/review/render", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "pages": [3]})
    assert r.status_code == 400


def test_crop_with_outline(client):
    box = [round(300 / 595 * 1000), round(400 / 842 * 1000), round(500 / 595 * 1000), round(440 / 842 * 1000)]
    r = client.post("/v1/review/crop", json={"input_b64": b64(_pdf()), "filename": "p.pdf", "crops": [
        {"id": "a", "page": 1, "bbox": [400, 400, 900, 600], "dpi": 200, "outline": box},
        {"id": "b", "page": 1, "bbox": [0, 0, 1000, 1000], "dpi": 300},
    ]})
    assert r.status_code == 200, r.text
    crops = {c["id"]: c for c in r.json()["crops"]}
    a = crops["a"]
    img = _image(a["image_b64"]).convert("RGB")
    assert abs(img.width - round(0.5 * 595 / 72 * 200)) <= 2
    x0, y0, x1, y1 = a["outline_px"]
    assert 0 <= x0 < x1 <= img.width and 0 <= y0 < y1 <= img.height
    # The frame is magenta-ish somewhere on its top edge.
    reds = [img.getpixel((x, y0)) for x in range(int(x0), int(x1))]
    assert any(p[0] > 150 and p[0] - p[1] > 60 for p in reds)
    # A whole page at 300 dpi is scaled down to stay within the pixel budget.
    assert crops["b"]["dpi"] < 300 and crops["b"]["width"] * crops["b"]["height"] <= 2600 * 2600 + 5000


def test_crop_rejects_bad_boxes(client):
    r = client.post("/v1/review/crop", json={"input_b64": b64(_pdf()), "filename": "p.pdf",
                                             "crops": [{"id": "a", "page": 1, "bbox": [500, 500, 400, 600]}]})
    assert r.status_code == 400
    r = client.post("/v1/review/crop", json={"input_b64": b64(_pdf()), "filename": "p.pdf",
                                             "crops": [{"id": "a", "page": 9, "bbox": [0, 0, 10, 10]}]})
    assert r.status_code == 400


def test_whiteout_hides_content(client):
    filled = [round(310 / 595 * 1000) - 5, round(410 / 842 * 1000) - 5, round(330 / 595 * 1000) + 5,
              round(430 / 842 * 1000) + 5]
    r = client.post("/v1/review/whiteout", json={"input_b64": b64(_pdf()), "filename": "p.pdf",
                                                 "rects": [{"page": 1, "bbox": filled}]})
    assert r.status_code == 200, r.text
    out = base64.b64decode(r.json()["output_b64"])
    page = pymupdf.open(stream=out, filetype="pdf")[0]
    pix = page.get_pixmap(dpi=72, clip=pymupdf.Rect(312, 412, 328, 428))
    assert min(pix.samples) >= 250  # the black square is gone under white


@pytest.mark.skipif(not SAMPLES.is_dir(), reason="DOCS_ENGINE_REVIEW_SAMPLES not set")
def test_samples_decode_and_render():
    from app.review import prepare

    for path in sorted(SAMPLES.glob("*.pdf")):
        result = prepare.prepare(path.read_bytes(), dpi=100, render_pages=[1], words=True)
        assert result["page_count"] >= 2
        assert result["renders"][0]["image"][:2] == b"\xff\xd8"
        text = " ".join(w["text"] for w in result["words"] if w["page"] == 1)
        # Every sample's first page carries readable Hebrew once decoded.
        assert any("\u05d0" <= ch <= "\u05ea" for ch in text), path.name
        assert not any(0x02A0 <= ord(ch) <= 0x02BA for ch in text), path.name
