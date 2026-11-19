"""Word templates (R4 #6): a full form told from a letterhead, lists and
checklists kept whole, a region with real height, blocks left out or printed
as the header/footer, and symbols LibreOffice cannot draw never shown as boxes."""

import io
import zipfile

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn as dqn
from lxml import etree

from app.docx.package import Package, qn
from app.generate import r2, symbols
from app.generate import template as T
from conftest import needs_soffice

SPEC = {"title": "בקשה לדוגמה", "sections": [{"title": "פרטים", "rows": [[{"type": "text", "label": "שם"}]]}]}


def _rtl(p):
    ppr = p._p.get_or_add_pPr()
    ppr.append(OxmlElement("w:bidi"))


def _numbered(d, num_id: str):
    """A paragraph in list `num_id` (python-docx's default numbering has none: added by hand)."""
    p = d.add_paragraph()
    ppr = p._p.get_or_add_pPr()
    numpr = OxmlElement("w:numPr")
    ilvl, nid = OxmlElement("w:ilvl"), OxmlElement("w:numId")
    ilvl.set(dqn("w:val"), "0")
    nid.set(dqn("w:val"), num_id)
    numpr.append(ilvl)
    numpr.append(nid)
    ppr.append(numpr)
    return p


def clerk_sheet() -> bytes:
    """A full form: a title, a checklist (box bullets) under its lead-in, fill-in lines, a footer
    with Wingdings 2 icons."""
    d = Document()
    sec = d.sections[0]
    sec.header.paragraphs[0].text = "הביטוח הלאומי – המשרד הראשי"
    fp = sec.footer.paragraphs[0]
    fp.add_run("טלפון 02-0000000 ")
    sym = OxmlElement("w:sym")
    sym.set(dqn("w:font"), "Wingdings 2")
    sym.set(dqn("w:char"), "F027")
    run = fp.add_run()
    run._r.append(sym)
    sym2 = OxmlElement("w:sym")
    sym2.set(dqn("w:font"), "Wingdings 2")
    sym2.set(dqn("w:char"), "F050")  # a check mark: has an equivalent
    run2 = fp.add_run()
    run2._r.append(sym2)
    sym3 = OxmlElement("w:sym")
    sym3.set(dqn("w:font"), "Wingdings 2")
    sym3.set(dqn("w:char"), "F029")  # a file icon: no equivalent, left out
    run3 = fp.add_run()
    run3._r.append(sym3)
    _rtl(d.add_paragraph("דף עזר לפקיד"))
    _rtl(d.add_paragraph("רשימת מסמכים – סמן ליד כל מסמך שהתקבל:"))
    for item in ("תעודת לידה", "אפוסטיל", "דרכון"):
        p = _numbered(d, "7")
        p.add_run(item)
    for label in ("שם מלא", "תאריך לידה", "כתובת", "טלפון"):
        _rtl(d.add_paragraph(f"{label}: ________________________"))
    buf = io.BytesIO()
    d.save(buf)
    pkg = Package(buf.getvalue())
    # a box bullet for list 7
    numbering = (b'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering '
                 b'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum '
                 b'w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\xef\x81\xaf"/>'
                 b'<w:rPr><w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/></w:rPr></w:lvl></w:abstractNum>'
                 b'<w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>')
    if pkg.has("word/numbering.xml"):
        pkg.write_part("word/numbering.xml", numbering)
    return pkg.save() if pkg.has("word/numbering.xml") else buf.getvalue()


def letterhead() -> bytes:
    d = Document()
    sec = d.sections[0]
    sec.header.paragraphs[0].text = "עיריית הדוגמה – אגף השירות לתושב"
    sec.footer.paragraphs[0].text = "רחוב הדקל 12 · טלפון 03-0000000"
    _rtl(d.add_paragraph("בקשה לרישיון"))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_a_full_form_and_a_letterhead():
    assert T._document_kind(T.Template(clerk_sheet())) == "full_form"
    assert T._document_kind(T.Template(letterhead())) == "letterhead"


def test_a_checklist_stays_whole():
    tpl = T.Template(clerk_sheet())
    members = [b for b in tpl.blocks if b.group]
    assert [b.text for b in members][0].startswith("רשימת מסמכים") and len(members) == 4
    assert {b.group_kind for b in members} == {"checklist"} and members[0].group_first
    point_ids = {p["id"] for p in tpl.points()}
    assert f"{members[0].id}:before" in point_ids
    assert not any(f"{b.id}:before" in point_ids for b in members[1:])
    # an insert point stored inside it moves before the whole list
    tpl.resolve(f"{members[2].id}:before")
    assert tpl.moved == (f"{members[2].id}:before", f"{members[0].id}:before")


def test_blocks_left_out_and_moved_into_the_header():
    data = clerk_sheet()
    tpl = T.Template(data)
    title = tpl.blocks[0]
    fills = [b.id for b in tpl.blocks if "____" in b.text]
    groups = [(tpl.resolve("end"), [])]
    groups, moves, warnings = T.part_options(tpl, groups, remove=fills, header=[title.id])
    assert warnings == [] and [m[0].id for m in moves] == [title.id]
    out, check = T.insert_groups(tpl, groups, moves=moves)
    assert check["ok"], check["problems"]
    z = zipfile.ZipFile(io.BytesIO(out))
    body = etree.fromstring(z.read("word/document.xml"))
    text = "".join(t.text or "" for t in body.iter(qn("w:t")))
    assert "____" not in text and "דף עזר לפקיד" not in text
    header = next(n for n in z.namelist() if n.startswith("word/header") and n.endswith(".xml"))
    assert "דף עזר לפקיד" in "".join(t.text or "" for t in etree.fromstring(z.read(header)).iter(qn("w:t")))
    _g, _m, warnings = T.part_options(tpl, groups, remove=["b999"])
    assert warnings == ["block_unknown: b999"]


def test_symbols_libreoffice_cannot_draw():
    data = clerk_sheet()
    warn = symbols.report(data)
    assert warn == ["missing_glyphs: Wingdings 2 (3 characters, footer); 1 with no equivalent are left out of "
                    "the preview and the PDF"]
    assert symbols.report(data, dropped_only=True) == warn
    copy_ = symbols.render_copy(data)
    footer = next(n for n in zipfile.ZipFile(io.BytesIO(copy_)).namelist() if n.startswith("word/footer"))
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(copy_)).read(footer))
    assert not list(root.iter(qn("w:sym")))
    drawn = "".join(t.text or "" for t in root.iter(qn("w:t")))
    assert "\u2714" in drawn and "\u260e" in drawn  # the check mark and the telephone, drawn
    assert symbols.render_copy(letterhead()) == letterhead()  # nothing to do: the same bytes
    assert zipfile.ZipFile(io.BytesIO(data)).read(footer) != zipfile.ZipFile(io.BytesIO(copy_)).read(footer)


@needs_soffice
def test_the_analysis_of_a_full_form():
    a = T.analyze(clerk_sheet(), previews=False)
    assert a["document_kind"] == "full_form" and a["body_area"]
    assert any(w.startswith("missing_glyphs: Wingdings 2") for w in a["warnings"])
    region = a["suggested_region"]
    assert region and region["box"][3] - region["box"][1] >= T.MIN_REGION
    footer = next(p for p in a["parts"] if p["kind"] == "footer" and p["page"] == region["page"])
    assert region["box"][3] <= footer["box"][1] + 0.001  # never into the footer
    last = [b for b in a["blocks"] if b["box"]][-1]
    assert last["box"][3] <= next(p for p in a["parts"] if p["kind"] == "footer" and p["page"] == last["page"])["box"][1] + 0.01


@needs_soffice
def test_a_letterhead_region_is_the_free_body():
    a = T.analyze(letterhead(), previews=False)
    assert a["document_kind"] == "letterhead"
    box = a["suggested_region"]["box"]
    assert box[3] - box[1] > 0.5  # the page's free body, not a strip


@needs_soffice
def test_generate_with_the_body_left_out():
    data = clerk_sheet()
    tpl = T.Template(data)
    res = r2.generate(SPEC, template=data, insert_at="end", parts={"remove_blocks": [b.id for b in tpl.blocks]},
                      previews=False)
    assert res["template"]["check"]["ok"]
    assert any(w.startswith("missing_glyphs") for w in res["warnings"])


def test_a_footer_whose_symbols_all_have_equivalents_is_not_reported():
    """The clerk sheet's footer: Wingdings 2 telephone (F027) and printer
    (F036) icons, drawn as ☎ and 🖨 in Noto Sans Symbols2: nothing is left
    out, so the analysis says nothing about them."""
    d = Document()
    fp = d.sections[0].footer.paragraphs[0]
    for code in ("F027", "F036"):
        sym = OxmlElement("w:sym")
        sym.set(dqn("w:font"), "Wingdings 2")
        sym.set(dqn("w:char"), code)
        fp.add_run()._r.append(sym)
    buf = io.BytesIO()
    d.save(buf)
    data = buf.getvalue()
    assert symbols.report(data, dropped_only=True) == []
    assert symbols.report(data) == ["missing_glyphs: Wingdings 2 (2 characters, footer)"]
    copy_ = zipfile.ZipFile(io.BytesIO(symbols.render_copy(data)))
    footer = next(n for n in copy_.namelist() if n.startswith("word/footer"))
    drawn = "".join(t.text or "" for t in etree.fromstring(copy_.read(footer)).iter(qn("w:t")))
    assert drawn == "\u260e\U0001f5a8"


WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"


def _box_anchor(docpr_id: int = 10, dy: int = 578485, cy: int = 552450):
    """A floating text box with no wrapping, by default 1.24" below its paragraph and 0.6" tall (the
    production clerk sheet's); `dy`, `cy` in EMU."""
    anchor = etree.fromstring(
        f'<wp:anchor xmlns:wp="{WP}" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" '
        'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
        '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
        f'<wp:positionV relativeFrom="paragraph"><wp:posOffset>{dy}</wp:posOffset></wp:positionV>'
        f'<wp:extent cx="2078355" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
        f'<wp:docPr id="{docpr_id}" name="Text Box {docpr_id}"/></wp:anchor>')
    drawing = OxmlElement("w:drawing")
    drawing.append(anchor)
    return drawing


def boxed_header_sheet(lead: int = 0, footer: bool = False, plain_first: bool = False,
                       box: tuple[int, int] = (578485, 552450)) -> bytes:
    """A header whose lines are a floating text box with no wrapping, reaching
    1.24" below its paragraph (the production clerk sheet's), over a 1" top
    margin; `lead` empty lines, then two body paragraphs. `footer`: a footer
    line; `plain_first`: a first page with a header of its own, a plain line."""
    d = Document()
    sec = d.sections[0]
    sec.header.paragraphs[0].add_run()._r.append(_box_anchor(dy=box[0], cy=box[1]))
    if footer:
        sec.footer.paragraphs[0].text = "רחוב הדקל 12 · טלפון 03-0000000"
    if plain_first:
        sec.different_first_page_header_footer = True
        sec.first_page_header.paragraphs[0].text = "הביטוח הלאומי"
    for _ in range(lead):
        _rtl(d.add_paragraph())
    _rtl(d.add_paragraph("שליחת מייל להורה/ הורים"))
    _rtl(d.add_paragraph("גוף הטופס"))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_a_block_moved_into_a_header_starts_below_its_floating_boxes():
    """A body block a person marks as the header goes below the header's own
    text boxes, which take no room: an empty line of their height comes first,
    so the header grows instead of drawing the block under them."""
    data = boxed_header_sheet()
    tpl = T.Template(data)
    block = next(b for b in tpl.blocks if "שליחת מייל" in b.text)
    groups, moves, warnings = T.part_options(tpl, [(tpl.resolve("end"), [])], header=[block.id])
    assert warnings == []
    out, check = T.insert_groups(tpl, groups, moves=moves)
    assert check["ok"], check["problems"]
    z = zipfile.ZipFile(io.BytesIO(out))
    header = next(n for n in z.namelist() if n.startswith("word/header") and n.endswith(".xml"))
    paras = etree.fromstring(z.read(header)).findall(qn("w:p"))
    spacer, moved = paras[-2], paras[-1]
    assert "שליחת מייל" in "".join(t.text or "" for t in moved.iter(qn("w:t")))
    sp = spacer.find(f"{qn('w:pPr')}/{qn('w:spacing')}")
    assert sp.get(qn("w:lineRule")) == "exact"
    # the box ends 89 pt below its paragraph; the header's own line is about 13 pt
    assert 60 * 20 <= int(sp.get(qn("w:line"))) <= 89 * 20


def test_a_header_box_over_the_body_is_reported():
    tpl = T.Template(boxed_header_sheet())
    (warning,) = tpl.header_overlaps()
    assert warning.startswith("header_overlaps_body: header") and "cm below where the text starts" in warning
    assert T.Template(clerk_sheet()).header_overlaps() == []  # a header of plain lines takes its own room


def test_a_block_moved_into_a_footer_stays_clear_of_its_page_fixed_boxes():
    """A footer whose contact box is fixed on the page just above the footer's
    own line: a block moved to the footer's top leaves room under itself, so
    the footer grows up past the box instead of over it."""
    d = Document()
    sec = d.sections[0]
    page_h = sec.page_height.pt
    fp = sec.footer.paragraphs[0]
    fp.add_run("טלפון 02-0000000")
    run = fp.add_run()
    box_top = page_h - sec.footer_distance.pt - 13.0 - 30.0  # 30 pt above the footer's line
    anchor = etree.fromstring(
        f'<wp:anchor xmlns:wp="{WP}" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" '
        'behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
        '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>'
        f'<wp:positionV relativeFrom="page"><wp:posOffset>{int(box_top * 12700)}</wp:posOffset></wp:positionV>'
        f'<wp:extent cx="2078355" cy="{int(24 * 12700)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
        '<wp:docPr id="11" name="Text Box 11"/></wp:anchor>')
    drawing = OxmlElement("w:drawing")
    drawing.append(anchor)
    run._r.append(drawing)
    _rtl(d.add_paragraph("גוף הטופס"))
    _rtl(d.add_paragraph("רחוב הדוגמה 1, ירושלים"))
    buf = io.BytesIO()
    d.save(buf)
    tpl = T.Template(buf.getvalue())
    block = next(b for b in tpl.blocks if "רחוב הדוגמה" in b.text)
    groups, moves, warnings = T.part_options(tpl, [(tpl.resolve("end"), [])], footer=[block.id])
    out, check = T.insert_groups(tpl, groups, moves=moves)
    assert check["ok"], check["problems"]
    z = zipfile.ZipFile(io.BytesIO(out))
    footer = next(n for n in z.namelist() if n.startswith("word/footer") and n.endswith(".xml"))
    paras = etree.fromstring(z.read(footer)).findall(qn("w:p"))
    moved, spacer = paras[0], paras[1]
    assert "רחוב הדוגמה" in "".join(t.text or "" for t in moved.iter(qn("w:t")))
    sp = spacer.find(f"{qn('w:pPr')}/{qn('w:spacing')}")
    assert sp.get(qn("w:lineRule")) == "exact" and int(sp.get(qn("w:line"))) >= 30 * 20  # past the box's top


def _generated(out: bytes):
    """The generated package, its body and its last section's header/footer parts by (kind, type)."""
    z = zipfile.ZipFile(io.BytesIO(out))
    doc = etree.fromstring(z.read("word/document.xml"))
    rels = {r.get("Id"): "word/" + r.get("Target") for r in etree.fromstring(z.read("word/_rels/document.xml.rels"))}
    sp = doc.find(f"{qn('w:body')}/{qn('w:sectPr')}")
    refs = {(etree.QName(r).localname[:6], r.get(qn("w:type"))): rels[r.get(qn("r:id"))]
            for r in sp if etree.QName(r).localname in ("headerReference", "footerReference")}
    return z, doc.find(qn("w:body")), sp, refs


def _exact_pt(p) -> float | None:
    sp = p.find(f"{qn('w:pPr')}/{qn('w:spacing')}") if p.tag == qn("w:p") else None
    return int(sp.get(qn("w:line"))) / 20 if sp is not None and sp.get(qn("w:lineRule")) == "exact" else None


def test_pages_after_the_first_start_below_the_header_boxes():
    """The template's header boxes reach below where its text starts (its own
    page 2 is drawn under them, in Word too). In a form generated in it the
    pages after the first show a copy of the header that ends in an empty
    line as deep as the boxes, so the form starts below them there; the
    first page keeps the file's header and footer (a different first page),
    so the template's own lines on it stay where the file put them. The
    margins and the template's own parts never change."""
    data = boxed_header_sheet(lead=6, footer=True)
    tpl = T.Template(data)
    (clear,) = tpl.header_clearance()
    assert clear is not None and clear[0] > 72.0 + 30  # the box ends ~89 pt below its paragraph, past the 72 pt margin
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="end")
    note = next(w for w in warnings if w.startswith("body_moved_below_header: header"))
    assert "pages after the first start" in note
    assert not any("page 1" in w for w in warnings)  # eight lines come first: the form starts below the boxes
    z, body, sp, refs = _generated(out)
    original = zipfile.ZipFile(io.BytesIO(data))
    assert refs["header", "first"] == clear[1] and z.read(clear[1]) == original.read(clear[1])
    grown = refs["header", "default"]
    assert grown != clear[1] and f'PartName="/{grown}"' in z.read("[Content_Types].xml").decode()
    paras = etree.fromstring(z.read(grown)).findall(qn("w:p"))
    own = etree.fromstring(original.read(clear[1])).findall(qn("w:p"))
    assert len(paras) == len(own) + 1 and 60 <= _exact_pt(paras[-1]) <= 89
    # the first page's footer: a part of its own (as Word writes one per reference), the same lines
    assert refs["footer", "first"] != refs["footer", "default"]
    assert etree.tostring(etree.fromstring(z.read(refs["footer", "first"]))) == \
        etree.tostring(etree.fromstring(z.read(refs["footer", "default"])))
    drawings = [pr.get("id") for n in z.namelist() if n.startswith("word/") and n.endswith(".xml")
                for pr in etree.fromstring(z.read(n)).iter(qn("wp:docPr"))]
    assert len(drawings) == len(set(drawings)) == 2  # the copy's text box numbered anew
    assert sp.find(qn("w:titlePg")) is not None
    assert sp.find(qn("w:pgMar")).get(qn("w:top")) == "1440"  # the margins as the file has them
    assert T.Template(data).header_clearance() == [clear]  # the template is untouched
    again, _w = r2.build_docx(dict(SPEC), template=data, insert_at="end")
    assert again == out
    # a template whose header takes its own room: nothing of this
    plain = T.Template(clerk_sheet())
    assert plain.header_clearance() == [None]
    _out, plain_warnings = r2.build_docx(dict(SPEC), template=clerk_sheet())
    assert not any(w.startswith("body_moved_below_header") for w in plain_warnings)


def test_a_form_starting_under_the_first_pages_boxes_starts_below_them():
    """A form that starts on the first page above the boxes' bottom: an empty
    line of the difference before it, the template's own lines untouched."""
    data = boxed_header_sheet()
    (clear,) = T.Template(data).header_clearance()
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="b0:before")
    assert any(w.startswith("body_moved_below_header: page 1 (the form starts") for w in warnings)
    _z, body, _sp, refs = _generated(out)
    assert abs(_exact_pt(body[0]) - (clear[0] - 72.0)) < 1  # nothing before it: from the top margin to past the boxes
    assert refs["header", "first"] == clear[1]
    # two paragraphs of the template come first: less room
    out2, _w = r2.build_docx(dict(SPEC), template=data, insert_at="end")
    _z, body2, _sp, _r = _generated(out2)
    texts = ["".join(t.text or "" for t in el.iter(qn("w:t"))) for el in body2]
    assert texts[:2] == ["שליחת מייל להורה/ הורים", "גוף הטופס"]
    assert 0 < _exact_pt(body2[2]) < _exact_pt(body[0])


def test_a_first_page_header_of_its_own_is_left_as_it_is():
    """The file has a first page of its own, with a plain header: only the
    other pages' header becomes the copy, and the first page's form needs no
    room."""
    data = boxed_header_sheet(plain_first=True)
    tpl = T.Template(data)
    first = next(h["part"] for h in tpl.header_footer("header") if h["type"] == "first")
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="b0:before")
    assert not any("page 1" in w for w in warnings)
    assert any(w.startswith("body_moved_below_header: header") for w in warnings)
    z, body, _sp, refs = _generated(out)
    assert refs["header", "first"] == first and refs["header", "default"] not in (first, tpl.header_clearance()[0][1])
    assert _exact_pt(body[0]) is None


def test_boxes_in_a_header_no_page_shows_are_not_reported():
    """A first-page header with boxes in a file whose first page has no header
    of its own (Word never shows it): nothing to report or to move."""
    d = Document()
    sec = d.sections[0]
    sec.header.paragraphs[0].text = "הביטוח הלאומי"
    sec.different_first_page_header_footer = True
    sec.first_page_header.paragraphs[0].add_run()._r.append(_box_anchor())
    sec.different_first_page_header_footer = False
    _rtl(d.add_paragraph("גוף הטופס"))
    buf = io.BytesIO()
    d.save(buf)
    data = buf.getvalue()
    assert T.Template(data).header_overlaps() == []
    _out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="b0:before")
    assert not any(w.startswith("body_moved_below_header") for w in warnings)


def test_a_block_moved_into_the_header_needs_no_more_room():
    """A body block moved into the header goes below its boxes, so the header
    already clears them on every page: no copy, no room."""
    data = boxed_header_sheet()
    tpl = T.Template(data)
    block = next(b for b in tpl.blocks if "שליחת מייל" in b.text)
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="end", parts={"header_blocks": [block.id]})
    assert not any(w.startswith("body_moved_below_header") for w in warnings), warnings
    _z, _body, sp, _refs = _generated(out)
    assert sp.find(qn("w:titlePg")) is None


def test_a_near_miss_is_left_alone():
    """Boxes ending a hair past where the text starts (16-holon: a logo and a
    stamp box about 0.3 cm past the margin, over no text): no warning, and
    the form comes out as without them; a little deeper, both."""
    near = boxed_header_sheet(box=(0, 44 * 12700))  # 8 pt past the 72 pt margin (the header is 36 pt down)
    assert T.Template(near).header_overlaps() == [] and T.Template(near).header_clearance() == [None]
    out, warnings = r2.build_docx(dict(SPEC), template=near, insert_at="b0:before")
    assert not any(w.startswith("body_moved_below_header") for w in warnings)
    z, body, sp, refs = _generated(out)
    assert sp.find(qn("w:titlePg")) is None and _exact_pt(body[0]) is None
    deeper = boxed_header_sheet(box=(0, 50 * 12700))  # 14 pt
    assert T.Template(deeper).header_overlaps() and T.Template(deeper).header_clearance()[0] is not None
