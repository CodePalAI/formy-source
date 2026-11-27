"""Hebrew morphology: every prefix variant seen in the BTL corpus, plus the
known bugs of the first spike."""

import pytest

from app import morph
from app.morph import RenameRule, apply_to_text, find_occurrences, inflect, occurrence_id

RULE = RenameRule(
    id="r1",
    find="המוסד לביטוח לאומי",
    replace="הביטוח הלאומי",
    extra_variants=["המוסד לביטוח הלאומי", "מוסד ביטוח לאומי"],
    exceptions=["דמי ביטוח לאומי"],
    ambiguous=[
        {"pattern": "המוסד", "morphology": "he_definite_np", "proposed_replace": "הביטוח הלאומי"},
        {"pattern": "ביטוח לאומי", "morphology": "he_bare_np", "proposed_replace": "הביטוח הלאומי"},
    ],
)


def rename(text: str, rule: RenameRule = RULE, decisions=None) -> str:
    return apply_to_text(text, rule, decisions)[0]


@pytest.mark.parametrize(
    "source, expected",
    [
        ("המוסד לביטוח לאומי", "הביטוח הלאומי"),
        ("למוסד לביטוח לאומי", "לביטוח הלאומי"),
        ("מהמוסד לביטוח לאומי", "מהביטוח הלאומי"),
        ("במוסד לביטוח לאומי", "בביטוח הלאומי"),
        ("שהמוסד לביטוח לאומי", "שהביטוח הלאומי"),
        ("והמוסד לביטוח לאומי", "והביטוח הלאומי"),
        ("כמוסד לביטוח לאומי", "כביטוח הלאומי"),
        ("כשהמוסד לביטוח לאומי", "כשהביטוח הלאומי"),
        ("ולמוסד לביטוח לאומי", "ולביטוח הלאומי"),
        ("שבמוסד לביטוח לאומי", "שבביטוח הלאומי"),
        ("ושהמוסד לביטוח לאומי", "ושהביטוח הלאומי"),
        ("ומהמוסד לביטוח לאומי", "ומהביטוח הלאומי"),
    ],
)
def test_definite_prefix_chains(source, expected):
    assert rename(f"פנייה {source} היום") == f"פנייה {expected} היום"


@pytest.mark.parametrize("source, expected", [
    ("להמוסד לביטוח לאומי", "לביטוח הלאומי"),  # spike bug: produced "להביטוח הלאומי"
    ("בהמוסד לביטוח לאומי", "בביטוח הלאומי"),
    ("כהמוסד לביטוח לאומי", "כביטוח הלאומי"),
])
def test_redundant_article_after_preposition_is_dropped(source, expected):
    out = rename(source)
    assert out == expected
    assert "להביטוח" not in out and "בהביטוח" not in out


def test_partial_new_name_variant():
    assert rename("פנה אל המוסד לביטוח הלאומי בכתב") == "פנה אל הביטוח הלאומי בכתב"
    assert rename("שלח למוסד לביטוח הלאומי") == "שלח לביטוח הלאומי"


def test_typo_variant_without_lamed():
    assert rename("יש לפנות למוסד ביטוח לאומי") == "יש לפנות לביטוח הלאומי"


def test_defective_spelling_bituach():
    assert rename("המוסד לבטוח לאומי") == "הביטוח הלאומי"


def test_bare_head_needs_decision_and_is_kept_by_default():
    text = "מוסד לביטוח לאומי"
    occs, _ = find_occurrences(text, RULE)
    assert len(occs) == 1 and occs[0].needs_decision
    assert occs[0].replacement == "הביטוח הלאומי"
    assert rename(text) == text
    oid = occurrence_id("r1", "", occs[0].start, occs[0].text)
    assert rename(text, decisions={oid: "replace"}) == "הביטוח הלאומי"


def test_definite_occurrence_honours_keep_decision():
    text = "בקשה למוסד לביטוח לאומי"
    occs, _ = find_occurrences(text, RULE)
    oid = occurrence_id("r1", "", occs[0].start, occs[0].text)
    assert rename(text, decisions={oid: "keep"}) == text
    assert rename(text) == "בקשה לביטוח הלאומי"


@pytest.mark.parametrize("gap", [" ", "  ", "\n", " \n", "\n ", "\u00a0", " \u200f "])
def test_matches_across_whitespace_and_line_breaks(gap):
    text = f"אם המוסד{gap}לביטוח לאומי יפקיד"
    occs, _ = find_occurrences(text, RULE)
    assert [o.kind for o in occs] == ["name"]
    assert occs[0].replacement == "הביטוח הלאומי"
    assert ("line_break" in occs[0].hints) == ("\n" in gap)


def test_never_crosses_a_block_separator():
    occs, _ = find_occurrences("המוסד\u2029לביטוח לאומי", RULE)
    assert all(o.kind != "name" for o in occs)


def test_never_crosses_two_line_breaks():
    occs, _ = find_occurrences("המוסד\n\nלביטוח לאומי", RULE)
    assert all(o.kind != "name" for o in occs)


@pytest.mark.parametrize("text", [
    "על פי חוק הביטוח הלאומי",
    "לפי חוק הביטוח הלאומי [נוסח משולב]",
    "תשלום דמי ביטוח לאומי",
    "ניכוי דמי ביטוח לאומי ודמי ביטוח בריאות",
    "תקנות הביטוח הלאומי",
])
def test_exceptions_are_never_touched(text):
    assert rename(text) == text
    occs, protected = find_occurrences(text, RULE)
    assert not [o for o in occs if not o.needs_decision]
    assert protected


def test_exception_wins_even_when_decision_says_replace():
    text = "תשלום דמי ביטוח לאומי"
    occs, _ = find_occurrences(text, RULE)
    assert occs == []


def test_short_reference_is_ambiguous():
    text = "אם המוסד יפקיד את הכסף"
    occs, _ = find_occurrences(text, RULE)
    assert len(occs) == 1
    o = occs[0]
    assert o.kind == "ambiguous" and o.needs_decision and o.replacement == "הביטוח הלאומי"
    assert rename(text) == text
    oid = occurrence_id("r1", "", o.start, o.text)
    assert rename(text, decisions={oid: "replace"}) == "אם הביטוח הלאומי יפקיד את הכסף"


@pytest.mark.parametrize("source, expected", [
    ("פנה למוסד", "פנה לביטוח הלאומי"),
    ("נציג מהמוסד", "נציג מהביטוח הלאומי"),
    ("עובד במוסד", "עובד בביטוח הלאומי"),
    ("ככל שהמוסד יחליט", "ככל שהביטוח הלאומי יחליט"),
])
def test_short_reference_inflects_when_decided(source, expected):
    occs, _ = find_occurrences(source, RULE)
    decisions = {occurrence_id("r1", "", o.start, o.text): "replace" for o in occs}
    assert rename(source, decisions=decisions) == expected


def test_name_without_mosad_is_ambiguous_bare_np():
    for text, expected in [
        ("להגיש לביטוח לאומי", "להגיש לביטוח הלאומי"),
        ("קצבאות ביטוח לאומי", "קצבאות הביטוח הלאומי"),
        ("מזהה זמני ביטוח לאומי", "מזהה זמני הביטוח הלאומי"),
    ]:
        occs, _ = find_occurrences(text, RULE)
        assert len(occs) == 1 and occs[0].kind == "ambiguous" and occs[0].needs_decision
        assert rename(text) == text
        decisions = {occurrence_id("r1", "", occs[0].start, occs[0].text): "replace"}
        assert rename(text, decisions=decisions) == expected


def test_name_wins_over_overlapping_ambiguous_patterns():
    occs, _ = find_occurrences("המוסד לביטוח לאומי", RULE)
    assert [o.kind for o in occs] == ["name"]


def test_partial_name_not_in_plan_is_flagged_not_renamed():
    rule = RenameRule(id="r1", find="המוסד לביטוח לאומי", replace="הביטוח הלאומי",
                      ambiguous=[{"pattern": "המוסד", "morphology": "he_definite_np"}])
    occs, _ = find_occurrences("פנה אל המוסד לביטוח הלאומי", rule)
    assert [o.kind for o in occs] == ["partial_name"]
    assert occs[0].replacement is None
    assert rename("פנה אל המוסד לביטוח הלאומי", rule) == "פנה אל המוסד לביטוח הלאומי"


@pytest.mark.parametrize("text", [
    "המוסדות הממשלתיים",
    "מוסדות ביטוח",
    "מסד נתונים",
    "ביטוח לאומית",
    "הביטוח הלאומי",
    "הביטוח הלאומי ומשרד הבריאות",
])
def test_no_false_positives(text):
    occs, _ = find_occurrences(text, RULE)
    assert [o for o in occs if not o.needs_decision] == []
    assert rename(text) == text


def test_new_name_is_not_matched_again_idempotency():
    text = "בקשה למוסד לביטוח לאומי ובמוסד לביטוח לאומי"
    once = rename(text)
    twice = rename(once)
    assert once == twice == "בקשה לביטוח הלאומי ובביטוח הלאומי"
    occs, _ = find_occurrences(once, RULE)
    assert [o for o in occs if not o.needs_decision] == []


def test_legal_context_hint_and_review_policy():
    text = "לפי סעיף 5 של המוסד לביטוח לאומי"
    occs, _ = find_occurrences(text, RULE)
    assert "legal_context" in occs[0].hints
    assert not occs[0].needs_decision
    review = RenameRule(id="r1", find=RULE.find, replace=RULE.replace, legal_contexts="review")
    occs, _ = find_occurrences(text, review)
    assert occs[0].needs_decision


def test_niqqud_free_nfc_and_maqaf():
    assert morph.normalize("ביטוח\u05beלאומי") == "ביטוח-לאומי"


def test_inflect_table():
    assert inflect("", "", "ל", "הביטוח הלאומי").replacement == "לביטוח הלאומי"
    assert inflect("ו", "ש", "ב", "הביטוח הלאומי").replacement == "ושבביטוח הלאומי"
    assert inflect("", "", "מה", "הביטוח הלאומי").replacement == "מהביטוח הלאומי"
    assert inflect("", "", "לה", "הביטוח הלאומי").replacement == "לביטוח הלאומי"
    bare = inflect("ו", "", "", "הביטוח הלאומי")
    assert bare.replacement == "והביטוח הלאומי" and not bare.definite
    mem = inflect("", "", "מ", "הביטוח הלאומי")
    assert mem.replacement == "מהביטוח הלאומי" and not mem.definite


def test_context_window_is_twelve_words():
    words = [f"מילה{i}" for i in range(30)]
    text = " ".join(words[:15]) + " המוסד לביטוח לאומי " + " ".join(words[15:])
    occs, _ = find_occurrences(text, RULE)
    ctx = morph.context_window(text, occs[0].start, occs[0].end)
    assert len(ctx["before"].split()) == 12 and len(ctx["after"].split()) == 12
    assert ctx["match"] == "המוסד לביטוח לאומי"


def test_occurrence_ids_are_stable_and_distinct():
    text = "המוסד לביטוח לאומי ושוב המוסד לביטוח לאומי"
    occs, _ = find_occurrences(text, RULE)
    ids = [occurrence_id("r1", "p1", o.start, o.text) for o in occs]
    assert len(set(ids)) == 2
    again = [occurrence_id("r1", "p1", o.start, o.text) for o in find_occurrences(text, RULE)[0]]
    assert ids == again


@pytest.mark.parametrize("text, unedited", [
    # t210 / t90210: the full name glued to the site's address
    ("מוצגים באתר האישי של המוסד לביטוח לאומיwww.btl.gov.il .", "glued"),
    ("באתר המוסד לביטוח הלאומיwww.btl.gov.il", "glued"),
    # t92655: the line (block) ends after "לביטוח"; "לאומי" is drawn elsewhere
    ("ניתן להיעזר באתר האינטרנט של המוסד לביטוח     ", "line_end"),
    ("פנה אל המוסד לביטוח.", "line_end"),
    # t10420: another country's institution, not this name
    ("לאשר את החתימה גם בסניף של המוסד לביטוח סוציאלי באותה מדינה.", ""),
])
def test_a_full_name_left_unedited_is_told_from_another_body(text, unedited):
    occs, _ = find_occurrences(text, RULE)
    partial = [o for o in occs if o.kind == "partial_name"]
    assert len(partial) == 1 and partial[0].replacement is None
    assert partial[0].unedited == unedited
    assert ("לבדיקה ידנית" in partial[0].note_he) == bool(unedited)


def test_a_name_variant_the_plan_does_not_list_is_unedited_not_another_body():
    rule = RenameRule(id="r1", find="המוסד לביטוח לאומי", replace="הביטוח הלאומי",
                      ambiguous=[{"pattern": "המוסד", "morphology": "he_definite_np"}])
    for text in ("פנה אל המוסד לביטוח הלאומי", "פנה אל המוסד ביטוח לאומי"):
        occs, _ = find_occurrences(text, rule)
        assert [(o.kind, o.unedited) for o in occs] == [("partial_name", "variant")]
    occs, _ = find_occurrences("המוסד לביטוח לאומיים", rule)
    assert [(o.kind, o.unedited) for o in occs] == [("partial_name", "")]


# ------------------------------------------------------------------ a head that starts with ו (#4)
# Hebrew doubles a word's initial ו once a prefix makes it medial (ועדה:
# בוועדה, לוועדה, הוועדה); many forms keep it single (לועדה). Both match after
# a prefix; the replacement keeps the source's spelling.

TENDERS = morph.rule_from_plan({"id": "v", "find": "ועדת מכרזים", "replace": "ועדת רכש"})


@pytest.mark.parametrize("source, expected", [
    ("בוועדת מכרזים", "בוועדת רכש"),  # B's real Word file #15
    ("לוועדת מכרזים", "לוועדת רכש"),
    ("ובוועדת מכרזים", "ובוועדת רכש"),
    ("שבוועדת מכרזים", "שבוועדת רכש"),
    ("לועדת מכרזים", "לועדת רכש"),  # single as written stays single
    ("בועדת מכרזים", "בועדת רכש"),
    ("ועדת מכרזים", "ועדת רכש"),  # at the start of a word: one ו
    ("וועדת מכרזים", "וועדת רכש"),  # "and" + the word: one ו of its own
])
def test_a_vav_head_matches_single_and_double_after_a_prefix(source, expected):
    assert rename(f"הנושא יידון {source} בשבוע הבא", TENDERS) == f"הנושא יידון {expected} בשבוע הבא"


def test_an_article_written_on_a_construct_head_asks_with_either_spelling():
    """"הוועדת מכרזים" writes its article on the first word of a construct:
    the article moves into the new name, a person decides (construct state)."""
    occs, _ = find_occurrences("הנושא יידון הוועדת מכרזים", TENDERS)
    assert [(o.replacement, o.needs_decision, o.note) for o in occs] == [("ועדת הרכש", True, "construct_state")]


def test_a_new_head_without_vav_drops_the_extra_vav():
    rule = morph.rule_from_plan({"id": "v", "find": "ועדת מכרזים", "replace": "צוות הרכש"})
    assert rename("בוועדת מכרזים ולועדת מכרזים", rule) == "בצוות הרכש ולצוות הרכש"


def test_a_definite_find_written_double_matches_both_spellings():
    """"הוועדה" is double because of its article: "לועדה" and "בוועדה" are the same name."""
    rule = morph.rule_from_plan({"id": "v", "find": "הוועדה הרפואית", "replace": "המוקד הרפואי"})
    text = "בוועדה הרפואית, לועדה הרפואית, הוועדה הרפואית, מהוועדה הרפואית, והועדה הרפואית"
    assert rename(text, rule) == "במוקד הרפואי, למוקד הרפואי, המוקד הרפואי, מהמוקד הרפואי, והמוקד הרפואי"


def test_the_new_name_follows_the_sources_spelling_whatever_the_plan_wrote():
    for replace in ("הוועדה הרפואית החדשה", "הועדה הרפואית החדשה"):
        rule = morph.rule_from_plan({"id": "v", "find": "הועדה הרפואית", "replace": replace})
        assert rename("בוועדה הרפואית ובועדה הרפואית", rule) == \
            "בוועדה הרפואית החדשה ובועדה הרפואית החדשה"


def test_the_spelling_shows_in_the_variant():
    occs, _ = find_occurrences("בוועדת מכרזים ולועדת מכרזים", TENDERS)
    assert [o.variant for o in occs] == ["בוועדת מכרזים", "ולועדת מכרזים"]
    assert [o.prefix for o in occs] == ["ב", "ול"]


def test_he_prefixes_and_replace_text_too():
    rule = morph.rules_from_generic({"id": "p", "type": "replace_text", "morphology": "he_prefixes",
                                     "pairs": [{"find": "ועדה", "replace": "מוקד"}]})[0]
    assert rename("בוועדה ולועדה וועדה", rule) == "במוקד ולמוקד ומוקד"


def test_a_head_without_vav_is_untouched_by_the_rule():
    assert not morph.Pattern("x", "name", "המוסד לביטוח לאומי", "x").vav_head
    assert rename("בבמוסד לביטוח לאומי", RULE) == "בבמוסד לביטוח לאומי"  # no word boundary: no match
    assert morph.Pattern("x", "name", "ועדה", "x").vav_head


def test_a_doubled_vav_needs_a_prefix_letter():
    """At the start of a word "וו" is "and" + the word, never a doubled head."""
    occs, _ = find_occurrences("וועדת מכרזים", TENDERS)
    assert [(o.prefix, o.replacement) for o in occs] == [("ו", "וועדת רכש")]


# ------------------------------------------------------------------ the replacement's own definiteness
# (a construct state, one word, several words without the article)

from app.morph import rule_from_plan, rules_from_generic  # noqa: E402

CONSTRUCT = rule_from_plan({"id": "c", "find": "המרכז לשירותי תושבים", "replace": "מוקד העירייה",
                            "morphology": "he_definite_np"})


@pytest.mark.parametrize("source, expected", [
    ("המרכז לשירותי תושבים", "מוקד העירייה"),  # was "המוקד העירייה"
    ("מהמרכז לשירותי תושבים", "ממוקד העירייה"),  # was "מהמוקד העירייה"
    ("שהמרכז לשירותי תושבים", "שמוקד העירייה"),  # was "שהמוקד העירייה"
    ("והמרכז לשירותי תושבים", "ומוקד העירייה"),
    ("כשהמרכז לשירותי תושבים", "כשמוקד העירייה"),
    ("במרכז לשירותי תושבים", "במוקד העירייה"),
    ("למרכז לשירותי תושבים", "למוקד העירייה"),
    ("להמרכז לשירותי תושבים", "למוקד העירייה"),  # was "להמוקד העירייה"
])
def test_a_construct_state_keeps_its_article_on_its_last_noun(source, expected):
    """The SEO session's defect: the matched article was glued to the head of
    "מוקד העירייה", which is definite by its last noun."""
    occs, _ = find_occurrences(source, CONSTRUCT)
    assert [(o.replacement, o.needs_decision, o.grammar) for o in occs] == [(expected, False, "")]
    assert apply_to_text(source, CONSTRUCT)[0] == expected


def test_indefinite_and_bare_forms_of_the_name_still_need_a_decision():
    for text, proposal in (("ממרכז לשירותי תושבים", "ממוקד העירייה"),
                           ("פנו אל מרכז לשירותי תושבים", "מוקד העירייה")):
        (o,), _ = find_occurrences(text, CONSTRUCT)
        assert o.needs_decision and o.replacement == proposal, text  # was auto-applied
        assert apply_to_text(text, CONSTRUCT)[0] == text


@pytest.mark.parametrize("replace, source, proposal", [
    ("מרכז שירות", "המרכז לשירותי תושבים", "מרכז השירות"),  # a construct: on the last noun
    ("מוקד עירוני", "מהמרכז לשירותי תושבים", "מהמוקד העירוני"),  # an adjective: on every word
    ("מוקד 106", "למרכז לשירותי תושבים", "למוקד 106"),  # a number: as given
])
def test_several_words_without_an_article_are_proposed_and_decided_by_a_person(replace, source, proposal):
    """A construct, a noun with adjectives or a name ("סניף חיפה")? The
    letters do not say: the likeliest form is proposed, never written alone."""
    rule = rule_from_plan({"id": "c", "find": "המרכז לשירותי תושבים", "replace": replace})
    (o,), _ = find_occurrences(source, rule)
    assert o.needs_decision and o.note == "construct_state" and o.replacement == proposal and not o.grammar
    assert "ה' הידיעה" in o.note_he
    assert apply_to_text(source, rule)[0] == source
    oid = occurrence_id("c", "", o.start, o.text)
    assert apply_to_text(source, rule, decisions={oid: "replace"})[0] == proposal


def test_a_single_word_without_an_article_takes_the_matched_one():
    rule = rule_from_plan({"id": "c", "find": "המרכז לשירותי תושבים", "replace": "מוקד"})
    for source, expected in (("המרכז לשירותי תושבים", "המוקד"), ("מהמרכז לשירותי תושבים", "מהמוקד"),
                             ("במרכז לשירותי תושבים", "במוקד"), ("להמרכז לשירותי תושבים", "למוקד")):
        assert apply_to_text(source, rule)[0] == expected, source
    (o,), _ = find_occurrences("מרכז לשירותי תושבים", rule)
    assert o.needs_decision and o.replacement == "המוקד"


def _prefixes(find: str, replace: str):
    return rules_from_generic({"id": "s", "type": "replace_text", "pairs": [{"find": find, "replace": replace}],
                               "morphology": "he_prefixes"})[0]


SNIF = _prefixes("סניף", "מרכז שירות")


@pytest.mark.parametrize("source, expected", [
    ("סניף", "מרכז שירות"), ("מסניף", "ממרכז שירות"), ("וסניף", "ומרכז שירות"), ("שסניף", "שמרכז שירות"),
    ("בסניף", "במרכז שירות"),  # in the branch, or in a branch: good Hebrew either way
])
def test_he_prefixes_without_a_written_article_write_the_replacement_as_given(source, expected):
    (o,), _ = find_occurrences(source, SNIF)
    assert (o.replacement, o.needs_decision, o.grammar) == (expected, False, "")


@pytest.mark.parametrize("source, proposal", [
    ("הסניף", "מרכז השירות"),  # was "המרכז שירות"
    ("מהסניף", "ממרכז השירות"),
    ("שהסניף", "שמרכז השירות"),
    ("להסניף", "למרכז השירות"),
])
def test_he_prefixes_with_a_written_article_move_it_and_ask(source, proposal):
    (o,), _ = find_occurrences(source, SNIF)
    assert o.needs_decision and o.note == "construct_state" and o.replacement == proposal and not o.grammar


def test_the_branch_manager_becomes_the_service_center_manager():
    text = "מנהל הסניף"
    (o,), _ = find_occurrences(text, SNIF)
    assert apply_to_text(text, SNIF)[0] == text  # waits for a person
    oid = occurrence_id("s", "", o.start, o.text)
    assert apply_to_text(text, SNIF, decisions={oid: "replace"})[0] == "מנהל מרכז השירות"  # was "מנהל המרכז שירות"


def test_he_prefixes_with_a_definite_construct_are_decided():
    rule = _prefixes("סניף", "מוקד העירייה")
    for source, expected in (("הסניף", "מוקד העירייה"), ("מהסניף", "ממוקד העירייה"), ("בסניף", "במוקד העירייה"),
                             ("סניף", "מוקד העירייה")):
        (o,), _ = find_occurrences(source, rule)
        assert (o.replacement, o.needs_decision, o.grammar) == (expected, False, ""), source


def test_he_prefixes_single_words_as_before_and_the_misspelt_article_absorbed():
    rule = _prefixes("סניף", "מוקד")
    for source, expected in (("הסניף", "המוקד"), ("בסניף", "במוקד"), ("מהסניף", "מהמוקד"), ("סניף", "מוקד"),
                             ("להסניף", "למוקד")):  # was "להמוקד"
        assert apply_to_text(source, rule)[0] == expected, source
    rule = _prefixes("דואר רגיל", "דואר רשום")
    assert apply_to_text("לשלוח בדואר רגיל", rule)[0] == "לשלוח בדואר רשום"


def test_a_lexical_he_is_not_the_article():
    """"הודעה" is a word, not ה + ודעה: "טופס הודעה" has no article and
    needs a person; "טופס ההודעה" is definite by its last noun."""
    (o,), _ = find_occurrences("הפנייה", _prefixes("פנייה", "טופס הודעה"))
    assert o.needs_decision and o.replacement == "טופס ההודעה"
    (o,), _ = find_occurrences("הפנייה", _prefixes("פנייה", "טופס ההודעה"))
    assert (o.replacement, o.needs_decision) == ("טופס ההודעה", False)
    # A replacement whose head is such a word is not absorbed after ב/ל/כ.
    (o,), _ = find_occurrences("למרכז לשירותי תושבים",
                               rule_from_plan({"id": "c", "find": "המרכז לשירותי תושבים", "replace": "הודעה"}))
    assert o.replacement == "להודעה" and not o.grammar


# ------------------------------------------------------------------ a find without the article (construct fix + ו)

def test_a_find_without_the_article_keeps_the_prefixes_and_the_replacement_as_written():
    """"ועדת מכרזים" is used with or without the article: the new name goes in
    as written after the prefix chain, as in 0.5.3.1, never with an article
    made up ("ועדת הרכש") and no decision to make."""
    out = rename("ועדת מכרזים, בוועדת מכרזים, לועדת מכרזים, מוועדת מכרזים", TENDERS)
    assert out == "ועדת רכש, בוועדת רכש, לועדת רכש, מוועדת רכש"
    occs, _ = find_occurrences("ועדת מכרזים בוועדת מכרזים", TENDERS)
    assert not any(o.needs_decision or o.grammar for o in occs)


def test_a_find_without_the_article_moves_a_written_article():
    rule = morph.rule_from_plan({"id": "v", "find": "ועדה", "replace": "מוקד"})
    assert rename("הוועדה, בוועדה, לועדה, ועדה", rule) == "המוקד, במוקד, למוקד, מוקד"


def test_the_grammar_check_allows_either_spelling_of_vav():
    from app import grammar

    ok = grammar.acceptable("ב", "ועדת רכש", True, True)
    assert {"בוועדת רכש", "בועדת רכש"} <= ok
    ok = grammar.acceptable("ה", "הוועדה הרפואית", False, True)
    assert {"הוועדה הרפואית", "הועדה הרפואית"} <= ok
    assert grammar.acceptable("", "ועדה", True, False) == {"ועדה"}  # no doubling at the start of a word


# ------------------------------------------------------------------ a new name that contains the old one (B's real Word #09)

@pytest.mark.parametrize("morphology", ["he_definite_np", "he_prefixes"])
def test_a_new_name_that_extends_the_old_one_is_never_renamed_again(morphology):
    rule = morph.rule_from_plan({"id": "r", "find": "משרד הבריאות", "replace": "משרד הבריאות והרווחה",
                                 "morphology": morphology})
    once = rename("פנו למשרד הבריאות. במשרד הבריאות והרווחה יענו לכם.", rule)
    assert once == "פנו למשרד הבריאות והרווחה. במשרד הבריאות והרווחה יענו לכם."
    assert rename(once, rule) == once  # idempotent: the new name is never extended again
    occs, protected = find_occurrences(once, rule)
    assert occs == [] and len(protected) == 2


def test_a_rename_whose_new_name_does_not_contain_the_old_one_protects_nothing_more():
    assert [p.phrase for p in RULE.exception_patterns()] == ["חוק הביטוח הלאומי", "תקנות הביטוח הלאומי",
                                                             "דמי ביטוח לאומי"]


def test_an_exception_holds_after_a_prefix_t6124():
    """Gallery review of 76ea89422 (P2, T6124): «בדמי ביטוח לאומי» became «בדמי
    הביטוח הלאומי» under accept-all, though «דמי ביטוח לאומי» is protected: the
    exception wanted no letter before it, and the «ב» is one. An exception now
    holds after the prefixes a name takes."""
    from app import morph

    rule = morph.RenameRule("r1", "המוסד לביטוח לאומי", "הביטוח הלאומי", exceptions=["דמי ביטוח לאומי"],
                            ambiguous=[{"pattern": "ביטוח לאומי", "morphology": "he_bare_np",
                                        "proposed_replace": "הביטוח הלאומי"}])
    for text in ("תשלום בדמי ביטוח לאומי", "ולדמי ביטוח לאומי", "דמי ביטוח לאומי"):
        found, protected = morph.find_occurrences(text, rule)
        assert not found and protected, text
    found, _protected = morph.find_occurrences("פנייה לביטוח לאומי", rule)
    assert found  # the bare name elsewhere is still offered

