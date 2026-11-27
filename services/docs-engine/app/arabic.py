"""Arabic matching: the same name however a PDF or Word file writes it.

Text is matched on a folded copy, with a map back to the source characters,
so an edit lands on exactly the glyphs that were matched:

- presentation forms (U+FB50..U+FDFF, U+FE70..U+FEFF) are folded with NFKC
  to the letters they show (ﻣﺆﺳﺴﺔ -> مؤسسة, ﻻ -> لا);
- harakat and other marks (shadda, sukun, tanwin, dagger alef, Quranic
  marks), tatweel and bidi format characters are dropped;
- alef and hamza forms are unified: أ إ آ ٱ -> ا, ؤ -> و, ئ -> ي, and
  alef maqsura ى -> ي.

A phrase matches whatever its words are split into by a PDF's extraction
(«مؤ سسة», «الوطن ي»: one optional space between any two letters of a word;
any whitespace, one line break included, between words) and with its
proclitics: a conjunction و or ف, then a preposition ب, ل or ك. Before the
article ال, ل fuses with it into لل («للتأمين»). The replacement is built
from the plan's replacement with the matched proclitics:

    مؤسسة التأمين الوطني   -> التأمين الوطني
    لمؤسسة التأمين الوطني  -> للتأمين الوطني
    بمؤسسة التأمين الوطني  -> بالتأمين الوطني
    ومؤسسة التأمين الوطني  -> والتأمين الوطني

PDFs are read in logical order by the text model (glyph positions decide
it), so a visual-order text layer is matched like any other.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

LETTERS = "\u0621-\u064a\u066e-\u06d3\u06fa-\u06ff"
_LETTER = re.compile(f"[{LETTERS}]")
_MARK = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]")
_FORMAT = set("\u200c\u200d\u200e\u200f\u061c\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
_UNIFY = str.maketrans({"\u0623": "\u0627", "\u0625": "\u0627", "\u0622": "\u0627", "\u0671": "\u0627",
                        "\u0624": "\u0648", "\u0626": "\u064a", "\u0649": "\u064a"})
CONJ = "وف"
PREP = "بلك"
ARTICLE = "ال"
# one optional space inside a word (an extraction split), any gap between words
_IN_WORD = "[ \\t\\u00a0]?"
_GAP = "(?:[ \\t\\u00a0]*\\n?[ \\t\\u00a0]*)"


def is_arabic(text: str) -> bool:
    return any("\u0600" <= c <= "\u06ff" or "\ufb50" <= c <= "\ufdff" or "\ufe70" <= c <= "\ufefc" for c in text)


def language_of(text: str) -> str:
    """"ar", "he" or "other": the script of a matched surface."""
    if is_arabic(text):
        return "ar"
    if any("\u0590" <= c <= "\u05ff" for c in text):
        return "he"
    return "other"


def fold_char(ch: str) -> str:
    """One source character as it is matched: "" when it is dropped."""
    if "\ufb50" <= ch <= "\ufdff" or "\ufe70" <= ch <= "\ufefc":
        ch = unicodedata.normalize("NFKC", ch)
    return "".join(x.translate(_UNIFY) for x in ch if not _MARK.match(x) and x not in _FORMAT)


def fold(text: str) -> tuple[str, list[int]]:
    """The folded text, and for each of its characters the index of the
    source character it comes from."""
    out: list[str] = []
    index: list[int] = []
    for i, ch in enumerate(text):
        for x in fold_char(ch):
            out.append(x)
            index.append(i)
    return "".join(out), index


def fold_text(text: str) -> str:
    return fold(text)[0]


def _word(word: str) -> str:
    return _IN_WORD.join(re.escape(c) for c in word)


@dataclass
class Match:
    start: int  # in the source text
    end: int
    text: str  # the source text matched
    conj: str  # و or ف, or ""
    prep: str  # ب, ل or ك, or ""
    fused: bool  # ل fused with the article: «للتأمين»


def phrase_regex(phrase: str) -> re.Pattern:
    """The folded phrase with its proclitics, over folded text."""
    words = fold_text(" ".join(phrase.split())).split()
    if not words:
        raise ValueError("empty phrase")
    first, rest = words[0], words[1:]
    tail = "".join(_GAP + _word(w) for w in rest)
    if first.startswith(ARTICLE) and len(first) > 2:
        stem = _word(first[2:])
        head = (f"(?:(?P<conj>[{CONJ}])?(?:(?P<prep>[بك])?{_word(ARTICLE)}|(?P<lam>ل){_IN_WORD}ل)"
                f"{_IN_WORD}{stem})")
    else:
        head = f"(?:(?P<conj>[{CONJ}])?(?P<prep>[{PREP}])?{_word(first)})"
    return re.compile(f"(?<![{LETTERS}]){head}{tail}(?![{LETTERS}])")


def find(text: str, phrase: str) -> list[Match]:
    """Every occurrence of `phrase` in `text`, with the source span."""
    folded, index = fold(text)
    out = []
    for m in phrase_regex(phrase).finditer(folded):
        start = index[m.start()]
        end = index[m.end() - 1] + 1
        while end < len(text) and fold_char(text[end]) == "" and not text[end].isspace():
            end += 1  # the marks on the last letter go with it
        groups = m.groupdict()
        prep = groups.get("prep") or ("ل" if groups.get("lam") else "")
        out.append(Match(start, end, text[start:end], groups.get("conj") or "", prep, bool(groups.get("lam"))))
    return out


def respell(replace: str, matched: str) -> str:
    """The replacement with each word the matched text also has (the same
    after folding) written as the matched text writes it: a rename keeps the
    document's own spelling of the words it keeps (its hamza, its marks).
    «مؤسسة التامين الوطني» -> «التامين الوطني», whatever the plan's hamza."""
    source = [fold_presentation(w) for w in matched.split()]
    out = []
    for w in replace.split():
        f = fold_text(w)
        out.append(next((s for s in source if fold_text(s) == f), w))
    return " ".join(out)


def inflect(m: Match, replace: str) -> str:
    """The replacement with the matched proclitics, the article fused after ل."""
    replace = " ".join(replace.split())
    if not replace:
        return ""
    if m.prep == "ل" and replace.startswith(ARTICLE):
        return m.conj + "لل" + replace[2:]
    return m.conj + m.prep + replace


# ---------------------------------------------------------------- writing
#
# A PDF draws Arabic as shaped glyphs: each letter in the form its neighbours
# give it (isolated, final, initial, medial), and lam + alef as one ligature.
# New text is shaped here, from Unicode's own tables: the presentation forms
# (U+FB50..U+FDFF, U+FE70..U+FEFF) decompose to <form> letter, which gives
# every letter's forms and so its joining type.

FORMS = ("isolated", "final", "initial", "medial")
LAM = "\u0644"
ALEFS = "\u0622\u0623\u0625\u0627"  # lam + one of these is always one ligature


def _shaping_tables() -> tuple[dict[tuple[str, str], str], dict[str, str]]:
    pres: dict[tuple[str, str], str] = {}
    for lo, hi in ((0xFE70, 0xFEFF), (0xFB50, 0xFDFF)):  # the basic block first: its forms win
        for cp in range(lo, hi + 1):
            dec = unicodedata.decomposition(chr(cp))
            if not dec.startswith("<"):
                continue
            tag, *codes = dec.split()
            form = tag[1:-1]
            if form not in FORMS or not codes:
                continue
            base = "".join(chr(int(c, 16)) for c in codes)
            if len(base) == 1 or (len(base) == 2 and base[0] == LAM and base[1] in ALEFS):
                pres.setdefault((base, form), chr(cp))
    joining: dict[str, str] = {}
    for base, form in pres:
        if len(base) != 1:
            continue
        if form in ("initial", "medial"):
            joining[base] = "D"  # dual-joining
        elif form == "final" and joining.get(base) != "D":
            joining[base] = "R"  # joins the letter before it only
        else:
            joining.setdefault(base, "U")
    joining["\u0640"] = "C"  # tatweel joins on both sides
    joining["\u200d"] = "C"
    return pres, joining


PRESENTATION, JOINING = _shaping_tables()
FORM_OF: dict[str, tuple[str, str]] = {v: k for k, v in PRESENTATION.items()}


def joining_type(ch: str) -> str:
    """D, R, C (joining), T (transparent: marks) or U (non-joining)."""
    t = JOINING.get(ch)
    if t is not None:
        return t
    if unicodedata.category(ch) in ("Mn", "Me") or (unicodedata.category(ch) == "Cf" and ch != "\u200c"):
        return "T"
    return "U"


@dataclass
class Glyph:
    start: int  # the letters it shows, in the logical text
    end: int
    char: str  # the presentation form drawn (or the character itself)
    form: str | None  # isolated | final | initial | medial; None: not shaped


def shape(text: str) -> list[Glyph]:
    """The glyphs `text` (logical order) is drawn with, in logical order.
    Marks are their own glyphs; format characters draw nothing."""
    n = len(text)
    types = [joining_type(c) for c in text]

    def joins_before(i: int) -> bool:  # the letter before i joins forward
        j = i - 1
        while j >= 0 and types[j] == "T":
            j -= 1
        return j >= 0 and types[j] in ("D", "C")

    def joins_after(i: int, step: int = 1) -> bool:  # the letter after i joins backward
        j = i + step
        while j < n and types[j] == "T":
            j += 1
        return j < n and types[j] in ("R", "D", "C")

    out: list[Glyph] = []
    i = 0
    while i < n:
        c, t = text[i], types[i]
        if t in ("U", "T"):
            if not (unicodedata.category(c) == "Cf"):
                out.append(Glyph(i, i + 1, c, None))
            i += 1
            continue
        before = t in ("R", "D", "C") and joins_before(i)
        if c == LAM and i + 1 < n and text[i + 1] in ALEFS:
            form = "final" if before else "isolated"
            lig = PRESENTATION.get((text[i:i + 2], form))
            if lig is not None:
                out.append(Glyph(i, i + 2, lig, form))
                i += 2
                continue
        after = t in ("D", "C") and joins_after(i)
        form = "medial" if before and after else "final" if before else "initial" if after else "isolated"
        pres = PRESENTATION.get((c, form))
        if pres is None and form in ("medial", "initial"):  # a letter that never joins forward
            form = "final" if before else "isolated"
            pres = PRESENTATION.get((c, form))
        out.append(Glyph(i, i + 1, pres or c, form if pres else None))
        i += 1
    return out


def shaped(text: str) -> str:
    """`text` in presentation forms (logical order)."""
    return "".join(g.char for g in shape(text))


def unshapeable(text: str) -> list[str]:
    """Arabic letters whose forms Unicode does not list (the shaper cannot
    tell how they join): text with them is never written."""
    return sorted({c for c in text if "\u0600" <= c <= "\u06ff" and unicodedata.category(c) == "Lo"
                   and c not in JOINING})


def has_marks(text: str) -> bool:
    """Harakat and other combining marks: their placement over a letter is
    the font's (GPOS), which a PDF edit cannot reproduce."""
    return any(unicodedata.category(c) == "Mn" and "\u0600" <= c <= "\u06ff" for c in text)


def fold_presentation(text: str) -> str:
    """Presentation forms as the letters they show (ﻣ -> م, ﻻ -> لا); all
    else as it is."""
    return "".join(unicodedata.normalize("NFKC", c) if "\ufb50" <= c <= "\ufdff" or "\ufe70" <= c <= "\ufefc"
                   else c for c in text)


def same_letters(a: str, b: str) -> bool:
    """Two glyphs' letters as matching compares them (alef and hamza forms
    unified, marks ignored)."""
    return fold_text(a) == fold_text(b)
