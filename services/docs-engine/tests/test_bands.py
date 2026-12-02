"""Headers and footers from an existing file (0.5.3.4): the bands of a page
(analyze), their crops, and R2 printing them as header_image / footer_image."""

import base64
import copy
import hashlib
import io
import json
import random
import zipfile

import pymupdf
import pytest
from docx.shared import Cm
from lxml import etree
from PIL import Image, ImageDraw, ImageFilter

from app import bands
from app.docx.package import qn
from app.errors import EngineError
from app.generate import r2
from conftest import FIXTURES, b64, needs_soffice

# ------------------------------------------------------------------ test pages


def _logo_png(color=(0, 102, 153)) -> bytes:
    im = Image.new("RGB", (200, 200), "white")
    ImageDraw.Draw(im).ellipse([5, 5, 195, 195], fill=color)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def letterhead_pdf(header=True, footer=True, pages=1) -> bytes:
    """A4: a logo, the name and address, a rule; a letter; «עמוד N מתוך M» at the foot."""
    doc = pymupdf.open()
    for n in range(pages):
        page = doc.new_page(width=595.3, height=841.9)
        if header:
            page.insert_image(pymupdf.Rect(480, 40, 550, 110), stream=_logo_png())
            page.insert_text((300, 62), "Example Municipality", fontsize=16)
            page.insert_text((300, 80), "Education Department", fontsize=9)
            page.insert_text((300, 94), "1 Herzl St, Example City", fontsize=9)
            page.draw_line((45, 122), (550, 122), color=(0.1, 0.2, 0.4), width=1.2)
        y = 170
        for k in range(14):
            page.insert_text((60, y), "Dear Sir, this is the body of the letter, line %d of the text." % k, fontsize=11)
            y += 17 if k % 4 else 30
        if footer:
            page.insert_text((250, 805), "page %d of %d" % (n + 1, pages), fontsize=8)
    out = doc.tobytes()
    doc.close()
    return out


def plain_pdf() -> bytes:
    """Text from the top margin down, evenly spaced: no header, no footer."""
    doc = pymupdf.open()
    page = doc.new_page(width=595.3, height=841.9)
    for k in range(40):
        page.insert_text((60, 60 + 17 * k), "An ordinary line of running text, number %d, nothing more." % k, fontsize=11)
    out = doc.tobytes()
    doc.close()
    return out


def as_scan(pdf: bytes, fmt="JPEG", dpi=150, seed=3) -> bytes:
    """The page as a scanner would give it: gray paper, noise, a slight blur."""
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    pix = doc[0].get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
    im = Image.frombytes("L", (pix.width, pix.height), pix.samples)
    rnd = random.Random(seed)
    px = im.load()
    for _ in range(pix.width * pix.height // 300):
        x, y = rnd.randrange(pix.width), rnd.randrange(pix.height)
        px[x, y] = rnd.choice((90, 140, 255))
    im = Image.eval(im, lambda v: min(240, v + 12)).filter(ImageFilter.GaussianBlur(0.6)).convert("RGB")
    buf = io.BytesIO()
    im.save(buf, fmt, **({"dpi": (dpi, dpi)} if fmt != "JPEG" else {"quality": 80, "dpi": (dpi, dpi)}))
    return buf.getvalue()


def banner_png(w=1600, h=320) -> bytes:
    im = Image.new("RGB", (w, h), "white")
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, w - 1, h - 1], outline=(0, 112, 122), width=6)
    d.ellipse([w - 280, 30, w - 30, h - 30], fill=(0, 112, 122))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


# ------------------------------------------------------------------ analyze


def test_a_letterhead_pdf():
    r = bands.analyze(letterhead_pdf(), "lh.pdf")
    assert r["format"] == "pdf" and r["kind"] == "page" and r["page_count"] == 1
    assert r["page_size_pt"] == {"width": 595.3, "height": 841.9}
    hdr, ftr = r["header"], r["footer"]
    assert hdr["y0"] == 0.0 and 122 / 841.9 < hdr["y1"] < 170 / 841.9 - 0.01  # under the rule, above the letter
    assert hdr["confidence"] >= 0.6
    assert ftr["y1"] == 1.0 and 0.88 < ftr["y0"] < 798 / 841.9  # above «page 1 of 1»
    im = Image.open(io.BytesIO(r["image"]["png"]))
    assert im.size == (r["image"]["width"], r["image"]["height"]) and im.width == 1075 and r["image"]["dpi"] == 130


def test_the_bands_do_not_depend_on_the_picture_asked_for():
    data = (FIXTURES / "t972.pdf").read_bytes()
    a, b = bands.analyze(data, "t972.pdf"), bands.analyze(data, "t972.pdf", dpi=72)
    assert (a["header"], a["footer"]) == (b["header"], b["footer"]) and b["image"]["dpi"] == 72


def test_nothing_there_is_none():
    r = bands.analyze(plain_pdf(), "plain.pdf")
    assert r["header"] is None and r["footer"] is None
    empty = pymupdf.open()
    empty.new_page()
    r = bands.analyze(empty.tobytes(), "empty.pdf")
    assert r["header"] is None and r["footer"] is None


def test_a_short_letters_footer_in_body_size_type():
    """A letter that ends mid-page; its footer line, in the body's size, at the foot."""
    doc = pymupdf.open()
    page = doc.new_page(width=595.3, height=841.9)
    page.insert_image(pymupdf.Rect(480, 40, 550, 110), stream=_logo_png())
    page.insert_text((300, 62), "Example Association", fontsize=16)
    page.draw_line((45, 122), (550, 122), width=1.2)
    for k in range(8):
        page.insert_text((60, 170 + 22 * k), "A short letter, line %d, and that is all of it." % k, fontsize=11)
    page.insert_text((200, 805), "12 Independence St, Example City", fontsize=11)
    r = bands.analyze(doc.tobytes(), "letter.pdf")
    assert r["footer"] is not None and 0.9 < r["footer"]["y0"] < 795 / 841.9
    page.draw_rect(pymupdf.Rect(20, 20, 575, 822), width=3)  # and a frame's bottom edge alone is no footer
    plain = pymupdf.open()
    p2 = plain.new_page(width=595.3, height=841.9)
    for k in range(8):
        p2.insert_text((60, 170 + 22 * k), "A short letter, line %d, and that is all of it." % k, fontsize=11)
    p2.draw_line((20, 822), (575, 822), width=4)
    assert bands.analyze(plain.tobytes(), "plain.pdf")["footer"] is None


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_a_scan_reads_like_the_page(fmt):
    vector = bands.analyze(letterhead_pdf(), "lh.pdf")
    scan = bands.analyze(as_scan(letterhead_pdf(), fmt), "scan." + fmt.lower())
    assert scan["format"] == ("jpg" if fmt == "JPEG" else "png") and scan["kind"] == "page"
    assert scan["page_size_pt"]["width"] == pytest.approx(595.3, abs=1)
    assert abs(scan["header"]["y1"] - vector["header"]["y1"]) < 0.02
    assert abs(scan["footer"]["y0"] - vector["footer"]["y0"]) < 0.02


def test_a_scanned_pdf_is_read_from_its_picture():
    doc = pymupdf.open()
    page = doc.new_page(width=595.3, height=841.9)
    page.insert_image(page.rect, stream=as_scan(letterhead_pdf()))
    r = bands.analyze(doc.tobytes(), "scan.pdf")
    vector = bands.analyze(letterhead_pdf(), "lh.pdf")
    assert abs(r["header"]["y1"] - vector["header"]["y1"]) < 0.02
    assert abs(r["footer"]["y0"] - vector["footer"]["y0"]) < 0.02


def test_a_banner_image_is_its_own_header():
    r = bands.analyze(banner_png(), "banner.png")
    assert r["kind"] == "image" and r["header"] == {"y0": 0.0, "y1": 1.0, "confidence": 1.0} and r["footer"] is None
    assert r["image"]["width"] == 1600


def test_every_page_and_its_range():
    data = letterhead_pdf(pages=3)
    r = bands.analyze(data, "lh.pdf", page=3)
    assert r["page"] == 3 and r["page_count"] == 3 and r["footer"] is not None
    with pytest.raises(EngineError) as exc:
        bands.analyze(data, "lh.pdf", page=4)
    assert exc.value.status == 400


def test_what_cannot_be_read():
    with pytest.raises(EngineError) as exc:
        bands.analyze(b"GIF89a" + b"\0" * 100, "x.gif")
    assert exc.value.code == "unsupported_format"
    doc = pymupdf.open(stream=letterhead_pdf(), filetype="pdf")
    locked = doc.tobytes(encryption=pymupdf.PDF_ENCRYPT_AES_256, owner_pw="o", user_pw="u")
    with pytest.raises(EngineError) as exc:
        bands.analyze(locked, "locked.pdf")
    assert exc.value.code == "encrypted" and exc.value.message_he.startswith("הקובץ מוגן בסיסמה.")
    ole = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 500 + "EncryptedPackage".encode("utf-16-le") + b"\0" * 500
    with pytest.raises(EngineError) as exc:
        bands.analyze(ole, "locked.docx")
    assert exc.value.code == "encrypted"
    with pytest.raises(EngineError) as exc:
        bands.analyze(b"\x89PNG\r\n\x1a\n" + b"\0" * 50, "broken.png")
    assert exc.value.code == "corrupt_input"


# ------------------------------------------------------------------ crop


def test_a_page_crop_is_the_band_at_300_dpi_and_says_where_it_was():
    data = letterhead_pdf()
    r = bands.analyze(data, "lh.pdf")
    c = bands.crop(data, "lh.pdf", 1, r["header"], r["footer"])
    hdr = c["header"]
    assert hdr["dpi"] == 300 and abs(hdr["width"] - 595.3 / 72 * 300) <= 1
    assert hdr["height"] == pytest.approx(r["header"]["y1"] * 841.9 / 72 * 300, abs=2)
    im = Image.open(io.BytesIO(hdr["png"]))
    assert im.info["dpi"][0] == pytest.approx(300, abs=1)
    assert bands.band_of(hdr["png"]) == {"kind": "page", "y0": 0.0, "y1": pytest.approx(r["header"]["y1"], abs=1e-4)}
    assert bands.band_of(c["footer"]["png"])["y1"] == 1.0
    assert bands.band_of(_logo_png()) is None  # any other picture: a banner


def test_a_banner_crop_keeps_its_pixels():
    c = bands.crop(banner_png(), "b.png", 1, {"y0": 0, "y1": 1})
    assert (c["header"]["width"], c["header"]["height"]) == (1600, 320) and c["footer"] is None
    assert bands.band_of(c["header"]["png"])["kind"] == "image"
    wide = bands.crop(banner_png(4000, 600), "b.png", 1, {"y0": 0, "y1": 1})
    assert wide["header"]["width"] == bands.MAX_CROP_WIDTH


@pytest.mark.parametrize("band", [{"y0": 0.5, "y1": 0.4}, {"y0": 0, "y1": 0.01}, {"y0": -0.1, "y1": 0.2},
                                  {"y0": 0}, "top"])
def test_a_bad_band_is_refused(band):
    with pytest.raises(EngineError) as exc:
        bands.crop(letterhead_pdf(), "lh.pdf", 1, band)
    assert exc.value.status == 400


def test_the_endpoints(client):
    data = letterhead_pdf()
    r = client.post("/v1/bands/analyze", json={"input_b64": b64(data), "filename": "lh.pdf"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert tuple(int(p) for p in body["engine_version"].split("+")[0].split(".")) >= (0, 5, 3, 4) and body["header"] and body["footer"]
    assert base64.b64decode(body["image"]["png_b64"])[:8] == b"\x89PNG\r\n\x1a\n" and "png" not in body["image"]
    c = client.post("/v1/bands/crop", json={"input_b64": b64(data), "filename": "lh.pdf",
                                            "header": {"y0": body["header"]["y0"], "y1": body["header"]["y1"]}})
    assert c.status_code == 200, c.text
    crop = c.json()
    assert crop["footer"] is None and crop["header"]["dpi"] == 300
    assert bands.band_of(base64.b64decode(crop["header"]["png_b64"]))["kind"] == "page"
    bad = client.post("/v1/bands/analyze", json={"input_b64": b64(data), "filename": "lh.pdf", "page": 2})
    assert bad.status_code == 400


# ------------------------------------------------------------------ the source's own numbers


def _words(*tokens, y=800.0, gap=2.5, far=30.0):
    """One line of words in visual order (left to right), as get_text("words") gives them; None is wide air."""
    out, x = [], 50.0
    for t in tokens:
        if t is None:
            x += far
            continue
        out.append((x, y, x + 5.0 * len(t), y + 10.0, t, 0, 0, 0))
        x += 5.0 * len(t) + gap
    return out


def _found(line, spans):
    return [" ".join(w[4] for w in line[a:b + 1]) for a, b in spans]


@pytest.mark.parametrize("tokens, expected", [
    (("3", "מתוך", "1", "עמוד"), ["3 מתוך 1 עמוד"]),  # «עמוד 1 מתוך 3» as it lies on the page
    (("6", "ך", "מתו", "1", "עמוד"), ["6 ך מתו 1 עמוד"]),  # a word in pieces
    (("5", "מתוך", "1", "מוד", "ע"), ["5 מתוך 1 מוד ע"]),
    (("Page", "2", "of", "7"), ["Page 2 of 7"]),
    (("2", "עמוד"), ["2 עמוד"]),
    (("2", "עמ'"), ["2 עמ'"]),
    (("1/3", "עמוד"), ["1/3 עמוד"]),
    (("3", "מתוך", "1"), ["3 מתוך 1"]),
    (("3", "ﻣﻦ", "מתוך", "1", "ﺻﻔﺤﺔ", "עמוד"), ["3 ﻣﻦ מתוך 1 ﺻﻔﺤﺔ עמוד"]),  # with its Arabic
    (("1", "עמוד", "|", "הדוגמה", "עיר"), ["1 עמוד |"]),  # with the separator before it
    (("הדוגמה", "עיר", None, "1", "עמוד"), ["1 עמוד"]),
    (("3", "מתוך", "1", "עמוד", "_______", "ז.ת"), ["3 מתוך 1 עמוד"]),  # beside a field's line
    (("בטופס", "2", "עמוד", "ראה"), []),  # running text: «ראה עמוד 2 בטופס»
    (("guide", "the", "of", "4", "page", "see"), []),
    (("2", "מתוך", "¤"), []),  # unreadable: kept
])
def test_what_reads_as_a_page_number(tokens, expected):
    line = _words(*tokens)
    assert _found(line, bands._page_numbers(line, True)) == expected


def _at(text, x, y, w=None):
    return (x, y, x + (w or 5.0 * len(text)), y + 14.0, text, 0, 0, 0)


def test_a_page_number_wrapped_onto_the_next_line_goes_whole():
    # «המוסד לביטוח לאומי … עמוד 1» then «מתוך 3» at the start (right) of the next right-to-left line (t8422.doc)
    flowed = [[_at("1", 90, 86, 8), _at("עמוד", 102, 86, 25), _at("לאומי", 368, 86), _at("לביטוח", 403, 86),
               _at("המוסד", 445, 86)],
              [_at("3", 469, 100, 8), _at("מתוך", 480, 100, 25)]]
    ((kind, parts),) = bands._marks(flowed, None, None, {0})
    assert kind == "page_number" and parts == [(0, 0, 1), (1, 0, 1)]
    assert bands._mark_text(flowed, kind, parts) == "עמוד 1 מתוך 3"
    framed = [[_at("1", 90, 86, 8), _at("עמוד", 102, 86, 25)], [_at("3", 95, 100, 8), _at("מתוך", 106, 100, 25)]]
    assert bands._marks(framed, None, None, {0})[0][1] == [(0, 0, 1), (1, 0, 1)]  # right under it, in a frame
    elsewhere = [[_at("1", 90, 86, 8), _at("עמוד", 102, 86, 25), _at("לאומי", 368, 86)],
                 [_at("3", 300, 100, 8), _at("מתוך", 311, 100, 25), _at("שורה", 400, 100)]]
    assert bands._marks(elsewhere, None, None, {0})[0][1] == [(0, 0, 1)]  # not «מתוך N» alone: left as it is


@pytest.mark.parametrize("tokens, outermost, expected", [
    (("1",), True, ["1"]),
    (("-", "3", "-"), True, ["- 3 -"]),
    (("1/3",), True, ["1/3"]),
    (("1",), False, []),  # deeper in the band: a section's number
    (("0",), True, []),
    (("2026",), True, []),  # a year
    (("3", "טלפון"), True, []),
])
def test_a_lone_number_only_on_the_outermost_line(tokens, outermost, expected):
    line = _words(*tokens)
    assert _found(line, bands._page_numbers(line, outermost)) == expected


@pytest.mark.parametrize("tokens, form_code, expected", [
    ((")", "04.2026", "(", "972", "/", "בל"), None, [") 04.2026 ( 972 / בל"]),  # «בל/ 972 (04.2026)»
    ((")", "10.2026", "(", "______", "/", "בל"), None, [") 10.2026 ( ______ / בל"]),  # its blank, in a template
    ((")", "06.2025", "(", "1503", "/", "ל", "ב"), None, [") 06.2025 ( 1503 / ל ב"]),  # the prefix in letters
    (("(", "06.09.2010", ")", "331", "/", "בל"), None, ["( 06.09.2010 ) 331 / בל"]),  # a whole date
    (("(", "01.2011", ")", "/620", "בל"), None, ["( 01.2011 ) /620 בל"]),
    ((")", "04.2023", "(.", "501", "/", "בל"), None, [") 04.2023 (. 501 / בל"]),
    ((")", "7842/7802", "/", "7801", "/(", "לבל", "נספח", ")", "04.2016", "(", "7111", "/", "בל"), None,
     [") 7842/7802 / 7801 /( לבל נספח ) 04.2016 ( 7111 / בל"]),  # with the appendix's codes
    (("972/לב", "(04.2020)"), None, ["972/לב (04.2020)"]),  # stored in visual order
    ((")", "04.2020", "(", "972", "/", "לב"), None, [") 04.2020 ( 972 / לב"]),
    (("בל/972(04.2020)",), None, ["בל/972(04.2020)"]),  # one word
    ((")04.2020(972/לב",), None, [")04.2020(972/לב"]),
    ((")", "04.20", "(", "972", "/", "בל"), None, [") 04.20 ( 972 / בל"]),  # a two-digit year
    (("(04.2020)",), None, []),
    ((")", "04.2026", "("), None, []),  # a date alone: unsure, kept
    (("עדכון", "04.2026"), None, []),
    (("972", "/", "בל"), None, []),  # a code without its date: kept
    (("972", "/", "בל"), "972", ["972 / בל"]),  # unless it is the source's known form number
    (("בל/972", "טופס"), "בל/972", ["בל/972 טופס"]),
    (("972",), "972", []),  # the number alone: kept
    (("+972-3-1234567", "טלפון"), "972", []),  # a phone number
    ((")", "04.2026", "(", "972", "/", "בל", "טופס", "זה", "מנוסח"), None, []),  # inside running text: kept
])
def test_what_reads_as_the_source_form_code(tokens, form_code, expected):
    line = _words(*tokens)
    assert _found(line, bands._form_codes(line, form_code)) == expected


def _hebrew_page() -> bytes:
    """A4 with a text layer: the name and «עמוד 1 מתוך 3» at the top, a code and "- 2 -" at the foot."""
    from bidi.algorithm import get_display

    from app.pdf.fallback import font_path

    doc = pymupdf.open()
    page = doc.new_page(width=595.3, height=841.9)
    page.insert_font(fontname="F1", fontfile=font_path())
    font = pymupdf.Font(fontfile=font_path())

    def write(text, right=None, left=None, y=0.0, size=11):
        vis = get_display(text, base_dir="R")
        x = left if left is not None else right - font.text_length(vis, size)
        page.insert_text((x, y), vis, fontname="F1", fontsize=size)

    write("עיריית הדוגמה", right=545, y=50, size=16)
    write("עמוד 1 מתוך 3", left=50, y=50, size=9)
    page.draw_line((50, 70), (545, 70), width=1)
    for k in range(20):
        write("שורה רגילה בגוף המכתב, מספר %d." % k, right=545, y=110 + 20 * k)
    write("בל/ 950 (03.2024)", right=545, y=800, size=8)
    write("- 2 -", left=290, y=820, size=8)
    out = doc.tobytes()
    doc.close()
    return out


def _ink(png: bytes, box: dict, y0: float, y1: float) -> float:
    """The share of dark pixels in a removed word's box, on the crop of the band y0..y1."""
    im = Image.open(io.BytesIO(png)).convert("L")
    top = (box["y"] - y0) / (y1 - y0) * im.height
    bottom = (box["y"] + box["h"] - y0) / (y1 - y0) * im.height
    area = im.crop((round(box["x"] * im.width), round(top), round((box["x"] + box["w"]) * im.width), round(bottom)))
    return sum(1 for v in area.getdata() if v < 128) / max(1, area.width * area.height)


def test_the_crops_leave_out_the_source_page_numbers_and_form_code():
    data = _hebrew_page()
    header, footer = {"y0": 0.0, "y1": 0.11}, {"y0": 0.93, "y1": 1.0}
    kept = bands.crop(data, "p.pdf", 1, header, footer, remove=False)
    assert kept["removed"] == [] and kept["warnings"] == []
    c = bands.crop(data, "p.pdf", 1, header, footer)
    got = sorted((x["band"], x["kind"]) for x in c["removed"])
    assert got == [("footer", "form_code"), ("footer", "page_number"), ("header", "page_number")]
    for x in c["removed"]:
        band = header if x["band"] == "header" else footer
        assert _ink(kept[x["band"]]["png"], x["box"], band["y0"], band["y1"]) > 0.03
        assert _ink(c[x["band"]]["png"], x["box"], band["y0"], band["y1"]) == 0  # gone, and only it
    code = next(x["text"] for x in c["removed"] if x["kind"] == "form_code")
    assert "950" in code and "03.2024" in code
    name = {"x": 0.75, "y": 0.04, "w": 0.2, "h": 0.025}
    assert _ink(c["header"]["png"], name, 0.0, 0.11) > 0.03  # the name stays
    assert c["warnings"] == ["band_blank: footer"]  # nothing else was in that footer
    meta = bands.band_of(c["header"]["png"])
    (slot,) = meta.pop("slots")  # where it was, for the new form's own (r2)
    assert meta == bands.band_of(kept["header"]["png"]) and "slots" not in bands.band_of(kept["header"]["png"])
    box = next(x["box"] for x in c["removed"] if x["band"] == "header")
    assert slot["kind"] == "page_number" and slot["x0"] == box["x"] and slot["y0"] == box["y"]
    assert slot["size"] * 595.3 == pytest.approx(9, abs=0.2)  # its type size, as a share of the page's width


def test_the_known_form_code_and_nothing_on_a_scan():
    data = _hebrew_page()
    c = bands.crop(data, "p.pdf", 1, footer={"y0": 0.93, "y1": 1.0}, form_code="950")
    assert any(x["kind"] == "form_code" for x in c["removed"])
    scan = as_scan(letterhead_pdf())  # «page 1 of 1» in its picture: a scan is cropped as it is
    s = bands.crop(scan, "scan.jpg", 1, footer={"y0": 0.9, "y1": 1.0})
    assert s["removed"] == []


def test_a_rotated_page_is_read_from_its_pixels_and_keeps_its_text():
    """Its text layer is in the unrotated page's coordinates: a number taken out by them could be
    another one. If unsure, keep it."""
    doc = pymupdf.open(stream=_hebrew_page(), filetype="pdf")
    doc[0].set_rotation(90)
    data = doc.tobytes()
    r = bands.analyze(data, "rot.pdf")
    assert r["page_size_pt"] == {"width": 841.9, "height": 595.3} and r["candidates"] == []
    c = bands.crop(data, "rot.pdf", 1, {"y0": 0.0, "y1": 0.2}, {"y0": 0.85, "y1": 1.0})
    assert c["removed"] == [] and "slots" not in bands.band_of(c["header"]["png"])


def test_a_band_with_nothing_left_says_so():
    data = (FIXTURES / "t972.pdf").read_bytes()  # its footer is only «בל/ 972 (04.2026)»
    r = bands.analyze(data, "t972.pdf")
    c = bands.crop(data, "t972.pdf", 1, footer=r["footer"])
    (code,) = c["removed"]
    assert code["kind"] == "form_code" and "972" in code["text"] and "04.2026" in code["text"]
    assert c["warnings"] == ["band_blank: footer"]
    assert bands.crop(data, "t972.pdf", 1, footer=r["footer"], remove=False)["warnings"] == []


def test_the_crop_endpoint_says_what_it_took_out(client):
    data = _hebrew_page()
    body = {"input_b64": b64(data), "filename": "p.pdf", "header": {"y0": 0, "y1": 0.11},
            "footer": {"y0": 0.93, "y1": 1.0}}
    r = client.post("/v1/bands/crop", json=body)
    assert r.status_code == 200, r.text
    removed = r.json()["removed"]
    assert len(removed) == 3 and set(removed[0]) == {"band", "kind", "text", "box"}
    assert set(removed[0]["box"]) == {"x", "y", "w", "h"}
    r = client.post("/v1/bands/crop", json={**body, "remove": False, "form_code": "950"})
    assert r.status_code == 200 and r.json()["removed"] == []


T972_TITLE = "בקשה להעלאה בדרגה"
T8003_TITLE = "הצהרה על קרבה משפחתית של עובד, מועמד לעבודה או מתנדב"


@pytest.mark.parametrize("title, out", [
    (T972_TITLE, True),
    ("  בקשה  להעלאה־בדרגה ", True),  # spacing and a maqaf aside
    ('"בקשה להעלאה בדרגה".', True),  # quotes and punctuation aside
    ("בקשה להעלאה בדרגה ז", True),  # 0.9 alike
    ("בקשה להעלאה", False),  # a part of the line: unsure, kept
    ("בקשה לגמלת נכות", False),
    (None, False),
    ("", False),
])
def test_the_known_title_comes_out_and_nothing_takes_its_place(title, out):
    data = (FIXTURES / "t972.pdf").read_bytes()
    band = {"y0": 0.0, "y1": 0.1521}
    kept = bands.crop(data, "t972.pdf", 1, header=band, remove=False)
    c = bands.crop(data, "t972.pdf", 1, header=band, title=title)
    titles = [x for x in c["removed"] if x["kind"] == "title"]
    if not out:
        assert titles == [] and c["header"]["png"] == kept["header"]["png"]
        return
    (x,) = titles
    assert x["band"] == "header" and x["text"] == T972_TITLE
    assert x["box"]["x"] == pytest.approx(0.625, abs=0.01) and x["box"]["y"] == pytest.approx(0.124, abs=0.005)
    assert _ink(kept["header"]["png"], x["box"], 0.0, 0.1521) > 0.03
    assert _ink(c["header"]["png"], x["box"], 0.0, 0.1521) == 0
    assert "slots" not in bands.band_of(c["header"]["png"])  # nothing of ours goes there


def test_a_title_on_two_lines():
    data = (FIXTURES / "t8003.pdf").read_bytes()
    r = bands.analyze(data, "t8003.pdf")
    c = bands.crop(data, "t8003.pdf", 1, header=r["header"], title=T8003_TITLE)
    (x,) = [x for x in c["removed"] if x["kind"] == "title"]
    assert bands._norm_title(x["text"]) == bands._norm_title(T8003_TITLE)
    assert x["box"]["h"] > 0.025  # both lines
    assert bands.crop(data, "t8003.pdf", 1, header=r["header"], title="הצהרה על קרבה")["removed"] == []  # a part


def test_the_crop_endpoint_takes_the_title(client):
    data = (FIXTURES / "t972.pdf").read_bytes()
    r = client.post("/v1/bands/crop", json={"input_b64": b64(data), "filename": "t972.pdf",
                                            "header": {"y0": 0, "y1": 0.1521}, "title": T972_TITLE})
    assert r.status_code == 200, r.text
    assert [x["kind"] for x in r.json()["removed"]] == ["title"]


def _in_band(box: dict, band: dict) -> bool:
    """The rule a client uses to show a candidate for a band: a quarter of its height inside."""
    return min(band["y1"], box["y"] + box["h"]) - max(band["y0"], box["y"]) >= 0.25 * box["h"]


def _same_as_crop(data: bytes, name: str, r: dict, **kw) -> None:
    for band_name in ("header", "footer"):
        band = r[band_name]
        if not band:
            continue
        band = {"y0": band["y0"], "y1": band["y1"]}
        crop = bands.crop(data, name, 1, **{band_name: band}, **kw)
        want = sorted((x["kind"], x["text"], tuple(x["box"].values())) for x in crop["removed"])
        got = sorted((c["kind"], c["text"], tuple(c["page_box"].values())) for c in r["candidates"]
                     if _in_band(c["page_box"], band))
        assert got == want, band_name


def test_analyze_lists_what_a_crop_would_take_out():
    doc = pymupdf.open(stream=_hebrew_page(), filetype="pdf")
    doc[0].insert_text((300, 400), "7", fontsize=11)  # a lone number inside the page: a section's, not a page number
    data = doc.tobytes()
    r = bands.analyze(data, "p.pdf")
    got = [(c["kind"], c["text"]) for c in r["candidates"]]
    assert ("page_number", "עמוד 1 מתוך 3") in got and ("page_number", "- 2 -") in got
    assert any(kind == "form_code" and "950" in text and "03.2024" in text for kind, text in got)
    assert all(text != "7" for _kind, text in got) and len(got) == 3
    for c in r["candidates"]:
        assert set(c) == {"kind", "text", "page_box"} and set(c["page_box"]) == {"x", "y", "w", "h"}
    r["header"], r["footer"] = {"y0": 0.0, "y1": 0.11}, {"y0": 0.93, "y1": 1.0}
    _same_as_crop(data, "p.pdf", r)


def test_candidates_take_the_known_title_and_code_like_the_crop():
    data = (FIXTURES / "t972.pdf").read_bytes()
    r = bands.analyze(data, "t972.pdf", title=T972_TITLE, form_code="972")
    assert [(c["kind"], c["text"]) for c in r["candidates"]] == [("title", T972_TITLE),
                                                                  ("form_code", "בל / 972 ( 04.2026 )")]
    _same_as_crop(data, "t972.pdf", r, title=T972_TITLE, form_code="972")
    assert [c["kind"] for c in bands.analyze(data, "t972.pdf")["candidates"]] == ["form_code"]  # no title, no guess
    r = bands.analyze((FIXTURES / "t8003.pdf").read_bytes(), "t8003.pdf", title=T8003_TITLE)
    (title,) = [c for c in r["candidates"] if c["kind"] == "title"]
    assert title["page_box"]["h"] > 0.025  # both its lines, one entry


def test_no_candidates_on_a_scan_or_a_banner():
    assert bands.analyze(as_scan(letterhead_pdf()), "scan.jpg")["candidates"] == []
    assert bands.analyze(banner_png(), "b.png")["candidates"] == []


def test_the_analyze_endpoint_lists_candidates(client):
    data = (FIXTURES / "t972.pdf").read_bytes()
    r = client.post("/v1/bands/analyze", json={"input_b64": b64(data), "filename": "t972.pdf", "title": T972_TITLE,
                                               "form_code": "972"})
    assert r.status_code == 200, r.text
    assert [c["kind"] for c in r.json()["candidates"]] == ["title", "form_code"]


# ------------------------------------------------------------------ where a letterhead ends


def _emblem_page(table: bool = False) -> bytes:
    """An emblem with the name and a line under it, spaced alike, then a full-width line (or a
    table's top border) and the body right under it."""
    from bidi.algorithm import get_display

    from app.pdf.fallback import font_path

    doc = pymupdf.open()
    page = doc.new_page(width=595.3, height=841.9)
    page.insert_font(fontname="F1", fontfile=font_path())
    font = pymupdf.Font(fontfile=font_path())

    def write(text, y, size=11):
        vis = get_display(text, base_dir="R")
        page.insert_text((545 - font.text_length(vis, size), y), vis, fontname="F1", fontsize=size)

    page.insert_image(pymupdf.Rect(510, 40, 545, 70), stream=_logo_png())
    write("הביטוח הלאומי", 87, size=13)
    write("מינהל משאבי אנוש", 105, size=10.5)
    if table:
        page.draw_rect(pymupdf.Rect(50, 115, 545, 190), width=1)
        for x in (200, 380):
            page.draw_line((x, 115), (x, 190), width=1)
    else:
        page.draw_line((50, 115), (545, 115), width=1)
    for k in range(25):
        write("שורה בגוף הטופס, מספר %d, ועוד כמה מילים." % k, 127 + 18 * k)
    out = doc.tobytes()
    doc.close()
    return out


def test_a_letterhead_line_closes_the_header():
    r = bands.analyze(_emblem_page(), "e.pdf")
    assert 115 / 841.9 < r["header"]["y1"] < 119 / 841.9  # under the line, not under the emblem


def test_a_tables_top_border_does_not():
    r = bands.analyze(_emblem_page(table=True), "e.pdf")
    assert r["header"] is None or r["header"]["y1"] < 115 / 841.9


def test_a_box_edge_at_the_top_is_not_a_line_of_its_own():
    r = bands.analyze((FIXTURES / "t972.pdf").read_bytes(), "t972.pdf")  # the scan box's top edge first
    assert r["header"] is not None and 0.145 < r["header"]["y1"] < 0.16  # under the box and the emblem


# ------------------------------------------------------------------ R2: header_image / footer_image


SPEC = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text("utf-8"))
SPEC["form_code"] = "950"
SPEC["version_label"] = "10.2026"


def _crops():
    data = letterhead_pdf()
    r = bands.analyze(data, "lh.pdf")
    c = bands.crop(data, "lh.pdf", 1, r["header"], r["footer"], remove=False)  # «page 1 of 1» stays
    return c["header"]["png"], c["footer"]["png"]


def _build(spec_settings: dict, header=None, footer=None, spec=None):
    spec = copy.deepcopy(spec or SPEC)
    assets = {}
    spec["template"] = dict(spec_settings)
    if header is not None:
        spec["template"]["header_image"] = "studio_asset:h"
        assets["studio_asset:h"] = {"data": header, "alt_he": "כותרת העירייה"}
    if footer is not None:
        spec["template"]["footer_image"] = "studio_asset:f"
        assets["studio_asset:f"] = {"data": footer}
    docx, warnings = r2.build_docx(spec, assets=assets)
    z = zipfile.ZipFile(io.BytesIO(docx))
    return docx, warnings, z


def _part(z, prefix: str):
    name = next(n for n in z.namelist() if n.startswith(prefix) and n.endswith(".xml"))
    return etree.fromstring(z.read(name))


def _text(el) -> str:
    return "".join(t.text or "" for t in el.iter(qn("w:t")))


def _sect(z):
    return etree.fromstring(z.read("word/document.xml")).find(f"{qn('w:body')}/{qn('w:sectPr')}")


def test_a_page_band_header_spans_the_page_where_it_was_and_replaces_the_built_one():
    header, _f = _crops()
    _d, warnings, z = _build({}, header=header)
    assert warnings == []
    hdr = _part(z, "word/header")
    (drawing,) = list(hdr.iter(qn("wp:inline")))
    extent = drawing.find(qn("wp:extent"))
    assert int(extent.get("cx")) == Cm(21.0)
    im = Image.open(io.BytesIO(header))
    assert int(extent.get("cy")) == pytest.approx(Cm(21.0 * im.height / im.width), rel=0.002)
    ind = next(hdr.iter(qn("w:ind")))
    assert int(ind.get(qn("w:left"))) == int(ind.get(qn("w:right"))) == -Cm(1.5).twips  # the page's width
    assert drawing.find(qn("wp:docPr")).get("descr") == "כותרת העירייה"
    mar = _sect(z).find(qn("w:pgMar"))
    assert int(mar.get(qn("w:header"))) == 0  # a top band: from the page's edge, as on its page
    height_cm = 21.0 * im.height / im.width
    assert int(mar.get(qn("w:top"))) == pytest.approx((height_cm + r2.BAND_GAP_CM) / 2.54 * 1440, abs=2)
    body = _text(etree.fromstring(z.read("word/document.xml")))
    assert "חותמת קבלה" not in body and "(סריקה)" not in body and "הביטוח הלאומי" not in body
    assert SPEC["title"] in body  # the form's own title stays
    footer = _text(_part(z, "word/footer"))
    assert r2.GENDER_NOTE in footer  # no footer_image: the built footer as before


def test_a_page_band_footer_keeps_the_numbers_line_above_it():
    _h, footer = _crops()
    _d, warnings, z = _build({"page_numbers": True, "footer_note": "מוקד 6050*", "gender_note": r2.GENDER_NOTE},
                             footer=footer)
    ftr = _part(z, "word/footer")
    assert r2.GENDER_NOTE not in _text(ftr) and "6050" not in _text(ftr)  # the built footer text is not drawn
    (table,) = ftr.findall(qn("w:tbl"))
    assert _text(table) == "בל/ 950 (10.2026)עמוד 1 מתוך 1"
    assert [f.get(qn("w:instr")).strip() for f in ftr.iter(qn("w:fldSimple"))] == ["PAGE", "NUMPAGES"]
    paras = ftr.findall(qn("w:p"))
    assert paras[-1].find(f".//{qn('wp:inline')}") is not None  # the picture is the footer's last line
    assert list(ftr).index(table) < list(ftr).index(paras[-1])
    mar = _sect(z).find(qn("w:pgMar"))
    assert int(mar.get(qn("w:footer"))) == 0
    _d, _w, z = _build({}, footer=footer)  # the form number alone, then the picture
    ftr = _part(z, "word/footer")
    assert [_text(p) for p in ftr.findall(qn("w:p"))] == ["בל/ 950 (10.2026)", ""]
    _d, _w, z = _build({"form_number": False}, footer=footer)  # nothing but the picture
    assert len(_part(z, "word/footer").findall(qn("w:p"))) == 1


def _slotted(**kw):
    """The Hebrew page's bands, its numbers taken out: «עמוד 1 מתוך 3» at the header's top left,
    «בל/ 950 (03.2024)» at the footer's right and «- 2 -» under it."""
    c = bands.crop(_hebrew_page(), "p.pdf", 1, {"y0": 0.0, "y1": 0.11}, {"y0": 0.93, "y1": 1.0}, **kw)
    return c["header"]["png"], c["footer"]["png"], c["removed"]


def _pgmar(z):
    return {k: int(v) for k, v in ((etree.QName(a).localname, v) for a, v in _sect(z).find(qn("w:pgMar")).items())}


def test_our_numbers_print_where_the_sources_were():
    header, footer, removed = _slotted()
    _d, warnings, z = _build({"page_numbers": True}, header=header, footer=footer)
    assert warnings == []
    hdr, ftr = _part(z, "word/header"), _part(z, "word/footer")
    # the pictures float behind, where they were; our numbers are lines of the header and footer
    for part, top_cm in ((hdr, 0.0), (ftr, 0.93 * 29.7)):
        (anchor,) = list(part.iter(qn("wp:anchor")))
        assert anchor.get("behindDoc") == "1" and anchor.find(qn("wp:wrapNone")) is not None
        assert not list(part.iter(qn("wp:inline")))
        off = int(anchor.find(f"{qn('wp:positionV')}/{qn('wp:posOffset')}").text)
        assert off == pytest.approx(Cm(top_cm), abs=Cm(0.02))
    assert [f.get(qn("w:instr")).strip() for f in hdr.iter(qn("w:fldSimple"))] == ["PAGE", "NUMPAGES"]
    assert _text(hdr).startswith("עמוד ") and not list(ftr.iter(qn("w:fldSimple")))
    assert _text(ftr) == "בל/ 950 (10.2026)" and not ftr.findall(qn("w:tbl"))  # ours, not the source's 03.2024
    page_box = next(x["box"] for x in removed if x["band"] == "header")
    code_box = next(x["box"] for x in removed if x["kind"] == "form_code")
    mar = _pgmar(z)
    # the header's first line at the top of the source's page number; the footer's last line at the code's foot
    assert mar["header"] == pytest.approx(Cm(page_box["y"] * 29.7).twips, abs=12)
    assert mar["footer"] == pytest.approx(Cm((1 - code_box["y"] - code_box["h"]) * 29.7).twips, abs=12)
    hp = hdr.findall(qn("w:p"))[0]
    assert hp.find(f"{qn('w:pPr')}/{qn('w:jc')}").get(qn("w:val")) == "right"  # at the left, in an RTL line
    ind = hp.find(f"{qn('w:pPr')}/{qn('w:ind')}")
    assert int(ind.get(qn("w:left"))) == int(ind.get(qn("w:right"))) == \
        pytest.approx(Cm(page_box["x"] * 21.0 - 1.5).twips, abs=12)
    # the body is where it would be anyway
    assert mar["top"] == pytest.approx(Cm(0.11 * 29.7 + r2.BAND_GAP_CM).twips, abs=30)


def test_a_number_the_new_form_does_not_print_leaves_its_place_empty():
    header, footer, _removed = _slotted()
    _d, _w, z = _build({"page_numbers": False, "form_number": False}, header=header, footer=footer)
    for prefix in ("word/header", "word/footer"):
        part = _part(z, prefix)
        assert list(part.iter(qn("wp:inline"))) and not list(part.iter(qn("wp:anchor")))  # as without slots
        assert _text(part) == ""


def test_without_a_slot_ours_go_where_they_always_go():
    header, footer, _removed = _slotted(remove=False)
    _d, _w, z = _build({"page_numbers": True}, header=header, footer=footer)
    ftr = _part(z, "word/footer")
    (table,) = ftr.findall(qn("w:tbl"))  # the numbers line above the picture, as before
    assert _text(table) == "בל/ 950 (10.2026)עמוד 1 מתוך 1"
    # a code's place and no page number's: the page numbers on their line above the band, as always
    code_only = bands.crop(_hebrew_page(), "p.pdf", 1, footer={"y0": 0.93, "y1": 0.965})["footer"]["png"]
    _d, _w, z = _build({"page_numbers": True}, footer=code_only)
    ftr = _part(z, "word/footer")
    assert [_text(p) for p in ftr.findall(qn("w:p"))] == ["עמוד 1 מתוך 1", "בל/ 950 (10.2026)"]
    assert not ftr.findall(qn("w:tbl"))
    first = ftr.findall(qn("w:p"))[0]
    assert first.find(f"{qn('w:pPr')}/{qn('w:jc')}").get(qn("w:val")) == "right"  # at the left, as on its line
    assert _pgmar(z)["bottom"] == pytest.approx(Cm(0.07 * 29.7 + r2.NUMBERS_LINE_CM + r2.BAND_GAP_CM).twips, abs=30)


def test_one_line_holds_one_of_ours():
    doc = pymupdf.open(stream=_hebrew_page(), filetype="pdf")
    doc[0].insert_text((60, 800), "Page 1 of 1", fontsize=8)  # on the code's line, and «- 2 -» under it
    c = bands.crop(doc.tobytes(), "p.pdf", 1, footer={"y0": 0.93, "y1": 1.0})
    assert sorted(x["kind"] for x in c["removed"]) == ["form_code", "page_number", "page_number"]
    _d, _w, z = _build({"page_numbers": True}, footer=c["footer"]["png"])
    ftr = _part(z, "word/footer")
    # the code in its place, the page numbers in «- 2 -»'s, under it
    assert [_text(p) for p in ftr.findall(qn("w:p"))] == ["בל/ 950 (10.2026)", "עמוד 1 מתוך 1"]


@needs_soffice
def test_our_numbers_land_on_the_removed_boxes():
    header, footer, removed = _slotted()
    spec = copy.deepcopy(SPEC)
    spec["template"] = {"page_numbers": True, "header_image": "a:h", "footer_image": "a:f"}
    res = r2.generate(spec, assets={"a:h": {"data": header}, "a:f": {"data": footer}}, previews=False)
    assert res["warnings"] == []
    page = pymupdf.open(stream=res["_pdf"], filetype="pdf")[0]
    W, H = page.rect.width, page.rect.height
    words = page.get_text("words")

    def span(pred):
        ws = [w for w in words if pred(w)]
        return min(w[0] for w in ws) / W, min(w[1] for w in ws) / H, max(w[2] for w in ws) / W, max(w[3] for w in ws) / H

    box = next(x["box"] for x in removed if x["band"] == "header")
    x0, y0, _x1, y1 = span(lambda w: w[3] / H < 0.1)  # «עמוד 1 מתוך N», at the source's top left
    assert x0 == pytest.approx(box["x"], abs=0.003) and y0 == pytest.approx(box["y"], abs=0.004)
    box = next(x["box"] for x in removed if x["kind"] == "form_code")
    _x0, y0, x1, _y1 = span(lambda w: abs((w[1] + w[3]) / 2 / H - (box["y"] + box["h"] / 2)) < 0.006)
    assert x1 == pytest.approx(box["x"] + box["w"], abs=0.003) and y0 == pytest.approx(box["y"], abs=0.004)


def test_a_banner_sits_at_the_text_width():
    _d, _w, z = _build({}, header=banner_png())
    extent = next(_part(z, "word/header").iter(qn("wp:extent")))
    assert int(extent.get("cx")) == Cm(18.0)
    assert _part(z, "word/header").find(f".//{qn('w:ind')}") is None
    assert int(_sect(z).find(qn("w:pgMar")).get(qn("w:header"))) == round(r2.BANNER_DISTANCE_CM / 2.54 * 1440)


def test_a_tall_picture_is_capped():
    tall = banner_png(800, 1400)  # a page-shaped picture as a header
    _d, _w, z = _build({}, header=tall)
    extent = next(_part(z, "word/header").iter(qn("wp:extent")))
    assert int(extent.get("cy")) == pytest.approx(Cm(0.40 * 29.7), rel=0.002)
    _d, _w, z = _build({}, footer=tall)
    extent = next(_part(z, "word/footer").iter(qn("wp:extent")))
    assert int(extent.get("cy")) == pytest.approx(Cm(0.30 * 29.7), rel=0.002)


def test_an_unknown_picture_draws_the_built_header_with_a_warning():
    plain, _w, _z = _build({})
    spec = copy.deepcopy(SPEC)
    spec["template"] = {"header_image": "studio_asset:missing", "footer_image": "studio_asset:missing2"}
    docx, warnings = r2.build_docx(spec, assets={})
    assert _digest(docx) == _digest(plain)
    assert warnings == ["template_setting_unknown: header_image='studio_asset:missing'",
                        "template_setting_unknown: footer_image='studio_asset:missing2'"]
    docx, warnings = r2.build_docx(spec, assets={"studio_asset:missing": {"data": b"not a picture"}})
    assert _digest(docx) == _digest(plain) and warnings[0].startswith("template_setting_unknown: header_image")


def test_the_style_settings_still_apply_with_pictures():
    header, footer = _crops()
    _d, _w, z = _build({"accent": "#1d4ed8", "numbering": "plain", "header_layout": "split"}, header, footer)
    root = etree.fromstring(z.read("word/document.xml"))
    assert "DBE3F9" in {s.get(qn("w:fill")) for s in root.iter(qn("w:shd"))}
    assert "1." in [_text(r) for r in root.iter(qn("w:r"))]


def test_a_customer_word_template_ignores_the_pictures():
    from test_template import SPEC as TSPEC, make_template

    template = make_template()
    plain, _w = r2.build_docx(copy.deepcopy(TSPEC), template=template)
    spec = copy.deepcopy(TSPEC)
    spec["template"] = {"header_image": "studio_asset:h"}
    docx, _w = r2.build_docx(spec, template=template, assets={"studio_asset:h": {"data": banner_png()}})
    assert _digest(docx) == _digest(plain)


def _digest(docx: bytes) -> str:
    z = zipfile.ZipFile(io.BytesIO(docx))
    h = hashlib.sha256()
    for n in sorted(z.namelist()):
        h.update(n.encode() + b"\0" + z.read(n))
    return h.hexdigest()


def test_without_pictures_the_form_is_the_one_of_0_5_3_3():
    from test_r2_options import GOLDEN_SPEC_0_5_3_2  # 0.5.3.3 draws what 0.5.3.2 drew without its settings
    from test_generate import SPEC as GSPEC

    docx, _w = r2.build_docx(copy.deepcopy(GSPEC))
    assert _digest(docx) == GOLDEN_SPEC_0_5_3_2


@needs_soffice
def test_the_preview_parts_are_the_bands_on_every_page():
    header, footer = _crops()
    spec = copy.deepcopy(SPEC)
    spec["template"] = {"header_image": "studio_asset:h", "footer_image": "studio_asset:f", "page_numbers": True}
    res = r2.generate(spec, None, {"studio_asset:h": {"data": header}, "studio_asset:f": {"data": footer}})
    assert res["page_count"] >= 2 and res["tagged"] and res["warnings"] == []
    for page in range(1, res["page_count"] + 1):
        hdr = [p["box"] for p in res["parts"] if p["page"] == page and p["kind"] == "header"]
        ftr = [p["box"] for p in res["parts"] if p["page"] == page and p["kind"] == "footer"]
        assert len(hdr) == 1 and len(ftr) == 1
        assert hdr[0]["y"] == 0.0 and hdr[0]["x"] == 0.0 and hdr[0]["w"] == 1.0
        assert ftr[0]["y"] + ftr[0]["h"] == pytest.approx(1.0, abs=0.002)
    body = [p["box"] for p in res["parts"] if p["page"] == 1 and p["kind"] == "body"]
    assert body[0]["y"] >= res["parts"][0]["box"]["h"]  # the body starts under the header band
    d = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    assert len(d[1].get_images()) >= 2  # both bands on page 2 too
    text = d[0].get_text()
    assert "Example Municipality" not in text  # a picture of the header, not its text


@needs_soffice
def test_a_word_letterhead_is_read_through_libreoffice():
    from docx import Document

    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.top_margin, s.header_distance = Cm(4.0), Cm(1.0)
    s.header.paragraphs[0].add_run().add_picture(io.BytesIO(_logo_png()), width=Cm(2.0))
    s.header.add_paragraph("עיריית הדוגמה – אגף החינוך")
    s.footer.paragraphs[0].text = "רחוב הרצל 1, עיר הדוגמה | עמוד 1"
    for k in range(10):
        d.add_paragraph("שורה רגילה של מכתב, מספר %d." % k)
    buf = io.BytesIO()
    d.save(buf)
    r = bands.analyze(buf.getvalue(), "letter.docx")
    assert r["format"] == "docx" and r["header"] and r["footer"]
    assert r["header"]["y1"] < 4.0 / 29.7 and r["footer"]["y0"] > 0.9
    assert any(c["kind"] == "page_number" and c["page_box"]["y"] > 0.9 for c in r["candidates"])  # «עמוד 1»
