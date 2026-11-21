"""Hebrew morphology for renaming a definite noun phrase in running text.

The plan says, for example, find "המוסד לביטוח לאומי", replace "הביטוח הלאומי".
In text the name appears with attached prefixes: ו (and), ש/כש (that/when),
then a preposition or the article (מה/ה/ב/ל/כ). In ב/ל/כ the article is
absorbed by the preposition, so the replacement must drop its own ה:

    במוסד לביטוח לאומי  -> בביטוח הלאומי
    למוסד לביטוח לאומי  -> לביטוח הלאומי
    מהמוסד לביטוח לאומי -> מהביטוח הלאומי
    שהמוסד לביטוח לאומי -> שהביטוח הלאומי

The engine only ever writes strings it derives here from the rule; nothing
the LLM says becomes replacement text for a rename.

Text handed to the matcher is a "flow": logical-order text where "\n"
separates lines of one paragraph (a match may cross it) and "\u2029"
separates unrelated blocks (a match never crosses it).
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass, field

from . import grammar

HE_LETTERS = "\u05d0-\u05ea"
HE_MARKS = "\u0591-\u05c7"  # cantillation and niqqud
_WS = "[ \\t\\u00a0\\u2000-\\u200b\\u200e\\u200f\\u202f\\u205f\\u2060\\u3000]"
# One gap between words: spaces, or spaces around a single line break.
GAP = f"(?:{_WS}+(?:\\n{_WS}*)?|\\n{_WS}*)"
NOT_BEFORE = f"(?<![{HE_LETTERS}{HE_MARKS}\\w])"
NOT_AFTER = f"(?![{HE_LETTERS}{HE_MARKS}\\w])"

# ו? (ש|כש)? (מה|לה|בה|כה|ה|מ|ב|ל|כ)?  -- לה/בה/כה are common misspellings.
PREFIX = "(?P<vav>ו)?(?P<sh>כש|ש)?(?P<prep>מה|לה|בה|כה|ה|מ|ב|ל|כ)?"

# Plene/defective spellings worth accepting for the words we rename.
_SPELLING = {
    "ביטוח": "בי?טוח",
    "בטוח": "בי?טוח",
}

ALWAYS_PROTECTED = (
    "חוק הביטוח הלאומי",
    "תקנות הביטוח הלאומי",
)

DEFINITE = "he_definite_np"
BARE = "he_bare_np"
LITERAL = "literal"
PREFIXES = "he_prefixes"  # the phrase as written, after any prefix chain (ו, ש/כש, מ/ב/ל/כ/ה); prefixes kept
ARABIC = "ar_proclitics"  # an Arabic phrase, folded (app/arabic.py), after و/ف and ب/ل/ك; ل+ال -> لل
MORPHOLOGIES = {"none": LITERAL, LITERAL: LITERAL, PREFIXES: PREFIXES, DEFINITE: DEFINITE, BARE: BARE,
                ARABIC: ARABIC}

# Between the digits of a phone number: spaces, dashes, dots, slashes,
# parentheses, and a single line break (never a blank line between blocks).
DIGIT_SEP = "(?:[^\\S\\n\u2029]|[\\-\u2010-\u2015./()\u200e\u200f\u202a-\u202e]|\\n(?!\\s*\\n))*"


_QUOTES = str.maketrans({"\u05f4": '"', "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u05f3": "'",
                         "\u2018": "'", "\u2019": "'", "\u05be": "-", "\u2010": "-", "\u2011": "-",
                         "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-"})
# Cantillation and vowel points (not maqaf, paseq, sof pasuq or nun hafukha,
# which are punctuation): skipped when matching.
_MARKS = "\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7"
NIQQUD = f"[{_MARKS}]*"
# A word's own initial ו is written double once a prefix makes it medial
# (ועדה: בוועדה, לוועדה, הוועדה); many forms keep it single (לועדה). After a
# prefix letter (the only letter that can stand right before a head: a match
# starts at a word boundary), a head that starts with one ו also matches two.
DOUBLE_VAV = f"(?:(?<=[{HE_LETTERS}{HE_MARKS}])(?P<dbl>ו){NIQQUD})?"
NO_DOUBLE = "(?P<dbl>)"


def normalize(text: str) -> str:
    """NFC; gershayim and curly quotes to ", geresh and curly apostrophes to
    ', maqaf and other dashes to hyphen. Length-preserving for Hebrew once
    composed, so offsets stay valid (not for Arabic: see find_occurrences)."""
    text = unicodedata.normalize("NFC", text)
    return text.translate(_QUOTES)


def strip_niqqud(text: str) -> str:
    return re.sub(f"[{_MARKS}]", "", text)


def _letters(word: str) -> str:
    """A word's regex, each Hebrew letter allowed its niqqud."""
    return "".join(re.escape(c) + (NIQQUD if "\u05d0" <= c <= "\u05ea" else "") for c in word)


def _word_regex(word: str) -> str:
    for stem, rx in _SPELLING.items():
        if word.endswith(stem) and len(word) - len(stem) <= 2:
            return _letters(word[: len(word) - len(stem)]) + rx
    return _letters(word)


# Punctuation that a right-to-left extraction may move to the other side of
# a space: "בדואר, בפקס" comes out as "בדואר ,בפקס".
_FLOATING = ",;:."
OPT_GAP = f"(?:{_WS}*(?:\n{_WS}*)?)"


def phrase_regex(phrase: str) -> str:
    phrase = normalize(strip_niqqud(phrase))
    tokens: list[tuple[str, str]] = []  # (kind, text): word | punct
    for word in phrase.split():
        lead = len(word) - len(word.lstrip(_FLOATING))
        rest = word[lead:]
        trail = len(rest) - len(rest.rstrip(_FLOATING))
        core = rest[:len(rest) - trail]
        tokens.extend(("punct", c) for c in word[:lead])
        if core:
            tokens.append(("word", core))
        tokens.extend(("punct", c) for c in rest[len(rest) - trail:])
    out = []
    for i, (kind, text) in enumerate(tokens):
        if i:
            prev = tokens[i - 1][0]
            out.append(GAP if kind == "word" and prev == "word" else OPT_GAP)
        out.append(_word_regex(text) if kind == "word" else re.escape(text))
    return "".join(out)


def digits_regex(phrase: str) -> str:
    """A phone or fax number however it is punctuated: "08-1234567" also
    matches "08 1234567", "(08)1234567" and "08-123-4567". Letters and other
    characters stay literal; only the digits must follow one another. A
    leading star or plus ("*6050", "+972") may also come out after the digits
    in right-to-left text ("6050*", "6050 ⏎ *")."""
    phrase = phrase.strip()
    if phrase[:1] in "*+#" and phrase[1:].strip()[:1].isdigit():
        mark, rest = re.escape(phrase[0]), digits_regex(phrase[1:])
        return f"(?:{mark}{DIGIT_SEP}{rest}|{rest}{DIGIT_SEP}{mark})"
    out = []
    for ch in phrase:
        if ch.isdigit():
            out.append(re.escape(ch) + DIGIT_SEP)
        elif ch.isspace() or ch in "-\u2010\u2011\u2012\u2013\u2014\u2015./()":
            continue
        else:
            out.append(re.escape(ch) + DIGIT_SEP)
    body = "".join(out)
    if body.endswith(DIGIT_SEP):
        body = body[: -len(DIGIT_SEP)]
    return "\\(?" + body if phrase[:1].isdigit() or phrase[:1] == "(" else body


def reverse_groups(text: str) -> str:
    """"02-6463244" -> "6463244-02": the order a right-to-left line shows a
    number whose groups are split by a dash it treats as neutral. Text with
    letters, or a single group, is left as it is."""
    text = text.strip()
    if not re.fullmatch(r"\d+(?:[\s\-\u2010-\u2015./]+\d+)+", text):
        return text
    groups = re.findall(r"\d+", text)
    seps = re.findall(r"[^\d]+", text)
    return "".join(g + (seps[::-1][i] if i < len(seps) else "") for i, g in enumerate(reversed(groups)))


def split_article(phrase: str) -> tuple[bool, str]:
    """("המוסד לביטוח לאומי") -> (True, "מוסד לביטוח לאומי")."""
    phrase = " ".join(phrase.split())
    if len(phrase) > 2 and phrase.startswith("ה") and phrase[1] in "אבגדהוזחטיכלמנסעפצקרשת":
        return True, phrase[1:]
    return False, phrase


def canonical(text: str) -> str:
    return " ".join(text.split())


@dataclass
class Inflection:
    replacement: str
    definite: bool  # the matched form is unambiguously the definite name
    note: str = ""


def keeps_prefixes(morphology: str) -> bool:
    """he_prefixes, and the unnormalized "none" a rename_entity may carry
    (matched after a prefix chain, replaced as given)."""
    return morphology not in (DEFINITE, BARE, BARE_AS_VARIANT, LITERAL)


def replacement_layout(replace: str) -> str:
    """Where the definite article sits in a replacement as the plan wrote it:
    "head" (on its first word: "הביטוח הלאומי"), "inner" (on a later word
    only, a construct state: "מוקד העירייה"), "plain1" (one word without
    it: "מוקד") or "plainN" (several words without it: "מרכז שירות")."""
    words = canonical(replace).split()
    if words and grammar.has_article(words[0]):
        return "head"
    if any(grammar.has_article(w) for w in words[1:]):
        return "inner"
    return "plainN" if len(words) > 1 else "plain1"


def _definite_proposal(words: list[str]) -> list[str]:
    """The likeliest definite form of a phrase written without the article:
    a number or a Latin name at its end leaves it as is ("מוקד 106"); an
    adjective there (-י, -ית, -יים, -יות) takes the article on every word
    ("המוקד העירוני"); otherwise it is a construct state, the article on its
    last noun ("מרכז השירות"). Only a guess: a person decides."""
    last = words[-1]
    if not grammar.takes_article(last):
        return list(words)
    if re.search("(?:י|ית|יים|יות)$", last.strip(",;:.")) and all(grammar.takes_article(w) for w in words):
        return ["ה" + w for w in words]
    return list(words[:-1]) + ["ה" + last]


def inflect(vav: str, sh: str, prep: str, replace: str, morphology: str = DEFINITE,
            double: bool | None = None) -> Inflection:
    """Replacement for one matched prefix chain.

    The matched text is definite when it carries the article: written out
    (ה, מה, and the misspelt לה/בה/כה) or absorbed by ב/ל/כ. Its article
    then goes where the replacement's definiteness lives: on its first word
    ("הביטוח הלאומי"; ב/ל/כ absorb it), on its last noun (a construct state,
    "מוקד העירייה": the matched article is dropped, "ממוקד העירייה"), or on
    the one word ("מוקד" -> "המוקד"). Several words without an article
    ("מרכז שירות") may be a construct, a noun with adjectives or a name: the
    likeliest form is proposed and a person decides.

    he_prefixes (and any morphology other than he_definite_np, he_bare_np or
    none) keeps the prefix chain as written and the replacement as given,
    unless the matched text wrote its article out ("הסניף", "מהסניף"): then
    the article moves as above. After ב/ל/כ ("בסניף": in the branch, or in
    a branch) the replacement as given is good Hebrew either way.

    `double`: how the matched text spelled its head's initial ו after the
    prefix, True for double (בוועדה), False for single (לועדה), None when
    that does not apply. A new head that starts with ו is spelled the same
    way; one without ו drops the extra ו with the old head."""
    vav, sh, prep = vav or "", sh or "", prep or ""
    lead = vav + sh
    replace = canonical(replace)
    inf, at = _inflect(lead, prep, replace, morphology)
    if double is not None:
        first = inf.replacement[at:].split()[:1]
        if first and grammar.has_article(first[0]):
            at += 1  # the ו after the new head's article
        inf.replacement = spell_vav(inf.replacement, at, double)
    return inf


def _inflect(lead: str, prep: str, replace: str, morphology: str) -> tuple[Inflection, int]:
    """inflect()'s replacement, and where its first word starts."""
    if morphology == LITERAL:
        return Inflection(lead + prep + replace, True), len(lead + prep)
    words = replace.split()
    if not words:
        return Inflection(lead + prep, True), len(lead + prep)
    layout = replacement_layout(replace)
    written = prep in grammar.WRITTEN_ARTICLE
    absorbed = prep in grammar.ABSORBING
    base = prep[:-1] if written else prep
    at = len(lead + base)
    # "להמוסד" is a misspelling of "למוסד"; never write "להביטוח".
    note = "redundant_article" if prep in ("לה", "בה", "כה") else ""

    def attach(form: list[str]) -> str:
        if base in grammar.ABSORBING and grammar.has_article(form[0]):
            form = [split_article(form[0])[1]] + list(form[1:])
        return lead + base + " ".join(form)

    if layout in ("head", "inner"):
        definite = words
    elif layout == "plain1":
        definite = ["ה" + words[0]] if grammar.takes_article(words[0]) else words
    else:
        definite = _definite_proposal(words)
    sure = layout != "plainN"
    if keeps_prefixes(morphology):
        if written:
            return Inflection(attach(definite), sure, note if sure else "construct_state"), at
        return Inflection(attach(words), True), at
    if written or absorbed:
        return Inflection(attach(definite), morphology == DEFINITE and sure, note if sure else "construct_state"), at
    if prep == "מ":
        return Inflection(attach(definite), False, "indefinite_mem"), at
    return Inflection(lead + " ".join(definite), False, "bare_head"), len(lead)


def spell_vav(text: str, at: int, double: bool) -> str:
    """The ו that starts the head at `at`, after a letter, written double or
    single."""
    if not (0 < at < len(text) and text[at] == "ו" and "\u05d0" <= text[at - 1] <= "\u05ea"):
        return text
    doubled = text[at + 1:at + 2] == "ו"
    if double and not doubled:
        return text[:at] + "ו" + text[at:]
    if not double and doubled:
        return text[:at] + text[at + 1:]
    return text


@dataclass
class Pattern:
    """One searchable form of a rule: the main find, an extra variant or an ambiguous pattern."""

    rule_id: str
    kind: str  # name | variant | ambiguous | exception
    phrase: str
    replace: str
    morphology: str = DEFINITE
    note_he: str = ""
    whole_word: bool = True
    digits_flexible: bool = False
    regex: re.Pattern = field(init=False, repr=False)
    head: str = field(init=False)
    vav_head: bool = field(init=False, default=False)  # the head starts with one ו: double after a prefix too

    def __post_init__(self) -> None:
        self.phrase = canonical(self.phrase)
        if self.digits_flexible and any(c.isdigit() for c in self.phrase):
            # A number is delimited by other digits, not by letters: "פקס08-1234567".
            # PDF text from a right-to-left line may show its groups in
            # reverse ("5382417-02" for 02-5382417): that order matches too.
            self.head = self.phrase
            prefix = PREFIX if self.morphology == PREFIXES else "(?P<vav>)(?P<sh>)(?P<prep>)"
            body = digits_regex(self.phrase)
            rev = reverse_groups(self.phrase)
            if rev != self.phrase:
                body = f"{body}|(?P<rev>{digits_regex(rev)})"
            self.regex = re.compile(f"(?<!\\d){prefix}{NO_DOUBLE}(?P<head>{body})(?!\\d)")
            return
        before, after = (NOT_BEFORE, NOT_AFTER) if self.whole_word else ("", "")
        if self.morphology == LITERAL:
            self.head = self.phrase
            body = phrase_regex(self.head)
            self.regex = re.compile(f"{before}(?P<vav>)(?P<sh>)(?P<prep>){NO_DOUBLE}(?P<head>{body}){after}")
            return
        if self.morphology == PREFIXES:
            self.head = self.phrase
        else:
            had_article, self.head = split_article(self.phrase) if self.morphology == DEFINITE else (False, self.phrase)
            if had_article and self.head.startswith("וו"):
                self.head = self.head[1:]  # "הוועדה": its ו is double because of the article
        bare = strip_niqqud(normalize(self.head))
        self.vav_head = bare.startswith("ו") and not bare.startswith("וו")
        dbl = DOUBLE_VAV if self.vav_head else NO_DOUBLE
        self.regex = re.compile(f"{before}{PREFIX}{dbl}(?P<head>{phrase_regex(self.head)}){after}")


@dataclass
class Occurrence:
    rule_id: str
    kind: str
    pattern: str
    start: int
    end: int
    text: str
    prefix: str
    variant: str
    replacement: str | None
    needs_decision: bool
    note: str = ""
    note_he: str = ""
    hints: list[str] = field(default_factory=list)
    scope: str = ""  # delete_text: span | line
    pair_index: int | None = None  # replace_text / delete_text: the pair of the rule that matched
    find: str = ""
    # A partial name that is really the full name the engine could not edit:
    # "glued" (to the next word: "לאומיwww.btl.gov.il") or "line_end" (cut
    # off where its line or block ends). "" for a different name.
    unedited: str = ""
    # Not "" when the replacement is outside every form grammar.acceptable()
    # allows: it is never written (a requested skip, grammar_unverified).
    grammar: str = ""

    @property
    def line_break(self) -> bool:
        return "\n" in self.text

    def pair_fields(self) -> dict:
        return pair_fields(self.pair_index, self.find)


def pair_fields(pair_index: int | None, find: str) -> dict:
    """The rule's pair behind a record (replace_text / delete_text only)."""
    return {"pair_index": pair_index, "find": find} if pair_index is not None else {}


_LEGAL_WORDS = re.compile(f"{NOT_BEFORE}(?:ו|ל|ב|ה|ש)?(?:חוק|חוקי|סעיף|סעיפי|תקנה|תקנות|פקודה|פקודת){NOT_AFTER}")


@dataclass
class RenameRule:
    """One find/replace pair of a rule (rename_entity, replace_text or
    delete_text; a rule with several pairs gives several of these, sharing
    the rule's id)."""

    id: str
    find: str
    replace: str
    morphology: str = DEFINITE
    extra_variants: list[str] = field(default_factory=list)
    exceptions: list[str] = field(default_factory=list)
    ambiguous: list[dict] = field(default_factory=list)
    legal_contexts: str = "replace"  # keep | replace | review
    whole_word: bool = True
    digits_flexible: bool = False
    # The names of the laws stay as they are ("חוק הביטוח הלאומי"): for a
    # rename of the organisation. A generic replace_text only has its own exceptions.
    protect_law_names: bool = True
    rule_type: str = "rename_entity"  # rename_entity | replace_text | delete_text
    delete_scope: str = ""  # delete_text: "span" (close the gap) or "line" (remove the line)
    pair_index: int | None = None  # replace_text / delete_text: index into the rule's pairs (or finds)

    def patterns(self) -> list[Pattern]:
        pats = [Pattern(self.id, "name", self.find, self.replace, self.morphology, "", self.whole_word,
                        self.digits_flexible)]
        for v in self.extra_variants:
            if canonical(v) and canonical(v) != canonical(self.find):
                pats.append(Pattern(self.id, "variant", v, self.replace, DEFINITE if split_article(v)[0] else BARE_AS_VARIANT))
        for amb in self.ambiguous:
            pat = canonical(amb.get("pattern", ""))
            if not pat:
                continue
            morphology = amb.get("morphology")
            pats.append(Pattern(self.id, "ambiguous", pat, canonical(amb.get("proposed_replace") or self.replace),
                                MORPHOLOGIES.get(str(morphology), morphology) if morphology
                                else (DEFINITE if split_article(pat)[0] else BARE),
                                amb.get("note_he", "")))
        return pats

    def continuation_guard(self) -> re.Pattern | None:
        """Matches the start of the name's second word, to spot partial names.

        "המוסד" followed by "לביטוח ..." is a longer form of the name that the
        plan did not list; it must not be renamed as a short reference.
        """
        has_article, head = split_article(self.find)
        words = head.split() if self.morphology == DEFINITE and has_article else self.find.split()
        if len(words) < 2:
            return None
        second = words[1]
        cores = {second[i:] for i in range(0, 3) if len(second) - i >= 3}
        alts = "|".join(sorted((_word_regex(c) for c in cores), key=len, reverse=True))
        return re.compile(f"^{GAP}[ולבהמכש]{{0,2}}(?:{alts})")

    def unedited_name(self, text: str, end: int) -> str:
        """After a short reference that the next word turns into a longer
        name ("המוסד" + "לביטוח…"): is it the full name, left unedited?

        "glued": the rest of the name follows with a Latin letter or digit
        stuck to it ("המוסד לביטוח לאומיwww.btl.gov.il").
        "variant": the rest of the name follows, written another way than
        the plan lists ("המוסד לביטוח הלאומי" when only "…לאומי" is planned).
        "line_end": only the start of the rest follows, and then the line or
        block ends ("המוסד לביטוח", with "לאומי" drawn elsewhere).
        "": anything else, e.g. another body ("המוסד לביטוח סוציאלי")."""
        rests: list[list[str]] = []
        for name in [self.find] + list(self.extra_variants):
            has_article, head = split_article(canonical(name))
            words = head.split() if (self.morphology == DEFINITE and has_article) else canonical(name).split()
            if len(words) < 2:
                continue
            rest = words[1:]  # "לביטוח לאומי"
            last = rest[-1][1:] if rest[-1].startswith("ה") and len(rest[-1]) > 3 else "ה" + rest[-1]
            # The rest as planned, with the article on its last word toggled
            # ("הלאומי"), and without the ל of its first word ("ביטוח").
            for cand in (rest, rest[:-1] + [last]):
                for form in (cand, [cand[0][1:]] + cand[1:] if cand[0].startswith("ל") and len(cand) > 1 else cand):
                    if form not in rests:
                        rests.append(form)
        tail = normalize(text[end:])
        for rest in rests:
            body = f"{OPT_GAP}{phrase_regex(' '.join(rest))}"
            if re.match(f"{body}[A-Za-z0-9]", tail):
                return "glued"
            if re.match(f"{body}{NOT_AFTER}", tail):
                return "variant"
        words = [w.strip(_FLOATING) for w in tail.split()]
        words = [w for w in words if w]
        if words and any(len(words) < len(rest) and words == rest[:len(words)] for rest in rests):
            return "line_end"
        return ""

    def exception_patterns(self) -> list[Pattern]:
        seen, out = set(), []
        for e in (list(ALWAYS_PROTECTED) if self.protect_law_names else []) + list(self.exceptions):
            e = canonical(e)
            if e and e not in seen:
                seen.add(e)
                # after a prefix too: «בדמי ביטוח לאומי» is «דמי ביטוח לאומי» (T6124)
                out.append(Pattern(self.id, "exception", e, e, PREFIXES))
        if (self.rule_type in ("replace_text", "rename_entity") and self.replace
                and canonical(normalize(self.replace)) != canonical(normalize(self.find)) and self._find_in_replace()):
            # "דואר" -> "דואר רשום", "6050" -> "*6050", "משרד הבריאות" -> "משרד
            # הבריאות והרווחה": text that already reads as the replacement is
            # done, never edited again (nor counted as left over). A rename
            # finds the new name after any prefix, as it finds the old one.
            morphology = (PREFIXES if self.morphology == PREFIXES else
                          self.morphology if self.rule_type == "rename_entity" else LITERAL)
            out.append(Pattern(self.id, "exception", self.replace, self.replace, morphology, "", self.whole_word,
                               self.digits_flexible))
        return out

    def _find_in_replace(self) -> bool:
        probe = Pattern(self.id, "probe", self.find, self.find,
                        PREFIXES if self.morphology == PREFIXES else LITERAL, "", self.whole_word,
                        self.digits_flexible)
        return probe.regex.search(normalize(self.replace)) is not None


UNEDITED_HE = {
    "glued": "השם הישן צמוד לטקסט אחר (למשל לכתובת אתר) ולא הוחלף – לבדיקה ידנית",
    "variant": "השם הישן כתוב בצורה שאינה בתוכנית ולא הוחלף – לבדיקה ידנית",
    "line_end": "השם הישן נחתך בסוף השורה ולא הוחלף – לבדיקה ידנית",
}


# An extra variant written without the article ("מוסד ביטוח לאומי") is still a
# definite name when a preposition carries the article (למוסד ביטוח לאומי).
BARE_AS_VARIANT = "he_definite_head"


def effective_morphology(pat: Pattern) -> str:
    """A he_definite_np find written without the article ("ועדת מכרזים",
    "ועדה") is a name the text uses with or without it: its prefix chain is
    kept and the replacement given as written (he_prefixes; the article
    moves only when the matched text writes it out, "הוועדה"), unless the
    replacement carries the article on its first word (then the rules of a
    definite name apply, as before)."""
    if (pat.morphology == DEFINITE and not split_article(pat.phrase)[0]
            and replacement_layout(pat.replace) != "head"):
        return PREFIXES
    return pat.morphology


def _inflect_for(pat: Pattern, m: re.Match) -> Inflection:
    morph = effective_morphology(pat)
    prefixed = bool(m.group("vav") or m.group("sh") or m.group("prep"))
    double = bool(m.group("dbl")) if pat.vav_head and prefixed else None
    if morph == PREFIXES:
        # The prefix chain stays as written; the article moves where the replacement's definiteness lives.
        return inflect(m.group("vav"), m.group("sh"), m.group("prep"), pat.replace, PREFIXES, double)
    if morph == BARE_AS_VARIANT:
        return inflect(m.group("vav"), m.group("sh"), m.group("prep"), pat.replace, DEFINITE, double)
    return inflect(m.group("vav"), m.group("sh"), m.group("prep"), pat.replace, morph, double)


def _span_hits(pat: Pattern, text: str):
    for m in pat.regex.finditer(text):
        yield m


def find_occurrences(text: str, rule: RenameRule) -> tuple[list[Occurrence], list[Occurrence]]:
    """Return (occurrences, protected) for one rule over one flow of text.

    Exceptions win over everything; the name and its variants win over
    ambiguous patterns; longer matches win over shorter ones.
    """
    if rule.morphology == ARABIC:
        # Not NFC: it composes alef, waw or ya with a following hamza or madda
        # (U+0653-0655) into one character, so every offset after it would point
        # one character early in the text the edit is made in. Folding ignores
        # those marks anyway; the quotes and dashes map one to one.
        return _find_arabic(text.translate(_QUOTES), rule)
    text = normalize(text)
    protected: list[Occurrence] = []
    blocked: list[tuple[int, int]] = []
    for pat in rule.exception_patterns():
        for m in _span_hits(pat, text):
            blocked.append((m.start(), m.end()))
            protected.append(Occurrence(rule.id, "exception", pat.phrase, m.start(), m.end(), m.group(0), "",
                                        canonical(m.group(0)), None, False, "exception", "חריג – לא משתנה"))

    candidates: list[tuple[int, int, int, Pattern, re.Match]] = []
    order = {"name": 0, "variant": 1, "ambiguous": 2}
    for pat in rule.patterns():
        for m in _span_hits(pat, text):
            candidates.append((m.start(), -(m.end() - m.start()), order[pat.kind], pat, m))
    candidates.sort(key=lambda c: (c[2] == 2, c[0], c[1], c[2]))

    taken: list[tuple[int, int]] = []
    out: list[Occurrence] = []
    guard = rule.continuation_guard()
    for start, _neg, _ord, pat, m in candidates:
        end = m.end()
        if any(s < end and start < e for s, e in blocked):
            continue
        if any(s < end and start < e for s, e in taken):
            continue
        inf = _inflect_for(pat, m)
        prefix = (m.group("vav") or "") + (m.group("sh") or "") + (m.group("prep") or "")
        needs = pat.kind == "ambiguous" or not inf.definite
        hints = _hints(text, start, end)
        kind = pat.kind
        replacement = inf.replacement
        unedited = ""
        if kind == "ambiguous" and guard is not None and guard.match(text[end:end + 40]):
            kind, replacement = "partial_name", None
            hints.append("partial_name")
            unedited = rule.unedited_name(text, end)
        if rule.legal_contexts in ("review", "keep") and "legal_context" in hints:
            needs = True
        if rule.rule_type == "delete_text" and replacement is not None:
            replacement = ""  # the prefix goes with the phrase it is attached to
        elif replacement is not None and "rev" in m.re.groupindex and m.group("rev") is not None:
            replacement = reverse_groups(replacement)  # shown the way the old number was
        note_he = pat.note_he
        if kind == "partial_name":
            note_he = UNEDITED_HE.get(unedited, "צורה ארוכה של השם שאינה מופיעה בתוכנית – לבדיקה")
        elif not note_he and inf.note == "bare_head":
            note_he = "השם מופיע בלי ה' הידיעה – יש להכריע לפי ההקשר"
        elif not note_he and inf.note == "indefinite_mem":
            note_he = "צורה לא מיודעת – יש להכריע לפי ההקשר"
        elif not note_he and inf.note == "construct_state":
            note_he = "לא ניתן לקבוע היכן ה' הידיעה בנוסח החדש (צירוף של כמה מילים) – יש להכריע"
        checked = ""
        if (replacement is not None and rule.rule_type != "delete_text" and pat.morphology != LITERAL
                and not pat.digits_flexible
                and replacement not in grammar.acceptable(prefix, pat.replace, keeps_prefixes(effective_morphology(pat)),
                                                          len(pat.phrase.split()) > 1)):
            checked = grammar.REASON_HE
        out.append(Occurrence(
            rule.id, kind, pat.phrase, start, end, m.group(0), prefix,
            prefix + (m.group("dbl") or "") + canonical(pat.head)
            if pat.morphology not in (LITERAL, PREFIXES) and not pat.digits_flexible else canonical(m.group(0)),
            replacement, needs, inf.note, note_he, hints, rule.delete_scope,
            rule.pair_index, rule.find if rule.pair_index is not None else "", unedited, checked,
        ))
        taken.append((start, end))
    out.sort(key=lambda o: o.start)
    return out, protected


def _find_arabic(text: str, rule: RenameRule) -> tuple[list[Occurrence], list[Occurrence]]:
    """An Arabic phrase (ar_proclitics): matched on folded text, the span and
    the proclitics mapped back to the source, the replacement inflected."""
    from . import arabic

    protected: list[Occurrence] = []
    blocked: list[tuple[int, int]] = []
    exceptions = list(rule.exceptions)
    if rule.replace and rule.find and arabic.fold_text(rule.find) != arabic.fold_text(rule.replace) \
            and arabic.find(rule.replace, rule.find):
        # «التأمين» -> «مؤسسة التأمين»: text that already reads as the
        # replacement is done, never edited again (as in Hebrew).
        exceptions.append(rule.replace)
    for phrase in exceptions:
        for m in arabic.find(text, phrase):
            blocked.append((m.start, m.end))
            protected.append(Occurrence(rule.id, "exception", phrase, m.start, m.end, m.text, "",
                                        canonical(m.text), None, False, "exception", "חריג – לא משתנה"))
    out: list[Occurrence] = []
    if not rule.find:
        return out, protected
    for m in arabic.find(text, rule.find):
        if any(s < m.end and m.start < e for s, e in blocked):
            continue
        replacement = "" if rule.rule_type == "delete_text" else arabic.inflect(m, arabic.respell(rule.replace, m.text))
        hints = ["line_break"] if "\n" in m.text else []
        out.append(Occurrence(
            rule.id, "name", rule.find, m.start, m.end, m.text, m.conj + m.prep, arabic.inflect(m, rule.find),
            replacement, False, "", "", hints, rule.delete_scope, rule.pair_index,
            rule.find if rule.pair_index is not None else "",
        ))
    return out, protected


def _hints(text: str, start: int, end: int) -> list[str]:
    hints = []
    before = text[max(0, start - 60):start]
    if _LEGAL_WORDS.search(before.split("\u2029")[-1]):
        hints.append("legal_context")
    if "\n" in text[start:end]:
        hints.append("line_break")
    return hints


def context_window(text: str, start: int, end: int, words: int = 12) -> dict:
    """The occurrence with up to `words` words on each side, within its block."""
    block_start = text.rfind("\u2029", 0, start) + 1
    block_end = text.find("\u2029", end)
    block_end = len(text) if block_end < 0 else block_end
    before = text[block_start:start].split()
    after = text[end:block_end].split()
    return {
        "before": " ".join(before[-words:]),
        "match": canonical(text[start:end]),
        "after": " ".join(after[:words]),
    }


def occurrence_id(rule_id: str, location: str, start: int, matched: str) -> str:
    digest = hashlib.sha1(f"{rule_id}|{location}|{start}|{canonical(matched)}".encode("utf-8")).hexdigest()[:12]
    return f"{rule_id}-{digest}"


def apply_to_text(text: str, rule: RenameRule, decisions: dict[str, str] | None = None,
                  location: str = "") -> tuple[str, list[Occurrence]]:
    """Plain-text application (for tests and for formats without geometry)."""
    occs, _ = find_occurrences(text, rule)
    decisions = decisions or {}
    out, pos, applied = [], 0, []
    for o in occs:
        oid = occurrence_id(rule.id, location, o.start, o.text)
        decision = decisions.get(oid)
        do = decision == "replace" if o.needs_decision else decision != "keep"
        if not do or o.replacement is None or o.grammar:
            continue
        out.append(text[pos:o.start])
        out.append(o.replacement)
        pos = o.end
        applied.append(o)
    out.append(text[pos:])
    return "".join(out), applied


def rule_from_plan(rule: dict) -> RenameRule:
    return RenameRule(
        id=str(rule.get("id") or "r"),
        find=canonical(rule.get("find") or ""),
        replace=canonical(rule.get("replace") or ""),
        morphology=rule.get("morphology") or DEFINITE,
        extra_variants=[canonical(v) for v in rule.get("extra_variants") or [] if canonical(v)],
        exceptions=[canonical(v) for v in rule.get("exceptions") or [] if canonical(v)],
        ambiguous=[a for a in rule.get("ambiguous") or [] if isinstance(a, dict)],
        legal_contexts=(rule.get("legal_contexts") or "replace"),
    )


def rules_from_generic(rule: dict) -> list[RenameRule]:
    """replace_text / delete_text: one RenameRule per find (and replace) pair.

    replace_text: {"pairs": [{"find", "replace"}], "morphology": "none" |
    "he_prefixes" | "he_definite_np", "whole_word", "digits_flexible",
    "exceptions", "ambiguous"}; a single top-level find/replace works too.
    delete_text: {"find" | "finds", "scope": "span" | "line", same options}.
    """
    rtype = rule.get("type")
    morphology = MORPHOLOGIES.get(str(rule.get("morphology") or "none"))
    if morphology is None:
        raise ValueError(f"unknown morphology {rule.get('morphology')!r}")
    if rtype == "delete_text":
        finds = rule.get("finds") or ([rule.get("find")] if rule.get("find") else [])
        pairs = [{"find": f, "replace": ""} for f in finds]
    else:
        pairs = list(rule.get("pairs") or [])
        if rule.get("find"):
            pairs.append({"find": rule.get("find"), "replace": rule.get("replace")})
    for amb in rule.get("ambiguous") or []:
        if isinstance(amb, dict) and amb.get("morphology") and str(amb["morphology"]) not in MORPHOLOGIES:
            raise ValueError(f"unknown morphology {amb['morphology']!r} for ambiguous {amb.get('pattern')!r}")
    out = []
    for index, pair in enumerate(pairs):
        if not isinstance(pair, dict):
            continue
        out.append(RenameRule(
            id=str(rule.get("id") or "r"),
            find=canonical(str(pair.get("find") or "")),
            replace=canonical(str(pair.get("replace") or "")),
            morphology=morphology,
            exceptions=[canonical(v) for v in rule.get("exceptions") or [] if canonical(v)],
            ambiguous=[a for a in rule.get("ambiguous") or [] if isinstance(a, dict)],
            legal_contexts=(rule.get("legal_contexts") or "replace"),
            whole_word=bool(rule.get("whole_word", True)),
            digits_flexible=bool(rule.get("digits_flexible", False)),
            protect_law_names=False,
            rule_type=str(rtype),
            delete_scope=str(rule.get("scope") or "span") if rtype == "delete_text" else "",
            pair_index=index,
        ))
    return out
