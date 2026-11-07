"""A customer's own Word file as the template of a new form (E1): analysis,
insertion points, and the body spliced in with everything else kept."""

import copy
import hashlib
import io
import zipfile

import pytest
from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn as dqn
from docx.shared import Pt
from lxml import etree

from app.docx.package import Package, qn
from app.errors import EngineError
from app.generate import r2
from app.generate import template as T
from conftest import b64, fixture_bytes, needs_soffice

SPEC = {
    "title": "בקשה להחזר הוצאות נסיעה",
    "sections": [
        {"n": 1, "title": "פרטי המבקש", "rows": [
            [{"type": "text", "label": "שם משפחה"}, {"type": "text", "label": "שם פרטי"},
             {"type": "id_number", "label": "מספר זהות"}],
            [{"type": "date", "label": "תאריך הנסיעה"}, {"type": "choice", "label": "אמצעי", "options": ["אוטובוס", "רכבת"]}],
        ]},
        {"n": 2, "title": "ימי הנסיעה", "rows": [
            [{"type": "checkbox", "label": "יום ראשון"}, {"type": "checkbox", "label": "יום שני"}],
        ]},
    ],
    "declaration": "default",
    "signatures": [{"role": "החותם"}],
    "form_code": "בל/950",
    "version_label": "10.2026",
}
MARKER = "[[תוכן הטופס]]"


def _rtl(p) -> None:
    ppr = p._p.get_or_add_pPr()
    ppr.append(OxmlElement("w:bidi"))


def make_template(marker: str | None = MARKER, declaration: bool = True, signatures: bool = True,
                  font: str = "David", size: float = 12, line_360: bool = False, indent: bool = False,
                  grid_lines: bool = False, header_image: bool = False) -> bytes:
    d = Document()
    normal = d.styles["Normal"]
    normal.font.size = Pt(size)
    rpr = normal.element.get_or_add_rPr()
    rf = rpr.find(dqn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.insert(0, rf)
    for attr in ("w:ascii", "w:hAnsi", "w:cs"):
        rf.set(dqn(attr), font)
    szcs = OxmlElement("w:szCs")
    szcs.set(dqn("w:val"), str(int(size * 2)))
    rpr.append(szcs)
    if line_360:
        normal.paragraph_format.line_spacing = 1.5
    if indent:
        normal.paragraph_format.first_line_indent = Pt(18)
    sec = d.sections[0]
    sec.header.paragraphs[0].text = "עמותת הדוגמה – אגף השירות"
    if header_image:
        from app.pdf.logo import builtin_asset

        sec.header.paragraphs[0].add_run().add_picture(io.BytesIO(builtin_asset()), width=Pt(40))
    sec.footer.paragraphs[0].text = "רחוב הדוגמה 1, ירושלים | טלפון 02-0000000"
    if grid_lines:
        grid = sec._sectPr.find(dqn("w:docGrid"))
        if grid is None:
            grid = OxmlElement("w:docGrid")
            sec._sectPr.append(grid)
        grid.set(dqn("w:type"), "lines")
        grid.set(dqn("w:linePitch"), "360")
    for text in ("טופס בקשה", "יש למלא את הטופס בכתב יד ברור ולצרף את המסמכים הנדרשים."):
        p = d.add_paragraph(text)
        _rtl(p)
    d.paragraphs[0].runs[0].bold = True
    if marker:
        _rtl(d.add_paragraph(marker))
    if declaration:
        _rtl(d.add_paragraph("הצהרה: אני מצהיר/ה כי כל הפרטים שמסרתי נכונים ומלאים."))
    if signatures:
        t = d.add_table(rows=2, cols=3)
        for c, text in zip(t.rows[0].cells, ("שם", "תאריך", "חתימה")):
            c.text = text
    _rtl(d.add_paragraph("הערה: טופס שלא ימולא במלואו לא יטופל."))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _parts(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {n: z.read(n) for n in z.namelist()}


def _body(data: bytes) -> list:
    return list(etree.fromstring(_parts(data)["word/document.xml"]).find(qn("w:body")))


def _inserted(template: bytes, out: bytes, insert_at: str, count: int) -> list:
    point = T.load(template).resolve(insert_at)
    return _body(out)[point.child:point.child + count]


def _build(template: bytes, spec: dict | None = None, insert_at: str | None = None):
    info: dict = {}
    out, warnings = r2.build_docx(copy.deepcopy(spec or SPEC), template=template, info=info, insert_at=insert_at)
    return out, warnings, info["template"]


# ------------------------------------------------------------------ analysis (no LibreOffice)


def test_roles_and_the_suggested_insert_point():
    tpl = T.load(make_template())
    assert [(b.kind, b.role) for b in tpl.blocks] == [
        ("paragraph", "title"), ("paragraph", "fixed_text"), ("paragraph", "placeholder"),
        ("paragraph", "declaration"), ("table", "signatures"), ("paragraph", "fixed_text")]
    assert tpl.suggest() == "b2:replace"
    assert T.load(make_template(marker=None)).suggest() == "b2:before"  # before the declaration
    assert T.load(make_template(marker=None, declaration=False)).suggest() == "b2:before"  # the signatures
    assert T.load(make_template(marker=None, declaration=False, signatures=False)).suggest() == "end"


@pytest.mark.parametrize("marker", ["{{תוכן}}", "[[content]]", "  [[תוכן הטופס]] "])
def test_marker_forms(marker):
    assert T.load(make_template(marker=marker)).suggest() == "b2:replace"


def test_text_that_merely_mentions_brackets_is_no_marker():
    tpl = T.load(make_template(marker="ראו סעיף [[3]] להלן"))
    assert tpl.blocks[2].role != "placeholder"


def test_insert_points_cover_every_block_and_the_end():
    tpl = T.load(make_template())
    ids = [p["id"] for p in tpl.points()]
    assert ids == ["b0:before", "b1:before", "b2:replace", "b2:before", "b3:before", "b4:before", "b5:before", "end"]
    assert all(p["label_he"] for p in tpl.points())


def test_fonts_and_page_geometry():
    tpl = T.load(make_template(font="David", size=12))
    assert tpl.fonts["family"] == "David" and tpl.fonts["size_pt"] == 12.0
    assert tpl.fonts["inherited_family"] == "David"
    geo = tpl.geometry()
    assert geo.width_pt == pytest.approx(612, abs=1)  # python-docx's default page is Letter
    assert geo.text_width_cm == pytest.approx((geo.width_pt - geo.left_pt - geo.right_pt) / 72 * 2.54)


def test_analyze_without_libreoffice(monkeypatch):
    from app import office

    monkeypatch.setattr(office, "soffice_available", lambda: False)
    res = T.analyze(make_template(header_image=True))
    assert res["suggested_insert_at"] == "b2:replace"
    assert res["header"]["has_logo"] is True and res["footer"]["has_logo"] is False
    assert "עמותת הדוגמה" in res["header"]["text"] and "ירושלים" in res["footer"]["text"]
    assert res["has_declaration"] and res["has_signatures"]
    assert res["fonts"] == {"family": "David", "size_pt": 12.0}
    assert res["page_size"] == "Letter" and res["page"]["orientation"] == "portrait"
    assert {p["kind"] for p in res["parts"]} == {"title", "fixed_text", "placeholder", "declaration", "signatures"}
    assert res["pages"] == [] and any(w.startswith("pdf_unavailable") for w in res["warnings"])
    assert [b["id"] for b in res["blocks"]] == ["b0", "b1", "b2", "b3", "b4", "b5"]


def _with_header_xml(runs_xml: str) -> bytes:
    """The template with its header paragraph's runs replaced."""
    template = make_template()
    pkg = Package(template)
    part = next(n for n in pkg.names if n.startswith("word/header"))
    root = pkg.xml(part)
    p = root.find(qn("w:p"))
    for r in p.findall(qn("w:r")):
        p.remove(r)
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    for el in etree.fromstring(f'<x xmlns:w="{w}">{runs_xml}</x>'):
        p.append(el)
    pkg.mark_dirty(part)
    return pkg.save()


def test_a_page_count_typed_as_text_is_reported(monkeypatch):
    from app import office

    monkeypatch.setattr(office, "soffice_available", lambda: False)
    template = _with_header_xml("<w:r><w:t xml:space='preserve'>עמוד 1 מתוך 4</w:t></w:r>")
    assert T.load(template).static_page_counts() == ["עמוד 1 מתוך 4"]
    assert "static_page_count: עמוד 1 מתוך 4" in T.analyze(template)["warnings"]


def test_page_numbers_from_fields_are_not_reported():
    simple = ("<w:r><w:t xml:space='preserve'>עמוד </w:t></w:r>"
              "<w:fldSimple w:instr=' PAGE '><w:r><w:t>1</w:t></w:r></w:fldSimple>"
              "<w:r><w:t xml:space='preserve'> מתוך </w:t></w:r>"
              "<w:fldSimple w:instr=' NUMPAGES '><w:r><w:t>4</w:t></w:r></w:fldSimple>")
    complex_ = ("<w:r><w:t xml:space='preserve'>עמוד </w:t></w:r>"
                "<w:r><w:fldChar w:fldCharType='begin'/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r>"
                "<w:r><w:fldChar w:fldCharType='separate'/></w:r><w:r><w:t>1</w:t></w:r>"
                "<w:r><w:fldChar w:fldCharType='end'/></w:r>"
                "<w:r><w:t xml:space='preserve'> מתוך </w:t></w:r>"
                "<w:r><w:fldChar w:fldCharType='begin'/></w:r><w:r><w:instrText> NUMPAGES </w:instrText></w:r>"
                "<w:r><w:fldChar w:fldCharType='separate'/></w:r><w:r><w:t>4</w:t></w:r>"
                "<w:r><w:fldChar w:fldCharType='end'/></w:r>")
    for runs in (simple, complex_):
        assert T.load(_with_header_xml(runs)).static_page_counts() == []


# ------------------------------------------------------------------ insertion


def test_every_other_part_stays_byte_identical():
    template = make_template(header_image=True)
    out, warnings, tinfo = _build(template)
    check = tinfo["check"]
    assert check["ok"], check["problems"]
    assert tinfo["insert_at"] == "b2:replace"
    a, b = _parts(template), _parts(out)
    assert set(a) == set(b)
    assert sorted(n for n in a if a[n] != b[n]) == ["docProps/core.xml", "word/document.xml"]
    assert check["blocks_kept"] == check["blocks_total"] == len(_body(template)) - 1  # the marker went
    assert any(w.startswith("form_code_not_placed") for w in warnings)


def test_the_templates_blocks_stay_xml_identical_and_in_order():
    template = make_template()
    for insert_at in ("b2:replace", "b2:before", "b3:before", "b1:after", "end", "b0:before"):
        out, _w, tinfo = _build(template, insert_at=insert_at)
        assert tinfo["check"]["ok"], (insert_at, tinfo["check"]["problems"])
        old = [etree.tostring(el, method="c14n") for el in _body(template)]
        new = [etree.tostring(el, method="c14n") for el in _body(out)]
        kept, at = 0, 0
        for o in old:  # found in order
            if o in new[at:]:
                at = new.index(o, at) + 1
                kept += 1
        assert kept == len(old) - 1, insert_at  # all but the marker: replaced, or removed
        assert tinfo["check"]["markers_removed"] == ([] if insert_at == "b2:replace" else ["b2"]), insert_at


def test_where_the_body_lands():
    template = make_template()
    texts = lambda data: ["".join(el.itertext()).strip() for el in _body(data)]  # noqa: E731
    out, _w, _t = _build(template, insert_at="b2:replace")
    t = texts(out)
    assert MARKER not in t
    assert t.index("בקשה להחזר הוצאות נסיעה") > t.index("יש למלא את הטופס בכתב יד ברור ולצרף את המסמכים הנדרשים.")
    assert t.index("הצהרה: אני מצהיר/ה כי כל הפרטים שמסרתי נכונים ומלאים.") > t.index("בקשה להחזר הוצאות נסיעה")
    for insert_at in ("b2:before", "b2:after"):  # beside the marker: it goes all the same
        t = texts(_build(template, insert_at=insert_at)[0])
        assert MARKER not in t and t.index("בקשה להחזר הוצאות נסיעה") < t.index("הצהרה: אני מצהיר/ה כי כל הפרטים "
                                                                              "שמסרתי נכונים ומלאים.")
    out, _w, _t = _build(template, insert_at="end")
    body = _body(out)
    assert body[-1].tag == qn("w:sectPr")
    assert "".join(body[-2].itertext()) == ""  # the body's end mark, before the section properties
    assert texts(out).index("בקשה להחזר הוצאות נסיעה") > texts(out).index("הערה: טופס שלא ימולא במלואו לא יטופל.")


@pytest.mark.parametrize("bad", ["b99:before", "x", "b1:inside", "b4:replace"])
def test_a_wrong_insert_point_is_refused(bad):
    with pytest.raises(EngineError) as exc:
        _build(make_template(), insert_at=bad)
    assert exc.value.status == 400


def test_the_body_is_right_to_left_and_valid():
    template = make_template()
    out, _w, tinfo = _build(template)
    new = _inserted(template, out, "b2:replace", tinfo["check"]["inserted"])
    paras = [p for el in new for p in el.iter(qn("w:p"))]
    assert len(paras) > 40
    assert all(p.find(qn("w:pPr")) is not None and p.find(qn("w:pPr")).find(qn("w:bidi")) is not None for p in paras)
    tables = [t for el in new for t in el.iter(qn("w:tbl"))]
    rtl = [t for t in tables if t.find(qn("w:tblPr")).find(qn("w:bidiVisual")) is not None]
    assert len(rtl) >= len(tables) - 2  # the ID boxes run left to right
    from test_generate import _assert_schema_order

    _assert_schema_order(etree.fromstring(_parts(out)["word/document.xml"]))


def test_the_body_fits_the_templates_text_column():
    template = make_template()
    geo = T.load(template).geometry()
    column = (geo.width_pt - geo.left_pt - geo.right_pt) * 20
    out, _w, tinfo = _build(template)
    for el in _inserted(template, out, "b2:replace", tinfo["check"]["inserted"]):
        if el.tag == qn("w:tbl"):
            width = int(el.find(qn("w:tblPr")).find(qn("w:tblW")).get(qn("w:w")))
            assert width <= column + 1, (width, column)
    assert column < 18 * 567  # narrower than our own page's column: the widths really followed


def _run_fonts(els) -> set:
    out = set()
    for el in els:
        for r in el.iter(qn("w:r")):
            rf = r.find(qn("w:rPr")).find(qn("w:rFonts")) if r.find(qn("w:rPr")) is not None else None
            out.add(rf.get(qn("w:cs")) if rf is not None else None)
    return out


def test_the_body_takes_the_templates_font_and_size():
    template = make_template(font="David", size=12)
    out, _w, tinfo = _build(template)
    new = _inserted(template, out, "b2:replace", tinfo["check"]["inserted"])
    assert _run_fonts(new) == {None, r2.SYMBOL_FONT, r2.BADGE_FONT}  # David by inheritance; □ and ❶ named
    sizes = {r.find(qn("w:rPr")).find(qn("w:sz")).get(qn("w:val")) for el in new for r in el.iter(qn("w:r"))}
    assert "36" in sizes  # the 15 pt title at 1.2 (12 pt text)
    assert "20" in sizes  # the 8.5 pt labels at 1.2 = 10.2 pt


def test_text_set_in_another_font_than_the_defaults_is_followed():
    """A template converted from .doc names its font run by run; its
    defaults are the converter's (here: no default paragraph style at all)."""
    template = make_template(font="Times New Roman")
    pkg = Package(template)
    styles = pkg.xml("word/styles.xml")
    for s in styles.findall(qn("w:style")):
        if s.get(qn("w:default")):
            del s.attrib[qn("w:default")]
    pkg.mark_dirty("word/styles.xml")
    root = pkg.xml("word/document.xml")
    for r in root.iter(qn("w:r")):
        rpr = r.find(qn("w:rPr"))
        if rpr is None:
            rpr = etree.SubElement(r, qn("w:rPr"))
            r.insert(0, rpr)
        rf = etree.SubElement(rpr, qn("w:rFonts"))
        rpr.insert(0, rf)
        for attr in ("w:ascii", "w:hAnsi", "w:cs"):
            rf.set(qn(attr), "Tahoma")
    pkg.mark_dirty("word/document.xml")
    template = pkg.save()
    tpl = T.load(template)
    assert tpl.fonts["family"] == "Tahoma" and tpl.fonts["inherited_family"] != "Tahoma"
    out, _w, tinfo = _build(template)
    new = _inserted(template, out, "b2:replace", tinfo["check"]["inserted"])
    assert _run_fonts(new) == {"Tahoma", r2.SYMBOL_FONT, r2.BADGE_FONT}


def test_single_spacing_no_indent_and_no_grid_for_the_body():
    template = make_template(line_360=True, indent=True, grid_lines=True)
    out, _w, tinfo = _build(template)
    new = _inserted(template, out, "b2:replace", tinfo["check"]["inserted"])
    for p in (p for el in new for p in el.iter(qn("w:p"))):
        ppr = p.find(qn("w:pPr"))
        sp = ppr.find(qn("w:spacing"))
        assert sp.get(qn("w:line")) is not None
        if sp.get(qn("w:lineRule")) == "auto":
            assert sp.get(qn("w:line")) == "240"
        ind = ppr.find(qn("w:ind"))
        assert ind is not None and ind.get(qn("w:firstLine")) == "0"
        assert ppr.find(qn("w:snapToGrid")).get(qn("w:val")) == "0"
    assert tinfo["check"]["ok"]


def test_bookmark_ids_stay_unique():
    template = make_template()
    pkg = Package(template)
    root = pkg.xml("word/document.xml")
    p = root.find(qn("w:body")).find(qn("w:p"))
    for tag in ("w:bookmarkStart", "w:bookmarkEnd"):
        bm = etree.SubElement(p, qn(tag))
        bm.set(qn("w:id"), "9003")
        if tag == "w:bookmarkStart":
            bm.set(qn("w:name"), "customer_mark")
    pkg.mark_dirty("word/document.xml")
    template = pkg.save()
    out, _w, tinfo = _build(template)
    ids = [bm.get(qn("w:id")) for bm in etree.fromstring(_parts(out)["word/document.xml"]).iter(qn("w:bookmarkStart"))]
    assert len(ids) == len(set(ids)) and "9003" in ids
    assert tinfo["check"]["ok"]


def test_the_templates_declaration_and_signatures_are_not_doubled():
    out, warnings, _t = _build(make_template())
    text = "".join(etree.fromstring(_parts(out)["word/document.xml"]).itertext())
    assert text.count("הצהרה") == 1 and "החותם" not in text
    assert any(w.startswith("declaration_in_template") for w in warnings)
    assert any(w.startswith("signatures_in_template") for w in warnings)
    out, warnings, _t = _build(make_template(declaration=False, signatures=False))
    text = "".join(etree.fromstring(_parts(out)["word/document.xml"]).itertext())
    assert "הצהרה: " in text and "החותם" in text and r2.DEFAULT_DECLARATION in text
    assert not any(w.startswith(("declaration_in_template", "signatures_in_template")) for w in warnings)


def _build_roles(template: bytes, roles: dict | None, spec: dict | None = None):
    info: dict = {}
    out, warnings = r2.build_docx(copy.deepcopy(spec or SPEC), template=template, info=info,
                                  parts={"roles": roles} if roles is not None else None)
    return out, warnings, info["template"]


def test_the_persons_marks_decide_the_templates_own_parts():
    """C1-24: the engine read its own roles and never the person's marks, so a
    block marked «טקסט קבוע», or the declaration and signatures swapped, did
    nothing while the API said it was applied. The marks now come first."""
    template = make_template(marker=None)  # b2 declaration, b3 signatures (table), b4 a closing note
    tpl = T.load(template)
    assert [b.role for b in tpl.blocks[2:5]] == ["declaration", "signatures", "fixed_text"]
    base, base_w, base_t = _build(template)
    for roles in ({}, {"b2": "declaration", "b3": "signatures"}):  # nothing new: the very same bytes
        same, w, t = _build_roles(template, roles)
        assert same == base and w == base_w and t == base_t
    # the declaration is only text: the spec's is drawn, the body goes before the signatures
    out, warnings, tinfo = _build_roles(template, {"b2": "fixed_text"})
    text = "".join(etree.fromstring(_parts(out)["word/document.xml"]).itertext())
    assert r2.DEFAULT_DECLARATION in text and "החותם" not in text
    assert not any(w.startswith("declaration_in_template") for w in warnings)
    assert any(w.startswith("signatures_in_template") for w in warnings)
    assert tinfo["insert_at"] == "b3:before"
    # neither is the template's: both the spec's are drawn, at the end
    out, warnings, tinfo = _build_roles(template, {"b2": "fixed_text", "b3": "fixed_text"})
    text = "".join(etree.fromstring(_parts(out)["word/document.xml"]).itertext())
    assert r2.DEFAULT_DECLARATION in text and "החותם" in text and tinfo["insert_at"] == "end"
    # a closing note the person marks as the signature part; an unknown block is said
    out, warnings, tinfo = _build_roles(template, {"b2": "fixed_text", "b3": "fixed_text", "b4": "signatures",
                                                   "b99": "declaration"})
    assert tinfo["insert_at"] == "b4:before" and "block_unknown: b99" in warnings
    assert any(w.startswith("signatures_in_template") for w in warnings)


def test_roles_outside_the_persons_kinds_are_refused(client):
    r = client.post("/v1/generate", json={"spec": SPEC, "template_b64": b64(make_template()),
                                          "roles": {"b2": "placeholder"}})
    assert r.status_code == 400 and r.json()["error"]["code"] == "bad_request" and "roles" in r.json()["error"]["message"]


def test_a_follow_up_changes_the_body_only():
    template = make_template(header_image=True)
    first, _w, _t = _build(template)
    spec = copy.deepcopy(SPEC)
    spec["sections"][0]["rows"].append([{"type": "phone", "label": "טלפון נייד"}])
    spec["title"] = "בקשה להחזר הוצאות נסיעה (מעודכן)"
    second, _w, tinfo = _build(template, spec)
    assert tinfo["check"]["ok"]
    a, b, c = _parts(template), _parts(first), _parts(second)
    for name in a:
        if name not in ("word/document.xml", "docProps/core.xml"):
            assert a[name] == b[name] == c[name], name
    assert "טלפון נייד" in "".join(etree.fromstring(c["word/document.xml"]).itertext())
    assert "(מעודכן)" in c["docProps/core.xml"].decode("utf-8")


def test_a_marker_that_ends_a_section_keeps_the_break():
    template = make_template()
    pkg = Package(template)
    root = pkg.xml("word/document.xml")
    body = root.find(qn("w:body"))
    marker = [p for p in body.findall(qn("w:p")) if "".join(p.itertext()) == MARKER][0]
    sect = copy.deepcopy(body.find(qn("w:sectPr")))
    marker.find(qn("w:pPr")).append(sect)
    pkg.mark_dirty("word/document.xml")
    template = pkg.save()
    out, _w, tinfo = _build(template, insert_at="b2:replace")
    assert tinfo["check"]["ok"], tinfo["check"]["problems"]
    kept = [p for p in _body(out) if p.tag == qn("w:p") and p.find(qn("w:pPr")) is not None
            and p.find(qn("w:pPr")).find(qn("w:sectPr")) is not None]
    assert len(kept) == 1 and "".join(kept[0].itertext()) == ""


def test_the_check_catches_a_changed_part():
    template = make_template()
    out, _w, tinfo = _build(template)
    point = T.load(template).resolve(tinfo["insert_at"])
    parts = _parts(out)
    parts["word/styles.xml"] = parts["word/styles.xml"].replace(b"</w:styles>", b"<!-- x --></w:styles>")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n, d in parts.items():
            z.writestr(n, d)
    check = T.check(template, buf.getvalue(), point, tinfo["check"]["inserted"])
    assert not check["ok"] and "part changed: word/styles.xml" in check["problems"]


def test_a_doc_template_is_refused_by_generate():
    from app import jobs

    with pytest.raises(EngineError) as exc:
        jobs.run("generate", {"spec": SPEC, "template": b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 600})
    assert exc.value.code == "unsupported_format"


# ------------------------------------------------------------------ our own page: unchanged


def test_without_a_template_the_output_is_the_one_of_0_5_3_1(monkeypatch):
    """The parts of a form on our own page, byte for byte as engine 0.5.3.1
    wrote them (the zip container is left out: its deflate depends on zlib),
    but for the declaration's word (with the gender note it reads "אני
    מצהיר"; 0.5.3.1 always wrote "מצהיר/ה") and the signer rows' layout: put
    those two back and the bytes are 0.5.3.1's."""
    from test_generate import SPEC as GSPEC

    def digest(docx: bytes) -> str:
        h = hashlib.sha256()
        for name, data in sorted(_parts(docx).items()):
            h.update(name.encode() + b"\0" + data)
        return h.hexdigest()

    now, _ = r2.build_docx(copy.deepcopy(GSPEC))
    with monkeypatch.context() as m:
        m.setattr(r2, "DEFAULT_DECLARATION_MASCULINE", r2.DEFAULT_DECLARATION)
        m.setattr(r2, "signature_block", _signature_block_0_5_3_1)
        then, _ = r2.build_docx(copy.deepcopy(GSPEC))
    assert digest(then) == GOLDEN_0_5_3_1
    a, b = _parts(then), _parts(now)
    assert [n for n in a if a[n] != b[n]] == ["word/document.xml"]


def _signature_block_0_5_3_1(doc, signatures, gap_pt=0.0):
    """signature_block() as 0.5.3.1 drew it: one row, the role and three
    cells of label + line (narrow: "תאריך" and "חתימה" wrapped above theirs).
    `gap_pt` (0.5.3.15) is 0 in the plain layout this test builds."""
    assert not gap_pt
    sigs = signatures or [{"role": "המבקש"}]
    tables = []
    for sig in sigs[:6]:
        role = str(sig.get("role") or "").strip()
        t = r2._table(doc, 1, 4, [3.2, 5.0, 5.0, 4.8], rtl=True, borders=False)
        cells = t.rows[0].cells
        r2._row_height(t.rows[0], 0.9)
        r2._cell_text(cells[0], role, size=10, bold=True)
        for c, lab in zip(cells[1:], ("שם", "תאריך", "חתימה")):
            p = c.paragraphs[0]
            r2._rtl_paragraph(p, space_after=0)
            r2._run(p, f"{lab} ", size=10)
            r2._run(p, "_" * 16, size=10, rtl=False)
            r2._valign(c, "bottom")
        tables.append(t)
    return tables


def test_the_default_declaration_follows_the_gender_note():
    from test_generate import SPEC as GSPEC

    def declaration(spec: dict, template: bytes | None = None) -> str:
        out, _ = r2.build_docx(copy.deepcopy(spec), template=template)
        return next(t for t in (_texts(out)) if t.startswith("הצהרה:"))

    assert declaration(GSPEC).startswith("הצהרה: אני מצהיר כי")  # our page carries the gender note
    no_note = {**GSPEC, "template": {"gender_note": ""}}
    assert declaration(no_note).startswith("הצהרה: אני מצהיר/ה כי")
    spec = {**SPEC, "declaration": "default"}
    plain = make_template(declaration=False, signatures=False)
    assert declaration(spec, plain).startswith("הצהרה: אני מצהיר/ה כי")
    pkg = Package(plain)
    footer = next(n for n in pkg.names if n.startswith("word/footer"))
    root = pkg.xml(footer)
    root.find(f".//{qn('w:t')}").text = "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד"
    pkg.mark_dirty(footer)
    assert declaration(spec, pkg.save()).startswith("הצהרה: אני מצהיר כי")
    custom = {**spec, "declaration": "אני מצהיר/ה שקראתי את ההוראות."}
    assert declaration(custom, pkg.save()) == "הצהרה: אני מצהיר/ה שקראתי את ההוראות."  # as written


GOLDEN_0_5_3_1 = "243883a3119ae3a0fd1fa2472b7b841ddd822c184553ad878414585c5e9daec6"


def test_form_code_prefix():
    spec = copy.deepcopy(SPEC)
    spec["form_code"] = "950"
    norm, _ = r2._normalize(spec, dict(r2.DEFAULT_TEMPLATE))
    assert norm["form_code"] == "בל/950"
    norm, _ = r2._normalize(spec, {**r2.DEFAULT_TEMPLATE, "form_code_prefix": ""})
    assert norm["form_code"] == "950"


# ------------------------------------------------------------------ with LibreOffice


@needs_soffice
def test_analyze_renders_pages_and_boxes():
    res = T.analyze(make_template(header_image=True))
    assert res["page_count"] == 1 and len(res["pages"]) == 1
    assert res["pages"][0]["png"][:8] == b"\x89PNG\r\n\x1a\n"
    boxes = [b for b in res["blocks"] if b["role"] != "empty"]
    assert all(b["page"] == 1 and b["box"] for b in boxes)
    tops = [b["box"][1] for b in boxes]
    assert tops == sorted(tops)
    assert all(0 <= v <= 1 for b in boxes for v in b["box"])
    assert res["suggested_region"]["page"] == 1 and res["suggested_region"]["box"]
    kinds = {p["kind"] for p in res["parts"]}
    assert {"header", "footer", "placeholder", "declaration", "signatures"} <= kinds
    assert not res["warnings"]


@needs_soffice
def test_generate_with_a_template_renders_a_tagged_pdf():
    res = r2.generate(copy.deepcopy(SPEC), make_template(header_image=True))
    assert res["template"]["check"]["ok"] and res["template"]["insert_at"] == "b2:replace"
    assert res["page_count"] >= 1 and res["tagged"]
    import pymupdf

    d = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    text = "".join(p.get_text() for p in d)
    assert "עמותת הדוגמה" in text or "הדוגמה" in text
    assert d.metadata["title"] == SPEC["title"]


@needs_soffice
def test_template_analyze_endpoint_converts_a_doc(client):
    from app import office

    doc = office.convert(make_template(), "docx", "doc")
    r = client.post("/v1/template/analyze", json={"input_b64": b64(doc), "filename": "t.doc"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["converted_from"] == "doc" and body["docx_b64"]
    import base64

    docx = base64.b64decode(body["docx_b64"])
    assert body["template_sha256"] == hashlib.sha256(docx).hexdigest()
    assert body["suggested_insert_at"] == "b2:replace"
    assert body["pages"] and body["pages"][0]["png_b64"]
    g = client.post("/v1/generate", json={"spec": SPEC, "template_b64": body["docx_b64"],
                                          "insert_at": body["suggested_insert_at"]})
    assert g.status_code == 200, g.text
    gb = g.json()
    assert gb["template"]["check"]["ok"] and gb["docx_b64"] and gb["pdf_b64"]


def test_the_fixture_templates_without_libreoffice():
    """The two templates under tests/fixtures (also used by tools/smoke.py)."""
    letterhead = T.load(fixture_bytes("template-letterhead-marker.docx"))
    assert letterhead.suggest() == "b5:replace" and letterhead.static_page_counts() == ["עמוד 1 מתוך 4"]
    assert letterhead.fonts["family"] == "Arial"  # its text's font, not the converter's defaults
    neutral = T.load(fixture_bytes("template-neutral.docx"))
    assert neutral.suggest() == "b3:before"
    assert [b.role for b in neutral.blocks][3:5] == ["declaration", "signatures"]
    assert neutral.header_footer("header")[0]["has_image"]


@needs_soffice
def test_the_fixture_templates_over_http(client):
    tpl = fixture_bytes("template-letterhead-marker.docx")
    body = client.post("/v1/template/analyze", json={"input_b64": b64(tpl), "filename": "t.docx"}).json()
    assert body["suggested_insert_at"] == "b5:replace" and "static_page_count: עמוד 1 מתוך 4" in body["warnings"]
    assert body["docx_b64"] is None and body["template_sha256"] == hashlib.sha256(tpl).hexdigest()
    doc = client.post("/v1/template/analyze", json={"input_b64": b64(fixture_bytes("t8422.doc")),
                                                    "filename": "t8422.doc", "previews": False}).json()
    assert doc["converted_from"] == "doc" and doc["docx_b64"] and doc["pages"] == [] and doc["blocks"]


# ------------------------------------------------------------------ approvals in a template (#2)

def _with_approval() -> dict:
    spec = copy.deepcopy(SPEC)
    spec["sections"].append({"n": 3, "title": "אישור הממונה", "signer": "ממונה ישיר",
                             "rows": [[{"type": "text", "label": "הערות הממונה"}]]})
    return spec


def _texts(data: bytes) -> list[str]:
    return [" ".join(" ".join("".join(t.text or "" for t in p.iter(qn("w:t"))).split()) for p in el.iter(qn("w:p")))
            for el in _body(data)]


def _at(texts: list[str], needle: str) -> int:
    return next(i for i, t in enumerate(texts) if needle in t)


def test_approvals_go_after_the_templates_own_declaration_and_signatures():
    template = make_template()
    out, warnings, tinfo = _build(template, _with_approval())
    assert tinfo["insert_at"] == "b2:replace" and tinfo["signers_at"] == "b4:after"
    check = tinfo["check"]
    assert check["ok"], check["problems"]
    assert [i["at"] for i in check["insertions"]] == ["b2:replace", "b4:after"]
    assert check["blocks_kept"] == check["blocks_total"] == len(_body(template)) - 1
    t = _texts(out)
    order = [_at(t, "פרטי המבקש"), _at(t, "הצהרה: אני מצהיר/ה כי כל הפרטים שמסרתי נכונים ומלאים."),
             _at(t, "שם תאריך חתימה"), _at(t, "אישור הממונה"), _at(t, "ממונה ישיר שם"),
             _at(t, "הערה: טופס שלא ימולא במלואו לא יטופל.")]
    assert order == sorted(order), order
    assert not any("החותם" in x for x in t)  # the template signs for the applicant
    assert any(w.startswith("signatures_in_template") for w in warnings)


def test_without_a_declaration_or_signatures_in_the_template_approvals_follow_the_body():
    template = make_template(declaration=False, signatures=False)
    out, _w, tinfo = _build(template, _with_approval())
    assert tinfo["signers_at"] is None and tinfo["check"]["ok"]
    t = _texts(out)
    order = [_at(t, "פרטי המבקש"), _at(t, "הצהרה: "), _at(t, "החותם שם"), _at(t, "אישור הממונה"),
             _at(t, "ממונה ישיר שם"), _at(t, "הערה: טופס שלא ימולא במלואו לא יטופל.")]
    assert order == sorted(order), order


def test_a_body_placed_after_the_templates_signatures_keeps_its_approvals():
    out, _w, tinfo = _build(make_template(), _with_approval(), insert_at="end")
    assert tinfo["signers_at"] is None and tinfo["check"]["ok"]
    t = _texts(out)
    assert _at(t, "שם תאריך חתימה") < _at(t, "פרטי המבקש") < _at(t, "אישור הממונה") < _at(t, "ממונה ישיר שם")


def test_without_signers_a_template_gets_one_insertion_as_before():
    out, _w, tinfo = _build(make_template())
    assert tinfo["signers_at"] is None and len(tinfo["check"]["insertions"]) == 1


# ------------------------------------------------------------------ markers the body does not replace

def test_a_marker_the_body_moved_away_from_is_removed():
    """D: the person drags the content area off the marker, to before the
    declaration. The marker is a placeholder: it never prints."""
    template = make_template()
    out, _w, tinfo = _build(template, insert_at="b3:before")
    check = tinfo["check"]
    assert check["ok"], check["problems"]
    assert check["markers_removed"] == ["b2"] and [i["at"] for i in check["insertions"]] == ["b3:before"]
    t = _texts(out)
    assert not any(MARKER in x for x in t)
    assert _at(t, "פרטי המבקש") < _at(t, "הצהרה: אני מצהיר/ה כי כל הפרטים שמסרתי נכונים ומלאים.")
    assert _at(t, "יש למלא את הטופס בכתב יד ברור") < _at(t, "פרטי המבקש")
    assert check["blocks_kept"] == check["blocks_total"] == len(_body(template)) - 1


def test_every_marker_but_the_one_replaced_is_removed():
    template = make_template(marker="{{תוכן}}")
    pkg = Package(template)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    second = copy.deepcopy([p for p in body.findall(qn("w:p")) if "".join(p.itertext()) == "{{תוכן}}"][0])
    second.find(f".//{qn('w:t')}").text = "[[תוכן הטופס]]"
    body.find(qn("w:sectPr")).addprevious(second)
    pkg.mark_dirty("word/document.xml")
    template = pkg.save()
    tpl = T.load(template)
    assert [b.id for b in tpl.blocks if b.role == "placeholder"] == ["b2", "b6"]
    out, _w, tinfo = _build(template)
    assert tinfo["insert_at"] == "b2:replace" and tinfo["check"]["markers_removed"] == ["b6"]
    assert tinfo["check"]["ok"], tinfo["check"]["problems"]
    assert not any("{{תוכן}}" in x or "[[תוכן הטופס]]" in x for x in _texts(out))


def test_a_marker_that_ends_a_section_is_emptied_not_removed():
    template = make_template()
    pkg = Package(template)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    marker = [p for p in body.findall(qn("w:p")) if "".join(p.itertext()) == MARKER][0]
    marker.find(qn("w:pPr")).append(copy.deepcopy(body.find(qn("w:sectPr"))))
    pkg.mark_dirty("word/document.xml")
    template = pkg.save()
    out, _w, tinfo = _build(template, insert_at="b3:before")
    assert tinfo["check"]["ok"], tinfo["check"]["problems"]
    assert tinfo["check"]["markers_removed"] == ["b2"]
    breaks = [p for p in _body(out) if p.tag == qn("w:p") and p.find(qn("w:pPr")) is not None
              and p.find(qn("w:pPr")).find(qn("w:sectPr")) is not None]
    assert len(breaks) == 1 and "".join(breaks[0].itertext()) == ""
