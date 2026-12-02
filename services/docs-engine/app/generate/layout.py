"""Page breaks for a generated form (R2), decided on the rendered PDF.

The document is built with keep-with-next chains (Word keeps a section on
one page when it fits) and with a hidden bookmark at the start of every
block: each section bar, each row (or group of tick-box rows), the
declaration and each signature row (an approval section's own row counts as
part of its section). LibreOffice exports the bookmarks as
named destinations, so the first rendering says where every block landed.

From that, plan() decides, for the one re-rendering allowed:
- a section split over two pages that fits on one page starts on a new page;
- a section too tall for a page breaks where LibreOffice broke it, and the
  rest starts under a repeated bar marked "(המשך)";
- a declaration torn from its first signature row starts on a new page, and
  so does the closing block (the declaration and the signature rows) split
  over two pages when it fits on one: the signers move as one, none starts a
  page alone.

splits() reports what is still split after the re-rendering (never
re-rendered again).
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass, field

PREFIX = "_R2_"  # hidden bookmarks in Word (a leading underscore)
SAFETY_PT = 8.0  # a section must fit with this much to spare
# Space above each further applicant signer's role (0.6 cm): flush, a role sat 2 pt under the previous
# signer's line and 14 pt above its own, and read as the previous signer's. Kept only where it moves
# nothing to another page (a municipality letterhead's three signers grew from two pages to three).
SIGNER_GAP_PT = 17.0


@dataclass
class Layout:
    break_before: set[int] = field(default_factory=set)  # sections that start a new page
    continue_at: dict[int, set[int]] = field(default_factory=dict)  # section -> row groups under "(המשך)"
    decl_break: bool = False  # the declaration with the signature rows (or the rows alone) start a new page
    signer_gap: bool = False  # SIGNER_GAP_PT above each further applicant signer's role
    # in a template, the page break before the form's first block goes before its own lines (title, אל/מאת)
    title_with_first: bool = False

    def empty(self) -> bool:
        return not self.break_before and not any(self.continue_at.values()) and not self.decl_break \
            and not self.signer_gap


@dataclass
class Unit:
    """One block of the body, in document order."""

    name: str  # its bookmark
    kind: str  # bar | group | text | sigrow (an approval's signature row) | decl | sig | end
    section: int | None = None
    group: int | None = None
    est: float = 0.0  # estimated height in pt (with the spacer after it)


def _name(raw: str) -> str:
    """LibreOffice writes "_" in a destination name as the escape "#5F",
    which PyMuPDF hands back as "5F"; ours never contain a digit pair like
    that otherwise."""
    name = raw.replace("#5F", "_")
    if name.startswith("5FR25F"):
        name = "_R2_" + name[len("5FR25F"):]
    return name


def positions(pdf: bytes) -> dict[str, tuple[int, float]]:
    """Bookmark name -> (page index, y from the top of the page)."""
    import pymupdf

    doc = pymupdf.open(stream=pdf, filetype="pdf")
    try:
        out = {}
        for raw, dest in (doc.resolve_names() or {}).items():
            name = _name(raw)
            if not name.startswith(PREFIX) or dest.get("page", -1) < 0 or "to" not in dest:
                continue
            page = dest["page"]
            out[name] = (page, doc[page].rect.height - float(dest["to"][1]))
        return out
    finally:
        doc.close()


def _heights(units: list[Unit], pos: dict[str, tuple[int, float]]) -> dict[str, float]:
    """Measured heights where a block and the next one share a page; the
    estimate, calibrated on those, where they do not."""
    measured: dict[str, float] = {}
    ratios = []
    for a, b in zip(units, units[1:]):
        if a.name in pos and b.name in pos and pos[a.name][0] == pos[b.name][0]:
            h = pos[b.name][1] - pos[a.name][1]
            if h > 0:
                measured[a.name] = h
                if a.est > 0:
                    ratios.append(h / a.est)
    factor = min(max(statistics.median(ratios), 0.7), 1.5) if ratios else 1.0
    return {u.name: measured.get(u.name, u.est * factor) for u in units}


def _sections(units: list[Unit]) -> dict[int, list[Unit]]:
    """Each section's blocks; an approval's closing signature row is one of them."""
    out: dict[int, list[Unit]] = {}
    for u in units:
        if u.section is not None and u.kind in ("bar", "group", "text", "sigrow"):
            out.setdefault(u.section, []).append(u)
    return out


def _page_tops(units: list[Unit], pos) -> dict[int, float]:
    """The highest block on each page (where content starts there)."""
    tops: dict[int, float] = {}
    for u in units:
        if u.name in pos:
            page, y = pos[u.name]
            tops[page] = min(tops.get(page, y), y)
    return tops


def plan(units: list[Unit], pos: dict[str, tuple[int, float]], body_bottom: float) -> Layout | None:
    """The page breaks for the re-rendering, or None when the first one is
    fine (or cannot be read)."""
    if not pos or any(u.name not in pos for u in units if u.kind in ("bar", "group")):
        return None
    heights = _heights(units, pos)
    tops = _page_tops(units, pos)
    layout = Layout()
    for si, blocks in _sections(units).items():
        pages = [pos[u.name][0] for u in blocks if u.name in pos]
        if len(set(pages)) <= 1:
            continue
        need = sum(heights[u.name] for u in blocks)
        later = sorted(set(pages))[1:]
        room = body_bottom - min(tops.get(p, body_bottom) for p in later)
        if need + SAFETY_PT <= room:
            layout.break_before.add(si)
        else:
            prev = pages[0]
            for u, page in zip(blocks, pages):
                if page != prev and u.kind == "group":
                    layout.continue_at.setdefault(si, set()).add(u.group)
                prev = page
    decl = next((u for u in units if u.kind == "decl"), None)
    sig = next((u for u in units if u.kind == "sig"), None)
    if decl is not None and sig is not None and decl.name in pos and sig.name in pos \
            and pos[decl.name][0] != pos[sig.name][0]:
        layout.decl_break = True
    closing = [u for u in units if u.kind in ("decl", "sig")]
    if len(closing) > 1 and all(u.name in pos for u in closing):
        pages = sorted({pos[u.name][0] for u in closing})
        if len(pages) > 1:
            need = sum(heights[u.name] for u in closing)
            room = body_bottom - min(tops.get(p, body_bottom) for p in pages[1:])
            if need + SAFETY_PT <= room:
                layout.decl_break = True
    return None if layout.empty() else layout


def splits(units: list[Unit], pos: dict[str, tuple[int, float]], layout: Layout | None,
           titles: dict[int, str]) -> list[str]:
    """Sections still running over two pages, other than at a planned "(המשך)"."""
    out = []
    allowed = layout.continue_at if layout is not None else {}
    for si, blocks in _sections(units).items():
        prev = None
        for u in blocks:
            if u.name not in pos:
                continue
            page = pos[u.name][0]
            if prev is not None and page != prev and not (u.kind == "group" and u.group in allowed.get(si, set())):
                out.append(f"section_split: section {si + 1} {titles.get(si, '')!r} still runs over two pages")
                break
            prev = page
    return out


def signer_gap_kept(units: list[Unit], pos: dict[str, tuple[int, float]], last_page: int) -> bool:
    """Whether a rendering with SIGNER_GAP_PT above each further applicant
    signer's role cost nothing: fewer than two signature rows (no space was
    added), or every signature row and the end of the body on its last page
    (0-based `last_page`). Then the same form without the spaces has as many
    pages, with every block on the same page: everything before the second
    signer's role is the same, so the first row lands where it did, and
    what follows it only gets shorter. False when a position is missing:
    nothing can be told, so no space is kept."""
    sigs = [u for u in units if u.kind == "sig"]
    if len(sigs) < 2:
        return True
    end = next((u for u in units if u.kind == "end"), None)
    names = [u.name for u in sigs] + ([end.name] if end is not None else [])
    if end is None or any(n not in pos for n in names):
        return False
    return all(pos[n][0] == last_page for n in names)
