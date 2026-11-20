"""Golden tests on the customer samples (t972, t8003) and two more BTL forms."""

import copy
import os
import re

import pymupdf
import pytest

from app import reasons as reasons_mod
from app.pdf import apply as pdf_apply
from app.pdf import content as cs
from app.pdf import logo, textmodel
from conftest import FIXTURES, corpus_file, fixture_bytes

PLAN = {"rules": [
    {"id": "r1", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
     "morphology": "he_definite_np", "extra_variants": ["המוסד לביטוח הלאומי", "מוסד ביטוח לאומי"],
     "exceptions": ["חוק הביטוח הלאומי", "דמי ביטוח לאומי"],
     "ambiguous": [{"pattern": "המוסד", "morphology": "he_definite_np", "proposed_replace": "הביטוח הלאומי"},
                   {"pattern": "ביטוח לאומי", "morphology": "he_bare_np", "proposed_replace": "הביטוח הלאומי"}]},
    {"id": "r2", "type": "replace_logo", "asset": "studio_asset:new_logo", "match": "header_logo"},
]}


def run(name: str, decisions=None):
    data = fixture_bytes(name)
    return data, pdf_apply.apply(data, PLAN, decisions or {}, {}, previews=True)


def text_of(data: bytes) -> str:
    doc = pymupdf.open(stream=data, filetype="pdf")
    return textmodel.build(doc).plain_text()


@pytest.mark.parametrize("name", ["t972.pdf", "t8003.pdf", "T20.pdf", "t100.pdf"])
def test_samples_are_green_and_idempotent(name):
    data, res = run(name)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert res["changed"] and "_output" in res
    assert all(c["ok"] for c in res["qa"]["checks"])
    out = res["_output"]
    again = pdf_apply.apply(out, PLAN, {}, {}, previews=False)
    assert again["changed"] is False and again["ops"] == []
    assert again["qa"]["grade"] == "unchanged"


def test_t972_header_keeps_font_anchor_baseline_and_tag():
    data, res = run("t972.pdf")
    text_ops = [o for o in res["ops"] if o["type"] == "replace_text"]
    assert len(text_ops) == 1
    op = text_ops[0]
    assert (op["before"], op["after"]) == ("המוסד לביטוח לאומי", "הביטוח הלאומי")
    assert op["font"] == "Aharoni-Bold" and op["method"] == "embedded_font"
    after = pymupdf.open(stream=res["_output"], filetype="pdf")
    seg = next(s for s in textmodel.build_page(after[0]).segments if "הביטוח הלאומי" in s.text)
    assert abs(max(c.x1 for c in seg.chars if c.c.strip()) - 497.12) < 0.1  # right edge
    assert abs(seg.baseline - 75.60) < 0.05  # baseline
    assert {c.span.font for c in seg.chars if c.c.strip()} == {"Aharoni-Bold"}
    # The new glyphs sit in MCID 356, where the old ones were (the tag survives).
    ops, _, _ = cs.walk(after[0].read_contents())
    assert all(o.mcid is not None or o.artifact for o in ops)
    assert any(o.mcid == 356 for o in ops)
    assert "המוסד לביטוח לאומי" not in text_of(res["_output"])


def test_t972_logo_swapped_with_alt_text():
    _data, res = run("t972.pdf")
    logo_ops = [o for o in res["ops"] if o["type"] == "replace_logo"]
    assert len(logo_ops) == 1 and logo_ops[0]["alt_text"] is True
    after = pymupdf.open(stream=res["_output"], filetype="pdf")
    kinds = [lg["kind"] for lg in logo.find_logos(after)]
    assert kinds == ["new"]


def test_every_place_a_replaced_emblem_is_drawn_has_its_change():
    """The old emblem's image drawn twice over the header (one place) and once
    more lower on the page: replacing the image changes every place it is
    drawn, so each place has its own change, once, in match and in apply."""
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    (lg,) = [x for x in logo.find_logos(doc) if x["kind"] == "old"]
    page = doc[lg["page"] - 1]
    page.insert_image(pymupdf.Rect(lg["bbox"]), xref=lg["xref"])
    page.insert_image(pymupdf.Rect(60, 700, 100, 740), xref=lg["xref"])
    data = doc.tobytes()
    matched = [m for m in pdf_apply.match(data, PLAN)["matches"] if m["kind"] == "logo"]
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    ops = [o for o in res["ops"] if o["type"] == "replace_logo"]
    assert len(ops) == 2 and {o["occurrence_id"] for o in ops} == {m["occurrence_id"] for m in matched}
    assert sorted(round(o["bbox"][1]) for o in ops) == sorted([round(lg["bbox"][1]), 700])
    assert all(o["alt_text"] for o in ops)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]


def test_two_identical_emblem_objects_are_one_change_per_place_t6978():
    """t6978 holds the old emblem twice, as two identical image objects drawn
    at two places; MuPDF reports each object at both places. Both objects are
    replaced, and each place is one change (it was two)."""
    data = _corpus("t6978.pdf")
    matched = sorted(m["occurrence_id"] for m in pdf_apply.match(data, PLAN)["matches"] if m["kind"] == "logo")
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    ops = [o for o in res["ops"] if o["type"] == "replace_logo"]
    assert len(ops) == 2 and sorted(o["occurrence_id"] for o in ops) == matched
    assert len({tuple(o["bbox"]) for o in ops}) == 2
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert [logo.image_marker(out, i["xref"]) for i in out[0].get_image_info(xrefs=True)] == ["btl-emblem"] * 2
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    # each emblem's Figure has the new alt text, the header's too (its object is the other one)
    alts = [out.xref_get_key(x, "Alt")[1] for x in range(1, out.xref_length())
            if out.xref_get_key(x, "S")[1] == "/Figure"]
    assert alts.count("סמל הביטוח הלאומי") == 2 and all(o["alt_text"] for o in ops)


def test_a_hebrew_cell_and_the_arabic_cell_beside_it_are_laid_out_apart_t91050():
    """t91050 puts the Hebrew heading and its Arabic twin in two table cells on
    one baseline, each clipped to its cell. The shorter Hebrew name used to
    push the Arabic cell's text right, out of its clip: «ز. ت» did not show
    and the QA turned the form red. The change stays in its own cell."""
    data = _corpus("t91050.pdf")
    plan = copy.deepcopy(PLAN)
    plan["rules"].append({"id": "r1ar", "type": "rename_entity", "language": "ar", "find": "مؤسسة التأمين الوطني",
                          "replace": "التأمين الوطني", "morphology": "ar_proclitics", "legal_contexts": "replace"})
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    page = pymupdf.open(stream=res["_output"], filetype="pdf")[1]
    arabic_cell = " ".join(page.get_text("text", clip=pymupdf.Rect(30, 623, 359, 636)).split())
    assert "تفاصيل مخصصات من التأمين الوطني" in arabic_cell and "ز." in arabic_cell


def test_glyphs_already_hidden_that_only_move_stay_allowed_t5619():
    """Review of batch 1: the visibility check counted every hidden glyph of
    an edited line, and the form went red (0.5.3.10: yellow). Glyphs hidden
    before that stay hidden are fine. Review of batch 2: on t5619 p8 the old
    emblem hides «המקרים», and the longer «לביטוח הלאומי» before it pushed
    the rest of the line along: «ם» came out beside the emblem and «ט» of
    «למעט» went under it. A line whose rest would move out from under
    something painted over it, or under it, is not edited (no room); the
    form is yellow, every glyph as visible as it was."""
    data = _corpus("t5619.pdf")
    decisions = {m["occurrence_id"]: "replace" for m in pdf_apply.match(data, PLAN)["matches"] if m.get("needs_decision")}
    res = pdf_apply.apply(data, PLAN, decisions, {}, previews=False)
    assert res["qa"]["grade"] == "yellow", res["qa"]["reasons_he"]
    assert next(c for c in res["qa"]["checks"] if c["id"] == "visibility")["ok"]
    assert any(s.get("page") == 8 and s.get("text") == "לביטוח לאומי" and s.get("reason_code") == "no_room"
               and "יוצא מתחתיו" in s.get("reason_he", "") for s in res["skipped"])


@pytest.mark.parametrize("name,page,both", [("t247.pdf", 1, False), ("t215.pdf", 2, False), ("T2201.pdf", 6, False),
                                             ("t5619.pdf", 8, True)])
def test_a_new_logo_hides_what_the_old_one_hid(name, page, both, monkeypatch):
    """Review of batch 2: the new emblem kept its transparency (and padding),
    so where the old picture was opaque, the words it hid showed beside the
    new one («לכבו» on t247, «נאל…מס» on t215, «נא» on T2201, letters of
    «המקרים» on t5619 with the demo plan), graded green. A picture that hid
    what lay under it now gets one laid on its own border colour, and the QA
    holds every glyph under a replaced logo to the visibility it had: the
    transparent emblem fails red."""
    data = _corpus(name)
    plan = PLAN if both else {"rules": [PLAN["rules"][1]]}
    decisions = {m["occurrence_id"]: "replace" for m in pdf_apply.match(data, plan)["matches"] if m.get("needs_decision")}

    def visibility():
        res = pdf_apply.apply(data, plan, decisions, {}, previews=False)
        assert any(o["type"] == "replace_logo" and o["page"] == page for o in res["ops"])
        return res, next(c for c in res["qa"]["checks"] if c["id"] == "visibility")

    res, vis = visibility()
    assert vis["ok"] and res["qa"]["grade"] != "red", vis
    monkeypatch.setattr(logo, "opaque_background", lambda doc, xref: None)  # batch 2's transparent emblem
    res, vis = visibility()
    assert not vis["ok"] and res["qa"]["grade"] == "red"
    assert any(p.startswith(f"p{page} ") and "under the new logo uncovered" in p for p in vis["data"]["problems"])


def test_a_new_logo_keeps_a_transparent_old_ones_see_through(monkeypatch):
    """The background is only for an old picture that painted its whole box:
    one with a soft mask let the page show, and the new one does too."""
    doc = pymupdf.open()
    page = doc.new_page()
    png = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 4, 4), 1)
    png.clear_with(0)
    page.insert_image(pymupdf.Rect(10, 10, 50, 50), pixmap=png)
    xref = page.get_images()[0][0]
    assert logo.opaque_background(doc, xref) is None
    opaque = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 4, 4), 0)
    opaque.set_rect(opaque.irect, (250, 240, 230))
    page.insert_image(pymupdf.Rect(60, 10, 100, 50), pixmap=opaque)
    xref2 = next(img[0] for img in page.get_images() if img[0] != xref)
    assert logo.opaque_background(doc, xref2) == (250, 240, 230)
    from PIL import Image
    import io as _io
    padded = Image.open(_io.BytesIO(logo.pad_to_aspect(logo.builtin_asset(), 2.0, 200, background=(250, 240, 230))))
    assert padded.convert("RGBA").getextrema()[3] == (255, 255) and padded.getpixel((0, 0))[:3] == (250, 240, 230)


def test_a_label_a_box_covers_evenly_is_still_bumped_t90590():
    """Review of batch 1: a white box painted later covers the lower part of
    «(03.2022)» on T90590 p4, and of the new label alike. The burial guard
    refused the bump (green -> yellow); it now compares with how covered the
    old text was."""
    plan = copy.deepcopy(PLAN)
    plan["rules"].append({"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": True})
    data = _corpus("T90590.pdf")
    decisions = {m["occurrence_id"]: "replace" for m in pdf_apply.match(data, plan)["matches"] if m.get("needs_decision")}
    res = pdf_apply.apply(data, plan, decisions, {}, previews=False)
    assert 4 in {o["page"] for o in res["ops"] if o["type"] == "bump_version_label"}
    assert not any("painted over" in (s.get("reason") or "") for s in res["skipped"])


def test_a_name_in_the_next_cell_does_not_pull_this_cells_name_across():
    """Review of batch 1: two table cells on one baseline, each clipped, each
    reading «המוסד לביטוח לאומי - סניף חיפה», nothing of the left cell between
    the two names. The left name took the right one's shift and crossed into
    the right cell (green). Each cell's name now stays in its cell."""
    from bidi.algorithm import get_display

    from app.pdf.fallback import font_path

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="F1", fontfile=font_path())
    font = pymupdf.Font(fontfile=font_path())
    vis = get_display("המוסד לביטוח לאומי - סניף חיפה", base_dir="R")
    for right in (296, 455):
        page.insert_text((right - font.text_length(vis, 11), 100), vis, fontname="F1", fontsize=11)
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    cells = iter([(40, 300), (300, 460)])
    for x in doc[0].get_contents():
        stream = doc.xref_stream(x)
        new = re.sub(rb"BT.*?ET", lambda m: ("q {} 727 {} 30 re W n\n".format(*(lambda c: (c[0], c[1] - c[0]))(next(cells)))
                                             .encode() + m.group(0) + b"\nQ"), stream, flags=re.S)
        if new != stream:
            doc.update_stream(x, new)
    res = pdf_apply.apply(doc.tobytes(), PLAN, {}, {}, previews=False)
    boxes = sorted(o["bbox"] for o in res["ops"] if o["type"] == "replace_text")
    assert len(boxes) == 2 and boxes[0][2] <= 300.5 and boxes[1][0] >= 299.5


def test_the_mark_over_a_removed_letter_goes_with_it_t92655(monkeypatch):
    """P0 from the Arabic gallery: on t92655 p4 a twin of a glyph the content
    stream could not locate sent the letters' removal to a redaction, which
    never takes a zero-width mark: the shadda of «لمؤسّسة» stayed where it was
    drawn and sat on the new word («للتأمّين»), graded green. Marks now go by
    their glyphs whatever removes the letters, and the QA reads the mark
    glyphs by their origins: one left over fails «text_logical»."""
    from app.pdf import pagecontent as pc_mod

    plan = {"rules": [  # the demo's Arabic change, as the API compiles it
        {"id": "r1", "type": "rename_entity", "language": "he", "find": "המוסד לביטוח לאומי",
         "replace": "הביטוח הלאומי", "morphology": "he_definite_np", "extra_variants": ["מוסד לביטוח לאומי"],
         "exceptions": ["חוק הביטוח הלאומי", "תקנות הביטוח הלאומי", "דמי ביטוח לאומי", "דמי הביטוח הלאומי"],
         "ambiguous": [], "legal_contexts": "replace"},
        {"id": "r1ar", "type": "rename_entity", "language": "ar", "find": "مؤسسة التأمين الوطني",
         "replace": "التأمين الوطني", "morphology": "ar_proclitics", "legal_contexts": "replace"}]}
    data = _corpus("t92655.pdf")
    before = pymupdf.open(stream=data, filetype="pdf")[3]
    shaddas = lambda page: [tuple(round(v) for v in item[2]) for span in page.get_texttrace()  # noqa: E731
                            for item in span["chars"] if item[0] == 0x651]
    old_marks = shaddas(before)
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]["reasons_he"]
    after = pymupdf.open(stream=res["_output"], filetype="pdf")[3]
    assert len(shaddas(after)) == len(old_marks) - 2  # the two of «لمؤسّسة» gone, the others kept
    real = pc_mod.PageContent.remove

    def keep_marks(self, refs):
        labels = [self.unicode_of.get(r.resource, {}).get(r.code) or "" for r in refs]
        return real(self, [r for r, lb in zip(refs, labels) if lb != "\u0651"])

    monkeypatch.setattr(pc_mod.PageContent, "remove", keep_marks)
    left = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert left["qa"]["grade"] != "green"
    assert "check_text_logical" in left["qa"]["reason_codes"]


def test_t8003_bullzip_reencoded_subset():
    data, res = run("t8003.pdf")
    renames = [o for o in res["ops"] if o["type"] == "replace_text"]
    assert sorted((o["before"], o["after"]) for o in renames).count(("במוסד לביטוח לאומי", "בביטוח הלאומי")) == 6
    assert ("המוסד לביטוח לאומי", "הביטוח הלאומי") in [(o["before"], o["after"]) for o in renames]
    assert all(o["method"] == "embedded_font" for o in renames)
    out_text = text_of(res["_output"])
    assert out_text.count("בביטוח הלאומי") >= 6


def test_t8003_underscore_run_absorbs_the_difference():
    data, res = run("t8003.pdf")
    before = pymupdf.open(stream=data, filetype="pdf")
    after = pymupdf.open(stream=res["_output"], filetype="pdf")

    def line(doc, needle):
        return next(s for s in textmodel.build_page(doc[0]).segments if needle in s.text)

    b = line(before, "במינהל/סניף")
    a = line(after, "במינהל/סניף")
    # The fill-in line grew; the far (left) end of the line did not move.
    assert abs(min(c.x0 for c in a.chars if c.c == "_") - min(c.x0 for c in b.chars if c.c == "_")) < 0.05
    assert "בביטוח הלאומי" in a.text


def test_t8003_punctuation_moves_with_the_sentence():
    data, res = run("t8003.pdf")
    after = pymupdf.open(stream=res["_output"], filetype="pdf")
    seg = next(s for s in textmodel.build_page(after[0]).segments if "מעבר לקרובי המשפחה" in s.text)
    # "(...)" after the name moved with it: no gap wider than a few spaces opened.
    xs = sorted((c.x0, c.x1) for c in seg.chars if c.c.strip())
    gaps = [b0 - a1 for (_a0, a1), (b0, _b1) in zip(xs, xs[1:])]
    assert max(gaps) < 3 * seg.size


def test_t20_variants_and_multi_page():
    _data, res = run("T20.pdf")
    pairs = {(o["before"], o["after"]) for o in res["ops"] if o["type"] == "replace_text"}
    assert ("למוסד לביטוח לאומי", "לביטוח הלאומי") in pairs
    assert ("מהמוסד לביטוח לאומי", "מהביטוח הלאומי") in pairs
    assert res["page_count"] == 3


def test_previews_contract():
    _data, res = run("t972.pdf")
    pv = res["previews"][0]
    assert pv["page"] == 1 and pv["width"] > 500 and pv["height"] > 600
    assert pv["page_width_pt"] == 612.0 and pv["page_height_pt"] == 792.0
    assert pv["before_png"].startswith(b"\x89PNG") and pv["after_png"].startswith(b"\x89PNG")
    for box in pv["boxes"]:
        assert 0 <= box["x"] <= 1 and 0 <= box["y"] <= 1 and 0 < box["w"] <= 1 and 0 < box["h"] <= 1
    for op in res["ops"]:
        assert op["page_width_pt"] == 612.0 and len(op["bbox"]) == 4


def test_keep_decision_is_honoured():
    data = fixture_bytes("t8003.pdf")
    m = pdf_apply.match(data, PLAN)
    target = next(x for x in m["matches"] if x["variant"] == "המוסד לביטוח לאומי")
    res = pdf_apply.apply(data, PLAN, {target["occurrence_id"]: "keep"}, {}, previews=False)
    assert res["qa"]["grade"] == "green"
    assert target["occurrence_id"] not in {o["occurrence_id"] for o in res["ops"]}
    assert "המוסד לביטוח לאומי" in text_of(res["_output"])


def test_replace_decision_on_short_reference():
    data = fixture_bytes("t8003.pdf")
    m = pdf_apply.match(data, PLAN)
    shorts = [x for x in m["matches"] if x["kind"] == "ambiguous" and x["needs_decision"]]
    assert shorts
    res = pdf_apply.apply(data, PLAN, {shorts[0]["occurrence_id"]: "replace"}, {}, previews=False)
    assert shorts[0]["occurrence_id"] in {o["occurrence_id"] for o in res["ops"]} or any(
        s["occurrence_id"] == shorts[0]["occurrence_id"] for s in res["skipped"])


def test_match_contract_has_context_and_ids():
    m = pdf_apply.match(fixture_bytes("T20.pdf"), PLAN)
    assert m["counts"]["r1"]["total"] >= 6
    for x in m["matches"]:
        assert x["occurrence_id"].startswith(x["rule_id"])
        assert set(x["context"]) >= {"before", "match", "after"} or x["kind"] == "logo"
    ids = [x["occurrence_id"] for x in m["matches"]]
    assert len(ids) == len(set(ids))
    again = pdf_apply.match(fixture_bytes("T20.pdf"), PLAN)
    assert ids == [x["occurrence_id"] for x in again["matches"]]


def _corpus(name):
    path = corpus_file(name)
    if path is None:
        pytest.skip("BTL corpus not available")
    return path.read_bytes()


def test_cross_line_name_is_split_over_both_lines_t478():
    data = _corpus("t478.pdf")
    m = pdf_apply.match(data, PLAN)
    hit = next(x for x in m["matches"] if x["line_break"] and "יפקיד" in x["context"]["after"])
    assert hit["kind"] == "name" and hit["replacement"] == "הביטוח הלאומי"
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green"
    cross = [(o["before"].strip(), o["after"]) for o in res["ops"] if o.get("cross_line")]
    assert ("המוסד", "הביטוח") in cross and ("לביטוח לאומי", "הלאומי") in cross


def test_back_reference_is_ambiguous_t2600():
    m = pdf_apply.match(_corpus("T2600.pdf"), PLAN)
    hit = next(x for x in m["matches"] if x["page"] == 5 and x["context"]["after"].startswith("יפקיד"))
    assert hit["kind"] == "ambiguous" and hit["needs_decision"]


def test_name_without_mosad_is_ambiguous_t2600():
    m = pdf_apply.match(_corpus("T2600.pdf"), PLAN)
    bare = [x for x in m["matches"] if x["kind"] == "ambiguous" and x["variant"].endswith("ביטוח לאומי")]
    assert bare and all(x["needs_decision"] for x in bare)


def test_arabic_is_reported_never_edited():
    """Under a Hebrew-only plan the old Arabic name is reported, never edited,
    and the form is yellow for it: a plan that renames the body must not read
    as done with «مؤسسة التأمين الوطني» still there (T90580 was green so)."""
    data = _corpus("t95305.pdf")
    m = pdf_apply.match(data, PLAN)
    arabic = [x for x in m["matches"] if x["kind"] == "arabic_name"]
    assert arabic and all(x["replacement"] is None for x in arabic)
    res = pdf_apply.apply(data, PLAN, {x["occurrence_id"]: "replace" for x in arabic}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow" and "arabic_review_only" in res["qa"]["reason_codes"]
    assert all(s["requested"] for s in res["skipped"] if s.get("kind") == "arabic_name")
    assert not [o for o in res["ops"] if any("\u0600" <= ch <= "\u06ff" for ch in o.get("after") or "")]
    # with BTL's Arabic row the name is changed, and nothing is left to report
    btl_row = copy.deepcopy(PLAN)
    btl_row["rules"].append({"id": "r1ar", "type": "rename_entity", "language": "ar", "find": "مؤسسة التأمين الوطني",
                             "replace": "التأمين الوطني", "morphology": "ar_proclitics", "legal_contexts": "replace"})
    res = pdf_apply.apply(data, btl_row, {}, {}, previews=False)
    assert not [s for s in res["skipped"] if s.get("kind") == "arabic_name"]
    # a rename of something else leaves the Arabic name a note, as before
    other = {"rules": [{"id": "r5", "type": "rename_entity", "find": "מינהל הגמלאות", "replace": "אגף הגמלאות",
                        "morphology": "he_definite_np"}]}
    res = pdf_apply.apply(data, other, {}, {}, previews=False)
    flags = [s for s in res["skipped"] if s.get("kind") == "arabic_name"]
    assert flags and not any(s["requested"] for s in flags)


WHATSAPP = "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"


@pytest.mark.parametrize("name", ["t972.pdf", "t8003.pdf", "T20.pdf", "t100.pdf"])
def test_insert_whatsapp_line_above_the_footer(name):
    plan = copy.deepcopy(PLAN)
    plan["rules"].append({"id": "r3", "type": "insert_line", "text": WHATSAPP, "placement": "above_footer_code",
                          "style": "match_neighbor"})
    data = fixture_bytes(name)
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    ins = [o for o in res["ops"] if o["type"] == "insert_line"]
    assert len(ins) == 1 and ins[0]["after"] == WHATSAPP
    doc = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert "ניתן לפנות אלינו גם בוואטסאפ" in textmodel.build(doc).plain_text()
    if pdf_apply.is_tagged(pymupdf.open(stream=data, filetype="pdf")):
        assert ins[0]["tagged"] is True
    again = pdf_apply.apply(res["_output"], plan, {}, {}, previews=False)
    assert again["changed"] is False


def test_version_label_bump_keeps_format():
    plan = copy.deepcopy(PLAN)
    plan["rules"].append({"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": True})
    res = pdf_apply.apply(fixture_bytes("T20.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green"
    bumps = [(o["before"], o["after"]) for o in res["ops"] if o["rule_id"] == "r4"]
    assert bumps == [("03.2026", "10.2026")] * 3


@pytest.mark.parametrize("name", ["T279.pdf", "t90416.pdf", "T5533.pdf"])
def test_longer_half_of_a_wrapped_name_tightens_word_gaps(name):
    """'המוסד' -> 'הביטוח' at a full line end, 'לאומי' -> 'הלאומי' at a full
    line start: the word gaps make the room, the line ends stay put."""
    data = _corpus(name)
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    _done_but_the_arabic_name(res)


def _done_but_the_arabic_name(res) -> None:
    """Green; on a bilingual form, yellow only for the Arabic name the
    Hebrew-only PLAN leaves as it was (0.5.3.12), every check passing."""
    requested = {s["reason_code"] for s in res["skipped"] if s.get("requested")}
    assert requested <= {"arabic_review_only"}, res["qa"]
    assert res["qa"]["grade"] == ("yellow" if requested else "green"), res["qa"]
    assert all(c["ok"] for c in res["qa"]["checks"]), res["qa"]


def test_rotated_page_masks_follow_the_rendering():
    res = pdf_apply.apply(_corpus("T623.pdf"), PLAN, {}, {}, previews=True)
    # its old name is turned text the engine does not edit: reported, so yellow (green before, the name unchanged)
    assert res["qa"]["grade"] == "yellow" and res["qa"]["reason_codes"] == ["name_unedited"], res["qa"]
    assert all(c["ok"] for c in res["qa"]["checks"])
    pv = res["previews"][0]
    assert pv["width"] > pv["height"]  # landscape rendering
    assert pv["boxes"][0]["x"] > 0.5  # the emblem sits at the right of the rotated page


@pytest.mark.parametrize("name", ["T90614.pdf", "t95026.pdf"])
def test_emblem_drawn_as_font_glyph_is_replaced(name):
    from app.pdf import logo as logo_mod

    data = _corpus(name)
    before = pymupdf.open(stream=data, filetype="pdf")
    assert logo_mod.find_glyph_logos(before)
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    _done_but_the_arabic_name(res)
    assert [o for o in res["ops"] if o.get("method") == "glyph_to_image"]
    after = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert not logo_mod.find_glyph_logos(after)
    assert any(lg["kind"] == "new" for lg in logo_mod.find_logos(after))
    again = pdf_apply.apply(res["_output"], PLAN, {}, {}, previews=False)
    assert again["changed"] is False


DEMO_PLAN = {"rules": PLAN["rules"] + [
    {"id": "r3", "type": "insert_line", "text": WHATSAPP, "placement": "above_footer_code", "style": "match_neighbor"},
    {"id": "r4", "type": "bump_version_label", "value": "10.2026", "only_if_changed": True},
]}


@pytest.mark.parametrize("name", ["t972.pdf", "t8003.pdf", "T20.pdf", "t100.pdf"])
def test_customer_samples_green_for_the_standard_demo_plan(name):
    """Rename + logo + WhatsApp line + version bump, as the demo runs it."""
    data = fixture_bytes(name)
    res = pdf_apply.apply(data, DEMO_PLAN, {}, {}, previews=True)
    assert res["qa"]["grade"] == "green", res["qa"]
    types = {o["type"] for o in res["ops"]}
    assert types == {"replace_text", "replace_logo", "insert_line", "bump_version_label"}
    text = textmodel.build(pymupdf.open(stream=res["_output"], filetype="pdf")).plain_text()
    assert "10.2026" in text and "ניתן לפנות אלינו גם בוואטסאפ" in text
    assert "המוסד לביטוח לאומי" not in text
    again = pdf_apply.apply(res["_output"], DEMO_PLAN, {}, {}, previews=False)
    assert again["changed"] is False


def test_t972_green_when_every_ai_suggestion_is_accepted():
    data = fixture_bytes("t972.pdf")
    m = pdf_apply.match(data, DEMO_PLAN)
    decisions = {x["occurrence_id"]: "replace" for x in m["matches"] if x["needs_decision"] and x["replacement"]}
    res = pdf_apply.apply(data, DEMO_PLAN, decisions, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]


def test_new_line_falls_back_to_bundled_font_with_a_note():
    plan = {"rules": [{"id": "r3", "type": "insert_line", "text": "פנו אלינו: support@example.org",
                       "placement": "above_footer_code"}]}
    res = pdf_apply.apply(fixture_bytes("t8003.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert "שורה חדשה בגופן חלופי" in res["qa"]["notes_he"]
    assert res["qa"]["note_codes"] == ["fallback_font_line"] and res["qa"]["reason_codes"] == []


def test_symbol_glyph_between_two_edits_moves_with_the_line():
    """t8003: "במוסד לביטוח לאומי ☐ ... בביטוח לאומי" on one line, both replaced."""
    data = fixture_bytes("t8003.pdf")
    m = pdf_apply.match(data, PLAN)
    bare = [x for x in m["matches"] if x["variant"] == "בביטוח לאומי"]
    res = pdf_apply.apply(data, PLAN, {x["occurrence_id"]: "replace" for x in bare}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert {x["occurrence_id"] for x in bare} <= {o["occurrence_id"] for o in res["ops"]}


def test_t8003_green_under_c_exact_plan_and_decisions():
    """C's real run: legal_contexts=review, short references decided by the
    reviewer, including "הצהרת עובד המוסד" in a bold heading whose Bullzip
    subset lacks ט (faux bold from the regular subset)."""
    import json

    run = json.loads((FIXTURES / "t8003-c-run.json").read_text(encoding="utf-8"))
    res = pdf_apply.apply(fixture_bytes("t8003.pdf"), run["plan"], run["decisions"], {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    methods = {o["method"] for o in res["ops"] if o["type"] == "replace_text"}
    assert "embedded_font_faux_bold" in methods
    assert res["qa"]["notes_he"]
    kept = {k for k, v in run["decisions"].items() if v == "keep"}
    assert not kept & {o["occurrence_id"] for o in res["ops"]}


def test_t972_green_under_a_c_style_plan():
    import json

    run = json.loads((FIXTURES / "t8003-c-run.json").read_text(encoding="utf-8"))
    data = fixture_bytes("t972.pdf")
    m = pdf_apply.match(data, run["plan"])
    decisions = {x["occurrence_id"]: "replace" for x in m["matches"] if x["needs_decision"] and x["replacement"]}
    res = pdf_apply.apply(data, run["plan"], decisions, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]


def _bracket_left_of(data: bytes, page: int, y_lo: float, y_hi: float) -> str:
    """The character code's Unicode at the left end of the first bracket pair
    in the band: what the file's convention says a glyph drawn "(" reads."""
    doc = pymupdf.open(stream=data, filetype="pdf")
    chars, _ = textmodel.extract_chars(doc[page])
    line = sorted((c for c in chars if y_lo <= c.origin[1] <= y_hi and c.c in "()"), key=lambda c: c.x0)
    return line[0].c


@pytest.mark.parametrize("name,convention", [("t972.pdf", "logical"), ("t8003.pdf", "visual")])
def test_brackets_in_new_text_follow_the_file_convention(name, convention):
    """Word maps the mirrored bracket glyph to its logical character, Bullzip
    to its look; a new "(סריקה)" must be drawn with the same glyph the file
    uses for its own "(04.2026)"."""
    data = fixture_bytes(name)
    doc = pymupdf.open(stream=data, filetype="pdf")
    meta = doc.metadata
    model = textmodel.build(doc)
    assert textmodel.bracket_convention(model, f"{meta['creator']} {meta['producer']}") == convention
    plan = {"rules": [{"id": "r3", "type": "insert_line", "text": "לשימוש פנימי (סריקה) בלבד"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    op = res["ops"][0]
    _x0, y0, _x1, y1 = op["bbox"]
    new_left = _bracket_left_of(res["_output"], op["page"] - 1, y0, y1)
    label = next(s for s in model.pages[op["page"] - 1].segments if re.search(r"\d{2}\.\d{4}", s.text))
    old_left = _bracket_left_of(data, op["page"] - 1, label.baseline - 0.5, label.baseline + 0.5)
    assert new_left == old_left == (")" if convention == "logical" else "(")


class _Unordered:
    """bidiutil stand-in that draws text unreordered: a garbled write."""

    VISUAL = "visual"
    LOGICAL = "logical"

    @staticmethod
    def visual(text, convention="visual"):
        return text


def test_garbled_replacement_is_red(monkeypatch):
    """The QA re-reads each edited line in logical order against the plan,
    independently of what the editor meant to write."""
    from app.pdf import editor as ed

    monkeypatch.setattr(ed, "bidiutil", _Unordered)
    res = pdf_apply.apply(fixture_bytes("t972.pdf"), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "red"
    assert not next(c for c in res["qa"]["checks"] if c["id"] == "text_logical")["ok"]
    assert "check_text_logical" in res["qa"]["reason_codes"]


def test_garbled_new_line_is_red(monkeypatch):
    from app.pdf import insert as insert_mod

    monkeypatch.setattr(insert_mod, "bidiutil", _Unordered)
    plan = {"rules": [{"id": "r3", "type": "insert_line", "text": "ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"}]}
    res = pdf_apply.apply(fixture_bytes("t972.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "red"


def test_overlapping_rules_keep_the_longer_edit():
    plan = {"rules": [
        {"id": "a", "type": "rename_entity", "find": "ביטוח לאומי", "replace": "XYZ", "morphology": "none"},
        {"id": "b", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
         "morphology": "he_definite_np"},
    ]}
    res = pdf_apply.apply(fixture_bytes("t972.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert {o["rule_id"] for o in res["ops"]} == {"b"}
    assert any(s["reason_code"] == "overlaps_other_edit" and not s["requested"] for s in res["skipped"])
    assert "XYZ" not in text_of(res["_output"])


def test_condensed_text_stays_condensed_t68(monkeypatch):
    """A heading drawn with horizontal scaling (Tz 88): the replacement and the
    moved letters keep the scaling, and the QA measures glyph widths."""
    data = _corpus("t68.PDF")
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    from app.pdf import editor as ed

    monkeypatch.setattr(ed.PageEditor, "_hv", lambda self, ch: (1.0, 1.0))
    wide = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    fonts = next(c for c in wide["qa"]["checks"] if c["id"] == "fonts")
    assert not fonts["ok"] and "wide" in fonts["detail"]


def test_reason_codes_for_a_replacement_the_subset_cannot_draw():
    """A Latin letter the Bullzip subset lacks: the edit is refused with a
    stable code, and the grade carries it."""
    plan = copy.deepcopy(PLAN)
    plan["rules"][0]["replace"] = "הביטוח הלאומי Q"
    res = pdf_apply.apply(fixture_bytes("t8003.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow", res["qa"]
    failed = [s for s in res["skipped"] if s["requested"]]
    assert failed and {s["reason_code"] for s in failed} == {"font_missing_glyphs"}
    assert "font_missing_glyphs" in res["qa"]["reason_codes"]
    assert all("reason_code" in s for s in res["skipped"])


def test_two_fallback_subsets_on_one_page_keep_their_own_glyphs():
    """t100: the version label's digits and the new line both need the
    fallback font on the footer page; each subset gets its own resource."""
    res = pdf_apply.apply(fixture_bytes("t100.pdf"), DEMO_PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    doc = pymupdf.open(stream=res["_output"], filetype="pdf")
    names = [f[4] for p in doc for f in p.get_fonts(full=True) if f[4].startswith("FyLibSans")]
    assert len(names) == len(set(names)) >= 1


def test_partly_overlapping_rule_is_requested_not_silently_dropped():
    plan = {"rules": [
        {"id": "a", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי",
         "morphology": "he_definite_np"},
        {"id": "b", "type": "rename_entity", "find": "לאומי מינהל", "replace": "ארצי מינהל", "morphology": "none"},
    ]}
    res = pdf_apply.apply(fixture_bytes("t972.pdf"), plan, {}, {}, previews=False)
    dropped = [s for s in res["skipped"] if s["reason_code"] == "overlaps_other_edit"]
    assert dropped and all(s["requested"] and s["rule_id"] == "b" for s in dropped)
    assert res["qa"]["grade"] == "yellow" and "overlaps_other_edit" in res["qa"]["reason_codes"]


def test_fallback_font_positions_use_the_declared_widths():
    """MuPDF writes the subset's /W widths truncated to whole units; glyphs
    are placed with those, so a long new line does not drift."""
    from app.pdf import fallback, surgery

    doc = pymupdf.open()
    page = doc.new_page()
    info = fallback.embed(doc, page, set("ניתן לפנות אלינו גם בוואטסאפ: 050-0000000"))
    declared = surgery.load_metrics(doc, info.xref).widths
    assert all(info.widths[g] == declared[g] for g in info.from_unicode.values())


def test_long_fallback_line_is_green_t612():
    res = pdf_apply.apply(_corpus("t612.pdf"), DEMO_PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert any(o["type"] == "insert_line" for o in res["ops"])


def test_what_the_file_itself_needs_said():
    """A page that is only an image (nothing searched there), a file MuPDF had
    to repair, and an original that restricted printing or changes, which the
    edited copy no longer does: each said as a note, never as a failure."""
    import subprocess
    import tempfile

    src = fixture_bytes("t972.pdf")
    doc = pymupdf.open(stream=src, filetype="pdf")
    scan = pymupdf.open()
    page = scan.new_page(width=doc[0].rect.width, height=doc[0].rect.height)
    page.insert_image(page.rect, pixmap=doc[0].get_pixmap(dpi=72))
    res = pdf_apply.apply(scan.tobytes(), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "unchanged" and res["qa"]["note_codes"] == ["scanned_pages"]
    damaged = src[: int(len(src) * 0.55)]
    res = pdf_apply.apply(damaged, PLAN, {}, {}, previews=False)
    assert "repaired_file" in res["qa"]["note_codes"]
    with tempfile.TemporaryDirectory() as tmp:
        open(f"{tmp}/in.pdf", "wb").write(src)
        subprocess.run(["qpdf", "--encrypt", "", "owner", "256", "--print=none", "--modify=none", "--",
                        f"{tmp}/in.pdf", f"{tmp}/out.pdf"], check=True)
        restricted = open(f"{tmp}/out.pdf", "rb").read()
    res = pdf_apply.apply(restricted, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green" and res["qa"]["note_codes"] == ["restrictions_dropped"]
    res = pdf_apply.apply(src, PLAN, {}, {}, previews=False)
    assert res["qa"]["note_codes"] == []


def test_too_many_pages_says_how_many():
    from app.errors import EngineError
    from app.pdf.inspect import open_pdf

    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    big = pymupdf.open()
    for _ in range(81):
        big.insert_pdf(doc)
    with pytest.raises(EngineError) as err:
        open_pdf(big.tobytes())
    assert err.value.status == 413 and err.value.message_he == "בקובץ יש 81 עמודים, ואפשר לעבד עד 80"


def test_a_form_field_holding_the_old_name_is_left_for_a_person():
    """A filled-in AcroForm field with the old name: never rewritten (MuPDF
    would redraw it in a font without Hebrew), so the form is yellow with the
    reason, not green with the name still showing."""
    doc = pymupdf.open(stream=fixture_bytes("t972.pdf"), filetype="pdf")
    w = pymupdf.Widget()
    w.field_type, w.field_name, w.rect = pymupdf.PDF_WIDGET_TYPE_TEXT, "org", pymupdf.Rect(60, 700, 300, 720)
    w.field_value = "המוסד לביטוח לאומי"
    doc[0].add_widget(w)
    res = pdf_apply.apply(doc.tobytes(), PLAN, {}, {}, previews=False)
    field = [s for s in res["skipped"] if s["occurrence_id"].startswith("r1-field-")]
    assert len(field) == 1 and field[0]["reason_code"] == "name_unedited" and field[0]["requested"]
    assert field[0]["unedited"] == "form_field" and field[0]["reason_he"].endswith("לא הוחלף – לבדיקה ידנית")
    assert res["qa"]["grade"] == "yellow" and pdf_apply.FIELD_REASON_HE in res["qa"]["reasons_he"]
    out = pymupdf.open(stream=res["_output"], filetype="pdf")
    assert [x.field_value for x in out[0].widgets()] == ["המוסד לביטוח לאומי"]
    page = doc[0]
    widget = page.first_widget
    widget.field_value = "שם הפונה"
    widget.update()
    res = pdf_apply.apply(doc.tobytes(), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green" and not any("field" in s["occurrence_id"] for s in res["skipped"])


def test_a_heading_an_emblem_is_drawn_over_keeps_the_new_name_in_sight_t3506(monkeypatch):
    """t3506 draws its emblem over the first word of the heading beside it:
    the reader sees «לביטוח לאומי». The new name used to end at the old right
    edge, under the new emblem («וח הלאומי» showed), and graded green. It now
    ends where the visible text ended, and the QA flags a name a picture
    would bury."""
    from app.pdf import editor as ed
    from app.pdf.visibility import Coverage

    data = _corpus("t3506.pdf")
    res = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green"
    page = pymupdf.open(stream=res["_output"], filetype="pdf")[0]
    cover = Coverage(page)
    chars, _ = textmodel.extract_chars(page)
    heading = [c for c in chars if c.c.strip() and 50 <= c.origin[1] <= 67 and c.x0 > 400]
    assert "".join(c.c for c in heading if not cover.hidden(c)) == "הביטוחהלאומי"  # all of it in sight
    monkeypatch.setattr(ed.PageEditor, "_visible_right", lambda self, old: None)
    monkeypatch.setattr(ed.PageEditor, "_check_unburied", lambda self, *a: None)
    buried = pdf_apply.apply(data, PLAN, {}, {}, previews=False)
    assert buried["qa"]["grade"] != "green"
    assert "check_visibility" in buried["qa"]["reason_codes"]


def test_an_unrelated_arabic_rule_keeps_the_arabic_name_flagged():
    """Any Arabic rule in the plan used to hide every «مؤسسة التأمين الوطني»
    flag (and the residual check with it), even one renaming another phrase:
    the old Arabic name stayed unreported and green. Only the occurrences an
    Arabic rule matched are now taken as handled."""
    data = _corpus("t95305.pdf")
    flags = lambda plan: sorted(x["occurrence_id"] for x in pdf_apply.match(data, plan)["matches"]  # noqa: E731
                                if x["kind"] == "arabic_name")
    base = flags(PLAN)
    assert base
    unrelated = copy.deepcopy(PLAN)
    unrelated["rules"].append({"id": "r9", "type": "rename_entity", "language": "ar", "find": "النموذج",
                               "replace": "الاستمارة", "morphology": "ar_proclitics", "legal_contexts": "replace"})
    assert flags(unrelated) == base
    btl_row = copy.deepcopy(PLAN)
    btl_row["rules"].append({"id": "r1ar", "type": "rename_entity", "language": "ar", "find": "مؤسسة التأمين الوطني",
                             "replace": "التأمين الوطني", "morphology": "ar_proclitics", "legal_contexts": "replace"})
    assert flags(btl_row) == []


def _phone_plan(new: str) -> dict:
    return {"rules": [{"id": "r1", "type": "replace_text", "pairs": [{"find": "04-8812345", "replace": new}],
                       "morphology": "none", "whole_word": True, "digits_flexible": True, "exceptions": []}]}


def _arabic_line_skips(res) -> list[dict]:
    return [s for s in res["skipped"] if s.get("reason_code") == "arabic_review_only"]


def test_a_number_on_an_arabic_line_is_swapped_in_place():
    """The demo's phone number on an Arabic line (T90300 p2, «…لهاتف رقم 6050*
    أو 04-8812345، أو…») was always left for a person. A number for one of
    the same digits, drawn in the run's own font, as wide as the old one
    (within 0.3 pt) with nothing else on the line moving, is now made, and
    read back in place by both extractors: green."""
    data = _corpus("T90300.pdf")
    res = pdf_apply.apply(data, _phone_plan("08-6060606"), {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert not _arabic_line_skips(res)
    arabic_line = [o for o in res["ops"] if o["page"] == 2 and 360 < o["bbox"][1] < 370]
    assert len(arabic_line) == 1 and arabic_line[0]["method"] == "embedded_font"
    page = pymupdf.open(stream=res["_output"], filetype="pdf")[1]
    assert "08-6060606" in page.get_text("text", clip=pymupdf.Rect(arabic_line[0]["bbox"]) + (-2, -2, 2, 2))


def test_a_number_its_spacing_makes_a_little_narrower_is_still_made():
    """t95024: the old number is drawn 0.32 pt wider than the new one sets
    (its own spacing): within 0.5 pt, so it is made, green; nothing moves."""
    res = pdf_apply.apply(_corpus("t95024.pdf"), _phone_plan("08-6060606"), {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert not _arabic_line_skips(res)


@pytest.mark.parametrize("new", ["08-60606060", "08.6060606", "٠٨-٦٠٦٠٦٠٦", "08-6060606 א"])
def test_any_other_change_on_an_arabic_line_stays_for_a_person(new):
    """A longer number (it would move the line), one 0.66 pt narrower (a
    period for the hyphen: past 0.5 pt), another digit script (Arabic-Indic
    for Western) or a number with a letter stays review-only."""
    res = pdf_apply.apply(_corpus("T90300.pdf"), _phone_plan(new), {}, {}, previews=False)
    assert [s["page"] for s in _arabic_line_skips(res)] == [2]
    assert not [o for o in res["ops"] if o["page"] == 2 and 360 < o["bbox"][1] < 370]


def test_a_number_the_runs_own_font_cannot_draw_stays_for_a_person():
    """t90230: the Arabic line's own subset lacks a digit of the new number;
    no other font draws it there (on a Hebrew line Liberation Sans does)."""
    res = pdf_apply.apply(_corpus("t90230.pdf"), _phone_plan("08-6060606"), {}, {}, previews=False)
    skips = _arabic_line_skips(res)
    assert skips and all("own font" in s["reason"] for s in skips) and res["qa"]["grade"] == "yellow"


def test_a_left_to_right_line_still_reports_its_number():
    res = pdf_apply.apply(_corpus("t7000.pdf"), _phone_plan("08-6060606"), {}, {}, previews=False)
    assert [s["reason_code"] for s in res["skipped"] if s.get("requested")] == ["ltr_line"]


def test_digits_swap():
    from app.pdf.apply import digits_swap

    assert digits_swap("04-8812345", "08-6060606") and digits_swap("*6050", "*2000")
    assert digits_swap("(02) 645-1111", "+972 2 645 1111")
    assert not digits_swap("04-8812345", "٠٨-٦٠٦٠٦٠٦") and not digits_swap("٠٤", "08")
    # Arabic-Indic for Arabic-Indic is left for review: no reader verifies those digits' drawing
    assert not digits_swap("٠٤-٨٨١٢٣٤٥", "٠٨-٦٠٦٠٦٠٦") and not digits_swap("۰۴", "۰۸")
    assert not digits_swap("04-8812345", "טל' 08") and not digits_swap("", "08") and not digits_swap("08", None)




def test_text_the_engine_cannot_read_is_never_left_silent():
    """T623 is a page set sideways with its text turned: the old name there was
    not read, and the form graded green with only its emblem swapped. T112
    draws its letters as shapes («המוסד לביטוח לאומי» beside the emblem):
    green the same way. The turned name, and each page of shapes, is now a
    requested skip (yellow, for a person)."""
    plan = {"rules": [PLAN["rules"][0], PLAN["rules"][1]]}
    res = pdf_apply.apply(_corpus("T623.pdf"), plan, {}, {}, previews=False)
    rotated = [s for s in res["skipped"] if s.get("unedited") == "rotated"]
    assert res["qa"]["grade"] == "yellow" and [s["page"] for s in rotated] == [1]
    assert rotated[0]["reason_code"] == "name_unedited" and rotated[0]["requested"]
    res = pdf_apply.apply(_corpus("T112.pdf"), plan, {}, {}, previews=False)
    outlined = [s for s in res["skipped"] if s.get("unedited") == "outlined"]
    assert res["qa"]["grade"] == "yellow" and {1, 2, 3, 5} <= {s["page"] for s in outlined}
    # a form whose text reads as text has neither
    res = pdf_apply.apply(fixture_bytes("t972.pdf"), plan, {}, {}, previews=False)
    assert not [s for s in res["skipped"] if s.get("unedited") in ("rotated", "outlined")]


def test_a_picture_effect_on_the_old_text_is_worth_a_look_t715():
    """Gallery review of 44a7a170b (P0, pre-existing): t715's address «לכבוד /
    המוסד לביטוח לאומי» has a grey drop shadow drawn as a soft-masked picture of
    the text. The rename replaced the text, the picture kept showing the old
    name's shadow, and every check graded the form green. A picture lying over
    an edited text, about its size, is now a caution: yellow, with an honest
    reason, the op marked."""
    path = corpus_file("t715.pdf")
    if path is None:
        pytest.skip("BTL corpus not available")
    res = pdf_apply.apply(path.read_bytes(), PLAN, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow", res["qa"]
    assert res["qa"]["reason_codes"] == ["text_picture_effect"], res["qa"]
    marked = [o for o in res["ops"] if o.get("caution") == "text_picture_effect"]
    assert len(marked) == 1 and marked[0]["page"] == 1 and marked[0]["after"] == "הביטוח הלאומי"
    assert pdf_apply.TEXT_EFFECT_HE in res["qa"]["reasons_he"]
    assert pdf_apply.TEXT_EFFECT_HE == "לטקסט שהוחלף יש צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה."  # two sentences, no en dash (HEBREW-CONVENTIONS)


def test_only_a_picture_about_the_texts_size_is_a_text_effect():
    """The rule's edges (review of 3de739ada..df0450ae5): a soft-masked
    picture over the edited text counts, measured against the edited LINE (a
    short number in a line under a line-wide shadow), for a replacement and a
    deletion alike; an opaque picture (a cell shade, a highlight), a picture
    beside the text, a page-size watermark and a replaced logo do not."""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    shadow = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 10), 1)  # with alpha: a soft mask
    shadow.clear_with(128)
    opaque = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 40, 10), 0)
    opaque.clear_with(200)

    def put(rect, pix, **kw):
        page.insert_image(pymupdf.Rect(*rect), pixmap=pix, keep_proportion=False, **kw)

    put((395, 98, 512, 122), shadow)  # a shadow under an edited text
    put((100, 300, 220, 320), shadow)  # beside the edited text
    put((240, 400, 500, 420), opaque)  # an opaque cell shade under an edited text
    put((420, 500, 470, 520), shadow)  # a logo the plan replaces
    put((150, 600, 450, 622), shadow)  # a line-wide shadow; the edit is a short number in that line
    put((0, 0, 595, 842), shadow, overlay=False)  # a page-size watermark
    doc = pymupdf.open(stream=doc.tobytes(), filetype="pdf")
    ops = [{"type": "replace_text", "page": 1, "bbox": [400, 100, 500, 118], "rule_id": "r1"},
           {"type": "replace_text", "page": 1, "bbox": [240, 300, 330, 318], "rule_id": "r1"},
           {"type": "replace_text", "page": 1, "bbox": [250, 401, 400, 419], "rule_id": "r1"},
           {"type": "replace_text", "page": 1, "bbox": [418, 500, 472, 520], "rule_id": "r1"},
           {"type": "delete_text", "page": 1, "bbox": [160, 602, 205, 620], "rule_id": "r2"},
           {"type": "insert_line", "page": 1, "bbox": [400, 100, 500, 118], "rule_id": "r3"}]
    lines = {0: [pymupdf.Rect(150, 601, 450, 621)]}
    cautions = pdf_apply.text_effect_pictures(doc, ops, {0: [pymupdf.Rect(420, 500, 470, 520)]}, lines)
    assert [c["bbox"] for c in cautions] == [[395.0, 98.0, 512.0, 122.0], [150.0, 600.0, 450.0, 622.0]]
    assert [bool(o.get("caution")) for o in ops] == [True, False, False, False, True, False]
    # said for what was done (review P3 of 11320a8e7): a deleted text was not «שהוחלף»; a version label was
    assert [c["reason_he"] for c in cautions] == [pdf_apply.TEXT_EFFECT_HE, pdf_apply.TEXT_EFFECT_DELETED_HE]
    assert pdf_apply.TEXT_EFFECT_DELETED_HE == "לטקסט שנמחק היה צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה."
    assert pdf_apply.grade_of([], [], cautions) == ("yellow", [pdf_apply.TEXT_EFFECT_HE, pdf_apply.TEXT_EFFECT_DELETED_HE])
    assert reasons_mod.grade_codes([], [], cautions) == ["text_picture_effect"]
    label = [{"type": "bump_version_label", "page": 1, "bbox": [400, 100, 500, 118], "rule_id": "r4"}]
    assert [c["reason_he"] for c in pdf_apply.text_effect_pictures(doc, label, {}, {})] == [pdf_apply.TEXT_EFFECT_HE]
    # without the line, the short number is about 7 times narrower than the shadow: not counted
    ops2 = [{"type": "delete_text", "page": 1, "bbox": [160, 602, 205, 620], "rule_id": "r2"}]
    assert not pdf_apply.text_effect_pictures(doc, ops2, {}, {})