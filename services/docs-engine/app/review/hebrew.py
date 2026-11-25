"""Logical-order Hebrew from a PDF text layer.

Some form generators embed Hebrew fonts with a private encoding: every
letter sits 0x330 below its Unicode code point (U+02A0..U+02BA for א..ת) and
the glyphs of a word are written in visual (left-to-right) order. A text
extractor then reports "ʱʴʥʨ" where a reader sees "טופס". Words in such a
font are mapped back to Hebrew and reversed; everything else is left as the
extractor gave it.
"""

from __future__ import annotations

OFFSET_FIRST = 0x02A0
OFFSET_LAST = 0x02BA
OFFSET = 0x0330

# Glyph 0x03 stands for a space in these fonts.
SPACE_GLYPHS = {"\x03": " "}


def is_offset_letter(ch: str) -> bool:
    return OFFSET_FIRST <= ord(ch) <= OFFSET_LAST


def _decode_char(ch: str) -> str:
    code = ord(ch)
    if OFFSET_FIRST <= code <= OFFSET_LAST:
        return chr(code + OFFSET)
    # The same fonts report punctuation and digits by glyph index in the
    # standard TrueType order, where index + 29 is the ASCII character
    # (3 space, 15 comma, 16 hyphen, 17 full stop, 18 slash, 19.. digits).
    if 0x03 <= code <= 0x1F:
        return chr(code + 29)
    return ch


def decode_chars(text: str) -> str:
    """Offset letters mapped back to Hebrew, in the order they were given."""
    return "".join(_decode_char(ch) for ch in text)


def decode_word(word: str) -> tuple[str, bool]:
    """A word extracted as one string, in logical order, and whether it was
    offset-encoded. Offset fonts are always drawn visually, so their words
    are reversed; for anything else see `prepare.page_words`, which decides
    the order from where each character was drawn."""
    if not any(is_offset_letter(ch) for ch in word):
        return decode_chars(word), False
    return decode_chars(word)[::-1], True


def reading_order(chars: list[tuple[str, float]]) -> str:
    """One word's characters, given as (char, x0), in the order a reader reads them.

    A word with Hebrew in it is read right to left by where its glyphs sit,
    whatever order they were stored in; runs of digits and Latin inside it
    keep their own left-to-right order ("01/11/2026", "M2"). A word without
    Hebrew is read left to right.
    """
    if not chars:
        return ""
    if not any(is_hebrew(ch) for ch, _ in chars):
        return "".join(ch for ch, _ in sorted(chars, key=lambda item: item[1]))
    ordered = [ch for ch, _ in sorted(chars, key=lambda item: -item[1])]
    out: list[str] = []
    run: list[str] = []
    for ch in ordered:
        if is_hebrew(ch) or ch in _MIRRORED:
            if run:
                out.extend(reversed(run))
                run = []
            out.append(_MIRRORED.get(ch, ch))
        else:
            run.append(ch)
    out.extend(reversed(run))
    return "".join(out)


# Brackets read mirrored inside right-to-left text.
_MIRRORED = {"(": ")", ")": "(", "[": "]", "]": "[", "<": ">", ">": "<"}


def is_hebrew(text: str) -> bool:
    return any("\u0590" <= ch <= "\u05FF" for ch in text)


def join_line(words: list[tuple[float, str]]) -> str:
    """One line's words, given as (x0, text), in reading order.

    A line with Hebrew in it reads right to left; anything else left to
    right. Numbers and Latin runs inside a Hebrew line keep their own
    order, which is how a reader copies them.
    """
    if any(is_hebrew(text) for _, text in words):
        ordered = sorted(words, key=lambda item: -item[0])
    else:
        ordered = sorted(words, key=lambda item: item[0])
    return " ".join(text for _, text in ordered if text.strip())
