"""Plan parsing shared by every format."""

from __future__ import annotations

from dataclasses import dataclass, field

from . import morph
from .errors import bad_request

KNOWN_TYPES = {"rename_entity", "replace_text", "delete_text", "replace_logo", "replace_image", "insert_line",
               "insert_text", "bump_version_label"}


@dataclass
class Plan:
    renames: list[morph.RenameRule] = field(default_factory=list)
    logos: list[dict] = field(default_factory=list)
    inserts: list[dict] = field(default_factory=list)
    versions: list[dict] = field(default_factory=list)
    unknown: list[dict] = field(default_factory=list)


def parse(plan: dict) -> Plan:
    if not isinstance(plan, dict):
        raise bad_request("plan must be an object")
    rules = plan.get("rules")
    if not isinstance(rules, list):
        raise bad_request("plan.rules must be a list")
    out = Plan()
    seen = set()
    for raw in rules:
        if not isinstance(raw, dict):
            continue
        rid = str(raw.get("id") or "")
        if not rid or rid in seen:
            raise bad_request(f"every rule needs a unique id (got {rid!r})")
        seen.add(rid)
        if raw.get("enabled", True) is False:
            continue
        rtype = raw.get("type")
        if rtype == "rename_entity":
            rule = morph.rule_from_plan(raw)
            if not rule.find or not rule.replace:
                raise bad_request(f"rule {rid}: find and replace are required")
            if rule.legal_contexts not in ("keep", "replace", "review"):
                raise bad_request(f"rule {rid}: legal_contexts must be keep, replace or review")
            out.renames.append(rule)
        elif rtype in ("replace_text", "delete_text"):
            try:
                rules = morph.rules_from_generic(raw)
            except ValueError as exc:
                raise bad_request(f"rule {rid}: {exc}") from exc
            if not rules or any(not r.find for r in rules):
                raise bad_request(f"rule {rid}: every pair needs a find")
            if rtype == "replace_text" and any(not r.replace for r in rules):
                raise bad_request(f"rule {rid}: every pair needs a replace (use delete_text to remove text)")
            if rtype == "delete_text" and raw.get("scope", "span") not in ("span", "line"):
                raise bad_request(f"rule {rid}: scope must be span or line")
            out.renames.extend(rules)
        elif rtype == "replace_logo" or (rtype == "replace_image" and not str(raw.get("match") or "").startswith(
                "image_similar_to")):
            out.logos.append(raw)
        elif rtype == "insert_line" or (rtype == "insert_text" and str(raw.get("placement") or "footer") in (
                "footer", "above_footer_code")):
            if not str(raw.get("text") or "").strip():
                raise bad_request(f"rule {rid}: {rtype} needs text")
            out.inserts.append(raw)
        elif rtype == "bump_version_label":
            out.versions.append(raw)
        else:
            out.unknown.append(raw)
    return out


def should_apply(needs_decision: bool, decision: str | None) -> bool:
    """needs_decision occurrences are kept unless decided "replace"; the rest
    are replaced unless decided "keep"."""
    if needs_decision:
        return decision == "replace"
    return decision != "keep"


OVERLAP_REASON_HE = "חופף לשינוי אחר באותו מקום בטקסט"


def resolve_overlaps(items: list, span) -> tuple[list, list]:
    """Edits of the same text (one paragraph, one PDF flow) from different
    rules may overlap; patching both would garble it. The longest edit wins
    (then the earliest); returns (kept in text order, dropped). See covered()
    for whether a dropped edit was made redundant or lost."""
    order = sorted(items, key=lambda it: (-(span(it)[1] - span(it)[0]), span(it)[0]))
    kept: list = []
    dropped: list = []
    for it in order:
        s, e = span(it)
        if any(s < ke and ks < e for ks, ke in (span(k) for k in kept)):
            dropped.append(it)
        else:
            kept.append(it)
    kept.sort(key=lambda it: span(it)[0])
    return kept, dropped


def covered(item, kept: list, span) -> bool:
    """A dropped edit lies wholly inside an edit that was made: nothing it
    asked for is lost. A partial overlap loses the rest of it."""
    s, e = span(item)
    return any(ks <= s and e <= ke for ks, ke in (span(k) for k in kept))
