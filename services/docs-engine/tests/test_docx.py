"""DOCX editor: run-aware patching over every story part."""

import copy
import io
import zipfile

import pytest
from docx import Document
from docx.shared import Inches
from lxml import etree

from app.docx import apply as docx_apply
from app.docx import textmap
from app.docx.package import Package, qn
from conftest import fixture_bytes, needs_soffice
from test_pdf_golden import PLAN

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _rtl_run(par, text, bold=False):
    run = par.add_run(text)
    rpr = run._r.get_or_add_rPr()
    rtl = etree.SubElement(rpr, qn("w:rtl"))
    del rtl
    if bold:
        etree.SubElement(rpr, qn("w:bCs"))
    fonts = etree.SubElement(rpr, qn("w:rFonts"))
    fonts.set(qn("w:cs"), "David")
    sz = etree.SubElement(rpr, qn("w:szCs"))
    sz.set(qn("w:val"), "28")
    return run


def make_docx() -> bytes:
    doc = Document()
    p = doc.add_paragraph()
    # The name split over three runs with different formatting, as Word does.
    _rtl_run(p, "פנייה למו", bold=True)
    _rtl_run(p, "סד לביטוח ")
    _rtl_run(p, "לאומי בכתב")
    doc.add_paragraph("על פי חוק הביטוח הלאומי")
    table = doc.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "שם: המוסד לביטוח לאומי"
    doc.sections[0].header.paragraphs[0].text = "המוסד לביטוח לאומי"
    doc.sections[0].footer.paragraphs[0].text = "טופס זה מנוסח בלשון זכר | בל/123 (04.2020)"
    deleted = doc.add_paragraph()
    d = etree.SubElement(deleted._p, qn("w:del"))
    r = etree.SubElement(d, qn("w:r"))
    t = etree.SubElement(r, qn("w:delText"))
    t.text = "המוסד לביטוח לאומי"
    buf = io.BytesIO()
    doc.save(buf)
    return add_textbox(buf.getvalue())


def add_textbox(data: bytes) -> bytes:
    """Add a text box in both mc:AlternateContent branches."""
    zin = zipfile.ZipFile(io.BytesIO(data))
    xml = zin.read("word/document.xml").decode("utf-8")
    box = (
        '<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
        '<mc:Choice Requires="wps"><w:drawing><w:txbxContent><w:p><w:r><w:t>מהמוסד לביטוח לאומי</w:t></w:r></w:p>'
        '</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent><w:p><w:r>'
        '<w:t>מהמוסד לביטוח לאומי</w:t></w:r></w:p></w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent>'
        '</w:r></w:p>'
    )
    xml = xml.replace("<w:sectPr", box + "<w:sectPr", 1)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            zout.writestr(info, xml if info.filename == "word/document.xml" else zin.read(info.filename))
    return out.getvalue()


def texts(data: bytes, branch=None):
    return [p.text for p in textmap.map_document(Package(data)) if branch is None or p.branch == branch]


def test_text_map_covers_all_story_parts_and_skips_deleted_text():
    data = make_docx()
    paras = textmap.map_document(Package(data))
    all_text = "\n".join(p.text for p in paras)
    assert "פנייה למוסד לביטוח לאומי בכתב" in all_text  # joined across runs
    assert any(p.part.startswith("word/header") and "המוסד" in p.text for p in paras)
    assert any(p.part.startswith("word/footer") for p in paras)
    assert sum(1 for p in paras if "מהמוסד" in p.text) == 2  # Choice and Fallback
    assert {p.branch for p in paras if "מהמוסד" in p.text} == {"choice", "fallback"}
    # w:delText is not text: only the header paragraph reads exactly as the name.
    assert [p.part.split("/")[1][:6] for p in paras if p.text == "המוסד לביטוח לאומי"] == ["header"]


def test_apply_everywhere_and_keep_run_formatting():
    data = make_docx()
    res = docx_apply.apply(data, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    out = res["_output"]
    t = "\n".join(texts(out))
    assert "פנייה לביטוח הלאומי בכתב" in t
    assert "שם: הביטוח הלאומי" in t
    assert t.count("מהביטוח הלאומי") == 2  # both AlternateContent branches
    assert "חוק הביטוח הלאומי" in t
    assert "המוסד לביטוח לאומי" not in t
    doc_xml = zipfile.ZipFile(io.BytesIO(out)).read("word/document.xml").decode("utf-8")
    assert "<w:delText>המוסד לביטוח לאומי</w:delText>" in doc_xml
    # The replacement lives in the run where the match started (bold cs, David, rtl).
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(out)).read("word/document.xml"))
    hit = next(t for t in root.iter(qn("w:t")) if t.text and "לביטוח הלאומי" in t.text and "פנייה" in t.text)
    rpr = hit.getparent().find(qn("w:rPr"))
    assert rpr.find(qn("w:rtl")) is not None and rpr.find(qn("w:bCs")) is not None
    assert rpr.find(qn("w:rFonts")).get(qn("w:cs")) == "David"


def test_untouched_parts_are_byte_identical():
    data = make_docx()
    out = docx_apply.apply(data, PLAN, {}, {}, previews=False)["_output"]
    zin, zout = zipfile.ZipFile(io.BytesIO(data)), zipfile.ZipFile(io.BytesIO(out))
    assert zin.namelist() == zout.namelist()
    for name in zin.namelist():
        if name in ("word/document.xml", "word/header1.xml", "docProps/core.xml"):
            continue
        assert zin.read(name) == zout.read(name), name


def test_docx_idempotent_and_decisions():
    data = make_docx()
    m = docx_apply.match(data, PLAN)
    choice = next(x for x in m["matches"] if x["text"] == "מהמוסד לביטוח לאומי")
    assert sum(1 for x in m["matches"] if x["text"] == "מהמוסד לביטוח לאומי") == 1  # Fallback not listed twice
    res = docx_apply.apply(data, PLAN, {choice["occurrence_id"]: "keep"}, {}, previews=False)
    t = "\n".join(texts(res["_output"]))
    assert t.count("מהמוסד לביטוח לאומי") == 2  # one decision covers both branches
    again = docx_apply.apply(res["_output"], PLAN, {choice["occurrence_id"]: "keep"}, {}, previews=False)
    assert again["changed"] is False


def test_insert_line_and_version_bump_from_fixture():
    data = fixture_bytes("t8422.docx")
    plan = copy.deepcopy(PLAN)
    plan["rules"] += [
        {"id": "r3", "type": "insert_line", "text": "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000",
         "placement": "above_footer_code"},
        {"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": True},
    ]
    res = docx_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    types = [o["type"] for o in res["ops"]]
    assert types.count("replace_text") == 2 and "insert_line" in types and "bump_version_label" in types
    t = "\n".join(texts(res["_output"]))
    assert "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000" in t and "10/2026" in t
    again = docx_apply.apply(res["_output"], plan, {}, {}, previews=False)
    assert again["changed"] is False and again["ops"] == []


def test_overlapping_rules_never_garble_the_text():
    """Two rules matching overlapping text: the longer edit wins, the other is
    reported, and the paragraph reads exactly as planned."""
    doc = Document()
    _rtl_run(doc.add_paragraph(), "פנייה למוסד לביטוח לאומי בכתב")
    buf = io.BytesIO()
    doc.save(buf)
    plan = {"rules": [
        {"id": "a", "type": "rename_entity", "find": "ביטוח לאומי", "replace": "XYZ", "morphology": "none"},
        {"id": "b", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
         "morphology": "he_definite_np"},
    ]}
    res = docx_apply.apply(buf.getvalue(), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert texts(res["_output"])[0] == "פנייה לביטוח הלאומי בכתב"
    assert [o["rule_id"] for o in res["ops"]] == ["b"]
    assert any(s["reason_code"] == "overlaps_other_edit" and s["rule_id"] == "a" for s in res["skipped"])
    assert res["qa"]["reason_codes"] == []


def test_partly_overlapping_rule_lowers_the_grade():
    """Rule b overlaps rule a only in part: b's change cannot be made in full,
    so it is reported as requested and the grade is yellow, never green."""
    doc = Document()
    _rtl_run(doc.add_paragraph(), "פנייה למוסד לביטוח לאומי בכתב")
    buf = io.BytesIO()
    doc.save(buf)
    plan = {"rules": [
        {"id": "a", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
         "morphology": "he_definite_np"},
        {"id": "b", "type": "rename_entity", "find": "פנייה למוסד", "replace": "בקשה לגוף", "morphology": "none"},
    ]}
    res = docx_apply.apply(buf.getvalue(), plan, {}, {}, previews=False)
    assert texts(res["_output"])[0] == "פנייה לביטוח הלאומי בכתב"
    lost = [s for s in res["skipped"] if s["rule_id"] == "b"]
    assert lost and lost[0]["reason_code"] == "overlaps_other_edit" and lost[0]["requested"] is True
    assert res["qa"]["grade"] == "yellow" and "overlaps_other_edit" in res["qa"]["reason_codes"]


def test_text_check_catches_a_garbled_patch(monkeypatch):
    """The QA re-reads the saved file: a patch that writes the wrong text
    must grade red, never green."""
    real = docx_apply.replace_span

    def garbling(para, start, end, new_text):
        return real(para, start, end, new_text[::-1])

    monkeypatch.setattr(docx_apply, "replace_span", garbling)
    res = docx_apply.apply(make_docx(), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "red"
    assert not next(c for c in res["qa"]["checks"] if c["id"] == "text")["ok"]
    assert "check_text" in res["qa"]["reason_codes"]


def test_version_bump_in_every_copy_with_inserted_line():
    """The form code in a footer and in both branches of a text box: every
    label is bumped, and the text check stays on with an inserted line."""
    doc = Document()
    _rtl_run(doc.add_paragraph(), "פנייה למוסד לביטוח לאומי")
    doc.sections[0].footer.paragraphs[0].text = "בל/123 (04.2020)"
    buf = io.BytesIO()
    doc.save(buf)
    zin = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
    xml = zin.read("word/document.xml").decode("utf-8")
    box = (
        '<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
        '<mc:Choice Requires="wps"><w:drawing><w:txbxContent><w:p><w:r><w:t>בל/123 (4.2020)</w:t></w:r></w:p>'
        '</w:txbxContent></w:drawing></mc:Choice><mc:Fallback><w:pict><w:txbxContent><w:p><w:r>'
        '<w:t>בל/123 (4.2020)</w:t></w:r></w:p></w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent>'
        '</w:r></w:p>'
    )
    xml = xml.replace("<w:sectPr", box + "<w:sectPr", 1)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            zout.writestr(info, xml if info.filename == "word/document.xml" else zin.read(info.filename))
    plan = copy.deepcopy(PLAN)
    plan["rules"] += [
        {"id": "r3", "type": "insert_line", "text": "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"},
        {"id": "r4", "type": "bump_version_label", "value": "10.2026"},
    ]
    res = docx_apply.apply(out.getvalue(), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    all_text = texts(res["_output"])
    assert all_text.count("בל/123 (10.2026)") == 3  # the footer and both copies of the text box
    assert all_text[-2:] == ["ניתן לפנות אלינו גם בוואטסאפ: 050-0000000", "בל/123 (10.2026)"]  # above the footer code
    assert sum(1 for o in res["ops"] if o["type"] == "bump_version_label") == 2  # footer + text box (once)
    text_check = next(c for c in res["qa"]["checks"] if c["id"] == "text")
    assert text_check["ok"] and text_check["detail"] == "every paragraph matches the plan"
    again = docx_apply.apply(res["_output"], plan, {}, {}, previews=False)
    assert again["changed"] is False and again["ops"] == []


def test_zip_bomb_and_dtd_are_refused():
    from app.errors import EngineError

    evil = io.BytesIO()
    with zipfile.ZipFile(evil, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>')
        z.writestr("[Content_Types].xml", "<Types/>")
    with pytest.raises(EngineError):
        docx_apply.apply(evil.getvalue(), PLAN, {}, {}, previews=False)
    bomb = io.BytesIO()
    with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("word/document.xml", "<x>" + "a" * 90_000_000 + "</x>")
    with pytest.raises(EngineError):
        Package(bomb.getvalue())


@needs_soffice
def test_docx_previews_render_through_libreoffice():
    res = docx_apply.apply(fixture_bytes("t8422.docx"), PLAN, {}, {}, previews=True)
    assert res["previews"] and res["previews"][0]["before_png"].startswith(b"\x89PNG")
    assert any(c["id"] == "render" for c in res["qa"]["checks"])


@needs_soffice
@pytest.mark.parametrize("name,title", [("t8425.doc", "מיזם ניסיוני לשילוב אוכלוסיה עם נכות בתעסוקה"),
                                        ("t8426.doc", "פירוט אוכלוסייה פוטנציאלית")])
def test_title_guess_skips_the_head_office_address(name, title):
    """t8425/t8426 (כללי folder): the address line "שד' ויצמן 13" is not a title."""
    from app import jobs
    from conftest import corpus_file

    path = corpus_file(name)
    if path is None:
        pytest.skip("BTL corpus not available")
    res = jobs.run("inspect", {"data": path.read_bytes(), "filename": name, "preview": False})
    assert res["title_guess"].startswith(title) and "ויצמן" not in res["title_guess"]


def test_full_name_left_unedited_lowers_the_grade():
    """t210/t90210: "המוסד לביטוח לאומיwww.btl.gov.il" must not come back green
    with the old name in it; another body ("…לביטוח סוציאלי") stays informational."""
    import io

    from docx import Document

    from app.docx import apply as docx_apply

    def docx(*paras):
        d = Document()
        for t in paras:
            d.add_paragraph(t)
        buf = io.BytesIO()
        d.save(buf)
        return buf.getvalue()

    plan = {"rules": [{"id": "r1", "type": "rename_entity", "find": "המוסד לביטוח לאומי",
                       "replace": "הביטוח הלאומי", "ambiguous": [{"pattern": "המוסד", "morphology": "he_definite_np"}]}]}
    res = docx_apply.apply(docx("טופס של המוסד לביטוח לאומי", "באתר האישי של המוסד לביטוח לאומיwww.btl.gov.il"),
                           plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow" and res["qa"]["reason_codes"] == ["name_unedited"], res["qa"]
    entry = next(s for s in res["skipped"] if s["reason_code"] == "name_unedited")
    assert entry["requested"] is True and entry["unedited"] == "glued"
    res = docx_apply.apply(docx("טופס של המוסד לביטוח לאומי", "בסניף של המוסד לביטוח סוציאלי באותה מדינה"),
                           plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green" and res["qa"]["reason_codes"] == [], res["qa"]
    assert any(s["reason_code"] == "no_replacement" and not s["requested"] for s in res["skipped"])


# ------------------------------------------------------------------ the emblem as an OLE object (t8422/t8424/t8425)

def test_an_ole_emblem_becomes_a_plain_picture_of_the_new_one():
    """t8422's emblem is an embedded OLE "Word picture" whose preview is the
    bare menorah: it is found, replaced by a picture of the new emblem at the
    same size with the Hebrew alt text, and the OLE object goes."""
    from app.docx import images

    data = fixture_bytes("t8422.docx")
    olds = [lg for lg in images.find_logos(Package(data)) if lg["kind"] == "old"]
    assert len(olds) == 1 and olds[0]["ole"] is True
    res = docx_apply.apply(data, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    (op,) = [o for o in res["ops"] if o["type"] == "replace_logo"]
    assert op["method"] == "ole_to_picture"
    out = Package(res["_output"])
    assert [lg["kind"] for lg in images.find_logos(out)] == ["new"]
    root = out.xml("word/document.xml")
    assert not list(root.iter(qn("w:object")))
    (shape,) = [s for s in root.iter(qn("v:shape")) if s.get("id", "").startswith("formy_logo_")]
    assert shape.get("alt") == "סמל הביטוח הלאומי" and "width:24.05pt" in shape.get("style")
    names = zipfile.ZipFile(io.BytesIO(res["_output"])).namelist()
    assert not any(n.startswith("word/embeddings/") for n in names)
    rels = out.xml("word/_rels/document.xml.rels")
    assert not any(r.get("Type", "").endswith("/oleObject") for r in rels)
    # Applied again, nothing is left to do.
    assert docx_apply.apply(res["_output"], PLAN, {}, {}, previews=False)["changed"] is False


def test_an_old_ole_emblem_left_in_place_is_never_green(monkeypatch):
    """Whatever happens to the replacement, a document still showing the old
    emblem, an OLE preview included, does not come back green."""
    monkeypatch.setattr(docx_apply, "_replace_logos", lambda *a, **k: [])
    res = docx_apply.apply(fixture_bytes("t8422.docx"), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] != "green" and "check_residual" in res["qa"]["reason_codes"], res["qa"]


@needs_soffice
@pytest.mark.parametrize("name", ["t8422.doc", "t8424.doc", "t8425.doc", "t8426.doc"])
def test_the_word_files_of_the_demo_library(name):
    """The demo plan on the demo library's four Word files: green, DOCX out,
    and the old emblem gone in every one (OLE in the first three)."""
    from app import jobs
    from app.docx import images
    from conftest import corpus_file
    from tools_plans import DEMO_PLAN

    path = corpus_file(name)
    if path is None:
        pytest.skip("BTL corpus not available")
    res = jobs.run("apply", {"data": path.read_bytes(), "filename": name, "plan": DEMO_PLAN, "decisions": {},
                             "previews": False})
    assert res["qa"]["grade"] == "green" and res["format"] == "docx" and res["converted_from"] == "doc", res["qa"]
    kinds = [lg["kind"] for lg in images.find_logos(Package(res["_output"]))]
    assert "old" not in kinds and "new" in kinds
    assert {o["type"] for o in res["ops"]} >= {"replace_text", "replace_logo", "insert_line", "bump_version_label"}


def test_libreoffice_profiles_draw_wingdings_from_opensymbol(tmp_path):
    from app import office

    office.symbol_fonts(tmp_path / "fresh")
    reg = (tmp_path / "fresh" / "user" / "registrymodifications.xcu").read_text("utf-8")
    assert reg.count("<value>OpenSymbol</value>") == len(office.SYMBOL_FONTS) and "<value>Wingdings</value>" in reg
    etree.fromstring(reg.encode("utf-8"))  # well-formed
    # An existing profile keeps its settings and gains the table once.
    existing = tmp_path / "old" / "user" / "registrymodifications.xcu"
    existing.parent.mkdir(parents=True)
    existing.write_text(office._XCU_HEAD + '<item oor:path="/x"><prop oor:name="y"><value>1</value></prop></item>\n'
                        "</oor:items>\n", "utf-8")
    office.symbol_fonts(tmp_path / "old")
    office.symbol_fonts(tmp_path / "old")
    text = existing.read_text("utf-8")
    assert 'oor:path="/x"' in text and text.count("formy0") == 1
    # and every profile ends with the security block, once: remote links blocked, links never updated, macros
    # off, any web request sent to a proxy that is not there; last, so it wins over what the profile had
    for t in (reg, text):
        assert t.count("BlockUntrustedRefererLinks") == 1 and t.count("ooInetProxyType") == 1
        assert t.rstrip().endswith(office._SECURITY + "</oor:items>")
        assert t.count("<value>127.0.0.1</value>") == 3 and t.count("<value>9</value>") == 3
        assert '<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value>' in t
        # 0 is never: Writer reads the value as its UpdateLinks (NEVER, MANUAL, AUTOMATIC); 2 updated them on load
        assert 'Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value>' in t
    # a profile that allows remote links and macros: the block after it wins
    loose = tmp_path / "loose" / "user" / "registrymodifications.xcu"
    loose.parent.mkdir(parents=True)
    loose.write_text(office._XCU_HEAD + office._setting(office._SCRIPTING, "BlockUntrustedRefererLinks", "false")
                     + office._setting(office._SCRIPTING, "MacroSecurityLevel", 0) + "</oor:items>\n", "utf-8")
    office.symbol_fonts(tmp_path / "loose")
    text = loose.read_text("utf-8")
    assert text.rstrip().endswith(office._SECURITY + "</oor:items>")
    assert text.index("<value>false</value>") < text.index(office._SECURITY)
    etree.fromstring(text.encode("utf-8"))


def _linked_picture_docx(url: str) -> bytes:
    """A Word file whose two pictures are links to `url` (VML and DrawingML)."""
    base = io.BytesIO()
    Document().save(base)
    zin = zipfile.ZipFile(io.BytesIO(base.getvalue()))
    pic = ('<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:20pt;height:20pt">'
           '<v:imagedata xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rIdX1"/>'
           '</v:shape></w:pict></w:r></w:p><w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.'
           'org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="254000" cy="254000"/><wp:docPr id="77" name="p"/>'
           '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://'
           'schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/'
           'drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="77" name="p"/><pic:cNvPicPr/></pic:nvPicPr>'
           '<pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
           'r:link="rIdX2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/>'
           '<a:ext cx="254000" cy="254000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
           '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>')
    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for info in zin.infolist():
            data = zin.read(info.filename)
            if info.filename == "word/document.xml":
                data = data.decode().replace("<w:sectPr", pic + "<w:sectPr", 1).encode()
            if info.filename == "word/_rels/document.xml.rels":
                data = data.decode().replace("</Relationships>", "".join(
                    f'<Relationship Id="{rid}" Type="{rel}" Target="{url}" TargetMode="External"/>'
                    for rid in ("rIdX1", "rIdX2")) + "</Relationships>").encode()
            z.writestr(info, data)
    return out.getvalue()


@needs_soffice
def test_converting_a_file_with_linked_pictures_makes_no_request(tmp_path):
    """SSRF: LibreOffice fetched a Word file's linked pictures while converting
    it, from inside the service. The DOCX copy it converts has no external
    links; a binary .doc keeps them, and LibreOffice 25.2 fetched them despite
    BlockUntrustedRefererLinks, so every web request now goes to a proxy that
    is not there."""
    import http.server
    import socketserver
    import subprocess
    import threading

    from app import office

    hits = []

    class Probe(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            hits.append(self.path)
            self.send_response(404)
            self.end_headers()

        def log_message(self, *a):
            pass

    srv = socketserver.TCPServer(("127.0.0.1", 0), Probe)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        docx = _linked_picture_docx(f"http://127.0.0.1:{srv.server_address[1]}/blip.png")
        (tmp_path / "in.docx").write_bytes(docx)
        # a .doc that keeps the links: made with a plain profile, not the engine's
        subprocess.run(["soffice", "--headless", f"-env:UserInstallation={(tmp_path / 'plain').as_uri()}",
                        "--convert-to", "doc:MS Word 97", "--outdir", str(tmp_path), str(tmp_path / "in.docx")],
                       capture_output=True, timeout=120, check=False)
        doc = (tmp_path / "in.doc").read_bytes()
        hits.clear()
        office.convert(docx, "docx", "pdf", pdfua=False)
        office.convert(docx, "docx", "doc")
        office.convert(doc, "doc", "pdf", pdfua=False)
        office.convert(doc, "doc", "docx")
        assert hits == []
    finally:
        srv.shutdown()


def test_no_spelling_of_an_external_relationship_reaches_libreoffice():
    """Review of batch 1: the filter was a pattern for one spelling. An element
    with a closing tag, a «>» inside an attribute value, or a prefixed element
    went through. The parts are now parsed; one with a DTD (an entity could
    spell «External») or one that does not parse is refused."""
    import io
    import zipfile

    from app import office
    from app.errors import EngineError

    ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    image = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"

    def package(rels: str) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("word/document.xml", "<w:document/>")
            z.writestr("word/_rels/document.xml.rels", rels)
        return buf.getvalue()

    for rels in (f'<Relationships xmlns="{ns}"><Relationship Id="a" Type="{image}" Target="http://10.0.0.1/x" '
                 'TargetMode="External"></Relationship></Relationships>',
                 f'<Relationships xmlns="{ns}"><Relationship Id="a" Type="{image}" Target="http://10.0.0.1/x?a>b" '
                 'TargetMode="External"/></Relationships>',
                 f'<r:Relationships xmlns:r="{ns}"><r:Relationship Id="a" Type="{image}" Target="http://10.0.0.1/x" '
                 'TargetMode="External"/></r:Relationships>'):
        copy = zipfile.ZipFile(io.BytesIO(office.local_only(package(rels))))
        assert "10.0.0.1" not in copy.read("word/_rels/document.xml.rels").decode()
    for rels in (f'<!DOCTYPE r [<!ENTITY e "External">]><Relationships xmlns="{ns}"><Relationship Id="a" '
                 f'Type="{image}" Target="http://10.0.0.1/x" TargetMode="&e;"/></Relationships>',
                 f'<Relationships xmlns="{ns}"><Relationship Id="a"'):
        with pytest.raises(EngineError) as err:
            office.local_only(package(rels))
        assert err.value.code == "corrupt_input"


_W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
_R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_A = "http://schemas.openxmlformats.org/drawingml/2006/main"


def _main_part(body: str, root: str = "document") -> str:
    return (f'<w:{root} xmlns:w="{_W}" xmlns:r="{_R}" xmlns:a="{_A}"><w:body><w:p>{body}</w:p></w:body>'
            f'</w:{root}>')


def test_a_hyperlink_a_picture_points_at_is_a_linked_picture():
    """Review of batch 2: hyperlinks were kept because what refers to them
    draws nothing, but LibreOffice finds a relationship by its Id whatever
    its Type says: a picture's r:link to a "hyperlink" loads it. A hyperlink
    stays only when nothing but hyperlinks refer to it in its own part (the
    one its Id is looked up for), in any encoding; when that part is missing
    or does not parse, its external hyperlinks go. Ids start again at rId1 in
    every part, so another part's rId1 (a header's picture) is no reason to
    drop a footer's link: such a file comes back as it was. A relationships
    part whose root is a relationship is refused (it crashed: no parent), and
    so is a part that does not inflate when a copy must be written (a 500
    before); one that is never read goes through as it was."""
    import io
    import zipfile

    from app import office
    from app.errors import EngineError

    ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    kind = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"

    def rels(*items: tuple[str, str, str]) -> str:
        return f'<Relationships xmlns="{ns}">' + "".join(
            f'<Relationship Id="{rid}" Type="{kind}{t}" Target="{target}"'
            + (' TargetMode="External"/>' if target.startswith("http") else "/>") for rid, t, target in items) \
            + "</Relationships>"

    link_l = ("rIdL", "hyperlink", "https://www.btl.gov.il")
    link_h = ("rIdH", "hyperlink", "http://169.254.169.254/x")
    blip = '<w:r><w:drawing><a:blip r:link="rIdH"/></w:drawing></w:r>'
    words = '<w:hyperlink r:id="rIdL"><w:r><w:t>BTL</w:t></w:r></w:hyperlink>'
    main = _main_part(words + blip)

    def package(parts: dict, stored: bool = False) -> bytes:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED) as z:
            for name, data in parts.items():
                z.writestr(name, data)
        return buf.getvalue()

    def part(data: bytes, name: str = "word/_rels/document.xml.rels") -> str:
        return zipfile.ZipFile(io.BytesIO(office.local_only(data))).read(name).decode()

    doc_rels = rels(link_l, link_h)
    for body in (main.encode(), "\ufeff".encode("utf-16-le") + main.encode("utf-16-le"),
                 ('<?xml version="1.0" encoding="IBM037"?>' + main).encode("cp037")):
        copy = part(package({"word/document.xml": body, "word/_rels/document.xml.rels": doc_rels}))
        assert "169.254" not in copy, body[:8]
    assert "www.btl.gov.il" in part(package({"word/document.xml": main, "word/_rels/document.xml.rels": doc_rels}))
    # a header's picture, through the header's own relationships
    header = package({"word/document.xml": _main_part(words), "word/_rels/document.xml.rels": rels(link_l),
                      "word/header1.xml": _main_part(blip, "hdr"), "word/_rels/header1.xml.rels": rels(link_h)})
    assert "169.254" not in part(header, "word/_rels/header1.xml.rels")
    assert "www.btl.gov.il" in part(header)
    # the same Id in two parts: the header's picture rId1 and the footer's link rId1; nothing changes
    footer_link = ('<w:hyperlink r:id="rId1"><w:r><w:t>BTL</w:t></w:r></w:hyperlink>')
    ordinary = package({"word/document.xml": _main_part(words), "word/_rels/document.xml.rels": rels(link_l),
                        "word/header1.xml": _main_part('<w:r><w:drawing><a:blip r:embed="rId1"/></w:drawing></w:r>',
                                                       "hdr"),
                        "word/_rels/header1.xml.rels": rels(("rId1", "image", "media/image1.png")),
                        "word/media/image1.png": b"\x89PNG" + b"A" * 64,
                        "word/footer1.xml": _main_part(footer_link, "ftr"),
                        "word/_rels/footer1.xml.rels": rels(("rId1", "hyperlink", "https://www.btl.gov.il/x"))})
    assert office.local_only(ordinary) == ordinary
    # nothing but hyperlinks refer to it: the same bytes
    only_words = package({"word/document.xml": _main_part(words), "word/_rels/document.xml.rels": rels(link_l)})
    assert office.local_only(only_words) == only_words
    # its part missing, or not parsing: no external hyperlink of it stays
    for parts in ({"word/_rels/document.xml.rels": doc_rels},
                  {"word/document.xml": "<w:document><a:blip r:link='rIdH'/>", "word/_rels/document.xml.rels": doc_rels}):
        assert "www.btl.gov.il" not in part(package(parts))
    with pytest.raises(EngineError) as err:
        office.local_only(package({"word/document.xml": main, "word/_rels/document.xml.rels":
                                   f'<Relationship xmlns="{ns}" Id="r1" Type="{kind}hyperlink" '
                                   'Target="http://169.254.169.254/x" TargetMode="External"/>'}))
    assert err.value.code == "corrupt_input"
    # a picture that does not inflate (a bad CRC): passed on as it was when nothing must change...
    def bad_crc(parts: dict) -> bytes:
        data = bytearray(package(parts, stored=True))
        data[data.index(b"AAAA")] ^= 1
        return bytes(data)

    kept = bad_crc({"word/document.xml": _main_part(words), "word/_rels/document.xml.rels": rels(link_l),
                    "word/media/image1.png": b"\x89PNG" + b"A" * 64})
    assert office.local_only(kept) == kept
    # ...refused (not a crash) when a copy without the remote picture must be written
    with pytest.raises(EngineError) as err:
        office.local_only(bad_crc({"word/document.xml": _main_part(words), "word/_rels/document.xml.rels":
                                   rels(link_l, ("rIdX", "image", "http://169.254.169.254/y")),
                                   "word/media/image1.png": b"\x89PNG" + b"A" * 64}))
    assert err.value.code == "corrupt_input"


def test_libreoffice_never_sees_a_files_remote_links():
    """A Word file's linked image (here the cloud metadata address), remote
    template and OLE link are left out of the copy LibreOffice converts; its
    hyperlinks stay, and so does every part. A file with none: the same bytes."""
    import io
    import zipfile

    from app import office

    rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"
    rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="'
            'http://schemas.openxmlformats.org/package/2006/relationships">'
            f'<Relationship Id="rId1" Type="{rel}styles" Target="styles.xml"/>'
            f'<Relationship Id="rId2" Type="{rel}image" Target="http://169.254.169.254/latest/meta-data/" '
            'TargetMode="External"/>'
            f'<Relationship Id="rId3" Type="{rel}hyperlink" Target="https://www.btl.gov.il" TargetMode="External"/>'
            f"<Relationship Id='rId4' TargetMode='External' Type='{rel}oleObject' Target='file://server/x.xls'/>"
            "</Relationships>")
    settings_rels = (f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                     f'<Relationship Id="rId9" Type="{rel}attachedTemplate" Target="https://evil.example/t.dotm" '
                     'TargetMode="External"/></Relationships>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", _main_part('<w:hyperlink r:id="rId3"><w:r><w:t>BTL</w:t></w:r></w:hyperlink>'))
        z.writestr("word/_rels/document.xml.rels", rels)
        z.writestr("word/_rels/settings.xml.rels", settings_rels)
    copy = zipfile.ZipFile(io.BytesIO(office.local_only(buf.getvalue())))
    doc_rels = copy.read("word/_rels/document.xml.rels").decode()
    assert "169.254" not in doc_rels and "oleObject" not in doc_rels
    assert "https://www.btl.gov.il" in doc_rels and 'Target="styles.xml"' in doc_rels
    assert "evil.example" not in copy.read("word/_rels/settings.xml.rels").decode()
    assert sorted(copy.namelist()) == sorted(zipfile.ZipFile(buf).namelist())
    plain = io.BytesIO()
    with zipfile.ZipFile(plain, "w") as z:
        z.writestr("word/document.xml", "<w:document/>")
        z.writestr("word/_rels/document.xml.rels", rels.replace(' TargetMode="External"', "").replace(
            " TargetMode='External'", ""))
    assert office.local_only(plain.getvalue()) == plain.getvalue()
    assert office.local_only(b"not a zip") == b"not a zip"


@needs_soffice
def test_a_wingdings_symbol_survives_conversion_and_draws(tmp_path):
    """t8426's ☞ (Wingdings F0C3) stays Wingdings in the DOCX and is drawn
    from OpenSymbol in our PDF, not as a box."""
    import pymupdf

    from app import office
    from conftest import corpus_file

    path = corpus_file("t8426.doc")
    if path is None:
        pytest.skip("BTL corpus not available")
    docx = office.convert(path.read_bytes(), "doc", "docx")
    xml = zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml").decode()
    assert 'w:sym w:font="Wingdings" w:char="f0c3"' in xml
    page = pymupdf.open(stream=office.convert(docx, "docx", "pdf"), filetype="pdf")[0]
    fonts = {s["font"] for b in page.get_text("rawdict")["blocks"] for ln in b.get("lines", []) for s in ln["spans"]
             if any(c["c"] == "\uf0c3" for c in s["chars"])}
    assert fonts == {"OpenSymbol"}, fonts


# ------------------------------------------------------------------ insert_line with nowhere to go (post-demo)

INSERT_RULE = {"id": "w", "type": "insert_line", "text": "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"}


def _plain_docx(*paras: str, footer: str | None = None) -> bytes:
    d = Document()
    for t in paras:
        d.add_paragraph(t)
    if footer is not None:
        d.sections[0].footer.paragraphs[0].text = footer
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_an_insert_with_no_form_code_and_no_footer_is_reported_not_dropped():
    """It came back "unchanged" (nothing else asked) or green with the line
    missing (another rule applied). Now it is a requested skip, as in PDF."""
    alone = docx_apply.apply(_plain_docx("פסקה ראשונה", "פסקה שנייה"), {"rules": [INSERT_RULE]}, {}, {},
                             previews=False)
    assert alone["qa"]["grade"] == "red" and alone["qa"]["reason_codes"] == ["insert_no_anchor"], alone["qa"]
    (skip,) = alone["skipped"]
    assert skip["requested"] and skip["rule_id"] == "w" and skip["text"] == INSERT_RULE["text"]
    rename = {"id": "n", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי"}
    mixed = docx_apply.apply(_plain_docx("פנייה למוסד לביטוח לאומי"), {"rules": [INSERT_RULE, rename]}, {}, {},
                             previews=False)
    assert mixed["qa"]["grade"] == "yellow" and mixed["qa"]["reason_codes"] == ["insert_no_anchor"], mixed["qa"]
    assert [o["type"] for o in mixed["ops"]] == ["replace_text"]


def test_an_insert_still_goes_by_the_form_code_or_the_footer_and_is_done_once():
    for data, part in ((_plain_docx("פסקה", "בל/123 (04.2026)"), "word/document.xml"),
                       (_plain_docx("פסקה", footer="חברת דוגמה בע\"מ"), "word/footer1.xml")):
        res = docx_apply.apply(data, {"rules": [INSERT_RULE]}, {}, {}, previews=False)
        assert res["qa"]["grade"] == "green" and [o["part"] for o in res["ops"]] == [part], res["qa"]
        again = docx_apply.apply(res["_output"], {"rules": [INSERT_RULE]}, {}, {}, previews=False)
        assert again["changed"] is False and again["skipped"] == [] and again["qa"]["grade"] == "unchanged"


# ------------------------------------------------------------------ where a Word line goes: every footer that prints

def _footer_doc(build) -> bytes:
    d = Document()
    d.add_paragraph("גוף הטופס")
    build(d)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _lines_by_part(data: bytes) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for p_ in textmap.map_document(Package(data)):
        if p_.branch != "fallback":
            out.setdefault(p_.part, []).append(p_.text)
    return out


def _insert(data: bytes) -> dict:
    res = docx_apply.apply(data, {"rules": [INSERT_RULE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    again = docx_apply.apply(res["_output"], {"rules": [INSERT_RULE]}, {}, {}, previews=False)
    assert again["changed"] is False and again["skipped"] == []
    return res


def _footer_types(data: bytes) -> dict[str, str]:
    """footer part -> the role the last section gives it."""
    import posixpath

    pkg = Package(data)
    rels = {r.get("Id"): posixpath.join("word", r.get("Target"))
            for r in pkg.xml("word/_rels/document.xml.rels").iter() if r.get("Id")}
    sect = list(pkg.xml("word/document.xml").iter(qn("w:sectPr")))[-1]
    return {rels[f.get(qn("r:id"))]: f.get(qn("w:type")) for f in sect.findall(qn("w:footerReference"))}


@pytest.mark.parametrize("first_made_first", [True, False])
def test_title_page_footers_both_get_the_line_whatever_their_file_names(first_made_first):
    """It used to go into footer1.xml only: the first-page footer (page 1
    only) or the default one (every page but the first), by creation order."""
    def build(d):
        s = d.sections[0]
        s.different_first_page_header_footer = True
        if first_made_first:
            s.first_page_footer.paragraphs[0].text = "עמוד השער"
            s.footer.paragraphs[0].text = "המשך המסמך"
        else:
            s.footer.paragraphs[0].text = "המשך המסמך"
            s.first_page_footer.paragraphs[0].text = "עמוד השער"

    data = _footer_doc(build)
    assert sorted(_footer_types(data).values()) == ["default", "first"]
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_every_page" and "not_on" not in op
    assert sorted(op["parts"]) == sorted(_footer_types(data))
    lines = _lines_by_part(docx_apply.apply(data, {"rules": [INSERT_RULE]}, {}, {}, previews=False)["_output"])
    for part in op["parts"]:
        assert lines[part][0] == INSERT_RULE["text"]  # above the footer's own line
    assert INSERT_RULE["text"] not in lines["word/document.xml"]


def test_even_and_odd_footers_both_get_the_line():
    def build(d):
        d.settings.odd_and_even_pages_header_footer = True
        d.sections[0].footer.paragraphs[0].text = "עמוד אי-זוגי"
        d.sections[0].even_page_footer.paragraphs[0].text = "עמוד זוגי"

    data = _footer_doc(build)
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_every_page" and len(op["parts"]) == 2
    assert sorted(_footer_types(data)[p] for p in op["parts"]) == ["default", "even"]


def test_a_section_inherits_the_footer_it_does_not_reference():
    from docx.enum.section import WD_SECTION

    def build(d):
        d.sections[0].footer.paragraphs[0].text = "כותרת תחתונה"
        d.add_section(WD_SECTION.NEW_PAGE)  # linked to the previous: no footer reference of its own
        d.add_paragraph("עמוד בסעיף השני")

    data = _footer_doc(build)
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_every_page" and len(op["parts"]) == 1  # one footer, both sections


def test_every_section_with_its_own_footer_gets_the_line():
    from docx.enum.section import WD_SECTION

    def build(d):
        d.sections[0].footer.paragraphs[0].text = "סעיף ראשון"
        second = d.add_section(WD_SECTION.NEW_PAGE)
        second.footer.is_linked_to_previous = False
        second.footer.paragraphs[0].text = "סעיף שני"

    data = _footer_doc(build)
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_every_page" and len(op["parts"]) == 2


def test_a_title_page_without_a_footer_of_its_own_is_said_so():
    """titlePg with no first-page footer: page 1 prints no footer, so the line
    is not on it, and the op says where it is not."""
    def build(d):
        s = d.sections[0]
        s.footer.paragraphs[0].text = "המשך המסמך"
        s.different_first_page_header_footer = True
        sect_pr = s._sectPr
        for ref in sect_pr.findall(qn("w:footerReference")):
            if ref.get(qn("w:type")) == "first":
                sect_pr.remove(ref)

    data = _footer_doc(build)
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_some_pages" and op["not_on"] == ["first"] and len(op["parts"]) == 1


def test_the_form_code_decides_where_the_line_goes():
    # in a footer (R2's forms): above the code, in every footer that prints
    from app.generate import r2

    spec = {"title": "טופס", "form_code": "בל/950", "version_label": "10.2026",
            "sections": [{"n": 1, "title": "פרטים", "rows": [[{"type": "text", "label": "שם"}]]}]}
    data, _ = r2.build_docx(spec)
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "footer_every_page"
    footer = _lines_by_part(docx_apply.apply(data, {"rules": [INSERT_RULE]}, {}, {}, previews=False)["_output"])[
        op["part"]]
    assert footer.index(INSERT_RULE["text"]) == footer.index("בל/ 950 (10.2026)") - 1
    # typed in the body (BTL's Word forms): once, above its last copy; the footer is left alone
    data = _plain_docx("עמוד 1", "בל/123 (04.2026)", "עמוד 2", "בל/123 (04.2026)", footer="חברת דוגמה בע\"מ")
    (op,) = _insert(data)["ops"]
    assert op["placement"] == "before_form_code" and op["parts"] == ["word/document.xml"]
    body = _lines_by_part(docx_apply.apply(data, {"rules": [INSERT_RULE]}, {}, {}, previews=False)["_output"])
    assert body["word/document.xml"][-2:] == [INSERT_RULE["text"], "בל/123 (04.2026)"]
    assert INSERT_RULE["text"] not in body["word/footer1.xml"]


def test_an_empty_footer_gets_a_right_to_left_line():
    def build(d):
        d.sections[0].footer.is_linked_to_previous = False  # an empty default footer

    data = _footer_doc(build)
    res = _insert(data)
    (op,) = res["ops"]
    root = Package(res["_output"]).xml(op["part"])
    (par,) = [p for p in root.iter(qn("w:p")) if "".join(p.itertext()) == INSERT_RULE["text"]]
    assert par.find(qn("w:pPr")).find(qn("w:bidi")) is not None
    assert par.find(qn("w:r")).find(qn("w:rPr")).find(qn("w:rtl")) is not None


# ------------------------------------------------------------------ a line added inside a text box or a table cell

def _framed_body_code() -> bytes:
    """The form code typed in a text box at the foot of the body (B's real
    Word #02: the box has a fixed size)."""
    d = Document()
    d.add_paragraph("גוף הטופס")
    p = d.add_paragraph()
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    box = etree.fromstring(
        f'<w:r xmlns:w="{w}" xmlns:v="urn:schemas-microsoft-com:vml"><w:pict><v:shape style="width:200pt;height:30pt">'
        f'<v:textbox><w:txbxContent><w:p><w:r><w:t>לבירורים: 02-0000000</w:t></w:r></w:p>'
        f'<w:p><w:r><w:t>בל/123 (04.2020)</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>')
    p._p.append(box)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _framed_footer_code() -> bytes:
    """The form code in a narrow footer cell (B's real Word #18)."""
    def build(d):
        footer = d.sections[0].footer
        footer.paragraphs[0].text = ""
        cells = footer.add_table(1, 2, Inches(6)).rows[0].cells
        cells[0].text = "בל/123 (04.2020)"
        cells[1].text = "רחוב הדוגמה 1"
    return _footer_doc(build)


@pytest.mark.parametrize("build, frame", [(_framed_body_code, "text_box"), (_framed_footer_code, "table_cell")])
def test_a_line_added_in_a_text_box_or_a_cell_asks_for_a_look(build, frame):
    res = docx_apply.apply(build(), {"rules": [INSERT_RULE]}, {}, {}, previews=False)
    (op,) = [o for o in res["ops"] if o["type"] == "insert_line"]
    assert op["caution"] == "insert_in_frame" and op["frames"] == [frame]
    assert res["qa"]["grade"] == "yellow" and res["qa"]["reason_codes"] == ["insert_in_frame"]
    assert docx_apply.INSERT_IN_FRAME_HE in res["qa"]["reasons_he"]
    assert INSERT_RULE["text"] in " ".join(p.text for p in textmap.map_document(Package(res["_output"])))
    assert res["skipped"] == []  # made, not skipped


def test_a_line_added_to_a_plain_footer_paragraph_stays_green():
    res = docx_apply.apply(_footer_doc(lambda d: setattr(d.sections[0].footer.paragraphs[0], "text",
                                                         "בל/123 (04.2020)")),
                           {"rules": [INSERT_RULE]}, {}, {}, previews=False)
    (op,) = [o for o in res["ops"] if o["type"] == "insert_line"]
    assert "caution" not in op and res["qa"]["grade"] == "green"


def _minimal_docx(**extra: bytes) -> bytes:
    import io
    import zipfile

    from docx import Document

    buf = io.BytesIO()
    Document().save(buf)
    src = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for i in src.infolist():
            data = src.read(i.filename)
            if i.filename in extra:
                data = extra.pop(i.filename)
            z.writestr(i.filename, data)
        for name, data in extra.items():
            z.writestr(name, data)
    return out.getvalue()


def test_a_macro_word_file_is_refused_with_its_reason():
    """A .docm renamed .docx (its VBA project, or only the macro-enabled main
    part): refused, with the way out in Hebrew. Word itself refuses it under
    that name; a plain .docx goes through."""
    import io
    import zipfile

    from app import formats
    from app.errors import EngineError

    plain = _minimal_docx()
    assert formats.sniff(plain, "a.docx") == "docx"
    types = zipfile.ZipFile(io.BytesIO(plain)).read("[Content_Types].xml").replace(
        b"wordprocessingml.document.main+xml", b"ms-word.document.macroEnabled.main+xml")
    for data in (_minimal_docx(**{"word/vbaProject.bin": b"\xd0\xcf\x11\xe0" + b"\0" * 64}),
                 _minimal_docx(**{"[Content_Types].xml": types})):
        with pytest.raises(EngineError) as err:
            formats.sniff(data, "a.docx")
        assert err.value.code == "unsupported_format" and "מאקרו" in err.value.message_he
    # Review of batch 1: a plain document with a macro-enabled workbook embedded in it is no .docm
    embedded = zipfile.ZipFile(io.BytesIO(plain)).read("[Content_Types].xml").replace(
        b"</Types>", b'<Override PartName="/word/embeddings/Book1.xlsm" '
                     b'ContentType="application/vnd.ms-excel.sheet.macroEnabled.12"/></Types>')
    data = _minimal_docx(**{"[Content_Types].xml": embedded, "word/embeddings/Book1.xlsm": b"PK\x03\x04" + b"\0" * 64,
                            "word/embeddings/vbaProject.bin": b"\0" * 8})
    assert formats.sniff(data, "a.docx") == "docx"


def test_a_password_protected_word_file_says_so():
    """A protected .docx is an OLE2 container holding EncryptedPackage: not a
    .doc to convert, but a file to open in Word first."""
    from app import formats
    from app.errors import EngineError

    data = formats.OLE2_MAGIC + b"\0" * 504 + "EncryptionInfo".encode("utf-16-le") + b"\0" * 50 + \
        formats.ENCRYPTED_PACKAGE + b"\0" * 2000
    with pytest.raises(EngineError) as err:
        formats.sniff(data, "a.docx")
    assert err.value.code == "encrypted" and err.value.message_he.startswith("הקובץ מוגן בסיסמה.")
    assert formats.sniff(formats.OLE2_MAGIC + b"\0" * 504 + formats.WORD_STREAM + b"\0" * 4096, "a.doc") == "doc"


def test_an_ole_file_that_is_no_word_document_is_refused_at_once():
    """A junk .doc (the OLE2 signature and noise), or an Excel file renamed
    .doc: LibreOffice read it as text, and /v1/template/analyze held a worker
    for 6 minutes on one. Without a WordDocument stream it is refused before
    LibreOffice sees it; a real .doc still goes through."""
    import os

    from app import formats, jobs
    from app.errors import EngineError

    junk = formats.OLE2_MAGIC + os.urandom(60000)
    for job in ("inspect", "template_analyze"):
        with pytest.raises(EngineError) as err:
            jobs.run(job, {"data": junk, "filename": "junk.doc"})
        assert err.value.code == "unsupported_format" and err.value.message_he == "הקובץ אינו מסמך Word תקין"
    assert formats.sniff(fixture_bytes("t8422.doc"), "t8422.doc") == "doc"
