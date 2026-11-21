"""Arabic matching (R4 #1a): the shared vectors (the API's question search
tests against the same file) and the morphology in search, match and apply."""

import json

import pytest

from app import arabic, jobs, morph
from conftest import FIXTURES

VECTORS = json.loads((FIXTURES / "arabic-vectors.json").read_text("utf-8"))


@pytest.mark.parametrize("case", VECTORS["fold"], ids=lambda c: c["in"])
def test_fold(case):
    assert arabic.fold_text(case["in"]) == case["out"]


@pytest.mark.parametrize("case", VECTORS["match"], ids=lambda c: f"{c['phrase']}|{c['text']}")
def test_match(case):
    got = [{"start": m.start, "end": m.end, "text": m.text, "conj": m.conj, "prep": m.prep,
            "fused_article": m.fused, "variant": arabic.inflect(m, case["phrase"]),
            "replacement": arabic.inflect(m, case["replace"])} for m in arabic.find(case["text"], case["phrase"])]
    assert got == case["matches"]
    for m in got:
        assert case["text"][m["start"]:m["end"]] == m["text"]  # the span is the source's own characters
    assert arabic.language_of(case["text"]) == case["language"]


def test_the_vectors_cover_the_cases():
    texts = {c["text"] for c in VECTORS["match"]}
    assert any(any("\ufe70" <= ch <= "\ufeff" for ch in t) for t in texts)  # presentation forms
    assert any("\u0651" in t for t in texts) and any("\u0640" in t for t in texts)  # shadda, tatweel
    assert any(m["fused_article"] for c in VECTORS["match"] for m in c["matches"])  # ل+ال -> لل
    assert {m["prep"] for c in VECTORS["match"] for m in c["matches"]} >= {"ب", "ل", "ك"}
    assert {m["conj"] for c in VECTORS["match"] for m in c["matches"]} >= {"و", "ف"}
    assert sum(1 for c in VECTORS["match"] if not c["matches"]) >= 5  # and what must not match


RULE = {"id": "ar", "type": "rename_entity", "find": "مؤسسة التأمين الوطني", "replace": "التأمين الوطني",
        "morphology": "ar_proclitics"}


def test_search_tells_the_languages_apart():
    text = "המוסד לביטוח לאומי\n\nلمؤسسة التأمين الوطني ومؤسسة التأمين الوطني"
    res = jobs.run("search", {"docs": [{"id": "d", "text": text}], "phrases": [
        {"phrase": "המוסד לביטוח לאומי", "morphology": "he_definite_np"},
        {"phrase": "مؤسسة التأمين الوطني", "morphology": "ar_proclitics"}], "variants_of": [], "max_contexts": 5})
    he, ar = res["phrases"]
    assert (he["language"], he["total"]) == ("he", 1) and (ar["language"], ar["total"]) == ("ar", 2)
    assert {v["normalized"] for v in ar["variants"]} == {"لمؤسسة التأمين الوطني", "ومؤسسة التأمين الوطني"}
    assert all(v["language"] == "ar" for v in ar["variants"]) and all(c["language"] == "ar" for c in ar["contexts"])


def test_an_arabic_rename_is_matched_and_reported_not_made():
    text = "تابع لمؤسسة التأمين الوطني في القدس"
    rule = morph.rule_from_plan(RULE)
    occs, _prot = morph.find_occurrences(text, rule)
    assert [(o.variant, o.replacement) for o in occs] == [("لمؤسسة التأمين الوطني", "للتأمين الوطني")]


def test_the_morphology_is_accepted_by_plans_and_concordance():
    res = jobs.run("concordance", {"docs": [{"id": "d", "text": "ﻣﺆﺳﺴﺔ ﺍﻟﺘﺄﻣﻴﻦ ﺍﻟﻮﻃﻨﻲ"}],
                                   "terms": [{"term": "مؤسسة التأمين الوطني", "morphology": "ar_proclitics"}],
                                   "max_contexts": 1})
    (term,) = res["terms"]
    assert term["total"] == 1 and term["variants"][0]["language"] == "ar"


def test_a_decomposed_hamza_before_the_name_keeps_the_offsets():
    """Text extracted with alef + U+0654 (or waw/ya + a hamza, alef + madda)
    as two characters: NFC made them one, so every position after them
    pointed one character early and the edit landed one off (still green:
    the checks used the same positions). Arabic is matched without NFC."""
    from app import morph

    rule = morph.rule_from_plan({"id": "a", "type": "rename_entity", "language": "ar",
                                 "find": "مؤسسة التأمين الوطني", "replace": "التأمين الوطني",
                                 "morphology": "ar_proclitics", "legal_contexts": "replace"})
    for lead in ("\u0627\u0654", "\u0648\u0654", "\u064a\u0654", "\u0627\u0653"):
        text = lead + "هلا بكم في مؤسسة التأمين الوطني."
        out, applied = morph.apply_to_text(text, rule)
        assert out == lead + "هلا بكم في التأمين الوطني.", [hex(ord(c)) for c in out]
        assert text[applied[0].start:applied[0].end] == "مؤسسة التأمين الوطني"
    # a decomposed hamza inside the name itself still matches; the kept word keeps the file's spelling
    text = "في مؤسسة التا\u0654مين الوطني."
    out, applied = morph.apply_to_text(text, rule)
    assert out == "في التا\u0654مين الوطني." and text[applied[0].start:applied[0].end] == "مؤسسة التا\u0654مين الوطني"
