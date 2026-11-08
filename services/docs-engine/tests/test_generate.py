"""R2 generator: a new form in BTL's visual language from the JSON spec."""

import copy
import io
import zipfile

import pytest
from lxml import etree

from app.docx import textmap
from app.docx.package import Package, qn
from app.generate import r2
from conftest import needs_soffice

SPEC = {
    "title": "בקשה להעלאה בדרגה",
    "to": "אגף משאבי אנוש",
    "from": "מנהל/ת סניף / יחידה",
    "sections": [
        {"n": 1, "title": "פרטי העובד", "rows": [
            [{"type": "text", "label": "שם משפחה"}, {"type": "text", "label": "שם פרטי"},
             {"type": "id_number", "label": "מספר זהות", "check_digit": True}],
            [{"type": "date", "label": "תאריך"}, {"type": "choice", "label": "מעמד", "options": ["קבוע", "חוזה"]}],
        ]},
        {"n": 2, "title": "פרטי הבקשה", "rows": [[{"type": "textarea", "label": "נימוקים"}]]},
    ],
    "declaration": "default",
    "signatures": [{"role": "המבקש"}, {"role": "ממונה ישיר"}],
    "form_code": "בל/950",
    "version_label": "10.2026",
}


def _xml(docx: bytes, part: str = "word/document.xml"):
    return etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read(part))


def test_builds_rtl_docx_with_all_blocks():
    docx, warnings = r2.build_docx(SPEC)
    assert warnings == []
    text = "\n".join(p.text for p in textmap.map_document(Package(docx))).replace("\u00a0", " ")
    for needle in ("הביטוח הלאומי", "חותמת קבלה", "לשימוש", "(סריקה)", "מס' זהות / דרכון", "סוג המסמך", "דפים",
                   "בקשה להעלאה בדרגה",
                   "אל: ", "פרטי העובד", "שם משפחה", "מספר זהות", 'ס"ב', "יום", "חודש", "שנה",
                   "\u25a1 קבוע", "הצהרה:", "המבקש", "ממונה ישיר", "חתימה",
                   "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד", "בל/ 950 (10.2026)"):
        assert needle in text, needle
    root = _xml(docx)
    # Every paragraph is RTL; Hebrew runs carry w:rtl and complex-script size/font.
    paras = list(root.iter(qn("w:p")))
    assert all(p.find(qn("w:pPr")) is not None and p.find(qn("w:pPr")).find(qn("w:bidi")) is not None
               for p in paras)
    heb_runs = [r for r in root.iter(qn("w:r")) if any("\u05d0" <= ch <= "\u05ea" for ch in "".join(r.itertext()))]
    assert heb_runs and all(r.find(qn("w:rPr")).find(qn("w:rtl")) is not None for r in heb_runs)
    assert all(r.find(qn("w:rPr")).find(qn("w:szCs")) is not None for r in heb_runs)
    assert all(r.find(qn("w:rPr")).find(qn("w:rFonts")).get(qn("w:cs")) == "Arial" for r in heb_runs)


def test_the_same_spec_is_the_same_bytes(monkeypatch):
    """python-docx dates every zip entry with the clock: a form built an hour
    later used to differ in its bytes alone."""
    import time

    first, _ = r2.build_docx(copy.deepcopy(SPEC))
    real = time.time
    monkeypatch.setattr(time, "time", lambda: real() + 3600)
    later, _ = r2.build_docx(copy.deepcopy(SPEC))
    assert later == first
    assert {i.date_time for i in zipfile.ZipFile(io.BytesIO(first)).infolist()} == {r2.ZIP_TIME}


def test_tables_are_visually_rtl_except_id_boxes():
    docx, _ = r2.build_docx(SPEC)
    root = _xml(docx)
    tables = list(root.iter(qn("w:tbl")))
    ltr = [t for t in tables if t.find(qn("w:tblPr")).find(qn("w:bidiVisual")) is None]
    rtl = [t for t in tables if t.find(qn("w:tblPr")).find(qn("w:bidiVisual")) is not None]
    assert rtl and len(ltr) == 2  # only the 9-digit ID boxes (scanning box and field) run left to right
    cols = sorted(len(t.find(qn("w:tblGrid")).findall(qn("w:gridCol"))) for t in ltr)
    assert cols == [9, 10]  # scanning box: 9 boxes; field: 8 + spacer + check digit


def test_section_bars_are_gray_and_numbered():
    docx, _ = r2.build_docx(SPEC)
    fills = {shd.get(qn("w:fill")) for shd in _xml(docx).iter(qn("w:shd"))}
    assert "D9D9D9" in fills
    text = "\n".join(p.text for p in textmap.map_document(Package(docx)))
    assert "\u2776" in text and "\u2777" in text  # ❶ ❷: black circles with white digits, as on t972


def test_scanning_box_and_form_code_as_on_the_originals():
    docx, _ = r2.build_docx(SPEC)
    root = _xml(docx)
    boxed = [tc for tc in root.iter(qn("w:tc")) if tc.find(qn("w:tcPr")) is not None
             and tc.find(qn("w:tcPr")).find(qn("w:tcBorders")) is not None]
    zeros = [tc for tc in boxed if "".join(tc.itertext()) == "0"]
    assert len(zeros) == 2 and all(r.find(qn("w:rPr")).find(qn("w:b")) is not None
                                   for tc in zeros for r in tc.iter(qn("w:r")))
    assert r2.form_code_label("בל/972", "04.2026") == "בל/ 972 (04.2026)"
    assert r2.form_code_label("בל/ 972", None) == "בל/ 972"
    footer = _xml(docx, "word/footer1.xml")
    code = [p for p in footer.iter(qn("w:p")) if "".join(p.itertext()) == "בל/ 950 (10.2026)"]
    # jc "left" in a w:bidi paragraph is its start: the right edge of the page
    assert code and code[0].find(qn("w:pPr")).find(qn("w:jc")).get(qn("w:val")) == "left"
    assert code[0].find(qn("w:r")).find(qn("w:rPr")).find(qn("w:sz")).get(qn("w:val")) == "14"  # 7 pt


def test_logo_has_alt_text():
    docx, _ = r2.build_docx(SPEC)
    doc_prs = list(_xml(docx).iter("{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}docPr"))
    assert doc_prs and doc_prs[0].get("descr") == "סמל הביטוח הלאומי"


def test_bare_form_code_gets_prefix_and_bad_input_is_refused():
    docx, _ = r2.build_docx({**SPEC, "form_code": "951"})
    assert "בל/ 951 (10.2026)" in "\n".join(p.text for p in textmap.map_document(Package(docx)))
    with pytest.raises(Exception):
        r2.build_docx({"sections": "nope"})


def test_unknown_field_type_is_a_warning():
    spec = {"title": "x", "sections": [{"n": 1, "title": "a", "rows": [[{"type": "hologram", "label": "y"}]]}]}
    _docx, warnings = r2.build_docx(spec)
    assert warnings and "hologram" in warnings[0]


@needs_soffice
def test_generate_tagged_pdf_and_previews():
    res = r2.generate(SPEC)
    assert res["_pdf"].startswith(b"%PDF") and res["tagged"] is True
    assert res["page_count"] == 1
    assert res["previews"][0]["png"].startswith(b"\x89PNG")


def test_children_follow_the_schema_order():
    """Word refuses files whose pPr/rPr/tblPr/... children are out of order."""
    docx, _ = r2.build_docx(SPEC)
    _assert_schema_order(_xml(docx))


def _assert_schema_order(root):
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    for parent, order in r2._ORDER.items():
        for el in root.iter(w + parent):
            names = [c.tag[len(w):] for c in el if c.tag.startswith(w) and c.tag[len(w):] in order]
            # header/footer references form one choice group: any order is valid
            ranks = [order.index("headerReference" if n == "footerReference" else n) for n in names]
            assert ranks == sorted(ranks), (parent, names)


def test_template_keeps_its_header_and_footer():
    """A customer's template is kept as it is (see test_template.py): its
    header, footer and own text stay, the body goes in, and the form code is
    not added to its footer."""
    import io as _io

    from docx import Document

    t = Document()
    t.sections[0].header.paragraphs[0].text = "הביטוח הלאומי – תבנית ארגונית"
    t.sections[0].footer.paragraphs[0].text = "כותרת תחתונה של התבנית"
    t.add_paragraph("טקסט קבוע של התבנית")
    buf = _io.BytesIO()
    t.save(buf)
    template = buf.getvalue()
    docx, warnings = r2.build_docx(SPEC, template=template)
    paras = textmap.map_document(Package(docx))
    text = "\n".join(p.text for p in paras)
    assert "טקסט קבוע של התבנית" in text and "פרטי העובד" in text
    assert [p.text for p in paras if "header" in p.part] == ["הביטוח הלאומי – תבנית ארגונית"]
    assert [p.text for p in paras if "footer" in p.part] == ["כותרת תחתונה של התבנית"]
    assert any(w.startswith("form_code_not_placed") for w in warnings)
    before, after = zipfile.ZipFile(_io.BytesIO(template)), zipfile.ZipFile(_io.BytesIO(docx))
    for name in before.namelist():
        if name not in ("word/document.xml", "docProps/core.xml"):
            assert before.read(name) == after.read(name), name


def _bomb() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", "<x>" + "a" * 90_000_000 + "</x>")
    return buf.getvalue()


def test_template_zip_bomb_is_refused_before_python_docx():
    from app.errors import EngineError

    with pytest.raises(EngineError):
        r2.build_docx(SPEC, template=_bomb())


def test_convert_and_render_refuse_a_zip_bomb_before_libreoffice(monkeypatch):
    from app import jobs, office
    from app.errors import EngineError

    def never(*a, **k):
        raise AssertionError("LibreOffice must not see the file")

    monkeypatch.setattr(office, "convert", never)
    for name, payload in (("convert", {"to": "pdf"}), ("render", {"pages": [1]})):
        with pytest.raises(EngineError):
            jobs.run(name, {"data": _bomb(), "filename": "x.docx", **payload})


# ------------------------------------------------------------------ evening release: B's production sample

def _spec(name: str) -> dict:
    import json

    from conftest import fixture_bytes

    return json.loads(fixture_bytes(f"r2-hybrid-{name}-spec.json"))


def _text(docx: bytes) -> str:
    return "\n".join(p.text for p in textmap.map_document(Package(docx))).replace("\u00a0", " ")


def test_field_types_literal_stays_readable_by_the_api_contract_test():
    r"""StudioFormSpecTest reads FIELD_TYPES from this file's source with
    /^FIELD_TYPES\s*=\s*\{([^}]*)\}/m and takes the quoted names."""
    import re
    from pathlib import Path

    source = Path(r2.__file__).read_text("utf-8")
    m = re.search(r"^FIELD_TYPES\s*=\s*\{([^}]*)\}", source, re.M)
    assert m and set(re.findall(r'"([a-z_]+)"', m.group(1))) == r2.FIELD_TYPES
    # What the API's prompt offers (GenerateStudioFormSpecPrompt::FIELD_TYPES).
    assert {"text", "textarea", "number", "amount", "date", "id_number", "phone", "email", "choice",
            "checkboxes"} <= r2.FIELD_TYPES


@pytest.mark.parametrize("turn", ["t1", "t2"])
def test_b_sample_days_are_tick_boxes_without_warnings(turn):
    docx, warnings = r2.build_docx(_spec(turn))
    assert warnings == []
    text = _text(docx)
    for day in ("יום ראשון", "יום שני", "יום שלישי", "יום רביעי", "יום חמישי"):
        assert f"\u25a1 {day}" in text, day


def test_tick_box_rows_are_one_compact_box():
    spec = {"title": "x", "sections": [{"n": 1, "title": "ימים", "rows": [
        [{"type": "checkbox", "label": "א"}, {"type": "checkbox", "label": "ב"}, {"type": "checkbox", "label": "ג"}],
        [{"type": "checkbox", "label": "ד"}, {"type": "checkbox", "label": "ה"}],
        [{"type": "text", "label": "הערות"}, {"type": "checkbox", "label": "דחוף"}],
    ]}]}
    docx, warnings = r2.build_docx(spec)
    assert warnings == []
    root = _xml(docx)
    boxes = [t for t in root.iter(qn("w:tbl")) if "\u25a1\u00a0א" in "".join(t.itertext())]
    assert len(boxes) == 1
    box = boxes[0]
    rows = box.findall(qn("w:tr"))
    assert len(rows) == 2  # both tick-box rows in one box
    assert [len(r.findall(qn("w:tc"))) for r in rows] == [3, 2]
    heights = {r.find(qn("w:trPr")).find(qn("w:trHeight")).get(qn("w:val")) for r in rows}
    assert heights == {str(int(0.62 * 567))}  # lower than a field row (1.05 cm)
    borders = box.find(qn("w:tblPr")).find(qn("w:tblBorders"))
    assert {b.get(qn("w:val")) for b in borders if b.tag in (qn("w:insideH"), qn("w:insideV"))} == {"nil"}
    # A tick box beside another field is "□ label" in its own cell.
    assert "\u25a1 דחוף" in _text(docx)


def test_legacy_checkboxes_render_as_before():
    spec = {"title": "x", "sections": [{"n": 1, "title": "א", "rows": [
        [{"type": "checkboxes", "label": "מעמד", "options": ["קבוע", "חוזה"]}],
        [{"type": "checkboxes", "label": "הסכמה"}]]}]}
    docx, warnings = r2.build_docx(spec)
    text = _text(docx)
    assert warnings == [] and "\u25a1 קבוע" in text and "\u25a1 כן" in text and "\u25a1 לא" in text


def test_warnings_carry_a_code():
    spec = {"title": "x", "version_label": "10/26",
            "sections": [{"n": 1, "title": "a", "rows": [[{"type": "hologram", "label": "y"}]]}]}
    _docx, warnings = r2.build_docx(spec)
    assert sorted(w.split(":")[0] for w in warnings) == ["unknown_field_type", "version_label_format"]


def test_check_digit_label_fits_its_box():
    docx, _ = r2.build_docx(SPEC)
    labels = [tc for tc in _xml(docx).iter(qn("w:tc")) if "".join(tc.itertext()) == 'ס"ב']
    assert labels
    for tc in labels:
        tcpr = tc.find(qn("w:tcPr"))
        assert tcpr.find(qn("w:noWrap")) is not None
        mar = tcpr.find(qn("w:tcMar"))
        assert {m.get(qn("w:w")) for m in mar} == {"0"}


def test_sections_keep_together_and_blocks_are_marked():
    info: dict = {}
    docx, _ = r2.build_docx(_spec("t2"), info=info)
    root = _xml(docx)
    kinds = [u.kind for u in info["units"]]
    assert kinds.count("bar") == 5 and kinds.count("decl") == 1 and kinds.count("sig") == 3 and kinds[-1] == "end"
    names = {b.get(qn("w:name")) for b in root.iter(qn("w:bookmarkStart"))}
    assert {u.name for u in info["units"]} <= names and all(n.startswith("_") for n in names)
    # Every paragraph of a section but its last row keeps with the next one.
    body = root.find(qn("w:body"))
    tables = [el for el in body if el.tag == qn("w:tbl")]
    bar5 = next(t for t in tables if "אישור מנהל אגף" in "".join(t.itertext()))
    rows5 = tables[tables.index(bar5) + 1:tables.index(bar5) + 4]

    def on(p, prop):
        ppr = p.find(qn("w:pPr"))
        el = ppr.find(qn(prop)) if ppr is not None else None
        return el is not None and el.get(qn("w:val"), "1") not in ("0", "false", "off")

    def kept(el):
        return all(on(p, "w:keepNext") for p in el.iter(qn("w:p")))

    assert kept(bar5) and kept(rows5[0]) and kept(rows5[1]) and not kept(rows5[2])
    decl = next(p for p in body.iter(qn("w:p")) if "".join(p.itertext()).startswith("הצהרה:"))
    assert on(decl, "w:keepLines") and on(decl, "w:keepNext")
    # The header, the title and the signature rows do not hold on to what follows
    # (a signer's role keeps with its own line row, in the same table).
    assert not any(on(p, "w:keepNext") for p in tables[0].iter(qn("w:p")))
    for t in tables[-3:]:
        role_row, line_row = t.findall(qn("w:tr"))
        assert all(on(p, "w:keepNext") for p in role_row.iter(qn("w:p")))
        assert not any(on(p, "w:keepNext") for p in line_row.iter(qn("w:p")))


def test_page_break_plan_is_built_into_the_docx():
    from app.generate.layout import Layout

    docx, _ = r2.build_docx(_spec("t2"), layout=Layout(break_before={4}, continue_at={1: {1}}, decl_break=True))
    body = _xml(docx).find(qn("w:body"))
    breaks = [el for el in body if el.tag == qn("w:p") and el.find(qn("w:pPr")) is not None
              and el.find(qn("w:pPr")).find(qn("w:pageBreakBefore")) is not None]
    assert len(breaks) == 3
    following = [el.getnext() for el in breaks]
    assert "אישור מנהל אגף" in "".join(following[1].itertext())  # section 5 starts a new page
    assert "ימים מבוקשים לעבודה מרחוק (המשך)" in "".join(following[0].itertext())
    assert "".join(following[2].itertext()).startswith("הצהרה:")
    _assert_schema_order(_xml(docx))


def test_layout_bookmark_names_survive_libreoffice_escaping():
    from app.generate import layout as L

    # LibreOffice writes "_R2_bar0" as the name "#5FR2#5Fbar0"; PyMuPDF returns "5FR25Fbar0".
    assert L._name("5FR25Fbar0") == L._name("#5FR2#5Fbar0") == L._name("_R2_bar0") == "_R2_bar0"
    assert L._name("5FR25Fgroup12") == "_R2_group12" and L._name("Other") == "Other"


def test_layout_plan_from_positions():
    from app.generate import layout as L

    units = [L.Unit("_R2_bar0", "bar", 0, None, 20), L.Unit("_R2_g1", "group", 0, 0, 33),
             L.Unit("_R2_bar2", "bar", 1, None, 20), L.Unit("_R2_g3", "group", 1, 0, 33),
             L.Unit("_R2_g4", "group", 1, 1, 65), L.Unit("_R2_decl5", "decl", None, None, 36),
             L.Unit("_R2_sig6", "sig", None, None, 25), L.Unit("_R2_end7", "end", None, None, 0)]
    # Section 2 starts at the foot of page 1 and ends on page 2: it fits a page.
    pos = {"_R2_bar0": (0, 500), "_R2_g1": (0, 521), "_R2_bar2": (0, 720), "_R2_g3": (0, 741),
           "_R2_g4": (1, 60), "_R2_decl5": (1, 126), "_R2_sig6": (1, 162), "_R2_end7": (1, 188)}
    plan = L.plan(units, pos, body_bottom=802)
    assert plan.break_before == {1} and not plan.continue_at and not plan.decl_break
    assert L.splits(units, pos, None, {1: "ב"}) == ["section_split: section 2 'ב' still runs over two pages"]
    # Too tall for any page: it continues under a repeated bar instead.
    tall = dict(pos, **{"_R2_decl5": (2, 700)})
    units_tall = [*units[:4], L.Unit("_R2_g4", "group", 1, 1, 1200), *units[5:]]
    plan = L.plan(units_tall, {**tall, "_R2_g4": (1, 60)}, body_bottom=802)
    assert plan.break_before == set() and plan.continue_at == {1: {1}}
    assert L.splits(units_tall, {**tall, "_R2_g4": (1, 60)}, plan, {}) == []
    # A declaration torn from its first signature row.
    torn = dict(pos, **{"_R2_bar0": (0, 100), "_R2_g1": (0, 121), "_R2_bar2": (0, 300), "_R2_g3": (0, 321),
                        "_R2_g4": (0, 354), "_R2_decl5": (0, 760), "_R2_sig6": (1, 60), "_R2_end7": (1, 86)})
    plan = L.plan(units, torn, body_bottom=802)
    assert plan.decl_break and not plan.break_before
    # Nothing split, or no bookmarks in the PDF: no second rendering.
    flat = {k: (0, y) for k, (_p, y) in torn.items()}
    assert L.plan(units, flat, 802) is None and L.plan(units, {}, 802) is None


def test_the_signature_rows_move_as_one():
    """The declaration and the applicant's first row end page 1, the other
    signers' rows start page 2: the whole closing block starts page 2 when it
    fits there, so no signer starts a page alone; one too tall for a page
    stays as it is."""
    from app.generate import layout as L

    units = [L.Unit("_R2_bar0", "bar", 0, None, 20), L.Unit("_R2_g1", "group", 0, 0, 33),
             L.Unit("_R2_decl2", "decl", None, None, 36), L.Unit("_R2_sig3", "sig", None, None, 46),
             L.Unit("_R2_sig4", "sig", None, None, 46), L.Unit("_R2_sig5", "sig", None, None, 46),
             L.Unit("_R2_end6", "end", None, None, 0)]
    pos = {"_R2_bar0": (0, 600), "_R2_g1": (0, 621), "_R2_decl2": (0, 700), "_R2_sig3": (0, 736),
           "_R2_sig4": (1, 159), "_R2_sig5": (1, 205), "_R2_end6": (1, 251)}
    plan = L.plan(units, pos, body_bottom=802)
    assert plan is not None and plan.decl_break and not plan.break_before
    whole = {**pos, "_R2_decl2": (0, 500), "_R2_sig3": (0, 536), "_R2_sig4": (0, 582), "_R2_sig5": (0, 628),
             "_R2_end6": (0, 674), "_R2_bar0": (0, 300), "_R2_g1": (0, 321)}
    assert L.plan(units, whole, 802) is None
    tall = {**pos, "_R2_sig4": (1, 100), "_R2_sig5": (1, 400), "_R2_end6": (1, 700)}
    assert L.plan(units, tall, body_bottom=802) is None  # 600 pt of rows on page 2: they cannot move as one


def test_without_a_declaration_the_signature_rows_start_the_new_page():
    from app.generate.layout import Layout

    spec = _spec("t1")
    spec.pop("declaration", None)
    spec["signatures"] = [{"role": "המבקש"}, {"role": "ממונה ישיר"}]
    plain, _ = r2.build_docx(copy.deepcopy(spec))
    broken, _ = r2.build_docx(copy.deepcopy(spec), layout=Layout(decl_break=True))
    def breaks(docx):
        body = etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml"))
        return sum(1 for _ in body.iter(qn("w:pageBreakBefore")))
    assert breaks(broken) == breaks(plain) + 1


# ------------------------------------------------------------------ signer-label-gap: a further signer's role

GAP_ROLES = ["חותם ראשון", "חותם שני", "חותם שלישי"]


def _gap_spec() -> dict:
    spec = copy.deepcopy(SPEC)
    spec["signatures"] = [{"role": r} for r in GAP_ROLES]
    return spec


def _role_space_before(docx: bytes) -> list[int]:
    """w:spacing/@w:before (twips) of each signer's role paragraph, in order."""
    out = []
    for p in _xml(docx).iter(qn("w:p")):
        if "".join(p.itertext()).strip() in GAP_ROLES:
            sp = p.find(qn("w:pPr")).find(qn("w:spacing"))
            out.append(int(sp.get(qn("w:before"), "0")) if sp is not None else 0)
    return out


def test_a_further_signers_role_gets_its_space_only_in_the_spaced_layout():
    """signer-label-gap (orchestrator, Oct 22): flush, a signer's role sat 2 pt
    under the previous signer's line and 14 pt above its own, and read as the
    previous signer's. The spaced layout puts 0.6 cm above every role after
    the first; the plain one is as before, since the space is kept only where
    the rendering shows it moves nothing to another page."""
    from app.generate.layout import SIGNER_GAP_PT, Layout

    plain, _ = r2.build_docx(_gap_spec())
    spaced, _ = r2.build_docx(_gap_spec(), layout=Layout(signer_gap=True))
    assert _role_space_before(plain) == [0, 0, 0]
    assert _role_space_before(spaced) == [0, int(SIGNER_GAP_PT * 20), int(SIGNER_GAP_PT * 20)]
    assert not Layout(signer_gap=True).empty()
    # one signer: the spaced layout is the same document (every form is first built spaced)
    one = copy.deepcopy(SPEC)
    one["signatures"] = [{"role": "המבקש"}]
    a = zipfile.ZipFile(io.BytesIO(r2.build_docx(copy.deepcopy(one))[0])).read("word/document.xml")
    b = zipfile.ZipFile(io.BytesIO(r2.build_docx(copy.deepcopy(one), layout=Layout(signer_gap=True))[0])
                        ).read("word/document.xml")
    assert a == b


def test_the_signer_gap_stays_only_where_it_cannot_cost_a_page():
    """Every signature row and the end of the body on the last page: the
    same form without the spaces has as many pages, each block on the same
    page, so they stay. Otherwise, or when a position is missing, the form
    is rendered again with the rows flush."""
    from app.generate import layout as L

    units = [L.Unit("_R2_bar0", "bar", 0, None, 20), L.Unit("_R2_decl1", "decl", None, None, 36),
             L.Unit("_R2_sig2", "sig", None, None, 38.5), L.Unit("_R2_sig3", "sig", None, None, 38.5),
             L.Unit("_R2_sig4", "sig", None, None, 38.5), L.Unit("_R2_end5", "end", None, None, 0)]
    pos = {"_R2_bar0": (0, 100), "_R2_decl1": (0, 760), "_R2_sig2": (1, 60), "_R2_sig3": (1, 117),
           "_R2_sig4": (1, 174), "_R2_end5": (1, 231)}
    assert L.signer_gap_kept(units, pos, last_page=1)  # the declaration on the page before does not matter
    assert not L.signer_gap_kept(units, {**pos, "_R2_sig4": (2, 40), "_R2_end5": (2, 97)}, last_page=2)
    assert not L.signer_gap_kept(units, pos, last_page=2)  # a page of the template's own after the end
    assert not L.signer_gap_kept(units, {k: v for k, v in pos.items() if k != "_R2_sig3"}, last_page=1)
    assert not L.signer_gap_kept(units, {}, last_page=1)  # no positions: nothing can be told
    one = [u for u in units if u.name != "_R2_sig3" and u.name != "_R2_sig4"]
    assert L.signer_gap_kept(one, {}, last_page=1)  # one signer: no space was added


def _blank_pdf(pages: int) -> bytes:
    import pymupdf

    d = pymupdf.open()
    for _ in range(pages):
        d.new_page()
    return d.tobytes()


@pytest.mark.parametrize("spaced_pages, flush_fails, renders, spacing, pages", [
    (1, False, [True], [0, 340, 340], 1),  # the spaces fit: one rendering, kept
    (2, False, [True, False], [0, 0, 0], 1),  # they may have cost a page: rendered again flush
    (2, True, [True, False, True, False], [0, 340, 340], 2),  # flush fails: the spaced one stands, and the
    # page-break pass planned from it (its closing block runs over two pages) tries flush once more
])
def test_generate_keeps_the_signer_gap_only_where_it_costs_no_page(monkeypatch, spaced_pages, flush_fails, renders,
                                                                   spacing, pages):
    """generate()'s flow without LibreOffice: each rendering builds the real
    DOCX and stands for its PDF with blank pages, every block on the first
    but, on a spaced rendering of two pages, the last signature row and the
    end of the body on the second."""
    from app import office
    from app.errors import EngineError
    from app.generate import layout as L

    calls: list = []
    units: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None):
        spaced = bool(plan and plan.signer_gap)
        calls.append(spaced)
        if flush_fails and not spaced:
            raise EngineError("conversion_failed", "LibreOffice failed", 422)
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        units[:] = info["units"]
        return docx, warnings, _blank_pdf(spaced_pages if spaced else 1), info, 0.5

    def positions(pdf: bytes) -> dict:
        two = r2._page_count(pdf) == 2
        sigs = [u.name for u in units if u.kind == "sig"]
        late = {sigs[-1]} | {u.name for u in units if u.kind == "end"} if two else set()
        return {u.name: (1 if u.name in late else 0, 100.0 + 10 * i) for i, u in enumerate(units)}

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", positions)
    res = r2.generate(_gap_spec(), previews=False)
    assert calls == renders
    assert _role_space_before(res["_docx"]) == spacing and res["page_count"] == pages


def test_in_a_template_the_signer_spaces_go_in_only_where_the_body_ends_it():
    """Review of 9a6a0cfe6: with the template's own content after the body,
    the spaces could only be checked by a second rendering, on every form.
    There the rows stay flush and nothing is rendered twice; a letterhead's
    body ends the document, and gets them."""
    from app.generate.layout import Layout
    from test_template_r4 import letterhead

    for insert_at, spaced in (("end", True), ("b0:before", False)):
        info: dict = {}
        docx, _ = r2.build_docx(_gap_spec(), letterhead(), layout=Layout(signer_gap=True), info=info,
                                insert_at=insert_at)
        assert info["signers_spaced"] is spaced, insert_at
        first, *further = _role_space_before(docx)
        assert first == 0 and len(further) == 2, insert_at
        # the space grows with the template's type (its 11 pt body: 17 x 1.1 pt), or there is none
        assert (further[0] == further[1] >= 340) if spaced else further == [0, 0], (insert_at, further)


# ------------------------------------------------------------------ sections: where each one landed (0.5.3.15)

def test_the_spec_keeps_its_section_ids_and_slots():
    spec, _ = r2._normalize({"sections": [{"id": "s1", "title": "א"}, "garbage", {"id": 7, "title": "ב"},
                                          {"id": True, "title": "ג"}, {"title": "ד", "n": None},
                                          {"id": "s1", "title": "ה"}, {"id": "x" * 101, "title": "ו"}]}, {})
    assert [(sec["id"], sec["slot"]) for sec in spec["sections"]] == [("s1", 0), ("7", 2), (None, 3), (None, 4),
                                                                     (None, 5), (None, 6)]  # a repeat, a long id
    assert spec["section_slots"] == 7 and spec["sections"][3]["n"] is None


def test_a_continued_bar_and_an_approvals_end_are_blocks():
    """The "(המשך)" bar and the spacer that ends an approval are marked, so a
    section's box covers its continued bar and stops where the approval ends."""
    from app.generate.layout import Layout

    spec = copy.deepcopy(SPEC)
    spec["sections"][0]["rows"] = spec["sections"][0]["rows"] + [[{"type": "textarea", "label": "הערות"}]]
    spec["sections"].append({"n": 3, "title": "אישור", "signer": "ממונה ישיר", "rows": [[{"type": "text", "label": "שם"}]]})
    info: dict = {}
    r2.build_docx(spec, layout=Layout(continue_at={0: {1}}), info=info)
    kinds = [(u.kind, u.section) for u in info["units"]]
    assert ("cbar", 0) in kinds and ("after", 2) in kinds
    assert kinds.index(("cbar", 0)) < kinds.index(("bar", 1))


def _boxes_pdf() -> bytes:
    """Two A4 pages drawn like a form: section 1 (bar, a table) on page 1, section 2 (bar, a table drawn a
    little past the column) running onto page 2 under its "(המשך)" bar, then the declaration and signatures."""
    import pymupdf

    doc = pymupdf.open()
    doc.new_page(width=595, height=842)
    doc.new_page(width=595, height=842)
    one, two = doc[0], doc[1]  # a new page invalidates the Page objects taken before it
    gray = (0.8, 0.8, 0.8)
    for page, rect, fill in ((one, (42, 97, 553, 118), gray), (one, (42, 122, 553, 160), None),
                             (one, (42, 297, 553, 318), gray), (one, (38, 322, 557, 700), None),
                             (two, (42, 57, 553, 78), gray), (two, (42, 82, 553, 200), None)):
        page.draw_rect(pymupdf.Rect(*rect), color=(0, 0, 0), fill=fill)
    for page, y, text in ((one, 112, "Section one"), (one, 312, "Section two"), (two, 72, "Section two (cont)"),
                          (two, 222, "Declaration"), (two, 272, "Signature")):
        page.insert_text((60, y), text, fontsize=10)
    return doc.tobytes()


def test_section_boxes_cover_each_section_without_overlap():
    from app.generate import layout as L

    units = [L.Unit("_R2_bar0", "bar", 0, None, 20.6), L.Unit("_R2_group1", "group", 0, 0, 40),
             L.Unit("_R2_bar2", "bar", 1, None, 20.6), L.Unit("_R2_group3", "group", 1, 0, 380),
             L.Unit("_R2_cbar4", "cbar", 1, None, 20.6), L.Unit("_R2_group5", "group", 1, 1, 120),
             L.Unit("_R2_decl6", "decl", None, None, 40), L.Unit("_R2_sig7", "sig", None, None, 38.5),
             L.Unit("_R2_end8", "end", None, None, 0)]
    pos = {"_R2_bar0": (0, 100), "_R2_group1": (0, 125), "_R2_bar2": (0, 300), "_R2_group3": (0, 325),
           "_R2_cbar4": (1, 60), "_R2_group5": (1, 85), "_R2_decl6": (1, 212), "_R2_sig7": (1, 262), "_R2_end8": (1, 320)}
    info = {"units": units, "body_bottom": 802.0, "body_x": (42.5, 552.8),
            "sections": {"slots": 3, "by_slot": {0: {"id": "s1", "n": 1, "title": "פרטים", "index": 0},
                                                  2: {"id": "s2", "n": None, "title": "חשבון", "index": 1}}}}
    parts = [{"kind": "declaration", "page": 2, "box": {"x": 0.07, "y": 211 / 842, "w": 0.86, "h": 50 / 842}},
             {"kind": "signatures", "page": 2, "box": {"x": 0.07, "y": 261 / 842, "w": 0.86, "h": 60 / 842}}]
    out = r2.section_boxes(_boxes_pdf(), info, pos, parts)
    assert len(out) == 3 and out[1] == {"id": None, "n": None, "title": "", "boxes": []}  # its slot is kept
    assert (out[0]["id"], out[0]["n"], out[0]["title"]) == ("s1", 1, "פרטים")
    assert (out[2]["id"], out[2]["n"], out[2]["title"]) == ("s2", None, "חשבון")  # unnumbered; no "(המשך)"
    def span(a: float, b: float, total: float) -> tuple[float, float]:  # edges rounded, the size from them
        return round(a / total, 4), round(round(b / total, 4) - round(a / total, 4), 4)

    x, w = span(38, 557, 595)  # one width: the column, widened to the table drawn past it
    assert out[0]["boxes"] == [{"page": 1, "x": x, "y": span(97, 297, 842)[0], "w": w, "h": span(97, 297, 842)[1]}]
    assert [b["page"] for b in out[2]["boxes"]] == [1, 2]
    first, cont = out[2]["boxes"]
    assert (first["y"], first["h"]) == span(297, 701, 842)  # touches section 1; down to its table's foot
    assert cont["y"] == span(57, 0, 842)[0] and round(cont["y"] + cont["h"], 4) <= round(211 / 842, 4)  # its bar; not the declaration


def test_an_approval_after_the_signatures_keeps_its_whole_bar():
    """Review of cf791b26a: the signatures part ended at the approval bar's
    bookmark, the top of its text line, 3 pt into its gray fill, so the
    approval's box lost its bar's top to that part. Parts and sections now
    end where the next block really starts, and touch."""
    import pymupdf

    from app.generate import layout as L

    doc = pymupdf.open()
    doc.new_page(width=595, height=842)
    page = doc[0]
    page.draw_rect(pymupdf.Rect(42, 289, 553, 307), color=(0, 0, 0), fill=(0.8, 0.8, 0.8))  # the approval's bar
    page.draw_rect(pymupdf.Rect(42, 311, 553, 340), color=(0, 0, 0))  # its row
    for y, text in ((242, "Applicant"), (274, "Name Date Signature"), (303, "Approval"), (330, "Field"),
                    (372, "Manager Name Date Signature")):
        page.insert_text((60, y), text, fontsize=10)
    pdf = doc.tobytes()
    units = [L.Unit("_R2_sig0", "sig", None, None, 38.5), L.Unit("_R2_bar1", "bar", 0, None, 20.6),
             L.Unit("_R2_group2", "group", 0, 0, 30), L.Unit("_R2_sigrow3", "sigrow", 0, None, 38.5),
             L.Unit("_R2_after4", "after", 0, None, 0), L.Unit("_R2_end5", "end", None, None, 0)]
    pos = {"_R2_sig0": (0, 232), "_R2_bar1": (0, 292), "_R2_group2": (0, 314), "_R2_sigrow3": (0, 345),
           "_R2_after4": (0, 384), "_R2_end5": (0, 392)}
    parts = r2.preview_parts(pdf, units, pos, 802.0)
    info = {"units": units, "body_bottom": 802.0, "body_x": (42.5, 552.8), "body_w": 595.0,
            "sections": {"slots": 1, "by_slot": {0: {"id": "s-ok", "n": 1, "title": "אישור", "index": 0}}}}
    (box,) = r2.section_boxes(pdf, info, pos, parts)[0]["boxes"]
    sig = next(pt for pt in parts if pt["kind"] == "signatures")
    assert box["y"] == round(289 / 842, 4)  # the bar's whole fill
    assert round(sig["box"]["y"] + sig["box"]["h"], 4) <= box["y"]  # the signatures end where it starts
    assert round(box["y"] + box["h"], 4) == round(383 / 842, 4)  # the approval ends at its own spacer


def test_parts_touch_with_or_without_a_title():
    """Re-review of 9a2e1e402: with no title found the header ended under the
    body's start, and a title's own body run (a form with no sections) ended
    under the declaration's; edges rounded one by one let touching parts cross."""
    import pymupdf

    from app.generate import layout as L

    doc = pymupdf.open()
    doc.new_page(width=595, height=842)
    page = doc[0]
    page.draw_rect(pymupdf.Rect(42, 145.25, 553, 166), color=(0, 0, 0), fill=(0.8, 0.8, 0.8))  # a bar's fill
    page.insert_text((60, 160), "Section", fontsize=10)
    pdf = doc.tobytes()
    units = [L.Unit("_R2_bar0", "bar", 0, None, 20.6), L.Unit("_R2_decl1", "decl", None, None, 40),
             L.Unit("_R2_sig2", "sig", None, None, 38.5), L.Unit("_R2_end3", "end", None, None, 0)]
    pos = {"_R2_bar0": (0, 148.0), "_R2_decl1": (0, 189.96), "_R2_sig2": (0, 239.0), "_R2_end3": (0, 290.0)}
    parts = r2.preview_parts(pdf, units, pos, 802.0)
    spans = sorted((p["box"]["y"], round(p["box"]["y"] + p["box"]["h"], 4)) for p in parts if p["page"] == 1)
    assert all(a1 <= b0 for (_a0, a1), (b0, _b1) in zip(spans, spans[1:])), spans  # touching at most


def test_sections_never_cost_the_form(monkeypatch):
    """R8 end-to-end review: a failure reading the boxes must never fail /v1/generate. Every slot comes
    back with no boxes, and a warning says so; with no PDF there is no `sections` at all; an id longer
    than 100 is no id (as the API reads it)."""
    from app import office
    from app.generate import layout as L

    units: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None, keeps=None):
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        units[:] = info["units"]
        return docx, warnings, _blank_pdf(1), info, 0.5

    def broken(*a, **k):
        raise ValueError("unreadable drawing")

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", lambda pdf: {u.name: (0, 100.0 + 20 * i) for i, u in enumerate(units)})
    monkeypatch.setattr(r2, "section_boxes", broken)
    spec = copy.deepcopy(SPEC)
    spec["sections"][0]["id"] = "x" * 150
    res = r2.generate(spec, previews=False)
    assert [(e["id"], e["n"], e["boxes"]) for e in res["sections"]] == [(None, 1, []), (None, 2, [])]
    assert [w for w in res["warnings"] if w.startswith("sections_unavailable: ValueError")]
    monkeypatch.setattr(office, "soffice_available", lambda: False)
    assert "sections" not in r2.generate(copy.deepcopy(SPEC), previews=False)  # no PDF: no sections


def test_a_template_gets_its_sections_too(monkeypatch):
    """In a customer's template the body's sections get their boxes as on our
    own page, and the form's own parts come with them (0.5.3.16): its body,
    then its declaration and signature rows, which the sections give way to."""
    from app import office
    from app.generate import layout as L
    from test_template_r4 import letterhead

    units: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None):
        import pymupdf

        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        units[:] = info["units"]
        page = pymupdf.open()
        page.new_page(width=612, height=792)  # the letterhead's own size (Letter): its column applies
        return docx, warnings, page.tobytes(), info, 0.5

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", lambda pdf: {u.name: (0, 120.0 + 25 * i) for i, u in enumerate(units)})
    res = r2.generate(copy.deepcopy(SPEC), letterhead(), previews=False)
    assert [e["title"] for e in res["sections"]] == ["פרטי העובד", "פרטי הבקשה"]
    assert all(len(e["boxes"]) == 1 for e in res["sections"])
    assert all(e["boxes"][0]["x"] == round(90 / 612, 4) for e in res["sections"])  # the template's own column
    assert [p["kind"] for p in res["parts"]] == ["body", "declaration", "signatures"]
    assert all(p["box"]["x"] == round(90 / 612, 4) for p in res["parts"])
    closing = [p["box"] for p in res["parts"] if p["kind"] != "body"]
    for box in (b for e in res["sections"] for b in e["boxes"]):  # touching edges are equal at 4 decimals
        assert all(round(box["y"] + box["h"], 4) <= c["y"] or round(c["y"] + c["h"], 4) <= box["y"] for c in closing)


def test_generate_gives_one_section_entry_per_spec_section(monkeypatch):
    from app import office
    from app.generate import layout as L

    units: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None):
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        units[:] = info["units"]
        return docx, warnings, _blank_pdf(1), info, 0.5

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", lambda pdf: {u.name: (0, 100.0 + 20 * i) for i, u in enumerate(units)})
    spec = copy.deepcopy(SPEC)
    spec["sections"][0]["id"] = "s-a"
    res = r2.generate(spec, previews=False)
    assert [(e["id"], e["n"], e["title"]) for e in res["sections"]] == [("s-a", 1, "פרטי העובד"), (None, 2, "פרטי הבקשה")]
    assert all(len(e["boxes"]) == 1 and e["boxes"][0]["page"] == 1 for e in res["sections"])
    a, b = (e["boxes"][0] for e in res["sections"])
    assert round(a["y"] + a["h"], 4) <= b["y"]  # touching at most, to the last decimal


@needs_soffice
def test_section_boxes_on_a_rendered_form():
    """On LibreOffice's own rendering: each section's title lies in its box,
    boxes on a page never overlap, nor the declaration or signature parts."""
    import pymupdf

    res = r2.generate(copy.deepcopy(SPEC), previews=False)
    assert len(res["sections"]) == len(SPEC["sections"])
    doc = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    spans = []
    for e in res["sections"]:
        assert e["boxes"] and [b["page"] for b in e["boxes"]] == sorted({b["page"] for b in e["boxes"]})
        b = e["boxes"][0]
        page = doc[b["page"] - 1]
        r = pymupdf.Rect(b["x"] * page.rect.width, b["y"] * page.rect.height, (b["x"] + b["w"]) * page.rect.width,
                         (b["y"] + b["h"]) * page.rect.height)
        words = [w for w in page.get_text("words") if w[4] == e["title"].split()[0]]
        assert any(r.contains(pymupdf.Rect(w[:4])) for w in words), (e["title"], r)
        spans += [(bx["page"], bx["y"], bx["y"] + bx["h"]) for bx in e["boxes"]]
    spans += [(p["page"], p["box"]["y"], p["box"]["y"] + p["box"]["h"]) for p in res.get("parts", [])
              if p["kind"] in ("declaration", "signatures")]
    for i, (pa, a0, a1) in enumerate(spans):  # by place, so two boxes on the same span still count
        assert not any(pa == pb and a0 < b1 - 1e-4 and b0 < a1 - 1e-4
                       for j, (pb, b0, b1) in enumerate(spans) if j != i), (pa, a0, a1)


def _counting_renders(monkeypatch) -> list:
    calls: list = []
    real = r2._render
    monkeypatch.setattr(r2, "_render", lambda *a, **k: calls.append(1) or real(*a, **k))
    return calls


@needs_soffice
def test_a_further_signers_role_stands_apart_from_the_line_above(monkeypatch):
    """On a page with room the first rendering, spaced, is kept: each
    further role starts at least 15 pt under the previous signer's line
    (2 pt flush), on the same single page, with no second rendering."""
    import pymupdf

    calls = _counting_renders(monkeypatch)
    res = r2.generate(_gap_spec(), previews=False)
    assert len(calls) == 1 and res["page_count"] == 1
    assert _role_space_before(res["_docx"]) == [0, 340, 340]
    words = pymupdf.open(stream=res["_pdf"], filetype="pdf")[0].get_text("words")
    lines = sorted(w[3] for w in words if w[4] == "חתימה")
    roles = [min(w[1] for w in words if w[4] == r.split()[1]) for r in GAP_ROLES[1:]]
    assert len(lines) == 3 and all(role - line >= 15 for role, line in zip(roles, lines)), (roles, lines)


@needs_soffice
def test_the_signer_gap_is_dropped_where_it_may_cost_a_page(monkeypatch):
    from app.generate import layout as L

    monkeypatch.setattr(L, "signer_gap_kept", lambda *a: False)
    calls = _counting_renders(monkeypatch)
    res = r2.generate(_gap_spec(), previews=False)
    assert len(calls) == 2 and _role_space_before(res["_docx"]) == [0, 0, 0]


@needs_soffice
def test_a_flush_rendering_that_fails_leaves_the_spaced_one(monkeypatch):
    """The second rendering only checks the first: if LibreOffice fails it,
    the job keeps the good spaced one rather than failing."""
    from app.errors import EngineError
    from app.generate import layout as L

    monkeypatch.setattr(L, "signer_gap_kept", lambda *a: False)
    real, calls = r2._render, []

    def once(*a, **k):
        calls.append(1)
        if len(calls) > 1:
            raise EngineError("conversion_failed", "LibreOffice failed", 422)
        return real(*a, **k)

    monkeypatch.setattr(r2, "_render", once)
    res = r2.generate(_gap_spec(), previews=False)
    assert len(calls) == 2 and _role_space_before(res["_docx"]) == [0, 340, 340]


@needs_soffice
def test_one_signer_costs_no_extra_rendering(monkeypatch):
    calls = _counting_renders(monkeypatch)
    spec = copy.deepcopy(SPEC)
    spec["signatures"] = [{"role": "המבקש"}]
    r2.generate(spec, previews=False)
    assert len(calls) == 1


@needs_soffice
@pytest.mark.parametrize("turn", ["t1", "t2"])
def test_b_sample_renders_without_splitting_a_section(turn):
    import pymupdf

    from app.generate import layout as L

    res = r2.generate(_spec(turn), previews=False)
    assert res["warnings"] == [], res["warnings"]
    pdf = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    for day in DAYS:
        assert _whole_days(pdf[0], day.split()[1]) == 1, day  # a tick box, not an empty text cell
    pos = L.positions(res["_pdf"])
    assert pos, "LibreOffice exported no layout bookmarks"
    # Hebrew sits at the right: a label at the right edge of its cell, the
    # form code at the right of the footer (as on t972).
    first = pdf[0]
    label = next(ln for b in first.get_text("dict")["blocks"] for ln in b.get("lines", [])
                 if "".join(s["text"] for s in ln["spans"]).strip() == "שם מלא")
    assert label["bbox"][2] > first.rect.width - 70, label["bbox"]
    code = [w for w in pdf[-1].get_text("words") if "2026" in w[4]]
    assert code and code[0][0] > first.rect.width / 2, code
    by_section: dict[str, set] = {}
    info: dict = {}
    r2.build_docx(_spec(turn), info=info)
    for u in info["units"]:
        if u.section is not None and u.name in pos:
            by_section.setdefault(u.section, set()).add(pos[u.name][0])
    assert all(len(pages) == 1 for pages in by_section.values()), by_section


DAYS = ["יום ראשון", "יום שני", "יום שלישי", "יום רביעי", "יום חמישי"]


def _whole_days(page, name: str) -> int:
    """How many times "□ יום <name>" is drawn together on one line, read by
    position (text extraction scatters right-to-left words): the day's name,
    "יום" just right of it on the same line, and the box just right of that."""
    words = page.get_text("words")
    found = 0
    for x0, y0, x1, _y1, text, *_ in words:
        if text.replace("\u00a0", "") != name:
            continue
        yom = [w for w in words if w[4].strip("\u00a0") == "יום" and abs(w[1] - y0) < 2 and 0 <= w[0] - x1 < 12]
        box = [w for w in words if "\u25a1" in w[4] and yom and abs(w[1] - y0) < 2.5 and 0 <= w[0] - yom[0][2] < 12]
        found += bool(yom and box)
    return found
WEEKDAYS_SPEC = {
    "title": "בקשה לעבודה היברידית", "declaration": "default", "signatures": [{"role": "המבקש"}],
    "form_code": "בל/950", "version_label": "10.2026",
    "sections": [{"n": 1, "title": "ימים מבוקשים לעבודה מרחוק", "rows": [
        [{"type": "checkboxes", "label": "ימים מבוקשים", "options": DAYS, "width": "full"}],
        [{"type": "checkboxes", "label": "ימים חלופיים", "options": DAYS, "width": "half"},
         {"type": "date", "label": "תאריך התחלה", "width": "half"}],
        [{"type": "checkboxes", "label": "ימים", "options": DAYS, "width": "third"},
         {"type": "text", "label": "שם הממונה", "width": "third"}, {"type": "date", "label": "תאריך", "width": "third"}],
    ]}],
}


def test_weekday_options_wrap_only_between_options():
    """C's spec shape: the five days as options of one checkboxes field."""
    docx, warnings = r2.build_docx(WEEKDAYS_SPEC)
    assert warnings == []
    raw = "\n".join(p.text for p in textmap.map_document(Package(docx)))
    for day in DAYS:
        assert "\u25a1\u00a0" + day.replace(" ", "\u00a0") in raw  # one unbreakable "□ יום ראשון"
    assert raw.count("\u25a1") == 15


@needs_soffice
def test_weekday_options_read_cleanly_in_full_and_narrow_cells():
    import pymupdf

    res = r2.generate(WEEKDAYS_SPEC, previews=False)
    assert res["warnings"] == [] and res["page_count"] == 1
    page = pymupdf.open(stream=res["_pdf"], filetype="pdf")[0]
    # every day's two words stay together on one line with their box: in the
    # full row, the ~60% row and the narrow third (where the days wrap)
    for day in DAYS:
        assert _whole_days(page, day.split()[1]) == 3, day


LONG_SPEC = {
    "title": "דוח פעילות שנתי", "declaration": "default", "signatures": [{"role": "המדווח"}, {"role": "מנהל המחלקה"}],
    "form_code": "בל/951", "version_label": "10.2026",
    "sections": [
        {"n": 1, "title": "פרטי המדווח", "rows": [
            [{"type": "text", "label": "שם מלא"}, {"type": "id_number", "label": "מספר זהות", "check_digit": True}],
            [{"type": "phone", "label": "טלפון"}, {"type": "email", "label": "דואר אלקטרוני"}]]},
        {"n": 2, "title": "פירוט הפעילות לפי חודשים", "rows": [
            [{"type": "textarea", "label": f"פעילות בחודש {m}"}] for m in
            ("ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר",
             "דצמבר")]},
        {"n": 3, "title": "אישור", "rows": [
            [{"type": "text", "label": "שם המאשר"}, {"type": "date", "label": "תאריך"}],
            [{"type": "choice", "label": "החלטה", "options": ["מאושר", "לא מאושר"]}]]},
    ],
}


@needs_soffice
def test_a_section_taller_than_a_page_continues_under_its_bar():
    import pymupdf

    res = r2.generate(LONG_SPEC, previews=False)
    assert res["layout_pass"] is True and res["warnings"] == [], res["warnings"]
    pdf = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    pages = [page.get_text().replace("\u00a0", " ") for page in pdf]
    assert len(pages) >= 2
    # the repeated bar (brackets come out mirrored in extraction: ")… (המשך")
    assert any("המשך" in t and "פירוט הפעילות לפי חודשים" in t for t in pages[1:])
    assert "המשך" not in pages[0]


# ------------------------------------------------------------------ approvals: sections with a signer (#2)

def _signer_spec() -> dict:
    import json

    from conftest import FIXTURES

    spec = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text("utf-8"))
    spec["sections"][2]["signer"] = "ממונה ישיר"
    spec["sections"][3]["signer"] = {"role": "מנהל אגף"}
    return spec


def _block_text(el) -> str:
    """A block's text, paragraph by paragraph (a table's cells apart)."""
    return " ".join(" ".join("".join(t.text or "" for t in p.iter(qn("w:t"))).split()) for p in el.iter(qn("w:p")))


def _blocks_text(docx: bytes) -> list[str]:
    return [_block_text(el) for el in _xml(docx).find(qn("w:body"))]


def _index(texts: list[str], needle: str, start: int = 0) -> int:
    return next(i for i in range(start, len(texts)) if needle in texts[i])


def test_approvals_come_after_the_declaration_each_closed_by_its_signer():
    docx, warnings = r2.build_docx(_signer_spec())
    assert warnings == []
    t = _blocks_text(docx)
    days = _index(t, "ימים מבוקשים לעבודה מרחוק")
    decl = _index(t, "הצהרה:")
    applicant = _index(t, "המבקש", decl)
    boss = _index(t, "אישור ממונה ישיר")
    boss_row = _index(t, "ממונה ישיר שם", boss)
    head = _index(t, "אישור מנהל אגף")
    head_row = _index(t, "מנהל אגף שם", head)
    assert days < decl < applicant < boss < boss_row < head < head_row
    # the applicant's rows are only the roles no section claims
    assert not any("ממונה ישיר שם" in x or "מנהל אגף שם" in x for x in t[applicant:boss])
    assert sum("ממונה ישיר שם" in x for x in t) == 1 and sum("מנהל אגף שם" in x for x in t) == 1


def test_an_approval_row_stays_with_its_section():
    docx, _ = r2.build_docx(_signer_spec())
    body = list(_xml(docx).find(qn("w:body")))
    t = [_block_text(el) for el in body]
    row = _index(t, "ממונה ישיר שם", _index(t, "אישור ממונה ישיר"))
    for el in body[_index(t, "אישור ממונה ישיר"):row]:  # every block of the section up to its row
        for p in el.iter(qn("w:p")):
            assert p.find(qn("w:pPr")).find(qn("w:keepNext")) is not None
    assert body[row].find(f".//{qn('w:cantSplit')}") is not None


def test_a_signer_not_in_signatures_still_gets_a_row():
    spec = _signer_spec()
    spec["sections"][2]["signer"] = "ועדת חריגים"
    t = _blocks_text(r2.build_docx(spec)[0])
    assert _index(t, "ועדת חריגים שם") > _index(t, "אישור ממונה ישיר")
    # "ממונה ישיר" is now claimed by no section: one of the applicant's rows
    assert _index(t, "המבקש") < _index(t, "ממונה ישיר שם") < _index(t, "אישור ממונה ישיר")


def test_with_every_signature_claimed_the_declaration_keeps_a_default_row():
    spec = _signer_spec()
    spec["signatures"] = [{"role": "ממונה ישיר"}, {"role": "מנהל אגף"}]
    t = _blocks_text(r2.build_docx(spec)[0])
    assert _index(t, "המבקש שם") > _index(t, "הצהרה:")
    spec["declaration"] = None
    t = _blocks_text(r2.build_docx(spec)[0])
    assert not any("המבקש שם" in x for x in t)


def test_a_section_split_by_its_signature_row_is_planned_whole():
    from app.generate import layout as L

    units = [L.Unit("_R2_bar0", "bar", 0, None, 20.6), L.Unit("_R2_group1", "group", 0, 0, 40.0),
             L.Unit("_R2_sigrow2", "sigrow", 0, None, 25.5), L.Unit("_R2_end3", "end", None, None, 0.0)]
    pos = {"_R2_bar0": (0, 690.0), "_R2_group1": (0, 712.0), "_R2_sigrow2": (1, 60.0), "_R2_end3": (1, 90.0)}
    plan = L.plan(units, pos, 802.0)
    assert plan is not None and plan.break_before == {0}
    assert L.splits(units, pos, None, {0: "אישור"})  # left as it is, it is reported



def test_a_signer_row_reads_role_then_three_lines_on_one_baseline():
    """The role in bold on its own line, then «שם ____ תאריך ____ חתימה ____»:
    each label in the same paragraph as its line (never above it), the
    three cells of one width, none wrapping."""
    docx, _ = r2.build_docx(SPEC)
    body = _xml(docx).find(qn("w:body"))
    rows = [t for t in body.findall(qn("w:tbl")) if "חתימה" in "".join(t.itertext())]
    assert len(rows) == 2  # המבקש, ממונה ישיר
    for t, role in zip(rows, ("המבקש", "ממונה ישיר")):
        role_row, line_row = t.findall(qn("w:tr"))
        (role_cell,) = role_row.findall(qn("w:tc"))
        assert role_cell.find(f"{qn('w:tcPr')}/{qn('w:gridSpan')}").get(qn("w:val")) == "3"
        assert "".join(role_cell.itertext()) == role
        assert role_cell.find(f".//{qn('w:b')}") is not None
        cells = line_row.findall(qn("w:tc"))
        texts = ["".join(c.itertext()) for c in cells]
        assert [x.split(" ")[0] for x in texts] == ["שם", "תאריך", "חתימה"]
        assert all(x.endswith("_" * r2.SIGN_LINE) and len(c.findall(qn("w:p"))) == 1 for x, c in zip(texts, cells))
        assert {c.find(f"{qn('w:tcPr')}/{qn('w:tcW')}").get(qn("w:w")) for c in cells} == {str(int(6.0 * 567))}
        assert all(c.find(f"{qn('w:tcPr')}/{qn('w:noWrap')}") is not None for c in cells)
        assert all(r.find(f".//{qn('w:cantSplit')}") is not None for r in (role_row, line_row))


def test_the_line_shortens_rather_than_wrap_in_a_narrow_column():
    assert r2._sign_line("חתימה", 6.0, 10.0) == "_" * r2.SIGN_LINE
    narrow = r2._sign_line("חתימה", 4.0, 12.0)
    assert 6 <= len(narrow) < r2.SIGN_LINE
