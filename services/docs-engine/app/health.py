"""Document health: what the library KPIs count, computed from logical text."""

from __future__ import annotations

import collections
import datetime as _dt
import re

from . import morph
from .morph import RenameRule

STANDARD_RENAME = RenameRule(
    id="health",
    find="המוסד לביטוח לאומי",
    replace="הביטוח הלאומי",
    extra_variants=["המוסד לביטוח הלאומי", "מוסד ביטוח לאומי"],
    exceptions=["דמי ביטוח לאומי", "דמי הביטוח הלאומי"],
    ambiguous=[
        {"pattern": "המוסד", "morphology": "he_definite_np"},
        {"pattern": "ביטוח לאומי", "morphology": "he_bare_np"},
    ],
)

NEW_NAME = re.compile(f"{morph.NOT_BEFORE}{morph.PREFIX}{morph.phrase_regex('ביטוח הלאומי')}{morph.NOT_AFTER}")
ARABIC_OLD_NAME = re.compile(r"مؤسسة\s+التأمين\s+الوطني")
FAX = re.compile(f"{morph.NOT_BEFORE}(?:ו|ב|ל|ה)?פקס(?:ים)?{morph.NOT_AFTER}|\\bfax\\b", re.IGNORECASE)
WHATSAPP = re.compile(r"וואטסאפ|ווטסאפ|וואטסאפ|whats\s*app", re.IGNORECASE)
GENDER_NOTE = re.compile(r"בלשון\s+זכר")
# בל/972, also with a geresh: בל'20480, בל'/ 395 (and their visual-order mirrors).
# Each optional mark owns the spaces after it, so a run of spaces can be read
# only one way: two \s* side by side made a long run quadratic.
FORM_CODE = re.compile(
    r"(?:בל\s*(?:['׳]\s*(?:/\s*)?|/\s*)(\d{2,5}[א-ת]?)(?!\d))|(?:/\s*(?:['׳]\s*)?בל\s*(\d{2,5}[א-ת]?)(?!\d))"
    r"|(?:(?<![\d.])(\d{2,5})\s*(?:/\s*(?:['׳]\s*)?|['׳]\s*)בל(?![א-ת]))"
)
VERSION_LABEL = re.compile(r"(?<![\d.])(0?[1-9]|1[0-2])\s*[./]\s*((?:19|20)\d{2})(?![\d])")

HEBREW = re.compile("[\u05d0-\u05ea]")
ARABIC = re.compile("[\u0620-\u064a]")
LATIN = re.compile("[A-Za-z]")


def _arabic_count(text: str) -> int:
    import unicodedata

    folded = re.sub("[\u064b-\u065f\u0670\u0640\\s]", "", unicodedata.normalize("NFKC", text))
    return folded.count("مؤسسةالتأمينالوطني")


def language_of(text: str) -> str:
    he, ar, lat = len(HEBREW.findall(text)), len(ARABIC.findall(text)), len(LATIN.findall(text))
    script = he + ar
    if script < 20:
        return "other" if lat >= 20 else ("he" if he else "other")
    if he and ar and min(he, ar) / script >= 0.2:
        return "mixed"
    return "he" if he >= ar else "ar"


def form_code_and_version(text: str) -> tuple[str | None, str | None]:
    codes = collections.Counter()
    first_pos = {}
    for m in FORM_CODE.finditer(text):
        code = m.group(1) or m.group(2) or m.group(3)
        codes[code] += 1
        first_pos.setdefault(code, m.end())
    code = codes.most_common(1)[0][0] if codes else None
    version = None
    if code is not None:
        window = text[first_pos[code]:first_pos[code] + 60]
        m = VERSION_LABEL.search(window)
        if m:
            version = f"{int(m.group(1)):02d}.{m.group(2)}"
    if version is None:
        m = VERSION_LABEL.search(text[:3000])
        if m:
            version = f"{int(m.group(1)):02d}.{m.group(2)}"
    return code, version


def text_health(flows: list[str], today: _dt.date | None = None) -> dict:
    """Counts over a document's flows (see morph module docstring)."""
    today = today or _dt.date.today()
    variants: collections.Counter = collections.Counter()
    total = short_refs = bare = cross_line = partial = 0
    new_name = arabic_old = fax = whatsapp = 0
    gender = False
    for flow in flows:
        flow = morph.normalize(flow)
        occs, _ = morph.find_occurrences(flow, STANDARD_RENAME)
        for o in occs:
            if o.kind in ("name", "variant"):
                total += 1
                variants[o.variant] += 1
                if o.line_break:
                    cross_line += 1
            elif o.kind == "partial_name":
                partial += 1
            elif o.pattern == "המוסד":
                short_refs += 1
            else:
                bare += 1
        new_name += len(NEW_NAME.findall(flow))
        arabic_old += _arabic_count(flow)
        fax += len(FAX.findall(flow))
        whatsapp += len(WHATSAPP.findall(flow))
        gender = gender or bool(GENDER_NOTE.search(flow))
    joined = "\n".join(flows)
    code, version = form_code_and_version(joined)
    version_year = int(version.split(".")[1]) if version else None
    return {
        "old_name": total,
        "old_name_variants": dict(variants.most_common()),
        "old_name_partial": partial,
        "short_refs": short_refs,
        "bare_name": bare,
        "cross_line_hits": cross_line,
        "new_name": new_name,
        "arabic_old_name": arabic_old,
        "fax": fax,
        "whatsapp": whatsapp,
        "fax_without_whatsapp": bool(fax and not whatsapp),
        "has_gender_note": gender,
        "version_year": version_year,
        "outdated_year": bool(version_year and version_year < today.year - 2),
        "_form_code": code,
        "_version_label": version,
    }


# Lines that are never a form's title: addresses, phone numbers, web and mail.
NOT_A_TITLE = re.compile(
    r"(?:^|\s)(?:שד'|שד׳|שדרות|רח'|רח׳|רחוב|ת\.ד|ת\"ד|ת״ד|מיקוד|כתובת|טלפון|טל'|פקס)(?:\s|$|:)"
    r"|\d{2,3}\s*-?\s*\d{6,7}|\*\d{4}|www\.|https?:|@|\.gov\.il|\.co\.il|\.org\.il")
