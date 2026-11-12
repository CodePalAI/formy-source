"""Visual order for new right-to-left text, in the file's bracket convention.

A bracket inside right-to-left text is drawn mirrored: the glyph at the left
end of "(סריקה)" looks like "(" but is logically the closing ")". PDF
producers disagree on which character that glyph's code maps to:

- "logical" (Word's own PDF export): the code reads ")", its logical value.
  New text is encoded by logical value and the font's code for ")" already
  draws the mirrored glyph.
- "visual" (printer drivers such as Bullzip and PScript): the code reads
  "(", what the glyph looks like. New text is encoded by appearance.

The text model reads neither convention back as true logical text (it does
not mirror), so the QA compares new text in the same "extraction view".
"""

from __future__ import annotations

from bidi import algorithm as _alg

LOGICAL = "logical"
VISUAL = "visual"


def _resolved(text: str) -> dict:
    storage = _alg.get_empty_storage()
    storage["base_level"] = 1
    storage["base_dir"] = "R"
    _alg.get_embedding_levels(text, storage, False, False)
    _alg.explicit_embed_and_overrides(storage, False)
    _alg.resolve_weak_types(storage, False)
    _alg.resolve_neutral_types(storage, False)
    _alg.resolve_implicit_levels(storage, False)
    return storage


def visual(text: str, convention: str = VISUAL) -> str:
    """Left-to-right glyph order of `text` in a right-to-left paragraph, as
    the characters to look up in the file's fonts."""
    storage = _resolved(text)
    _alg.reorder_resolved_levels(storage, False)
    if convention != LOGICAL:
        _alg.apply_mirroring(storage, False)
    return "".join(ch["ch"] for ch in storage["chars"])


def mirrored_in_rtl(text: str) -> set[int]:
    """Logical indexes of the characters drawn with a mirrored glyph."""
    storage = _resolved(text)
    return {i for i, ch in enumerate(storage["chars"])
            if ch["level"] % 2 == 1 and _alg.mirrored(ch["ch"]) and ch["ch"] in _alg.MIRRORED}


def extraction_view(text: str, convention: str) -> str:
    """`text` as the text model reads it back from a file in `convention`:
    logical order, with right-to-left brackets mirrored in visual files."""
    if convention == LOGICAL:
        return text
    flip = mirrored_in_rtl(text)
    return "".join(_alg.MIRRORED.get(c, c) if i in flip else c for i, c in enumerate(text))


def swap_map(chars: set[str]) -> dict[str, str]:
    """Mirror pairs among `chars`, for a font that must draw a logical
    character with its mirrored glyph."""
    return {c: _alg.MIRRORED[c] for c in chars if c in _alg.MIRRORED}
