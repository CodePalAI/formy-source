"""Match and apply a plan to a PDF, with the QA gate and previews."""

from __future__ import annotations

import re
import time

import pymupdf

from .. import morph
from .. import plan as plan_mod
from .. import reasons as reasons_mod
from ..errors import EngineError
from . import arabicwrite as aw
from . import editor as ed
from . import fallback as fallback_mod
from . import insert as insert_mod
from . import logo as logo_mod
from . import match as match_mod
from . import qa
from . import textmodel
from .inspect import is_tagged, open_pdf

PREVIEW_DPI = 110


def _decided(occ: match_mod.PdfOccurrence, decisions: dict[str, str]) -> bool:
    return plan_mod.should_apply(occ.needs_decision, decisions.get(occ.id))


def match(data: bytes, plan: dict) -> dict:
    p = plan_mod.parse(plan)
    doc = open_pdf(data)
    try:
        model = textmodel.build(doc)
        occs, protected = match_mod.find(model, p.renames)
        matches = [o.public() for o in occs]
        for rule in p.logos:
            for lg in logo_mod.old_logo_places(doc) + logo_mod.find_glyph_logos(doc):
                if lg["kind"] != "old" or lg.get("dup"):
                    continue
                matches.append({
                    "occurrence_id": f"{rule['id']}-logo-p{lg['page']}-{lg.get('xref', 'glyph')}{lg.get('suffix', '')}",
                    "rule_id": rule["id"],
                    "kind": "logo", "variant": "old_emblem", "text": "", "replacement": "new_emblem",
                    "needs_decision": False, "page": lg["page"], "bbox": lg["bbox"], "rects": [lg["bbox"]],
                    "line_break": False, "context": {}, "hints": [], "note_he": "",
                })
        counts: dict[str, dict] = {}
        for m in matches:
            c = counts.setdefault(m["rule_id"], {"total": 0, "auto": 0, "needs_decision": 0})
            c["total"] += 1
            c["needs_decision" if m["needs_decision"] else "auto"] += 1
        return {"format": "pdf", "page_count": doc.page_count, "matches": matches, "protected": protected,
                "counts": counts, "skipped_rules": [{"rule_id": r.get("id"), "type": r.get("type")}
                                                    for r in p.unknown + p.inserts + p.versions]}
    finally:
        doc.close()


def apply(data: bytes, plan: dict, decisions: dict[str, str], assets: dict, previews: bool = True) -> dict:
    t0 = time.time()
    p = plan_mod.parse(plan)
    doc = open_pdf(data)
    before = open_pdf(data)
    try:
        tagged = is_tagged(doc)
        model = textmodel.build(doc)
        meta = doc.metadata or {}
        convention = textmodel.bracket_convention(model, f"{meta.get('creator') or ''} {meta.get('producer') or ''}")
        occs, _protected = match_mod.find(model, p.renames)
        skipped: list[dict] = []
        todo: dict[int, list[match_mod.PdfOccurrence]] = {}
        generic = {r.id for r in p.renames if r.rule_type in ("replace_text", "delete_text")
                   and r.morphology != morph.ARABIC}
        renames_btl = any(r.rule_type == "rename_entity" and r.morphology != morph.ARABIC and _is_btl_name(r.find)
                          for r in p.renames)
        for o in occs:
            if o.kind == "arabic_name":
                # The old Arabic name a plan renaming the same body in Hebrew leaves as
                # it was (no Arabic rule matched it): requested, so the form never reads
                # as done with it still there (T90580: green under a Hebrew-only plan).
                # Under a rename of something else it stays a note.
                skipped.append(_skip(o, "arabic_review_only", "שם בערבית – מסומן לבדיקה ידנית ואינו משתנה אוטומטית",
                                     requested=renames_btl))
                continue
            if o.rule_id in generic and _arabic_line(o):
                if digits_swap(o.text, o.replacement):
                    # A number for a number: drawn over the old one in the run's
                    # own font, with no other glyph of the line moving (editor).
                    o.arabic_digits = True
                else:
                    # Arabic text is shaped glyph by glyph and extracts unreliably:
                    # an edit on an Arabic line is reported for a person, never made.
                    skipped.append(_skip(o, "arabic_review_only", ARABIC_LINE_REVIEW_HE, requested=True))
                    continue
            if o.replacement is None:
                if o.unedited:
                    # The full old name, glued to the next word or cut at its line's
                    # end: the form must not read as done with it still there.
                    skipped.append({**_skip(o, "name_unedited", o.note_he, requested=True), "unedited": o.unedited})
                else:
                    skipped.append(_skip(o, "no_replacement", o.note_he or "אין נוסח חלופי מוגדר"))
                continue
            if not _decided(o, decisions):
                reason = "needs_decision" if o.needs_decision else "kept_by_decision"
                skipped.append(_skip(o, reason, "ממתין להכרעה" if o.needs_decision else "הושאר לפי הכרעה"))
                continue
            if o.grammar:
                # Outside every form Hebrew allows there (grammar.acceptable): never written.
                skipped.append(_skip(o, "grammar_unverified", o.grammar, requested=True))
                continue
            todo.setdefault(o.page, []).append(o)
        skipped.extend(field_skips(doc, p))
        skipped.extend(rotated_skips(doc, model, p))
        skipped.extend(outlined_skips(doc, model, p))
        if p.versions:
            will_change = bool(todo) or bool(p.inserts) or bool(p.logos and any(
                lg["kind"] == "old" for lg in logo_mod.find_logos(doc) + logo_mod.find_glyph_logos(doc)))
            for rule in p.versions:
                if rule.get("only_if_changed", True) and not will_change:
                    continue
                for vo in version_occurrences(model, rule):
                    todo.setdefault(vo.page, []).append(vo)
        for pno, page_occs in list(todo.items()):
            by_flow: dict[int, list[match_mod.PdfOccurrence]] = {}
            for o in page_occs:
                by_flow.setdefault(id(o.flow), []).append(o)
            todo[pno] = []
            for group in by_flow.values():
                span = (lambda o: (o.start, o.end))
                kept, dropped = plan_mod.resolve_overlaps(group, span)
                todo[pno].extend(kept)
                skipped.extend(_skip(o, "overlaps_other_edit", plan_mod.OVERLAP_REASON_HE,
                                     requested=not plan_mod.covered(o, kept, span)) for o in dropped)
        ops: list[dict] = []
        expectations: dict[int, qa.PageExpectation] = {}
        mask_boxes: dict[int, list[pymupdf.Rect]] = {}
        # Where a replaced logo is drawn: every glyph there keeps its visibility.
        logo_boxes: dict[int, list[pymupdf.Rect]] = {}
        line_boxes: dict[int, list[pymupdf.Rect]] = {}  # every edited line, for text_effect_pictures
        tag_regressions = 0
        notes_he: list[str] = file_notes(doc, model, p)
        # Arabic letter forms are learned from the original (arabicwrite).
        glyphs = aw.ArabicGlyphs(before, model)
        arabic_lines = [0, 0]  # lines with an Arabic edit, and those written in the bundled font
        for pno, page_occs in sorted(todo.items()):
            page = doc[pno]
            editor = ed.PageEditor(doc, page, model.pages[pno], tagged, convention, glyphs)
            editor.plan(page_occs)
            for s in editor.skipped:
                skipped.append(_skip(s.occurrence, s.reason, s.reason_he, requested=s.requested, code=s.code))
            if not editor.lines:
                continue
            editor.execute()
            tag_regressions += editor.tag_regressions
            notes_he.extend(editor.notes_he)
            exp = qa.PageExpectation(pno, [], [], [])
            for line in editor.lines:
                if line.seg.chars:
                    line_boxes.setdefault(pno, []).append(pymupdf.Rect(
                        line.seg.x0, min(c.bbox[1] for c in line.seg.chars),
                        line.seg.x1, max(c.bbox[3] for c in line.seg.chars)))
                arabic_lines[0] += int(line.arabic)
                arabic_lines[1] += int(line.arabic_fallback)
                ops.extend(line.ops)
                exp.boxes.extend(line.boxes)
                xs = [x for x, _c in line.expected]
                ys = [c.origin[1] for c in line.seg.chars]
                band = (min(ys) - 0.3, max(ys) + 0.3, min(xs + [line.seg.x0]), max(xs + [line.seg.x1]))
                exp.lines.append((*band, line.expected))
                exp.logical.append((*band, line.logical))
                exp.words.append((*band, line.words))
                exp.written.extend(line.writes)
                exp.removed.extend(line.remove)
                exp.gone_marks.extend(tuple(ref.origin) for ref in line.mark_removes)
                exp.moved_marks.extend((ref.origin[0] + dx, ref.origin[1]) for ref, _c, dx in line.mark_moves)
                exp.moves.extend(line.moves)
            expectations[pno] = exp
            mask_boxes.setdefault(pno, []).extend(exp.boxes)
        for rule in p.inserts:
            text = morph.canonical(str(rule.get("text") or ""))
            letters = _hebrew_letters(text)
            if letters and any(letters in _hebrew_letters(f.text) for f in model.flows):
                continue  # already there: re-running the plan adds nothing
            # The last page first, then each page before it: the same slots (above
            # the form code, a gap with only the footer below, the bottom margin).
            found, errors = None, []
            final = doc.page_count - 1
            for last in range(final, max(-1, final - insert_mod.MAX_PAGES_BACK), -1):
                # A fallback font embedded for a page the line does not go on stays
                # in its resources, unused: harmless (taking it out broke a page
                # whose resources it inherits).
                try:
                    found = (last, *insert_mod.plan_insert(doc, model.pages[last], text, convention,
                                                           earlier=last != final))
                    break
                except insert_mod.InsertError as err:
                    errors.append(err)
            if found is None:
                err = insert_mod.no_room_anywhere(errors)
                skipped.append({"occurrence_id": f"{rule.get('id')}-insert", "rule_id": rule.get("id"),
                                "reason": err.reason, "reason_code": err.code, "reason_he": err.reason_he,
                                "requested": True})
                continue
            last, writes, box, placement = found
            tagged_ok = insert_mod.execute_insert(doc, doc[last], writes, tagged)
            if tagged and not tagged_ok:
                tag_regressions += sum(len(w.codes) for w in writes)
            if any(w.font.resource.startswith("FyLibSans") for w in writes):
                notes_he.append(fallback_mod.NOTE_HE)
            ops.append({"occurrence_id": f"{rule.get('id')}-insert", "rule_id": rule.get("id"),
                        "type": "insert_line", "page": last + 1, "placement": placement,
                        "bbox": [round(box.x0, 2), round(box.y0, 2), round(box.x1, 2), round(box.y1, 2)],
                        "before": "", "after": text, "method": "embedded_font",
                        "font": ", ".join(dict.fromkeys(w.font.family for w in writes)), "tagged": tagged_ok})
            exp = expectations.setdefault(last, qa.PageExpectation(last, [], [], []))
            exp.boxes.append(box)
            exp.lines.append((writes[0].baseline - 0.3, writes[0].baseline + 0.3, box.x0, box.x1,
                              [c for w in writes for c in w.chars()]))
            exp.logical.append((writes[0].baseline - 0.3, writes[0].baseline + 0.3, box.x0, box.x1,
                                [qa.NewLine(text)]))
            exp.written.extend(writes)
            mask_boxes.setdefault(last, []).append(box)
        for rule in p.logos:
            asset = assets.get(rule.get("asset") or "") if assets else None
            image = asset["data"] if asset else logo_mod.builtin_asset()
            alt = (asset or {}).get("alt_he") or rule.get("alt_he") or logo_mod.DEFAULT_ALT_HE
            logo_ops, logo_skips = logo_mod.replace_logos(doc, image, alt, rule["id"])
            ops.extend(logo_ops)
            skipped.extend(logo_skips)
            for xref in sorted({op["xref"] for op in logo_ops}):
                for pno, rect in logo_mod.placements(doc, xref):
                    mask_boxes.setdefault(pno, []).append(rect)
                    logo_boxes.setdefault(pno, []).append(rect)
            for op in logo_ops:
                op.pop("xref", None)
            glyph_ops, glyph_skips, glyph_lines = logo_mod.replace_glyph_logos(doc, image, alt, rule["id"], tagged)
            ops.extend(glyph_ops)
            skipped.extend(glyph_skips)
            for pno, items in glyph_lines.items():
                exp = expectations.setdefault(pno, qa.PageExpectation(pno, [], [], []))
                for ch, ink in items:
                    # an edited line that ran through the glyph no longer has it
                    exp.lines = [(a, b, c, d, [(x, t) for x, t in e if not (t == ch.c and abs(x - ch.x0) < 0.5)])
                                 for a, b, c, d, e in exp.lines]
                    exp.logical = [(a, b, c, d, [t for t in e if not (isinstance(t, textmodel.Char) and t.c == ch.c
                                                                        and abs(t.x0 - ch.x0) < 0.5)])
                                   for a, b, c, d, e in exp.logical]
                    box = ink | pymupdf.Rect(ch.bbox)
                    exp.boxes.append(box)
                    logo_boxes.setdefault(pno, []).append(box)
                    exp.lines.append((ch.origin[1] - 0.3, ch.origin[1] + 0.3, ch.bbox[0], ch.bbox[2], []))
                    exp.logical.append((ch.origin[1] - 0.3, ch.origin[1] + 0.3, ch.bbox[0], ch.bbox[2], []))
                    mask_boxes.setdefault(pno, []).append(box)
        for rule in p.unknown:
            skipped.append({"occurrence_id": None, "rule_id": rule.get("id"), "reason": "rule_not_supported_for_pdf",
                            "reason_code": "rule_not_supported", "reason_he": "סוג השינוי עדיין אינו נתמך בקובצי PDF",
                            "requested": True})
        if not ops:
            requested_failed = [s for s in skipped if s.get("requested")]
            grade = "red" if requested_failed else "unchanged"
            reasons = sorted({s["reason_he"] for s in requested_failed})
            notes = [n for n in sorted(set(notes_he)) if n != RESTRICTIONS_NOTE_HE]  # nothing was saved
            return {"format": "pdf", "changed": False, "page_count": doc.page_count, "ops": [], "skipped": skipped,
                    "qa": {"grade": grade, "checks": [], "reasons_he": reasons,
                           "reason_codes": reasons_mod.grade_codes([], skipped), "notes_he": notes,
                           "note_codes": [NOTE_CODES[n] for n in notes if n in NOTE_CODES]},
                    "previews": [], "seconds": round(time.time() - t0, 2)}
        base_sha = _sha(data)
        for op in ops:
            op["op_id"] = ed.op_id(base_sha, op)
            pr = doc[op["page"] - 1].rect
            op["page_width_pt"] = round(pr.width, 2)
            op["page_height_pt"] = round(pr.height, 2)
        # no_new_id: the file keeps its /ID, so the same edit of the same file is the same bytes
        out = doc.tobytes(garbage=3, deflate=True, use_objstms=1, no_new_id=True)
        after = open_pdf(out)
        try:
            checks = run_checks(before, after, data, out, expectations, mask_boxes, tagged, p, decisions, occs,
                                tag_regressions, convention, explained_left(skipped), arabic_lines, logo_boxes)
            cautions = text_effect_pictures(before, ops, logo_boxes, line_boxes)
            grade, reasons = grade_of(checks, skipped, cautions)
            notes = sorted(set(notes_he))
            failed = [c.id for c in checks if not c.ok and c.hard] + [c.id for c in checks if not c.ok and not c.hard]
            result = {
                "format": "pdf", "changed": grade != "red", "page_count": after.page_count, "ops": ops,
                "skipped": skipped, "qa": {"grade": grade, "checks": [c.public() for c in checks],
                                            "reasons_he": reasons,
                                            "reason_codes": reasons_mod.grade_codes(failed, skipped, cautions),
                                            "notes_he": notes, "note_codes": [NOTE_CODES[n] for n in notes
                                                                              if n in NOTE_CODES]},
                "previews": make_previews(before, after, mask_boxes) if previews else [],
                "seconds": round(time.time() - t0, 2),
            }
            if grade != "red":
                result["_output"] = out
            return result
        finally:
            after.close()
    finally:
        doc.close()
        before.close()


def _hebrew_letters(text: str) -> str:
    return "".join(ch for ch in text if "\u05d0" <= ch <= "\u05ea")


def version_occurrences(model: textmodel.DocModel, rule: dict) -> list[match_mod.PdfOccurrence]:
    """The version label that follows each form code ("בל/972 (04.2026)")."""
    import re

    from ..health import FORM_CODE, VERSION_LABEL

    value = str(rule.get("value") or "").strip()
    if not re.fullmatch(r"(0?[1-9]|1[0-2])\.(19|20)\d{2}", value):
        return []
    month, year = value.split(".")
    out = []
    for page in model.pages:
        for fi, flow in enumerate(page.flows):
            for mc in FORM_CODE.finditer(flow.text):
                m = VERSION_LABEL.search(flow.text, mc.end(), mc.end() + 40)
                if not m:
                    continue
                old = m.group(0)
                sep = "/" if "/" in old else "."
                new = f"{month.zfill(2) if len(m.group(1)) == 2 else str(int(month))}{sep}{year}"
                if old == new:
                    continue
                oid = f"{rule.get('id')}-version-p{page.page + 1}-f{fi}-{m.start()}"
                out.append(match_mod.PdfOccurrence(oid, str(rule.get("id")), "version_label", old, old, new, False,
                                                   page.page, flow, m.start(), m.end()))
    return out


ARABIC_LINE_REVIEW_HE = "שורה בערבית – מסומנת לבדיקה ידנית ואינה משתנה"


def _is_btl_name(find: str) -> bool:
    """A Hebrew rename of the National Insurance Institute itself («המוסד
    לביטוח לאומי», «מוסד ביטוח לאומי»...): the Arabic «مؤسسة التأمين الوطني» is
    the same body's name."""
    letters = _hebrew_letters(morph.canonical(find or ""))
    return "ביטוח" in letters and "לאומי" in letters
_NUMBER = re.compile(r"[\d\s\-+/().*]+")


def _digit_script(text: str) -> str | None:
    """The one digit script a text's digits are in (Western, Arabic-Indic or
    Eastern Arabic-Indic); None for none, a mix, or another script."""
    import unicodedata

    scripts = set()
    for ch in text:
        if unicodedata.category(ch) != "Nd":
            continue
        if "0" <= ch <= "9":
            scripts.add("western")
        elif "\u0660" <= ch <= "\u0669":
            scripts.add("arabic_indic")
        elif "\u06f0" <= ch <= "\u06f9":
            scripts.add("eastern_arabic_indic")
        else:
            return None
    return scripts.pop() if len(scripts) == 1 else None


def digits_swap(old: str, new: str | None) -> bool:
    """A number swapped for a number: both free of letters (digits, spaces,
    - + / ( ) . *) and their digits Western in both. The only edit made on an
    Arabic line by a generic rule. An Arabic-Indic number is left for review:
    the digit reader (glyphshape) has no Arabic-Indic shapes to verify how
    its digits are drawn, and a font that scrambles them would print others."""
    old, new = morph.canonical(old or ""), morph.canonical(new or "")
    if not old.strip() or not new.strip() or not _NUMBER.fullmatch(old) or not _NUMBER.fullmatch(new):
        return False
    return _digit_script(old) == "western" and _digit_script(new) == "western"


def _arabic_line(o: match_mod.PdfOccurrence) -> bool:
    return any(any("\u0600" <= ch.c <= "\u06ff" or "\ufb50" <= ch.c <= "\ufefc" for ch in seg.chars)
               for seg, _chars in o.parts)


def _skip(o: match_mod.PdfOccurrence, reason: str, reason_he: str, requested: bool = False,
          code: str | None = None) -> dict:
    return {"occurrence_id": o.id, "rule_id": o.rule_id, "kind": o.kind, "page": o.page + 1, "bbox": o.bbox,
            "text": morph.canonical(o.text), "reason": reason, "reason_code": code or reason, "reason_he": reason_he,
            "requested": requested, **o.pair_fields()}


SCANNED_NOTE_HE = "בקובץ יש עמודים סרוקים בלי טקסט: לא חיפשנו בהם ולא שינינו אותם"
REPAIRED_NOTE_HE = "הקובץ היה פגום ותוקן אוטומטית לפני העריכה: כדאי לוודא שלא חסר בו תוכן"
RESTRICTIONS_NOTE_HE = "הקובץ המקורי הגביל הדפסה או שינוי, והקובץ הערוך נשמר בלי ההגבלה"
NOTE_CODES = {fallback_mod.NOTE_HE: reasons_mod.NOTE_FALLBACK_FONT_LINE, ed.FAUX_BOLD_NOTE: reasons_mod.NOTE_FAUX_BOLD,
              ed.FALLBACK_DIGITS_NOTE: reasons_mod.NOTE_FALLBACK_DIGITS, SCANNED_NOTE_HE: reasons_mod.NOTE_SCANNED_PAGES,
              REPAIRED_NOTE_HE: reasons_mod.NOTE_REPAIRED_FILE,
              RESTRICTIONS_NOTE_HE: reasons_mod.NOTE_RESTRICTIONS_DROPPED}


FIELD_REASON_HE = "הנוסח נמצא בשדה טופס ממולא ולא הוחלף – לבדיקה ידנית"


def field_skips(doc: pymupdf.Document, p: plan_mod.Plan) -> list[dict]:
    """A filled-in form field (AcroForm) holding what a rule changes: its
    value is never rewritten (MuPDF would redraw it in a font without Hebrew),
    so it is reported for a person, as text the engine found and left."""
    out = []
    for page in doc:
        for w in page.widgets() or []:
            value = w.field_value if w.field_type == pymupdf.PDF_WIDGET_TYPE_TEXT else None
            if not isinstance(value, str) or not value.strip():
                continue
            for rule in p.renames:
                found, _protected = morph.find_occurrences(value, rule)
                if found:
                    out.append({"occurrence_id": f"{rule.id}-field-p{page.number + 1}-{w.xref}", "rule_id": rule.id,
                                "reason": "text in a form field", "reason_code": "name_unedited",
                                "unedited": "form_field", "reason_he": FIELD_REASON_HE, "requested": True,
                                "page": page.number + 1,
                                "bbox": [round(v, 2) for v in w.rect]})
                    break
    return out


ROTATED_REASON_HE = "הנוסח נמצא בטקסט מסובב (לרוחב העמוד) ולא הוחלף – לבדיקה ידנית"


def rotated_skips(doc: pymupdf.Document, model: textmodel.DocModel, p: plan_mod.Plan) -> list[dict]:
    """Text the engine does not edit: lines turned on the page (a page set
    sideways with its text drawn turned, a label up a margin). What a rule
    changes found there is reported for a person, never left silent: a form
    whose only old name sits on a turned page read as done (T623 green, the
    name unchanged; T652 unchanged)."""
    out = []
    for pm in model.pages:
        if not pm.rotated_chars:
            continue
        page = doc[pm.page]
        lines = []
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                dx, dy = line["dir"]
                if abs(dx - 1) < 1e-3 and abs(dy) < 1e-3:
                    continue
                lines.append(("".join(s["text"] for s in line["spans"]), pymupdf.Rect(line["bbox"])))
        for rule in p.renames:
            hits = [box for text, box in lines if morph.find_occurrences(text, rule)[0]]
            if not hits:
                continue
            box = hits[0]
            for h in hits[1:]:
                box |= h
            out.append({"occurrence_id": f"{rule.id}-rotated-p{pm.page + 1}", "rule_id": rule.id,
                        "reason": "text turned on the page", "reason_code": "name_unedited", "unedited": "rotated",
                        "reason_he": ROTATED_REASON_HE, "requested": True, "page": pm.page + 1,
                        "bbox": [round(v, 2) for v in box]})
    return out


OUTLINED_REASON_HE = "הטקסט בעמוד מצויר כצורות ולא כאותיות, ולכן לא נבדק ולא שונה – לבדיקה ידנית"
OUTLINED_MIN_DRAWINGS = 50  # as insert's: a page of shapes and next to no text draws its letters as shapes


def outlined_skips(doc: pymupdf.Document, model: textmodel.DocModel, p: plan_mod.Plan) -> list[dict]:
    """A page whose letters are drawn as shapes (a form printed to PDF with
    its text outlined, T112) has no text to search: what a rule changes may
    well be there (T112 shows «המוסד לביטוח לאומי» beside its emblem). Each
    such page is reported for a person; the form never reads as done."""
    if not p.renames:
        return []
    out = []
    for pm in model.pages:
        if sum(len(s.chars) for s in pm.segments) >= 20 or pm.rotated_chars \
                or pm.image_area > 0.5 * pm.width * pm.height:
            continue
        try:
            shapes = len(doc[pm.page].get_drawings())
        except Exception:  # noqa: BLE001
            continue
        if shapes <= OUTLINED_MIN_DRAWINGS:
            continue
        out.append({"occurrence_id": f"{p.renames[0].id}-outlined-p{pm.page + 1}", "rule_id": p.renames[0].id,
                    "reason": "text drawn as shapes", "reason_code": "name_unedited", "unedited": "outlined",
                    "reason_he": OUTLINED_REASON_HE, "requested": True, "page": pm.page + 1,
                    "bbox": [0.0, 0.0, round(pm.width, 2), round(pm.height, 2)]})
    return out


def file_notes(doc: pymupdf.Document, model: textmodel.DocModel, p: plan_mod.Plan) -> list[str]:
    """What the person should know about the file itself: pages that are
    images only (nothing in them is searched), a damaged file MuPDF repaired
    on opening, and restrictions on printing or changes that the edited copy
    does not keep."""
    notes = []
    if p.renames and model.scanned_pages:
        notes.append(SCANNED_NOTE_HE)
    if doc.is_repaired:
        notes.append(REPAIRED_NOTE_HE)
    if (doc.metadata or {}).get("encryption"):
        notes.append(RESTRICTIONS_NOTE_HE)
    return notes


def _sha(data: bytes) -> str:
    import hashlib

    return hashlib.sha256(data).hexdigest()


def run_checks(before, after, before_bytes, after_bytes, expectations, mask_boxes, tagged, p, decisions,
               original_occs=None, tag_regressions=0, convention="visual", explained=None, arabic_lines=None,
               logo_boxes=None):
    touched = set(expectations) | {pno for pno, boxes in mask_boxes.items() if boxes}
    text_pages = set(expectations)  # a logo swap leaves the content stream as it was
    with qa.page_cache():
        checks = _checks(before, after, before_bytes, after_bytes, expectations, mask_boxes, tagged, p, decisions,
                         original_occs, tag_regressions, convention, touched, text_pages, explained, logo_boxes)
    if arabic_lines and arabic_lines[0]:
        checks.append(qa.check_arabic_glyphs(arabic_lines[0], arabic_lines[1]))
    return checks


def _checks(before, after, before_bytes, after_bytes, expectations, mask_boxes, tagged, p, decisions,
            original_occs, tag_regressions, convention, touched, text_pages, explained, logo_boxes=None):
    checks = [
        qa.unchanged_pages(before, after, text_pages),
        qa.check_text(before, after, expectations, text_pages),
        qa.check_logical(after, expectations, convention),
        qa.check_line_layout(before, after, expectations, convention),
        qa.check_second_extractor(before_bytes, after_bytes, expectations, text_pages,
                                  {pno: before[pno].rotation_matrix for pno in text_pages}),
        qa.check_fonts(before, after, expectations),
        qa.check_geometry(after, expectations),
        qa.check_overlap(after, expectations),
        qa.check_visibility(before, after, expectations, logo_boxes),
        qa.check_raster(before, after, mask_boxes, touched),
        qa.check_structure(before, after, before_bytes, after_bytes),
        qa.check_tags(before, after, tagged, text_pages, tag_regressions),
        check_residual(after, p, decisions, text_pages, original_occs, explained),
    ]
    return checks


def explained_left(skipped: list[dict]):
    """Old text the result already accounts for: occurrences kept by a
    decision, and requested changes reported as not made (an Arabic line,
    no room, a missing glyph...). The residual check looks past them, so a
    form left yellow for one stated reason does not also read as a residual
    failure. A change dropped for an overlap is not counted: part of it may
    have been made."""
    import collections

    return collections.Counter(
        s["text"] for s in skipped
        if s.get("text") and (s.get("reason_code") == "kept_by_decision"
                              or (s.get("requested") and s.get("reason_code") != "overlaps_other_edit")))


def check_residual(after: pymupdf.Document, p: plan_mod.Plan, decisions: dict[str, str],
                   touched: set[int] | None = None, original_occs=None, explained=None) -> qa.Check:
    """Re-running the plan on the output must find nothing left to do but
    what the result already explains."""
    pending = []
    if touched is not None and original_occs is not None:
        # Untouched pages are byte-identical, so their occurrences are the original ones.
        pending.extend(o for o in original_occs if o.page not in touched and o.replacement is not None
                       and not o.needs_decision)
        pages = [textmodel.build_page(after[pno]) for pno in sorted(touched)]
        model = textmodel.DocModel(pages)
    else:
        model = textmodel.build(after)
    occs, _ = match_mod.find(model, p.renames)
    pending.extend(o for o in occs if o.replacement is not None and not o.needs_decision)
    # Occurrences a reviewer chose to keep are expected to remain.
    import collections

    left = collections.Counter(morph.canonical(o.text) for o in pending)
    if explained is not None:
        left -= explained  # kept by a decision, or reported as not made: counted once
    elif original_occs is not None:
        kept = collections.Counter(morph.canonical(o.text) for o in original_occs
                                   if not o.needs_decision and o.replacement is not None
                                   and decisions.get(o.id) == "keep")
        left -= kept
    remaining = sorted(left.elements())
    logos_left = sum(1 for lg in logo_mod.find_logos(after) + logo_mod.find_glyph_logos(after)
                     if lg["kind"] == "old") if p.logos else 0
    ok = not remaining and logos_left == 0
    detail = f"{len(remaining)} rename occurrences and {logos_left} old logos left"
    return qa.Check("residual", ok, False, detail,
                    "לא נותרו מופעים של השם הישן או הלוגו הישן" if ok else "נותרו מופעים שלא הוחלפו",
                    {"left": remaining[:20], "old_logos": logos_left})


def grade_of(checks: list[qa.Check], skipped: list[dict],
             cautions: list[dict] | None = None) -> tuple[str, list[str]]:
    """`cautions`: changes that were made but are worth a look (text_picture_effect): yellow."""
    reasons = []
    hard = [c for c in checks if not c.ok and c.hard]
    soft = [c for c in checks if not c.ok and not c.hard]
    for c in hard + soft:
        reasons.append(c.detail_he)
    requested = [s for s in skipped if s.get("requested")]
    for s in requested + list(cautions or []):
        if s["reason_he"] not in reasons:
            reasons.append(s["reason_he"])
    if hard:
        return "red", reasons
    if soft or requested or cautions:
        return "yellow", reasons
    return "green", reasons


TEXT_EFFECT_HE = "לטקסט שהוחלף יש צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה."
TEXT_EFFECT_DELETED_HE = "לטקסט שנמחק היה צל או עיצוב שמצויר כתמונה, והתמונה לא השתנתה. כדאי לבדוק את השורה."


def text_effect_pictures(before: pymupdf.Document, ops: list[dict],
                         logo_boxes: dict[int, list[pymupdf.Rect]] | None = None,
                         line_boxes: dict[int, list[pymupdf.Rect]] | None = None) -> list[dict]:
    """Pictures drawn as an effect of an edited text: a drop shadow or a glow
    made as a soft-masked image (t715's address: a grey shadow picture of
    «המוסד לביטוח לאומי» under the text kept showing the old name after the
    rename, since pictures are never edited, while every check graded the
    form green). The mask is the signature: an opaque picture under text is a
    cell shade or a highlight, not the text's shadow. One counts when it lies
    over half or more of an edited text's box (a replacement, a deletion, a
    version label) and is about the size of the edited LINE (at most four
    times as tall, three times as wide: a shadow covers the whole line, the
    edit may be a short number in it), and is not a replaced logo. Each marks
    its op (`caution`, `pictures`) and comes back as a caution (yellow),
    worded for what was done: a deleted text is gone, its picture is not."""
    out: list[dict] = []
    images: dict[int, list[dict]] = {}
    for op in ops:
        if op.get("type") not in ("replace_text", "delete_text", "bump_version_label") or not op.get("bbox"):
            continue
        pno = op["page"] - 1
        box = pymupdf.Rect(op["bbox"])
        if box.is_empty:
            continue
        if pno not in images:
            try:
                images[pno] = [i for i in before[pno].get_image_info() if i.get("has-mask")]
            except Exception:  # noqa: BLE001 - a page whose images cannot be listed has none we know of
                images[pno] = []
        # the edited line: the line box that holds the op's middle, or the op's own box
        mid = pymupdf.Point((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)
        line = next((lb for lb in (line_boxes or {}).get(pno, []) if (lb + (-1, -1, 1, 1)).contains(mid)), None)
        line = (line | box) if line is not None else box
        logos = (logo_boxes or {}).get(pno, [])
        for info in images[pno]:
            ib = pymupdf.Rect(info["bbox"])
            if ib.is_empty or any(abs(ib.x0 - lg.x0) < 1 and abs(ib.y0 - lg.y0) < 1 and abs(ib.x1 - lg.x1) < 1
                                  for lg in logos):
                continue
            inter = ib & box
            if inter.is_empty or inter.get_area() < 0.5 * box.get_area():
                continue
            if ib.height > 4 * line.height or ib.width > 3 * line.width:
                continue
            rect = [round(v, 2) for v in ib]
            op["caution"] = "text_picture_effect"
            op.setdefault("pictures", []).append(rect)
            said = TEXT_EFFECT_DELETED_HE if op["type"] == "delete_text" else TEXT_EFFECT_HE
            out.append({"rule_id": op.get("rule_id"), "occurrence_id": op.get("occurrence_id"),
                        "reason_code": "text_picture_effect", "reason_he": said,
                        "page": op["page"], "bbox": rect})
    return out


def make_previews(before: pymupdf.Document, after: pymupdf.Document,
                  boxes: dict[int, list[pymupdf.Rect]]) -> list[dict]:
    """Full-page before/after PNGs of every changed page, with the changed
    regions as 0..1 fractions of the page image."""
    out = []
    for pno, rects in sorted(boxes.items()):
        if not rects:
            continue
        page = before[pno]
        pr = page.rect
        rot = page.rotation_matrix
        b = before[pno].get_pixmap(dpi=PREVIEW_DPI, alpha=False)
        a = after[pno].get_pixmap(dpi=PREVIEW_DPI, alpha=False)
        out.append({
            "page": pno + 1, "width": b.width, "height": b.height,
            "page_width_pt": round(pr.width, 2), "page_height_pt": round(pr.height, 2),
            "boxes": fraction_boxes([pymupdf.Rect(r) * rot for r in rects], pr),
            "bbox": _union_list(rects),
            "before_png": b.tobytes("png"), "after_png": a.tobytes("png"),
        })
    return out


def fraction_boxes(rects: list[pymupdf.Rect], page_rect: pymupdf.Rect, pad: float = 3.0) -> list[dict]:
    merged: list[pymupdf.Rect] = []
    for r in rects:
        r = pymupdf.Rect(r.x0 - pad, r.y0 - pad, r.x1 + pad, r.y1 + pad) & page_rect
        if r.is_empty:
            continue
        for i, m in enumerate(merged):
            if m.intersects(r):
                merged[i] = m | r
                break
        else:
            merged.append(r)
    w, h = page_rect.width or 1, page_rect.height or 1
    return [{"x": round((r.x0 - page_rect.x0) / w, 5), "y": round((r.y0 - page_rect.y0) / h, 5),
             "w": round(r.width / w, 5), "h": round(r.height / h, 5)} for r in merged]


def _union_list(rects: list[pymupdf.Rect]) -> list[float]:
    u = pymupdf.Rect(rects[0])
    for r in rects[1:]:
        u |= r
    return [round(u.x0, 2), round(u.y0, 2), round(u.x1, 2), round(u.y1, 2)]


def ensure_pdf(data: bytes) -> None:
    if b"%PDF-" not in data[:1024]:
        raise EngineError("unsupported_format", "not a PDF", 415, "סוג הקובץ אינו נתמך")
