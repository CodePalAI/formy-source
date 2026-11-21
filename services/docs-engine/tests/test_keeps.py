"""Template content kept together in the rendering only (0.5.3.15, keeps.py): a short list with its lead-in,
a memo's head lines. The DOCX never changes; the copy LibreOffice renders is marked, and kept together only
where that costs no page and moves nothing else."""

import copy
import io
import zipfile

from docx import Document
from docx.oxml import OxmlElement
from lxml import etree

from app.docx.package import qn
from app.generate import keeps as keeps_mod
from app.generate import r2
from app.generate import template as T
from test_generate import SPEC


def _rtl(p):
    p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
    return p


def _save(d) -> bytes:
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _form() -> bytes:
    """A checklist of four under its lead-in, a list of eight under another, a memo's head with an empty
    line inside it, and the body after them."""
    d = Document()
    _rtl(d.add_paragraph("סמן ליד כל מסמך:"))
    for i in range(4):
        d.add_paragraph(f"מסמך {i + 1}", style="List Number")
    _rtl(d.add_paragraph("טקסט בין הרשימות"))
    _rtl(d.add_paragraph("רשימה ארוכה:"))
    for i in range(8):
        d.add_paragraph(f"פריט {i + 1}", style="List Bullet")
    _rtl(d.add_paragraph("Date: ____________"))
    _rtl(d.add_paragraph(""))
    _rtl(d.add_paragraph("To: Jacobs Graduate School Dean"))
    _rtl(d.add_paragraph("גוף המכתב"))
    return _save(d)


def _child(data: bytes, text: str) -> int:
    return next(b.child for b in T.Template(data).blocks if b.text == text)


def test_a_short_list_with_its_lead_in_and_a_memo_head_are_runs():
    data = _form()
    lead = _child(data, "סמן ליד כל מסמך:")
    date, to = _child(data, "Date: ____________"), _child(data, "To: Jacobs Graduate School Dean")
    assert keeps_mod.runs_of(data) == [list(range(lead, lead + 5)), list(range(date, to + 1))]  # the eight stay out


def test_two_heads_or_a_page_break_are_never_one_run():
    """18-technion: the Hebrew letter ends with «העתק:», five empty lines follow, then the English memo's
    «Date:», «To:», «From:»: two heads, not one. A page break inside a head ends it there too."""
    from docx.enum.text import WD_BREAK

    d = Document()
    _rtl(d.add_paragraph("העתק: מנחה"))
    for _ in range(5):
        _rtl(d.add_paragraph(""))
    for text in ("Date: ____________", "", "To: Jacobs Graduate School Dean", "From: Vice Dean",
                 "The external examiners are:"):
        _rtl(d.add_paragraph(text))
    _rtl(d.add_paragraph("אל: דיקן"))
    _rtl(d.add_paragraph("מאת: יו\"ר")).runs[0].add_break(WD_BREAK.PAGE)
    _rtl(d.add_paragraph("תאריך: 1.1.2026"))
    _rtl(d.add_paragraph("גוף"))
    data = _save(d)
    date, frm = _child(data, "Date: ____________"), _child(data, "From: Vice Dean")
    to_he, from_he = _child(data, "אל: דיקן"), _child(data, 'מאת: יו"ר')
    assert keeps_mod.runs_of(data) == [list(range(date, frm + 1)), [to_he, from_he]]  # «תאריך:» is past the break


def test_a_line_on_a_new_page_starts_a_new_head():
    """Review of dbd27d7d7: a page break before a line's text, or a style that starts a page, puts the line
    on the next page; it never joins the head above it. A pageBreakBefore switched off is no break."""
    from docx.enum.text import WD_BREAK
    from docx.shared import Pt

    d = Document()
    _rtl(d.add_paragraph("Date: ____________"))
    to = _rtl(d.add_paragraph())
    to.add_run().add_break(WD_BREAK.PAGE)
    to.add_run("To: Dean")
    _rtl(d.add_paragraph("גוף"))
    assert keeps_mod.runs_of(_save(d)) == []
    d = Document()
    style = d.styles.add_style("NewPage", 1)
    style.paragraph_format.page_break_before = True
    style.font.size = Pt(11)
    _rtl(d.add_paragraph("Date: ____________"))
    _rtl(d.add_paragraph("To: Dean", style="NewPage"))
    assert keeps_mod.runs_of(_save(d)) == []
    d = Document()
    _rtl(d.add_paragraph("Date: ____________"))
    off = _rtl(d.add_paragraph("To: Dean"))
    off.paragraph_format.page_break_before = False  # w:val="0"
    _rtl(d.add_paragraph("גוף"))
    data = _save(d)
    assert keeps_mod.runs_of(data) == [[_child(data, "Date: ____________"), _child(data, "To: Dean")]]


def test_the_render_copy_is_marked_and_kept_the_docx_never():
    data = _form()
    date = _child(data, "Date: ____________")
    copy_ = keeps_mod.mark(data, {date})
    root = etree.fromstring(zipfile.ZipFile(io.BytesIO(copy_)).read("word/document.xml"))
    body = list(root.find(qn("w:body")))
    names = {b.get(qn("w:name")) for b in root.iter(qn("w:bookmarkStart"))}
    assert {keeps_mod.mark_name(i) for i, el in enumerate(body) if el.tag == qn("w:p")} <= names
    kept = [i for i, el in enumerate(body) if el.tag == qn("w:p") and el.find(f"{qn('w:pPr')}/{qn('w:keepNext')}") is not None]
    assert kept == [date]
    ppr = body[date].find(qn("w:pPr"))
    assert [etree.QName(c).localname for c in ppr][:2] == ["keepNext", "bidi"]  # keepNext in its schema place


def _memo_template() -> bytes:
    d = Document()
    _rtl(d.add_paragraph("Date: ____________"))
    _rtl(d.add_paragraph("To: Jacobs Graduate School Dean"))
    _rtl(d.add_paragraph("Subject: external examiners"))
    return _save(d)


def _fake(monkeypatch, moves_other_block: bool):
    """generate() without LibreOffice: the first rendering leaves «Date:» at the foot of page 1 and «To:» on
    page 2; the keeping one puts them together on page 2 (and, if asked, moves another block too)."""
    import pymupdf

    from app import office
    from app.generate import layout as L

    state: dict = {"calls": []}
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None, keeps=None):
        state["calls"].append(sorted(keeps or []))
        state.setdefault("layouts", []).append(plan)
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        info["keep_runs"] = keeps_mod.runs_of(docx)
        info["layout"] = plan
        state["units"], state["runs"] = info["units"], info["keep_runs"]
        state.setdefault("docx", []).append(docx)
        pdf = pymupdf.open()
        pdf.new_page()
        pdf.new_page()
        pdf.set_metadata({"title": "kept" if keeps else "first"})
        return docx, warnings, pdf.tobytes(), info, 0.5

    def positions(pdf: bytes) -> dict:
        kept = pymupdf.open(stream=pdf, filetype="pdf").metadata.get("title") == "kept"
        units = state["units"]
        pos = {u.name: (1, 200.0 + i) for i, u in enumerate(units)}
        if kept and moves_other_block:
            pos[units[0].name] = (0, 700.0)
        run = state["runs"][0]  # the template's «Date:»/«To:» (our own «אל:»/«מאת:» come after it)
        pos[keeps_mod.mark_name(run[0])] = (1, 40.0) if kept else (0, 790.0)
        pos[keeps_mod.mark_name(run[-1])] = (1, 60.0)
        return pos

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", positions)
    return state


def test_a_memo_head_split_by_a_page_is_kept_together(monkeypatch):
    import pymupdf

    state = _fake(monkeypatch, moves_other_block=False)
    res = r2.generate(copy.deepcopy(SPEC), _memo_template(), previews=False, insert_at="end")
    run = state["runs"][0]
    assert state["calls"] == [[], run[:-1]]  # one more rendering, «Date:» kept with «To:»
    assert pymupdf.open(stream=res["_pdf"], filetype="pdf").metadata.get("title") == "kept"
    # review of dbd27d7d7: the keeping pass builds the very same DOCX, its signer spaces included
    assert state["layouts"][1] is state["layouts"][0] and state["layouts"][0].signer_gap

    def body(docx):
        return zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")

    assert body(res["_docx"]) == body(state["docx"][0])


def test_keeping_a_run_together_never_moves_another_block(monkeypatch):
    import pymupdf

    state = _fake(monkeypatch, moves_other_block=True)
    res = r2.generate(copy.deepcopy(SPEC), _memo_template(), previews=False, insert_at="end")
    assert len(state["calls"]) == 2  # tried
    assert pymupdf.open(stream=res["_pdf"], filetype="pdf").metadata.get("title") == "first"  # and left
