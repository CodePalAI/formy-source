"""Writing Arabic into a PDF line (0.5.3.7).

A PDF draws Arabic as shaped glyphs: every letter in the form its neighbours
give it, from codes that differ font by font and subset by subset. Three
rules keep an Arabic edit exact:

1. Only what changes is drawn. The old and the new text are compared glyph
   by glyph (letter and form, alef and hamza forms alike, marks aside); the
   glyphs they share at either end stay the document's own, moved like the
   rest of the line. «مؤسسة التأمين الوطني» -> «التأمين الوطني» deletes one
   word; «لمؤسسة التأمين» -> «للتأمين» draws one medial lam. So the words a
   rename keeps keep the document's spelling, marks and glyphs.
2. A glyph is chosen by the form it must have, and a code's form is learned
   from the document's own text: each Arabic glyph the file draws, read in
   context, says which code draws which letter in which form. The ToUnicode
   map's presentation forms are not trusted for that: some producers label
   initial forms as isolated.
3. When the document's font has no code for a needed form, the changed words
   are written whole in a bundled OFL Arabic font (Noto Sans Arabic, or Noto
   Naskh Arabic for serif text), and the QA marks the document for a look
   (check `arabic_glyphs`).
"""

from __future__ import annotations

import collections
import os
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from .. import arabic
from . import bidiutil
from . import fonts as fl
from .pagecontent import PageContent
from .textmodel import Char, DocModel, SPACE_CHARS

FALLBACK_NOTE_HE = "מילה בערבית נכתבה בגופן חלופי, כי בגופן של המסמך חסרה צורת אות. כדאי לבדוק את השורה"
FALLBACK_PREFIX = "FyArabic"
ASSETS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
# a code is taken for a form when at least this share of its sightings are that form
MIN_SHARE = 0.75


def is_mark(c: str) -> bool:
    return unicodedata.category(c) in ("Mn", "Me")


@dataclass
class Token:
    letters: str  # the letters the glyph shows (presentation forms folded): "ل", "لا", " "
    form: str | None  # isolated | final | initial | medial; None: not a shaped letter
    chars: list[Char] = field(default_factory=list)  # its source characters (none for an inferred space)


def tokens(seq: list[Char | None]) -> list[Token]:
    """A run of a line in logical order as the glyphs it shows, each letter's
    form from its neighbours. Marks ride on their letter and are left out,
    with the gaps the extraction reads beside them; an inferred space (None)
    and a space glyph are a space."""
    items: list[Char | None] = []
    for k, c in enumerate(seq):
        if c is not None and is_mark(c.c):
            continue
        if c is None and any(0 <= j < len(seq) and seq[j] is not None and is_mark(seq[j].c) for j in (k - 1, k + 1)):
            continue
        items.append(c)
    text: list[str] = []
    owner: list[int] = []
    for k, c in enumerate(items):
        s = " " if c is None or c.c in SPACE_CHARS else arabic.fold_presentation(c.c)
        for ch in s:
            text.append(ch)
            owner.append(k)
    joined = "".join(text)
    out = []
    for g in arabic.shape(joined):
        ks = sorted(set(owner[g.start:g.end]))
        out.append(Token(joined[g.start:g.end], g.form, [items[k] for k in ks if items[k] is not None]))
    return out


def _same(a: Token, b: Token) -> bool:
    if a.form != b.form:
        return False
    if a.form is None:
        return a.letters == b.letters or (a.letters.isspace() and b.letters.isspace())
    return arabic.same_letters(a.letters, b.letters)


@dataclass
class Edit:
    """The part of an Arabic occurrence that changes on one line."""

    chars: list[Char]  # the old characters to remove (marks on them included)
    text: str  # the new text drawn in their place (logical order; "" deletes)
    written: str  # the whole line part as it will read: kept + new, logical
    # each new glyph's letters and form, shaped with the letters it joins:
    # the medial lam of «للتأمين» is medial though drawn alone
    glyphs: list = field(default_factory=list)


def minimal_edit(seq: list[Char | None], new_text: str, line_chars: list[Char],
                 whole_words: bool = False) -> Edit | None:
    """The smallest change that turns the occurrence `seq` (its characters in
    logical order, None for an inferred space) into `new_text`; None when the
    two share nothing to keep or the change cannot be cut out of the line
    (the caller then replaces the whole occurrence). `whole_words`: the
    change widened to the words it touches (written in another font, a word
    is never half one font, half another)."""
    old = tokens(seq)
    new = [Token(new_text[g.start:g.end], g.form) for g in arabic.shape(new_text) if not is_mark(g.char)]
    i = 0
    while i < min(len(old), len(new)) and _same(old[i], new[i]):
        i += 1
    j = 0
    while j < min(len(old), len(new)) - i and _same(old[len(old) - 1 - j], new[len(new) - 1 - j]):
        j += 1
    if whole_words:
        # the kept ends are the same tokens in both: their word bounds agree
        def space(k: int) -> bool:
            return 0 <= k < len(old) and old[k].letters.isspace()

        while i > 0 and not space(i - 1) and not space(i):
            i -= 1
        while j > 0 and not space(len(old) - j) and not space(len(old) - j - 1):
            j -= 1
    mid_old = old[i:len(old) - j]
    mid_new = new[i:len(new) - j]
    if not mid_old and not mid_new:
        return Edit([], "", _reading(old))
    # a deletion takes no space with it: the editor removes one next to it
    if not mid_new:
        while mid_old and mid_old[0].letters.isspace():
            mid_old = mid_old[1:]
        while mid_old and mid_old[-1].letters.isspace():
            mid_old = mid_old[:-1]
    chars = [c for t in mid_old for c in t.chars]
    if not chars:
        return None  # nothing drawn to anchor the new text on (an insertion)
    # (the marks drawn over the letters that go are found by their glyphs: editor._mark_glyphs)
    text = "".join(t.letters for t in mid_new)
    written = _reading(old[:i]) + text + _reading(old[len(old) - j:])
    return Edit(chars, text, " ".join(written.split()), [(t.letters, t.form) for t in mid_new])


def _reading(toks: list[Token]) -> str:
    return "".join(t.letters for t in toks)


class ArabicGlyphs:
    """Which code draws each letter form, per font, learned from the text the
    document itself draws with that font (read in context: never from the
    ToUnicode map's presentation forms, which some producers get wrong)."""

    def __init__(self, doc: pymupdf.Document, model: DocModel):
        self.doc = doc
        self.model = model
        self.votes: dict[int, dict[tuple[str, str], collections.Counter]] = {}
        self.read_as: dict[tuple[int, int], str] = {}  # (font xref, code) -> the character MuPDF reads
        self.learned: set[int] = set()

    def _learn(self, pno: int) -> None:
        if pno in self.learned:
            return
        self.learned.add(pno)
        page = self.doc[pno]
        fonts = fl.PageFonts(self.doc, page)
        xref_of = {res: xref for xref, res, _b in fonts.entries}
        content = PageContent(self.doc, page, fonts)
        for seg in self.model.pages[pno].segments:
            if not any(arabic.is_arabic(c.c) for c in seg.chars):
                continue
            for tok in tokens(seg.logical):
                if tok.form is None or len(tok.chars) != 1:
                    continue
                c = tok.chars[0]
                ref = content.locate(c)
                if ref is None or ref.resource not in xref_of:
                    continue
                label = content.unicode_of.get(ref.resource, {}).get(ref.code)
                if label is not None and arabic.fold_presentation(label) != tok.letters:
                    continue  # a ligature or a glyph read as something else
                xref = xref_of[ref.resource]
                v = self.votes.setdefault(xref, {})
                v.setdefault((tok.letters, tok.form), collections.Counter())[ref.code] += 1
                self.read_as.setdefault((xref, ref.code), c.c)

    def code(self, xref: int, letters: str, form: str, page: int) -> tuple[int | None, str | None]:
        """The code that draws `letters` in `form` with font `xref`, and the
        character it reads back as; (None, None) when the document never
        draws that form with it. This page first, then the others."""
        self._learn(page)
        got = self._resolve(xref, letters, form)
        if got is None:
            for pno in range(self.doc.page_count):
                if pno not in self.learned and any(f[0] == xref for f in self.doc[pno].get_fonts(full=True)):
                    self._learn(pno)
            got = self._resolve(xref, letters, form)
        return (got, self.read_as.get((xref, got))) if got is not None else (None, None)

    def _resolve(self, xref: int, letters: str, form: str) -> int | None:
        v = self.votes.get(xref, {})
        seen = v.get((letters, form))
        if not seen:
            return None
        for code, n in seen.most_common():
            total = sum(c.get(code, 0) for (lt, _f), c in v.items() if lt == letters)
            if n >= MIN_SHARE * total:
                return code
        return None


def fallback_path(serif: bool, bold: bool) -> str | None:
    family = "NotoNaskhArabic" if serif else "NotoSansArabic"
    name = f"{family}-{'Bold' if bold else 'Regular'}.ttf"
    for p in (os.environ.get("DOCS_ENGINE_ARABIC_FONT_DIR", ""), str(ASSETS), "/usr/share/fonts/truetype/noto",
              "/usr/share/fonts/noto", "/usr/share/fonts/opentype/noto"):
        if p and os.path.isfile(os.path.join(p, name)):
            return os.path.join(p, name)
    return None


def is_serif(font_name: str) -> bool:
    n = font_name.lower()
    return any(k in n for k in ("times", "naskh", "traditional", "simplified", "arabictypesetting", "amiri",
                                "scheherazade", "david", "narkis", "frank", "serif"))


def embed_fallback(doc: pymupdf.Document, page: pymupdf.Page, chars: set[str], serif: bool,
                   bold: bool) -> fl.FontInfo | None:
    """A subset of the bundled Arabic font with `chars` (presentation forms,
    spaces), on the page under a fresh FyArabic* resource; its ToUnicode
    reads each glyph back as the presentation form drawn."""
    path = fallback_path(serif, bold)
    chars = {c for c in chars if c.strip()}
    if path is None or not chars:
        return None
    try:
        from fontTools import subset as ft_subset
        from fontTools.ttLib import TTFont
    except ImportError:  # pragma: no cover
        return None
    probe_full = pymupdf.Font(fontfile=path)
    if not all(probe_full.has_glyph(ord(c)) for c in chars):
        return None
    font = TTFont(path, recalcTimestamp=False)  # head.modified from the file, not the clock: the same bytes every run
    opts = ft_subset.Options()
    opts.layout_features = []
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.drop_tables += ["FFTM"]
    sub = ft_subset.Subsetter(opts)
    sub.populate(unicodes=[ord(c) for c in chars | {" "}])
    sub.subset(font)
    import io

    buf = io.BytesIO()
    font.save(buf)
    data = buf.getvalue()
    used = {f[4] for f in page.get_fonts(full=True)}
    resource, n = FALLBACK_PREFIX, 2
    while resource in used:
        resource, n = f"{FALLBACK_PREFIX}{n}", n + 1
    xref = page.insert_font(fontname=resource, fontbuffer=data)
    from . import fallback, surgery

    fallback.identity_cid_map(doc, xref)
    probe = pymupdf.Font(fontbuffer=data)

    metrics = surgery.load_metrics(doc, xref)
    from_unicode, widths = {}, {}
    for c in chars | {" "}:
        gid = probe.has_glyph(ord(c))
        if not gid:
            if c == " ":
                continue
            return None
        from_unicode[c] = gid
        declared = metrics.widths.get(gid) if metrics is not None else None
        widths[gid] = float(declared) if declared is not None else probe.glyph_advance(ord(c)) * 1000.0
    to_unicode = {g: c for c, g in from_unicode.items()}
    fallback._set_to_unicode(doc, xref, to_unicode)
    base = doc.xref_get_key(xref, "BaseFont")[1].lstrip("/") or probe.name
    info = fl.FontInfo(xref, resource, base, "Type0", 2, to_unicode, widths, 0.0)
    info.from_unicode = from_unicode
    return info


def presentation(glyphs: list[tuple[str, str | None]]) -> str:
    """One character per glyph: the presentation form of each shaped letter."""
    return "".join(arabic.PRESENTATION.get((lt, form), lt) if form else lt for lt, form in glyphs)


def glyphs_of(text: str) -> list[tuple[str, str | None]]:
    """`text` shaped on its own: (letters, form) per glyph, marks left out."""
    return [(text[g.start:g.end], g.form) for g in arabic.shape(text) if not is_mark(g.char)]


def visual_order(text: str, convention: str) -> list[int]:
    """Indexes of `text` (one character per glyph) left to right on the page,
    in a right-to-left line: the bidi algorithm's order."""
    storage = bidiutil._resolved(text)
    levels = [ch["level"] for ch in storage["chars"]]
    order = list(range(len(text)))
    top = max(levels) if levels else 0
    lowest_odd = min((lv for lv in levels if lv % 2), default=1)
    for level in range(top, lowest_odd - 1, -1):
        k = 0
        while k < len(order):
            if levels[order[k]] >= level:
                e = k
                while e < len(order) and levels[order[e]] >= level:
                    e += 1
                order[k:e] = reversed(order[k:e])
                k = e
            else:
                k += 1
    return order
