"""An independent check of the Hebrew a replacement writes.

morph.inflect() derives each replacement step by step. This module does not
call it: from the replacement as the plan wrote it and the prefix letters on
the matched text, it lists every surface form Hebrew allows there, and the
editors refuse to write anything outside that list. A defect in inflect()
then becomes a requested skip (grammar_unverified, at most yellow), never
wrong Hebrew graded green.

The rules it encodes:
- the definite article is ה; ב/ל/כ absorb it (בַּ = ב + ה); מ, ש and ו do not;
- a phrase is definite by an article on its first word (a noun and its
  adjectives: "הביטוח הלאומי", the article on every word), by one on its
  last word only (a construct state: "מוקד העירייה", "מרכז השירות"), or by
  being a name ("סניף חיפה", "מוקד 106");
- a construct never takes the article on its first word, so the matched
  text's article moves into the phrase, or is dropped when the phrase
  already carries one ("המרכז…" -> "מוקד העירייה", never "המוקד העירייה").
"""

from __future__ import annotations

import re

HE_LETTER = re.compile("[\u05d0-\u05ea]")
PREFIX = re.compile("(?P<vav>ו)?(?P<sh>כש|ש)?(?P<prep>מה|לה|בה|כה|ה|מ|ב|ל|כ)?")
WRITTEN_ARTICLE = ("ה", "מה", "לה", "בה", "כה")  # the matched text's article, written out
ABSORBING = ("ב", "ל", "כ")

# Common words whose leading ה is part of the word, not the article: their
# definite form is "ה" + the word ("ההודעה"). Any other word starting with ה
# and a letter is read as the article and the word.
LEXICAL_HE = frozenset("""
הודעה הודעות הצהרה הצהרות הגשה הגשות הכנסה הכנסות הוצאה הוצאות הוראה הוראות הנחיה הנחיות
הלוואה הלוואות הטבה הטבות הנחה הנחות הפקדה הפקדות השתלמות השתלמויות התחייבות התחייבויות
הסכם הסכמים הסדר הסדרים הסבר הסברים היתר היתרים הפרש הפרשים הליך הליכים היקף הבדל הבדלים
הפסד הפסדים הכרה הכשרה הכשרות השכלה השתתפות הסתייגות הזמנה הזמנות הכרעה החלטה החלטות הערה
הערות העברה העברות הפניה הפניות הגבלה הגבלות הצעה הצעות הקצבה הקצבות הפרשה הפרשות הוכחה
הוכחות הגנה הודאה הסכמה הסכמות הרשאה הרשאות השבה השלמה השלמות התאמה התאמות התנדבות
התפטרות הרשמה הנהלה הנהלות הוצאת הודעת הצהרת הגשת הוראת החלטת הסכמת הרשאת
""".split())

_PUNCT = ",;:.()\"'"


def has_article(word: str) -> bool:
    w = word.strip(_PUNCT)
    return len(w) > 2 and w[0] == "ה" and bool(HE_LETTER.match(w[1])) and w not in LEXICAL_HE


def takes_article(word: str) -> bool:
    """A Hebrew word (not a number or a Latin name)."""
    return bool(HE_LETTER.match(word.strip(_PUNCT)))


def definite_forms(words: list[str]) -> set[tuple[str, ...]]:
    """Every definite form of a phrase as the plan wrote it."""
    if not words:
        return set()
    if any(has_article(w) for w in words):
        return {tuple(words)}  # written definite: as given
    if len(words) == 1:
        return {("ה" + words[0],)} if takes_article(words[0]) else {tuple(words)}
    forms = {tuple(words)}  # a name: "סניף חיפה", "מוקד 106"
    if takes_article(words[-1]):
        forms.add(tuple(words[:-1]) + ("ה" + words[-1],))  # a construct state
    if all(takes_article(w) for w in words):
        forms.add(tuple("ה" + w for w in words))  # a noun and its adjectives
    return forms


def surfaces(lead: str, prep: str, forms: set[tuple[str, ...]]) -> set[str]:
    """The forms behind the matched text's prefixes. The article is never
    written again: it is the phrase's own, or absorbed by ב/ל/כ. A word's
    initial ו after a prefix letter or the article may be written single or
    double (לועדה, לוועדה): both spellings are Hebrew."""
    base = prep[:-1] if prep in WRITTEN_ARTICLE else prep
    out = set()
    for form in forms:
        words = list(form)
        if base in ABSORBING and has_article(words[0]):
            k = len(words[0]) - len(words[0].lstrip(_PUNCT))
            words[0] = words[0][:k] + words[0][k + 1:]
        text = lead + base + " ".join(words)
        out.add(text)
        at = len(lead + base) + (1 if has_article(words[0]) else 0)
        if 0 < at < len(text) and text[at] == "ו" and HE_LETTER.match(text[at - 1]):
            out.add(text[:at] + text[at + 1:] if text[at + 1:at + 2] == "ו" else text[:at] + "ו" + text[at:])
    return out


def acceptable(prefix: str, replace: str, prefixes_kept: bool, multiword_find: bool) -> set[str]:
    """What may replace a match carrying `prefix` (its ו/ש/preposition/article
    letters). `prefixes_kept`: a he_prefixes rule (the matched text may be
    definite or not); otherwise the find is a definite name (he_definite_np)."""
    m = PREFIX.fullmatch(prefix or "")
    if m is None:
        return set()
    vav, sh, prep = m.group("vav") or "", m.group("sh") or "", m.group("prep") or ""
    words = " ".join((replace or "").split()).split()
    definite = definite_forms(words)
    as_given = {tuple(words)}
    if prefixes_kept:
        if prep in WRITTEN_ARTICLE:
            forms = definite
        elif prep in ABSORBING and not multiword_find:
            forms = definite | as_given  # "בסניף": in the branch, or in a branch
        else:
            forms = as_given  # (a phrase of several words shows its own article: "בדואר הרגיל")
    elif prep in WRITTEN_ARTICLE or prep in ABSORBING:
        forms = definite
    else:
        forms = definite | as_given  # "ממוסד…", a bare head: a person decides
    return surfaces(vav + sh, prep, forms)


REASON_HE = "הנוסח החדש אינו עובר בדיקת דקדוק עצמאית (ה' הידיעה) – לא נכתב, לבדיקה ידנית"
