"""insert_line placement: the first truly empty slot, in a fixed order."""

import pymupdf
import pytest
from bidi.algorithm import get_display

from app.pdf import apply as pdf_apply
from app.pdf import insert
from app.pdf.fallback import font_path
from conftest import corpus_file, fixture_bytes

WHATSAPP = "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"
INSERT = {"rules": [{"id": "r3", "type": "insert_line", "text": WHATSAPP}]}


def _form(lines, extras=()):
    """An A4 page of right-aligned Hebrew lines: (right edge, baseline, text, size)."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    path = font_path()
    page.insert_font(fontname="F1", fontfile=path)
    font = pymupdf.Font(fontfile=path)
    for x1, y, text, size in lines:
        vis = get_display(text, base_dir="R")
        page.insert_text((x1 - font.text_length(vis, size), y), vis, fontname="F1", fontsize=size)
    for extra in extras:
        extra(page)
    return doc.tobytes()


BODY = [(560, 80 + 22 * i, "שורת טקסט רגילה בגוף הטופס מספר " + str(i), 11) for i in range(10)]


def _insert(data):
    res = pdf_apply.apply(data, INSERT, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    op = next(o for o in res["ops"] if o["type"] == "insert_line")
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert out.page_count == pymupdf.open(stream=data, filetype="pdf").page_count  # never a new page
    return op, out


@pytest.mark.parametrize("name,placement", [("t972.pdf", "above_form_code"), ("T20.pdf", "above_form_code"),
                                            ("t100.pdf", "above_form_code"), ("t8003.pdf", "below_gender_note")])
def test_customer_samples_keep_their_footer_placement(name, placement):
    op, _out = _insert(fixture_bytes(name))
    assert op["placement"] == placement


def test_above_the_form_code_when_free():
    op, _out = _insert(_form(BODY + [(560, 800, "בל/123 (04.2020)", 8)]))
    assert op["placement"] == "above_form_code"
    assert abs(op["bbox"][2] - 561) < 1.5  # right-aligned with the code


def test_a_shaded_box_is_not_empty_space():
    """A light fill above the form code: the line goes elsewhere."""
    def shade(page):
        page.draw_rect(pymupdf.Rect(380, 770, 565, 792), color=None, fill=(0.93, 0.93, 0.93))

    op, out = _insert(_form(BODY + [(560, 800, "בל/123 (04.2020)", 8)], [shade]))
    assert op["placement"] != "above_form_code"
    box = pymupdf.Rect(op["bbox"])
    assert not box.intersects(pymupdf.Rect(380, 770, 565, 792))


def test_bottom_margin_right_aligned_to_the_text_column():
    """No footer at all: under the last line, right-aligned to the column,
    at least 8 mm from every edge."""
    op, out = _insert(_form(BODY))
    assert op["placement"] == "bottom_margin"
    box = pymupdf.Rect(op["bbox"])
    edge = 8 * 72 / 25.4
    assert box.y1 <= 842 - edge and box.x0 >= edge and box.x1 <= 595 - edge
    assert abs(box.x1 - 561) < 1.5
    assert box.y0 > 80 + 22 * 9  # below the last line


def test_free_gap_only_with_nothing_but_footer_below():
    """The footer is packed down to the printable edge: the line goes into the
    gap above it, right above the footer, because only footer material
    (a rule, the gender note, the form code, a page number) lies below."""
    note = "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד ופונה לכלל הציבור"
    footer = [(560, 790, note, 10), (560, 806, "בל/123 (04.2020) מהדורה מעודכנת לשנה זו", 8),
              (300, 830, "2", 8)]

    def rule(page):
        page.draw_line((40, 778), (560, 778), color=(0, 0, 0), width=0.5)

    op, out = _insert(_form(BODY + footer, [rule]))
    assert op["placement"] == "free_gap", op
    box = pymupdf.Rect(op["bbox"])
    assert 700 < box.y0 and box.y1 <= 778 - 2  # just above the footer, not after the body
    assert abs(box.x1 - 561) < 1.5


def test_no_free_gap_above_body_content():
    """A gap with more of the form's body below it is mid-form: refused."""
    note = "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד ופונה לכלל הציבור"
    body_low = [(560, 700 + 14 * i, "שורה צפופה בתחתית הטופס " + str(i), 11) for i in range(6)]
    footer = [(560, 790, note, 10), (560, 806, "בל/123 (04.2020) מהדורה מעודכנת לשנה זו", 8),
              (300, 830, "2", 8)]

    def rule(page):
        page.draw_line((40, 778), (560, 778), color=(0, 0, 0), width=0.5)

    res = pdf_apply.apply(_form(BODY + body_low + footer, [rule]), INSERT, {}, {}, previews=False)
    ops = [o for o in res["ops"] if o["type"] == "insert_line"]
    assert not ops or ops[0]["placement"] != "free_gap" or pymupdf.Rect(ops[0]["bbox"]).y0 > 770


def test_bottom_margin_line_is_regular_weight_at_footer_size():
    """No footer neighbour: the body size (at most 10 pt), never bold."""
    heading = [(560, 300, "כותרת מודגשת בתחתית העמוד", 14)]
    op, out = _insert(_form(BODY + heading))
    assert op["placement"] == "bottom_margin"
    spans = [s for b in out[0].get_text("dict", clip=pymupdf.Rect(op["bbox"]))["blocks"]
             for line in b.get("lines", []) for s in line["spans"]]
    assert spans and all(not (s["flags"] & 16) and "bold" not in s["font"].lower() for s in spans)
    assert all(8.0 <= s["size"] <= 10.0 for s in spans)


def test_no_space_anywhere_is_reported():
    lines = [(560, 30 + 12 * i, "שורה צפופה לאורך כל העמוד " + str(i), 10) for i in range(66)]
    res = pdf_apply.apply(_form(lines), INSERT, {}, {}, previews=False)
    skip = next(s for s in res["skipped"] if s["rule_id"] == "r3")
    assert skip["reason_code"] == "insert_no_space" and skip["requested"]


def test_placement_order_is_fixed():
    assert insert.PLACEMENTS == ("above_form_code", "above_gender_note", "below_gender_note", "bottom_margin",
                                 "free_gap")


def _footer_doc(hidden_label: bool) -> bytes:
    """A visible form code, and optionally a duplicate one under a white box."""
    def cover(page):
        if hidden_label:
            page.draw_rect(pymupdf.Rect(300, 760, 570, 775), color=None, fill=(1, 1, 1))

    lines = BODY + [(560, 790, "בל/123 (04.2020)", 9)]
    if hidden_label:
        lines.append((560, 771, "בל/123 (04.2020)", 9))
    return _form(lines, [cover])


VERSION = {"rules": [{"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": False}]}


def test_hidden_duplicate_label_stays_hidden():
    from app.pdf import editor as ed

    data = _footer_doc(hidden_label=True)
    res = pdf_apply.apply(data, VERSION, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert sum(1 for o in res["ops"] if o["type"] == "bump_version_label") == 2
    vis = next(c for c in res["qa"]["checks"] if c["id"] == "visibility")
    assert vis["data"]["hidden_lines"] == 1
    # The old behaviour, new glyphs painted last, surfaces the hidden label.
    real = ed.PageEditor._anchor
    try:
        ed.PageEditor._anchor = lambda self, ch: None
        bad = pdf_apply.apply(data, VERSION, {}, {}, previews=False)
    finally:
        ed.PageEditor._anchor = real
    assert bad["qa"]["grade"] == "red" and "check_visibility" in bad["qa"]["reason_codes"]


def test_overlap_check_fires_on_a_version_bump(monkeypatch):
    """New label digits laid out 6 pt off, onto the bracket beside them."""
    from app.pdf import editor as ed

    real = ed.PageEditor._plan_line

    def misplaced(self, seg, parts, extra_right=0.0):
        res = real(self, seg, parts, extra_right)
        for w in res.writes:
            if any(c.isdigit() for c in w.text) and not w.shadow:
                w.xs = [x - 6.0 for x in w.xs]
        return res

    monkeypatch.setattr(ed.PageEditor, "_plan_line", misplaced)
    res = pdf_apply.apply(_form(BODY + [(560, 790, "בל/123 (04.2020)", 9)]), VERSION, {}, {}, previews=False)
    assert res["qa"]["grade"] == "red" and "check_overlap" in res["qa"]["reason_codes"]


def test_overlap_check_fires_on_an_inserted_line(monkeypatch):
    """A line forced onto existing text is caught by the QA, whatever the placement said."""
    monkeypatch.setattr(insert.Occupancy, "free", lambda self, ink, bounds=None: True)
    data = _form(BODY + [(560, 790, "בל/123 (04.2020)", 9), (560, 778, "שורה קיימת בדיוק מעל הקוד", 9)])
    res = pdf_apply.apply(data, INSERT, {}, {}, previews=False)
    assert res["qa"]["grade"] == "red" and "check_overlap" in res["qa"]["reason_codes"]


def test_inserting_ascii_with_only_bold_fonts_does_not_crash():
    from app.pdf.fallback import font_path

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    bold = font_path(bold=True)
    page.insert_font(fontname="F1", fontfile=bold)
    page.insert_text((300, 790), "123/45 CODE", fontname="F1", fontsize=9)
    plan = {"rules": [{"id": "r3", "type": "insert_line", "text": "www.btl.gov.il"}]}
    res = pdf_apply.apply(doc.tobytes(), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] in ("green", "yellow", "red")


def _cid2_without_map(data: bytes) -> list[int]:
    doc = pymupdf.open(stream=data, filetype="pdf")
    return [x for x in range(1, doc.xref_length())
            if doc.xref_get_key(x, "Subtype")[1] == "/CIDFontType2" and doc.xref_get_key(x, "CIDToGIDMap")[0] == "null"]


def test_a_fallback_font_names_its_cid_to_gid_map():
    """ISO 32000-1 Table 117 (PDF/UA 7.21.3.2): an embedded Type 2 CIDFont
    names its CIDToGIDMap. The fallback font a new line is set in (Liberation
    Sans, through insert_font) had none: veraPDF failed t972 with the
    WhatsApp line, never without it."""
    data = fixture_bytes("t972.pdf")
    plan = {"rules": [{"id": "w", "type": "insert_line", "text": "אפשר לפנות אלינו גם בוואטסאפ 050-0000000",
                       "placement": "above_footer_code", "style": "match_neighbor"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert any("Liberation" in f[3] for f in out.get_page_fonts(0))  # the line is in the fallback font
    assert _cid2_without_map(data) == [] and _cid2_without_map(res["_output"]) == []


def test_the_same_edit_is_the_same_bytes():
    """An edit run twice gives the same file: the fallback font's subset no
    longer carries the clock (fontTools head.modified) and the PDF keeps its
    /ID. A stored version can be told from a new one by its hash."""
    data = fixture_bytes("t972.pdf")
    plan = {"rules": [{"id": "w", "type": "insert_line", "text": "אפשר לפנות אלינו גם בוואטסאפ 050-0000000",
                       "placement": "above_footer_code", "style": "match_neighbor"},
                      {"id": "r", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
                       "morphology": "he_definite_np"}]}
    import time

    first = pdf_apply.apply(data, plan, {}, {}, previews=False)["_output"]
    time.sleep(1.1)
    assert pdf_apply.apply(data, plan, {}, {}, previews=False)["_output"] == first
    assert pymupdf.open(stream=first, filetype="pdf").xref_get_key(-1, "ID") == \
        pymupdf.open(stream=data, filetype="pdf").xref_get_key(-1, "ID")


def test_a_parent_tree_written_inline_still_gets_the_new_line_tagged():
    """LibreOffice writes a page's ParentTree entry as the array itself
    («/Nums [0 [7 0 R 9 0 R …]]»), not a reference to one. The inserted line
    went untagged there (BTL's own letterhead PDF: tags check failed, yellow);
    it is now a P element like on a Word export."""
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    root = int(doc.xref_get_key(doc.pdf_catalog(), "StructTreeRoot")[1].split()[0])
    tree = int(doc.xref_get_key(root, "ParentTree")[1].split()[0])
    kind, nums = doc.xref_get_key(tree, "Nums")
    key, ref = nums.strip("[]").split(None, 1)
    inline = doc.xref_object(int(ref.split()[0]), compressed=True).strip()
    doc.xref_set_key(tree, "Nums", f"[{key} {inline}]")
    data = doc.tobytes()
    res = pdf_apply.apply(data, INSERT, {}, {}, previews=False)
    op = next(o for o in res["ops"] if o["type"] == "insert_line")
    assert op["tagged"] and res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    root = int(out.xref_get_key(out.pdf_catalog(), "StructTreeRoot")[1].split()[0])
    tree = int(out.xref_get_key(root, "ParentTree")[1].split()[0])
    nums = out.xref_get_key(tree, "Nums")[1]
    assert nums.count("[") == 2 and len(inline.split("R")) < len(nums.split("R"))  # still inline, one more element


def _corpus_last_page_insert(name: str):
    path = corpus_file(name)
    if path is None:
        pytest.skip("BTL corpus not available")
    data = path.read_bytes()
    res = pdf_apply.apply(data, INSERT, {}, {}, previews=False)
    ops = [o for o in res["ops"] if o["type"] == "insert_line"]
    return res, ops


@pytest.mark.parametrize("name, placement", [
    # «בל'20480»: a form code written with a geresh was not one, so nothing went above it
    ("t20480.pdf", "above_form_code"),
    # a footer row framed by a rule above it and short vertical rules at its sides: the gap above it is free
    ("t330.pdf", "free_gap"),
    # an A5 page whose text runs past the 8 mm print margin: the line was flush with it, its clearance outside
    ("t88N.pdf", "bottom_margin"),
])
def test_the_whatsapp_line_finds_its_place_on_forms_it_missed(name, placement):
    """Review of batch 1: three of the 58 forms the WhatsApp line was refused
    on had room, missed by the slot detection."""
    res, ops = _corpus_last_page_insert(name)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    assert [o["placement"] for o in ops] == [placement]


@pytest.mark.parametrize("name, page, pages", [
    ("t758.pdf", 1, 2),  # its last page full: page 1, above the form code
    ("t73.pdf", 2, 3),  # a middle page, above the form code
    ("t20480.pdf", 11, 11),  # the last page has room: it stays there
])
def test_the_line_goes_on_the_last_page_with_room(name, page, pages):
    """Pilot (Tomer, 1A): a form whose last page has no room takes the line on
    the last page before it that has, by the same slots and the same checks
    (18 of the library's 51 refusals). A last page with room is used as
    before."""
    res, ops = _corpus_last_page_insert(name)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    assert res["page_count"] == pages and [(o["page"], o["placement"]) for o in ops] == [(page, "above_form_code")]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert "050-0000000" in out[page - 1].get_text() and all(
        "050-0000000" not in out[k].get_text() for k in range(pages) if k != page - 1)


CITED = [(560, 400, "יש לצרף לבקשה את טופס בל/360 (04.2020) החתום", 11)]
HEADER_CODE = [(560, 40, "בל/360 (04.2020)", 8)]
NOTE_UNDER_TITLE = [(560, 60, "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד", 10)]


def _lines_to_write_on(page):
    for y in (700, 730, 760, 790, 815):  # a handwriting area down to the page's foot
        page.draw_line((40, y), (560, y), color=(0, 0, 0), width=0.5)


@pytest.mark.parametrize("lines, extras", [
    (BODY + HEADER_CODE, ()),  # the page's only code is in its header
    (BODY + CITED, ()),  # its only code is a sentence citing another form
    (BODY + NOTE_UNDER_TITLE, ()),  # the gender note under the title
    (BODY, (_lines_to_write_on,)),  # the gap above a handwriting area
])
def test_a_page_before_the_last_takes_the_line_only_at_its_foot(lines, extras):
    """Review of 1A: the slots were made for the last page. On an earlier one,
    above a form code in the header or cited by a sentence, under a gender
    note at the top, or above a line to write on, the new line landed inside
    the form. There, a slot's anchor must be in the page's last 15% and only
    footer material below it (a rule across the column counting as the
    form's): the line goes to the page's foot, or not on that page."""
    from app.pdf import textmodel

    doc = pymupdf.open(stream=_form(lines, extras), filetype="pdf")
    page_model = textmodel.build(doc).pages[0]
    try:
        _writes, box, placement = insert.plan_insert(doc, page_model, WHATSAPP, earlier=True)
    except insert.InsertError as err:
        assert err.code == "insert_no_space"
        return
    assert box.y0 >= insert.EARLIER_BAND * 842 - 12 and placement not in ("above_gender_note", "below_gender_note")
    if lines[-1][1] < 700:  # a code or note high on the page: never its slot
        assert placement != "above_form_code"


def test_on_the_last_page_the_slots_are_as_before():
    """The last page keeps its slots as in 0.5.3.10: the gap above a
    handwriting area there still takes the line (the stricter rules are for
    the pages before it)."""
    from app.pdf import textmodel

    doc = pymupdf.open(stream=_form(BODY, (_lines_to_write_on,)), filetype="pdf")
    _writes, _box, placement = insert.plan_insert(doc, textmodel.build(doc).pages[0], WHATSAPP)
    assert placement == "free_gap"


def _inheriting_last_page() -> bytes:
    """Page 1 with room at its foot (its own resources); page 2 full of Latin
    text in a font without Hebrew, its resources inherited from the page
    tree's root (none of its own)."""
    doc = pymupdf.open(stream=_form(BODY + [(560, 806, "בל/123 (04.2020)", 8)]), filetype="pdf")
    last = doc.new_page(width=595, height=842)
    for i in range(54):
        last.insert_text((40, 40 + 14.5 * i), "Latin line that fills the page " * 3, fontsize=11)
    pages = int(doc.xref_get_key(doc.pdf_catalog(), "Pages")[1].split()[0])
    _kind, res = doc.xref_get_key(last.xref, "Resources")
    doc.xref_set_key(pages, "Resources", res)
    doc.xref_set_key(last.xref, "Resources", "null")
    return doc.tobytes()


def test_a_page_the_line_did_not_go_on_keeps_its_resources():
    """Review of edb5fd508: the fallback font tried on a page the line did not
    go on was taken out again through the page's own /Resources; a page that
    inherits them got an empty one of its own, hiding the inherited fonts,
    and rendered blank, graded green (its content stream unchanged). The font
    now stays, unused, as before; and an untouched page whose fonts or
    images no longer resolve fails untouched_pages."""
    from app.pdf import qa

    data = _inheriting_last_page()
    before = pymupdf.open(stream=data, filetype="pdf")
    assert not before[1].get_contents() or before.xref_get_key(before[1].xref, "Resources")[0] == "null"
    res = pdf_apply.apply(data, INSERT, {}, {}, previews=False)
    assert [(o["page"], o["placement"]) for o in res["ops"] if o["type"] == "insert_line"] == [(1, "above_form_code")]
    assert res["qa"]["grade"] == "green", res["qa"]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert qa.page_resources(before, 1) <= qa.page_resources(out, 1)
    assert out[1].get_pixmap(dpi=40).samples == before[1].get_pixmap(dpi=40).samples
    # a page whose resources stop resolving, its content the same: caught
    hidden = pymupdf.open(stream=data, filetype="pdf")
    hidden.xref_set_key(hidden[1].xref, "Resources", "<</Font<<>>>>")
    hidden = pymupdf.open(stream=hidden.tobytes(), filetype="pdf")
    check = qa.unchanged_pages(before, hidden, set())
    assert not check.ok and "lost fonts or images: [2]" in check.detail


def test_a_footer_line_is_its_code_label_and_footer_words_only():
    """Review of 318353830: six letters besides the code let a short sentence
    through («יש לצרף טופס בל/360» keeps exactly six). Now none may remain
    beyond the code, the version label and the footer words (עמוד, עמ׳, מתוך,
    טופס, מס׳, גרסה, מהדורה, עדכון, סניף), the apostrophe forms included."""
    from types import SimpleNamespace

    def like(text):
        return insert.footer_like(SimpleNamespace(text=text))

    for text in ("בל/360 (03.2026) עמ׳ 2", "בל/360 (03.2026) עמ' 2 מתוך 3", "טופס בל/360 מהדורה 03.2026",
                 "בל/ 3532 (02.2026)", "בל/10602)12.2018(", "מס’ טופס בל/360 גרסה 2"):
        assert like(text), text
    for text in ("יש לצרף טופס בל/360", "ראה טופס בל/360", "מצורף טופס בל/360", "יש לצרף את טופס בל/360 החתום"):
        assert not like(text), text


def test_a_scanning_notice_or_a_page_number_reads_as_its_footer_only():
    """Review of 428f058d0: «סריקה» or «לשימוש פנימי» made any line footer,
    so on a page before the last a foot notice («המידע ישמש לשימוש פנימי
    בלבד», «ניתן להגיש בסריקה») let a slot above it count. There, the line
    must hold only the scanning box's words; the last page keeps its rule.
    A page number is read with ׳ and ’ too («עמ׳ 2 מתוך 3»)."""
    from types import SimpleNamespace

    def footer(text, strict):
        return insert.footer_text(SimpleNamespace(text=text), strict=strict)

    for text in ("המידע ישמש לשימוש פנימי בלבד", "ניתן להגיש בסריקה"):
        assert footer(text, False) and not footer(text, True), text
    assert footer("לשימוש פנימי בלבד (סריקה)", True)
    for text in ("עמ׳ 2 מתוך 3", "עמ’ 2 מתוך 3", "עמ' 2 מתוך 3", "עמוד 2"):
        assert footer(text, True), text


@pytest.mark.parametrize("sentence", ["יש לצרף את טופס בל/360 החתום", "יש לצרף טופס בל/360", "ראה טופס בל/360",
                                      "מצורף טופס בל/360", "המידע ישמש לשימוש פנימי בלבד", "ניתן להגיש בסריקה"])
@pytest.mark.parametrize("with_code", [True, False])
def test_a_sentence_citing_a_form_at_a_pages_foot_is_no_footer(with_code, sentence):
    """Review of edb5fd508: on a page before the last, «יש לצרף את טופס בל/360
    החתום» at its foot still counted as footer, as the anchor and below a
    gap: with the body down to 760, the sentence at 792 and the code at 806,
    the line went into the gap above the sentence, inside the form. A
    form-code line is a footer there only if, without its code, label and
    page words, a handful of letters at most remain."""
    from app.pdf import textmodel

    body = BODY + [(560, 700 + 20 * i, "שורת טקסט נוספת בגוף הטופס " + str(i), 11) for i in range(4)]
    lines = body + [(560, 792, sentence, 11)]
    if with_code:
        lines.append((560, 806, "בל/123 (04.2020)", 8))
    doc = pymupdf.open(stream=_form(lines), filetype="pdf")
    try:
        _writes, box, _placement = insert.plan_insert(doc, textmodel.build(doc).pages[0], WHATSAPP, earlier=True)
    except insert.InsertError as err:
        assert err.code == "insert_no_space"
        return
    assert box.y0 > 792  # below the sentence, never above it


def _colored_form(rgb):
    """BODY in one colour, no footer."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    path = font_path()
    page.insert_font(fontname="F1", fontfile=path)
    font = pymupdf.Font(fontfile=path)
    for x1, y, text, size in BODY:
        vis = get_display(text, base_dir="R")
        page.insert_text((x1 - font.text_length(vis, size), y), vis, fontname="F1", fontsize=size, color=rgb)
    return doc.tobytes()


def _new_line_color(data) -> int:
    op, out = _insert(data)
    spans = [s for b in out[op["page"] - 1].get_text("dict")["blocks"] for l in b.get("lines", [])
             for s in l["spans"] if "050" in s["text"]]
    assert spans
    return spans[0]["color"]


def test_with_no_footer_the_line_is_never_in_a_heading_colour():
    """t7827's text version: no footer, the page's lowest line a blue title,
    and the new line came out blue like a link. With no footer to match, a
    colour that is not black or a grey gives black; a grey body keeps it."""
    assert _new_line_color(_colored_form((0, 0.44, 0.75))) == 0
    assert _new_line_color(_colored_form((0.25, 0.25, 0.25))) == 0x404040
    # review of bbab63be9: a white lowest line gave a white, unseen line (green): black
    assert _new_line_color(_colored_form((1, 1, 1))) == 0


def test_a_footer_too_light_to_read_gives_a_black_line():
    """A white or pale form code: the line above it in its colour would not be
    seen, and still grade green. Black instead; a dark footer keeps its own."""
    def form(rgb):
        doc = pymupdf.open(stream=_form(BODY), filetype="pdf")
        page = doc[0]
        path = font_path()
        page.insert_font(fontname="F1", fontfile=path)
        vis = get_display("בל/123 (04.2020)", base_dir="R")
        page.insert_text((560 - pymupdf.Font(fontfile=path).text_length(vis, 8), 806), vis, fontname="F1",
                         fontsize=8, color=rgb)
        return doc.tobytes()

    assert _new_line_color(form((1, 1, 1))) == 0
    assert _new_line_color(form((0.85, 0.85, 0.85))) == 0
    assert _new_line_color(form((0, 0.2, 0.5))) == 0x003380


def test_a_full_form_says_no_page_has_room():
    """None of its pages has a free slot: the refusal says so for the whole
    form, not just its last page."""
    res, ops = _corpus_last_page_insert("t6104.pdf")
    assert not ops
    skip = next(s for s in res["skipped"] if s.get("reason_code") == "insert_no_space")
    assert skip["reason_he"] == "אין מקום לשורה החדשה באף עמוד בלי להזיז את תוכן הטופס"


def test_the_four_forms_with_no_line_to_align_with():
    """The four «no footer» forms of the pilot have no text line at all on
    their last page, and that page says why (before: «no footer line
    found»): t7827's text version ends with a picture of its text, T112 draws
    its letters as shapes, T652 and T623 are pages set sideways with their
    text turned. With the line on the last page that has room (1A), t7827
    takes it at the foot of page 1; T112 has none (every page shapes, nothing
    below a slot to tell from the form) and keeps its last page's reason;
    T652 and T623 are one page each."""
    from app.pdf import insert as insert_mod
    from app.pdf import textmodel

    for name, words in (("TextDocuments__t7827.pdf", "אלא תמונה"), ("T112.pdf", "מצויר כצורות"),
                        ("T652.pdf", "מסובב לרוחב"), ("T623.pdf", "מסובב לרוחב")):
        path = corpus_file(name)
        if path is None:
            pytest.skip("BTL corpus not available")
        doc = pymupdf.open(path)
        with pytest.raises(insert_mod.InsertError) as err:
            insert_mod.plan_insert(doc, textmodel.build(doc).pages[-1], WHATSAPP)
        assert err.value.code == "insert_no_anchor" and words in err.value.reason_he, (name, err.value.reason_he)
    res, ops = _corpus_last_page_insert("TextDocuments__t7827.pdf")
    assert res["qa"]["grade"] == "green" and [(o["page"], o["placement"]) for o in ops] == [(1, "free_gap")]
    for name, words in (("T112.pdf", "מצויר כצורות"), ("T652.pdf", "מסובב לרוחב"), ("T623.pdf", "מסובב לרוחב")):
        res, ops = _corpus_last_page_insert(name)
        assert not ops and res["qa"]["grade"] == "red"
        skip = next(s for s in res["skipped"] if s.get("reason_code") == "insert_no_anchor")
        assert words in skip["reason_he"]


def test_a_long_run_of_spaces_reads_in_linear_time():
    """Review of batch 2: the geresh form codes put two \\s* side by side, so a
    paragraph of spaces after «בל'» took the square of its length (240k
    spaces would pass the job timeout). Each mark now owns its spaces."""
    import time

    from app.health import FORM_CODE

    t0 = time.perf_counter()
    for text in ("בל'" + " " * 60000, "12 /" + " " * 60000, "/ '" + " " * 60000 + "x", "395'" + " " * 60000):
        assert FORM_CODE.search(text) is None
    assert time.perf_counter() - t0 < 1.0
    for text, code in (("בל'20480", "20480"), ("בל'/ 395", "395"), ("בל / 972", "972"), ("972/בל", "972"),
                       ("395 /'בל", "395"), ("20480'בל", "20480"), ("/' בל 395", "395")):
        m = FORM_CODE.search(text)
        assert m and code in m.groups(), text


def test_a_digit_is_drawn_as_the_digit_t90659():
    """Gallery review of 76ea89422 (P0): T90659's Arial (Type0, Identity-H)
    has a /ToUnicode that maps the glyph «two» to «0» (and «zero» to «9»): the
    WhatsApp line was written through it and drew «252-2222222» while every
    extractor, the QA's too, read «050-0000000», graded green (0.5.3.10 did
    the same on 7 library forms). A digit is now written only with a code
    whose rendering draws that digit; the «0» comes from the bundled font.
    And the fonts check fails any new digit whose rendering is another."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import qa
    from app.pdf.glyphshape import DigitReader

    path = corpus_file("T90659.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    reader = DigitReader(doc, 0)
    assert reader.read("F1", "0015") == "2" and reader.read("F1", "0013") == "0"  # code 21 «two», 19 «zero»
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert "0" not in info.from_unicode and "9" not in info.from_unicode and info.from_unicode.get("5") == 24
    res = pdf_apply.apply(path.read_bytes(), INSERT, {}, {}, previews=False)
    op = next(o for o in res["ops"] if o["type"] == "insert_line")
    assert res["qa"]["grade"] == "green" and op["page"] == 1
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    page = out[0]
    box = pymupdf.Rect(op["bbox"]) + (-1, -1, 1, 1)
    digits = [(chr(ch[0]), ch[1], span["font"]) for span in page.get_texttrace() for ch in span["chars"]
              if box.contains(pymupdf.Point(ch[2])) and chr(ch[0]).isdigit()]
    assert len(digits) == 10 and next(c for c in res["qa"]["checks"] if c["id"] == "fonts")["ok"]
    # in the form's Arial only the true «5» (glyph 24); never the glyph «two» (21) for a «0»
    assert all(gid == 24 and c == "5" for c, gid, font in digits if font.split("+")[-1] == "Arial")
    # the QA: a «0» written with the code of «two» fails the fonts check; with «zero»'s code it passes
    wrong = ed.Write(info, [21], [100.0], 700.0, 9.0, 0, None, False, "0", new=True)
    right = ed.Write(info, [19], [100.0], 700.0, 9.0, 0, None, False, "0", new=True)
    assert qa._digits_misdrawn(doc, {0: qa.PageExpectation(0, [], [], [wrong])})[0]
    assert qa._digits_misdrawn(doc, {0: qa.PageExpectation(0, [], [], [right])}) == ([], [])


def test_the_old_way_t90659_is_red_now(monkeypatch):
    """The engine of 76ea89422, which wrote T90659's «0» with the code of
    «two», now grades its own output red (the fonts check reads the drawn
    «2»), and yellow when the drawing cannot be read: its two maps disagree."""
    from app.pdf import fonts as fl
    from app.pdf import glyphshape

    path = corpus_file("T90659.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    monkeypatch.setattr(fl.PageFonts, "_check_digits", lambda self, info: None)
    res = pdf_apply.apply(path.read_bytes(), INSERT, {}, {}, previews=False)
    fonts = next(c for c in res["qa"]["checks"] if c["id"] == "fonts")
    assert res["qa"]["grade"] == "red" and not fonts["ok"] and "draws '2'" in fonts["detail"], fonts
    monkeypatch.setattr(glyphshape, "judge", lambda shape, digit, height=None: glyphshape.UNSURE)
    res = pdf_apply.apply(path.read_bytes(), INSERT, {}, {}, previews=False)
    fonts = next(c for c in res["qa"]["checks"] if c["id"] == "fonts")
    assert res["qa"]["grade"] == "yellow" and not fonts["ok"] and fonts["data"]["unsure"], fonts
    assert "check_fonts" in res["qa"]["reason_codes"]


def test_an_unsure_digit_is_trusted_only_when_the_maps_agree(monkeypatch):
    """When the drawing cannot be read, a code is used only if its /ToUnicode
    and the font program's cmap agree on its glyph: t972's ArialMT keeps its
    digits (they do), T90659's scrambled Arial loses «0» and «9» (they
    don't), and the line's zeros come from the bundled font."""
    from app.pdf import fonts as fl
    from app.pdf import glyphshape
    from app.pdf.glyphshape import DigitReader

    monkeypatch.setattr(glyphshape, "judge", lambda shape, digit, height=None: glyphshape.UNSURE)
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert all(d in info.from_unicode for d in "0234679")
    reader = DigitReader(doc, 0)
    assert all(reader.maps_agree("F1", info.hex([info.from_unicode[d]]), d) for d in "0234679")
    path = corpus_file("T90659.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    reader = DigitReader(doc, 0)
    assert not reader.maps_agree("F1", "0015", "0") and not reader.maps_agree("F1", "0013", "9")
    assert not reader.trusted("F1", "0015", "0") and reader.verdict("F1", "0015", "0") == glyphshape.UNSURE
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert "0" not in info.from_unicode and "9" not in info.from_unicode
    res = pdf_apply.apply(path.read_bytes(), INSERT, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]


def test_a_shape_like_no_digit_is_wrong_not_unsure():
    """A dot or a dash drawn for a digit is wrong, not unsure: the maps
    agreeing could not make it a digit."""
    from app.pdf import glyphshape

    def ink(ch, font="helv"):
        doc = pymupdf.open()
        page = doc.new_page(width=200, height=200)
        page.insert_text((40, 140), ch, fontname=font, fontsize=100)
        return glyphshape._ink(page.get_pixmap(alpha=False, colorspace=pymupdf.csGRAY))

    for mark in ".-,":
        assert glyphshape.judge(*ink(mark)[:1], "0", ink(mark)[1]) == glyphshape.WRONG, mark
    assert glyphshape.judge(None, "0") == glyphshape.WRONG
    eight, height = ink("8", "tiro")
    assert glyphshape.judge(eight, "8", height) == glyphshape.AGREE
    assert glyphshape.judge(eight, "3", height) == glyphshape.WRONG


def test_a_fonts_true_digits_are_kept():
    """t972's ArialMT draws its digits as its ToUnicode says: every one kept."""
    from app.pdf import fonts as fl

    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert all(d in info.from_unicode for d in "0234679")



def test_a_period_is_drawn_as_a_period_t90659():
    """The fonts that draw «2» for «0» scramble the period too: T90659's (and
    the library's t70 and t295) Arial draws «1» for «.» (t3222's «0»), so
    «10.2026» written through it read «1012026» on paper. The punctuation
    numbers are written with (. , - :) is judged by its drawing as well: the
    period is dropped from those fonts (the bundled font, or a refusal),
    every other font keeps it, and the fonts check fails a «.» that draws a
    digit."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import glyphshape, qa
    from app.pdf.glyphshape import DigitReader

    path = corpus_file("T90659.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    xref, _e, _t, base, res, *_ = next(f for f in doc[0].get_fonts(full=True) if f[4] == "F1")
    raw = fl.load_font(doc, xref, res, base)
    code = raw.from_unicode["."]
    reader = DigitReader(doc, 0)
    assert reader.verdict("F1", raw.hex([code]), ".") == glyphshape.WRONG and reader.read("F1", raw.hex([code])) == "1"
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert "." not in info.from_unicode and info.from_unicode.get("5") == 24
    dot = ed.Write(raw, [code], [100.0], 700.0, 9.0, 0, None, False, ".", new=True)
    wrong, _unsure = qa._digits_misdrawn(doc, {0: qa.PageExpectation(0, [], [], [dot])})
    assert wrong and "'.'" in wrong[0]


def test_a_normal_fonts_marks_are_kept_t972():
    """t972's ArialMT keeps its period, comma and colon, and they pass the
    fonts check (runs without the corpus: t972 is a fixture)."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import qa

    good = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    f1 = fl.PageFonts(good, good[0]).by_resource("F1")
    assert [f1.from_unicode.get(m) for m in ".,:"] == [17, 15, 29]
    ok = ed.Write(f1, [17, 15, 29], [100.0, 104.0, 108.0], 700.0, 9.0, 0, None, False, ".,:", new=True)
    assert qa._digits_misdrawn(good, {0: qa.PageExpectation(0, [], [], [ok])}) == ([], [])


def test_punctuation_is_judged_by_its_size():
    from app.pdf import glyphshape as gs

    assert gs.judge_punct(0.1, 0.1, ".") == gs.AGREE and gs.judge_punct(0.72, 0.26, ".") == gs.WRONG
    assert gs.judge_punct(0.08, 0.33, "-") == gs.AGREE and gs.judge_punct(0.1, 0.1, "-") == gs.WRONG
    assert gs.judge_punct(0.5, 0.1, ":") == gs.AGREE and gs.judge_punct(0.2, 0.1, ",") == gs.AGREE
    assert gs.judge_punct(0.0, 0.0, ".") == gs.WRONG


def test_a_page_the_reader_cannot_copy_keeps_its_fonts(monkeypatch):
    """A page MuPDF cannot copy to the scratch document leaves nothing known
    about its codes: the digits and marks are dropped (the bundled font, or a
    refusal), the font itself stays usable for its letters."""
    from app.pdf import fonts as fl

    def boom(*a, **k):
        raise RuntimeError("cannot copy")

    monkeypatch.setattr(pymupdf.Document, "insert_pdf", boom)
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    info = fl.PageFonts(doc, doc[0]).by_resource("F1")
    assert info is not None and "ה" in info.from_unicode
    assert not any(d in info.from_unicode for d in "0123456789.,:")


def test_the_digit_reader_leaves_the_document_untouched():
    """The reader copies a page to a scratch document. PyMuPDF's insert_pdf
    with widgets (its default) rewrites the SOURCE's /AcroForm: t268's
    widgets then hung outside the new one, qpdf warned and accept-all graded
    red. The document being edited stays byte for byte as it was."""
    from app.pdf import qa
    from app.pdf.glyphshape import DigitReader

    path = corpus_file("t268.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    before = doc.tobytes(garbage=3, deflate=True, use_objstms=1, no_new_id=True)
    catalog = doc.xref_object(doc.pdf_catalog())
    for pno in range(doc.page_count):
        assert DigitReader(doc, pno)._page() is not None
    after = doc.tobytes(garbage=3, deflate=True, use_objstms=1, no_new_id=True)
    assert doc.xref_object(doc.pdf_catalog()) == catalog and after == before
    rc, out = qa.qpdf_check(after)
    assert rc in (0, None), out


def _mark(ch, font="helv", path=None, scale=1.0):
    """A mark drawn the way the reader draws a code (baseline row 140, 100 px to the em)."""
    from app.pdf import glyphshape as gs

    doc = pymupdf.open()
    page = doc.new_page(width=200, height=200)
    if path:
        page.insert_font(fontname=font, fontfile=path)
    morph = (pymupdf.Point(40, 140), pymupdf.Matrix(scale, 1)) if scale != 1.0 else None
    page.insert_text((40, 140), ch, fontname=font, fontsize=gs.SIZE, morph=morph)
    return gs._ink_geometry(page.get_pixmap(alpha=False, colorspace=pymupdf.csGRAY))


def test_marks_are_judged_by_their_shape_and_place():
    """Code review of 44a7a170b (P2): a mark passed on the size of its ink
    alone, so «:» took a narrow «1», «,» a period, «-» an underscore or an en
    dash, «.» a speck. Now each mark's runs of ink and place against the
    baseline count too; «/» and «#» are matched against reference shapes."""
    from app.pdf import glyphshape as gs
    from app.pdf.fallback import font_path

    for path, name in ((font_path(False), "R"), (font_path(True), "B")):
        font = pymupdf.Font(fontfile=path)
        for ch in gs.PUNCT:
            if not font.has_glyph(ord(ch)):
                continue  # Liberation has no U+2011
            shape, geo = _mark(ch, name, path)
            assert gs.judge_mark(shape, ch, geo) == gs.AGREE, (name, ch, geo)
    for name in ("helv", "tiro", "hebo", "tibo"):
        for ch in ".,:-/#*+()":
            shape, geo = _mark(ch, name)
            assert gs.judge_mark(shape, ch, geo) == gs.AGREE, (name, ch, geo)
    for want, drawn, scale in ((":", "1", 1.0), (":", "1", 0.8), (":", ";", 1.0), (":", "l", 1.0), (",", ".", 1.0),
                               ("-", "_", 1.0), (".", ",", 1.0), (".", "1", 1.0), ("/", "1", 1.0), ("#", "8", 1.0),
                               ("+", "4", 1.0), ("*", "1", 1.0), ("(", "1", 1.0)):
        shape, geo = _mark(drawn, scale=scale)
        assert gs.judge_mark(shape, want, geo) != gs.AGREE, (want, drawn, scale)
    # review of 3de739ada..df0450ae5 (P3): a digit's shape never passes as a mark (Times «0 2 3 4 6 7 8»
    # fit «+» by size and place), and each of the colon's runs is a dot («!», «i» are two runs too)
    for want in "+()*":
        for d in gs.DIGITS:
            for name in ("tiro", "helv", "tibo", "hebo"):
                shape, geo = _mark(d, name)
                assert gs.judge_mark(shape, want, geo) != gs.AGREE, (want, d, name)
    for drawn in "!i;|":
        for name in ("helv", "tiro"):
            shape, geo = _mark(drawn, name)
            assert gs.judge_mark(shape, ":", geo) != gs.AGREE, (drawn, name)
    # a digit drawn for a comma, full size or as a small inferior figure, is never a comma
    for scale in (1.0, 0.45):
        doc_ = pymupdf.open()
        page_ = doc_.new_page(width=200, height=200)
        page_.insert_text((40, 140 + 20 * (scale < 1)), "1", fontname="helv", fontsize=gs.SIZE * scale)
        small = gs._ink_geometry(page_.get_pixmap(alpha=False, colorspace=pymupdf.csGRAY))
        assert gs.judge_mark(small[0], ",", small[1]) != gs.AGREE, scale
    # a bracket drawn as its mirror passes (right-to-left fonts draw them so)
    for want, drawn in (("(", ")"), (")", "(")):
        for name in ("helv", "tiro", "hebo", "tibo"):
            shape, geo = _mark(drawn, name)
            assert gs.judge_mark(shape, want, geo) == gs.AGREE, (want, drawn, name)
    en = _mark("\u2013", "R", font_path(False))
    assert gs.judge_mark(en[0], "-", en[1]) != gs.AGREE and gs.judge_mark(en[0], "\u2013", en[1]) == gs.AGREE
    # a speck is no period
    assert gs.judge_punct(0.02, 0.02, ".", 0.02, 0.0, 1) == gs.WRONG


def test_a_mark_the_program_gives_another_glyph_is_not_trusted(monkeypatch):
    """A mark whose drawing passes but whose font program maps it to another
    glyph is unsure, and kept only when the maps agree: never."""
    from app.pdf import fonts as fl
    from app.pdf import glyphshape as gs

    monkeypatch.setattr(gs.DigitReader, "_program_gids", lambda self, resource, char: {9999})
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    reader = gs.DigitReader(doc, 0)
    raw = fl.load_font(doc, *next((x, r, b) for x, _e, _t, b, r, *_ in doc[0].get_fonts(full=True) if r == "F1"))
    assert reader.verdict("F1", raw.hex([raw.from_unicode["."]]), ".") == gs.UNSURE
    assert not reader.trusted("F1", raw.hex([raw.from_unicode["."]]), ".")
    assert "." not in fl.PageFonts(doc, doc[0]).by_resource("F1").from_unicode


def test_a_near_tie_between_two_digits_is_unsure(monkeypatch):
    """Code review (P2): a shape within 0.02 of another digit matched both."""
    import numpy

    from app.pdf import glyphshape as gs

    tie = {d: 0.1 for d in gs.DIGITS} | {"3": 0.70, "8": 0.69}
    monkeypatch.setattr(gs, "scores", lambda shape, keys=gs.DIGITS: dict(tie))
    shape = numpy.ones((gs.BOX, gs.BOX), dtype=numpy.float32)
    assert not gs.looks_like(shape, "3") and not gs.looks_like(shape, "8")
    assert gs.judge(shape, "3", 0.7) == gs.UNSURE


def test_a_page_that_cannot_be_copied_does_not_decide_for_the_document(monkeypatch):
    """Code review (P3): a copy failure on one page was cached for the whole
    document, so every page lost that font's digits. Another page that uses
    the same font now decides for itself."""
    from app.pdf import fonts as fl
    from app.pdf import glyphshape as gs

    build = gs.DigitReader._build

    def failing(self):
        if self.pno == 0:
            raise RuntimeError("cannot copy")
        return build(self)

    monkeypatch.setattr(gs.DigitReader, "_build", failing)
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    doc.fullcopy_page(0)
    first = fl.PageFonts(doc, doc[0]).by_resource("F1")
    second = fl.PageFonts(doc, doc[1]).by_resource("F1")
    assert "0" not in first.from_unicode and all(d in second.from_unicode for d in "0234679")


def test_a_moved_glyph_is_redrawn_with_its_own_code_t90659():
    """Code review (P3, then P2 of 3de739ada..df0450ae5): an original glyph
    moved along its line without a known place in the content stream is
    redrawn with the code the original drew it with when the drawing check
    took that code out of the font's map (T90659's «.» draws «1»), but only
    when that is certain: one font of that name on the page, one code for the
    character. With several same-named fonts (T90659 p1: F1, F2, F7, all
    «Arial») a correct «1» of F7 would come out as F1's period: refused. A
    glyph whose code is known keeps it, whatever its font; one re-encoded
    through the map is read by the QA like new text."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import pagecontent as pc
    from app.pdf import textmodel

    path = corpus_file("T90659.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    page = doc[0]

    def editor_with(fonts):
        e = object.__new__(ed.PageEditor)
        e.fonts = fonts
        e._tag_of = lambda ch: (None, False)
        e.ref = lambda ch: None
        e._hv = lambda ch: (1.0, 1.0)
        e._anchor = lambda ch: None
        return e

    span = textmodel.Span(font="Arial", size=9.0, flags=0, color=0, ascender=0.9, descender=-0.2)

    def char(c):
        return textmodel.Char(c, (100.0, 690.0, 104.0, 700.0), (100.0, 698.0), span, 0)

    real = fl.PageFonts(doc, page)
    f1 = real.by_resource("F1")
    assert f1.altered.get(".") == 20 and "." not in f1.from_unicode
    assert len({e[0] for e in real.entries if e[2].split("+", 1)[-1] == "Arial"}) > 1
    for c in ".1":  # several «Arial» font objects: which glyph was there is unknown
        with pytest.raises(ed.LineError) as err:
            editor_with(real)._rewrite_char(char(c), 2.0)
        assert err.value.code == "glyph_not_reencodable"

    class OneArial:  # the same page as if F1 were its only «Arial»
        entries = [e for e in real.entries if e[1] == "F1"]

        def by_basefont(self, name):
            return [f1]

        def drawable(self, resource):
            return real.drawable(resource)

    dot = editor_with(OneArial())._rewrite_char(char("."), 2.0)
    assert dot.font is f1 and dot.codes == [20] and not dot.new
    letter = editor_with(real)._rewrite_char(char("א"), 2.0)
    assert letter.new  # re-encoded through the map: QA reads it
    # a known code whose font cannot be read is refused, never replaced by another glyph
    e = editor_with(real)
    e.ref = lambda ch: pc.GlyphRef(0, 0, 0, 7, "NoSuchFont", None, False, (100.0, 698.0))
    with pytest.raises(ed.LineError) as err:
        e._rewrite_char(char("."), 2.0)
    assert err.value.code == "glyph_not_reencodable"


def test_the_digit_reader_leaves_a_form_untouched_without_the_corpus():
    """The t268 guard without the private corpus (code review P3): a form
    whose field has two widget kids. insert_pdf with widgets rewrites such a
    source's /AcroForm; the reader's copy takes none, so the document being
    edited stays byte for byte as it was."""
    from app.pdf.glyphshape import DigitReader

    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 100), "12.10.2026", fontname="helv", fontsize=12)
    parent, kids = doc.get_new_xref(), [doc.get_new_xref(), doc.get_new_xref()]
    for k, x in enumerate(kids):
        doc.update_object(x, f"<</Type/Annot/Subtype/Widget/Parent {parent} 0 R/T(k{k})/FT/Tx"
                             f"/Rect[72 {120 + 30 * k} 200 {140 + 30 * k}]/P {page.xref} 0 R/F 4>>")
    doc.update_object(parent, f"<</T(parent)/Kids[{kids[0]} 0 R {kids[1]} 0 R]>>")
    doc.xref_set_key(page.xref, "Annots", f"[{kids[0]} 0 R {kids[1]} 0 R]")
    acro = doc.get_new_xref()
    doc.update_object(acro, f"<</Fields[{parent} 0 R]/DA(/Helv 0 Tf 0 g)>>")
    doc.xref_set_key(doc.pdf_catalog(), "AcroForm", f"{acro} 0 R")
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    before = doc.tobytes(garbage=3, deflate=True, use_objstms=1, no_new_id=True)
    assert DigitReader(doc, 0)._page() is not None
    assert doc.tobytes(garbage=3, deflate=True, use_objstms=1, no_new_id=True) == before



def test_a_moved_digit_with_duplicate_codes_is_not_re_encoded_t91517():
    """Delta review of ee394ac04..b172cb095 (P3): a digit or mark moved
    without a known place was re-encoded through fl.choose, which picks one
    of a font's duplicate codes: t91517's Arial,Bold has three codes for «1»
    («one», «five», «seven»), so a visible «5» could come out as «1», graded
    green. A digit or mark is re-encoded only when one font of that name has
    one code for it; else the move is refused. Letters are unaffected."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import textmodel

    path = corpus_file("t91517.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    fonts = fl.PageFonts(doc, doc[0])
    assert sorted(c for c, u in fonts.by_resource("F5").to_unicode.items() if u == "1") == [20, 24, 26]
    e = object.__new__(ed.PageEditor)
    e.fonts = fonts
    e._tag_of = lambda ch: (None, False)
    e.ref = lambda ch: None
    e._hv = lambda ch: (1.0, 1.0)
    e._anchor = lambda ch: None

    def char(c, font):
        span = textmodel.Span(font=font, size=9.0, flags=0, color=0, ascender=0.9, descender=-0.2)
        return textmodel.Char(c, (100.0, 690.0, 104.0, 700.0), (100.0, 698.0), span, 0)

    for c, font in (("1", "Arial,Bold"), ("0", "Arial")):
        with pytest.raises(ed.LineError) as err:
            e._rewrite_char(char(c, font), 2.0)
        assert err.value.code == "glyph_not_reencodable", (c, font)



def test_a_font_shared_with_a_form_xobject_is_one_font():
    """Delta review of b172cb095..dc03604d3 (P3): get_fonts(full=True) lists a
    font once per resource dict that names it, so a font the page shares with
    a form XObject came twice and every move of its digits was refused,
    exactly in the XObject text the rule is for. Fonts count by object."""
    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import textmodel

    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    real = fl.PageFonts(doc, doc[0])
    f1 = real.by_resource("F1")
    assert sum(1 for u in f1.to_unicode.values() if u == "2") == 1

    class SharedWithXObject:  # F1 named by the page and by a form XObject
        entries = [(f1.xref, "F1", f1.basefont), (f1.xref, "Fx1", f1.basefont)]

        def by_basefont(self, name):
            return [f1, f1]

        def by_resource(self, resource):
            return f1

        def drawable(self, resource):
            return f1

        def __getattr__(self, name):
            return getattr(real, name)

    e = object.__new__(ed.PageEditor)
    e.fonts = SharedWithXObject()
    e._tag_of = lambda ch: (None, False)
    e.ref = lambda ch: None
    e._hv = lambda ch: (1.0, 1.0)
    e._anchor = lambda ch: None
    span = textmodel.Span(font=f1.basefont, size=9.0, flags=0, color=0, ascender=0.9, descender=-0.2)
    w = e._rewrite_char(textmodel.Char("2", (100.0, 690.0, 104.0, 700.0), (100.0, 698.0), span, 0), 2.0)
    assert w.text == "2" and w.new


def test_one_font_with_two_codes_for_a_digit_is_not_re_encoded():
    """Delta review of b172cb095..bd51224c6 (P3, a test gap): t91517's refusals
    both came from the font-count clause (two «Arial», two «Arial,Bold»), so
    the duplicate-code clause was never exercised alone. One font object with
    two codes for «2»: which glyph the moved «2» was is unknown, so the move
    is refused (glyph_not_reencodable); with the clause removed it would be
    re-encoded through fl.choose."""
    import copy

    from app.pdf import editor as ed
    from app.pdf import fonts as fl
    from app.pdf import textmodel

    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    real = fl.PageFonts(doc, doc[0])
    f1 = real.by_resource("F1")
    dup = copy.copy(f1)
    dup.to_unicode = dict(f1.to_unicode)
    dup.to_unicode[max(f1.to_unicode) + 1] = "2"  # a second code for «2» in the same font object
    dup.from_unicode = dict(f1.from_unicode)
    dup.altered = {}
    assert sum(1 for u in dup.to_unicode.values() if u == "2") == 2

    class OneFontTwoCodes:  # the page has this one font object of that name
        entries = [(f1.xref, "F1", f1.basefont)]

        def by_basefont(self, name):
            return [dup]

        def by_resource(self, resource):
            return dup

        def drawable(self, resource):
            return dup

        def __getattr__(self, name):
            return getattr(real, name)

    e = object.__new__(ed.PageEditor)
    e.fonts = OneFontTwoCodes()
    e._tag_of = lambda ch: (None, False)
    e.ref = lambda ch: None
    e._hv = lambda ch: (1.0, 1.0)
    e._anchor = lambda ch: None
    span = textmodel.Span(font=f1.basefont, size=9.0, flags=0, color=0, ascender=0.9, descender=-0.2)
    with pytest.raises(ed.LineError) as err:
        e._rewrite_char(textmodel.Char("2", (100.0, 690.0, 104.0, 700.0), (100.0, 698.0), span, 0), 2.0)
    assert err.value.code == "glyph_not_reencodable"



def test_a_tall_comma_is_a_comma_t652():
    """Library gate of bd51224c6: the digit veto of look-alike marks also
    ran for commas, and David's comma (0.31 em tall, over the 0.3 em digit
    floor) reads as «1» once scaled up: 20 David and Times New Roman Bold
    fonts lost their comma though their drawing and both maps agree. Only
    the marks a digit's size can fit («+ ( ) * :») are vetoed by digit
    shapes; a comma is judged by its size and place."""
    from app.pdf import fonts as fl
    from app.pdf import glyphshape as gs

    path = corpus_file("T652.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    doc = pymupdf.open(path)
    xref, _e, _t, base, res, *_ = next(f for f in doc[0].get_fonts(full=True) if f[3] == "BEDBCI+David")
    raw = fl.load_font(doc, xref, res, base)
    reader = gs.DigitReader(doc, 0)
    hexcode = raw.hex([raw.from_unicode[","]])
    shape, _gid, geo = reader._draw(res, hexcode)
    assert geo["height"] >= gs.MIN_HEIGHT and gs.classify(shape) is not None  # the trap: digit-sized, «1»-like
    assert reader.verdict(res, hexcode, ",") == gs.AGREE
    assert "," in fl.PageFonts(doc, doc[0]).load(xref, res, base).from_unicode
