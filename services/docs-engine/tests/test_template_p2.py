"""The release after R5 (0.5.3.10): lines of labels never the title,
placeholder prompts printed as lines to fill in, the template's own text never
moved under the header boxes by the blocks left out above it, and no uneven
gap under a block moved into the header."""

import io
import zipfile

from docx import Document
from docx.oxml import OxmlElement
from docx.shared import Pt
from lxml import etree

from app.docx.package import qn
from app.generate import r2, symbols
from app.generate import template as T
from test_template_r4 import SPEC, _box_anchor, _exact_pt

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _rtl(p):
    p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
    return p


def _body(docx: bytes):
    return etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")).find(qn("w:body"))


def _text(el) -> str:
    return "".join(t.text or "" for t in el.iter(qn("w:t")))


def test_a_line_of_labels_is_not_the_title():
    d = Document()
    for text in ("טופס השאלת ציוד", "שם הסטודנט : טלפון : שנה :", "תאריך הוצאה : תאריך החזרה:",
                 "טופס 209: בקשה לביצוע"):
        _rtl(d.add_paragraph()).add_run(text).bold = True
    _rtl(d.add_paragraph("גוף"))
    buf = io.BytesIO()
    d.save(buf)
    roles = {b.text: b.role for b in T.Template(buf.getvalue()).blocks if b.text}
    assert roles["טופס השאלת ציוד"] == "title" and roles["טופס 209: בקשה לביצוע"] == "title"
    assert roles["שם הסטודנט : טלפון : שנה :"] == "fixed_text"
    assert roles["תאריך הוצאה : תאריך החזרה:"] == "fixed_text"


def _placeholder_doc(picture: bool = False) -> bytes:
    """«תאריך: » then a date control showing its grey prompt; a drop-down in a
    table cell showing «בחר פריט.»; optionally a picture control."""
    d = Document()
    p = _rtl(d.add_paragraph("תאריך: "))
    p._p.append(etree.fromstring(
        f'<w:sdt xmlns:w="{W}"><w:sdtPr><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr><w:id w:val="1"/>'
        '<w:showingPlcHdr/><w:date><w:dateFormat w:val="dd/MM/yyyy"/></w:date></w:sdtPr>'
        '<w:sdtContent><w:r><w:rPr><w:rStyle w:val="PlaceholderText"/><w:color w:val="808080"/></w:rPr>'
        '<w:t>Click or tap to enter</w:t></w:r><w:r><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr>'
        '<w:t xml:space="preserve"> a date.</w:t></w:r></w:sdtContent></w:sdt>'))
    cell = d.add_table(rows=1, cols=1).cell(0, 0)
    cell._tc.append(etree.fromstring(
        f'<w:sdt xmlns:w="{W}"><w:sdtPr><w:id w:val="2"/><w:showingPlcHdr/><w:dropDownList/></w:sdtPr>'
        '<w:sdtContent><w:p><w:r><w:t>בחר פריט.</w:t></w:r></w:p></w:sdtContent></w:sdt>'))
    if picture:
        q = d.add_paragraph()
        q._p.append(etree.fromstring(
            f'<w:sdt xmlns:w="{W}"><w:sdtPr><w:id w:val="3"/><w:showingPlcHdr/><w:picture/></w:sdtPr>'
            '<w:sdtContent><w:r><w:t>picture</w:t></w:r></w:sdtContent></w:sdt>'))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_a_placeholder_prompt_prints_as_a_line_to_fill_in():
    data = _placeholder_doc(picture=True)
    copy = symbols.render_copy(data)
    body = _body(copy)
    paras = [_text(p) for p in body.iter(qn("w:p"))]
    assert paras[0].startswith("תאריך: ___") and "Click" not in paras[0]
    assert any(t.startswith("________") and "בחר" not in t for t in paras)
    assert "picture" in paras  # a picture control is left as it is
    date = next(s for s in body.iter(qn("w:sdt")) if s.find(f"{qn('w:sdtPr')}/{qn('w:date')}") is not None)
    rpr = date.find(f"{qn('w:sdtContent')}/{qn('w:r')}/{qn('w:rPr')}")
    assert rpr.find(qn("w:rStyle")) is None and rpr.find(qn("w:color")) is None  # black, not the prompt's grey
    assert _text(_body(data).find(qn("w:p"))).endswith("Click or tap to enter a date.")  # the DOCX itself is kept
    # in a narrow cell (50 pt, 10 pt text) the line fits the cell: never wrapped into a stray piece
    narrow = Document()
    cell = narrow.add_table(rows=1, cols=1).cell(0, 0)
    cell.width = Pt(50)
    cell.paragraphs[0]._p.append(etree.fromstring(
        f'<w:sdt xmlns:w="{W}"><w:sdtPr><w:id w:val="4"/><w:showingPlcHdr/></w:sdtPr><w:sdtContent><w:r><w:rPr>'
        '<w:sz w:val="20"/></w:rPr><w:t>Click or tap here to enter text.</w:t></w:r></w:sdtContent></w:sdt>'))
    buf = io.BytesIO()
    narrow.save(buf)
    (line,) = [_text(p) for p in _body(symbols.render_copy(buf.getvalue())).iter(qn("w:p")) if "_" in _text(p)]
    assert line == "_" * int((50 - symbols.CELL_MARGINS_PT) / (symbols.UNDERSCORE_EM * 10))
    plain = Document()
    plain.add_paragraph("טקסט")
    buf = io.BytesIO()
    plain.save(buf)
    assert symbols.render_copy(buf.getvalue()) == buf.getvalue()  # nothing to print differently: the same bytes


def _boxed(lead: int, title: str = "דף עזר לפקיד") -> bytes:
    """The production clerk sheet's shape: a header whose no-wrap text box
    reaches over the body, `lead` empty lines that clear it, a title and two
    lines; a footer."""
    d = Document()
    sec = d.sections[0]
    sec.header.paragraphs[0].add_run()._r.append(_box_anchor())
    sec.footer.paragraphs[0].text = "רחוב הדקל 12"
    for _ in range(lead):
        _rtl(d.add_paragraph())
    _rtl(d.add_paragraph()).add_run(title).bold = True
    _rtl(d.add_paragraph("שליחת מייל להורה/ הורים"))
    _rtl(d.add_paragraph("גוף הטופס"))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_the_template_title_is_not_moved_under_the_boxes_by_the_lines_left_out():
    """The empty lines that clear the header boxes are left out: the title
    they held below the boxes gets an empty line of the difference before
    it, and the form after it needs none."""
    data = _boxed(lead=6)
    tpl = T.Template(data)
    title = next(b for b in tpl.blocks if b.text == "דף עזר לפקיד")
    empties = [b.id for b in tpl.blocks if b.role == "empty" and b.child < title.child]
    (clear,) = tpl.header_clearance()
    info: dict = {}
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at=f"{title.id}:after",
                                  parts={"remove_blocks": empties}, info=info)
    assert info["template"]["check"]["ok"], info["template"]["check"]["problems"]
    assert any(w.startswith(f"body_moved_below_header: page 1 ({title.id} starts") for w in warnings)
    assert not any("the form starts" in w for w in warnings)
    body = list(_body(out))
    assert abs(_exact_pt(body[0]) - (clear[0] - 72.0)) < 1 and _text(body[1]) == "דף עזר לפקיד"
    # the file's own layout: nothing left out, nothing moved
    out2, warnings2 = r2.build_docx(dict(SPEC), template=data, insert_at=f"{title.id}:after")
    assert not any("page 1" in w for w in warnings2)
    assert [_exact_pt(el) for el in list(_body(out2))[:6]] == [None] * 6


def test_no_padding_under_a_block_moved_into_the_header():
    """A block moved into the header goes below its boxes, so the empty lines
    that cleared them on the first page are left out: the first page's text
    starts right under the moved block, as on the pages after it."""
    data = _boxed(lead=4)
    tpl = T.Template(data)
    moved = next(b for b in tpl.blocks if b.text.startswith("שליחת מייל"))
    info: dict = {}
    out, warnings = r2.build_docx(dict(SPEC), template=data, insert_at="end",
                                  parts={"header_blocks": [moved.id]}, info=info)
    assert info["template"]["check"]["ok"], info["template"]["check"]["problems"]
    assert not any(w.startswith("body_moved_below_header") for w in warnings)
    body = list(_body(out))
    assert _text(body[0]) == "דף עזר לפקיד"  # no empty line before the title any more
    # without a move into the header, the file's empty lines stay
    out2, _w = r2.build_docx(dict(SPEC), template=data, insert_at="end")
    assert [_text(el) for el in list(_body(out2))[:5]] == ["", "", "", "", "דף עזר לפקיד"]
    # and a header without boxes over the body keeps them too
    d = Document()
    d.sections[0].header.paragraphs[0].text = "הביטוח הלאומי"
    for _ in range(3):
        _rtl(d.add_paragraph())
    _rtl(d.add_paragraph("שליחת מייל להורה/ הורים"))
    _rtl(d.add_paragraph("גוף הטופס"))
    buf = io.BytesIO()
    d.save(buf)
    plain = T.Template(buf.getvalue())
    mid = next(b for b in plain.blocks if b.text.startswith("שליחת מייל"))
    assert plain.padding_under_moved([mid.id], len(plain.children), set()) == []


def test_the_form_still_gets_room_when_it_starts_under_the_boxes():
    data = _boxed(lead=0)
    before, room = T.Template(data).first_page_room(T.Template(data).resolve("b0:before"), set())
    assert before == {} and room > 30


def _anchored_header(position: str, footer: bool = False, behind: bool = False, cy: int = 1080135,
                     horizontal: str = '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>',
                     cx: int = 2078355) -> bytes:
    """A header (or footer) whose only line is a 3 cm text box with no
    wrapping (or a picture behind the text), placed by the `wp:positionV`
    (and `wp:positionH`) given, over two body lines."""
    d = Document()
    sec = d.sections[0]
    part = sec.footer if footer else sec.header
    anchor = etree.fromstring(
        f'<wp:anchor xmlns:wp="{WP}" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" '
        f'behindDoc="{1 if behind else 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>'
        f'{horizontal}{position}<wp:extent cx="{cx}" cy="{cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>'
        '<wp:docPr id="12" name="Text Box 12"/></wp:anchor>')
    drawing = OxmlElement("w:drawing")
    drawing.append(anchor)
    part.paragraphs[0].add_run()._r.append(drawing)
    _rtl(d.add_paragraph("גוף הטופס"))
    _rtl(d.add_paragraph("רחוב הדוגמה 1"))
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"


def test_a_header_box_placed_by_the_margin_is_cleared_like_one_placed_by_the_page():
    """relativeFrom="margin" (the text area: the top margin down) and
    wp:align were dropped: the box was never seen, and the form printed under
    it on every page. 1 cm above the margin is 72 - 28.35 pt from the page."""
    by_margin = _anchored_header('<wp:positionV relativeFrom="margin"><wp:posOffset>-360045</wp:posOffset></wp:positionV>')
    by_page = _anchored_header(f'<wp:positionV relativeFrom="page"><wp:posOffset>{round((72 - 28.35) * 12700)}'
                               '</wp:posOffset></wp:positionV>')
    (clear_margin,), (clear_page,) = T.Template(by_margin).header_clearance(), T.Template(by_page).header_clearance()
    assert clear_page is not None and clear_margin is not None and abs(clear_margin[0] - clear_page[0]) < 0.5
    aligned = _anchored_header('<wp:positionV relativeFrom="margin"><wp:align>top</wp:align></wp:positionV>')
    (clear_aligned,) = T.Template(aligned).header_clearance()
    assert clear_aligned is not None and abs(clear_aligned[0] - (72 + 1080135 / 12700 + 2)) < 0.5
    assert T.Template(by_margin).header_overlaps()
    centered = _anchored_header('<wp:positionV relativeFrom="topMargin"><wp:align>center</wp:align></wp:positionV>')
    assert T.Template(centered).header_clearance() == [None]  # 3 cm centred in a 2.54 cm margin ends just past it


def test_a_watermark_behind_the_text_pushes_nothing_down():
    """Review of batch 1: a watermark or page background set behind the text
    has wp:wrapNone too, and was taken for a box over the body. With margin
    and alignment placements resolved, a 10 cm picture centred on the text
    area moved the form some 20 cm down (a 503 pt spacer), and a full-page
    background left no body at all. Text is drawn over such a picture. A
    banner behind the text in the header band (Technion's logo strip, which
    the template's own text starts below) is still cleared, as before."""
    for position, cy in (('<wp:positionV relativeFrom="margin"><wp:align>center</wp:align></wp:positionV>', 3600000),
                         ('<wp:positionV relativeFrom="page"><wp:align>top</wp:align></wp:positionV>', 10692000),
                         ('<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>', 3600000)):
        tpl = T.Template(_anchored_header(position, behind=True, cy=cy))
        assert tpl.header_clearance() == [None] and not tpl.header_overlaps()
        front = T.Template(_anchored_header(position, cy=cy))
        assert front.header_clearance() != [None]  # the same shape in front of the text is a box to clear
    banner = '<wp:positionV relativeFrom="paragraph"><wp:posOffset>-612775</wp:posOffset></wp:positionV>'
    assert T.Template(_anchored_header(banner, behind=True, cy=1524000)).header_clearance() != [None]


def test_only_a_header_band_picture_behind_the_text_is_cleared():
    """Review of batch 2: a 5.5 cm banner behind the text at the page's top
    was no longer cleared (0.5.3.10: the form started below it), while a
    header picture behind the text dragged down the page, a strip at the
    page's foot kept in the header, and one in a side margin still pushed
    the form down (since 0.5.3.10). A picture behind the text counts only in
    the header band: its top above the top margin, over the text column, not
    reaching past 40% of the page."""
    def clearance(position: str, cy: int, **kw) -> list:
        return T.Template(_anchored_header(position, behind=True, cy=cy, **kw)).header_clearance()

    cm = 360000
    top = '<wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV>'
    wide = '<wp:positionH relativeFrom="margin"><wp:posOffset>0</wp:posOffset></wp:positionH>'
    (banner,) = clearance(top, round(5.5 * cm), horizontal=wide, cx=16 * cm)
    assert banner is not None and banner[0] > 5.5 / 2.54 * 72
    dragged = '<wp:positionV relativeFrom="paragraph"><wp:posOffset>3240000</wp:posOffset></wp:positionV>'
    foot = '<wp:positionV relativeFrom="page"><wp:align>bottom</wp:align></wp:positionV>'
    side = '<wp:positionH relativeFrom="page"><wp:posOffset>90000</wp:posOffset></wp:positionH>'
    deep = '<wp:positionV relativeFrom="page"><wp:posOffset>720000</wp:posOffset></wp:positionV>'
    assert clearance(dragged, 9 * cm) == [None]  # its top 9 cm down: drawn under the text
    assert clearance(foot, 2 * cm) == [None]
    assert clearance(top, 8 * cm, horizontal=side, cx=round(1.5 * cm)) == [None]  # in the left margin
    assert clearance(deep, round(9.5 * cm)) == [None]  # 2 to 11.5 cm: past 40% of the page
    # in front of the text, the same shapes are still boxes to clear
    assert T.Template(_anchored_header(dragged, cy=9 * cm)).header_clearance() != [None]


def test_a_footer_box_placed_by_the_bottom_margin_keeps_its_room():
    footer = _anchored_header('<wp:positionV relativeFrom="bottomMargin"><wp:align>top</wp:align></wp:positionV>',
                              footer=True)
    tpl = T.Template(footer)
    geo = tpl.geometry()
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(footer)).read(
        next(h["part"] for h in tpl.header_footer("footer"))))
    assert T.footer_room(root, geo, 30.0) > 0


def test_a_zero_font_size_does_not_stop_the_form():
    """w:sz="0" (seen in the wild; Word draws the default size): the height
    estimates divided by it and generation failed with ZeroDivisionError."""
    d = Document()
    d.sections[0].header.paragraphs[0].add_run()._r.append(_box_anchor())
    p = _rtl(d.add_paragraph())
    r = p.add_run("דף עזר לפקיד")
    sz = OxmlElement("w:sz")
    sz.set("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val", "0")
    r._r.get_or_add_rPr().append(sz)
    _rtl(d.add_paragraph("גוף הטופס"))
    buf = io.BytesIO()
    d.save(buf)
    out, warnings = r2.build_docx(dict(SPEC), template=buf.getvalue(), insert_at="b1:before")
    assert any(w.startswith("body_moved_below_header") for w in warnings)


def _control(kind: str, prompt: str, sid: int) -> str:
    pr = {"date": '<w:date><w:dateFormat w:val="dd/MM/yyyy"/></w:date>', "choice": "<w:dropDownList/>",
          "combo": "<w:comboBox/>", "text": ""}[kind]
    return (f'<w:sdt xmlns:w="{W}"><w:sdtPr><w:id w:val="{sid}"/><w:showingPlcHdr/>{pr}</w:sdtPr>'
            f'<w:sdtContent><w:p><w:r><w:t>{prompt}</w:t></w:r></w:p></w:sdtContent></w:sdt>')


def _lines(docx: bytes) -> list[str]:
    """The text of each cell's control paragraph in the rendered copy, row by row."""
    body = _body(symbols.render_copy(docx))
    return [_text(sdt) for sdt in body.iter(qn("w:sdt"))]


def _save(d) -> bytes:
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_a_control_prints_its_kinds_length_of_line_not_its_prompts():
    """fill-line-lengths (sweep-12): sized by their prompts, a date's line was
    208 px beside drop-downs' 112 px in the same column. Each kind of control
    now prints one length: a date and a choice 14, text 20; a narrow cell
    still caps it."""
    d = Document()
    t = d.add_table(rows=5, cols=1)
    for row, (kind, prompt) in enumerate((("date", "Click or tap to enter a date."), ("choice", "בחר פריט."),
                                          ("combo", "Choose an item."), ("text", "Click or tap here to enter text."),
                                          ("text", "."))):
        cell = t.cell(row, 0)
        cell.width = Pt(300)
        cell._tc.append(etree.fromstring(_control(kind, prompt, row + 1)))
    assert _lines(_save(d)) == ["_" * 14, "_" * 14, "_" * 14, "_" * 20, "_" * 20]


def test_outside_a_table_a_line_keeps_its_prompts_length():
    """Container gate of 82c561fa7 (16-holon): a row of fields in one paragraph («שם משפחה ___ שם פרטי ___
    מין ___») was laid out for its prompts' lengths; the kinds' lengths wrapped its last line onto a line of
    its own. Outside a table a line is again about as long as its prompt (8 to 30)."""
    d = Document()
    p = _rtl(d.add_paragraph())
    for i, (kind, prompt) in enumerate((("text", "Click or tap here to enter text."), ("text", "שם"),
                                        ("choice", "Choose an item."))):
        p.add_run(f" שדה {i + 1}: ")
        p._p.append(etree.fromstring(_control(kind, prompt, 20 + i).replace("<w:p>", "").replace("</w:p>", "")))
    assert _lines(_save(d)) == ["_" * 29, "_" * 8, "_" * 14]  # 0.9 of the prompt, at least 8


def test_controls_sharing_a_line_in_a_cell_keep_their_prompts_lengths():
    """Review of 135c1c057: in a cell, «מין [בחר פריט.] מצב משפחתי [בחר פריט.] שם [לחץ כאן להזנת טקסט.]» on one
    line took the kinds' lengths (14, 14, 20: 15 underscores more) and could wrap. Only a control alone on its
    line takes its kind's length; the others keep their prompts' (8, 8, 17), capped by the cell."""
    d = Document()
    cell = d.add_table(rows=1, cols=1).cell(0, 0)
    cell.width = Pt(350)
    para = cell.paragraphs[0]
    for i, (label, kind, prompt) in enumerate((("מין ", "choice", "בחר פריט."), (" מצב משפחתי ", "choice", "בחר פריט."),
                                              (" שם ", "text", "לחץ כאן להזנת טקסט."))):
        para.add_run(label)
        para._p.append(etree.fromstring(_control(kind, prompt, 40 + i).replace("<w:p>", "").replace("</w:p>", "")))
    assert _lines(_save(d)) == ["_" * 8, "_" * 8, "_" * 17]


def test_on_a_border_a_drop_down_keeps_its_line_and_text_or_a_date_leaves_nothing():
    """Container gates of 82c561fa7 and d2b0ddfa8 (12-israc): LibreOffice draws an empty drop-down that wraps its
    table cell with its first item («Choose an item.»), and an invisible space in it stood a row taller (the form
    grew a page). On a cell's bottom border a drop-down or a combo box keeps its fill line; a text or date control
    there is left out, with nothing in its place (an invisible space changed 18-technion's rows too, and cost its
    spaced signer rows)."""
    d = Document()
    t = d.add_table(rows=4, cols=1, style="Table Grid")
    for row, (kind, prompt) in enumerate((("choice", "Choose an item."), ("combo", "בחר פריט."),
                                          ("date", "Click or tap to enter a date."),
                                          ("text", "Click or tap here to enter text."))):
        cell = t.cell(row, 0)
        cell.width = Pt(300)
        cell._tc.append(etree.fromstring(_control(kind, prompt, 30 + row)))
    assert _lines(_save(d)) == ["_" * 14, "_" * 14, "", ""]


def test_a_line_on_a_cells_bottom_border_is_left_out():
    """fill-double-rule (sweep-12's lower table, sweep-18's «נא לפרט»): a
    line written as the last thing in a cell bordered below sat on the
    border and doubled it. The border is the line there: the prompt goes,
    and no line is drawn. Elsewhere the line stays."""
    def table(style=None, **cell_xml):
        d = Document()
        t = d.add_table(rows=2, cols=1, style=style)
        for row in range(2):
            cell = t.cell(row, 0)
            cell.width = Pt(300)
            for tag, xml in cell_xml.items():
                if tag == "tcPr":
                    cell._tc.get_or_add_tcPr().append(etree.fromstring(xml))
                elif tag == "trPr":
                    cell._tc.getparent().get_or_add_trPr().append(etree.fromstring(xml))
            cell._tc.append(etree.fromstring(_control("text", "לחץ כאן להזנת טקסט.", row + 1)))
        return d

    grid = "Table Grid"  # python-docx's template: single borders all round, from the table style
    blank = symbols.BLANK  # nothing: an empty text or date control is drawn empty
    assert _lines(_save(table(grid))) == [blank, blank]
    assert _lines(_save(table())) == ["_" * 20, "_" * 20]  # no borders: lines
    no_bottom = f'<w:tcBorders xmlns:w="{W}"><w:bottom w:val="nil"/></w:tcBorders>'
    assert _lines(_save(table(grid, tcPr=no_bottom))) == ["_" * 20, "_" * 20]  # the cell takes its border off
    double = f'<w:tcBorders xmlns:w="{W}"><w:bottom w:val="double" w:sz="4"/></w:tcBorders>'
    assert _lines(_save(table(tcPr=double))) == [blank, blank]  # the cell's own double rule
    tall = f'<w:trHeight xmlns:w="{W}" w:val="1440" w:hRule="atLeast"/>'
    assert _lines(_save(table(grid, trPr=tall))) == ["_" * 20, "_" * 20]  # 72 pt rows, text at the top
    bottom = f'<w:vAlign xmlns:w="{W}" w:val="bottom"/>'
    assert _lines(_save(table(grid, trPr=tall, tcPr=bottom))) == [blank, blank]  # text at the bottom: on the border
    d = table(grid)
    for row in range(2):  # a paragraph under the control: the line is not the cell's last
        d.tables[0].cell(row, 0).add_paragraph("הערה")
    assert _lines(_save(d)) == ["_" * 20, "_" * 20]
    # review of 4755b3226: two controls in the cell's last paragraph («מתאריך [ ] עד תאריך [ ]»): only the
    # one nothing shows after loses its line; the first keeps room to write in
    d = Document()
    cell = d.add_table(rows=1, cols=1, style=grid).cell(0, 0)
    cell.width = Pt(300)
    para = cell.paragraphs[0]
    para.add_run("מתאריך ")
    para._p.append(etree.fromstring(_control("date", "Click or tap to enter a date.", 1).replace(
        "<w:p>", "").replace("</w:p>", "")))
    para.add_run(" עד תאריך ")
    para._p.append(etree.fromstring(_control("date", "Click or tap to enter a date.", 2).replace(
        "<w:p>", "").replace("</w:p>", "")))
    assert _lines(_save(d)) == ["_" * 26, blank]  # two controls on one line: the first keeps its prompt's length
    # a fuller cell beside it makes the row tall (the text sits at its top), as do rows merged down
    d = table(grid)
    d.tables[0].add_column(Pt(100))
    for row in range(2):
        for text in ("שורה א", "שורה ב", "שורה ג"):
            d.tables[0].cell(row, 1).add_paragraph(text)
    assert _lines(_save(d)) == ["_" * 20, "_" * 20]
    merged = f'<w:vMerge xmlns:w="{W}" w:val="restart"/>'
    assert _lines(_save(table(grid, tcPr=merged))) == ["_" * 20, "_" * 20]
