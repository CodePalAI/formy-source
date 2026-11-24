"""Occurrences of plan rules in a PDF text model, with page geometry."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from .. import arabic, morph
from ..morph import RenameRule
from .textmodel import Char, DocModel, Flow, Segment

ARABIC_OLD_NAME = re.compile(r"مؤسسة\s+التأمين\s+الوطني")
ARABIC_KEY = "مؤسسةالتأمينالوطني"
_ARABIC_NOISE = re.compile("[\u064b-\u065f\u0670\u0640\\s]")


def arabic_key(text: str) -> str:
    """Arabic text with presentation forms folded, marks, tatweel and all
    spaces removed (PDF extraction splits words around the shadda)."""
    return _ARABIC_NOISE.sub("", unicodedata.normalize("NFKC", text))


@dataclass
class PdfOccurrence:
    id: str
    rule_id: str
    kind: str
    variant: str
    text: str
    replacement: str | None
    needs_decision: bool
    page: int  # 0-based
    flow: Flow
    start: int
    end: int
    hints: list[str] = field(default_factory=list)
    note_he: str = ""
    context: dict = field(default_factory=dict)
    scope: str = ""  # delete_text: span | line
    pair_index: int | None = None
    find: str = ""
    unedited: str = ""  # see morph.Occurrence.unedited
    grammar: str = ""  # see morph.Occurrence.grammar
    # A number on an Arabic line swapped for one of the same digits and length
    # (apply.digits_swap): made only in the run's own font with nothing else moving.
    arabic_digits: bool = False

    def pair_fields(self) -> dict:
        return morph.pair_fields(self.pair_index, self.find)

    @property
    def parts(self) -> list[tuple[Segment, list[Char]]]:
        """Matched characters grouped by segment (visual left-to-right order)."""
        groups: dict[int, tuple[Segment, list[Char]]] = {}
        order: list[int] = []
        for seg, _ti, ch in self.flow.chars_for(self.start, self.end):
            if ch is None:
                continue
            key = id(seg)
            if key not in groups:
                groups[key] = (seg, [])
                order.append(key)
            groups[key][1].append(ch)
        out = []
        for key in order:
            seg, chars = groups[key]
            chars.sort(key=lambda c: c.x0)
            out.append((seg, chars))
        return out

    @property
    def rects(self) -> list[list[float]]:
        rects = []
        for _seg, chars in self.parts:
            rects.append([round(min(c.bbox[0] for c in chars), 2), round(min(c.bbox[1] for c in chars), 2),
                          round(max(c.bbox[2] for c in chars), 2), round(max(c.bbox[3] for c in chars), 2)])
        return rects

    @property
    def bbox(self) -> list[float]:
        rs = self.rects
        if not rs:
            return [0, 0, 0, 0]
        return [min(r[0] for r in rs), min(r[1] for r in rs), max(r[2] for r in rs), max(r[3] for r in rs)]

    def public(self) -> dict:
        return {
            "occurrence_id": self.id,
            "rule_id": self.rule_id,
            "kind": self.kind,
            "language": "ar" if self.kind == "arabic_name" else arabic.language_of(self.text),
            "variant": self.variant,
            "text": morph.canonical(self.text),
            "replacement": self.replacement,
            "needs_decision": self.needs_decision,
            "page": self.page + 1,
            "bbox": self.bbox,
            "rects": self.rects,
            "line_break": "\n" in self.text,
            "context": self.context,
            "hints": self.hints,
            "note_he": self.note_he,
            **({"scope": self.scope} if self.scope else {}),
            **self.pair_fields(),
            **({"unedited": self.unedited} if self.unedited else {}),
            **({"grammar": self.grammar} if self.grammar else {}),
        }


def flow_location(flow_index: int, flow: Flow) -> str:
    return f"p{flow.page + 1}:f{flow_index}"


def find(model: DocModel, rules: list[RenameRule]) -> tuple[list[PdfOccurrence], list[dict]]:
    occs: list[PdfOccurrence] = []
    protected: list[dict] = []
    for page in model.pages:
        for fi, flow in enumerate(page.flows):
            text = flow.text
            loc = flow_location(fi, flow)
            arabic_matched = 0  # the Arabic name's occurrences an Arabic rule matched in this flow
            for rule in rules:
                found, prot = morph.find_occurrences(text, rule)
                if rule.morphology == morph.ARABIC:
                    arabic_matched += sum(1 for o in found if ARABIC_KEY in arabic_key(o.text))
                for o in found:
                    oid = morph.occurrence_id(rule.id, loc, o.start, o.text)
                    occs.append(PdfOccurrence(
                        oid, rule.id, o.kind, o.variant, o.text, o.replacement, o.needs_decision, page.page, flow,
                        o.start, o.end, list(o.hints), o.note_he, morph.context_window(text, o.start, o.end),
                        o.scope, o.pair_index, o.find, o.unedited, o.grammar,
                    ))
                for p in prot:
                    chars = [c for _s, _t, c in flow.chars_for(p.start, p.end) if c is not None]
                    bbox = _union(chars)
                    protected.append({"rule_id": rule.id, "text": morph.canonical(p.text), "page": page.page + 1,
                                      "bbox": bbox})
            renames = [r for r in rules if r.rule_type == "rename_entity"]
            if renames:
                nf = arabic_key(text)
                if ARABIC_KEY in nf:
                    # Offsets do not survive the normalisation; report the flow. Only the
                    # occurrences no Arabic rule matched (an unrelated Arabic rule hid them all).
                    for k, m in enumerate(re.finditer(ARABIC_KEY, nf)):
                        if k < arabic_matched:
                            continue
                        oid = morph.occurrence_id("arabic", loc, k, m.group(0))
                        occs.append(PdfOccurrence(
                            oid, renames[0].id, "arabic_name", "مؤسسة التأمين الوطني", m.group(0), None, True,
                            page.page, flow, 0, 0, ["arabic"], "שם הארגון בערבית – לבדיקה ידנית בלבד",
                            {"before": "", "match": m.group(0), "after": ""},
                        ))
    return occs, protected


def _union(chars: list[Char]) -> list[float]:
    if not chars:
        return [0, 0, 0, 0]
    return [round(min(c.bbox[0] for c in chars), 2), round(min(c.bbox[1] for c in chars), 2),
            round(max(c.bbox[2] for c in chars), 2), round(max(c.bbox[3] for c in chars), 2)]
