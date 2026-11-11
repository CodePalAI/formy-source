"""The fallback font for NEW text: Liberation Sans (SIL OFL 1.1, bundled).

Text that replaces something inside an existing line never falls back; it
uses the file's own fonts or the edit is refused (see fonts.py). A newly
added line (insert_line) or a new version label has no neighbouring glyphs
to match width for width, so when the file's subsets lack a letter it is
drawn in Liberation Sans. Liberation's digits, Latin letters and punctuation
have exactly Arial's widths, and its Hebrew is a close sans. The font is
embedded as a subset of just the characters used, and the QA result carries
the note "שורה חדשה בגופן חלופי".
"""

from __future__ import annotations

import io
import os
from pathlib import Path

import pymupdf

from . import bidiutil
from . import fonts as fl

ASSETS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
NOTE_HE = "שורה חדשה בגופן חלופי"


def font_path(bold: bool = False) -> str | None:
    name = "LiberationSans-Bold.ttf" if bold else "LiberationSans-Regular.ttf"
    for p in (os.environ.get("DOCS_ENGINE_FALLBACK_FONT", ""), str(ASSETS / name),
              f"/usr/share/fonts/truetype/liberation/{name}", f"/usr/share/fonts/truetype/liberation2/{name}"):
        if p and os.path.isfile(p):
            return p
    return None


def identity_cid_map(doc: pymupdf.Document, xref: int) -> None:
    """Give an embedded Type 2 CIDFont the CIDToGIDMap that ISO 32000-1
    (Table 117) requires and PDF/UA checks (7.21.3.2): insert_font leaves it
    out, and the codes it writes are glyph ids, which is Identity (what a
    viewer assumes without it, so nothing draws differently)."""
    import re

    kind, value = doc.xref_get_key(xref, "DescendantFonts")
    if kind == "xref":
        value = doc.xref_object(int(value.split()[0]))
    for ref in re.findall(r"(\d+) 0 R", value or ""):
        cid = int(ref)
        if doc.xref_get_key(cid, "Subtype")[1] == "/CIDFontType2" and doc.xref_get_key(cid, "CIDToGIDMap")[0] == "null":
            doc.xref_set_key(cid, "CIDToGIDMap", "/Identity")


def is_ascii(ch: str) -> bool:
    return " " < ch <= "~"


def covers(chars: set[str], bold: bool = False) -> bool:
    path = font_path(bold)
    if path is None:
        return False
    font = pymupdf.Font(fontfile=path)
    return all(font.has_glyph(ord(c)) for c in chars)


def embed(doc: pymupdf.Document, page: pymupdf.Page, chars: set[str], bold: bool = False,
          convention: str = bidiutil.VISUAL) -> fl.FontInfo | None:
    """Embed a subset with `chars` on the page; None when unavailable.

    `chars` are looked up the way the file's own fonts are (bidiutil): in a
    file with the logical bracket convention, ")" must draw the mirrored
    glyph "(" and read back as ")".
    """
    path = font_path(bold)
    chars = {c for c in chars if c.strip()}
    if path is None or not chars:
        return None
    swap = bidiutil.swap_map(chars) if convention == bidiutil.LOGICAL else {}
    try:
        from fontTools import subset as ft_subset
        from fontTools.ttLib import TTFont
    except ImportError:  # pragma: no cover
        return None
    font = TTFont(path, recalcTimestamp=False)  # head.modified from the file, not the clock: the same bytes every run
    opts = ft_subset.Options()
    opts.layout_features = []
    opts.name_IDs = ["*"]
    opts.notdef_outline = True
    opts.drop_tables += ["FFTM"]
    sub = ft_subset.Subsetter(opts)
    sub.populate(unicodes=[ord(swap.get(c, c)) for c in chars | {" "}])
    sub.subset(font)
    buf = io.BytesIO()
    font.save(buf)
    data = buf.getvalue()
    # A fresh resource name for every subset: insert_font returns the font
    # already registered under a name instead of the new one, and its glyph
    # ids differ (a version label and a new line on one page, or a second
    # run on an output that already carries a subset).
    stem = "FyLibSansB" if bold else "FyLibSans"
    used = {f[4] for f in page.get_fonts(full=True)}
    resource, n = stem, 2
    while resource in used:
        resource, n = f"{stem}{n}", n + 1
    xref = page.insert_font(fontname=resource, fontbuffer=data)
    identity_cid_map(doc, xref)
    probe = pymupdf.Font(fontbuffer=data)
    # Glyphs are positioned with the widths the PDF declares (MuPDF writes
    # them truncated to whole units), not the font program's exact advances:
    # a viewer advances by /W, and a long line would otherwise drift.
    from . import surgery

    metrics = surgery.load_metrics(doc, xref)
    from_unicode, widths = {}, {}
    for c in chars | {" "}:
        glyph = swap.get(c, c)
        gid = probe.has_glyph(ord(glyph))
        if not gid:
            if c == " ":
                continue
            return None
        from_unicode[c] = gid
        declared = metrics.widths.get(gid) if metrics is not None else None
        widths[gid] = float(declared) if declared is not None else probe.glyph_advance(ord(glyph)) * 1000.0
    base = doc.xref_get_key(xref, "BaseFont")[1].lstrip("/") or probe.name
    to_unicode = {g: c for c, g in from_unicode.items()}
    if swap:
        _set_to_unicode(doc, xref, to_unicode)
    info = fl.FontInfo(xref, resource, base, "Type0", 2, to_unicode, widths, 0.0)
    info.from_unicode = from_unicode
    return info


def _set_to_unicode(doc: pymupdf.Document, font_xref: int, mapping: dict[int, str]) -> None:
    """Replace the font's ToUnicode CMap (codes are glyph ids)."""
    lines = ["/CIDInit /ProcSet findresource begin", "12 dict begin", "begincmap",
             "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
             "/CMapName /Adobe-Identity-UCS def", "/CMapType 2 def",
             "1 begincodespacerange", "<0000> <FFFF>", "endcodespacerange"]
    items = sorted(mapping.items())
    for i in range(0, len(items), 100):
        chunk = items[i:i + 100]
        lines.append(f"{len(chunk)} beginbfchar")
        lines.extend(f"<{gid:04X}> <{ch.encode('utf-16-be').hex().upper()}>" for gid, ch in chunk)
        lines.append("endbfchar")
    lines += ["endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end"]
    data = "\n".join(lines).encode("ascii")
    kind, value = doc.xref_get_key(font_xref, "ToUnicode")
    if kind == "xref":
        doc.update_stream(int(value.split()[0]), data)
        return
    new = doc.get_new_xref()
    doc.update_object(new, "<<>>")
    doc.update_stream(new, data)
    doc.xref_set_key(font_xref, "ToUnicode", f"{new} 0 R")
