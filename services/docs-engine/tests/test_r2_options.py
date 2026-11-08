"""Quick-builder template settings (0.5.3.3): every one optional; missing, or
set to its default, the form is byte for byte what 0.5.3.2 drew."""

import copy
import hashlib
import io
import json
import zipfile

import pytest
from docx.shared import Cm
from lxml import etree

from app.docx.package import qn
from app.generate import r2
from conftest import FIXTURES, fixture_bytes, needs_soffice
from test_generate import SPEC
from test_template import SPEC as TSPEC
from test_template import make_template

DEFAULTS = {"header_layout": "classic", "logo_size": "medium", "page_numbers": False, "accent": "gray",
            "font": "arial", "numbering": "badge", "section_boxes": True, "applicant_signature": True,
            "form_number": True}


def _digest(docx: bytes) -> str:
    z = zipfile.ZipFile(io.BytesIO(docx))
    h = hashlib.sha256()
    for n in sorted(z.namelist()):
        h.update(n.encode() + b"\0" + z.read(n))
    return h.hexdigest()


def _signed() -> dict:
    spec = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text("utf-8"))
    spec["sections"][2]["signer"] = "ממונה ישיר"
    spec["sections"][3]["signer"] = "מנהל אגף"
    spec["form_code"] = "950"
    return spec


def _with(spec: dict, **settings) -> dict:
    spec = copy.deepcopy(spec)
    spec["template"] = {**(spec.get("template") or {}), **settings}
    return spec


def _doc(spec: dict, template: bytes | None = None):
    docx, warnings = r2.build_docx(copy.deepcopy(spec), template=template)
    z = zipfile.ZipFile(io.BytesIO(docx))
    return docx, warnings, etree.fromstring(z.read("word/document.xml")), z


def _footer(z) -> etree._Element:
    name = next(n for n in z.namelist() if n.startswith("word/footer"))
    return etree.fromstring(z.read(name))


def _text(el) -> str:
    return "".join(t.text or "" for t in el.iter(qn("w:t")))


# ------------------------------------------------------------------ the hard rule


@pytest.mark.parametrize("spec", [SPEC, _signed()], ids=["SPEC", "signed"])
def test_explicit_defaults_draw_exactly_what_missing_settings_draw(spec):
    absent, _w, _r, _z = _doc(spec)
    explicit, warnings, _r, _z = _doc(_with(spec, **DEFAULTS))
    assert _digest(explicit) == _digest(absent) and warnings == []


def test_explicit_defaults_in_a_customer_template_change_nothing():
    template = make_template()
    absent, _w, _r, _z = _doc(TSPEC, template)
    explicit, _w, _r, _z = _doc(_with(TSPEC, **DEFAULTS), template)
    assert _digest(explicit) == _digest(absent)


def test_without_settings_the_form_is_the_one_of_0_5_3_2():
    """GOLDEN_0_5_3_1 (test_template.py) pins our page to 0.5.3.1 but for the
    declaration's word and the signer row; this pins it to 0.5.3.2."""
    docx, _w, _r, _z = _doc(SPEC)
    assert _digest(docx) == GOLDEN_SPEC_0_5_3_2


GOLDEN_SPEC_0_5_3_2 = "df7d038ba2bf9af24b7266969e377e3b131279c18d8d368d7a775b1646de1019"


@pytest.mark.parametrize("key, value", [("header_layout", "diagonal"), ("logo_size", "huge"), ("accent", "#123456"),
                                        ("font", "david"), ("numbering", "roman"), ("page_numbers", "yes"),
                                        ("section_boxes", 1)])
def test_an_unknown_value_is_today_with_a_warning(key, value):
    absent, _w, _r, _z = _doc(SPEC)
    docx, warnings, _r, _z = _doc(_with(SPEC, **{key: value}))
    assert _digest(docx) == _digest(absent)
    assert warnings == [f"template_setting_unknown: {key}={value!r}"]


# ------------------------------------------------------------------ each setting


def _header_table(root):
    return root.find(qn("w:body")).find(qn("w:tbl"))


def test_header_layout_centered():
    _d, _w, root, _z = _doc(_with(SPEC, header_layout="centered"))
    t = _header_table(root)
    cells = t.find(qn("w:tr")).findall(qn("w:tc"))
    assert len(cells) == 3  # stamp | logo, name and lines | scanning box
    middle = cells[1]
    assert middle.find(f".//{qn('w:drawing')}") is not None and "הביטוח הלאומי" in _text(middle)
    assert all(p.find(f"{qn('w:pPr')}/{qn('w:jc')}").get(qn("w:val")) == "center" for p in middle.findall(qn("w:p")))
    assert "חותמת קבלה" in _text(cells[0]) and "(סריקה)" in _text(cells[2])
    bottom = t.find(f"{qn('w:tblPr')}/{qn('w:tblBorders')}/{qn('w:bottom')}")
    assert bottom.get(qn("w:val")) == "single"  # a line under the header
    _d, _w, root, _z = _doc(_with(SPEC, header_layout="centered", receipt_stamp=False, scan_box=False))
    assert len(_header_table(root).find(qn("w:tr")).findall(qn("w:tc"))) == 1


def test_header_layout_split():
    _d, _w, root, _z = _doc(_with(SPEC, header_layout="split"))
    tables = root.find(qn("w:body")).findall(qn("w:tbl"))
    name_cell, logo_cell = tables[0].find(qn("w:tr")).findall(qn("w:tc"))
    assert "הביטוח הלאומי" in _text(name_cell) and name_cell.find(f".//{qn('w:drawing')}") is None
    assert logo_cell.find(f".//{qn('w:drawing')}") is not None
    # the logo at the visual left of a right-to-left paragraph: jc "right" (the end)
    assert logo_cell.find(f".//{qn('w:jc')}").get(qn("w:val")) == "right"
    assert "חותמת קבלה" in _text(tables[1]) and "(סריקה)" in _text(tables[1])  # the boxes' band below
    _d, _w, root, _z = _doc(_with(SPEC, header_layout="split", receipt_stamp=False, scan_box=False))
    tables = root.find(qn("w:body")).findall(qn("w:tbl"))
    assert "חותמת קבלה" not in "".join(_text(t) for t in tables)


@pytest.mark.parametrize("size, cm", [("small", 1.4), ("s", 1.4), ("medium", 1.9), ("large", 2.5), ("l", 2.5)])
def test_logo_size(size, cm):
    _d, _w, root, _z = _doc(_with(SPEC, logo_size=size))
    extent = root.find(f".//{qn('wp:extent')}")
    assert int(extent.get("cx")) == Cm(cm)


def test_page_numbers_are_fields_on_the_form_codes_line():
    _d, _w, _r, z = _doc(_with(SPEC, page_numbers=True))
    footer = _footer(z)
    instr = [f.get(qn("w:instr")).strip() for f in footer.iter(qn("w:fldSimple"))]
    assert instr == ["PAGE", "NUMPAGES"]
    (t,) = footer.findall(qn("w:tbl"))
    code_cell, page_cell = t.find(qn("w:tr")).findall(qn("w:tc"))
    assert _text(code_cell) == "בל/ 950 (10.2026)"
    assert _text(page_cell) == "עמוד 1 מתוך 1"
    paras = [p for p in footer.findall(qn("w:p"))]
    assert _text(paras[0]) == r2.GENDER_NOTE and _text(paras[-1]) == ""  # the note above; a 1 pt closing paragraph
    assert len(paras) == 2  # the form code is not printed twice


@pytest.mark.parametrize("accent, fill, ink", [("#1d4ed8", "DBE3F9", "1D4ED8"), ("0F766E", "D9E9E8", "0F766E"),
                                               ("#64748b", "E6E9EC", "64748B"), ("mist", "E6E9EC", "64748B"),
                                               ("#94a3b8", "EEF0F4", "475569"), ("blue", "DBE3F9", "1D4ED8")])
def test_accent_colours_the_bars_the_badges_and_the_title(accent, fill, ink):
    _d, _w, root, _z = _doc(_with(SPEC, accent=accent))
    fills = {s.get(qn("w:fill")) for s in root.iter(qn("w:shd"))}
    assert fill in fills and r2.GRAY not in fills
    badge = next(r for r in root.iter(qn("w:r")) if _text(r) == r2.BADGES[1])
    assert badge.find(f"{qn('w:rPr')}/{qn('w:color')}").get(qn("w:val")) == ink
    title = next(r for r in root.iter(qn("w:r")) if _text(r) == SPEC["title"])
    assert title.find(f"{qn('w:rPr')}/{qn('w:color')}").get(qn("w:val")) == ink


def test_every_accent_reads_on_paper():
    def lum(h):
        c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

    def contrast(a, b):
        la, lb = sorted((lum(a), lum(b)), reverse=True)
        return (la + 0.05) / (lb + 0.05)

    for fill, ink in r2.ACCENTS.values():
        assert contrast("000000", fill) >= 12  # black bar text
        assert contrast(ink or "000000", "FFFFFF") >= 4.5  # title, badges, lines


def test_font_times():
    _d, _w, root, z = _doc(_with(SPEC, font="times"))
    styles = etree.fromstring(z.read("word/styles.xml"))
    normal = next(s for s in styles.findall(qn("w:style")) if s.get(qn("w:styleId")) == "Normal")
    assert normal.find(f"{qn('w:rPr')}/{qn('w:rFonts')}").get(qn("w:cs")) == "Times New Roman"
    fonts = {rf.get(qn("w:cs")) for rf in root.iter(qn("w:rFonts"))}
    assert fonts == {"Times New Roman", r2.SYMBOL_FONT, r2.BADGE_FONT}  # □ in Arial, ❶ in Segoe UI Symbol


def test_plain_numbering():
    _d, _w, root, _z = _doc(_with(SPEC, numbering="plain"))
    texts = [_text(r) for r in root.iter(qn("w:r"))]
    assert "1." in texts and "2." in texts and not any(t in r2.BADGES.values() for t in texts)


def test_open_sections():
    _d, _w, root, _z = _doc(_with(SPEC, section_boxes=False))
    body = root.find(qn("w:body"))
    row = next(t for t in body.findall(qn("w:tbl")) if "שם משפחה" in _text(t))
    borders = row.find(f"{qn('w:tblPr')}/{qn('w:tblBorders')}")
    assert all(b.get(qn("w:val")) == "nil" for b in borders)
    cells = row.find(qn("w:tr")).findall(qn("w:tc"))
    lines = [c.find(f"{qn('w:tcPr')}/{qn('w:tcBorders')}/{qn('w:bottom')}") for c in cells]
    assert lines[0] is not None and lines[0].get(qn("w:val")) == "single"  # a text field: a line to write on
    assert lines[2] is None  # the ID number keeps its own boxes


def test_no_applicant_signature_keeps_the_approvals():
    _d, _w, root, _z = _doc(_with(_signed(), applicant_signature=False))
    text = _text(root)
    assert "הצהרה:" in text and "ממונה ישיר" in text and "מנהל אגף" in text
    assert "המבקש" not in text


def test_form_number():
    _d, _w, _r, z = _doc(_with(SPEC, form_number=False))
    assert "950" not in _text(_footer(z)) and "10.2026" not in _text(_footer(z))
    _d, _w, _r, z = _doc(_with(SPEC, form_number=True))  # today's: the spec's code and version
    assert "בל/ 950 (10.2026)" in _text(_footer(z))


def test_in_a_customer_template_only_the_body_settings_apply():
    template = make_template()
    base, _w, _r, _z = _doc(TSPEC, template)
    docx, warnings, root, z = _doc(_with(TSPEC, accent="#9f1239", numbering="plain", header_layout="split",
                                         font="times", page_numbers=True), template)
    fills = {s.get(qn("w:fill")) for s in root.iter(qn("w:shd"))}
    assert "F0D9DF" in fills and "1." in [_text(r) for r in root.iter(qn("w:r"))]
    assert "Times New Roman" not in {rf.get(qn("w:cs")) for rf in root.iter(qn("w:rFonts"))}
    assert not any(b"fldSimple" in z.read(n) for n in z.namelist() if n.startswith("word/footer"))
    assert not any(w.startswith("template_setting_unknown") for w in warnings)
    assert base != docx


# ------------------------------------------------------------------ the preview's parts


@needs_soffice
def test_generate_returns_the_parts_of_the_page():
    res = r2.generate(copy.deepcopy(_signed()))
    kinds = [(p["kind"], p["page"]) for p in res["parts"]]
    assert kinds[0] == ("header", 1)
    assert ("declaration", 1) in kinds and ("signatures", 1) in kinds and ("footer", 1) in kinds
    assert [k for k, _p in kinds].count("body") >= 2  # the sections, then the approvals after the signatures
    for p in res["parts"]:
        b = p["box"]
        assert 0 <= b["x"] < 1 and 0 <= b["y"] < 1 and 0 < b["w"] <= 1 and 0 < b["h"] <= 1
    page1 = [p["box"] for p in res["parts"] if p["page"] == 1]
    assert [b["y"] for b in page1] == sorted(b["y"] for b in page1)
    header = res["parts"][0]["box"]
    body = next(p["box"] for p in res["parts"] if p["kind"] == "body")
    assert header["y"] + header["h"] <= body["y"] + 0.001  # never over each other


@needs_soffice
def test_a_customer_template_gets_the_forms_own_parts_only():
    """0.5.3.16: in a template `parts` says where the form itself landed. This one has its own declaration
    and signatures, so the form's body is all there is: nothing of the template's own."""
    res = r2.generate(copy.deepcopy(TSPEC), fixture_bytes("template-neutral.docx"))
    assert res["parts"] and {p["kind"] for p in res["parts"]} == {"body"}
    assert res["parts"] == sorted(res["parts"], key=lambda p: (p["page"], p["box"]["y"]))
