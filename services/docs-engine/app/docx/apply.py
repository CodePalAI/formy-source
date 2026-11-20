"""Match and apply a plan to a DOCX (DOC arrives converted), with QA."""

from __future__ import annotations

import copy
import hashlib
import re
import time
from dataclasses import dataclass

from lxml import etree

from .. import arabic, morph, office
from .. import plan as plan_mod
from .. import reasons as reasons_mod
from ..errors import EngineError
from ..health import FORM_CODE, VERSION_LABEL
from . import images, textmap
from .package import NS, Package, qn

XML_SPACE = "{http://www.w3.org/XML/1998/namespace}space"
_ARABIC = re.compile("[\u0600-\u06ff\ufb50-\ufefc]")


def _occurrences(paras: list[textmap.Para], rules: list[morph.RenameRule]):
    for para in paras:
        if not para.text:
            continue
        for rule in rules:
            found, _prot = morph.find_occurrences(para.text, rule)
            for o in found:
                oid = morph.occurrence_id(rule.id, para.key, o.start, o.text)
                yield para, rule, o, oid


def match(data: bytes, plan: dict) -> dict:
    p = plan_mod.parse(plan)
    pkg = Package(data)
    paras = textmap.map_document(pkg)
    matches = []
    for para, rule, o, oid in _occurrences([x for x in paras if x.branch != "fallback"], p.renames):
        matches.append({
            "occurrence_id": oid, "rule_id": rule.id, "kind": o.kind, "language": arabic.language_of(o.text),
            "variant": o.variant,
            "text": morph.canonical(o.text), "replacement": o.replacement, "needs_decision": o.needs_decision,
            "page": None, "bbox": None, "rects": [], "part": para.part, "line_break": "\n" in o.text,
            "context": morph.context_window(para.text, o.start, o.end), "hints": o.hints, "note_he": o.note_he,
            **({"scope": o.scope} if o.scope else {}), **o.pair_fields(),
            **({"unedited": o.unedited} if o.unedited else {}),
            **({"grammar": o.grammar} if o.grammar else {}),
        })
    for rule in p.logos:
        for lg in images.find_logos(pkg):
            if lg["kind"] == "old":
                matches.append({"occurrence_id": f"{rule['id']}-logo-{lg['media']}", "rule_id": rule["id"],
                                "kind": "logo", "variant": "old_emblem", "text": "", "replacement": "new_emblem",
                                "needs_decision": False, "page": None, "bbox": None, "rects": [],
                                "part": lg["part"], "line_break": False, "context": {}, "hints": [], "note_he": ""})
    counts: dict[str, dict] = {}
    for m in matches:
        c = counts.setdefault(m["rule_id"], {"total": 0, "auto": 0, "needs_decision": 0})
        c["total"] += 1
        c["needs_decision" if m["needs_decision"] else "auto"] += 1
    return {"format": "docx", "page_count": None, "matches": matches, "protected": [], "counts": counts,
            "skipped_rules": [{"rule_id": r.get("id"), "type": r.get("type")} for r in p.unknown]}


def _set_text(el, text: str) -> None:
    el.text = text
    if text != text.strip() or "  " in text:
        el.set(XML_SPACE, "preserve")


def replace_span(para: textmap.Para, start: int, end: int, new_text: str) -> bool:
    """Replace [start, end) of a mapped paragraph. The new text goes into the
    run where the match starts and keeps that run's formatting (w:rPr with
    w:rtl, w:cs, rFonts@cs, szCs, bCs)."""
    pieces = [pc for pc in para.pieces if pc.end > start and pc.start < end]
    texts = [pc for pc in pieces if pc.kind == "t"]
    if not texts:
        return False
    head = texts[0]
    for pc in pieces:
        if pc.kind == "t":
            t = pc.el.text or ""
            rs, re_ = max(0, start - pc.start), min(len(t), end - pc.start)
            if pc is head:
                _set_text(pc.el, t[:rs] + new_text + t[re_:])
            else:
                _set_text(pc.el, t[:rs] + t[re_:])
        elif start <= pc.start and pc.end <= end and pc.el.getparent() is not None:
            pc.el.getparent().remove(pc.el)
    return True


@dataclass
class _Edit:
    para: textmap.Para
    start: int
    end: int
    after: str
    rule_id: str
    oid: str
    kind: str  # replace_text | bump_version_label
    before: str
    o: object = None  # the morph occurrence, for skip records


def apply(data: bytes, plan: dict, decisions: dict[str, str], assets: dict, previews: bool = True,
          converted_from_doc: bool = False) -> dict:
    t0 = time.time()
    p = plan_mod.parse(plan)
    pkg = Package(data)
    paras = textmap.map_document(pkg)
    ops: list[dict] = []
    skipped: list[dict] = []
    pending: dict[int, list[_Edit]] = {}
    line_deletes: dict[int, tuple[textmap.Para, list]] = {}
    for para, rule, o, oid in _occurrences(paras, p.renames):
        if o.replacement is None:
            if para.branch != "fallback" and o.unedited:
                skipped.append({**_skip(oid, rule.id, o, "name_unedited", o.note_he, True), "unedited": o.unedited})
            elif para.branch != "fallback":
                skipped.append(_skip(oid, rule.id, o, "no_replacement", o.note_he or "אין נוסח חלופי מוגדר"))
            continue
        if not plan_mod.should_apply(o.needs_decision, decisions.get(oid)):
            if para.branch != "fallback":
                reason = "needs_decision" if o.needs_decision else "kept_by_decision"
                skipped.append(_skip(oid, rule.id, o, reason,
                                     "ממתין להכרעה" if o.needs_decision else "הושאר לפי הכרעה"))
            continue
        if o.grammar:
            # Outside every form Hebrew allows there (grammar.acceptable): never written.
            if para.branch != "fallback":
                skipped.append(_skip(oid, rule.id, o, "grammar_unverified", o.grammar, True))
            continue
        if rule.rule_type in ("replace_text", "delete_text") and rule.morphology != morph.ARABIC \
                and _ARABIC.search(para.text):
            if para.branch != "fallback":
                skipped.append(_skip(oid, rule.id, o, "arabic_review_only",
                                     "שורה בערבית – מסומנת לבדיקה ידנית ואינה משתנה", True))
            continue
        if o.scope == "line":
            line_deletes.setdefault(id(para), (para, []))[1].append((rule, o, oid))
            continue
        start, end = o.start, o.end
        if o.scope == "span":
            start, end = _with_one_space(para.text, start, end)
        pending.setdefault(id(para), []).append(
            _Edit(para, start, end, o.replacement, rule.id, oid, "delete_text" if o.scope else "replace_text",
                  morph.canonical(o.text), o))
    # delete_text with scope "line": the whole paragraph goes; other edits in
    # it are moot.
    for key, (para, items) in line_deletes.items():
        for e in pending.pop(key, []):
            if para.branch != "fallback" and e.o is not None:
                skipped.append(_skip(e.oid, e.rule_id, e.o, "overlaps_other_edit", "השורה כולה נמחקת"))
    inserts = []
    for rule in p.inserts:
        status, plan, text = _plan_insert(pkg, paras, rule)
        if status == "insert":
            inserts.append((rule, plan, text))
        elif status == "no_anchor":
            # Asked for and not made: never a silent drop (the PDF path reports the same code).
            skipped.append({"occurrence_id": f"{rule.get('id')}-insert", "rule_id": rule.get("id"),
                            "kind": "insert_line", "page": None, "bbox": None, "text": text,
                            "reason": "no form code or footer paragraph to place the new line by",
                            "reason_code": "insert_no_anchor", "reason_he": INSERT_NO_ANCHOR_HE, "requested": True})
    if p.versions:
        will_change = bool(pending) or bool(line_deletes) or bool(inserts) or bool(
            p.logos and any(lg["kind"] == "old" for lg in images.find_logos(pkg)))
        for rule in p.versions:
            if rule.get("only_if_changed", True) and not will_change:
                continue
            for edit in _version_edits(paras, rule):
                pending.setdefault(id(edit.para), []).append(edit)
    # Every edit is planned on the original text and patched in one pass;
    # the expected text of each paragraph is built from the same records.
    expected: dict[int, str] = {}
    for key, edits in pending.items():
        span = (lambda e: (e.start, e.end))
        kept, dropped = plan_mod.resolve_overlaps(edits, span)
        para = kept[0].para
        for e in dropped:
            if para.branch != "fallback":
                # Wholly inside an edit that was made: informational. A partial
                # overlap loses part of what was asked for: requested.
                lost = not plan_mod.covered(e, kept, span)
                if e.o is not None:
                    skipped.append(_skip(e.oid, e.rule_id, e.o, "overlaps_other_edit", plan_mod.OVERLAP_REASON_HE,
                                         requested=lost))
                else:
                    skipped.append({"occurrence_id": e.oid, "rule_id": e.rule_id, "kind": e.kind, "page": None,
                                    "bbox": None, "text": e.before, "reason": "overlaps_other_edit",
                                    "reason_code": "overlaps_other_edit", "reason_he": plan_mod.OVERLAP_REASON_HE,
                                    "requested": lost})
        applied: list[_Edit] = []
        for e in sorted(kept, key=lambda e: -e.start):
            if replace_span(para, e.start, e.end, e.after):
                pkg.mark_dirty(para.part)
                applied.append(e)
                if para.branch != "fallback":
                    ops.append({"occurrence_id": e.oid, "rule_id": e.rule_id, "type": e.kind, "page": None,
                                "bbox": None, "part": para.part, "before": e.before, "after": e.after,
                                "method": "run_patch", **({"scope": "span"} if e.kind == "delete_text" else {}),
                                **(e.o.pair_fields() if e.o is not None else {})})
            elif para.branch != "fallback":
                skipped.append({"occurrence_id": e.oid, "rule_id": e.rule_id, "kind": e.kind, "page": None,
                                "bbox": None, "text": e.before, "reason": "no_text_run", "reason_code": "no_text_run",
                                "reason_he": "לא נמצא רצף טקסט לעריכה", "requested": True})
        if applied:
            expected[key] = _spliced(para.text, applied)
    removed: set[int] = set()
    for key, (para, items) in line_deletes.items():
        if _delete_paragraph(para):
            removed.add(key)
        else:
            expected[key] = ""  # the only paragraph of its cell or part: emptied, not removed
        pkg.mark_dirty(para.part)
        if para.branch != "fallback":
            for rule, o, oid in items:
                ops.append({"occurrence_id": oid, "rule_id": rule.id, "type": "delete_text", "scope": "line",
                            "page": None, "bbox": None, "part": para.part, "before": morph.canonical(para.text),
                            "after": "", "method": "remove_paragraph" if key in removed else "empty_paragraph",
                            **o.pair_fields()})
    insert_before: dict[int, list[str]] = {}
    cautions: list[dict] = []  # made, and worth a look: they lower the grade to yellow
    for rule, plan, text in inserts:
        for anchor in plan.anchors:
            _insert_line(pkg, anchor, text)
            insert_before.setdefault(id(anchor), []).append(text)
        frames = plan.frames
        ops.append({"occurrence_id": f"{rule.get('id')}-insert", "rule_id": rule.get("id"), "type": "insert_line",
                    "page": None, "bbox": None, "part": plan.anchors[0].part,
                    "parts": list(dict.fromkeys(a.part for a in plan.anchors)), "placement": plan.placement,
                    **({"not_on": plan.not_on} if plan.not_on else {}),
                    **({"caution": "insert_in_frame", "frames": frames} if frames else {}),
                    "before": "", "after": text, "method": "clone_paragraph"})
        if frames:
            # A text box keeps its size and a narrow cell wraps: the new line may
            # push other text out of view (B's real Word #02, #18).
            cautions.append({"rule_id": rule.get("id"), "reason_code": "insert_in_frame",
                             "reason_he": INSERT_IN_FRAME_HE, "frames": frames})
    for rule in p.logos:
        asset = assets.get(rule.get("asset") or "") if assets else None
        from ..pdf import logo as pdf_logo

        image = asset["data"] if asset else pdf_logo.builtin_asset()
        alt = (asset or {}).get("alt_he") or rule.get("alt_he") or pdf_logo.DEFAULT_ALT_HE
        ops.extend(_replace_logos(pkg, image, alt, rule["id"]))
    if ops:
        _update_docprops(pkg, p.renames)
    for rule in p.unknown:
        skipped.append({"occurrence_id": None, "rule_id": rule.get("id"), "reason": "rule_not_supported",
                        "reason_code": "rule_not_supported",
                        "reason_he": "סוג השינוי אינו נתמך", "requested": True})
    if not ops:
        requested = [s for s in skipped if s.get("requested")]
        return {"format": "docx", "changed": False, "page_count": None, "ops": [], "skipped": skipped,
                "qa": {"grade": "red" if requested else "unchanged", "checks": [],
                       "reasons_he": sorted({s["reason_he"] for s in requested}),
                       "reason_codes": reasons_mod.grade_codes([], skipped), "notes_he": [], "note_codes": []},
                "previews": [], "seconds": round(time.time() - t0, 2)}
    out = pkg.save()
    base_sha = hashlib.sha256(data).hexdigest()
    for op in ops:
        op["op_id"] = hashlib.sha256(f"{base_sha}|{op['rule_id']}|{op['occurrence_id']}|{op['after']}".encode()
                                     ).hexdigest()[:16]
    want: list[tuple[str, str, str]] = []
    for para in paras:
        for text in insert_before.get(id(para), []):
            want.append((para.part, para.branch, text))
        if id(para) in removed:
            continue
        want.append((para.part, para.branch, expected.get(id(para), para.text)))
    from ..pdf.apply import explained_left

    checks = run_checks(out, p, want, explained_left(skipped))
    render = _render_check(data, out, ops) if office.soffice_available() else None
    if render is not None:
        checks.append(render["check"])
    failed = [c["id"] for c in checks if not c["ok"] and c.get("hard")] + \
        [c["id"] for c in checks if not c["ok"] and not c.get("hard")]
    grade, reasons = _grade(checks, skipped, cautions)
    result = {"format": "docx", "changed": grade != "red", "page_count": render["page_count"] if render else None,
              "ops": ops, "skipped": skipped,
              "qa": {"grade": grade, "checks": [c for c in checks], "reasons_he": reasons,
                     "reason_codes": reasons_mod.grade_codes(failed, skipped, cautions), "notes_he": [],
                     "note_codes": []},
              "previews": (render["previews"] if render and previews else []),
              "seconds": round(time.time() - t0, 2)}
    if grade != "red":
        result["_output"] = out
    return result


def _with_one_space(text: str, start: int, end: int) -> tuple[int, int]:
    """A deleted phrase takes one neighbouring space along, so no double
    space is left behind."""
    if end < len(text) and text[end] == " " and (start == 0 or text[start - 1] in " \t\n"):
        return start, end + 1
    if start > 0 and text[start - 1] == " ":
        return start - 1, end
    return start, end


def _delete_paragraph(para: textmap.Para) -> bool:
    """Remove the paragraph; when it is the only one of its table cell, text
    box, header or footer (which must keep one), or carries the section's
    properties (its page setup and headers), empty it instead."""
    parent = para.el.getparent()
    if parent is None:
        return False
    ppr = para.el.find(qn("w:pPr"))
    section_break = ppr is not None and ppr.find(qn("w:sectPr")) is not None
    siblings = [c for c in parent if c.tag == qn("w:p")]
    if section_break or len(siblings) <= 1 and parent.tag in (qn("w:tc"), qn("w:txbxContent"), qn("w:hdr"), qn("w:ftr"),
                                             qn("w:footnote"), qn("w:endnote"), qn("w:sdtContent")):
        for child in list(para.el):
            if child.tag != qn("w:pPr"):
                para.el.remove(child)
        return False
    parent.remove(para.el)
    return True


def _spliced(text: str, edits: list[_Edit]) -> str:
    """The paragraph as the plan says it should read: the original text with
    each edit's span replaced (the spans never overlap)."""
    out, pos = [], 0
    for e in sorted(edits, key=lambda e: e.start):
        if e.start < pos:
            raise EngineError("internal", "overlapping edits reached the patcher", 500, "אירעה שגיאה פנימית בעיבוד הקובץ")
        out.append(text[pos:e.start])
        out.append(e.after)
        pos = e.end
    out.append(text[pos:])
    return "".join(out)


def _skip(oid: str, rule_id: str, o, reason: str, reason_he: str, requested: bool = False) -> dict:
    return {"occurrence_id": oid, "rule_id": rule_id, "kind": o.kind, "page": None, "bbox": None,
            "text": morph.canonical(o.text), "reason": reason, "reason_code": reason, "reason_he": reason_he,
            "requested": requested, **o.pair_fields()}


def _check(cid: str, ok: bool, hard: bool, detail: str, he_ok: str, he_bad: str, data: dict | None = None) -> dict:
    out = {"id": cid, "ok": ok, "hard": hard, "detail": detail, "detail_he": he_ok if ok else he_bad}
    if data:
        out["data"] = data
    return out


def run_checks(after: bytes, p: plan_mod.Plan, want: list[tuple[str, str, str]], explained=None) -> list[dict]:
    checks = []
    try:
        pkg_after = Package(after)
        for name in pkg_after.names:
            if name.endswith(".xml") or name.endswith(".rels"):
                pkg_after.xml(name)
        valid, why = True, ""
    except EngineError as exc:
        valid, why = False, exc.message
    checks.append(_check("package", valid, True, why or "every part parses",
                         "הקובץ תקין", "מבנה הקובץ נפגע"))
    if not valid:
        return checks
    # Re-read the saved file: every paragraph, in order, must read exactly as
    # planned (each replaced span equal to its replacement, everything else
    # as it was, inserted lines where they were inserted).
    after_paras = textmap.map_document(pkg_after)
    got = [(p_.part, p_.branch, p_.text) for p_ in after_paras]
    problems = []
    if len(got) != len(want):
        problems.append(f"{len(got)} paragraphs, expected {len(want)}")
    for i, (g, w) in enumerate(zip(got, want)):
        if g != w:
            problems.append(f"{w[0]} paragraph {i}: reads {g[2][:60]!r}, expected {w[2][:60]!r}")
            if len(problems) >= 20:
                break
    checks.append(_check("text", not problems, True, "; ".join(problems[:5]) or "every paragraph matches the plan",
                         "הטקסט תואם בדיוק את התוכנית", "נמצא שינוי לא צפוי בטקסט", {"problems": problems[:20]}))
    import collections

    left = collections.Counter()
    for para, rule, o, oid in _occurrences([x for x in after_paras if x.branch != "fallback"], p.renames):
        if o.replacement is not None and not o.needs_decision:
            left[morph.canonical(o.text)] += 1
    if explained:
        left -= explained  # kept by a decision, or reported as not made
    pending = sorted(left.elements())
    old_logos = sum(1 for lg in images.find_logos(pkg_after) if lg["kind"] == "old") if p.logos else 0
    ok = not pending and old_logos == 0
    checks.append(_check("residual", ok, False, f"{len(pending)} occurrences and {old_logos} old logos left",
                         "לא נותרו מופעים של השם הישן או הלוגו הישן", "נותרו מופעים שלא הוחלפו",
                         {"left": pending[:20]}))
    return checks


def _grade(checks: list[dict], skipped: list[dict],
           cautions: list[dict] | None = None) -> tuple[str, list[str]]:
    hard = [c for c in checks if not c["ok"] and c.get("hard")]
    soft = [c for c in checks if not c["ok"] and not c.get("hard")]
    reasons = [c["detail_he"] for c in hard + soft]
    requested = [s for s in skipped if s.get("requested")]
    for s in requested + list(cautions or []):
        if s["reason_he"] not in reasons:
            reasons.append(s["reason_he"])
    for c in checks:
        c.pop("hard", None)
    if hard:
        return "red", reasons
    if soft or requested or cautions:
        return "yellow", reasons
    return "green", reasons


def _render_check(before: bytes, after: bytes, ops: list[dict]) -> dict | None:
    """Render both through LibreOffice: same page count, previews of the
    pages whose text changed."""
    from ..pdf.apply import PREVIEW_DPI
    from ..pdf.inspect import open_pdf

    try:
        pdf_b = office.convert(before, "docx", "pdf", pdfua=False, timeout=90)
        pdf_a = office.convert(after, "docx", "pdf", pdfua=False, timeout=90)
    except EngineError as exc:
        return {"check": _check("render", False, False, f"rendering failed: {exc.code}", "", "לא ניתן היה להציג את המסמך"),
                "page_count": None, "previews": []}
    db, da = open_pdf(pdf_b), open_pdf(pdf_a)
    try:
        same = db.page_count == da.page_count
        previews = []
        for pno in range(min(db.page_count, da.page_count)):
            if db[pno].get_text("text") == da[pno].get_text("text"):
                continue
            pa, pb = da[pno], db[pno]
            boxes = []
            pr = pa.rect
            for needle in {o["after"] for o in ops if o.get("type") != "replace_logo" and o.get("after")}:
                try:
                    hits = pa.search_for(needle)
                except Exception:  # noqa: BLE001
                    hits = []
                for r in hits:
                    boxes.append({"x": round(r.x0 / pr.width, 5), "y": round(r.y0 / pr.height, 5),
                                  "w": round(r.width / pr.width, 5), "h": round(r.height / pr.height, 5)})
            bpix = pb.get_pixmap(dpi=PREVIEW_DPI, alpha=False)
            apix = pa.get_pixmap(dpi=PREVIEW_DPI, alpha=False)
            previews.append({"page": pno + 1, "width": apix.width, "height": apix.height,
                             "page_width_pt": round(pr.width, 2), "page_height_pt": round(pr.height, 2),
                             "boxes": boxes[:20], "bbox": None,
                             "before_png": bpix.tobytes("png"), "after_png": apix.tobytes("png")})
        check = _check("render", same, False, f"{db.page_count} -> {da.page_count} pages",
                       "מספר העמודים לא השתנה", "מספר העמודים השתנה – יש לבדוק את הפריסה")
        return {"check": check, "page_count": da.page_count, "previews": previews}
    finally:
        db.close()
        da.close()


def _replace_logos(pkg: Package, image: bytes, alt: str, rule_id: str) -> list[dict]:
    from ..pdf import logo as pdf_logo

    ops = []
    olds = [lg for lg in images.find_logos(pkg) if lg["kind"] == "old"]
    done_media: dict[tuple[str, str], str] = {}
    for lg in olds:
        part, rid = lg["part"], lg["rid"]
        root = pkg.xml(part)
        aspect = _drawing_aspect(root, rid) or _vml_aspect(root, rid) or 1.0
        key = (lg["media"], f"{aspect:.3f}")
        if key not in done_media:
            name = f"word/media/{images.MARKER_NAME}btl-emblem-{len(done_media) + 1}.png"
            pkg.write_part(name, pdf_logo.pad_to_aspect(image, aspect))
            done_media[key] = name
        target = done_media[key]
        _retarget(pkg, part, rid, target)
        method = "media_swap"
        if lg.get("ole") and _unole(pkg, part, root, rid):
            method = "ole_to_picture"
        _set_alt(root, rid, alt)
        pkg.mark_dirty(part)
        ops.append({"occurrence_id": f"{rule_id}-logo-{lg['media']}", "rule_id": rule_id, "type": "replace_logo",
                    "page": None, "bbox": None, "part": part, "before": lg["media"], "after": target,
                    "method": method, "alt_text": True})
    if done_media:
        _ensure_png_content_type(pkg)
    return ops


def _drawing_aspect(root, rid: str) -> float | None:
    for blip in root.iter(qn("a:blip")):
        if blip.get(qn("r:embed")) != rid:
            continue
        cur = blip
        while cur is not None and cur.tag not in (qn("wp:inline"), qn("wp:anchor")):
            cur = cur.getparent()
        if cur is not None:
            ext = cur.find(qn("wp:extent"))
            if ext is not None and int(ext.get("cy", "0") or 0) > 0:
                return int(ext.get("cx")) / int(ext.get("cy"))
    return None


O_NS = "urn:schemas-microsoft-com:office:office"


def _vml_aspect(root, rid: str) -> float | None:
    """Width over height of the VML shape that shows image `rid` (an OLE
    object's preview: style="width:24.05pt;height:25.55pt")."""
    for img in root.iter(qn("v:imagedata")):
        if img.get(qn("r:id")) != rid or img.getparent() is None:
            continue
        style = dict(kv.split(":", 1) for kv in (img.getparent().get("style") or "").split(";") if ":" in kv)
        try:
            w = float(re.sub(r"[a-z]+$", "", style.get("width", "").strip()))
            h = float(re.sub(r"[a-z]+$", "", style.get("height", "").strip()))
        except ValueError:
            return None
        return w / h if w > 0 and h > 0 else None
    return None


def _unole(pkg: Package, part: str, root, rid: str) -> bool:
    """The OLE object whose preview is `rid` becomes a plain picture of that
    image at the same size: Word can no longer redraw the old emblem from the
    embedded object (on a double-click, say). The object and its part go."""
    for obj in list(root.iter(qn("w:object"))):
        shape = next((img.getparent() for img in obj.iter(qn("v:imagedata")) if img.get(qn("r:id")) == rid), None)
        if shape is None or obj.getparent() is None:
            continue
        ole_rids = [o.get(qn("r:id")) for o in obj.iter("{%s}OLEObject" % O_NS) if o.get(qn("r:id"))]
        pict = etree.Element(qn("w:pict"))
        new_shape = etree.SubElement(pict, qn("v:shape"))
        new_shape.set("id", f"formy_logo_{rid}")
        new_shape.set("style", shape.get("style") or "")
        img = etree.SubElement(new_shape, qn("v:imagedata"))
        img.set(qn("r:id"), rid)
        obj.addprevious(pict)
        obj.getparent().remove(obj)
        for orid in ole_rids:
            _drop_relationship(pkg, part, orid)
        return True
    return False


def _drop_relationship(pkg: Package, part: str, rid: str) -> None:
    """Remove a relationship of a story part, and its target part when
    nothing else points at it."""
    import posixpath

    rels_name = posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")
    if not pkg.has(rels_name):
        return
    rels = pkg.xml(rels_name)
    target = None
    for rel in list(rels.iter("{%s}Relationship" % NS["rel"])):
        if rel.get("Id") == rid:
            target = posixpath.normpath(posixpath.join(posixpath.dirname(part), rel.get("Target", "")))
            rel.getparent().remove(rel)
    pkg.mark_dirty(rels_name)
    if target is None or not pkg.has(target):
        return
    for other in pkg.names:
        if other.endswith(".rels") and other != rels_name and pkg.has(other):
            for rel in pkg.xml(other).iter("{%s}Relationship" % NS["rel"]):
                base = posixpath.dirname(posixpath.dirname(other))
                if posixpath.normpath(posixpath.join(base, rel.get("Target", ""))) == target:
                    return
    for rel in rels.iter("{%s}Relationship" % NS["rel"]):
        if posixpath.normpath(posixpath.join(posixpath.dirname(part), rel.get("Target", ""))) == target:
            return
    pkg.delete_part(target)
    types = pkg.xml("[Content_Types].xml")
    for override in list(types.iter("{%s}Override" % NS["ct"])):
        if override.get("PartName") == "/" + target:
            types.remove(override)
            pkg.mark_dirty("[Content_Types].xml")


def _retarget(pkg: Package, part: str, rid: str, media: str) -> None:
    import posixpath

    rels_name = posixpath.join(posixpath.dirname(part), "_rels", posixpath.basename(part) + ".rels")
    rels = pkg.xml(rels_name)
    for rel in rels.iter("{%s}Relationship" % NS["rel"]):
        if rel.get("Id") == rid:
            rel.set("Target", posixpath.relpath(media, posixpath.dirname(part)))
    pkg.mark_dirty(rels_name)


def _set_alt(root, rid: str, alt: str) -> None:
    for blip in root.iter(qn("a:blip")):
        if blip.get(qn("r:embed")) != rid:
            continue
        cur = blip
        while cur is not None and cur.tag not in (qn("wp:inline"), qn("wp:anchor")):
            cur = cur.getparent()
        if cur is not None:
            doc_pr = cur.find(qn("wp:docPr"))
            if doc_pr is not None:
                doc_pr.set("descr", alt)
                doc_pr.set("title", alt)
    for img in root.iter(qn("v:imagedata")):
        if img.get(qn("r:id")) == rid:
            img.set("{urn:schemas-microsoft-com:office:office}title", alt)
            shape = img.getparent()
            if shape is not None:
                shape.set("alt", alt)


def _ensure_png_content_type(pkg: Package) -> None:
    ct = pkg.xml("[Content_Types].xml")
    for d in ct.iter("{%s}Default" % NS["ct"]):
        if (d.get("Extension") or "").lower() == "png":
            return
    el = etree.SubElement(ct, "{%s}Default" % NS["ct"])
    el.set("Extension", "png")
    el.set("ContentType", "image/png")
    pkg.mark_dirty("[Content_Types].xml")


INSERT_NO_ANCHOR_HE = "לא נמצאו בקובץ קוד טופס או כותרת תחתונה שלידם אפשר להוסיף את השורה החדשה"
_HEBREW = re.compile("[\u05d0-\u05ea]")


INSERT_IN_FRAME_HE = "השורה החדשה נוספה בתוך תיבת טקסט או תא בטבלה – כדאי לבדוק את המיקום"


@dataclass
class _InsertPlan:
    anchors: list  # textmap.Para: the new line goes before each
    placement: str  # before_form_code | footer_every_page | footer_some_pages
    not_on: list[str]  # page kinds that print no footer at all: "default", "first", "even"

    @property
    def frames(self) -> list[str]:
        """Where an anchor sits in a box of fixed size: "text_box" or
        "table_cell". A line added there may overflow the box or wrap."""
        return list(dict.fromkeys(f for f in (_frame(a.el) for a in self.anchors) if f))


def _frame(el) -> str:
    for a in el.iterancestors():
        if a.tag == qn("w:txbxContent"):
            return "text_box"
        if a.tag == qn("w:tc"):
            return "table_cell"
    return ""


def _on(el) -> bool:
    """An on/off property: <w:titlePg/> is on, w:val="0"/"false"/"off" is off."""
    return el is not None and (el.get(qn("w:val")) or "1").lower() not in ("0", "false", "off")


_NOT_A_SECTION = {qn("w:pPrChange"), qn("w:sectPrChange"), qn("w:tc"), qn("w:txbxContent"), textmap.MC_FALLBACK}


def rendering_footers(pkg: Package) -> tuple[list[str], list[str]]:
    """The footer parts that print on some page, in section order, and the
    page kinds of some section that print none.

    Every section prints its default footer; its first-page footer on its
    first page when it has titlePg; its even footer on even pages when the
    document has evenAndOddHeaders. A section that does not reference a kind
    of footer inherits the previous section's (ECMA-376 17.10.5); a kind no
    section before it defines prints nothing. Chosen by role, never by the
    part's file name."""
    import posixpath

    body = pkg.xml("word/document.xml").find(qn("w:body"))
    if body is None:
        return [], []
    rels_name = "word/_rels/document.xml.rels"
    rels = {}
    if pkg.has(rels_name):
        for rel in pkg.xml(rels_name).iter("{%s}Relationship" % NS["rel"]):
            if rel.get("Type", "").endswith("/footer"):
                rels[rel.get("Id")] = posixpath.normpath(posixpath.join("word", rel.get("Target", "")))
    even = pkg.has("word/settings.xml") and _on(pkg.xml("word/settings.xml").find(qn("w:evenAndOddHeaders")))
    sections = []
    for sp in body.iter(qn("w:sectPr")):
        cur, ok = sp.getparent(), True
        while cur is not None and cur is not body:
            if cur.tag in _NOT_A_SECTION:
                ok = False
                break
            cur = cur.getparent()
        if ok:
            sections.append(sp)
    current: dict[str, str] = {}
    parts: list[str] = []
    not_on: list[str] = []
    for sp in sections:
        for ref in sp.findall(qn("w:footerReference")):
            target = rels.get(ref.get(qn("r:id")))
            if target and pkg.has(target):
                current[ref.get(qn("w:type")) or "default"] = target
        kinds = ["default"] + (["first"] if _on(sp.find(qn("w:titlePg"))) else []) + (["even"] if even else [])
        for kind in kinds:
            part = current.get(kind)
            if part is None:
                if kind not in not_on:
                    not_on.append(kind)
            elif part not in parts:
                parts.append(part)
    return parts, not_on


def _plan_insert(pkg: Package, paras: list[textmap.Para], rule: dict) -> tuple[str, _InsertPlan | None, str]:
    """(status, plan, text). status "insert": add the line per the plan;
    "present": it is already there (re-running the plan adds nothing;
    plan.parse refuses an empty text); "no_anchor": there is nowhere to put
    it - a requested skip, never a silent drop.

    Where it goes, by role:
    1. a footer that prints carries the form code: into every footer that
       prints, above the form code where it has one (footer_every_page);
    2. else the body carries the form code (BTL's Word forms type it at the
       foot of each page): once, above its last copy (before_form_code);
    3. else, footers that print: into every one of them, above its first line
       of text (footer_every_page);
    4. else nowhere: no_anchor.
    footer_some_pages: some kind of page prints no footer at all (titlePg
    without a first-page footer, even/odd footers without an even one); the
    line is not on those pages (not_on)."""
    text = morph.canonical(rule.get("text") or "")
    if not text or any(text in morph.canonical(p_.text) for p_ in paras):
        return "present", None, text
    usable = [p_ for p_ in paras if p_.branch != "fallback"]
    footers, not_on = rendering_footers(pkg)
    in_footers = [p_ for p_ in usable if p_.part in footers]
    body_codes = [p_ for p_ in usable if p_.part == "word/document.xml" and FORM_CODE.search(p_.text)]
    if body_codes and not any(FORM_CODE.search(p_.text) for p_ in in_footers):
        return "insert", _InsertPlan([body_codes[-1]], "before_form_code", []), text
    if not footers:
        return "no_anchor", None, text
    anchors = []
    for part in footers:
        mine = [p_ for p_ in in_footers if p_.part == part]
        root = pkg.xml(part)
        codes = [p_ for p_ in mine if FORM_CODE.search(p_.text)]
        top = [p_ for p_ in mine if p_.el.getparent() is root]
        anchor = (codes[-1] if codes else
                  next((p_ for p_ in top if p_.text.strip()), None) or
                  next((p_ for p_ in mine if p_.text.strip()), None) or
                  (top[0] if top else mine[0] if mine else None))
        if anchor is None:
            not_on.append(part)  # a footer without a paragraph: nothing to clone
            continue
        anchors.append(anchor)
    if not anchors:
        return "no_anchor", None, text
    return "insert", _InsertPlan(anchors, "footer_some_pages" if not_on else "footer_every_page", not_on), text


_PPR_AFTER_BIDI = {qn(f"w:{t}") for t in ("adjustRightInd", "snapToGrid", "spacing", "ind", "contextualSpacing",
                                          "mirrorIndents", "suppressOverlap", "jc", "textDirection", "textAlignment",
                                          "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr", "sectPr",
                                          "pPrChange")}


def _insert_line(pkg: Package, anchor: textmap.Para, text: str) -> None:
    """A clone of `anchor` (its paragraph and first run's properties) with
    `text`, before it."""
    clone = copy.deepcopy(anchor.el)
    runs = clone.findall(qn("w:r"))
    for extra in list(clone):
        if extra.tag not in (qn("w:pPr"),):
            clone.remove(extra)
    run = copy.deepcopy(runs[0]) if runs else etree.SubElement(clone, qn("w:r"))
    for child in list(run):
        if child.tag != qn("w:rPr"):
            run.remove(child)
    if not runs and _HEBREW.search(text):
        # An empty footer paragraph has no run to copy: write the line right-to-left.
        etree.SubElement(etree.SubElement(run, qn("w:rPr")), qn("w:rtl"))
        ppr = clone.find(qn("w:pPr"))
        if ppr is None:
            ppr = etree.Element(qn("w:pPr"))
            clone.insert(0, ppr)
        if ppr.find(qn("w:bidi")) is None:
            later = next((c for c in ppr if c.tag in _PPR_AFTER_BIDI), None)
            bidi = etree.Element(qn("w:bidi"))
            if later is not None:
                later.addprevious(bidi)
            else:
                ppr.append(bidi)
    t = etree.SubElement(run, qn("w:t"))
    _set_text(t, text)
    clone.append(run)
    anchor.el.addprevious(clone)
    pkg.mark_dirty(anchor.part)


def _version_edits(paras: list[textmap.Para], rule: dict) -> list[_Edit]:
    """The version label after every form code ("בל/972 (04.2026)"), in
    every story part and both copies of a text box."""
    value = str(rule.get("value") or "").strip()
    if not re.fullmatch(r"(0?[1-9]|1[0-2])\.(19|20)\d{2}", value):
        return []
    month, year = value.split(".")
    out: list[_Edit] = []
    seen = 0
    for para in paras:
        for m_code in FORM_CODE.finditer(para.text):
            m = VERSION_LABEL.search(para.text, m_code.end(), m_code.end() + 40)
            if not m:
                continue
            old = m.group(0)
            sep = "/" if "/" in old else "."
            new = f"{month.zfill(2) if len(m.group(1)) == 2 else str(int(month))}{sep}{year}"
            if old.replace(" ", "") == new:
                continue
            oid = f"{rule.get('id')}-version"
            if para.branch != "fallback":
                seen += 1
                if seen > 1:
                    oid = f"{oid}-{seen}"
            out.append(_Edit(para, m.start(), m.end(), new, str(rule.get("id")), oid, "bump_version_label", old))
    return out


def _update_docprops(pkg: Package, rules: list[morph.RenameRule]) -> None:
    if not pkg.has("docProps/core.xml") or not rules:
        return
    core = pkg.xml("docProps/core.xml")
    changed = False
    for tag in ("dc:title", "dc:subject", "dc:description", "cp:keywords"):
        el = core.find(tag, NS)
        if el is None or not el.text:
            continue
        text = el.text
        for rule in rules:
            text, _ = morph.apply_to_text(text, rule)
        if text != el.text:
            el.text = text
            changed = True
    if changed:
        pkg.mark_dirty("docProps/core.xml")
