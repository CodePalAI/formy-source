"""The fill index of visibility.Coverage gives the same verdicts as testing
every fill, and the QA reads each page once per run."""

from __future__ import annotations

import random

import pymupdf
import pytest

from app.pdf import qa, textmodel
from app.pdf.visibility import COVER_SHARE, Coverage, _ink


def _page_with_boxes(seed: int) -> pymupdf.Document:
    rnd = random.Random(seed)
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    for i in range(60):
        y = 40 + i * 12.5
        page.insert_text((40 + rnd.uniform(0, 30), y), "Hidden text and visible text " * 3,
                         fontsize=rnd.choice([7, 9, 11]))
        if rnd.random() < 0.6:
            # a white box over part of the line, sometimes only half its height
            x0 = rnd.uniform(30, 400)
            h = rnd.choice([4.0, 6.0, 9.0, 14.0])
            top = y - rnd.uniform(0, 10)
            page.draw_rect(pymupdf.Rect(x0, top, x0 + rnd.uniform(10, 200), top + h), color=None, fill=(1, 1, 1))
    page.draw_rect(pymupdf.Rect(0, 0, 595, 842), color=None, fill=(1, 1, 1), fill_opacity=0.5)  # not opaque
    return pymupdf.open(stream=doc.tobytes(), filetype="pdf")


def _brute(cover: Coverage, ch) -> bool:
    s = cover.seqno(ch)
    if s is None or not cover.fills:
        return False
    box = _ink(ch)
    area = abs(box) or 1.0
    return any(seq > s and abs(r & box) >= COVER_SHARE * area for seq, r in cover.fills)


def test_indexed_fills_give_the_brute_force_verdicts():
    for seed in range(4):
        doc = _page_with_boxes(seed)
        chars, _ = textmodel.extract_chars(doc[0])
        cover = Coverage(doc[0])
        verdicts = [(cover.hidden(c), _brute(cover, c)) for c in chars if c.c.strip()]
        assert verdicts and all(a == b for a, b in verdicts)
        assert any(a for a, _b in verdicts) and not all(a for a, _b in verdicts)


def test_one_qa_run_reads_each_page_once(monkeypatch):
    doc = _page_with_boxes(1)
    calls = []
    real = textmodel.extract_chars

    def counting(page):
        calls.append(page.number)
        return real(page)

    monkeypatch.setattr(textmodel, "extract_chars", counting)
    with qa.page_cache():
        first = qa._page_chars(doc[0])
        assert qa._page_chars(doc[0]) is first and qa._coverage(doc[0]) is qa._coverage(doc[0])
    assert calls == [0]
    qa._page_chars(doc[0])  # outside a run: read afresh
    assert calls == [0, 0]


def _png(alpha: bool) -> bytes:
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 20, 20), alpha)
    pix.clear_with(255)
    if alpha:
        pix.set_alpha(bytes([255 if (x + y) % 2 else 0 for y in range(20) for x in range(20)]))
    return pix.tobytes("png")


def test_a_picture_painted_over_text_hides_it_unless_it_has_a_mask():
    """An emblem drawn without a mask over the first word of a heading hides
    that word from the reader; a picture with a mask, or one drawn before
    the text, hides nothing."""
    doc = pymupdf.open()
    page = doc.new_page(width=300, height=200)
    page.insert_image(pymupdf.Rect(10, 120, 60, 170), stream=_png(False))  # under the text below it
    for y in (40, 90, 140):
        page.insert_text((20, y), "WORD", fontsize=12)
    page.insert_image(pymupdf.Rect(10, 25, 60, 45), stream=_png(False))
    page.insert_image(pymupdf.Rect(10, 75, 60, 95), stream=_png(True))
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    chars, _ = textmodel.extract_chars(doc[0])
    cover = Coverage(doc[0])
    by_line = {}
    for c in chars:
        if c.c.strip():
            by_line.setdefault(round(c.origin[1]), []).append(cover.hidden(c))
    assert all(by_line[40]) and not any(by_line[90]) and not any(by_line[140])
    assert cover.glyph_covers(next(c for c in chars if round(c.origin[1]) == 40))


def _white_picture_over_text(prefix: str = "", extgstate: str | None = None,
                             states: dict[str, str] | None = None) -> pymupdf.Document:
    """«DAGAIN» with a white picture drawn over it, its Do preceded by `prefix`
    (graphics states: `extgstate` as /GSx, or `states` by name)."""
    doc = pymupdf.open()
    page = doc.new_page(width=300, height=200)
    page.insert_text((20, 40), "DAGAIN", fontsize=14)
    page.insert_image(pymupdf.Rect(10, 25, 60, 45), stream=_png(False))
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    page = doc[0]
    for name, body in ({"GSx": extgstate} if extgstate else states or {}).items():
        gs = doc.get_new_xref()
        doc.update_object(gs, body)
        kind, res = doc.xref_get_key(page.xref, "Resources")
        res_xref = int(res.split()[0]) if kind == "xref" else page.xref
        key = f"ExtGState/{name}" if kind == "xref" else f"Resources/ExtGState/{name}"
        doc.xref_set_key(res_xref, key, f"{gs} 0 R")
    x = page.get_contents()[-1]
    stream = doc.xref_stream(x).decode()
    doc.update_stream(x, stream.replace("q\n", "q\n" + prefix, 1).encode())
    return pymupdf.open(stream=doc.tobytes(), filetype="pdf")


def test_a_picture_hides_only_what_its_clip_and_blend_let_it_paint():
    """Review of batch 1: a picture was taken as opaque over its whole box.
    The 50 pt picture hides «DAGA»; clipped to its left 20 pt it hides only
    what lies under those 20 pt (the page shows the rest); drawn with the
    Multiply blend mode, or half transparent, a white picture hides
    nothing."""
    def hidden(doc):
        chars, _ = textmodel.extract_chars(doc[0])
        cover = Coverage(doc[0])
        return "".join(c.c for c in chars if c.c.strip() and cover.hidden(c))

    assert hidden(_white_picture_over_text()) == "DAGA"
    clipped = hidden(_white_picture_over_text("10 155 20 20 re W n\n"))
    assert clipped and "DAGA".startswith(clipped) and len(clipped) <= 2
    assert hidden(_white_picture_over_text("/GSx gs\n", "<< /Type /ExtGState /BM /Multiply >>")) == ""
    assert hidden(_white_picture_over_text("/GSx gs\n", "<< /Type /ExtGState /ca 0.5 >>")) == ""
    assert hidden(_white_picture_over_text("/GSx gs\n", "<< /Type /ExtGState /BM /Normal /ca 1 >>")) == "DAGA"


def test_a_graphics_state_changes_only_what_it_sets():
    """Review of batch 2: any gs reset the whole "painted normally" state, so
    a Multiply blend or half opacity was forgotten at the next state that
    only set a line width, and the picture hid «DAGA» again. Each of blend,
    opacity and soft mask stays until a state sets it, or Q restores it."""
    def hidden(doc):
        chars, _ = textmodel.extract_chars(doc[0])
        cover = Coverage(doc[0])
        return "".join(c.c for c in chars if c.c.strip() and cover.hidden(c))

    lw = "<< /Type /ExtGState /LW 2 >>"
    multiply = {"GSm": "<< /Type /ExtGState /BM /Multiply >>", "GSl": lw}
    half = {"GSm": "<< /Type /ExtGState /ca 0.5 >>", "GSl": lw}
    assert hidden(_white_picture_over_text("/GSm gs\n/GSl gs\n", states=multiply)) == ""
    assert hidden(_white_picture_over_text("/GSm gs\n/GSl gs\n", states=half)) == ""
    # set back to normal by a later state, or restored by Q: it hides again
    back = {"GSm": "<< /Type /ExtGState /BM /Multiply /ca 0.5 >>", "GSn": "<< /Type /ExtGState /BM /Normal /ca 1 >>"}
    assert hidden(_white_picture_over_text("/GSm gs\n/GSn gs\n", states=back)) == "DAGA"
    assert hidden(_white_picture_over_text("q /GSm gs Q\n", states=back)) == "DAGA"
    # a state the page does not define: not painted normally
    assert hidden(_white_picture_over_text("/GSz gs\n", states={"GSl": lw})) == ""


def _boxed_line(box_over: int) -> pymupdf.Document:
    """«ABCB» with a white box painted over the glyph at index `box_over`."""
    doc = pymupdf.open()
    page = doc.new_page(width=300, height=200)
    page.insert_text((20, 40), "ABCB", fontsize=14)
    chars, _ = textmodel.extract_chars(page)
    c = [ch for ch in chars if ch.c.strip()][box_over]
    page.draw_rect(pymupdf.Rect(c.bbox) + (-0.5, -0.5, 0.5, 0.5), color=None, fill=(1, 1, 1))
    return pymupdf.open(stream=doc.tobytes(), filetype="pdf")


def test_each_glyph_keeps_its_own_visibility_both_ways():
    """Review of batch 2: hidden glyphs were compared by letter counts, so a
    «ו» newly hidden passed when another «ו» of the line had been hidden, and
    nothing checked a hidden glyph becoming visible. On a line «ABCB» whose
    first B was hidden, hiding the second instead (both B, one each) now
    fails both ways, on an edited line and under a replaced logo alike."""
    from app.pdf import qa

    before, after = _boxed_line(1), _boxed_line(3)
    chars, _ = textmodel.extract_chars(before[0])
    ink = [c for c in chars if c.c.strip()]
    a = ink[0]
    line = (a.origin[1] - 0.3, a.origin[1] + 0.3, ink[0].x0, ink[-1].x1, [])
    exp = {0: qa.PageExpectation(0, [], [line], [], removed=[a])}
    check = qa.check_visibility(before, after, exp)
    assert not check.ok
    assert any("uncovered ('B')" in p for p in check.data["problems"])
    assert any("buried ('B')" in p for p in check.data["problems"])
    box = pymupdf.Rect(ink[1].x0 - 1, ink[1].bbox[1], ink[3].x1 + 1, ink[3].bbox[3])
    logo_only = qa.check_visibility(before, after, {}, {0: [box]})
    assert not logo_only.ok and any("under the new logo" in p for p in logo_only.data["problems"])
    assert qa.check_visibility(before, _boxed_line(1), exp, {0: [box]}).ok


def _line_then_picture(moved_by: float = 0.0, picture_x0: float | None = None):
    """«WORD NEXT TO PICTURE», its last glyph drawn `moved_by` further along,
    then an opaque picture from `picture_x0` (page, chars, the last glyph)."""
    doc = pymupdf.open()
    page = doc.new_page(width=400, height=200)
    page.insert_text((20, 40), "WORD NEXT TO PICTUR", fontsize=14)
    end = max(c.bbox[2] for c in textmodel.extract_chars(page)[0])
    page.insert_text((end + moved_by, 40), "E", fontsize=14)
    if picture_x0 is not None:
        page.insert_image(pymupdf.Rect(picture_x0, 20, picture_x0 + 60, 50), stream=_png(False))
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    chars = [c for c in textmodel.extract_chars(doc[0])[0] if c.c.strip()]
    return doc, chars, chars[-1]


def test_a_moved_glyph_keeps_how_much_of_it_is_covered():
    """Review of batch 2: the moved-glyph rule compared "hidden" (80% covered)
    only: the last glyph of «WORD NEXT TO PICTURE», moved 10.4 pt under an
    opaque picture drawn after the line, ended 70% buried and passed. A
    moved glyph that ends up (or started) a third covered may change by no
    more than 5 points, in the editor (the edit is not made) and in the QA."""
    from types import SimpleNamespace

    from app.pdf.editor import LineError, PageEditor

    _doc, _chars, last = _line_then_picture()
    ink = _ink(last)
    x0 = ink.x0 + 10.4 + 0.3 * ink.width  # moved 10.4 pt, 70% of it under the picture
    before, chars, last = _line_then_picture(picture_x0=x0)
    cover = Coverage(before[0])
    assert cover.glyph_share(last) == 0.0 and abs(cover.glyph_share(last, 10.4) - 0.7) < 0.02
    assert not cover.hidden(last, 10.4)  # what the old rule looked at
    editor = SimpleNamespace(_coverage=lambda: cover)
    with pytest.raises(LineError) as err:
        PageEditor._check_moves_keep_visibility(editor, [(last, 10.4)])
    assert err.value.code == "no_room"
    PageEditor._check_moves_keep_visibility(editor, [(last, 0.5)])  # nothing under it: fine
    after, _c, _l = _line_then_picture(moved_by=10.4, picture_x0=x0)
    line = (last.origin[1] - 0.3, last.origin[1] + 0.3, chars[0].x0, last.x1 + 12, [])
    exp = {0: qa.PageExpectation(0, [], [line], [], removed=[last], moves=[(last, 10.4)])}
    check = qa.check_visibility(before, after, exp)
    assert not check.ok and any("moved glyphs buried ('E')" in p for p in check.data["problems"])
    # and the other way: a glyph 70% under the picture moved out from under it
    start, _c, first = _line_then_picture(moved_by=10.4, picture_x0=x0)
    out, _c, _l = _line_then_picture(picture_x0=x0)
    exp = {0: qa.PageExpectation(0, [], [line], [], removed=[first], moves=[(first, -10.4)])}
    check = qa.check_visibility(start, out, exp)
    assert not check.ok and any("moved glyphs uncovered ('E')" in p for p in check.data["problems"])

