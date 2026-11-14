"""The form's own lines (title, subtitle, אל/מאת) in a customer's Word template keep with the block they head
(0.5.3.17): 18-technion, 21-huji and 22-biu drew the title alone at the foot of a page, the plan's page break
right after it, before the form's first section. That break now goes before the title, where the first
rendering drew the title below the template's own content; and the lines keep with what follows them
wherever no page break does. Our own page is untouched."""

import copy
import io
import json
import zipfile
from pathlib import Path

import pymupdf
import pytest
from lxml import etree

from app.docx.package import qn
from app.generate import keeps, r2
from app.generate import layout as L
from conftest import needs_soffice

FIXTURES = Path(__file__).parent / "fixtures"
SPEC = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text(encoding="utf-8"))
LETTERHEAD = (FIXTURES / "template-letterhead-marker.docx").read_bytes()


def _body(docx: bytes) -> list:
    return list(etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")).find(qn("w:body")))


def _text(el) -> str:
    return "".join(t.text or "" for t in el.iter(qn("w:t"))).strip()


def _flags(el) -> set[str]:
    ppr = el.find(qn("w:pPr")) if el.tag == qn("w:p") else None
    return {t for t in ("keepNext", "pageBreakBefore") if ppr is not None and ppr.find(qn(f"w:{t}")) is not None}


def _form_head(docx: bytes, info: dict) -> list:
    """The form's elements from its first line through its first marked block: (text, flags) each."""
    body = _body(docx)
    anchor, lead = info["form_anchor"]
    at = next(c for c, el in enumerate(body) if any(b.get(qn("w:name")) == anchor for b in el.iter(qn("w:bookmarkStart"))))
    return [(_text(el)[:20], _flags(el)) for el in body[at - lead:at + 1]]


def _built(layout: L.Layout | None = None, spec: dict | None = None, template: bytes = LETTERHEAD):
    info: dict = {}
    docx, _w = r2.build_docx(copy.deepcopy(spec or SPEC), template, None, layout=layout, info=info)
    return docx, info


def test_the_title_keeps_with_the_first_section():
    docx, info = _built(L.Layout())
    assert _form_head(docx, info) == [(SPEC["title"], {"keepNext"}), ("❶פרטי העובד", set())]


def test_the_plans_break_before_the_first_section_goes_before_the_title():
    """The plan starts the first section on a new page: the title starts that page with it (one break)."""
    docx, info = _built(L.Layout(break_before={0}, title_with_first=True))
    assert _form_head(docx, info) == [("", {"pageBreakBefore"}), (SPEC["title"], {"keepNext"}), ("❶פרטי העובד", set())]
    assert sum(1 for el in _body(docx) if "pageBreakBefore" in _flags(el)) == 1
    # the form's first line is the break now: the frames start at the top of the page the title opens
    assert keeps.form_start(docx, *info["form_anchor"]) == keeps.mark_name(
        next(c for c, el in enumerate(_body(docx)) if "pageBreakBefore" in _flags(el)))


def test_without_the_decision_the_break_stays_and_nothing_keeps_with_it():
    """Where the title opens its page (or the first rendering could not tell), 0.5.3.16's order stays: the
    break after the title, and no keep-with-next before a page break (it would keep nothing)."""
    docx, info = _built(L.Layout(break_before={0}))
    assert _form_head(docx, info) == [(SPEC["title"], set()), ("", {"pageBreakBefore"}), ("❶פרטי העובד", set())]


def test_an_untitled_form_and_our_own_page_are_as_before():
    docx, info = _built(L.Layout(break_before={0}, title_with_first=True), {**SPEC, "title": ""})
    assert info["form_anchor"][1] == 0 and not any("keepNext" in _flags(el) for el in _body(docx)[:5] if _text(el))
    own = _body(r2.build_docx(copy.deepcopy(SPEC))[0])
    title = next(el for el in own if _text(el) == SPEC["title"])
    assert _flags(title) == set()  # our own page's title opens page 1: nothing of this applies there


def _page(lines=(), rects=()) -> bytes:
    doc = pymupdf.open()
    doc.new_page(width=595, height=842)
    for top, text in lines:
        doc[0].insert_text((80, top + 9), text, fontsize=10)
    for y0, y1 in rects:
        doc[0].draw_rect(pymupdf.Rect(70, y0, 525, y1), color=(0, 0, 0), width=0.5)
    return doc.tobytes()


def _decision_info(lead: int = 1, content=("_R2_kb3",), group_est: float = 40.0) -> dict:
    """A first rendering: the template's block _R2_kb3 at y 100, the title (_R2_kb9) at 650, the first
    section's bar at 690 and its rows on the next page (the plan starts it there)."""
    return {"template": {}, "body_bottom": 780.0, "form_anchor": ("_R2_bar0", lead), "form_start": "_R2_kb9",
            "units": [L.Unit("_R2_bar0", "bar", 0, None, 20.6), L.Unit("_R2_group1", "group", 0, 0, group_est),
                      L.Unit("_R2_end2", "end")],
            "template_marks": ["_R2_kb3", "_R2_kb4"], "template_content": list(content)}


def _pos(group_est: float = 40.0) -> dict:
    return {"_R2_kb3": (0, 100.0), "_R2_kb4": (0, 630.0), "_R2_kb9": (0, 650.0), "_R2_bar0": (0, 690.0),
            "_R2_group1": (1, 80.0), "_R2_end2": (1, 80.0 + group_est)}


POS = _pos()


def test_the_decision_is_made_on_what_the_first_rendering_drew():
    plan = L.Layout(break_before={0})
    assert r2._title_with_first(_decision_info(), POS, plan)
    # no block of the template's with something to see above it (only empty lines, or the engine's line that
    # clears a header's boxes): moving the title would leave that page blank
    assert not r2._title_with_first(_decision_info(content=()), POS, plan)
    # the template's text is on another page: the form opens its page
    assert not r2._title_with_first(_decision_info(), {**POS, "_R2_kb3": (5, 100.0)}, plan)
    assert not r2._title_with_first(_decision_info(), POS, L.Layout(break_before={1}))
    assert not r2._title_with_first(_decision_info(lead=0), POS, plan)
    info = _decision_info()
    del info["template"]  # our own page
    assert not r2._title_with_first(info, POS, plan)


def test_never_when_the_section_would_no_longer_fit_its_page():
    """Review of 32f5795a8: the plan starts a section on a new page when it fits there alone; with the title
    above it too, it may not. 640 pt of rows + the bar + the title's 40 pt + 8 pt to spare > the 700 pt the
    next page has: the break stays after the title (as in 0.5.3.16), the section whole on its page."""
    plan = L.Layout(break_before={0})
    assert r2._title_with_first(_decision_info(group_est=620.0), _pos(620.0), plan)  # 20.6 + 620 + 40 + 8 <= 700
    assert not r2._title_with_first(_decision_info(group_est=640.0), _pos(640.0), plan)


def test_the_engines_line_that_clears_a_header_box_is_no_content_of_the_templates():
    """Review of 32f5795a8: the production clerk sheet's shape, the form at its start under a header text box.
    The empty line the engine puts before the form (and the template's own empty lines that clear the box)
    are walls of the template's, but nothing to see: the title never moves for them."""
    from test_template_p2 import _boxed
    from test_template_r4 import SPEC as SHORT

    for lead, insert_at in ((0, "b0:before"), (6, None)):
        data = _boxed(lead=lead)
        info: dict = {}
        docx, _w = r2.build_docx(copy.deepcopy(SHORT), data, None, info=info, insert_at=insert_at or f"b{lead}:before")
        _start, walls = keeps.form_marks(docx, info["units"], *info["form_anchor"])
        body = _body(docx)
        above = [n for n in walls if int(n[len(keeps.MARK):]) < int(_start[len(keeps.MARK):])]
        assert above and all(not _text(body[int(n[len(keeps.MARK):])]) for n in above)
        assert not [n for n in keeps.content(docx, walls) if n in above]


def test_generate_takes_the_decision_to_the_planned_rendering(monkeypatch):
    """The first rendering splits the first section over two pages under the template's own text: the
    rendering with the plan's breaks gets the title with it."""
    from app import office

    plans: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None, keeps_=None, **kw):
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        info["form_start"], info["template_marks"] = keeps.form_marks(docx, info["units"], *info["form_anchor"])
        info["template_content"] = keeps.content(docx, info["template_marks"])
        info["layout"] = plan
        plans.append(plan)
        return docx, warnings, _page(lines=[(102, "Template text"), (650, "Form title")]), info, 0.5

    def positions(pdf):
        info: dict = {}
        r2.build_docx(copy.deepcopy(SPEC), LETTERHEAD, None, info=info)
        out = {"_R2_kb0": (0, 100.0)}
        for i, u in enumerate(info["units"]):
            out[u.name] = (0, 690.0) if u.kind == "bar" and u.section == 0 else (1, 80.0 + 20 * i)
        out[keeps.form_start(r2.build_docx(copy.deepcopy(SPEC), LETTERHEAD, None, info=info)[0],
                             *info["form_anchor"])] = (0, 650.0)
        return out

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", positions)
    r2.generate(copy.deepcopy(SPEC), LETTERHEAD, previews=False)
    assert len(plans) >= 2 and plans[1] is not None and 0 in plans[1].break_before
    assert plans[1].title_with_first


def test_a_section_the_moved_title_pushes_over_a_page_starts_a_page_too(monkeypatch):
    """18-technion: the title moved to page 3 pushed its last section (an approval) over to page 4. The plan
    then starts that section on a new page too, as it starts any section split that fits on a fresh one;
    without the moved title nothing re-plans that way (0.5.3.16's passes stay as they were)."""
    from app import office

    plans: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None, **kw):
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        info["form_start"], info["template_marks"] = keeps.form_marks(docx, info["units"], *info["form_anchor"])
        info["template_content"] = keeps.content(docx, info["template_marks"])
        info["layout"] = plan
        plans.append(copy.deepcopy(plan) if plan is not None else None)
        return docx, warnings, _page(lines=[(102, "Template text"), (650, "Form title")]), info, 0.5

    def positions(pdf):
        info: dict = {}
        docx, _w = r2.build_docx(copy.deepcopy(SPEC), LETTERHEAD, None, info=info)
        out = {"_R2_kb0": (0, 100.0), keeps.form_start(docx, *info["form_anchor"]): (0, 650.0)}
        planned = len(plans) >= 2
        for i, u in enumerate(info["units"]):
            if not planned:  # the first rendering: the first section split under the title
                out[u.name] = (0, 690.0) if u.kind == "bar" and u.section == 0 else (1, 80.0 + 20 * i)
            else:  # the moved title pushed the second section's rows over to the next page
                split = u.section == 1 and u.kind == "group"
                out[u.name] = (2, 80.0 + 20 * i) if split else (1, 80.0 + 20 * i)
        return out

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", positions)
    r2.generate(copy.deepcopy(SPEC), LETTERHEAD, previews=False)
    assert plans[1].break_before == {0} and plans[1].title_with_first
    assert plans[2].break_before == {0, 1}  # the pushed section starts a page too


@needs_soffice
@pytest.mark.parametrize("lines, how", [(23, "the plan's break, now before the title"),
                                        (26, "the title's keep-with-next, no break")])
def test_a_title_low_on_a_page_starts_the_next_one_with_its_section(lines, how):
    """A template whose own text fills most of its first page, then the form. With 23 lines of it, the first
    rendering split the first section under the title and the plan starts it on page 2: its break now goes
    before the title. With 26 lines, the title keeps with the section in the first rendering already. Either
    way the template's text stays on page 1 and the title opens page 2 with its section (0.5.3.16 left it
    alone at the foot of page 1). The line counts are for the engine image's LibreOffice and fonts: should
    they no longer produce these layouts, the asserts on the break say so, never pass unseen."""
    from docx import Document
    from docx.oxml import OxmlElement

    d = Document()
    for i in range(lines):
        p = d.add_paragraph(f"שורה {i + 1} של המסמך של הארגון, טקסט קבוע שנשאר כפי שהוא.")
        p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
    d.add_paragraph("[[תוכן הטופס]]")
    d.add_paragraph("סוף המסמך")
    buf = io.BytesIO()
    d.save(buf)
    res = r2.generate(copy.deepcopy(SPEC), buf.getvalue(), previews=False)
    body = _body(res["_docx"])
    title = next(c for c, el in enumerate(body) if _text(el) == SPEC["title"])
    assert "keepNext" in _flags(body[title])
    assert ("pageBreakBefore" in _flags(body[title - 1])) == (lines == 23)
    pdf = pymupdf.open(stream=res["_pdf"], filetype="pdf")
    found = [(pno + 1, "".join(s["text"] for s in ln["spans"]).strip()) for pno, pg in enumerate(pdf)
             for b in pg.get_text("dict")["blocks"] for ln in b.get("lines", [])]
    assert {pno for pno, text in found if "שורה" in text} == {1}  # the template's own text, on page 1
    title_page = next(pno for pno, text in found if text == SPEC["title"])
    assert title_page == res["sections"][0]["boxes"][0]["page"] == 2, how  # the title with its first section
    first = res["parts"][0]
    assert (first["kind"], first["page"]) == ("body", 2) and first["box"]["h"] > 0.06
