"""Arabic writing (R4 #1b, 0.5.3.7): an Arabic rename is made, in the
document's own glyphs, and verified like Hebrew.

Fixtures: one page each of two public forms. ar-pres-lam.pdf: an Arial Bold
subset whose ToUnicode names presentation forms, some wrongly (initial
forms labelled isolated), with «لمؤسسة التأمين الوطني»: «للتأمين» needs a
medial lam, learned from the page. ar-unread-mark.pdf: a shadda MuPDF does
not read (no character of its own) on a word that moves.
"""

import pymupdf
import pytest

from app import arabic, jobs
from app.pdf import arabicwrite as aw
from app.pdf import textmodel
from conftest import corpus_file, fixture_bytes

RENAME = {"rules": [{"id": "ar", "type": "rename_entity", "find": "مؤسسة التأمين الوطني",
                     "replace": "التأمين الوطني", "morphology": "ar_proclitics"}]}


def _apply(data: bytes, plan: dict = RENAME) -> dict:
    return jobs.run("apply", {"data": data, "filename": "f.pdf", "plan": plan, "decisions": {}, "previews": False})


# ------------------------------------------------------------------ shaping

@pytest.mark.parametrize("word,shaped", [
    ("للتأمين", "\ufedf\ufee0\ufe98\ufe84\ufee3\ufef4\ufee6"),
    ("التأمين", "\ufe8d\ufedf\ufe98\ufe84\ufee3\ufef4\ufee6"),
    ("الوطني", "\ufe8d\ufedf\ufeee\ufec3\ufee8\ufef2"),
    ("بالتأمين", "\ufe91\ufe8e\ufedf\ufe98\ufe84\ufee3\ufef4\ufee6"),
    ("لا", "\ufefb"),  # lam-alef, one ligature
    ("سلام", "\ufeb3\ufefc\ufee1"),  # and its final form
    ("ـا", "\u0640\ufe8e"),  # tatweel joins
])
def test_shaping(word, shaped):
    assert arabic.shaped(word) == shaped


def test_what_is_never_written():
    assert arabic.has_marks("مؤسّسة") and not arabic.has_marks("مؤسسة")
    assert arabic.unshapeable("\u066e") and not arabic.unshapeable("التأمين")


def test_visual_order_keeps_numbers_left_to_right():
    assert aw.visual_order("abc \ufedf\ufee0 12", "visual") == [7, 8, 6, 5, 4, 3, 0, 1, 2]


# ------------------------------------------------------------------ the smallest edit

def _seq(text: str) -> list:
    """Characters of a right-to-left line in logical order (None: an inferred space)."""
    span = textmodel.Span("Arial", 12.0, 0, 0, 0.9, -0.2)
    out, x = [], 500.0
    for k, c in enumerate(text):
        if c == "_":
            out.append(None)
            continue
        w = 0.0 if aw.is_mark(c) else 5.0
        out.append(textmodel.Char(c, (x - w, 90.0, x, 102.0), (x - w, 100.0), span, k))
        x -= w
    return out


@pytest.mark.parametrize("old,new,drawn,removed,written", [
    ("مؤسسة التأمين الوطني", "التأمين الوطني", "", "مؤسسة", "التأمين الوطني"),
    ("لمؤسسة التأمين الوطني", "للتأمين الوطني", "ل", "مؤسسة ال", "للتأمين الوطني"),
    ("بمؤسسة التأمين الوطني", "بالتأمين الوطني", "ا", "مؤسسة ا", "بالتأمين الوطني"),
    ("ومؤسسة التأمين الوطني", "والتأمين الوطني", "", "مؤسسة", "والتأمين الوطني"),
    # the document's own spelling of the words a rename keeps
    ("مؤسسة التامين الوطني", "التأمين الوطني", "", "مؤسسة", "التامين الوطني"),
    # marks ride on their letters; a gap the extraction reads beside one is no space
    ("مؤسّسة التأمين الوطن_ّي", "التأمين الوطني", "", "مؤسسة", "التأمين الوطني"),
])
def test_only_what_changes_is_drawn(old, new, drawn, removed, written):
    seq = _seq(old)
    edit = aw.minimal_edit(seq, new, [c for c in seq if c is not None])
    assert edit.text == drawn and edit.written == written
    assert "".join(c.c for c in edit.chars) == removed


def test_respell_keeps_the_documents_words():
    assert arabic.respell("التأمين الوطني", "لمؤسسة التامين الوطنيّ") == "التامين الوطنيّ"
    assert arabic.respell("الضمان الوطني", "مؤسسة التأمين الوطني") == "الضمان الوطني"


# ------------------------------------------------------------------ PDF

def _read(data: bytes) -> str:
    doc = pymupdf.open(stream=data, filetype="pdf")
    model = textmodel.build(doc)
    return arabic.fold_text("\n".join(f.text for p in model.pages for f in p.flows))


def test_a_rename_with_the_lam_fused_draws_a_medial_lam_the_document_already_draws():
    path = corpus_file("Documents__t90279.pdf")
    if path is None:
        pytest.skip("corpus not mounted")
    res = _apply(path.read_bytes())
    qa = res["qa"]
    assert qa["grade"] == "green", qa["reasons_he"]
    fused = [op for op in res["ops"] if op["before"].startswith("لمؤسسة")]
    assert fused and all(op["method"] == "embedded_font" and op["after"].startswith("للت") for op in fused)
    assert next(c for c in qa["checks"] if c["id"] == "arabic_glyphs")["ok"]
    assert "للتامين الوطني" in _read(res["_output"]).replace("أ", "ا")
    assert not _apply(res["_output"])["ops"]  # idempotent


def test_a_lam_that_must_join_on_both_sides_is_drawn_in_that_form():
    """«لمؤسسة» -> «للتأمين» draws one lam, between the kept lam and the kept
    tā': medial, though drawn alone. This page's bold Arial never draws a
    medial lam (its regular Arial does): the bold word goes in the bundled font,
    scaled to the document's letters, and the document is marked for a look;
    an isolated lam (the shape of «ل» alone) is never drawn there."""
    if aw.fallback_path(False, True) is None:
        pytest.skip("the bundled Arabic font is not installed")
    data = fixture_bytes("ar-pres-lam.pdf")
    res = _apply(data)
    qa = res["qa"]
    assert qa["grade"] == "yellow" and qa["reason_codes"] == ["check_arabic_glyphs"], qa["reasons_he"]
    # the bold one in the bundled font, the regular one (its Arial draws medial lams) in the document's
    assert {op["method"]: op.get("font") for op in res["ops"]} == {"fallback_font": "Noto Sans Arabic Bold",
                                                                   "embedded_font": "Arial"}
    assert all(op["after"] == "للتأمين الوطني" for op in res["ops"])
    text = _read(res["_output"])
    assert "مؤسس" not in text and "للتامين الوطني" in text.replace("أ", "ا")
    assert not _apply(res["_output"])["ops"]


def test_a_mark_the_text_model_does_not_read_moves_with_its_letter():
    data = fixture_bytes("ar-unread-mark.pdf")
    before = pymupdf.open(stream=data, filetype="pdf")[0]
    marks = [c for sp in before.get_texttrace() for c in sp["chars"] if aw.is_mark(chr(c[0]))]
    res = _apply(data)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    after = pymupdf.open(stream=res["_output"], filetype="pdf")[0]
    moved = [c for sp in after.get_texttrace() for c in sp["chars"] if aw.is_mark(chr(c[0]))]
    # every mark drawn once (the shadda of «مؤسّسة» goes with its word), and over a letter
    assert 0 <= len(marks) - len(moved) <= len(res["ops"])
    letters = [c for sp in after.get_texttrace() for c in sp["chars"] if not aw.is_mark(chr(c[0])) and c[0] > 32]
    edited = [op["bbox"] for op in res["ops"]]
    for m in moved:  # each on an edited line over a letter
        if any(b[1] - 3 <= m[2][1] <= b[3] + 3 for b in edited):
            assert any(abs(l[2][1] - m[2][1]) < 3 and l[3][0] - 0.5 <= m[2][0] <= l[3][2] + 0.5 for l in letters)


def test_hebrew_plans_leave_arabic_lines_as_they_were():
    """A Hebrew rename never moves Arabic glyphs (only a line with an Arabic
    edit does)."""
    data = fixture_bytes("ar-pres-lam.pdf")
    res = _apply(data, {"rules": [{"id": "he", "type": "rename_entity", "find": "המוסד לביטוח לאומי",
                                   "replace": "הביטוח הלאומי"}]})
    assert not any(arabic.is_arabic(op.get("before") or "") for op in res["ops"])


# the library's own forms, where the corpus is mounted
CORPUS_CASES = [
    "Insurance_forms_ar__Documents__t90069.pdf",  # a shadda drawn before its letter
    "Documents__t93199.pdf",  # marks off the baseline, a word that moves
    "Documents__t90380.pdf",  # lam-alef ligatures read as two letters, moving
    "Employers_forms_ar__Documents__t90699.pdf",  # marks MuPDF reads far from their glyphs
]


@pytest.mark.parametrize("suffix", CORPUS_CASES)
def test_library_forms_are_renamed_green(suffix):
    path = corpus_file(suffix)
    if path is None:
        pytest.skip("corpus not mounted")
    res = _apply(path.read_bytes())
    assert res["qa"]["grade"] == "green", (res["qa"]["reason_codes"], res["qa"]["reasons_he"])
    assert "مؤسسه التامين" not in _read(res["_output"]).replace("ة", "ه").replace("أ", "ا")


# ------------------------------------------------------------------ Word

def test_a_word_file_is_renamed_in_its_own_spelling_and_style():
    import io
    import zipfile

    from docx import Document
    from docx.oxml.ns import qn

    doc = Document()
    p = doc.add_paragraph()
    run = p.add_run("يرجى التوجه لمؤسسة التامين الوطنيّ في القدس")
    rpr = run._r.get_or_add_rPr()
    rtl = rpr.makeelement(qn("w:rtl"), {})
    rpr.append(rtl)
    run.font.name = "Arial"
    buf = io.BytesIO()
    doc.save(buf)
    res = jobs.run("apply", {"data": buf.getvalue(), "filename": "f.docx", "plan": RENAME, "decisions": {},
                             "previews": False})
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    (op,) = res["ops"]
    assert op["after"] == "للتامين الوطنيّ"  # the plan's «التأمين», in the document's spelling and marks
    xml = zipfile.ZipFile(io.BytesIO(res["_output"])).read("word/document.xml").decode("utf-8")
    assert "يرجى التوجه للتامين الوطنيّ في القدس" in xml and "<w:rtl/>" in xml
    again = jobs.run("apply", {"data": res["_output"], "filename": "f.docx", "plan": RENAME, "decisions": {},
                               "previews": False})
    assert not again["ops"]
