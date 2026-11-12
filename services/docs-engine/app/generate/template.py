"""A customer's own Word file as the template of a new form.

load() reads the template; analyze() describes it for the UI (blocks and
their roles, insert points, page geometry, fonts, header and footer, and
page images with each block's box); insert_body() splices the body that r2
builds into it.

The template is kept exactly. The body goes into word/document.xml at one
insertion point; every other part of the package is written back byte for
byte (docx.package.Package re-serializes only the parts it changed), and the
template's own blocks stay XML-identical and in order. docProps/core.xml
gets the form's title (the title of the tagged PDF). check() verifies all of
that on the output of every call.
"""

from __future__ import annotations

import io
import posixpath
import re
import zipfile
from collections import Counter
from dataclasses import dataclass

from lxml import etree

from ..docx.package import NS, Package, qn
from ..errors import EngineError, bad_request

BLOCK_TAGS = (qn("w:p"), qn("w:tbl"), qn("w:sdt"), qn("w:customXml"))
IMAGE_TAGS = (qn("w:drawing"), qn("w:pict"), qn("w:object"))
# A paragraph that is only a marker for the form's body: [[תוכן הטופס]], {{תוכן}}.
PLACEHOLDER = re.compile(r"^\s*(?:\[\[[^\[\]]{1,80}\]\]|\{\{[^{}]{1,80}\}\})\s*$")
DECLARATION = re.compile(r"הצהר|מצהיר|אני\s+הח[\"״]מ|הח[\"״]מ|אני\s+החתומ")
SIGNATURE = re.compile(r"חתימ|signature", re.IGNORECASE)
FILL = re.compile(r"_{4,}|\.{6,}|…{2,}")
# A declaration speaks in the first person ("אני הח"מ ... מצהיר"), or is a short paragraph of its own ("הצהרת
# הרופא:", "חלק י"א: הצהרות"); a longer sentence that only names a declaration form ("טופס הצהרה לפסולת
# מסוכנת. עסק ש...") or a table listing one among the documents to attach is not one.
FIRST_PERSON = re.compile(r"אני\s+הח[\"״]מ|הח[\"״]מ|אני\s+החתו[מם]|מצהיר|הריני|הרינו|הנני|הננו|ידוע\s+לי|חתימתי|"
                          r"הצהרתי|\bאני\b")
# A signature is a label by a line to sign on ("חתימה: ____"), or a table's short label cell ("חתימת המבקש").
SIGNATURE_FILL = re.compile(r"(?:חתימ|signature)[^_.…]{0,60}(?:_{3,}|\.{6,}|…{2,})|(?:_{3,}|\.{6,}|…{2,})[^_.…]{0,60}"
                            r"(?:חתימ|signature)", re.IGNORECASE)
TOC = re.compile(r"^\s*(?:תוכן\s+ה?עניינים|table\s+of\s+contents)", re.IGNORECASE)
# The lines of a memo's head ("אל: ...", "מאת: ...", "תאריך: ...", "לכבוד"): never the form's title.
MEMO = re.compile(r"^\s*(?:(?:אל|מאת|העתק(?:ים)?|תאריך|סימוכין|to|from|cc|date)\s*[:：]|לכבוד\b)", re.IGNORECASE)
# A line of the form's revision ("תיקון מיום 15.11.2021", "עודכן ב-03.2022", "גרסה: 3", "(עודכן 03/2022)",
# "Revised: 03/2022", "Rev 4"): never its title. After a noun only a date or a number may follow to the end of
# the line, so titles that start alike stay titles ("תיקון פרטים אישיים", "תיקון 190 – הוראת שעה", "Revised Tax
# Return 2023", "Version 2 Application Form").
_DATE = (r"(?:\d[\d./\-]*|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|"
         r"sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b\.?|[,\s])+")  # «Revised Declaration» is a title
REVISION = re.compile(r"^\s*\(?\s*(?:(?:תיקון|נוסח|ג(?:י)?רס[הא]|עדכון|מהדורה)\s*[:：]?\s*(?:מיום|מתאריך|"
                      r"\d[\d./\-\s]*\)?\s*$)|תוקן\s+(?:ב|ביום|בתאריך)|עודכ(?:ן|נ[הו])\b|עדכון\s+אחרון|"
                      r"תאריך\s+(?:ה?עדכון|ה?תיקון)|מהדורה\b|נוסח\s+מעודכן|"
                      r"(?:(?:last\s+)?(?:updated|revised)|revision|edition|version|rev\.?)(?:\s+on)?\s*[:.]?\s*"
                      + _DATE + r"\)?\s*$)", re.IGNORECASE)
# A short line of an organisation's name under its emblem at the top of the body.
ORG_LINE = re.compile(r"^\s*(?:מדינת\s+ישראל|משרד\s+ה|ה?רשות\s|עיריית|המועצה|מועצה\s|המוסד\s|אוניברסיט|"
                      r"הטכניון|state\s+of\s+israel|ministry\s)", re.IGNORECASE)
GENDER_NOTE = re.compile(r"בלשון\s+זכר")  # "טופס זה מנוסח בלשון זכר אך פונה לנשים ולגברים כאחד"
# "עמוד 1 מתוך 4" typed as text, not PAGE/NUMPAGES fields: wrong on a form of another length.
PAGE_COUNT = re.compile(r"(?:עמוד|עמ['׳]|דף|page)\s*\d+\s*(?:מתוך|מ-|of|/)\s*\d+", re.IGNORECASE)
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
DC_NS = "http://purl.org/dc/elements/1.1/"
MARK = "FormyTplB"  # bookmarks of the analysis copy (letters and digits only: kept as is in the PDF)
SYMBOL_FONTS = {"Wingdings", "Wingdings 2", "Wingdings 3", "Webdings", "Symbol", "MT Extra", "OpenSymbol"}
# A list bullet that is a box to tick: Wingdings codes, or Unicode ballot boxes.
BOX_BULLETS = {0x6F, 0x70, 0x71, 0x72, 0xA8, 0xFD, 0xFE}
BOX_CHARS = set("\u2610\u2611\u2612\u25a1\u25fb\u2751\u2752\u25a2\u274f\u2750")
LEAD_IN = re.compile(r"[:׃]\s*$")
MIN_REGION = 0.04  # of the page height: a region never thinner than this (about 3 lines)
# The kinds a person may give a block (/v1/generate `roles`): what the engine
# read is only its suggestion.
PERSON_ROLES = ("declaration", "signatures", "fixed_text", "title")
ROLE_LABEL_HE = {"title": "כותרת", "declaration": "הצהרה", "signatures": "חתימות", "fixed_text": "טקסט קבוע",
                 "placeholder": "סימון למיקום תוכן הטופס", "image": "תמונה", "empty": "שורה ריקה"}


def _text(el) -> str:
    out = []
    for node in el.iter(qn("w:t"), qn("w:tab"), qn("w:br"), qn("w:cr"), qn("w:p")):
        if node.tag == qn("w:t"):
            out.append(node.text or "")
        else:
            out.append(" ")
    return " ".join("".join(out).split())


def _label_line(text: str) -> bool:
    """A line of labels to fill in («שם הסטודנט : טלפון : שנה :»): two or
    more colons, or a line to write on. A title has neither."""
    return len(re.findall(r"[:׃]", text)) >= 2 or bool(FILL.search(text))


def _sign_line(text: str) -> bool:
    """Only lines to write on, none longer than 40: a line or two to sign
    on, not a rule drawn across the page as a separator."""
    runs = FILL.findall(text)
    return bool(runs) and not re.search(r"\w", FILL.sub("", text)) and max(len(r) for r in runs) <= 40


def _signature_like(el, text: str, kind: str) -> bool:
    if not SIGNATURE.search(text):
        return False
    if kind == "table":
        return any(SIGNATURE.search(cell) and len(FILL.sub("", cell).strip()) <= 40
                   for cell in (_text(tc) for tc in el.iter(qn("w:tc"))))
    return bool(SIGNATURE_FILL.search(text))


def _letterhead_run(blocks: list) -> list:
    """The letterhead a file puts at the top of its body rather than in its
    header: an emblem or logo (alone, or in a short table with the
    organisation's name), and the short lines of the organisation's name
    right under it ("מדינת ישראל", "משרד המשפטים"). [] without a picture."""
    out: list = []
    for b in blocks:
        if b.section_break:
            break
        if b.role == "empty":
            continue
        if b.role == "image" or (b.kind == "table" and _has_image(b.el) and len(b.text) <= 160
                                 and not FILL.search(b.text)):
            out.append(b)
        elif out and b.kind == "paragraph" and len(b.text) <= 40 and ORG_LINE.match(b.text):
            out.append(b)
        else:
            break
    return out


def _has_image(el) -> bool:
    return any(True for _ in el.iter(*IMAGE_TAGS)) or any(True for _ in el.iter("{%s}imagedata" % NS["v"]))


def _static_text(p) -> str:
    """The paragraph's own text outside fields (a nested text box's
    paragraphs are read on their own)."""
    out, fields = [], []
    for r in p.iter(qn("w:r")):
        if next(r.iterancestors(qn("w:p")), None) is not p:
            continue
        simple = False
        for a in r.iterancestors():
            if a is p:
                break
            if a.tag == qn("w:fldSimple"):
                simple = True
                break
        for child in r:
            if child.tag == qn("w:fldChar"):
                kind = child.get(qn("w:fldCharType"))
                if kind == "begin":
                    fields.append(kind)
                elif kind == "end" and fields:
                    fields.pop()
            elif child.tag == qn("w:t") and not fields and not simple:
                out.append(child.text or "")
            elif child.tag == qn("w:tab") and not fields and not simple:
                out.append(" ")
    return "".join(out)


def _on(el) -> bool:
    return el is not None and (el.get(qn("w:val")) or "1").lower() not in ("0", "false", "off")


@dataclass
class Block:
    index: int  # among the blocks
    child: int  # among w:body's children
    el: etree._Element
    kind: str  # paragraph | table | image | control
    text: str
    role: str  # placeholder | title | declaration | signatures | fixed_text | image | empty
    section_break: bool  # a paragraph that ends a section (its pPr holds a sectPr)
    group: str | None = None  # a list or checklist the block belongs to ("g0"): never split by an insert
    group_kind: str | None = None  # list | checklist
    group_first: bool = False  # the group's first block (its lead-in, or its first item)
    letterhead: bool = False  # an emblem or logo at the top of the body, with its organisation's lines (_letterhead_run)

    @property
    def id(self) -> str:
        return f"b{self.index}"


@dataclass
class Geometry:
    width_pt: float
    height_pt: float
    top_pt: float
    bottom_pt: float
    left_pt: float
    right_pt: float
    header_pt: float
    footer_pt: float

    @property
    def text_width_cm(self) -> float:
        return max(4.0, (self.width_pt - self.left_pt - self.right_pt) / 72 * 2.54)

    def public(self) -> dict:
        return {"width_pt": round(self.width_pt, 1), "height_pt": round(self.height_pt, 1),
                "orientation": "landscape" if self.width_pt > self.height_pt else "portrait",
                "margins_pt": {k: round(getattr(self, f"{k}_pt"), 1)
                               for k in ("top", "bottom", "left", "right", "header", "footer")}}


@dataclass
class Point:
    """Where the body goes: before w:body's child `child`, or in place of it."""

    id: str
    child: int
    replace: bool


def _geometry(sect_pr) -> Geometry:
    def twips(el, attr, default):
        try:
            return float(el.get(qn(f"w:{attr}"))) / 20 if el is not None and el.get(qn(f"w:{attr}")) else default
        except ValueError:
            return default

    sz = sect_pr.find(qn("w:pgSz")) if sect_pr is not None else None
    mar = sect_pr.find(qn("w:pgMar")) if sect_pr is not None else None
    return Geometry(twips(sz, "w", 595.3), twips(sz, "h", 841.9), twips(mar, "top", 72.0),
                    twips(mar, "bottom", 72.0), twips(mar, "left", 72.0), twips(mar, "right", 72.0),
                    twips(mar, "header", 36.0), twips(mar, "footer", 36.0))


class Template:
    def __init__(self, data: bytes):
        self.data = data
        self.pkg = Package(data)
        if not self.pkg.has("word/document.xml"):
            raise EngineError("corrupt_input", "not a Word document: word/document.xml is missing", 422,
                              "תבנית הטופס אינה קריאה")
        self.root = self.pkg.xml("word/document.xml")
        self.body = self.root.find(qn("w:body"))
        if self.body is None:
            raise EngineError("corrupt_input", "word/document.xml has no body", 422, "תבנית הטופס אינה קריאה")
        self.children = list(self.body)
        self.fonts = self._fonts()
        self.blocks = self._blocks()
        self._group()
        self.moved: tuple[str, str] | None = None  # resolve() moved an insert point out of a group

    # ------------------------------------------------------------- structure

    def _blocks(self) -> list[Block]:
        out: list[Block] = []
        base = self.fonts["size_pt"]
        seen_text = 0
        for ci, el in enumerate(self.children):
            if el.tag not in BLOCK_TAGS:
                continue
            text = _text(el)
            image = _has_image(el)
            if el.tag == qn("w:tbl"):
                kind = "table"
            elif el.tag == qn("w:p"):
                kind = "image" if image and not text else "paragraph"
            else:
                kind = "control"
            ppr = el.find(qn("w:pPr")) if el.tag == qn("w:p") else None
            brk = ppr is not None and ppr.find(qn("w:sectPr")) is not None
            if kind == "paragraph" and PLACEHOLDER.match(text):
                role = "placeholder"
            elif kind == "image":
                role = "image"
            elif not text:
                role = "empty"
            elif TOC.match(text):
                role = "fixed_text"
            elif DECLARATION.search(text) and (FIRST_PERSON.search(text) or (kind == "paragraph" and len(text) <= 80)):
                role = "declaration"
            elif _signature_like(el, text, kind):
                role = "signatures"
            elif kind == "paragraph" and seen_text < 4 and len(text) <= 80 and not MEMO.match(text) and \
                    not REVISION.match(text) and not _label_line(text) and _title_like(el, base):
                role = "title"
            else:
                role = "fixed_text"
            if text:
                seen_text += 1
            out.append(Block(len(out), ci, el, kind, text, role, brk))
        for line, label in zip(out, out[1:]):
            # A line to sign on with its label under it («__________ __________», then «תאריך חתימת המתלונן» or
            # «חתימת המצהיר/ה», which reads as a declaration): short runs of line only (a rule across the page is
            # a separator), and a plain short label naming a signature, with no line of its own. Never a title
            # or a heading («הודעה על מורשי חתימה», bold by its own runs or by its style), nor the declaration's
            # own heading («הצהרה וחתימה»): either would take the form's own signature rows away.
            declarant = label.role == "declaration" and not re.search("הצהר", label.text)  # not «הצהרה וחתימה»
            if line.kind == label.kind == "paragraph" and line.role == "fixed_text" and _sign_line(line.text) and \
                    (label.role == "fixed_text" or declarant) and SIGNATURE.search(label.text) and \
                    not FILL.search(label.text) and len(label.text) <= 60 and \
                    not _heading_like(label.el, base, self._heading_styles()):
                line.role = label.role = "signatures"
        for b in _letterhead_run(out):
            b.letterhead = True
            if b.role == "title":
                b.role = "fixed_text"  # "מדינת ישראל" under the emblem names the sender, not the form
        return out

    def _heading_styles(self) -> set[str]:
        """Paragraph styles that make a heading: named one («Heading 1», «Title», «כותרת»), or bold or
        large through their own run properties or their basedOn chain (an explicit bold off decides)."""
        if getattr(self, "_heads", None) is not None:
            return self._heads
        styles = self.pkg.xml("word/styles.xml") if self.pkg.has("word/styles.xml") else None
        by_id = {st.get(qn("w:styleId")): st for st in (styles.findall(qn("w:style")) if styles is not None else [])
                 if st.get(qn("w:type")) == "paragraph" and st.get(qn("w:styleId"))}
        base = self.fonts["size_pt"]

        def heading(sid: str | None, depth: int = 0) -> bool:
            st = by_id.get(sid)
            if st is None or depth > 12:
                return False
            name = st.find(qn("w:name"))
            if HEADING_STYLE.match(sid or "") or (name is not None and HEADING_STYLE.match(name.get(qn("w:val")) or "")):
                return True
            rpr = st.find(qn("w:rPr"))
            if rpr is not None:
                if _large(rpr, base):
                    return True
                bold = [rpr.find(qn(t)) for t in ("w:b", "w:bCs")]
                if any(b is not None for b in bold):
                    return any(_on(b) for b in bold if b is not None)
            based = st.find(qn("w:basedOn"))
            return heading(based.get(qn("w:val")), depth + 1) if based is not None else False

        self._heads = {sid for sid in by_id if heading(sid)}
        return self._heads

    # ------------------------------------------------------------- lists and checklists

    def _numbering(self):
        if not hasattr(self, "_num_root"):
            self._num_root = self.pkg.xml("word/numbering.xml") if self.pkg.has("word/numbering.xml") else None
            self._style_num: dict[str, str] = {}
            if self.pkg.has("word/styles.xml"):
                for st in self.pkg.xml("word/styles.xml").findall(qn("w:style")):
                    nid = st.find(f"{qn('w:pPr')}/{qn('w:numPr')}/{qn('w:numId')}")
                    if nid is not None and st.get(qn("w:styleId")):
                        self._style_num[st.get(qn("w:styleId"))] = nid.get(qn("w:val")) or ""
        return self._num_root

    def _num_of(self, el) -> tuple[str, int] | None:
        """(numId, level) of a numbered or bulleted paragraph, else None."""
        if el.tag != qn("w:p"):
            return None
        self._numbering()
        ppr = el.find(qn("w:pPr"))
        num = ppr.find(qn("w:numPr")) if ppr is not None else None
        nid = num.find(qn("w:numId")) if num is not None else None
        lvl = num.find(qn("w:ilvl")) if num is not None else None
        value = nid.get(qn("w:val")) if nid is not None else None
        if value is None and ppr is not None and ppr.find(qn("w:pStyle")) is not None:
            value = self._style_num.get(ppr.find(qn("w:pStyle")).get(qn("w:val")) or "")
        if not value or value == "0":
            return None
        try:
            level = int(lvl.get(qn("w:val"))) if lvl is not None else 0
        except ValueError:
            level = 0
        return value, level

    def _box_bullet(self, num: tuple[str, int]) -> bool:
        root = self._numbering()
        if root is None:
            return False
        nid, level = num
        abstract = None
        for n in root.findall(qn("w:num")):
            if n.get(qn("w:numId")) == nid:
                a = n.find(qn("w:abstractNumId"))
                abstract = a.get(qn("w:val")) if a is not None else None
        for a in root.findall(qn("w:abstractNum")):
            if a.get(qn("w:abstractNumId")) != abstract:
                continue
            for lvl in a.findall(qn("w:lvl")):
                if lvl.get(qn("w:ilvl")) != str(level):
                    continue
                text = (lvl.find(qn("w:lvlText")).get(qn("w:val")) or "") if lvl.find(qn("w:lvlText")) is not None else ""
                return any(c in BOX_CHARS or (0xF000 <= ord(c) <= 0xF0FF and (ord(c) & 0xFF) in BOX_BULLETS)
                           for c in text)
        return False

    def _starts_with_box(self, el) -> bool:
        if el.tag != qn("w:p"):
            return False
        for node in el.iter(qn("w:t"), qn("w:sym")):
            if node.tag == qn("w:sym"):
                try:
                    return (int(node.get(qn("w:char")) or "0", 16) & 0xFF) in BOX_BULLETS
                except ValueError:
                    return False
            text = (node.text or "").lstrip()
            if text:
                return text[0] in BOX_CHARS
        return False

    def _group(self) -> None:
        """Consecutive numbered or bulleted paragraphs, or paragraphs that start
        with a box to tick, are one group; a lead-in right before them that
        ends with a colon («סמן ליד כל מסמך:») belongs to it. Content never goes
        inside a group."""
        n = 0
        i = 0
        blocks = self.blocks
        while i < len(blocks):
            b = blocks[i]
            num = self._num_of(b.el)
            box = self._starts_with_box(b.el)
            if num is None and not box:
                i += 1
                continue
            j = i
            boxes = 0
            while j < len(blocks):
                nb = self._num_of(blocks[j].el)
                bx = self._starts_with_box(blocks[j].el)
                if (num is not None and nb is not None and nb[0] == num[0]) or (num is None and bx):
                    boxes += 1 if (bx or (nb is not None and self._box_bullet(nb))) else 0
                    j += 1
                    continue
                break
            members = blocks[i:j]
            lead = blocks[i - 1] if i > 0 and blocks[i - 1].kind == "paragraph" and LEAD_IN.search(blocks[i - 1].text) \
                and blocks[i - 1].group is None else None
            if len(members) >= 2 or lead is not None:
                gid = f"g{n}"
                n += 1
                kind = "checklist" if boxes >= max(1, len(members) // 2) else "list"
                for k, m in enumerate(([lead] if lead else []) + members):
                    m.group, m.group_kind, m.group_first = gid, kind, k == 0
            i = j

    def rels(self, part: str = "word/document.xml") -> dict[str, str]:
        name = posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")
        out = {}
        if self.pkg.has(name):
            for rel in self.pkg.xml(name).iter("{%s}Relationship" % NS["rel"]):
                if rel.get("TargetMode") != "External":
                    out[rel.get("Id")] = posixpath.normpath(posixpath.join(posixpath.dirname(part),
                                                                           rel.get("Target", "")))
        return out

    def sect_prs(self) -> list:
        """The sections' properties, in order: section breaks in paragraphs, then the body's own."""
        out = [b.el.find(qn("w:pPr")).find(qn("w:sectPr")) for b in self.blocks if b.section_break]
        final = self.body.find(qn("w:sectPr"))
        if final is not None:
            out.append(final)
        return out

    def section_of(self, child: int):
        """The sectPr of the section holding body child `child` (or the end)."""
        for b in self.blocks:
            if b.section_break and b.child >= child:
                return b.el.find(qn("w:pPr")).find(qn("w:sectPr"))
        return self.body.find(qn("w:sectPr"))

    def geometry(self, child: int | None = None) -> Geometry:
        return _geometry(self.section_of(len(self.children) if child is None else child))

    def header_footer(self, kind: str) -> list[dict]:
        rels = self.rels()
        out, seen = [], set()
        for sp in self.sect_prs():
            for ref in sp.findall(qn(f"w:{kind}Reference")):
                part = rels.get(ref.get(qn("r:id")))
                if not part or part in seen or not self.pkg.has(part):
                    continue
                seen.add(part)
                root = self.pkg.xml(part)
                out.append({"type": ref.get(qn("w:type")) or "default", "part": part, "text": _text(root)[:400],
                            "has_image": _has_image(root)})
        return out

    def _shown_header_reaches(self) -> list[list[tuple[Reach, str]]]:
        """For each section (sect_prs order): the headers its pages show (the
        default one; the first page's when it has one; the even pages' when
        the file has them) whose floating boxes reach below where the body
        text starts (box_reach), with their part. A section without a header
        of its own has its predecessor's (as in Word)."""
        sects = self.sect_prs()
        heads = refs_in_effect(self.pkg, sects, self.rels(), "header")
        even = even_and_odd(self.pkg)
        out = []
        for sp, refs in zip(sects, heads):
            geo = _geometry(sp)
            kinds = ["default"] + (["first"] if _on(sp.find(qn("w:titlePg"))) else []) + (["even"] if even else [])
            found = []
            for part in sorted({refs[k][1] for k in kinds if k in refs}):
                reach = box_reach(self.pkg.xml(part), geo)
                if reach is not None:
                    found.append((reach, part))
            out.append(found)
        return out

    def header_clearance(self) -> list[tuple[float, str] | None]:
        """For each section (sect_prs order): (where its body text must start,
        pt from the page's top, to clear its headers' floating text boxes and
        pictures set to let text run under them; the header part that needs
        it) when one reaches below where the body text starts; else None."""
        out: list[tuple[float, str] | None] = []
        for found in self._shown_header_reaches():
            best = max(found, key=lambda f: f[0].clear_pt, default=None)
            out.append((best[0].clear_pt, best[1]) if best is not None else None)
        return out

    def header_overlaps(self) -> list[str]:
        """`header_overlaps_body`: a header whose floating text boxes or
        pictures, set to let text run under them, reach below where the body
        text starts: the body's first lines are drawn under them, in Word
        too. The person fixes it in Word (a bigger top margin); a form
        generated in it starts below them (clear_header_boxes)."""
        out: list[str] = []
        for found in self._shown_header_reaches():
            for reach, part in found:
                note = (f"header_overlaps_body: {posixpath.basename(part)} "
                        f"({reach.over_pt / 72 * 2.54:.1f} cm below where the text starts)")
                if note not in out:
                    out.append(note)
        return out

    def _first_page_reach(self, child: int):
        """The section of body child `child`, when that section starts a page
        whose header has floating boxes over the body (box_reach): (its first
        body child, its geometry, the reach); else None."""
        sects = self.sect_prs()
        sect = self.section_of(child)
        k = next((i for i, sp in enumerate(sects) if sp is sect), None)
        if k is None:
            return None
        kind = sect.find(qn("w:type"))
        if k > 0 and kind is not None and kind.get(qn("w:val")) == "continuous":
            return None  # the section starts on a page another one began
        refs = refs_in_effect(self.pkg, sects, self.rels(), "header")[k]
        ref = refs.get("first" if _on(sect.find(qn("w:titlePg"))) else "default")
        if ref is None:
            return None
        geo = _geometry(sect)
        reach = box_reach(self.pkg.xml(ref[1]), geo)
        if reach is None:
            return None
        start = max((b.child + 1 for b in self.blocks if b.section_break and b.child < child), default=0)
        return start, geo, reach

    def first_page_room(self, point: Point, removed: set[int]) -> tuple[dict[int, float], float]:
        """Room (pt) on the section's first page to clear the floating boxes
        of the header it shows. The template's own blocks stay where the file
        has them, except one that the blocks left out (`removed`: body
        children) moved up under the boxes: room goes before it. When the
        form starts above the boxes' bottom, room goes before the form.
        Returns ({body child: room before it}, room before the form). Heights
        are estimated; none when the form starts on a later page or below the
        boxes."""
        found = self._first_page_reach(point.child)
        if found is None:
            return {}, 0.0
        start, geo, reach = found
        y = was = reach.starts_pt  # where the next block starts: in the generated form, and in the file
        bottom = geo.height_pt - geo.bottom_pt
        width = geo.width_pt - geo.left_pt - geo.right_pt
        before: dict[int, float] = {}
        for c in range(start, point.child):
            el = self.children[c]
            if el.tag not in (qn("w:p"), qn("w:tbl"), qn("w:sdt")):
                continue
            if any(br.get(qn("w:type")) == "page" for br in el.iter(qn("w:br"))) or \
                    any(_on(pb) for pb in el.iter(qn("w:pageBreakBefore"))):
                return before, 0.0
            h = _flow_height_pt(el, width)
            if c in removed:
                was += h
                continue
            if y < reach.clear_pt and was > y + 0.5 and (_text(el) or _has_image(el)):
                before[c] = reach.clear_pt - y  # moved up under the boxes by the blocks left out above it
                y = reach.clear_pt
            y += h
            was += h
            if y >= bottom or y >= reach.clear_pt:
                return before, 0.0
        return before, max(0.0, reach.clear_pt - y)

    def padding_under_moved(self, header_ids: list[str], form_child: int, removed: set[int]) -> list[str]:
        """The empty paragraphs at the top of a section's first page, above
        its first block with content, when a block of that section is moved
        into its header (`header_ids`) and the header's floating boxes reach
        over the body: the file's padding to clear the boxes, which the
        header now clears itself (the moved block goes below them). Left
        out, the first page's content starts right under the moved block, as
        on the pages after it. Never past the form's point (`form_child`);
        `removed`: body children already left out."""
        by_id = {b.id: b for b in self.blocks}
        moved = {by_id[i].child for i in header_ids or [] if i in by_id}
        out: list[str] = []
        seen: set[int] = set()
        for child in sorted(moved):
            found = self._first_page_reach(child)
            if found is None or found[0] in seen:
                continue
            start = found[0]
            seen.add(start)
            for b in self.blocks:
                if b.child < start or b.child in moved or b.child in removed:
                    continue
                if b.child >= form_child or b.section_break or b.role != "empty" or b.kind != "paragraph":
                    break
                out.append(b.id)
        return out

    def max_bookmark_id(self) -> int:
        best = -1
        for part in self.pkg.story_parts():
            for bm in self.pkg.xml(part).iter(qn("w:bookmarkStart"), qn("w:bookmarkEnd")):
                try:
                    best = max(best, int(bm.get(qn("w:id")) or -1))
                except ValueError:
                    continue
        return best

    def has_gender_note(self) -> bool:
        """The file says it is phrased in the masculine (anywhere: body, text
        boxes, headers, footers)."""
        return any(GENDER_NOTE.search(_text(self.pkg.xml(part))) for part in self.pkg.story_parts())

    def static_page_counts(self) -> list[str]:
        """Page numbers typed as text ("עמוד 1 מתוך 4") anywhere in the file:
        body, text boxes, headers and footers. Field codes and field results
        (PAGE, NUMPAGES) are not text."""
        found: list[str] = []
        for part in self.pkg.story_parts():
            for p in self.pkg.xml(part).iter(qn("w:p")):
                m = PAGE_COUNT.search(" ".join(_static_text(p).split()))
                if m and m.group(0) not in found:
                    found.append(m.group(0))
        return found

    # ------------------------------------------------------------- fonts

    def _fonts(self) -> dict:
        """The font and size the template's body text is set in (by its Hebrew
        characters), and what a paragraph with no style of its own inherits
        (the default paragraph style, else the document defaults). They
        differ in files converted from .doc: their text names its font run
        by run, and the defaults are the converter's."""
        theme_part = next((p for p in self.rels().values() if p.startswith("word/theme/")), "word/theme/theme1.xml")
        theme = self.pkg.xml(theme_part) if self.pkg.has(theme_part) else None
        styles = self.pkg.xml("word/styles.xml") if self.pkg.has("word/styles.xml") else None
        d_cs = d_latin = d_size = None
        pstyles: dict[str, etree._Element] = {}
        default_id = None
        if styles is not None:
            defaults = styles.find(qn("w:docDefaults"))
            if defaults is not None:
                d_cs, d_latin, d_size = _rpr_fonts(defaults.find(f"{qn('w:rPrDefault')}/{qn('w:rPr')}"), theme)
            for s in styles.findall(qn("w:style")):
                if s.get(qn("w:type")) == "paragraph" and s.get(qn("w:styleId")):
                    pstyles[s.get(qn("w:styleId"))] = s
                    if default_id is None and _on_attr(s.get(qn("w:default"))):
                        default_id = s.get(qn("w:styleId"))
        cache: dict[str | None, tuple] = {}

        def resolve(sid: str | None, depth: int = 0) -> tuple:
            if sid in cache:
                return cache[sid]
            if sid is None or sid not in pstyles or depth > 12:
                return (None, None, None)
            s = pstyles[sid]
            based = s.find(qn("w:basedOn"))
            inherited = resolve(based.get(qn("w:val")), depth + 1) if based is not None else (None, None, None)
            own = _rpr_fonts(s.find(qn("w:rPr")), theme)
            cache[sid] = tuple(a or b for a, b in zip(own, inherited))
            return cache[sid]

        i_cs, i_latin, i_size = resolve(default_id)
        inherited_family = i_cs or d_cs or i_latin or d_latin or "Arial"
        inherited_size = i_size or d_size or 10.0
        families: Counter = Counter()
        sizes: Counter = Counter()
        for r in self.body.iter(qn("w:r")):
            n = sum(1 for t in r.iter(qn("w:t")) for ch in (t.text or "") if "\u0590" <= ch <= "\u05ff")
            if not n:
                continue
            par = next(r.iterancestors(qn("w:p")), None)
            pst = par.find(f"{qn('w:pPr')}/{qn('w:pStyle')}") if par is not None else None
            s_cs, s_latin, s_size = resolve(pst.get(qn("w:val")) if pst is not None else default_id)
            r_cs, _r_latin, r_size = _rpr_fonts(r.find(qn("w:rPr")), theme)
            family = r_cs or s_cs or d_cs or s_latin or d_latin
            if family and family not in SYMBOL_FONTS:
                families[family] += n
            sizes[r_size or s_size or d_size or 10.0] += n
        return {"family": families.most_common(1)[0][0] if families else inherited_family,
                "size_pt": sizes.most_common(1)[0][0] if sizes else inherited_size,
                "inherited_family": inherited_family, "inherited_size_pt": inherited_size}

    # ------------------------------------------------------------- insertion points

    def points(self) -> list[dict]:
        """Every place the body may go, for the UI: in place of a marker,
        before any block, at the end."""
        out = []
        for b in self.blocks:
            excerpt = b.text[:60]
            if b.role == "placeholder":
                out.append({"id": f"{b.id}:replace", "kind": "placeholder", "block": b.id, "excerpt": excerpt,
                            "label_he": f"במקום הסימון „{excerpt}“"})
            if b.role != "empty" and (b.group is None or b.group_first):
                what = {"table": "הטבלה ", "image": "התמונה"}.get(b.kind, "")
                label = f"לפני {what}„{excerpt[:30]}…“" if excerpt else f"לפני {what or 'הפסקה'}".strip()
                out.append({"id": f"{b.id}:before", "kind": "paragraph", "block": b.id, "excerpt": excerpt,
                            "label_he": label})
        out.append({"id": "end", "kind": "body_end", "block": None, "excerpt": "", "label_he": "בסוף המסמך"})
        return out

    def apply_roles(self, roles: dict | None) -> list[str]:
        """The person's kind for blocks, set before anything reads a role:
        where the body goes by default, whether the template has its own
        declaration or signatures (the spec's are then not drawn), where
        approvals go, which markers are left over. A kind equal to the one
        shown for the block changes nothing (an image shows as fixed text).
        Returns warnings (block_unknown) for ids or kinds it does not know."""
        warnings = []
        by_id = {b.id: b for b in self.blocks}
        for bid, role in (roles or {}).items():
            b = by_id.get(str(bid))
            if b is None or role not in PERSON_ROLES:
                warnings.append(f"block_unknown: {bid}")
                continue
            if role != ("fixed_text" if b.role == "image" else b.role):
                b.role = role
        return warnings

    def suggest(self) -> str:
        for role, mode in (("placeholder", "replace"), ("declaration", "before"), ("signatures", "before")):
            b = next((b for b in self.blocks if b.role == role), None)
            if b is not None:
                return f"{b.id}:{mode}"
        return "end"

    def resolve(self, insert_at: str | None) -> Point:
        pid = (insert_at or "").strip() or self.suggest()
        if pid == "end":
            final = self.body.find(qn("w:sectPr"))
            return Point("end", self.children.index(final) if final is not None else len(self.children), False)
        m = re.fullmatch(r"b(\d+):(before|after|replace)", pid)
        if not m or int(m.group(1)) >= len(self.blocks):
            raise bad_request(f"insert_at {pid!r} is not an insert point of this template",
                              "מיקום התוכן שנבחר אינו קיים בתבנית")
        b = self.blocks[int(m.group(1))]
        mode = m.group(2)
        if b.group is not None and not b.group_first and mode == "before":
            # never inside a list or checklist: before the whole group
            b = next(o for o in self.blocks if o.group == b.group and o.group_first)
            self.moved = (pid, f"{b.id}:before")
            pid = f"{b.id}:before"
        if mode == "replace" and b.kind != "paragraph" and b.role not in ("placeholder", "empty"):
            raise bad_request(f"only a paragraph can be replaced, not {b.id} ({b.kind})",
                              "אפשר להחליף רק פסקה בתבנית")
        if mode == "after":
            return Point(pid, b.child + 1, False)
        return Point(pid, b.child, mode == "replace")

    def without_other_markers(self, groups: list[tuple[Point, list]]) -> tuple[list[tuple[Point, list]], list[str]]:
        """The groups, plus the removal of every marker paragraph ([[…]],
        {{…}}) the body does not replace: a marker is a placeholder, never
        text of the form. A marker where a group goes in is removed by that
        group. Returns the groups and the ids of the markers removed."""
        replaced = {p.child for p, _e in groups if p.replace}
        by_child = {p.child: i for i, (p, _e) in enumerate(groups)}
        out = list(groups)
        removed = []
        for b in self.blocks:
            if b.role != "placeholder" or b.child in replaced:
                continue
            removed.append(b.id)
            if b.child in by_child:
                i = by_child[b.child]
                p, els = out[i]
                out[i] = (Point(p.id, p.child, True), els)
            else:
                out.append((Point(f"{b.id}:remove", b.child, True), []))
        return out, removed

    def signers_point(self, point: Point) -> Point | None:
        """Where sections with a signer (approvals) go: right after the
        template's own declaration or signature part, when that part comes at
        or after the body's point. None: they follow the body."""
        part = [b for b in self.blocks if b.role in ("declaration", "signatures")]
        if not part or part[-1].child < point.child:
            return None
        after = Point(f"{part[-1].id}:after", part[-1].child + 1, False)
        return None if after.child == point.child and not point.replace else after


HEADING_STYLE = re.compile(r"(?:heading|title|subtitle|כותרת)", re.IGNORECASE)


def _large(rpr, base_size: float) -> bool:
    for tag in ("w:szCs", "w:sz"):
        val = (rpr.find(qn(tag)).get(qn("w:val")) or "") if rpr.find(qn(tag)) is not None else ""
        if val.isdigit() and int(val) / 2 >= 1.2 * base_size:
            return True
    return False


def _heading_like(p, base_size: float, heads: set[str] = frozenset()) -> bool:
    """Bold, or a size well over the body's, by its runs or by its paragraph style (`heads`): a heading,
    whatever its alignment."""
    style = p.find(f"{qn('w:pPr')}/{qn('w:pStyle')}")
    if style is not None and style.get(qn("w:val")) in heads:
        return True
    for rpr in p.iter(qn("w:rPr")):
        if _on(rpr.find(qn("w:b"))) or _on(rpr.find(qn("w:bCs"))) or _large(rpr, base_size):
            return True
    return False


def _title_like(p, base_size: float) -> bool:
    ppr = p.find(qn("w:pPr"))
    if ppr is not None and (ppr.find(qn("w:jc")) is not None and
                            ppr.find(qn("w:jc")).get(qn("w:val")) == "center"):
        return True
    for rpr in p.iter(qn("w:rPr")):
        if _on(rpr.find(qn("w:b"))) or _on(rpr.find(qn("w:bCs"))):
            return True
        for tag in ("w:szCs", "w:sz"):
            val = (rpr.find(qn(tag)).get(qn("w:val")) or "") if rpr.find(qn(tag)) is not None else ""
            if val.isdigit() and int(val) / 2 >= 1.2 * base_size:
                return True
    return False


def _theme_font(theme, name: str | None) -> str | None:
    if theme is None or not name:
        return None
    scheme = theme.find(f".//{{{A_NS}}}fontScheme")
    if scheme is None:
        return None
    group = scheme.find(f"{{{A_NS}}}{'majorFont' if name.startswith('major') else 'minorFont'}")
    if group is None:
        return None
    if name.endswith("Bidi"):
        cs = group.find(f"{{{A_NS}}}cs")
        if cs is not None and cs.get("typeface"):
            return cs.get("typeface")
        heb = next((f for f in group.findall(f"{{{A_NS}}}font") if f.get("script") == "Hebr"), None)
        return heb.get("typeface") if heb is not None and heb.get("typeface") else None
    latin = group.find(f"{{{A_NS}}}latin")
    return latin.get("typeface") if latin is not None and latin.get("typeface") else None


def _on_attr(val: str | None) -> bool:
    return (val or "").lower() in ("1", "true", "on")


def _rpr_fonts(rpr, theme) -> tuple[str | None, str | None, float | None]:
    """(complex-script font, latin font, complex-script size in pt) set in this rPr."""
    if rpr is None:
        return None, None, None
    cs = latin = size = None
    rf = rpr.find(qn("w:rFonts"))
    if rf is not None:
        cs = rf.get(qn("w:cs")) or _theme_font(theme, rf.get(qn("w:cstheme")))
        latin = (rf.get(qn("w:ascii")) or rf.get(qn("w:hAnsi")) or
                 _theme_font(theme, rf.get(qn("w:asciiTheme")) or rf.get(qn("w:hAnsiTheme"))))
    for tag in ("w:szCs", "w:sz"):
        el = rpr.find(qn(tag))
        if el is not None and el.get(qn("w:val")):
            try:
                size = float(el.get(qn("w:val"))) / 2
            except ValueError:
                continue
            if size <= 0:  # w:sz="0" draws as the default
                size = None
                continue
            break
    return cs, latin, size


def load(data: bytes) -> Template:
    return Template(data)


# ----------------------------------------------------------------- insertion


def _parts(data: bytes) -> dict[str, bytes]:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return {n: z.read(n) for n in z.namelist()}


def _c14n(el) -> bytes:
    return etree.tostring(el, method="c14n")


def insert_body(tpl: Template, elements: list, point: Point, title: str | None = None) -> tuple[bytes, dict]:
    """The template with `elements` (w:p / w:tbl) at `point`, and the check
    that nothing else changed."""
    return insert_groups(tpl, [(point, elements)], title)


REL_ATTRS = ("embed", "id", "link", "pict")


def _rels_part(part: str) -> str:
    return posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")


EMU_PER_PT = 12700


def _block_height_pt(el) -> float:
    """A rough height for a paragraph or table of a header: one line per
    paragraph (or table row) at its largest font size or its tallest
    picture in the line (a logo), or the exact (at least) line height it
    sets, with its spacing."""
    sizes = [int(sz.get(qn("w:val"))) / 2 for sz in el.iter(qn("w:sz")) if (sz.get(qn("w:val")) or "").isdigit()
             and int(sz.get(qn("w:val"))) > 0]  # a size of 0 (seen in the wild) draws as the default
    line = 1.15 * (max(sizes) if sizes else 11.0)
    pictures = []
    for inline in el.iter(qn("wp:inline")):
        ext = inline.find(qn("wp:extent"))
        try:
            pictures.append(int(ext.get("cy")) / EMU_PER_PT if ext is not None else 0.0)
        except (TypeError, ValueError):
            continue
    line = max([line] + [h + 2.0 for h in pictures])
    if el.tag == qn("w:tbl"):
        return line * max(1, len(el.findall(qn("w:tr"))))
    sp = el.find(f"{qn('w:pPr')}/{qn('w:spacing')}")
    extra = 0.0
    if sp is not None:
        v = sp.get(qn("w:line"))
        if v and v.isdigit() and sp.get(qn("w:lineRule")) in ("exact", "atLeast"):
            line = int(v) / 20 if sp.get(qn("w:lineRule")) == "exact" else max(line, int(v) / 20)
        for attr in ("w:before", "w:after"):
            v = sp.get(qn(attr))
            if v and v.lstrip("-").isdigit():
                extra += int(v) / 20
    return line + extra


def _v_area(rel: str | None, geo: Geometry) -> tuple[float, float] | None:
    """The band of the page (top, bottom in pt from its top) that a shape's
    vertical position is relative to: the page, the text area (`margin`), or
    the top or bottom margin (inside and outside taken as top and bottom)."""
    if rel == "page":
        return 0.0, geo.height_pt
    if rel == "margin":
        return geo.top_pt, geo.height_pt - geo.bottom_pt
    if rel in ("topMargin", "insideMargin"):
        return 0.0, geo.top_pt
    if rel in ("bottomMargin", "outsideMargin"):
        return geo.height_pt - geo.bottom_pt, geo.height_pt
    return None


BEHIND_DEEP_SHARE = 0.4  # a header picture behind the text reaching further down the page is not cleared


def _h_area(rel: str | None, geo: Geometry) -> tuple[float, float] | None:
    """The band of the page (left, right in pt) a shape's horizontal position
    is relative to: the page, the text column (`margin`, `column`) or a side
    margin (inside and outside taken as left and right)."""
    if rel == "page":
        return 0.0, geo.width_pt
    if rel in ("margin", "column"):
        return geo.left_pt, geo.width_pt - geo.right_pt
    if rel in ("leftMargin", "insideMargin"):
        return 0.0, geo.left_pt
    if rel in ("rightMargin", "outsideMargin"):
        return geo.width_pt - geo.right_pt, geo.width_pt
    return None


def _over_text_column(anchor, geo: Geometry) -> bool:
    """Whether a shape reaches over the page's text column across (when
    its horizontal place cannot be read: yes)."""
    pos, ext = anchor.find(qn("wp:positionH")), anchor.find(qn("wp:extent"))
    if pos is None or ext is None:
        return True
    area = _h_area(pos.get("relativeFrom"), geo)
    off, align = pos.find(qn("wp:posOffset")), pos.find(qn("wp:align"))
    try:
        w = int(ext.get("cx")) / EMU_PER_PT
        dx = int(off.text) / EMU_PER_PT if off is not None else None
    except (TypeError, ValueError):
        return True
    if area is None:
        return True
    if dx is not None:
        x0 = area[0] + dx
    else:
        where = (align.text or "").strip() if align is not None else ""
        if where in ("left", "inside"):
            x0 = area[0]
        elif where in ("right", "outside"):
            x0 = area[1] - w
        elif where == "center":
            x0 = (area[0] + area[1] - w) / 2
        else:
            return True
    return x0 + w > geo.left_pt + 1.0 and x0 < geo.width_pt - geo.right_pt - 1.0


def _floats(root, geo: Geometry | None = None,
            header: bool = True) -> tuple[list[tuple[str, float, float, bool]], float]:
    """A header or footer part's floating shapes (text boxes, pictures
    anchored over the text): (relative to, top, height, no wrapping) each,
    their top in pt from the part's top for those anchored to a paragraph
    (its estimated place) and from the page's top for the others (anchored
    to the page, the text area or a margin, by an offset or an alignment,
    with the section's geometry `geo`); and how tall the part's own
    paragraphs are (pt, estimated). A shape set behind the text covers
    nothing the text is drawn over: a watermark or a page background (a
    third of the page tall or more) never counts. In a header, one behind the
    text counts only as a banner or logo in the header band, the template's
    own text starts below: its top above the top margin, over the text
    column across, and not reaching past 40% of the page (a picture dragged
    down, a strip at the page's foot or in a side margin is drawn under the
    text). In a footer, one placed by the page or a margin with its middle in
    the text area does not count."""
    geo = geo or _geometry(None)
    blocks = [el for el in root if el.tag in (qn("w:p"), qn("w:tbl"))]
    tops: dict[int, float] = {}
    y = 0.0
    for el in blocks:
        tops[id(el)] = y
        y += _block_height_pt(el)
    out = []
    for anchor in root.iter(qn("wp:anchor")):
        behind = (anchor.get("behindDoc") or "").strip().lower() in ("1", "true", "on")
        pos, ext = anchor.find(qn("wp:positionV")), anchor.find(qn("wp:extent"))
        if pos is None or ext is None:
            continue
        off, align = pos.find(qn("wp:posOffset")), pos.find(qn("wp:align"))
        try:
            h = int(ext.get("cy")) / EMU_PER_PT
            dy = int(off.text) / EMU_PER_PT if off is not None else None
        except (TypeError, ValueError):
            continue
        rel = pos.get("relativeFrom")
        nowrap = anchor.find(qn("wp:wrapNone")) is not None
        if behind and h >= geo.height_pt / 3:
            continue  # a background or a watermark
        if rel in ("paragraph", "line"):
            if dy is None:
                continue
            top = anchor
            while top is not None and top.getparent() is not root:
                top = top.getparent()
            part_top = tops.get(id(top), 0.0) + dy
            if behind and header and not _header_banner(anchor, geo, geo.header_pt + part_top, h):
                continue
            out.append(("part", part_top, h, nowrap))
            continue
        area = _v_area(rel, geo)
        if area is None:
            continue
        if dy is not None:
            shape_top = area[0] + dy
        elif align is not None:
            where = (align.text or "").strip()
            if where in ("top", "inside"):
                shape_top = area[0]
            elif where in ("bottom", "outside"):
                shape_top = area[1] - h
            elif where == "center":
                shape_top = (area[0] + area[1] - h) / 2
            else:
                continue
        else:
            continue
        if behind and header and not _header_banner(anchor, geo, shape_top, h):
            continue
        if behind and not header and geo.top_pt <= shape_top + h / 2 <= geo.height_pt - geo.bottom_pt:
            continue  # behind the text area's middle: a watermark
        out.append(("page", shape_top, h, nowrap))
    return out, y


def _header_banner(anchor, geo: Geometry, top: float, h: float) -> bool:
    """A header shape behind the text that the form starts below: a banner or
    logo in the header band (its top above the top margin) over the text
    column, not reaching past BEHIND_DEEP_SHARE of the page. `top`: pt from
    the page's top."""
    return top < geo.top_pt and top + h <= BEHIND_DEEP_SHARE * geo.height_pt and _over_text_column(anchor, geo)


def floats_below(root, header_pt: float, geo: Geometry | None = None) -> tuple[float, float, bool]:
    """A header part's floating shapes: how far below the part's top their
    lowest edge reaches (pt), how tall its own paragraphs are (pt,
    estimated), and whether one of them lets body text run under it (no
    wrapping)."""
    shapes, inline = _floats(root, geo)
    lowest = max([top + h - (header_pt if rel == "page" else 0.0) for rel, top, h, _n in shapes], default=0.0)
    return max(0.0, lowest), inline, any(n for _r, _t, _h, n in shapes)


@dataclass
class Reach:
    """A header part's floating boxes over the body text (box_reach)."""

    spacer_pt: float  # the empty line the header needs at its end to clear them
    clear_pt: float  # where the body text then starts, from the page's top
    starts_pt: float  # where the body text starts now
    over_pt: float  # how far below that the boxes reach


NEAR_MISS_PT = 11.5  # boxes ending less than about 0.4 cm past where the text starts: a near miss, left alone


def box_reach(root, geo: Geometry) -> Reach | None:
    """A header part's floating boxes that let text run under them and reach
    below where a page's body text starts (the top margin, or below the
    header's own lines when they are taller); None when they don't, or only
    by NEAR_MISS_PT (the estimate runs a few points deep: a logo ending a
    hair past the margin covers no text)."""
    lowest, inline, nowrap = floats_below(root, geo.header_pt, geo)
    starts = max(geo.top_pt, geo.header_pt + inline)
    over = geo.header_pt + lowest - starts
    if not nowrap or lowest <= 0 or over <= NEAR_MISS_PT:
        return None
    return Reach(lowest - inline + 2.0, geo.header_pt + lowest + 2.0, starts, over)


def refs_in_effect(pkg: Package, sects: list, rels: dict[str, str], kind: str) -> list[dict[str, tuple[str, str]]]:
    """For each section: {type: (relationship id, part)} of the header (or
    footer, `kind`) references in effect. A type a section does not set is
    its predecessor's (Word's "link to previous")."""
    current: dict[str, tuple[str, str]] = {}
    out = []
    for sp in sects:
        for ref in sp.findall(qn(f"w:{kind}Reference")):
            rid = ref.get(qn("r:id"))
            part = rels.get(rid)
            if part and pkg.has(part):
                current[ref.get(qn("w:type")) or "default"] = (rid, part)
        out.append(dict(current))
    return out


def even_and_odd(pkg: Package) -> bool:
    """The file has headers and footers of their own for even pages."""
    return pkg.has("word/settings.xml") and _on(pkg.xml("word/settings.xml").find(qn("w:evenAndOddHeaders")))


def _flow_height_pt(el, width_pt: float) -> float:
    """A rough height for a body paragraph or table: _block_height_pt, plus
    the lines a paragraph's text wraps to in the text column."""
    h = _block_height_pt(el)
    if el.tag != qn("w:p"):
        return h
    sizes = [int(sz.get(qn("w:val"))) / 2 for sz in el.iter(qn("w:sz")) if (sz.get(qn("w:val")) or "").isdigit()
             and int(sz.get(qn("w:val"))) > 0]  # a size of 0 (seen in the wild) draws as the default
    size = max(sizes) if sizes else 11.0
    per_line = max(1, int(width_pt / (0.5 * size)))
    text = "".join(t.text or "" for t in el.iter(qn("w:t")))
    return h + (max(1, -(-len(text) // per_line)) - 1) * 1.15 * size


def spacer_paragraph(height_pt: float):
    """An empty paragraph exactly `height_pt` tall."""
    p = etree.Element(qn("w:p"))
    ppr = etree.SubElement(p, qn("w:pPr"))
    sp = etree.SubElement(ppr, qn("w:spacing"))
    sp.set(qn("w:before"), "0")
    sp.set(qn("w:after"), "0")
    sp.set(qn("w:line"), str(max(20, int(round(height_pt * 20)))))
    sp.set(qn("w:lineRule"), "exact")
    return p


PART_CT = {kind: f"application/vnd.openxmlformats-officedocument.wordprocessingml.{kind}+xml"
           for kind in ("header", "footer")}
PART_REL = {kind: f"http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}"
            for kind in ("header", "footer")}
# CT_SectPr's elements after w:titlePg, in schema order
_AFTER_TITLE_PG = ("textDirection", "bidi", "rtlGutter", "docGrid", "printerSettings", "sectPrChange")


def _set_ref(sp, kind: str, typ: str, rid: str | None) -> None:
    """The section's `kind` (header/footer) reference of type `typ` set to
    `rid` (None: removed). References come first in a sectPr."""
    for ref in sp.findall(qn(f"w:{kind}Reference")):
        if (ref.get(qn("w:type")) or "default") == typ:
            if rid is None:
                sp.remove(ref)
            else:
                ref.set(qn("r:id"), rid)
            return
    if rid is not None:
        ref = etree.Element(qn(f"w:{kind}Reference"))
        ref.set(qn("w:type"), typ)
        ref.set(qn("r:id"), rid)
        sp.insert(0, ref)


def _set_title_pg(sp) -> None:
    el = sp.find(qn("w:titlePg"))
    if el is not None:
        el.attrib.pop(qn("w:val"), None)
        return
    el = etree.Element(qn("w:titlePg"))
    nxt = next((c for c in sp if etree.QName(c).localname in _AFTER_TITLE_PG), None)
    if nxt is not None:
        nxt.addprevious(el)
    else:
        sp.append(el)


def _part_copy(pkg: Package, rels_root, part: str, kind: str, spacer_pt: float | None, ids: list[int]) -> str:
    """A new header (footer, `kind`) part: a copy of `part`, ending in an
    empty line of `spacer_pt` when given, with its own relationships and its
    drawings numbered anew (`ids`: the last drawing id taken), related from
    the document as Word writes one part per reference. Returns the
    relationship id."""
    n = 1
    while pkg.has(f"word/{kind}{n}.xml"):
        n += 1
    name = f"word/{kind}{n}.xml"
    root = etree.fromstring(etree.tostring(pkg.xml(part)))
    for pr in root.iter(qn("wp:docPr")):
        ids[0] += 1
        pr.set("id", str(ids[0]))
    if spacer_pt is not None:
        root.append(spacer_paragraph(spacer_pt))
    pkg.write_part(name, etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True))
    if pkg.has(_rels_part(part)):
        pkg.write_part(_rels_part(name), pkg.read(_rels_part(part)))
    types = pkg.xml("[Content_Types].xml")
    over = etree.SubElement(types, "{%s}Override" % NS["ct"])
    over.set("PartName", "/" + name)
    over.set("ContentType", PART_CT[kind])
    pkg.mark_dirty("[Content_Types].xml")
    taken = {r.get("Id") for r in rels_root.iter("{%s}Relationship" % NS["rel"])}
    k = 1
    while f"rIdFormy{kind.title()}{k}" in taken:
        k += 1
    rid = f"rIdFormy{kind.title()}{k}"
    rel = etree.SubElement(rels_root, "{%s}Relationship" % NS["rel"])
    rel.set("Id", rid)
    rel.set("Type", PART_REL[kind])
    rel.set("Target", posixpath.basename(name))
    pkg.mark_dirty("word/_rels/document.xml.rels")
    return rid


def _max_drawing_id(pkg: Package) -> int:
    best = 0
    for part in pkg.story_parts():
        for pr in pkg.xml(part).iter(qn("wp:docPr")):
            if (pr.get("id") or "").isdigit():
                best = max(best, int(pr.get("id")))
    return best


def clear_header_boxes(data: bytes, sections: set[int]) -> tuple[bytes, list[str]]:
    """A form generated in a template whose header has floating boxes that
    let text run under them and reach below where the body text starts
    (box_reach): on its sections' pages after the first, the header is a
    copy ending in an empty line as deep as the boxes, so the body (the
    form) starts below them; the first page keeps the header and footer it
    had (a different first page, when the file has none), so the
    template's own content there stays where the file put it
    (Template.first_page_room moves a form that starts on that page).
    `sections`: the indexes of the sections the form is in. The template's
    own header parts never change. Returns the document and one info note
    per header part."""
    if not sections:
        return data, []
    pkg = Package(data)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    sects = [p.find(qn("w:pPr")).find(qn("w:sectPr")) for p in body.findall(qn("w:p"))
             if p.find(qn("w:pPr")) is not None and p.find(qn("w:pPr")).find(qn("w:sectPr")) is not None]
    if body.find(qn("w:sectPr")) is not None:
        sects.append(body.find(qn("w:sectPr")))
    rels_name = "word/_rels/document.xml.rels"
    if not pkg.has(rels_name) or not pkg.has("[Content_Types].xml"):
        return data, []
    rels_root = pkg.xml(rels_name)
    rels = {r.get("Id"): posixpath.normpath(posixpath.join("word", r.get("Target", "")))
            for r in rels_root.iter("{%s}Relationship" % NS["rel"]) if r.get("TargetMode") != "External"}
    heads = refs_in_effect(pkg, sects, rels, "header")
    feet = refs_in_effect(pkg, sects, rels, "footer")
    kinds = ["default"] + (["even"] if even_and_odd(pkg) else [])
    grown: dict[str, str] = {}
    firsts: dict[str, str] = {}
    ids = [_max_drawing_id(pkg)]
    notes: list[str] = []
    for k in sorted(s for s in sections if 0 <= s < len(sects)):
        sp, geo = sects[k], _geometry(sects[k])
        reaches = {t: (heads[k][t], box_reach(pkg.xml(heads[k][t][1]), geo)) for t in kinds if t in heads[k]}
        reaches = {t: v for t, v in reaches.items() if v[1] is not None}
        if not reaches:
            continue
        if "default" in reaches and not _on(sp.find(qn("w:titlePg"))):
            first_foot = feet[k].get("default")
            if first_foot is None and "first" in feet[k]:
                continue  # its first page shows no footer, and a first-page one would show
            _set_ref(sp, "header", "first", heads[k]["default"][0])
            if first_foot is not None and first_foot[1] not in firsts:
                firsts[first_foot[1]] = _part_copy(pkg, rels_root, first_foot[1], "footer", None, ids)
            _set_ref(sp, "footer", "first", firsts[first_foot[1]] if first_foot else None)
            _set_title_pg(sp)
        for t, ((_rid, part), reach) in reaches.items():
            if part not in grown:
                grown[part] = _part_copy(pkg, rels_root, part, "header", reach.spacer_pt, ids)
            _set_ref(sp, "header", t, grown[part])
            note = (f"body_moved_below_header: {posixpath.basename(part)} (pages after the first start "
                    f"{(reach.clear_pt - reach.starts_pt) / 72 * 2.54:.1f} cm lower)")
            if note not in notes:
                notes.append(note)
    if not notes:
        return data, []
    pkg.mark_dirty("word/document.xml")
    return pkg.save(), notes


def footer_room(root, geo: Geometry, block_h: float) -> float:
    """Room (pt) to leave under a block put at the top of a footer part so it
    stays clear of the footer's floating shapes: one anchored to a footer
    paragraph keeps its place under that paragraph, unless it reaches above
    it; one fixed on the page stays where it is while the footer grows up."""
    shapes, inline = _floats(root, geo, header=False)
    need = 0.0
    part_top = geo.height_pt - geo.footer_pt - inline  # where the footer's own lines begin
    for rel, top, h, _nowrap in shapes:
        if rel == "part":
            need = max(need, -top)  # drawn above its paragraph, into the block's place
        else:
            # the block will take [part_top - block_h, part_top]; a shape there pushes it up
            if top < part_top and top + h > part_top - block_h:
                need = max(need, part_top - top)
    return need


def _copy_into(tpl: Template, pkg: Package, el, part: str, at_start: bool, header_pt: float | None = None,
               geo: Geometry | None = None) -> None:
    """A copy of body block `el` in header/footer `part`: its pictures'
    relationships copied to the part's own, bookmarks left out (ids are unique).
    In a header (`header_pt`: its distance from the page's top) the copy
    starts below the header's floating shapes (its text boxes take no room
    of their own), so the header grows instead of drawing over them."""
    copy_el = etree.fromstring(etree.tostring(el))
    for bm in list(copy_el.iter(qn("w:bookmarkStart"), qn("w:bookmarkEnd"))):
        bm.getparent().remove(bm)
    doc_rels = pkg.xml("word/_rels/document.xml.rels")
    by_id = {r.get("Id"): r for r in doc_rels.iter("{%s}Relationship" % NS["rel"])}
    rels_name = _rels_part(part)
    if pkg.has(rels_name):
        rels = pkg.xml(rels_name)
    else:
        rels = etree.fromstring(b'<Relationships xmlns="%s"/>' % NS["rel"].encode())
    taken = {r.get("Id") for r in rels.iter("{%s}Relationship" % NS["rel"])}
    mapping: dict[str, str] = {}
    for node in copy_el.iter():
        for attr in REL_ATTRS:
            key = "{%s}%s" % (NS["r"], attr)
            rid = node.get(key)
            if not rid or rid not in by_id:
                continue
            if rid not in mapping:
                n = 1
                while f"rIdFormy{n}" in taken:
                    n += 1
                new_id = f"rIdFormy{n}"
                taken.add(new_id)
                src = by_id[rid]
                rel = etree.SubElement(rels, "{%s}Relationship" % NS["rel"])
                for k, v in src.attrib.items():
                    rel.set(k, v)
                rel.set("Id", new_id)
                mapping[rid] = new_id
            node.set(key, mapping[rid])
    if mapping:
        if pkg.has(rels_name):
            pkg.mark_dirty(rels_name)
        else:
            pkg.write_part(rels_name, etree.tostring(rels, xml_declaration=True, encoding="UTF-8", standalone=True))
    root = pkg.xml(part)
    if header_pt is not None and not at_start:
        lowest, inline, _nowrap = floats_below(root, header_pt, geo)
        need = lowest - inline + 2.0
        if lowest > 0 and need > 0:
            spacer = etree.SubElement(root, qn("w:p"))  # an empty line of its height, before the copy
            ppr = etree.SubElement(spacer, qn("w:pPr"))
            sp = etree.SubElement(ppr, qn("w:spacing"))
            sp.set(qn("w:before"), "0")
            sp.set(qn("w:after"), "0")
            sp.set(qn("w:line"), str(max(20, int(round(need * 20)))))
            sp.set(qn("w:lineRule"), "exact")
    if at_start and geo is not None:
        room = footer_room(root, geo, _block_height_pt(copy_el))
        if room > 0:
            spacer = etree.Element(qn("w:p"))  # an empty line of that height, under the copy
            ppr = etree.SubElement(spacer, qn("w:pPr"))
            sp = etree.SubElement(ppr, qn("w:spacing"))
            sp.set(qn("w:before"), "0")
            sp.set(qn("w:after"), "0")
            sp.set(qn("w:line"), str(max(20, int(round((room + 2.0) * 20)))))
            sp.set(qn("w:lineRule"), "exact")
            root.insert(0, spacer)
    if at_start:
        root.insert(0, copy_el)
    else:
        root.append(copy_el)
    pkg.mark_dirty(part)


def part_options(tpl: Template, groups: list[tuple[Point, list]], remove: list[str] | None = None,
                 header: list[str] | None = None, footer: list[str] | None = None):
    """The groups with the blocks to leave out, and the blocks to print as the
    header or footer of every page (moved into their section's header/footer
    parts). Returns (groups, moves: [(block, kind, parts)], warnings). A block
    ending a section is never removed; a block whose section has no header
    (footer) part stays in the body."""
    by_id = {b.id: b for b in tpl.blocks}
    rels = tpl.rels()
    warnings: list[str] = []
    moves = []
    gone: list[Block] = []
    for kind, ids in (("header", header or []), ("footer", footer or [])):
        for bid in ids:
            b = by_id.get(str(bid))
            if b is None:
                warnings.append(f"block_unknown: {bid}")
                continue
            sect = tpl.section_of(b.child)
            parts = [rels.get(ref.get(qn("r:id"))) for ref in sect.findall(qn(f"w:{kind}Reference"))] \
                if sect is not None else []
            parts = sorted({p for p in parts if p and tpl.pkg.has(p)})
            if not parts or b.section_break:
                warnings.append(f"block_kept: {b.id} ({'section break' if b.section_break else 'no ' + kind})")
                continue
            moves.append((b, kind, parts))
            gone.append(b)
    for bid in remove or []:
        b = by_id.get(str(bid))
        if b is None:
            warnings.append(f"block_unknown: {bid}")
        elif b.section_break:
            warnings.append(f"block_kept: {b.id} (section break)")
        elif b not in gone:
            gone.append(b)
    out = list(groups)
    at = {p.child: i for i, (p, _e) in enumerate(out)}
    for b in gone:
        if b.child in at:
            i = at[b.child]
            p, els = out[i]
            out[i] = (Point(p.id, p.child, True), els)
        else:
            at[b.child] = len(out)
            out.append((Point(f"{b.id}:remove", b.child, True), []))
    return out, moves, warnings


def insert_groups(tpl: Template, groups: list[tuple[Point, list]], title: str | None = None,
                  moves: list | None = None) -> tuple[bytes, dict]:
    """The template with each group of elements at its point (points at
    different body children), and the check that nothing else changed.
    `moves`: body blocks copied into header/footer parts (part_options)."""
    pkg = Package(tpl.data)
    allowed: set[str] = set()
    for b, kind, parts in moves or []:
        geo = tpl.geometry(b.child)
        for part in parts:
            _copy_into(tpl, pkg, b.el, part, at_start=kind == "footer",
                       header_pt=geo.header_pt if kind == "header" else None, geo=geo)
            allowed.update({part, _rels_part(part)})
    root = pkg.xml("word/document.xml")
    body = root.find(qn("w:body"))
    children = list(body)
    emptied: set[int] = set()
    for point, elements in groups:
        if point.child < len(children):
            anchor = children[point.child]
            for el in elements:
                anchor.addprevious(el)
            if point.replace:
                ppr = anchor.find(qn("w:pPr"))
                if ppr is not None and ppr.find(qn("w:sectPr")) is not None:
                    for child in list(anchor):  # the marker ends a section: keep the break, drop its text
                        if child is not ppr:
                            anchor.remove(child)
                    emptied.add(point.child)
                else:
                    body.remove(anchor)
        else:
            for el in elements:
                body.append(el)
    pkg.mark_dirty("word/document.xml")
    if title and pkg.has("docProps/core.xml"):
        core = pkg.xml("docProps/core.xml")
        el = core.find(f"{{{DC_NS}}}title")
        if el is None:
            el = etree.SubElement(core, f"{{{DC_NS}}}title")
        el.text = title[:250]
        pkg.mark_dirty("docProps/core.xml")
    out = pkg.save()
    return out, check_groups(tpl.data, out, [(p, len(e)) for p, e in groups], emptied, allowed)


def check(before: bytes, after: bytes, point: Point, inserted: int, emptied: bool = False) -> dict:
    return check_groups(before, after, [(point, inserted)], {point.child} if emptied else set())


def check_groups(before: bytes, after: bytes, groups: list[tuple[Point, int]], emptied: set[int],
                 allowed: set[str] | None = None) -> dict:
    """Every part but word/document.xml and docProps/core.xml byte-identical
    (and the header/footer parts blocks were moved into, `allowed`); in
    document.xml every original child of the body XML-identical and in order
    around the inserted runs."""
    allowed = allowed or set()
    a, b = _parts(before), _parts(after)
    changed = sorted(n for n in a if n in b and a[n] != b[n])
    problems = [f"part changed: {n}" for n in changed
                if n not in ("word/document.xml", "docProps/core.xml") and n not in allowed]
    problems += [f"part added: {n}" for n in sorted(set(b) - set(a)) if n not in allowed]
    problems += [f"part removed: {n}" for n in sorted(set(a) - set(b))]
    oroot = etree.fromstring(a["word/document.xml"])
    nroot = etree.fromstring(b["word/document.xml"])
    if dict(oroot.attrib) != dict(nroot.attrib) or oroot.nsmap != nroot.nsmap:
        problems.append("document root changed")
    old = list(oroot.find(qn("w:body")))
    new = list(nroot.find(qn("w:body")))
    at = {p.child: (p, n) for p, n in groups}
    removed = sum(1 for p, _n in groups if p.replace and p.child not in emptied)
    inserted = sum(n for _p, n in groups)
    kept, j = 0, 0
    if len(at) != len(groups):
        problems.append("two insertions at the same place")
    elif len(new) != len(old) + inserted - removed:
        problems.append(f"body has {len(new)} children, expected {len(old) + inserted - removed}")
    else:
        for i in range(len(old) + 1):
            if i in at:
                p, n = at[i]
                j += n
                if p.replace and i < len(old):
                    if i in emptied:
                        o, m = old[i].find(qn("w:pPr")), new[j].find(qn("w:pPr"))
                        same = o is not None and m is not None and _c14n(o) == _c14n(m)
                        kept += same
                        if not same:
                            problems.append("the emptied marker lost its section properties")
                        j += 1
                    continue
            if i == len(old):
                break
            if _c14n(old[i]) == _c14n(new[j]):
                kept += 1
            else:
                problems.append(f"template block {i} changed")
            j += 1
    return {"ok": not problems, "parts_unchanged": sum(1 for n in a if b.get(n) == a[n]),
            "parts_changed": changed, "blocks_kept": kept, "blocks_total": len(old) - removed,
            "inserted": inserted,
            "insertions": [{"at": p.id, "inserted": n} for p, n in groups if not p.id.endswith(":remove")],
            "problems": problems[:20]}


# ----------------------------------------------------------------- analysis


def _marked_copy(tpl: Template) -> bytes:
    """The template with an invisible bookmark at the start of every block,
    for reading where each block lands on the rendered pages."""
    pkg = Package(tpl.data)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    blocks = [el for el in body if el.tag in BLOCK_TAGS]
    next_id = max(tpl.max_bookmark_id() + 1, 90000)
    for i, el in enumerate(blocks):
        par = el if el.tag == qn("w:p") else el.find(".//" + qn("w:p"))
        if par is None:
            continue
        start = etree.Element(qn("w:bookmarkStart"))
        start.set(qn("w:id"), str(next_id))
        start.set(qn("w:name"), f"{MARK}{i}")
        end = etree.Element(qn("w:bookmarkEnd"))
        end.set(qn("w:id"), str(next_id))
        at = 1 if par.find(qn("w:pPr")) is not None else 0
        par.insert(at, start)
        par.insert(at + 1, end)
        next_id += 1
    pkg.mark_dirty("word/document.xml")
    return pkg.save()


FRAME_PAGES = 4  # empty pages per section in _frame_copy: its first page, then even and odd ones


def _frame_copy(tpl: Template) -> bytes:
    """The template with its body emptied: FRAME_PAGES empty pages per
    section, each starting on a new page, so a rendering draws only what the
    headers and footers draw (their floating boxes too)."""
    pkg = Package(tpl.data)
    body = pkg.xml("word/document.xml").find(qn("w:body"))
    final = body.find(qn("w:sectPr"))
    breaks = [p for p in body.findall(qn("w:p"))
              if p.find(qn("w:pPr")) is not None and p.find(qn("w:pPr")).find(qn("w:sectPr")) is not None]
    for el in list(body):
        if el is not final and el not in breaks:
            body.remove(el)
    for end in breaks + ([final] if final is not None else []):
        if end is not final:
            for child in list(end):
                if child.tag != qn("w:pPr"):
                    end.remove(child)
        sp = end if end is final else end.find(qn("w:pPr")).find(qn("w:sectPr"))
        kind = sp.find(qn("w:type"))
        if kind is not None:
            kind.set(qn("w:val"), "nextPage")
        # a plain paragraph on the section's first page, then one starting each further page (a trailing
        # page break would leave no page behind it)
        end.addprevious(etree.Element(qn("w:p")))
        for _ in range(FRAME_PAGES - 1):
            p = etree.Element(qn("w:p"))
            etree.SubElement(etree.SubElement(p, qn("w:pPr")), qn("w:pageBreakBefore"))
            end.addprevious(p)
    pkg.mark_dirty("word/document.xml")
    return pkg.save()


def _drawn(page) -> list[tuple[float, float, float, float]]:
    """What a rendered page draws, as rectangles: its lines of text, its
    pictures, and its strokes and fills that show (not white)."""
    out = [tuple(ln["bbox"]) for blk in page.get_text("dict")["blocks"] for ln in blk.get("lines", [])
           if any(sp["text"].strip() for sp in ln["spans"])]
    out += [tuple(info["bbox"]) for info in page.get_image_info()]
    for d in page.get_drawings():
        fill, color = d.get("fill"), d.get("color")
        if color is None and (fill is None or all(c > 0.97 for c in fill)):
            continue
        r = d["rect"]
        out.append((r.x0, r.y0, r.x1, r.y1))
    return out


def _frame_pages(tpl: Template, page_count: int, pos: dict) -> dict[int, dict]:
    """For each page of the rendered template: what its header and footer
    draw ({"items", "head_bottom", "foot_top"}), from a rendering of
    _frame_copy matched by section, first page and even/odd. {} when it
    cannot be rendered."""
    import pymupdf

    from .. import office
    from . import symbols

    sects = tpl.sect_prs()
    if not sects or not pos:
        return {}
    try:
        pdf = pymupdf.open(stream=office.convert(symbols.render_copy(_frame_copy(tpl)), "docx", "pdf",
                                                 pdfua=False), filetype="pdf")
    except Exception:  # noqa: BLE001 - the bands then come from the template's own rendering
        return {}
    try:
        ext = []
        for page in pdf:
            h = page.rect.height
            items = _drawn(page)
            # a watermark, a background or a side strip across the middle bounds neither
            edge = [r for r in items if not (r[1] < h / 2 < r[3]) and r[3] - r[1] < 0.4 * h]
            ext.append({"items": items,
                        "head_bottom": max((r[3] for r in edge if (r[1] + r[3]) / 2 < h / 2), default=None),
                        "foot_top": min((r[1] for r in edge if (r[1] + r[3]) / 2 >= h / 2), default=None)})
    finally:
        pdf.close()
    if len(ext) < FRAME_PAGES * len(sects):
        return {}
    index = {id(sp): i for i, sp in enumerate(sects)}
    starts = sorted((page, index.get(id(tpl.section_of(b.child)), 0))
                    for b in tpl.blocks if b.index in pos for page in [pos[b.index][0]])
    first: dict[int, int] = {}
    for page, k in starts:
        first.setdefault(k, page)
    even = even_and_odd(tpl.pkg)
    out: dict[int, dict] = {}
    k = 0
    for pno in range(page_count):
        here = [s for page, s in starts if page == pno]
        before = [s for page, s in starts if page < pno]
        k = here[0] if here else (before[-1] if before else k)
        base = k * FRAME_PAGES
        if pno == first.get(k) and _on(sects[k].find(qn("w:titlePg"))):
            out[pno] = ext[base]
        else:
            out[pno] = ext[base + 1 if even and (pno + 1) % 2 == 0 else base + 2]
    return out


def _furniture(r, items) -> bool:
    """A rectangle drawn where the header or footer draws one (its own text,
    picture or line: same lines, overlapping across)."""
    for f in items:
        if abs(r[1] - f[1]) < 2.5 and abs(r[3] - f[3]) < 2.5 and min(r[2], f[2]) - max(r[0], f[0]) > \
                0.5 * min(r[2] - r[0], f[2] - f[0]) - 0.5:
            return True
    return False


def _run_bottom(items, top: float, limit: float, gap: float = 60.0) -> float | None:
    """The bottom of what is drawn from `top` down while it goes on (no gap
    over `gap` pt): a block's own lines, rows and borders, not the footnotes
    or a box far below it. None when nothing starts near `top`."""
    bottom = None
    for r in sorted((r for r in items if r[1] >= top - 2 and r[3] <= limit + 2), key=lambda r: r[1]):
        if r[1] - (top if bottom is None else bottom) > gap:
            break
        bottom = r[3] if bottom is None else max(bottom, r[3])
    return bottom


def _positions(pdf) -> dict[int, tuple[int, float]]:
    out = {}
    for raw, dest in (pdf.resolve_names() or {}).items():
        name = raw.replace("#5F", "_")
        if not name.startswith(MARK) or dest.get("page", -1) < 0 or "to" not in dest:
            continue
        try:
            idx = int(name[len(MARK):])
        except ValueError:
            continue
        page = dest["page"]
        out[idx] = (page, pdf[page].rect.height - float(dest["to"][1]))
    return out


def _frac(box, w, h) -> list[float]:
    x0, y0, x1, y1 = box
    return [round(max(0.0, min(1.0, v)), 4) for v in (x0 / w, y0 / h, x1 / w, y1 / h)]


def _squash(text: str) -> str:
    return re.sub(r"\s+", "", text)


def _own_bottom(lines: list[tuple[float, float, str]], top: float, limit: float, text: str) -> float | None:
    """The bottom of a block's own lines from `top` down: lines of its text,
    stopping at the first that is not (the footer, or the next page's
    furniture), never past `limit`."""
    want = _squash(text)
    bottom = None
    for y0, y1, line in sorted(lines):
        if y0 < top - 2 or y1 > limit + 2:
            continue
        got = _squash(line)
        if not got:
            continue
        if want and got in want:
            bottom = y1
        elif bottom is not None or not want:
            break
    return bottom


def analyze(data: bytes, previews: bool = True, max_pages: int = 8, dpi: int = 110) -> dict:
    from .. import office
    from . import symbols

    tpl = Template(data)
    geo = tpl.geometry()
    headers, footers = tpl.header_footer("header"), tpl.header_footer("footer")
    points = tpl.points()
    suggested = tpl.suggest()
    warnings = [f"static_page_count: {text}" for text in tpl.static_page_counts()]
    warnings += symbols.report(data, dropped_only=True)  # only a symbol left out is worth a word
    warnings += tpl.header_overlaps()
    blocks_out = [{"id": b.id, "kind": b.kind, "role": b.role, "text": b.text[:200], "page": None, "box": None,
                   **({"group": b.group, "group_kind": b.group_kind} if b.group else {}),
                   **({"letterhead": True} if b.letterhead else {})} for b in tpl.blocks]
    pages_out: list[dict] = []
    page_count = None
    frames: dict[int, dict] = {}  # page -> {"header": y, "footer": y} in pt: where the body may go
    if office.soffice_available():
        import pymupdf

        pdf_bytes = office.convert(symbols.render_copy(_marked_copy(tpl)), "docx", "pdf", pdfua=False,
                                   destinations=True)
        pdf = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        try:
            page_count = pdf.page_count
            pos = _positions(pdf)
            if not pos and tpl.blocks:
                warnings.append("layout_unavailable: the rendered template gave no block positions")
            x0, x1 = geo.left_pt, geo.width_pt - geo.right_pt
            page_lines: dict[int, list] = {}
            for pno in range(pdf.page_count):
                page_lines[pno] = [(ln["bbox"][1], ln["bbox"][3], "".join(sp["text"] for sp in ln["spans"]))
                                   for blk in pdf[pno].get_text("dict")["blocks"] for ln in blk.get("lines", [])]
            # what the headers and footers draw on each page (their own rendering): the rest is the body's
            framed = _frame_pages(tpl, pdf.page_count, pos)
            body_items = {pno: [r for r in _drawn(pdf[pno]) if not _furniture(r, fx["items"])]
                          for pno, fx in framed.items()}
            spans: dict[int, list[tuple[float, float]]] = {}
            for b, out in zip(tpl.blocks, blocks_out):
                if b.index not in pos:
                    continue
                page, top = pos[b.index]
                pr = pdf[page].rect
                nxt = next((pos[o.index][1] for o in tpl.blocks[b.index + 1:]
                            if o.index in pos and pos[o.index][0] == page), None)
                limit = nxt if nxt is not None else pr.height - min(geo.bottom_pt, geo.footer_pt + 12)
                if nxt is not None:
                    bottom = nxt
                else:
                    if page in framed:  # the page's last block: the body drawn on from its top is its own
                        own = _run_bottom(body_items[page], top, limit)
                    else:
                        own = _own_bottom(page_lines[page], top, limit, b.text)
                    bottom = (own + 2) if own is not None else top + max(14.0, tpl.fonts["size_pt"] * 1.4)
                bottom = max(bottom, top + 6)
                out["page"] = page + 1
                out["box"] = _frac((x0, top - 1, x1, bottom), pr.width, pr.height)
                spans.setdefault(page, []).append((top - 1, bottom))
            for pno in range(pdf.page_count):
                pr = pdf[pno].rect
                body = spans.get(pno)
                fx = framed.get(pno)
                if fx is not None:
                    # the header down to what it draws (its floating boxes too), never above where the body
                    # may start; the footer up to what it draws, never below where the body must end
                    first = min((r[1] for r in body_items[pno]), default=geo.top_pt)
                    head = max(fx["head_bottom"], min(first, geo.top_pt)) if fx["head_bottom"] is not None else \
                        max(geo.top_pt * 0.5, min(first, geo.top_pt + 200))
                    foot = min(pr.height if fx["foot_top"] is None else fx["foot_top"], pr.height - geo.bottom_pt)
                    frames[pno] = {"header": head, "footer": max(foot, head + 6),
                                   "last": max((b_ for _t, b_ in body), default=head) if body else head,
                                   "height": pr.height, "width": pr.width}
                    continue
                head_bottom = min(t for t, _b in body) if body else geo.top_pt
                last = max(b_ for _t, b_ in body) if body else geo.top_pt
                below = [y0 for y0, _y1, line in page_lines[pno] if y0 > last + 1 and line.strip()]
                below += [r.y0 for info in pdf[pno].get_image_info() for r in [pymupdf.Rect(info["bbox"])]
                          if r.y0 > last + 1]
                foot_top = min(below + [pr.height - geo.bottom_pt]) if below else pr.height - geo.bottom_pt
                frames[pno] = {"header": max(geo.top_pt * 0.5, min(head_bottom, geo.top_pt + 200)),
                               "footer": max(foot_top, last), "last": last, "height": pr.height,
                               "width": pr.width}
            if previews:
                for page in list(pdf)[:max_pages]:
                    pix = page.get_pixmap(dpi=dpi, alpha=False)
                    pages_out.append({"page": page.number + 1, "width": pix.width, "height": pix.height,
                                      "png": pix.tobytes("png")})
            sizes = [(p.rect.width, p.rect.height) for p in pdf]
        finally:
            pdf.close()
    else:
        sizes = []
        warnings.append("pdf_unavailable: LibreOffice is not installed here; no page images or boxes")
    by_id = {o["id"]: o for o in blocks_out}
    parts = []
    for page_no, (w, h) in enumerate(sizes, 1):
        fr = frames.get(page_no - 1)
        if headers:
            bottom = fr["header"] if fr else max(geo.top_pt, geo.header_pt + 12)
            parts.append({"id": "header", "kind": "header", "page": page_no, "label_he": "כותרת עליונה",
                          "box": _frac((geo.left_pt, min(geo.header_pt, bottom - 6), geo.width_pt - geo.right_pt,
                                        bottom), w, h)})
        if footers:
            top = fr["footer"] if fr else min(h - geo.bottom_pt, h - geo.footer_pt - 12)
            parts.append({"id": "footer", "kind": "footer", "page": page_no, "label_he": "כותרת תחתונה",
                          "box": _frac((geo.left_pt, top, geo.width_pt - geo.right_pt,
                                        max(top + 6, h - geo.footer_pt)), w, h)})
    for b in tpl.blocks:
        if b.role in ("empty",):
            continue
        o = by_id[b.id]
        parts.append({"id": b.id, "kind": b.role if b.role != "image" else "fixed_text", "page": o["page"],
                      "box": o["box"], "label_he": ROLE_LABEL_HE.get(b.role, "טקסט קבוע"), "excerpt": b.text[:80],
                      "block_kind": b.kind, **({"group": b.group, "group_kind": b.group_kind} if b.group else {}),
                      **({"letterhead": True} if b.letterhead else {})})
    for p in points:
        o = by_id.get(p["block"]) if p["block"] else None
        if p["kind"] == "placeholder":
            p["page"], p["box"] = (o["page"], o["box"]) if o else (None, None)
        elif p["kind"] == "paragraph":
            box = o["box"] if o else None
            p["page"] = o["page"] if o else None
            p["box"] = [box[0], max(0.0, box[1] - 0.003), box[2], box[1] + 0.003] if box else None
        else:
            last = next((by_id[b.id] for b in reversed(tpl.blocks) if by_id[b.id]["box"]), None)
            p["page"] = last["page"] if last else None
            p["box"] = ([last["box"][0], last["box"][3] - 0.003, last["box"][2], last["box"][3] + 0.003]
                        if last else None)
        p.pop("block", None)
    region = _region(tpl, suggested, by_id, frames, geo)
    kind = _document_kind(tpl)
    body_area = None
    if frames.get(0):
        fr = frames[0]
        top = fr["header"]
        for b in tpl.blocks:  # a letterhead at the top of the body stays: the body starts under it
            o = by_id[b.id]
            if b.letterhead and o["page"] == 1 and o["box"]:
                top = max(top, o["box"][3] * fr["height"])
        body_area = {"page": 1, "box": _frac((geo.left_pt, top, geo.width_pt - geo.right_pt, max(fr["footer"], top + 6)),
                                             fr["width"], fr["height"])}
    has_logo = lambda items: any(i["has_image"] for i in items)  # noqa: E731
    return {
        "format": "docx",
        "page_size": _page_size_name(geo),
        "page_count": page_count,
        "page": geo.public(),
        "sections": len(tpl.sect_prs()),
        "fonts": {"family": tpl.fonts["family"], "size_pt": tpl.fonts["size_pt"]},
        "header": {"has_logo": has_logo(headers), "text": " ".join(i["text"] for i in headers)[:400],
                   "parts": headers},
        "footer": {"has_logo": has_logo(footers), "text": " ".join(i["text"] for i in footers)[:400],
                   "parts": footers},
        "has_declaration": any(b.role == "declaration" for b in tpl.blocks),
        "has_signatures": any(b.role == "signatures" for b in tpl.blocks),
        "document_kind": kind,
        "body_area": body_area,
        "blocks": blocks_out,
        "parts": parts,
        "insert_points": points,
        "suggested_insert_at": suggested,
        "suggested_region": region,
        "pages": pages_out,
        "warnings": warnings,
    }


def _document_kind(tpl: Template) -> str:
    """"full_form" when the body is a form of its own (many lines of text,
    fill-in lines, lists to tick, tables to fill); "letterhead" when it is
    mostly empty (a header, a footer, a marker or a title)."""
    text_blocks = [b for b in tpl.blocks if b.text and b.role != "placeholder"]
    fills = sum(1 for b in tpl.blocks if FILL.search(b.text))
    lists = {b.group for b in tpl.blocks if b.group}
    chars = sum(len(b.text) for b in text_blocks)
    if len(text_blocks) >= 8 or fills >= 3 or lists or chars >= 600:
        return "full_form"
    return "letterhead"


def _region(tpl: Template, suggested: str, by_id: dict, frames: dict, geo: Geometry) -> dict | None:
    """Where the new form's body will be: real height, inside the page's body
    (never into its header or footer). Placeholder: its own box. Before a
    block: from that block's top. At the end: the space left after the last
    block. When that space is under MIN_REGION of the page, the body starts
    on a new page: the body area between the header and the footer, with
    "new_page". None without a rendering."""
    point = tpl.resolve(suggested)
    if not frames:
        return None
    if point.id == "end":
        last = next((by_id[b.id] for b in reversed(tpl.blocks) if by_id[b.id]["box"]), None)
        page = (last["page"] - 1) if last else 0
        top = last["box"][3] if last else None
    else:
        block = next((b for b in tpl.blocks if b.child == point.child), None)
        o = by_id.get(block.id) if block is not None else None
        if not o or not o["box"]:
            return None
        page, top = o["page"] - 1, o["box"][1]
    fr = frames.get(page)
    if fr is None:
        return None
    h, w = fr["height"], fr["width"]
    x0, x1 = geo.left_pt / w, (geo.width_pt - geo.right_pt) / w
    foot = fr["footer"] / h
    head = fr["header"] / h
    if top is None:
        top = head
    if point.replace:
        bottom = min(foot, max(by_id[next(b.id for b in tpl.blocks if b.child == point.child)]["box"][3],
                               top + MIN_REGION))
    elif point.id == "end":
        bottom = foot
    else:
        bottom = min(foot, top + 0.15)
    if bottom - top >= MIN_REGION:
        return {"page": page + 1, "box": [round(x0, 4), round(top, 4), round(x1, 4), round(bottom, 4)]}
    # no room left on that page: the body begins on the next one
    nxt = frames.get(page + 1, fr)
    return {"page": page + 2, "new_page": True,
            "box": [round(x0, 4), round(nxt["header"] / nxt["height"], 4), round(x1, 4),
                    round(nxt["footer"] / nxt["height"], 4)]}


def _page_size_name(geo: Geometry) -> str:
    w, h = sorted((geo.width_pt, geo.height_pt))
    for name, (a, b) in {"A4": (595.3, 841.9), "Letter": (612, 792), "Legal": (612, 1008), "A5": (419.5, 595.3),
                         "A3": (841.9, 1190.6)}.items():
        if abs(w - a) < 4 and abs(h - b) < 4:
            return name
    return "custom"
