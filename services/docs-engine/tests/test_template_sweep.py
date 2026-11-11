"""Word templates (R4, D's sweep of real files): declarations and signatures
read only where a person declares or signs, memo lines never the title, a
letterhead at the top of the body kept, and header/footer bands that are what
the header and footer draw (never a table that runs on)."""

import io

from docx import Document
from docx.oxml import OxmlElement
from docx.shared import Pt

from app.generate import template as T
from app.generate.template import FILL as FILL_IN
from conftest import needs_soffice


def _rtl(p):
    p._p.get_or_add_pPr().append(OxmlElement("w:bidi"))
    return p


def _doc(build) -> bytes:
    d = Document()
    build(d)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _roles(data: bytes) -> dict[str, str]:
    return {b.text: b.role for b in T.Template(data).blocks if b.text}


def _table(d, rows: list[list[str]]):
    t = d.add_table(rows=len(rows), cols=len(rows[0]))
    for r, row in enumerate(rows):
        for c, text in enumerate(row):
            t.cell(r, c).text = text
    return t


def test_a_declaration_is_where_a_person_declares():
    contents = "תוכן עניינים 1. בקשה להיתר 3 2. המבקש 3 12. הצהרה וחתימה 14"
    names_a_form = ("טופס הצהרה לפסולת מסוכנת. עסק שאינו מייצר פסולת מסוכנת יציין זאת על גבי הטופס בצירוף "
                    "חתימת בעל ההיתר.")
    signed = "אני החתום מטה, עורך דין ____________, מס' רישיון _________, מאשר בזה שהמבקש הופיע בפניי"

    def build(d):
        _rtl(d.add_paragraph(contents))
        _rtl(d.add_paragraph(names_a_form))
        _table(d, [["צרופות (מסמכים שחובה לצרף)", "סימון"], ["הצהרת הון חתומה", "☐"], ["תעודת זהות", "☐"]])
        _rtl(d.add_paragraph('חלק י"א: הצהרות- אין להגיש את הטפסים לא חתומים!'))
        _rtl(d.add_paragraph("חתימתי מהווה אישור והצהרה בדבר נכונות האמור בטופס זה."))
        _rtl(d.add_paragraph(signed))
        _rtl(d.add_paragraph('אני הח"מ מצהיר כי כל הפרטים שמסרתי נכונים.'))

    roles = _roles(_doc(build))
    assert roles[contents] == "fixed_text"  # a table of contents that lists the declaration
    assert roles[names_a_form] == "fixed_text"  # a sentence that names a declaration form
    assert roles["צרופות (מסמכים שחובה לצרף) סימון הצהרת הון חתומה ☐ תעודת זהות ☐"] == "fixed_text"
    assert roles['חלק י"א: הצהרות- אין להגיש את הטפסים לא חתומים!'] == "declaration"  # the part's own heading
    assert roles["חתימתי מהווה אישור והצהרה בדבר נכונות האמור בטופס זה."] == "declaration"
    assert roles['אני הח"מ מצהיר כי כל הפרטים שמסרתי נכונים.'] == "declaration"


def test_signatures_are_where_a_person_signs():
    long_label = "חתימת בודק מוביל (לא נדרשת חתימה ככל שהבודק המוביל הנו ראש האגף): ______________________"

    def build(d):
        _table(d, [["כיצד יש להגיש את הבקשה - דגשים: יש למלא את כל הפרטים, לחתום על הטופס בכל עמוד ולצרף "
                    "צילום תעודת זהות. בקשה ללא חתימה לא תטופל."]])
        _rtl(d.add_paragraph(long_label))
        _table(d, [["שם המבקש", "תאריך", "חתימה"], ["", "", ""]])

    roles = _roles(_doc(build))
    assert roles[next(t for t in roles if t.startswith("כיצד"))] == "fixed_text"  # instructions that mention signing
    assert roles[long_label] == "signatures"
    assert roles["שם המבקש תאריך חתימה"] == "signatures"


def test_a_memo_head_is_not_the_title():
    def build(d):
        for text in ("תאריך: ____________", "אל : דיקן בית הספר לתארים מתקדמים", "הנדון: ייפוי כוח למייצג"):
            p = _rtl(d.add_paragraph())
            p.add_run(text).bold = True
        _rtl(d.add_paragraph("גוף המכתב"))

    roles = _roles(_doc(build))
    assert roles["תאריך: ____________"] == "fixed_text"
    assert roles["אל : דיקן בית הספר לתארים מתקדמים"] == "fixed_text"
    assert roles["הנדון: ייפוי כוח למייצג"] == "title"


def test_a_revision_line_is_never_the_title():
    """revision-date-title (Oct 22; the same in prod): a form's revision line,
    bold at its top («תיקון מיום 15.11.2021»), was read as its title."""
    for line in ("תיקון מיום 15.11.2021", "עודכן ב-03.2022", "מהדורה 3", "נוסח מיום 1.1.2020",
                 "תאריך עדכון: 05/2024", "Revised: 03/2022", "גירסא: 2", "(עודכן 03/2022)", "Version 3", "Rev 4"):
        def build(d, line=line):
            for text in (line, "בקשה לקבלת היתר"):
                p = _rtl(d.add_paragraph())
                p.add_run(text).bold = True
            _rtl(d.add_paragraph("גוף הטופס"))

        roles = _roles(_doc(build))
        assert roles[line] == "fixed_text", line
        assert roles["בקשה לקבלת היתר"] == "title", line

    # titles that start like a revision line (each in its own form: only the first four blocks may be titles)
    for title in ("תיקון פרטים אישיים", "Revised Application Form", "Version 2 Application Form",
                  "Revised Tax Return 2023", "Revised Declaration"):  # «Dec…» is no month
        def titled(d, title=title):
            p = _rtl(d.add_paragraph())
            p.add_run(title).bold = True
            _rtl(d.add_paragraph("גוף הטופס"))

        assert _roles(_doc(titled))[title] == "title", title


def test_a_line_to_sign_on_with_its_label_under_it_is_signatures():
    """sig-label-under-line (D, Oct 22: 06-appraisers-complaint p4): a
    paragraph of lines only, then a short label naming a signature with no
    line of its own, were both fixed text, so leaving the body out also left
    out the line the kept declaration is signed on."""
    def build(d, line="__________________ _________________", label="תאריך חתימת המתלונן"):
        _rtl(d.add_paragraph("אני מצהיר כי כל הפרטים שמסרתי נכונים."))
        _rtl(d.add_paragraph(line))
        _rtl(d.add_paragraph(label))
        _rtl(d.add_paragraph("הערות נוספות"))

    roles = _roles(_doc(build))
    assert roles["__________________ _________________"] == "signatures"
    assert roles["תאריך חתימת המתלונן"] == "signatures"
    assert roles["אני מצהיר כי כל הפרטים שמסרתי נכונים."] == "declaration"
    assert roles["הערות נוספות"] == "fixed_text"
    # a declarant's label reads as a declaration («מצהיר»): the same pair
    roles = _roles(_doc(lambda d: build(d, label="תאריך חתימת המצהיר/ה")))
    assert roles["תאריך חתימת המצהיר/ה"] == "signatures"
    # review of a3aee64bd: a rule across the page above a title that names signing («מורשי חתימה») stays
    # as it was, or the body would go above the title and the form lose its signature rows
    def separator(d, rule="_" * 60, bold=True):
        _rtl(d.add_paragraph("משרד המשפטים"))
        _rtl(d.add_paragraph(rule))
        p = _rtl(d.add_paragraph())
        p.add_run("הודעה על מורשי חתימה").bold = bold
        _rtl(d.add_paragraph("פרטי החברה"))

    roles = _roles(_doc(separator))
    assert roles["_" * 60] == "fixed_text" and roles["הודעה על מורשי חתימה"] == "title"
    roles = _roles(_doc(lambda d: separator(d, rule="_" * 30)))  # a short rule: the heading is still no label
    assert roles["_" * 30] == "fixed_text" and roles["הודעה על מורשי חתימה"] != "signatures"

    def styled(d):  # bold by its paragraph style only
        _rtl(d.add_paragraph("משרד המשפטים"))
        _rtl(d.add_paragraph("_" * 30))
        _rtl(d.add_paragraph("הודעה על מורשי חתימה", style="Heading 1"))
        _rtl(d.add_paragraph("פרטי החברה"))

    roles = _roles(_doc(styled))
    assert roles["_" * 30] == "fixed_text" and roles["הודעה על מורשי חתימה"] != "signatures"

    def answer(d):  # re-review: an answer line, then the declaration's own heading («הצהרה וחתימה»)
        _rtl(d.add_paragraph("נא לפרט את הבקשה:"))
        _rtl(d.add_paragraph("_" * 30))
        _rtl(d.add_paragraph("הצהרה וחתימה"))
        _rtl(d.add_paragraph('אני הח"מ מצהיר כי כל הפרטים נכונים.'))

    roles = _roles(_doc(answer))
    assert roles["_" * 30] == "fixed_text" and roles["הצהרה וחתימה"] == "declaration"
    # a line with a label of its own, a label that names no signature, a label with its own line
    for line, label in (("שם: ____________", "חתימת המתלונן"), ("__________________", "שם המתלונן"),
                        ("__________________", "חתימה: ____________")):
        roles = _roles(_doc(lambda d, line=line, label=label: build(d, line, label)))
        assert roles[line] == "fixed_text", (line, label)
        assert roles[label] == ("signatures" if FILL_IN.search(label) else "fixed_text"), (line, label)


def _emblem_form(d):
    import base64

    png = base64.b64decode(  # a 1x1 picture
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
    d.add_paragraph().add_run().add_picture(io.BytesIO(png), width=Pt(40))
    _rtl(d.add_paragraph("מדינת ישראל"))
    _rtl(d.add_paragraph("משרד המשפטים"))
    p = _rtl(d.add_paragraph())
    p.add_run("טופס הגשת תלונה").bold = True
    for i in range(3):
        _rtl(d.add_paragraph(f"פרט {i + 1}: ____________________"))


def test_a_letterhead_at_the_top_of_the_body_is_kept():
    """An emblem and its organisation's lines at the top of the body, the
    header empty: they are the letterhead, not the form's title."""
    tpl = T.Template(_doc(_emblem_form))
    head = [b for b in tpl.blocks if b.letterhead]
    assert [b.text for b in head] == ["", "מדינת ישראל", "משרד המשפטים"]
    assert all(b.role != "title" for b in head)
    assert next(b for b in tpl.blocks if b.text == "טופס הגשת תלונה").role == "title"
    # a picture further down is not a letterhead
    def later(d):
        _rtl(d.add_paragraph("טופס בקשה"))
        _emblem_form(d)

    assert not any(b.letterhead for b in T.Template(_doc(later)).blocks)


@needs_soffice
def test_the_body_area_starts_under_a_letterhead_in_the_body():
    res = T.analyze(_doc(_emblem_form), previews=False)
    marks = [p for p in res["parts"] if p.get("letterhead")]
    assert len(marks) == 3
    assert res["body_area"]["box"][1] >= max(p["box"][3] for p in marks) - 0.001


@needs_soffice
def test_bands_are_what_the_header_and_footer_draw():
    """A table that runs from page 1 onto page 2: page 1's footer band is the
    footer's own line, not the table's lower rows, and page 2's header band is
    the header's line, not the table's rows above the next block."""
    def build(d):
        sec = d.sections[0]
        sec.header.paragraphs[0].text = "המשרד הראשי"
        sec.footer.paragraphs[0].text = "טופס מס' 1 עמוד 1"
        _rtl(d.add_paragraph("טופס בקשה"))
        _table(d, [[f"שורה {i}", "", ""] for i in range(70)])
        _rtl(d.add_paragraph("חתימה: ____________"))

    res = T.analyze(_doc(build), previews=False)
    assert res["page_count"] >= 2
    bands = {(p["page"], p["kind"]): p["box"] for p in res["parts"] if p["kind"] in ("header", "footer")}
    # python-docx's default page: 11" with 1" margins and the footer 0.5" from the bottom
    assert bands[1, "footer"][1] > 0.88 and bands[2, "header"][3] < 0.12
    table = next(b for b in res["blocks"] if b["kind"] == "table")
    assert table["page"] == 1 and table["box"][3] > 0.85  # it fills page 1 down to the footer
