"""Generic operations (replace_text, delete_text), concordance v2, forecast
and locate, on real BTL forms."""

import base64
import copy
import io
import zipfile

import pymupdf
import pytest
from docx import Document

from app import concordance, morph
from app import plan as plan_mod
from app.docx import apply as docx_apply
from app.docx import textmap
from app.docx.package import Package
from app.errors import EngineError
from app.pdf import apply as pdf_apply
from app.pdf import textmodel
from conftest import corpus_file, fixture_bytes


def finds(rule: dict, text: str):
    r = morph.rules_from_generic(rule)[0]
    return [(o.text, o.replacement) for o in morph.find_occurrences(text, r)[0]]


PHONE = {"id": "c2", "type": "replace_text", "pairs": [{"find": "04-8812345", "replace": "08-6060606"}],
         "digits_flexible": True}


# ------------------------------------------------------------------ matcher


@pytest.mark.parametrize("text", ["או04-8812345", "למספר\n04-8812345", "לטלפון \n04-8812345", "04 8812345",
                                  "(04)8812345", "04-881-2345"])
def test_phone_in_every_observed_layout(text):
    assert finds(PHONE, text) and finds(PHONE, text)[0][1] == "08-6060606"


def test_phone_shown_with_reversed_groups_is_replaced_the_same_way_round():
    assert finds(PHONE, "פקס - 8812345-04 ") == [("8812345-04", "6060606-08")]
    assert finds(PHONE, "8812345\n-\n04") == [("8812345\n-\n04", "6060606-08")]


def test_phone_never_inside_a_longer_number_and_star_number_untouched():
    assert finds(PHONE, "104-88123456") == []
    line = "למוקד *6050 או 04-8812345, או לפנות באמצעות אתר האינטרנט www.btl.gov.il"
    assert finds(PHONE, line) == [("04-8812345", "08-6060606")]


@pytest.mark.parametrize("text", ["למוקד *6050 או", "למוקד 6050* או", "למוקד 6050\n* או", "למוקד6050 או"])
def test_search_for_6050_finds_every_extraction(text):
    assert finds({"id": "q", "type": "replace_text", "find": "6050", "replace": "6050", "digits_flexible": True},
                 text)


def test_star_number_matches_with_its_star_on_either_side():
    rule = {"id": "s", "type": "replace_text", "find": "*6050", "replace": "*6060", "digits_flexible": True}
    for text in ("*6050", "6050*", "6050\n*"):
        assert finds(rule, text), text
    assert finds(rule, "*60500") == []


@pytest.mark.parametrize("text", ["לשלוח בדואר, בפקס או בתיבת השירות", "לשלוח בדואר ,בפקס או בתיבת השירות",
                                  "לשלוח בדואר,בפקס או בתיבת"])
def test_span_edit_whichever_side_the_comma_is_on(text):
    rule = {"id": "c3", "type": "replace_text", "find": "בדואר, בפקס או", "replace": "בדואר או"}
    assert [r for _t, r in finds(rule, text)] == ["בדואר או"]


def test_he_prefixes_keeps_the_prefix():
    rule = {"id": "p", "type": "replace_text", "find": "דואר רגיל", "replace": "דואר רשום", "morphology": "he_prefixes"}
    assert finds(rule, "ישלח בדואר רגיל לכתובת") == [("בדואר רגיל", "בדואר רשום")]
    assert finds(rule, "ובדואר רגיל") == [("ובדואר רגיל", "ובדואר רשום")]
    assert finds({**rule, "morphology": "none"}, "ישלח בדואר רגיל") == []


def test_normalization_quotes_geresh_maqaf_niqqud():
    rule = {"id": "q", "type": "replace_text", "find": "אני הח\"מ", "replace": "אני החתום/ה מטה"}
    for text in ("אני הח״מ", "אני הח\"מ", "אני הח”מ"):
        assert finds(rule, text), text
    rule = {"id": "g", "type": "replace_text", "find": "מס' זהות", "replace": "מספר זהות"}
    for text in ("מס׳ זהות", "מס' זהות", "מס’ זהות"):
        assert finds(rule, text), text
    assert finds({"id": "n", "type": "replace_text", "find": "שלום", "replace": "x"}, "שָׁלוֹם רב")


def test_whole_word_and_delete():
    rule = {"id": "w", "type": "replace_text", "find": "טופס", "replace": "בקשה"}
    assert finds(rule, "הטפסים וטופסי") == []
    assert len(finds({**rule, "whole_word": False}, "טופסי טופס")) == 2
    rule = {"id": "d", "type": "delete_text", "find": "פקס", "scope": "span", "morphology": "he_prefixes"}
    assert finds(rule, "או בפקס") == [("בפקס", "")]


def test_generic_rules_do_not_protect_the_law_names():
    rule = {"id": "l", "type": "replace_text", "find": "חוק הביטוח הלאומי", "replace": "החוק"}
    assert finds(rule, "לפי חוק הביטוח הלאומי")


def test_plan_validation():
    with pytest.raises(EngineError):
        plan_mod.parse({"rules": [{"id": "a", "type": "replace_text", "pairs": [{"find": "x"}]}]})
    with pytest.raises(EngineError):
        plan_mod.parse({"rules": [{"id": "a", "type": "delete_text", "find": "x", "scope": "page"}]})
    with pytest.raises(EngineError):
        plan_mod.parse({"rules": [{"id": "a", "type": "replace_text", "find": "x", "replace": "y",
                                   "morphology": "stemmed"}]})
    p = plan_mod.parse({"rules": [
        {"id": "a", "type": "replace_text", "pairs": [{"find": "x", "replace": "y"}, {"find": "z", "replace": "w"}]},
        {"id": "b", "type": "insert_text", "text": "שורה", "placement": "footer"},
        {"id": "c", "type": "replace_image", "asset": "studio_asset:new_logo"},
    ]})
    assert [r.find for r in p.renames] == ["x", "z"] and len(p.inserts) == 1 and len(p.logos) == 1


# ------------------------------------------------------------------ Word


def _docx(paragraphs, cell=None) -> bytes:
    doc = Document()
    for text in paragraphs:
        doc.add_paragraph(text)
    if cell:
        doc.add_table(rows=1, cols=1).cell(0, 0).text = cell
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _texts(data: bytes):
    return [p.text for p in textmap.map_document(Package(data)) if p.text.strip()]


def test_docx_replace_text_pairs_and_delete():
    data = _docx(["טלפון: 04-8812345", "יש לשלוח בדואר, בפקס או בתיבת השירות", "פקס: 04-8812346"],
                 cell="פקס הסניף")
    plan = {"rules": [PHONE, {"id": "c3", "type": "replace_text",
                              "pairs": [{"find": "בדואר, בפקס או", "replace": "בדואר או"}]}]}
    res = docx_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"])[:2] == ["טלפון: 08-6060606", "יש לשלוח בדואר או בתיבת השירות"]
    assert docx_apply.apply(res["_output"], plan, {}, {}, previews=False)["changed"] is False
    line = {"rules": [{"id": "d", "type": "delete_text", "find": "פקס", "scope": "line", "morphology": "he_prefixes"}]}
    res = docx_apply.apply(data, line, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"]) == ["טלפון: 04-8812345"]  # the cell is emptied, not removed
    methods = sorted(o["method"] for o in res["ops"])
    assert methods == ["empty_paragraph", "remove_paragraph", "remove_paragraph"]


def test_records_name_the_pair_that_matched():
    data = _docx(["טלפון: 04-8812345", "יש לשלוח בדואר, בפקס או בתיבת השירות", "פקס הסניף"])
    plan = {"rules": [
        {"id": "two", "type": "replace_text", "digits_flexible": True,
         "pairs": [{"find": "04-8812345", "replace": "08-6060606"}, {"find": "בתיבת השירות", "replace": "באתר"}]},
        {"id": "d", "type": "delete_text", "finds": ["אין כזה", "פקס הסניף"], "scope": "line"},
    ]}
    found = docx_apply.match(data, plan)["matches"]
    assert sorted((m["rule_id"], m["pair_index"], m["find"]) for m in found) == [
        ("d", 1, "פקס הסניף"), ("two", 0, "04-8812345"), ("two", 1, "בתיבת השירות")]
    assert [m["scope"] for m in found if m["rule_id"] == "d"] == ["line"]
    res = docx_apply.apply(data, plan, {}, {}, previews=False)
    assert sorted((o["rule_id"], o["pair_index"]) for o in res["ops"]) == [("d", 1), ("two", 0), ("two", 1)]
    kept = docx_apply.apply(data, plan, {m["occurrence_id"]: "keep" for m in found if m["pair_index"] == 1}, {},
                            previews=False)
    assert {(s["rule_id"], s["pair_index"]) for s in kept["skipped"]} == {("two", 1), ("d", 1)}
    pdf = fixture_bytes("T20.pdf")
    rule = {"id": "dr", "type": "replace_text", "morphology": "he_prefixes",
            "pairs": [{"find": "אין כזה", "replace": "x"}, {"find": "דואר רגיל", "replace": "דואר רשום"}]}
    pm = pdf_apply.match(pdf, {"rules": [rule]})["matches"]
    assert pm and {(m["pair_index"], m["find"]) for m in pm} == {(1, "דואר רגיל")}
    ops = pdf_apply.apply(pdf, {"rules": [rule]}, {}, {}, previews=False)["ops"]
    assert ops and {(o["pair_index"], o["find"]) for o in ops} == {(1, "דואר רגיל")}
    # Organisation renames and logos carry no pair fields.
    rename = {"id": "n", "type": "rename_entity", "find": "המוסד לביטוח לאומי", "replace": "הביטוח הלאומי"}
    named = pdf_apply.match(pdf, {"rules": [rename]})["matches"]
    assert named and all("pair_index" not in m for m in named)


def test_ambiguous_morphology_is_validated_and_mapped():
    with pytest.raises(EngineError):
        plan_mod.parse({"rules": [{"id": "a", "type": "replace_text", "find": "x", "replace": "y",
                                   "ambiguous": [{"pattern": "z", "morphology": "stemmed"}]}]})
    rule = plan_mod.parse({"rules": [{"id": "a", "type": "replace_text", "find": "דואר רגיל", "replace": "דואר רשום",
                                      "ambiguous": [{"pattern": "דואר", "morphology": "none"}]}]}).renames[0]
    amb = [pt for pt in rule.patterns() if pt.kind == "ambiguous"][0]
    assert amb.morphology == morph.LITERAL and not amb.regex.search("בדואר")


def test_docx_delete_span_leaves_no_double_space():
    data = _docx(["יש לשלוח בדואר או בפקס לסניף"])
    plan = {"rules": [{"id": "d", "type": "delete_text", "find": "או בפקס", "scope": "span"}]}
    res = docx_apply.apply(data, plan, {}, {}, previews=False)
    assert _texts(res["_output"]) == ["יש לשלוח בדואר לסניף"]
    assert res["ops"][0]["type"] == "delete_text" and res["ops"][0]["scope"] == "span"


def test_docx_arabic_paragraph_is_report_only():
    data = _docx(["هاتف 04-8812345", "טלפון 04-8812345"])
    res = docx_apply.apply(data, {"rules": [PHONE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow"
    assert any(s["reason_code"] == "arabic_review_only" and s["requested"] for s in res["skipped"])
    # The number left on the Arabic line is the stated reason, not a residual failure.
    assert res["qa"]["reason_codes"] == ["arabic_review_only"]


def test_residual_looks_past_what_a_decision_kept():
    data = _docx(["טלפון 04-8812345", "פקס 04-8812345"])
    found = docx_apply.match(data, {"rules": [PHONE]})["matches"]
    keep = {found[1]["occurrence_id"]: "keep"}
    res = docx_apply.apply(data, {"rules": [PHONE]}, keep, {}, previews=False)
    assert res["qa"]["grade"] == "green" and res["qa"]["reason_codes"] == [], res["qa"]
    assert _texts(res["_output"]) == ["טלפון 08-6060606", "פקס 04-8812345"]


# ------------------------------------------------------------------ PDF fixtures


def test_delete_the_fax_line_t90588():
    data = fixture_bytes("t90588.pdf")
    plan = {"rules": [{"id": "fx", "type": "delete_text", "find": "פקס", "scope": "line"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert [(o["type"], o["scope"]) for o in res["ops"]] == [("delete_text", "line")]
    before = textmodel.build(pymupdf.open(stream=data, filetype="pdf")).plain_text()
    text = textmodel.build(pymupdf.open(stream=res["_output"], filetype="pdf")).plain_text()
    assert "פקס" in before and "פקס" not in text
    assert text.count("5382417") == before.count("5382417") - 1  # the Arabic line keeps its number
    assert pdf_apply.apply(res["_output"], plan, {}, {}, previews=False)["changed"] is False


def test_he_prefixes_phrase_in_t20():
    data = fixture_bytes("T20.pdf")
    plan = {"rules": [{"id": "dr", "type": "replace_text", "pairs": [{"find": "דואר רגיל", "replace": "דואר רשום"}],
                       "morphology": "he_prefixes"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert {o["after"] for o in res["ops"]} == {"בדואר רשום"}
    text = textmodel.build(pymupdf.open(stream=res["_output"], filetype="pdf")).plain_text()
    assert "בדואר רשום" in text and "דואר רגיל" not in text
    # A phrase the form does not have changes nothing.
    none = {"rules": [{"id": "x", "type": "replace_text", "find": "דואר רשום", "replace": "דואר אלקטרוני",
                       "morphology": "he_prefixes"}]}
    assert pdf_apply.apply(data, none, {}, {}, previews=False)["qa"]["grade"] == "unchanged"


def test_phone_in_a_bilingual_form_t90588():
    """Hebrew lines change, and so does the number on the Arabic line («هاتف -
    02-6463244»): a number for a number of the same digits and width, drawn
    in place with nothing else moving (0.5.3.12; reported only before). The
    one on a left-to-right line is the stated reason: no residual failure."""
    plan = {"rules": [{"id": "ph", "type": "replace_text", "pairs": [{"find": "02-6463244", "replace": "02-6463245"}],
                       "digits_flexible": True}]}
    res = pdf_apply.apply(fixture_bytes("t90588.pdf"), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow"
    assert res["qa"]["reason_codes"] == ["ltr_line"], res["qa"]
    assert all(c["ok"] for c in res["qa"]["checks"])
    text = pymupdf.open(stream=res["_output"], filetype="pdf")[0].get_text()
    assert text.count("02-6463245") + text.count("6463245-02") == 2  # the Hebrew line's and the Arabic line's


# ------------------------------------------------------------------ concordance v2


def _inputs():
    return [{"id": "a", "text": "פקס: 04-8812345\n\nיש לשלוח בדואר רגיל או בפקס", "page_offsets": [0, 17]},
            {"id": "b", "text": "פקס 8812345-04 וטלפון\n\nלמוקד 6050* או בדואר אלקטרוני"},
            {"id": "c", "text": "מספר זהות ומס' זהות\n\nתעודת זהות"}]


def test_search_variants_ids_contexts_and_doc_counts():
    res = concordance.search(_inputs(), [{"phrase": "פקס", "morphology": "he_prefixes"},
                                         {"phrase": "04-8812345", "digits_flexible": True},
                                         {"phrase": "6050", "digits_flexible": True}])
    fax, phone, star = res["phrases"]
    assert fax["total"] == 3 and fax["doc_counts"] == {"a": 2, "b": 1}
    assert {v["surface"] for v in fax["variants"]} == {"פקס", "בפקס"}
    assert {v["surface"] for v in phone["variants"]} == {"04-8812345", "8812345-04"}
    assert star["total"] == 1
    ctx = fax["contexts"][0]
    assert ctx["doc_id"] == "a" and ctx["page"] == 1 and ctx["match"] == "פקס"
    again = concordance.search(_inputs(), [{"phrase": "פקס", "morphology": "he_prefixes"}])
    assert [v["id"] for v in again["phrases"][0]["variants"]] == [v["id"] for v in fax["variants"]]
    other = concordance.search(_inputs(), [{"phrase": "פקס", "morphology": "none"}])
    assert other["phrases"][0]["variants"][0]["id"] != fax["variants"][0]["id"] or \
        fax["variants"][0]["surface"] != "פקס"


def test_search_near_misses_and_variants_of():
    res = concordance.search(_inputs(), [{"phrase": "דואר רשום"}],
                             variants_of=[["מספר זהות", "מס' זהות", "ת.ז.", "תעודת זהות"]])
    assert res["phrases"][0]["total"] == 0
    assert {"בדואר רגיל", "בדואר אלקטרוני"} & {m["surface"] for m in res["phrases"][0]["near_misses"]}
    group = res["variants_of"][0]
    assert [v["docs"] for v in group["per_variant"]] == [1, 1, 0, 1]
    assert group["docs_with_2plus"] == 1 and group["doc_ids_with_2plus"] == ["c"]


def test_search_counts_match_what_apply_changes():
    """A count is the number of places a rule would change."""
    data = fixture_bytes("T20.pdf")
    from app.pdf import inspect as pdf_inspect

    ins = pdf_inspect.inspect(data)
    spec = {"phrase": "דואר רגיל", "morphology": "he_prefixes"}
    res = concordance.search([{"id": "t20", "text": ins["text"], "page_offsets": ins["page_offsets"]}], [spec])
    plan = {"rules": [{"id": "dr", "type": "replace_text", "pairs": [{"find": "דואר רגיל", "replace": "דואר רשום"}],
                       "morphology": "he_prefixes"}]}
    applied = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["phrases"][0]["total"] == len(applied["ops"]) > 0


# ------------------------------------------------------------------ HTTP: forecast, locate, dry run


def test_forecast_locate_and_dry_run(client):
    t90588 = base64.b64encode(fixture_bytes("t90588.pdf")).decode()
    t972 = base64.b64encode(fixture_bytes("t972.pdf")).decode()
    plan = {"rules": [{"id": "fx", "type": "delete_text", "find": "פקס", "scope": "line"}]}
    r = client.post("/v1/forecast", json={"plan": plan, "inputs": [
        {"id": "a", "input_b64": t90588, "filename": "t90588.pdf"},
        {"id": "b", "input_b64": t972, "filename": "t972.pdf"}]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"] == {"green": 1, "yellow": 0, "red": 0, "unchanged": 1, "error": 0}
    assert "output_b64" not in str(body)
    r = client.post("/v1/apply", json={"input_b64": t90588, "filename": "t90588.pdf", "plan": plan, "dry_run": True})
    assert r.json()["dry_run"] is True and "output_b64" not in r.json() and r.json()["qa"]["grade"] == "green"
    r = client.post("/v1/locate", json={"input_b64": t90588, "filename": "t90588.pdf",
                                        "phrases": [{"phrase": "02-6463244", "digits_flexible": True}]})
    hits = r.json()["hits"]
    assert hits and all(h["page"] == 1 and len(h["rects"][0]) == 4 for h in hits)
    r = client.post("/v1/concordance", json={"inputs": [{"id": "x", "text": "בפקס או בפקס"}],
                                             "phrases": [{"phrase": "פקס", "morphology": "he_prefixes"}]})
    assert r.json()["phrases"][0]["total"] == 2
    r = client.post("/v1/concordance", json={"inputs": [{"id": "x", "text": "המוסד לביטוח לאומי"}],
                                             "terms": ["המוסד לביטוח לאומי"]})
    assert r.json()["terms"][0]["total"] == 1  # v1 unchanged


# ------------------------------------------------------------------ the corpus (engine test subset)


def _corpus(name):
    path = corpus_file(name)
    if path is None:
        pytest.skip("BTL corpus not available")
    return path.read_bytes()


def _text(data: bytes) -> str:
    return textmodel.build(pymupdf.open(stream=data, filetype="pdf")).plain_text()


@pytest.mark.parametrize("name", ["T1500.pdf", "T200.pdf", "T2600.pdf"])
def test_c2_call_center_number_changes_and_6050_stays(name):
    data = _corpus(name)
    res = pdf_apply.apply(data, {"rules": [PHONE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    out = _text(res["_output"])
    assert "8812345" not in out and "6060606" in out
    assert _text(data).count("6050") == out.count("6050") > 0
    assert pdf_apply.apply(res["_output"], {"rules": [PHONE]}, {}, {}, previews=False)["changed"] is False


@pytest.mark.parametrize("name", ["T1500.pdf", "T2600.pdf"])
def test_c3_remove_fax_from_the_sending_instruction(name):
    plan = {"rules": [{"id": "c3", "type": "replace_text", "pairs": [{"find": "בדואר, בפקס או", "replace": "בדואר או"}]}]}
    data = _corpus(name)
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    out = " ".join(_text(res["_output"]).split())
    assert "בפקס או בתיבת" not in out and "בדואר או בתיבת" in out


def test_c5_longer_wording_is_forecast_as_no_room(client):
    """A longer replacement that cannot fit is a 'needs a person' forecast,
    before anyone runs it."""
    names = ["T1500.pdf", "T200.pdf", "T2600.pdf"]
    inputs = [{"id": n, "input_b64": base64.b64encode(_corpus(n)).decode(), "filename": n} for n in names]
    plan = {"rules": [{"id": "c5", "type": "replace_text",
                       "pairs": [{"find": "אני הח\"מ", "replace": "אני החתום/ה מטה"}]}]}
    body = client.post("/v1/forecast", json={"plan": plan, "inputs": inputs}).json()
    assert sum(body["summary"].values()) == 3
    for r in body["results"]:
        assert r["grade"] in ("green", "yellow", "red", "unchanged")
        if r["grade"] in ("yellow", "red"):
            assert set(r["reason_codes"]) & {"no_room", "font_missing_glyphs", "check_overlap"}


# ------------------------------------------------------------------ review fixes (0.5.0)


def _pdf(lines, after=None, clip=None) -> bytes:
    """Right-aligned Hebrew lines in Liberation Sans; `after(page)` draws over
    them; `clip` wraps every text object in a clipping rectangle."""
    from bidi.algorithm import get_display

    from app.pdf.fallback import font_path

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_font(fontname="F1", fontfile=font_path())
    font = pymupdf.Font(fontfile=font_path())
    for x1, y, text, size in lines:
        vis = get_display(text, base_dir="R")
        page.insert_text((x1 - font.text_length(vis, size), y), vis, fontname="F1", fontsize=size)
    if clip is not None:
        xref = page.get_contents()[-1]
        body = doc.xref_stream(xref)
        x0, y0, x1, y1 = clip
        h = page.rect.height
        body = body.replace(b"BT", f"q {x0} {h - y1} {x1 - x0} {y1 - y0} re W n BT".encode(), 1)
        body = body.replace(b"ET", b"ET Q", 1)
        doc.update_stream(xref, body)
    if after is not None:
        after(page)
    return doc.tobytes()


def test_a_hidden_line_that_grows_out_of_its_cover_is_red():
    """Under a white box, a longer replacement must stay wholly hidden."""
    def cover(page):
        page.draw_rect(pymupdf.Rect(420, 780, 566, 795), color=None, fill=(1, 1, 1))

    data = _pdf([(560, 790, "קוד טופס ישן", 10), (560, 400, "גוף הטופס", 11)], after=cover)
    # Letters the file's subset has, so the font is not what stops it.
    plan = {"rules": [{"id": "r", "type": "replace_text", "find": "ישן", "replace": "פסוק דיוק סוף פסוק דיוק סוף"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] in ("red", "yellow"), res["qa"]
    assert {"check_visibility", "no_room"} & set(res["qa"]["reason_codes"])


def test_a_hollow_frame_does_not_hide_text():
    from app.pdf.visibility import Coverage

    def frame(page):
        shape = page.new_shape()
        shape.draw_rect(pymupdf.Rect(300, 770, 566, 800))
        shape.draw_rect(pymupdf.Rect(305, 775, 561, 795))
        shape.finish(fill=(0, 0, 0), color=None, even_odd=True)
        shape.commit()

    data = _pdf([(560, 790, "טקסט גלוי", 10)], after=frame)
    doc = pymupdf.open(stream=data, filetype="pdf")
    chars, _ = textmodel.extract_chars(doc[0])
    cover = Coverage(doc[0])
    assert chars and not any(cover.hidden(c) for c in chars)


def test_growth_stays_inside_the_text_clip():
    """The new glyphs are drawn under the original clip: a replacement that
    would grow past it is refused (no_room), never clipped away."""
    data = _pdf([(560, 790, "שם קצר", 10)], clip=(500, 770, 566, 800))
    plan = {"rules": [{"id": "r", "type": "replace_text", "find": "שם", "replace": "קצר שם קצר שם"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] in ("red", "yellow")
    assert "no_room" in res["qa"]["reason_codes"]


def test_replacement_containing_the_find_is_done_once():
    data = _docx(["שלחו בדואר או בדואר רשום"])
    plan = {"rules": [{"id": "a", "type": "replace_text", "find": "דואר", "replace": "דואר רשום",
                       "morphology": "he_prefixes"}]}
    res = docx_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"]) == ["שלחו בדואר רשום או בדואר רשום"]
    assert docx_apply.apply(res["_output"], plan, {}, {}, previews=False)["changed"] is False
    assert finds({"id": "b", "type": "replace_text", "find": "6050", "replace": "*6050", "digits_flexible": True},
                 "למוקד 6050 או *6050 או 6050*") == [("6050", "*6050")]


def test_docx_line_delete_keeps_a_section_break():
    from docx.enum.section import WD_ORIENT, WD_SECTION

    doc = Document()
    doc.add_paragraph("לפני")
    doc.add_paragraph("פקס: 04-8812346")
    section = doc.add_section(WD_SECTION.NEW_PAGE)
    section.orientation = WD_ORIENT.LANDSCAPE
    doc.add_paragraph("אחרי")
    buf = io.BytesIO()
    doc.save(buf)
    plan = {"rules": [{"id": "d", "type": "delete_text", "find": "פקס", "scope": "line"}]}
    res = docx_apply.apply(buf.getvalue(), plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    out = Document(io.BytesIO(res["_output"]))
    assert len(out.sections) == 2 and out.sections[0].orientation != out.sections[1].orientation


def test_maqaf_and_standalone_punctuation_match_their_own_text():
    assert finds({"id": "m", "type": "replace_text", "find": "בית־ספר", "replace": "x"}, "בית־ספר")
    assert finds({"id": "m", "type": "replace_text", "find": "בית־ספר", "replace": "x"}, "בית-ספר")
    assert finds({"id": "p", "type": "replace_text", "find": "בדואר , בפקס", "replace": "x"}, "בדואר , בפקס")


def test_unknown_morphology_is_a_400(client):
    r = client.post("/v1/concordance", json={"inputs": [{"id": "x", "text": "פקס"}],
                                             "phrases": [{"phrase": "פקס", "morphology": "he_prefix"}]})
    assert r.status_code == 400


def test_pdf_span_delete_op_has_scope():
    data = fixture_bytes("T20.pdf")
    plan = {"rules": [{"id": "d", "type": "delete_text", "find": "בדואר רגיל", "scope": "span"}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["ops"] and all(o["type"] == "delete_text" and o["scope"] == "span" for o in res["ops"])


def test_text_drawn_twice_on_the_same_spot_is_edited_in_both_copies():
    """T5904/t208: a table header overprinted for a bold look (two text
    objects at the very same position). Each copy gets its own glyphs, so
    both are removed and redrawn; before, one copy stayed under the new text."""
    line = [(560, 790, "מס' זהות / דרכון", 9)]
    body = [(560, 400, "שורה ארוכה של גוף הטופס שמתפרשת לאורך כל רוחב העמוד הזה ועוד קצת", 11)]
    data = _pdf(body + line + line)
    plan = {"rules": [{"id": "c4", "type": "replace_text", "pairs": [{"find": "זהות", "replace": "זהות זהות"}]}]}
    res = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    text = " ".join(_text(res["_output"]).split())
    assert text.endswith("מס' זהות זהות / דרכון") and text.count("דרכון") == 1


# ------------------------------------------------------------------ a head that starts with ו (#4)

TENDERS_RULE = {"id": "v", "type": "rename_entity", "find": "ועדת מכרזים", "replace": "ועדת רכש",
                "morphology": "he_definite_np"}


def test_a_doubled_vav_is_renamed_in_word():
    """B's real Word file #15: «ועדת מכרזים» written «בוועדת» was missed."""
    data = _docx(["הבקשה תידון בוועדת מכרזים של הסניף", "יש להעביר לועדת מכרזים את המסמכים"])
    res = docx_apply.apply(data, {"rules": [TENDERS_RULE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"]) == ["הבקשה תידון בוועדת רכש של הסניף", "יש להעביר לועדת רכש את המסמכים"]


def test_a_doubled_vav_is_renamed_in_a_pdf_and_left_nowhere():
    lines = [(560, 400, "הבקשה תידון בוועדת מכרזים של הסניף", 11),
             (560, 300, "יש להעביר לועדת מכרזים את כל המסמכים הנדרשים בזמן", 11)]
    res = pdf_apply.apply(_pdf(lines), {"rules": [TENDERS_RULE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert sorted(o["after"] for o in res["ops"]) == ["בוועדת רכש", "לועדת רכש"]
    text = " ".join(_text(res["_output"]).split())
    assert "מכרזים" not in text and "בוועדת רכש" in text and "לועדת רכש" in text


# ------------------------------------------------------------------ the replacement's definiteness (post-demo)

CONSTRUCT_RULE = {"id": "m", "type": "rename_entity", "find": "המרכז לשירותי תושבים", "replace": "מוקד העירייה",
                  "morphology": "he_definite_np"}


def _old_inflect(vav, sh, prep, replace, morphology=morph.DEFINITE, double=None):
    """inflect() as it was before the fix: a replacement without an article
    on its head got the matched prefixes glued on as written."""
    vav, sh, prep = vav or "", sh or "", prep or ""
    lead = vav + sh
    has_article, bare = morph.split_article(replace)
    replace = morph.canonical(replace)
    if morphology == morph.LITERAL or not has_article:
        return morph.Inflection(lead + prep + replace, True)
    return morph.Inflection(lead + (prep[:-1] if prep in ("ה", "מה") else prep[:1]) +
                            (replace if prep in ("ה", "מה") else bare), morphology == morph.DEFINITE)


def test_a_construct_state_rename_in_word():
    data = _docx(["פנו אל המרכז לשירותי תושבים", "נציג מהמרכז לשירותי תושבים יחזור אליכם"])
    res = docx_apply.apply(data, {"rules": [CONSTRUCT_RULE]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"]) == ["פנו אל מוקד העירייה", "נציג ממוקד העירייה יחזור אליכם"]


def test_wrong_hebrew_from_inflect_is_never_written_or_green(monkeypatch):
    """The grammar check does not take inflect()'s word for it: with the
    old inflect() put back, its "המוקד העירייה" is refused - a requested skip
    (grammar_unverified), the text left as it was, the grade yellow."""
    monkeypatch.setattr(morph, "inflect", _old_inflect)
    occs, _ = morph.find_occurrences("נציג מהמרכז לשירותי תושבים", morph.rule_from_plan(CONSTRUCT_RULE))
    assert occs[0].replacement == "מהמוקד העירייה" and occs[0].grammar
    data = _docx(["פנו אל המרכז לשירותי תושבים", "נציג מהמרכז לשירותי תושבים יחזור אליכם"])
    alone = docx_apply.apply(data, {"rules": [CONSTRUCT_RULE]}, {}, {}, previews=False)
    assert alone["qa"]["grade"] == "red" and "_output" not in alone  # asked for, nothing written
    other = {"id": "x", "type": "replace_text", "pairs": [{"find": "יחזור", "replace": "יחזרו"}]}
    res = docx_apply.apply(data, {"rules": [CONSTRUCT_RULE, other]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "yellow" and res["qa"]["reason_codes"] == ["grammar_unverified"], res["qa"]
    assert _texts(res["_output"]) == ["פנו אל המרכז לשירותי תושבים", "נציג מהמרכז לשירותי תושבים יחזרו אליכם"]
    assert all(s["requested"] for s in res["skipped"] if s["reason_code"] == "grammar_unverified")
    match = docx_apply.match(data, {"rules": [CONSTRUCT_RULE]})["matches"]
    assert match and all(m.get("grammar") for m in match)


def test_wrong_hebrew_from_inflect_is_never_drawn_in_a_pdf(monkeypatch):
    lines = [(560, 400, "נציג מהמרכז לשירותי תושבים יחזור", 11),
             (560, 300, "מוקד עירוני קודם לכל הפניות של העירייה והתושבים בכל השעות", 11)]
    data = _pdf(lines)
    plan = {"rules": [CONSTRUCT_RULE]}
    good = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert good["qa"]["grade"] == "green", good["qa"]
    assert [o["after"] for o in good["ops"]] == ["ממוקד העירייה"]
    monkeypatch.setattr(morph, "inflect", _old_inflect)
    bad = pdf_apply.apply(data, plan, {}, {}, previews=False)
    assert bad["qa"]["grade"] == "red" and bad["qa"]["reason_codes"] == ["grammar_unverified"], bad["qa"]
    assert not bad["ops"] and "_output" not in bad
    other = {"id": "x", "type": "replace_text", "pairs": [{"find": "יחזור", "replace": "יחזרו"}]}
    mixed = pdf_apply.apply(data, {"rules": [CONSTRUCT_RULE, other]}, {}, {}, previews=False)
    assert mixed["qa"]["grade"] == "yellow" and mixed["qa"]["reason_codes"] == ["grammar_unverified"], mixed["qa"]
    assert [o["after"] for o in mixed["ops"]] == ["יחזרו"]


def test_a_word_rename_that_extends_the_name_is_green_and_idempotent():
    """B's real Word #09: «משרד הבריאות» -> «משרד הבריאות והרווחה» was yellow
    (the old name "left" inside the new one) and renamed again on a re-run."""
    rule = {"id": "r", "type": "rename_entity", "find": "משרד הבריאות", "replace": "משרד הבריאות והרווחה"}
    data = _docx(["יש לפנות למשרד הבריאות בכתב", "משרד הבריאות"])
    res = docx_apply.apply(data, {"rules": [rule]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]
    assert _texts(res["_output"]) == ["יש לפנות למשרד הבריאות והרווחה בכתב", "משרד הבריאות והרווחה"]
    again = docx_apply.apply(res["_output"], {"rules": [rule]}, {}, {}, previews=False)
    assert again["changed"] is False and again["ops"] == []


def test_a_pdf_rename_that_extends_the_name_is_green_and_idempotent():
    rule = {"id": "r", "type": "rename_entity", "find": "משרד הבריאות", "replace": "משרד הבריאות והרווחה"}
    data = _pdf([(560, 400, "יש לפנות למשרד הבריאות בכתב", 11),
                 (560, 300, "גוף הטופס בשורה ארוכה מאוד מאוד מאוד מאוד מאוד מאוד מאוד מאוד", 11)])
    res = pdf_apply.apply(data, {"rules": [rule]}, {}, {}, previews=False)
    assert res["qa"]["grade"] == "green", res["qa"]  # no residual: the old name inside the new one is not left over
    assert [o["after"] for o in res["ops"]] == ["למשרד הבריאות והרווחה"]
    text = " ".join(_text(res["_output"]).split())
    assert "והרווחה והרווחה" not in text and "למשרד הבריאות והרווחה" in text
    again = pdf_apply.apply(res["_output"], {"rules": [rule]}, {}, {}, previews=False)
    assert again["ops"] == [] and again["qa"]["grade"] == "unchanged", again["qa"]
