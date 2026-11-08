"""Where the form itself landed in a customer's Word template (0.5.3.16): generate's `parts` there, for a
sample that frames the form. Only the form's own body, declaration and signature rows; never the template's
own text, its header or footer; a run starts at the form's first line (below the empty lines that clear a
header's boxes), and an end mark closes it. `tests/fixtures/generate-template-parts.json` holds real renders
of five templates, shared with the API."""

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
from app.generate import template as T
from conftest import needs_soffice

FIXTURES = Path(__file__).parent / "fixtures"
FIXTURE = json.loads((FIXTURES / "generate-template-parts.json").read_text(encoding="utf-8"))
SPEC_T1 = json.loads((FIXTURES / "r2-hybrid-t1-spec.json").read_text(encoding="utf-8"))
KINDS = {"body", "declaration", "signatures"}
W, H = 595.0, 842.0
COLUMN = (70.0, 525.0)


def _pdf(pages: int = 1, lines=(), rects=(), fills=(), rules=()) -> bytes:
    """Pages with text lines (page, top, text), outlined boxes and filled bars (page, y0, y1), and lines to
    write on (page, y)."""
    doc = pymupdf.open()
    for _ in range(pages):
        doc.new_page(width=W, height=H)
    for page, top, text in lines:
        doc[page].insert_text((80, top + 9), text, fontsize=10)
    for page, y in rules:
        doc[page].draw_line((COLUMN[0] + 200, y), (COLUMN[1], y), color=(0, 0, 0), width=0.5)
    for page, y0, y1 in rects:
        doc[page].draw_rect(pymupdf.Rect(COLUMN[0], y0, COLUMN[1], y1), color=(0, 0, 0), width=0.5)
    for page, y0, y1 in fills:
        doc[page].draw_rect(pymupdf.Rect(COLUMN[0], y0, COLUMN[1], y1), color=None, fill=(0.85, 0.85, 0.85))
    return doc.tobytes()


def _info(units, start: str | None = None, lead: int = 0, walls=()) -> dict:
    return {"units": [L.Unit(name, kind, section, None, est) for name, kind, section, est in units],
            "body_bottom": 780.0, "body_x": COLUMN, "body_w": W, "template": {},
            "form_start": start, "form_anchor": (units[0][0], lead), "template_marks": list(walls)}


def _spans(parts) -> list[tuple]:
    return [(p["kind"], p["page"], round(p["box"]["y"] * H, 1), round((p["box"]["y"] + p["box"]["h"]) * H, 1))
            for p in parts]


def test_the_form_starts_at_its_first_line_never_at_the_empty_lines_clearing_the_header():
    """A header box reaches over the body; the empty lines before the form clear it. The body starts at the
    form's title (its line's mark), and ends at the form's end mark, before the template's own text."""
    pdf = _pdf(lines=[(0, 200, "Form title"), (0, 252, "Name"), (0, 315, "Template closing text")],
               rects=[(0, 40, 150), (0, 248, 300)], fills=[(0, 228, 246)])
    info = _info([("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_end2", "end", None, 0.0)],
                 start="_R2_kb5", lead=1)
    pos = {"_R2_kb4": (0, 160.0), "_R2_kb5": (0, 200.0), "_R2_bar0": (0, 230.0), "_R2_group1": (0, 250.0),
           "_R2_end2": (0, 310.0)}
    parts = r2.template_parts(pdf, info, pos)
    assert _spans(parts) == [("body", 1, 199.0, 309.0)]
    box = parts[0]["box"]
    assert (box["x"], box["w"]) == (round(70 / W, 4), round(round(525 / W, 4) - round(70 / W, 4), 4))
    # with no line before its first block, the form starts at that block: its bar's fill included
    info["form_anchor"] = ("_R2_bar0", 0)
    assert _spans(r2.template_parts(pdf, info, pos)) == [("body", 1, 228.0, 309.0)]


def test_an_end_mark_closes_a_run_so_the_template_text_after_it_stays_outside():
    """Approvals placed after the template's own signatures: the form's body ends at its end mark, the
    template's text follows, then the approval is a body run of its own, ended by its own mark."""
    pdf = _pdf(lines=[(0, 102, "Field"), (0, 212, "Template declaration"), (0, 240, "Template signatures"),
                      (0, 392, "Template footer text")])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_end2", "end", None, 0.0),
             ("_R2_bar3", "bar", 1, 20.6), ("_R2_group4", "group", 1, 40.0), ("_R2_sigrow5", "sigrow", 1, 38.0),
             ("_R2_after6", "after", 1, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_end2": (0, 200.0), "_R2_bar3": (0, 280.0),
           "_R2_group4": (0, 300.0), "_R2_sigrow5": (0, 340.0), "_R2_after6": (0, 380.0)}
    parts = r2.template_parts(pdf, _info(units), pos)
    assert _spans(parts) == [("body", 1, 99.0, 199.0), ("body", 1, 279.0, 379.0)]


def test_a_lost_end_mark_still_ends_the_run_before_the_template_text():
    """Review R24 (P2-3): an end mark the PDF lost was dropped with the units, so the block before it reached
    the next unit placed (the approvals after the template's own declaration and signatures) and merged with
    it, over the template's text. Every unit is walked: a lost end mark still closes the run, the block
    before it ends with its own ink, and never past the template's own next block."""
    pdf = _pdf(lines=[(0, 122, "Field"), (0, 212, "Template declaration"), (0, 240, "Template signatures"),
                      (0, 392, "Template footer text")])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_end2", "end", None, 0.0),
             ("_R2_bar3", "bar", 1, 20.6), ("_R2_group4", "group", 1, 40.0), ("_R2_sigrow5", "sigrow", 1, 38.0),
             ("_R2_after6", "after", 1, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_bar3": (0, 280.0), "_R2_group4": (0, 300.0),
           "_R2_sigrow5": (0, 340.0), "_R2_after6": (0, 380.0),  # no _R2_end2
           "_R2_kb20": (0, 210.0), "_R2_kb21": (0, 238.0), "_R2_kb30": (0, 390.0)}
    spans = _spans(r2.template_parts(pdf, _info(units, walls=("_R2_kb20", "_R2_kb21", "_R2_kb30")), pos))
    assert [(k, p) for k, p, _a, _b in spans] == [("body", 1), ("body", 1)]
    assert spans[0][3] < 209.0 and spans[1][2:] == (279.0, 379.0)


@pytest.mark.parametrize("strip", ["sideways", "beside"])
def test_only_a_header_or_footer_line_across_the_column_stops_a_block(strip):
    """Review R24b (P3-3): a header's strip set sideways (a watermark, a side band) or a note beside the text
    column is never where the form's block ends: an open row ending the page keeps its line."""
    pdf = _pdf(pages=2, lines=[(0, 602, "Name")], rules=[(0, 629.5)])
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    if strip == "sideways":
        doc[0].insert_text((300, 625), "Strip", fontsize=8, rotate=90)  # inside the column, set sideways
    else:
        doc[0].insert_text((10, 615), "Strip", fontsize=8)  # level, beside the column
    pdf = doc.tobytes()
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 32.8), ("_R2_end2", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 575.0), "_R2_group1": (0, 600.0), "_R2_end2": (1, 100.0)}
    info = _info(units)
    info["band_words"] = ({"Strip"}, {"Name"})
    assert _spans(r2.template_parts(pdf, info, pos)) == [("body", 1, 574.0, 630.5)]


def test_the_words_of_a_block_moved_into_the_footer_are_the_footers():
    """Review (P1-1 follow-up): a block the person moved into the footer (`footer_blocks`) grows the footer
    up, so its words are the footer's too."""
    data = (FIXTURES / "template-letterhead-marker.docx").read_bytes()
    block = [b for b in T.load(data).blocks if b.role == "fixed_text" and b.text.strip()][-1]
    _docx, info, warnings = _built(data, SPEC_T1, parts={"footer_blocks": [block.id]})
    assert not any(w.startswith("block_kept") for w in warnings)
    words = r2._words(block.el) - info["band_words"][1]
    assert words and words <= info["band_words"][0]


def test_a_lost_end_on_the_page_of_the_approvals_never_stretches_a_section_over_the_template():
    """Review R24b (P3-6): section_boxes' same-page path. The form's end mark lost, the approvals after the
    template's own part on the same page: the first section's box stops at the template's next block."""
    pdf = _pdf(lines=[(0, 122, "Field"), (0, 212, "Template declaration"), (0, 240, "Template signatures")])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_end2", "end", None, 0.0),
             ("_R2_bar3", "bar", 1, 20.6), ("_R2_group4", "group", 1, 40.0), ("_R2_sigrow5", "sigrow", 1, 38.0),
             ("_R2_after6", "after", 1, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_bar3": (0, 280.0), "_R2_group4": (0, 300.0),
           "_R2_sigrow5": (0, 340.0), "_R2_after6": (0, 380.0), "_R2_kb20": (0, 210.0), "_R2_kb21": (0, 238.0)}
    info = _info(units, walls=("_R2_kb20", "_R2_kb21"))
    info["sections"] = {"slots": 2, "by_slot": {0: {"id": None, "n": 1, "title": "פרטים", "index": 0},
                                               1: {"id": None, "n": 2, "title": "אישור", "index": 1}}}
    first, approval = r2.section_boxes(pdf, info, pos, r2.template_parts(pdf, info, pos))
    assert [round((b["y"] + b["h"]) * H, 1) for b in first["boxes"]] == [209.0]
    assert [round(b["y"] * H, 1) for b in approval["boxes"]] == [279.0]


@pytest.mark.parametrize("title", [False, True])
def test_a_lost_mark_inside_the_form_never_makes_its_parts_overlap(title):
    """Review R24b (P2-1): a mark lost inside the form (the declaration's) made the block before it end at its
    own foot, which ran on over the declaration into the signature rows: body and signatures overlapped. The
    next mark placed ends it instead, as long as no end mark of the form's comes before that."""
    lines = [(0, 186, "I declare"), (0, 202, "Name ____")] + ([(0, 80, "Form title")] if title else [(0, 122, "Field")])
    pdf = _pdf(lines=lines, rects=[(0, 198, 240)] + ([] if title else [(0, 118, 170)]))
    units = ([] if title else [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 60.0)]) + \
        [("_R2_decl2", "decl", None, 24.0), ("_R2_sig3", "sig", None, 38.5), ("_R2_end4", "end", None, 0.0)]
    pos = {"_R2_sig3": (0, 200.0), "_R2_end4": (0, 250.0)}  # no _R2_decl2
    pos.update({"_R2_kb5": (0, 80.0)} if title else {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0)})
    spans = _spans(r2.template_parts(pdf, _info(units, start="_R2_kb5" if title else None, lead=int(title)), pos))
    assert spans == [("body", 1, 79.0 if title else 99.0, 198.0), ("signatures", 1, 198.0, 249.0)]


def test_a_box_never_reaches_into_the_templates_own_next_block():
    """With the form's end mark lost, the template's paragraph right under the form (closer than an empty
    line) is still its own: the parts and the section's box stop at its mark."""
    pdf = _pdf(lines=[(0, 122, "Field"), (0, 141, "Template text")])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_end2", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_kb9": (0, 140.0)}
    info = _info(units, walls=("_R2_kb9",))
    info["sections"] = {"slots": 1, "by_slot": {0: {"id": None, "n": 1, "title": "פרטים", "index": 0}}}
    parts = r2.template_parts(pdf, info, pos)
    assert _spans(parts) == [("body", 1, 99.0, 139.0)]
    (section,) = r2.section_boxes(pdf, info, pos, parts)
    assert round((section["boxes"][0]["y"] + section["boxes"][0]["h"]) * H, 1) == 139.0


def test_the_templates_own_blocks_are_told_from_the_forms():
    """keeps.form_marks: approvals placed after the neutral template's own signatures. The template's blocks
    between the form's end mark and its approvals are walls; no block holding a mark of the form's is one (a
    page break the form starts a page with may be: it stands at the top of its page, above all it could cap)."""
    spec = copy.deepcopy(SPEC_T1)
    spec["sections"][2]["signer"], spec["sections"][3]["signer"] = "ממונה ישיר", "מנהל אגף"
    docx, info, _w = _built((FIXTURES / "template-neutral.docx").read_bytes(), spec)
    assert info["template"]["signers_at"]  # placed apart, after the template's own part
    start, walls = keeps.form_marks(docx, info["units"], *info["form_anchor"])
    assert start == keeps.form_start(docx, *info["form_anchor"])
    body = list(etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")).find(qn("w:body")))
    child = {b.get(qn("w:name")): c for c, el in enumerate(body) for b in el.iter(qn("w:bookmarkStart"))}
    units = [(u, child[u.name]) for u in info["units"]]
    end = next(c for u, c in units if u.kind == "end")
    approvals = [c for u, c in units if c > end]
    walls = {int(n[len(keeps.MARK):]) for n in walls}
    assert not walls & {c for _u, c in units}
    assert approvals and any(end < c < min(approvals) for c in walls)
    assert not any(int(start[len(keeps.MARK):]) <= c <= end for c in walls)


def test_approvals_that_follow_each_other_are_one_run():
    """Two approvals placed together (after the form's rows, or after the template's own part): an approval's
    end mark bounds its rows, and the next one follows it directly, so they are one run, as on our own page."""
    pdf = _pdf(lines=[(0, 102, "Approval one"), (0, 182, "Approval two"), (0, 300, "Template text")])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 40.0), ("_R2_sigrow2", "sigrow", 0, 38.0),
             ("_R2_after3", "after", 0, 0.0), ("_R2_bar4", "bar", 1, 20.6), ("_R2_group5", "group", 1, 40.0),
             ("_R2_sigrow6", "sigrow", 1, 38.0), ("_R2_after7", "after", 1, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_sigrow2": (0, 150.0), "_R2_after3": (0, 172.0),
           "_R2_bar4": (0, 180.0), "_R2_group5": (0, 200.0), "_R2_sigrow6": (0, 230.0), "_R2_after7": (0, 252.0)}
    assert _spans(r2.template_parts(pdf, _info(units), pos)) == [("body", 1, 99.0, 251.0)]


def test_a_run_ending_a_page_stops_at_its_own_block_never_the_footer_above_the_margin():
    """The template's footer stands 5 cm above its bottom margin (an address block): a run ending the page
    ends with its own table, and so does the section's box; on our own page the sections are as before."""
    pdf = _pdf(pages=2, lines=[(0, 602, "Field"), (0, 700, "Template address line")], rects=[(0, 598, 650)])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 60.0), ("_R2_end2", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 560.0), "_R2_group1": (0, 600.0), "_R2_end2": (1, 100.0)}
    info = _info(units)
    info["sections"] = {"slots": 1, "by_slot": {0: {"id": None, "n": 1, "title": "פרטים", "index": 0}}}
    parts = r2.template_parts(pdf, info, pos)
    assert _spans(parts) == [("body", 1, 559.0, 651.0)]
    (section,) = r2.section_boxes(pdf, info, pos, parts)
    assert [round((b["y"] + b["h"]) * H, 1) for b in section["boxes"]] == [651.0]
    del info["template"]  # our own page: what is drawn down to the margin, as in 0.5.3.15
    (section,) = r2.section_boxes(pdf, info, pos, None)
    assert [round((b["y"] + b["h"]) * H, 1) for b in section["boxes"]] > [700.0]


@pytest.mark.parametrize("kind, est, ink, line", [
    ("group", 32.8, "Name", 629.5),  # an open field (no section boxes): its label, its line at the row's foot
    ("sig", 38.5, "Applicant", 632.0)])  # a signer: the role, then «שם ____ תאריך ____ חתימה ____» a row lower
def test_a_row_ending_a_page_keeps_its_line_and_still_never_the_footer(kind, est, ink, line):
    """Review R24 (P1-1): the gap between a row's label (or role) and the line it is filled in on is wider than
    an empty line, so its own height is crossed first; the template's footer 60 pt further down stays out."""
    pdf = _pdf(pages=2, lines=[(0, 602, ink), (0, line + 1, "____" if kind == "sig" else ""),
                               (0, line + 60, "Template footer, 60 pt under the line")],
               rules=[(0, line)] if kind == "group" else ())
    units = [("_R2_bar0", "bar", 0, 20.6), (f"_R2_{kind}1", kind, 0 if kind == "group" else None, est),
             ("_R2_end2", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 575.0), f"_R2_{kind}1": (0, 600.0), "_R2_end2": (1, 100.0)}
    info = _info(units)
    info["sections"] = {"slots": 1, "by_slot": {0: {"id": None, "n": 1, "title": "פרטים", "index": 0}}}
    parts = r2.template_parts(pdf, info, pos)
    bottom = max(y1 for _k, _p, _y0, y1 in _spans(parts))
    assert line < bottom < line + 15  # its line inside; nothing of the footer
    if kind == "group":
        (section,) = r2.section_boxes(pdf, info, pos, parts)
        assert round((section["boxes"][-1]["y"] + section["boxes"][-1]["h"]) * H, 1) == bottom


def test_a_footer_line_close_under_the_last_row_is_never_the_forms():
    """tpl-17 (netanya): the template's footer stands 10 pt under the form's last row, a framed box of notes
    whose estimate at the template's size reaches past it. A line of the template's own header or footer
    (its words are those parts', not the form's) is never taken into a run or a section."""
    pdf = _pdf(pages=2, lines=[(0, 676, "Notes"), (0, 760, "Template street address 12")], rects=[(0, 674, 750)])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 65.4), ("_R2_end2", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 650.0), "_R2_group1": (0, 674.6), "_R2_end2": (1, 100.0)}
    info = _info(units)
    info["scale"], info["band_words"] = 1.2, ({"Template", "street", "address", "12"}, {"Notes"})
    info["sections"] = {"slots": 1, "by_slot": {0: {"id": None, "n": 1, "title": "הערות", "index": 0}}}
    parts = r2.template_parts(pdf, info, pos)
    assert _spans(parts) == [("body", 1, 649.0, 751.0)]
    (section,) = r2.section_boxes(pdf, info, pos, parts)
    assert round((section["boxes"][0]["y"] + section["boxes"][0]["h"]) * H, 1) == 751.0


def test_the_title_alone_at_the_foot_of_a_page_is_a_run_of_its_own():
    pdf = _pdf(pages=2, lines=[(0, 760, "Form title"), (1, 82, "Field")], rects=[(1, 78, 130)])
    units = [("_R2_group0", "group", 0, 60.0), ("_R2_end1", "end", None, 0.0)]
    pos = {"_R2_kb3": (0, 760.0), "_R2_group0": (1, 80.0), "_R2_end1": (1, 140.0)}
    parts = r2.template_parts(pdf, _info(units, start="_R2_kb3", lead=1), pos)
    assert [(k, page) for k, page, _y0, _y1 in _spans(parts)] == [("body", 1), ("body", 2)]
    assert _spans(parts)[0][2] == 759.0 and _spans(parts)[0][3] < 780.0


def test_the_forms_declaration_and_signatures_with_the_sections_giving_way():
    pdf = _pdf(lines=[(0, 122, "Field"), (0, 191, "I declare"), (0, 222, "Name ____ Date ____")],
               rects=[(0, 118, 180), (0, 218, 260)])
    units = [("_R2_bar0", "bar", 0, 20.6), ("_R2_group1", "group", 0, 60.0), ("_R2_decl2", "decl", None, 24.0),
             ("_R2_sig3", "sig", None, 38.5), ("_R2_end4", "end", None, 0.0)]
    pos = {"_R2_bar0": (0, 100.0), "_R2_group1": (0, 120.0), "_R2_decl2": (0, 190.0), "_R2_sig3": (0, 220.0),
           "_R2_end4": (0, 270.0)}
    info = _info(units)
    info["sections"] = {"slots": 1, "by_slot": {0: {"id": "s1", "n": 1, "title": "פרטים", "index": 0}}}
    parts = r2.template_parts(pdf, info, pos)
    assert _spans(parts) == [("body", 1, 99.0, 189.0), ("declaration", 1, 189.0, 218.0),
                             ("signatures", 1, 218.0, 269.0)]
    (section,) = r2.section_boxes(pdf, info, pos, parts)
    (box,) = section["boxes"]
    assert round(box["y"] + box["h"], 4) <= parts[1]["box"]["y"]


def _built(template: bytes, spec: dict, **kw) -> tuple[bytes, dict, list[str]]:
    info: dict = {}
    docx, warnings = r2.build_docx(copy.deepcopy(spec), template, None, info=info, **kw)
    return docx, info, warnings


def test_the_forms_first_line_is_its_title_below_the_empty_line_that_clears_the_header():
    """The production clerk sheet's shape, the form put at its start: an empty line of the boxes' depth goes
    before the form, and the mark of the form's first line is its title's, never that line's."""
    from test_template_p2 import _boxed
    from test_template_r4 import SPEC

    docx, info, warnings = _built(_boxed(lead=0), SPEC, insert_at="b0:before")
    assert any(w.startswith("body_moved_below_header: page 1 (the form starts") for w in warnings)
    name = keeps.form_start(docx, *info["form_anchor"])
    child = int(name[len(keeps.MARK):])
    body = list(etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")).find(qn("w:body")))
    text = lambda el: "".join(t.text or "" for t in el.iter(qn("w:t")))  # noqa: E731
    assert info["form_anchor"][1] == 1 and text(body[child]) == SPEC["title"]
    assert text(body[child - 1]) == ""  # the empty line that clears the boxes
    # with no title, the form starts at its first block, the one holding the mark it is found from
    docx, info, _w = _built(_boxed(lead=0), {**SPEC, "title": ""}, insert_at="b0:before")
    child = int(keeps.form_start(docx, *info["form_anchor"])[len(keeps.MARK):])
    body = list(etree.fromstring(zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")).find(qn("w:body")))
    assert info["form_anchor"][1] == 0
    assert any(b.get(qn("w:name")) == info["form_anchor"][0] for b in body[child].iter(qn("w:bookmarkStart")))


def test_a_page_break_is_never_the_forms_first_line():
    """Review R24 (P3-6): with no title, subtitle or אל/מאת, the form starts at its first block, even when a
    page break stands before it (the plan starts its first section on a new page): never a tiny run there."""
    data = (FIXTURES / "template-letterhead-marker.docx").read_bytes()
    _docx, info, _w = _built(data, {**SPEC_T1, "title": ""}, layout=L.Layout(break_before={0}))
    assert info["form_anchor"][1] == 0
    _docx, info, _w = _built(data, SPEC_T1, layout=L.Layout(break_before={0}))
    assert info["form_anchor"][1] == 2  # its title, then the page break: it starts at its title


@pytest.mark.parametrize("name, own", [("template-neutral.docx", {"body"}),
                                        ("template-letterhead-marker.docx", KINDS),
                                        ("t8422.docx", {"body", "declaration"})])
def test_no_part_of_a_kind_the_template_has_of_its_own(name, own):
    """A template with its own declaration and signatures: the spec's are not drawn, and nothing of the
    template's is a part. Without them the form's own are; with its own signatures only (t8422), the form's
    declaration is a part and no signatures are (per kind, as the orchestrator confirmed)."""
    docx, info, _w = _built((FIXTURES / name).read_bytes(), SPEC_T1)
    pos = {u.name: (0, 60.0 + 9 * i) for i, u in enumerate(info["units"])}
    assert {p["kind"] for p in r2.template_parts(_pdf(), info, pos)} == own


def test_a_failure_finding_the_marks_costs_only_the_forms_first_line(monkeypatch):
    """Review R24 (P3-7): reading the form's first line and the template's own blocks from the DOCX never
    costs the rendering; without them a run starts at the form's first block, with no walls."""
    from app import office

    monkeypatch.setattr(office, "convert", lambda *a, **k: _pdf())

    def broken(*a, **k):
        raise RuntimeError("unreadable")

    monkeypatch.setattr(keeps, "form_marks", broken)
    _docx, _w, _p, info, _t = r2._render(copy.deepcopy(SPEC_T1),
                                         (FIXTURES / "template-letterhead-marker.docx").read_bytes(), None)
    assert info["form_start"] is None and info["template_marks"] == [] and info["units"]


def test_a_failure_reading_the_parts_never_costs_the_form(monkeypatch):
    from app import office
    from test_template_r4 import letterhead

    units: list = []
    monkeypatch.setattr(office, "soffice_available", lambda: True)

    def render(spec, template, assets, plan=None, insert_at=None, parts=None, keeps=None):
        info: dict = {}
        docx, warnings = r2.build_docx(copy.deepcopy(spec), template, assets, layout=plan, info=info,
                                       insert_at=insert_at, parts=parts)
        units[:] = info["units"]
        return docx, warnings, _pdf(), info, 0.5

    def broken(*a, **k):
        raise RuntimeError("x" * 300)

    monkeypatch.setattr(r2, "_render", render)
    monkeypatch.setattr(L, "positions", lambda pdf: {u.name: (0, 100.0 + 20 * i) for i, u in enumerate(units)})
    monkeypatch.setattr(r2, "template_parts", broken)
    res = r2.generate(copy.deepcopy(SPEC_T1), letterhead(), previews=False)
    assert "parts" not in res and len(res["sections"]) == len(SPEC_T1["sections"])
    (warning,) = [w for w in res["warnings"] if w.startswith("parts_unavailable: RuntimeError: x")]
    assert len(warning) == 200


@pytest.mark.parametrize("case", sorted(FIXTURE["cases"]))
def test_the_shared_fixture_has_the_contracts_shape(case):
    """A check of the committed JSON alone (it renders nothing): what the API reads from it
    (StudioTemplateRenderer::parts) has the contract's shape. The form's own kinds, boxes in [0, 1] at 4
    decimals, sorted by page and height, runs never overlapping (touching is fine), none of a kind the
    template has of its own, and sections clear of the form's declaration and signatures. That the engine
    renders these values is checked where LibreOffice is (test_the_shared_fixture_is_what_the_engine_renders,
    and the container gate for all five cases)."""
    c = FIXTURE["cases"][case]
    parts = c["parts"]
    assert parts and {p["kind"] for p in parts} <= KINDS and parts[0]["kind"] == "body"
    for p in parts:
        b = p["box"]
        assert set(b) == {"x", "y", "w", "h"} and 1 <= p["page"] <= c["page_count"]
        assert all(0 <= v <= 1 and round(v, 4) == v for v in b.values()) and round(b["y"] + b["h"], 4) <= 1
    assert parts == sorted(parts, key=lambda p: (p["page"], p["box"]["y"]))
    for a, b in zip(parts, parts[1:]):
        assert a["page"] < b["page"] or round(a["box"]["y"] + a["box"]["h"], 4) <= b["box"]["y"]
    for kind, code in (("declaration", "declaration_in_template"), ("signatures", "signatures_in_template")):
        assert (code in c["warning_codes"]) == (kind not in {p["kind"] for p in parts})
    assert [s["title"] for s in c["sections"]] == [s["title"] for s in SPEC_T1["sections"]]
    closing = [p for p in parts if p["kind"] != "body"]
    for box in (b for s in c["sections"] for b in s["boxes"]):
        for p in (p for p in closing if p["page"] == box["page"]):
            assert round(box["y"] + box["h"], 4) <= p["box"]["y"] or round(p["box"]["y"] + p["box"]["h"], 4) <= box["y"]


@needs_soffice
@pytest.mark.parametrize("case", sorted(k for k, v in FIXTURE["cases"].items() if v["template"]))
def test_the_shared_fixture_is_what_the_engine_renders(case):
    c = FIXTURE["cases"][case]
    res = r2.generate(copy.deepcopy(SPEC_T1), (Path(__file__).parent.parent / c["template"]).read_bytes(),
                      previews=False, insert_at=c["insert_at"])
    assert res["page_count"] == c["page_count"]
    assert res["parts"] == c["parts"] and res["sections"] == c["sections"]


def test_the_delivered_docx_carries_no_mark_of_the_rendering():
    """The marks the parts are read from are the render copy's (keeps.mark): the DOCX has none of them."""
    docx, _info, _w = _built((FIXTURES / "template-letterhead-marker.docx").read_bytes(), SPEC_T1)
    xml = zipfile.ZipFile(io.BytesIO(docx)).read("word/document.xml")
    assert keeps.MARK.encode() not in xml and keeps.MARK.encode() in zipfile.ZipFile(
        io.BytesIO(keeps.mark(docx))).read("word/document.xml")
