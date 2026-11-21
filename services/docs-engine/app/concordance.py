"""Variant frequency tables (concordance) for the plan compiler."""

from __future__ import annotations

import collections
import re

from . import arabic, formats, morph, office


def flows_of(doc: dict) -> list[str]:
    if doc.get("text") is not None:
        return [f for f in doc["text"].split("\n\n") if f.strip()]
    data: bytes = doc["data"]
    fmt = formats.sniff(data, doc.get("filename"))
    if fmt == "pdf":
        from .pdf import textmodel
        from .pdf.inspect import open_pdf

        pdf = open_pdf(data)
        try:
            return [f.text for f in textmodel.build(pdf).flows]
        finally:
            pdf.close()
    from .docx import textmap
    from .docx.package import Package

    if fmt == "doc":
        data = office.convert(data, "doc", "docx")
    paras = textmap.map_document(Package(data))
    return [p.text for p in paras if p.branch != "fallback" and p.text.strip()]


def _spec(term) -> tuple[str, str, morph.RenameRule | None, morph.Pattern | None]:
    """(label, morphology, rule, pattern). A plain string keeps the original
    behaviour (the name's morphology, the law names protected); an object
    {"term", "morphology", "whole_word", "digits_flexible", "exceptions"}
    is matched exactly the way replace_text would match it."""
    if isinstance(term, dict):
        text = morph.canonical(str(term.get("term") or term.get("find") or ""))
        if not text:
            return "", "", None, None
        if str(term.get("morphology") or "none") not in morph.MORPHOLOGIES:
            from .errors import bad_request

            raise bad_request(f"unknown morphology {term.get('morphology')!r} for {text!r}")
        rules = morph.rules_from_generic({
            "id": "c", "type": "replace_text", "find": text, "replace": text,
            "morphology": term.get("morphology") or "none", "whole_word": term.get("whole_word", True),
            "digits_flexible": term.get("digits_flexible", False), "exceptions": term.get("exceptions") or [],
        })
        return text, str(term.get("morphology") or "none"), rules[0], None
    text = morph.canonical(str(term or ""))
    if not text:
        return "", "", None, None
    morphology = morph.DEFINITE if morph.split_article(text)[0] else morph.BARE
    return text, morphology, None, morph.Pattern("c", "name", text, text, morphology)


def run(docs: list[dict], terms: list, max_contexts: int = 5) -> dict:
    specs = [sp for sp in (_spec(t) for t in terms) if sp[0]]
    exceptions = [morph.Pattern("c", "exception", e, e, morph.LITERAL) for e in morph.ALWAYS_PROTECTED]
    table: dict[int, dict] = {
        i: {"term": label, "morphology": morph_name, "total": 0, "docs": collections.Counter(), "variants": {}}
        for i, (label, morph_name, _r, _p) in enumerate(specs)
    }
    errors = []
    for doc in docs:
        try:
            flows = flows_of(doc)
        except Exception as exc:  # noqa: BLE001 - one unreadable file must not sink the table
            errors.append({"id": doc.get("id"), "error": str(exc)[:200]})
            continue
        for flow in flows:
            flow = morph.normalize(flow)
            blocked = [(m.start(), m.end()) for p in exceptions for m in p.regex.finditer(flow)]
            for i, (_label, _morph_name, rule, pat) in enumerate(specs):
                entry = table[i]
                if rule is not None:
                    found, _prot = morph.find_occurrences(flow, rule)
                    hits = [(o.start, o.end, o.text, o.variant, False) for o in found]
                else:
                    hits = []
                    for m in pat.regex.finditer(flow):
                        protected = any(s < m.end() and m.start() < e for s, e in blocked)
                        prefix = (m.group("vav") or "") + (m.group("sh") or "") + (m.group("prep") or "")
                        hits.append((m.start(), m.end(), m.group(0), prefix + morph.canonical(pat.head), protected))
                for start, end, text, variant, protected in hits:
                    v = entry["variants"].setdefault(variant, {
                        "variant": variant, "count": 0, "docs": set(), "line_breaks": 0, "protected": 0,
                        "contexts": [], "language": arabic.language_of(text),
                    })
                    v["count"] += 1
                    v["docs"].add(doc.get("id"))
                    if "\n" in text:
                        v["line_breaks"] += 1
                    if protected:
                        v["protected"] += 1
                    if len(v["contexts"]) < max_contexts:
                        ctx = morph.context_window(flow, start, end)
                        ctx["doc_id"] = doc.get("id")
                        v["contexts"].append(ctx)
                    entry["total"] += 1
                    entry["docs"][doc.get("id")] += 1
    out = []
    for i in range(len(specs)):
        entry = table[i]
        variants = sorted(entry["variants"].values(), key=lambda v: -v["count"])
        for v in variants:
            v["doc_ids"] = sorted(v["docs"], key=str)
            v["docs"] = len(v["doc_ids"])
        out.append({"term": entry["term"], "morphology": entry["morphology"], "total": entry["total"],
                    "docs": len(entry["docs"]), "doc_counts": dict(entry["docs"]), "variants": variants})
    return {"terms": out, "documents": len(docs), "errors": errors,
            "variant_totals": dict(collections.Counter({t["term"]: t["total"] for t in out}))}


# ---------------------------------------------------------------- v2: search_library

BLOCK = "\u2029\u2029"  # stored text separates flows with a blank line; a match never crosses one


def _doc_text(doc: dict) -> tuple[str, list[int] | None]:
    """The input's text with its page offsets: stored text as given, or the
    text a file would get from /v1/inspect."""
    if doc.get("text") is not None:
        offsets = doc.get("page_offsets")
        return str(doc["text"]), [int(o) for o in offsets] if isinstance(offsets, list) else None
    data: bytes = doc["data"]
    fmt = formats.sniff(data, doc.get("filename"))
    if fmt == "pdf":
        from .pdf import textmodel
        from .pdf.inspect import open_pdf

        pdf = open_pdf(data)
        try:
            model = textmodel.build(pdf)
            return model.plain_text(), model.page_offsets()
        finally:
            pdf.close()
    from .docx import textmap
    from .docx.package import Package

    if fmt == "doc":
        data = office.convert(data, "doc", "docx")
    paras = textmap.map_document(Package(data))
    return "\n\n".join(p.text for p in paras if p.branch != "fallback" and p.text.strip()), None


def _rule(spec: dict, key: str) -> morph.RenameRule:
    from .errors import bad_request

    text = morph.canonical(str(spec.get("phrase") or spec.get("term") or spec.get("find") or ""))
    if str(spec.get("morphology") or "none") not in morph.MORPHOLOGIES:
        raise bad_request(f"unknown morphology {spec.get('morphology')!r} for {text!r}")
    rule = morph.rules_from_generic({
        "id": key, "type": "replace_text", "find": text, "replace": text,
        "morphology": spec.get("morphology") or "none", "whole_word": spec.get("whole_word", True),
        "digits_flexible": spec.get("digits_flexible", False), "exceptions": spec.get("exceptions") or [],
    })[0]
    rule.rule_type = "search"  # matches as replace_text would, with no replacement of its own
    return rule


def variant_id(morphology: str, normalized: str) -> str:
    """Stable for the same normalized surface and morphology: plans cite it."""
    import hashlib

    return "v" + hashlib.sha1(f"{morphology}|{normalized}".encode("utf-8")).hexdigest()[:8]


def _page_of(offsets: list[int] | None, pos: int) -> int | None:
    if not offsets:
        return None
    import bisect

    return bisect.bisect_right(offsets, pos)  # 1-based: offsets[0] is page 1


def search(inputs: list[dict], phrases: list[dict], variants_of: list | None = None,
           max_contexts: int = 5) -> dict:
    specs = []
    for i, raw in enumerate(phrases):
        spec = raw if isinstance(raw, dict) else {"phrase": str(raw)}
        text = morph.canonical(str(spec.get("phrase") or spec.get("term") or spec.get("find") or ""))
        if text:
            specs.append((f"p{i}", text, str(spec.get("morphology") or "none"), _rule(spec, f"p{i}")))
    groups = []
    for gi, group in enumerate(variants_of or []):
        items = group.get("phrases") if isinstance(group, dict) else group
        morph_name = (group.get("morphology") if isinstance(group, dict) else None) or "he_prefixes"
        rules = []
        for j, item in enumerate(items or []):
            spec = item if isinstance(item, dict) else {"phrase": str(item), "morphology": morph_name}
            text = morph.canonical(str(spec.get("phrase") or ""))
            if text:
                rules.append((text, _rule({**spec, "morphology": spec.get("morphology") or morph_name},
                                          f"g{gi}_{j}")))
        groups.append(rules)
    tables = {key: {"key": key, "phrase": text, "morphology": m, "total": 0, "doc_counts": collections.Counter(),
                    "variants": {}, "contexts": []} for key, text, m, _r in specs}
    group_hits = [[collections.Counter() for _ in g] for g in groups]
    texts: list[tuple[str, str]] = []
    errors = []
    for doc in inputs:
        doc_id = doc.get("id")
        try:
            text, offsets = _doc_text(doc)
        except Exception as exc:  # noqa: BLE001 - one unreadable file must not sink the search
            errors.append({"id": doc_id, "error": str(exc)[:200]})
            continue
        blocked = text.replace("\n\n", BLOCK)
        texts.append((doc_id, blocked))
        for key, _text, m, rule in specs:
            table = tables[key]
            found, _prot = morph.find_occurrences(blocked, rule)
            for o in found:
                surface = morph.canonical(blocked[o.start:o.end])
                if m == morph.ARABIC:
                    normalized = o.variant  # the find with the matched proclitics, however the file spells it
                else:
                    normalized = morph.canonical(morph.normalize(morph.strip_niqqud(surface)))
                vid = variant_id(m, normalized)
                v = table["variants"].setdefault(vid, {
                    "id": vid, "surface": surface, "normalized": normalized, "count": 0, "docs": set(),
                    "surfaces": collections.Counter(), "contexts": [], "language": arabic.language_of(surface)})
                v["count"] += 1
                v["docs"].add(doc_id)
                v["surfaces"][surface] += 1
                ctx = morph.context_window(blocked, o.start, o.end)
                ctx = {"doc_id": doc_id, "page": _page_of(offsets, o.start), "start": o.start, "end": o.end,
                       "variant_id": vid, "language": arabic.language_of(surface), **ctx}
                if len(v["contexts"]) < 3:
                    v["contexts"].append(ctx)
                if len(table["contexts"]) < max_contexts:
                    table["contexts"].append(ctx)
                table["total"] += 1
                table["doc_counts"][doc_id] += 1
        for gi, rules in enumerate(groups):
            for j, (_text, rule) in enumerate(rules):
                found, _prot = morph.find_occurrences(blocked, rule)
                if found:
                    group_hits[gi][j][doc_id] += len(found)
    out = []
    for key, text, m, _rule_ in specs:
        table = tables[key]
        variants = []
        for v in sorted(table["variants"].values(), key=lambda v: (-v["count"], v["normalized"])):
            v["surface"] = v.pop("surfaces").most_common(1)[0][0]
            v["doc_ids"] = sorted(v["docs"], key=str)
            v["docs"] = len(v["doc_ids"])
            variants.append(v)
        out.append({"key": key, "phrase": text, "morphology": m, "language": arabic.language_of(text),
                    "total": table["total"],
                    "docs": len(table["doc_counts"]), "doc_counts": dict(table["doc_counts"]),
                    "variants": variants, "contexts": table["contexts"],
                    "near_misses": near_misses(text, texts) if table["total"] == 0 else []})
    vo = []
    for gi, rules in enumerate(groups):
        per = []
        docs_by_variant = []
        for j, (text, _rule_) in enumerate(rules):
            hits = group_hits[gi][j]
            per.append({"phrase": text, "total": sum(hits.values()), "docs": len(hits)})
            docs_by_variant.append(set(hits))
        multi = collections.Counter(d for s in docs_by_variant for d in s)
        two_plus = sorted((d for d, n in multi.items() if n >= 2), key=str)
        vo.append({"group": [t for t, _r in rules], "per_variant": per, "docs_with_2plus": len(two_plus),
                   "doc_ids_with_2plus": two_plus})
    return {"phrases": out, "variants_of": vo, "documents": len(inputs), "errors": errors}


# ---------------------------------------------------------------- near misses

_WORD = re.compile(r"[\u05d0-\u05ea\w'\"]+")
PREFIX_LETTERS = "ובלהמכש"


def _distance(a: str, b: str, limit: int) -> int:
    """Levenshtein distance, giving up past `limit`."""
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        best = cur[0]
        for j, cb in enumerate(b, 1):
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb))
            best = min(best, cur[j])
        if best > limit:
            return limit + 1
        prev = cur
    return prev[-1]


def _close(word: str, target: str) -> bool:
    limit = 1 if len(target) <= 4 else 2
    if _distance(word, target, limit) <= limit:
        return True
    # the same word behind a prefix chain (ו, ש, ב, ל, ה, מ, כ)
    stripped = word
    for _ in range(3):
        if stripped[:1] in PREFIX_LETTERS and len(stripped) > len(target) - 1:
            stripped = stripped[1:]
            if _distance(stripped, target, limit) <= limit:
                return True
    return False


def near_misses(phrase: str, texts: list[tuple[str, str]], limit: int = 5) -> list[dict]:
    """Surface forms in the library close to a phrase with no hits ("did you
    mean"), most frequent first."""
    words = morph.normalize(morph.strip_niqqud(phrase)).split()
    if not words or len(words) > 6:
        return []
    vocab: collections.Counter = collections.Counter()
    tokenized = []
    for doc_id, text in texts:
        toks = _WORD.findall(morph.normalize(morph.strip_niqqud(text)))
        tokenized.append((doc_id, toks))
        vocab.update(toks)
    close = [{w for w in vocab if _close(w, target)} for target in words]
    n = len(words)
    target = " ".join(words)
    # First every word close; failing that, at least half of them (the same
    # head word with another continuation: "דואר רשום" -> "דואר רגיל").
    for need in sorted({n, (n + 1) // 2}, reverse=True):
        found: collections.Counter = collections.Counter()
        docs: dict[str, set] = collections.defaultdict(set)
        for doc_id, toks in tokenized:
            for i in range(len(toks) - n + 1):
                window = toks[i:i + n]
                if sum(1 for k in range(n) if window[k] in close[k]) >= need:
                    surface = " ".join(window)
                    if surface != target:
                        found[surface] += 1
                        docs[surface].add(doc_id)
        if found:
            return [{"surface": s, "count": c, "docs": len(docs[s])} for s, c in found.most_common(limit)]
    return []
