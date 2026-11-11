"""grammar.acceptable(): the forms Hebrew allows after the matched prefixes,
worked out without morph.inflect()."""

import pytest

from app import grammar


def ok(prefix, replace, prefixes_kept=False, multiword_find=True):
    return grammar.acceptable(prefix, replace, prefixes_kept, multiword_find)


def test_a_definite_construct_never_takes_the_article_on_its_head():
    assert ok("ה", "מוקד העירייה") == {"מוקד העירייה"}
    assert ok("מה", "מוקד העירייה") == {"ממוקד העירייה"}
    assert ok("שה", "מוקד העירייה") == {"שמוקד העירייה"}
    assert ok("ל", "מוקד העירייה") == {"למוקד העירייה"}
    assert ok("לה", "מוקד העירייה") == {"למוקד העירייה"}
    for wrong in ("המוקד העירייה", "מהמוקד העירייה", "להמוקד העירייה"):
        assert all(wrong not in ok(p, "מוקד העירייה") for p in ("ה", "מה", "לה"))


def test_an_article_on_the_head_is_absorbed_by_b_l_k_only():
    assert ok("ה", "הביטוח הלאומי") == {"הביטוח הלאומי"}
    assert ok("מה", "הביטוח הלאומי") == {"מהביטוח הלאומי"}
    assert ok("ב", "הביטוח הלאומי") == {"בביטוח הלאומי"}
    assert ok("לה", "הביטוח הלאומי") == {"לביטוח הלאומי"}
    assert ok("מ", "הביטוח הלאומי") == {"מהביטוח הלאומי"}
    assert ok("", "הביטוח הלאומי") == {"הביטוח הלאומי"}


def test_several_words_without_an_article_allow_every_reading():
    assert ok("ה", "מרכז שירות", prefixes_kept=True, multiword_find=False) == {
        "מרכז השירות", "המרכז השירות", "מרכז שירות"}
    assert "המרכז שירות" not in ok("ה", "מרכז שירות", True, False)
    assert ok("ה", "מוקד 106") == {"מוקד 106"}
    assert ok("", "מרכז שירות", True, False) == {"מרכז שירות"}


def test_after_b_l_k_a_single_word_find_may_be_definite_or_not():
    assert ok("ב", "מרכז שירות", True, False) == {"במרכז השירות", "במרכז שירות"}
    assert ok("ב", "דואר רשום", True, True) == {"בדואר רשום"}  # a phrase would show its own article


@pytest.mark.parametrize("word, article", [("הביטוח", True), ("העירייה", True), ("ההודעה", True), ("הודעה", False),
                                           ("הסכם", False), ("מוקד", False), ("ה", False), ("106", False)])
def test_has_article(word, article):
    assert grammar.has_article(word) is article
