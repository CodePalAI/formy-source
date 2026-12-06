"""Edited lines keep their words whole and their underlines under their text
(R4: «הקרוב למקום» came out as «הקרוב למקו   ם» on a real form, graded green).

The fixture is pages 2 and 6 of a public form whose Arial subset maps the
Hebrew letters in its ToUnicode CMap but not the final forms (ם ך ן ף ץ),
with a link underlined by a drawn line.
"""

import sys
from pathlib import Path

import pymupdf
import pytest

from app import jobs
from app.pdf import editor as ed
from app.pdf import pagecontent as pc
from app.pdf import qa
from conftest import fixture_bytes

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
import scan_layout  # noqa: E402
from run_corpus import STANDARD_PLAN  # noqa: E402

RENAME = {"rules": [STANDARD_PLAN["rules"][0]]}


def _apply(data: bytes) -> dict:
    return jobs.run("apply", {"data": data, "filename": "f.pdf", "plan": RENAME, "decisions": {}, "previews": False})


def _line_words(doc: pymupdf.Document, pno: int, needle: str) -> list[str]:
    from app.pdf import textmodel

    for line in textmodel._baselines(textmodel.extract_chars(doc[pno])[0]):
        words, cur = [], ""
        for ch, brk in qa._read_with_breaks(line):
            if brk and cur:
                words.append(cur)
                cur = ""
            cur += ch
        words.append(cur)
        if any(needle in w for w in words):
            return words
    return []


def _as_on_prod(monkeypatch):
    """The engine before R4: a glyph its ToUnicode leaves out is not found,
    a stop may fall inside a word, underlines stay where they were."""
    def locate(self, ch, taken=None):
        rx, ry = round(ch.origin[0] * 4), round(ch.origin[1] * 4)
        return self._nearest(ch, ch.c, rx, ry, taken)

    monkeypatch.setattr(pc.PageContent, "locate", locate)
    monkeypatch.setattr(ed.PageEditor, "_stop_between_words", lambda self, chars, stop, last_a, moved: (stop, moved))
    monkeypatch.setattr(ed.PageEditor, "_carry_decorations",
                        lambda self, seg, chars, stop, last_a, moved, res: (stop, moved))


def test_a_glyph_missing_from_tounicode_moves_with_its_word():
    data = fixture_bytes("t90200-p2p6.pdf")
    res = _apply(data)
    assert res["qa"]["grade"] == "green", res["qa"]["reason_codes"]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    words = _line_words(out, 0, "מגוריך")
    assert "הלאומי" in words and "למקום" in words and "למקו" not in words
    assert scan_layout.scan(data, res["_output"])["defect"] is False


def test_the_underline_moves_with_its_link():
    data = fixture_bytes("t90200-p2p6.pdf")
    out = pymupdf.open(stream=_apply(data)["_output"], filetype="pdf")
    page = out[0]
    (link,) = [w for w in page.get_text("words") if "btl.gov.il" in w[4]]
    under = [r for r in pc_rules(page) if abs(r.y0 - link[3]) < 3]
    assert under and abs(under[0].x0 - link[0]) < 1.0 and abs(under[0].x1 - link[2]) < 1.0


def pc_rules(page):
    from app.pdf import textmodel

    return textmodel.drawn_lines(page)


def test_the_old_split_is_caught_and_graded_yellow(monkeypatch):
    _as_on_prod(monkeypatch)
    data = fixture_bytes("t90200-p2p6.pdf")
    res = _apply(data)
    assert res["qa"]["grade"] == "yellow" and "check_line_layout" in res["qa"]["reason_codes"]
    (check,) = [c for c in res["qa"]["checks"] if c["id"] == "line_layout"]
    problems = " ".join(check["data"]["problems"])
    assert "a gap inside a word" in problems and "underline" in problems
    assert "כדאי לבדוק את השורה" in check["detail_he"]
    found = scan_layout.scan(data, res["_output"])
    assert found["defect"] and {"word": "למקום", "page": 1, "read_as": "למקו ם"} in found["torn_words"]


def test_a_glyph_that_cannot_move_keeps_its_whole_word(monkeypatch):
    def locate(self, ch, taken=None):  # «ם» cannot be found, as before the fix
        rx, ry = round(ch.origin[0] * 4), round(ch.origin[1] * 4)
        return self._nearest(ch, ch.c, rx, ry, taken)

    monkeypatch.setattr(pc.PageContent, "locate", locate)
    data = fixture_bytes("t90200-p2p6.pdf")
    res = _apply(data)
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    words = _line_words(out, 0, "מגוריך")
    assert "למקום" in words  # the line stopped between words, never inside one
    assert not scan_layout.scan(data, res["_output"])["torn_words"]
    assert "check_line_layout" not in res["qa"]["reason_codes"]


@pytest.mark.parametrize("tokens, expected", [
    (["ab", None, "c"], [("a", False), ("b", False), ("c", True)]),
    (["a b"], [("a", False), ("b", True)]),
])
def test_planned_word_breaks(tokens, expected):
    assert qa._with_breaks(tokens, "logical") == expected


def test_a_fill_in_line_reads_as_one_run():
    assert qa._collapse_fill([("_", False), ("_", False), ("x", True), (".", False), (".", True)]) == \
        [("_", False), ("x", True), (".", False), (".", True)]


def test_a_run_clipped_by_a_rectangle_of_lines_is_known_to_its_new_glyphs():
    """A printer driver clips every run with a closed path of four lines
    (m l l l h W n), not with re. New glyphs drawn beyond that rectangle would
    be invisible (a longer name in a tight run): the editor knows the clip and
    draws them on the page instead. Where text may move is unchanged."""
    from app.pdf import fonts as fl
    from app.pdf import surgery

    doc = pymupdf.open()
    page = doc.new_page(width=300, height=200)
    font = Path(__file__).resolve().parent.parent / "app" / "assets" / "fonts" / "LiberationSans-Regular.ttf"
    page.insert_text((40, 100), "Hello there", fontname="F0", fontfile=str(font), fontsize=12)
    xref = page.get_contents()[0]
    body = doc.xref_stream(xref)
    doc.update_stream(xref, b"q 30 80 m 120 80 l 120 120 l 30 120 l h W n\n" + body + b"\nQ")
    content = pc.PageContent(doc, page, fl.PageFonts(doc, page))
    glyphs = [g for gs in content.glyphs.values() for g in gs]
    assert glyphs and all(g.clip is None for g in glyphs)  # the walk's view: unknown, as before
    for g in glyphs:
        x0, y0, x1, y1 = g.path_clip
        assert (round(x0), round(x1)) == (30, 120) and y0 < g.origin[1] < y1
    assert surgery._lines_rect([(0, 0), (5, 0), (5, 5), (0, 5)]) == (0, 0, 5, 5)
    assert surgery._lines_rect([(0, 0), (5, 1), (5, 5), (0, 5)]) is None  # a slanted side: no rectangle
    assert surgery._lines_rect([(0, 0), (5, 0), None, (0, 5)]) is None  # a curve: no rectangle
