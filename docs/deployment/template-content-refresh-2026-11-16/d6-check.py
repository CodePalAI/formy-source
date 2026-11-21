#!/usr/bin/env python3
"""Read-only check of the 2026-11-16 template content refresh (D6) against production's public API.
Runbook: docs/deployment/template-content-refresh-2026-11-16.md. Run it from a scratch directory
outside the checkout: pre saves d6-baseline.json there, and post reads it back.

  python3 d6-check.py pre  --file <refresh file> --edits <edits file>
  python3 d6-check.py post --file <refresh file> --edits <edits file>
  python3 d6-check.py html --file <refresh file> --checkout <checkout>

  <refresh file>: <checkout>/api/resources/data/forms/templates/content-refresh-2026-11-16.json
  <edits file>:   <checkout>/api/resources/data/forms/templates/upstream-claim-edits.json

pre  : right before the push (the release driver's step 0b). Every row should be HTTP 200, a database
       row (not served from an owned content file or from the upstream catalog), creator null,
       created_at == updated_at (the command's guard), differ from its entry in exactly the columns
       the runbook's table lists, and still hold what it held when the file was cut (as_read: the
       column digests of the rows read on 2026-11-15 after R9). A BAD line is a stop: the command
       skips a row a user owns or edited, and lane E draws the images from the rows as the file
       writes them. Then the upstream records the API serves (one GET /api/templates): each rule,
       edit and structure change of the edits file should match each record as many times as the
       file expects, which is what the deploy's audit compares. A difference there is not a stop:
       the API serves the records either way and reports the difference to Sentry. Saves the
       baseline (--baseline).
post : after the deploy. Each row equals its entry, keeps updated_at (against the baseline), holds
       no claim line and holds its new line. The upstream records as the API serves them: no
       residual reading left (the edits file's patterns, with their allowances), the Zapier phrase
       gone, each edit's replacement where its find was, the Zapier mentions beside webhooks still
       there (as many as pre counted), purchase-order's save_for_later false and
       session-booking-and-payment's field renamed.
html : the gallery, /features/payment-forms, the pages of the templates whose rows or content files
       D6 changes and the pages that list one of them as related: no claim line in the served HTML,
       __NUXT_DATA__ included, and each visible change present. A page's own lines count only on
       that page; the Zapier phrase counts on every page. Then the gallery's card images
       (/_templates/thumbs). The gallery is cached for up to an hour (swr 3600); template pages are
       not cached.

Sequential GETs, about one request per 1.3 s. Writes nothing but the baseline file.
"""
import argparse
import hashlib
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

BASE = 'https://formy.co.il'
COLUMNS = ['name', 'short_description', 'description', 'questions', 'structure']
# The columns the edits file's rules and edits change (questions at any depth), and the ones its
# residual patterns read (UpstreamClaimEdits::TEXT_COLUMNS and ::RESIDUAL_COLUMNS).
TEXT_COLUMNS = ['name', 'short_description', 'description', 'questions']
RESIDUAL_COLUMNS = TEXT_COLUMNS + ['structure']
ZAPIER = re.compile(r'zapier', re.I)
# A line of each claim row as production served it on 2026-11-15, which its entry drops: in-form
# payment offered, a stray dash, photos hedged on the plan, and Formy's own Zapier integration
# offered. The Pest test pins the same lines (D6_ROW_CLAIMS).
ROW_MARKERS = {
    'personal-trainer-agreement-form-template': ['Formy גם מאפשרת להוסיף שדה תשלום'],
    'political-petition-form-template': ['במקום אחד —'],
    'work-log-form-template': ['תמונות וחתימה הן רשות, בהתאם למסלול'],
    'appointment-request-form-template': ['webhook or Zapier integration'],
    'graduation-rsvp-guest-registration-template': ['webhook or Zapier integration'],
}
# A line each of these rows holds once the file is written.
ROW_NEW = {
    'personal-trainer-agreement-form-template': ['גבייה בתוך הטופס אינה זמינה כרגע ב-Formy'],
    'political-petition-form-template': ['במקום אחד, בעיצוב'],
    'work-log-form-template': ['תמונות (במסלול Lite ומעלה) וחתימה הן רשות'],
    'appointment-request-form-template': ['through our webhook integration'],
    'graduation-rsvp-guest-registration-template': ['through our webhook integration'],
    'freelance-service-agreement-form-template': ['/templates/subcontractor-agreement-form-template', 'ומסלול Lite כולל 25'],
}
# The columns D6 writes in each row (the runbook's table).
EXPECTED_CHANGES = {
    'personal-trainer-agreement-form-template': ['short_description', 'description', 'questions', 'structure'],
    'political-petition-form-template': ['description'],
    'work-log-form-template': ['structure'],
    'rental-extension-addendum-form-template': ['description', 'questions'],
    'freelance-service-agreement-form-template': ['description', 'questions'],
    'appointment-request-form-template': ['description'],
    'graduation-rsvp-guest-registration-template': ['description'],
    'gym-health-declaration-form-template': ['structure'],
    'mortgage-pre-approval-application-template': ['structure'],
}
# sha256(canonical JSON)[:16] of each column as GET /api/templates/<slug> served it on 2026-11-15
# between 22:02 and 22:07 IST, after R9, when the file was cut. The Pest test pins the same digests
# (D6_PRODUCTION_DIGESTS).
AS_READ = {
    'personal-trainer-agreement-form-template': {'name': '53bc4a1b8d8e32e2', 'short_description': '3d18f7ecafbf7ec1', 'description': '2fc28d7d81a4dff0', 'questions': 'b895e66f65b30c0a', 'structure': '26cff7becf39d371'},
    'political-petition-form-template': {'name': '4637bfe06bf990a3', 'short_description': '60fcfb60d8c74ebd', 'description': '0e9b558bc1940daf', 'questions': 'f0de27b76d03e220', 'structure': 'ea8add6d0b7cf367'},
    'work-log-form-template': {'name': '1b717040bcd59790', 'short_description': '6b5459cb354e70e5', 'description': 'bfde293d99a4294f', 'questions': '353cbca69bb2605e', 'structure': 'f7dbaa245f47f8af'},
    'rental-extension-addendum-form-template': {'name': '40ebad36cdc5ea73', 'short_description': 'ddf984ef49e710dd', 'description': '8e5e49554661c014', 'questions': '976e96886e10ff2f', 'structure': '17a3fed246297c35'},
    'freelance-service-agreement-form-template': {'name': 'c8d34339fd751dee', 'short_description': '42f3d7cefe93bac5', 'description': 'ecc50ab6eb33b580', 'questions': '5858400690fe3968', 'structure': '3934c1924d88e510'},
    'appointment-request-form-template': {'name': '65d7e97559ea16df', 'short_description': 'a3c4f6530b5ec737', 'description': '6d8437176ad9d6ae', 'questions': '268d1f59cb832822', 'structure': '6ae3a9b2ddba3106'},
    'graduation-rsvp-guest-registration-template': {'name': 'a67006bccbcc36b8', 'short_description': 'ec151b3e77f95a87', 'description': 'be18d4348f0032f1', 'questions': '87beae98479f0e83', 'structure': '9854194e32f1d2ac'},
    'gym-health-declaration-form-template': {'name': 'dc3e73ccea6a4e80', 'short_description': '206ec90c7c0dde75', 'description': '8d89ccd582c3425a', 'questions': '4f53cda18c2baa0c', 'structure': '75c2e45371d672dc'},
    'mortgage-pre-approval-application-template': {'name': 'd7940afa78ba21fb', 'short_description': 'bc97b627aa524607', 'description': 'c04f85f2e99fdf11', 'questions': '54ba38bc146fd785', 'structure': '48b8537261c2119e'},
}
# The templates whose content files D6 changes and that have no entry: their pages, for html.
CONTENT_ONLY = [
    'form-101', 'form-501', 'health-declaration-form-template', 'rental-agreement-form-template',
    'session-booking-and-payment-form-template',
]
# Lines a page shows before the deploy and not after, and lines it shows only after.
PAGE_GONE = {
    'personal-trainer-agreement-form-template': ['Formy גם מאפשרת להוסיף שדה תשלום'],
    'political-petition-form-template': ['במקום אחד —'],
    'work-log-form-template': ['תמונות וחתימה הן רשות, בהתאם למסלול'],
    'session-booking-and-payment-form-template': ['פרטי כרטיס מזינים רק ברכיב תשלום ייעודי'],
    '/features/payment-forms': ['מדריך לחיבור הזמין לחשבון זכאי, עם היקף התמיכה והמגבלות'],
}
PAGE_NEW = {
    'political-petition-form-template': ['במקום אחד, בעיצוב'],
    'work-log-form-template': ['תמונות (במסלול Lite ומעלה) וחתימה הן רשות'],
    'session-booking-and-payment-form-template': ['אין להזין מספר כרטיס או CVV בשדה טקסט. כרגע אין גבייה בתוך הטופס, ואת התשלום משלימים מחוץ לטופס'],
    'freelance-service-agreement-form-template': ['/templates/subcontractor-agreement-form-template', 'ומסלול Lite כולל 25'],
    '/features/payment-forms': ['כרגע אין גבייה בתוך הטופס; המדריך מתאר את החיבור ואת תנאי הזכאות'],
}
# Card images the gallery must keep: the two forms D6 changes (lane E draws them again in D6's
# companion) and R9's three (lane E's R9 companion).
THUMBS_KEPT = [
    'work-log-form-template', 'gym-health-declaration-form-template', 'political-petition-form-template',
    'alumni-testimonial-submission-form-template', 'hardware-or-software-purchase-request-form-template',
]


def get(path):
    req = urllib.request.Request(BASE + path, headers={'User-Agent': 'formy-drift-readonly/1.0', 'Accept': 'application/json, text/html'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            body, status = r.read().decode('utf-8', 'replace'), r.status
    except urllib.error.HTTPError as e:
        body, status = e.read().decode('utf-8', 'replace'), e.code
    time.sleep(1.3)
    return status, body


def parsed(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def canon(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))


def digest(value):
    return hashlib.sha256(canon(value).encode()).hexdigest()[:16]


def normalized(row):
    row = row if isinstance(row, dict) else {}
    for col in ('questions', 'structure'):
        row[col] = parsed(row.get(col))
    return row


def fetch_row(slug):
    status, body = get(f'/api/templates/{slug}')
    try:
        row = json.loads(body)
    except ValueError:
        row = {}
    if isinstance(row, dict) and isinstance(row.get('data'), dict):
        row = row['data']
    return status, normalized(row)


def fetch_index():
    status, body = get('/api/templates')
    try:
        data = json.loads(body)
    except ValueError:
        data = []
    if isinstance(data, dict):
        data = data.get('data') or []
    return status, [normalized(r) for r in data if isinstance(r, dict)]


def source(row):
    """Where the API read the record: an owned content file, a templates row, or the upstream catalog."""
    if (row.get('provenance') or {}).get('origin') == 'formy':
        return 'owned'
    if 'content_origin' in row:
        return 'db'
    return 'upstream' if row.get('slug') else '-'


def searchable(raw):
    """The raw text and its prose (tags out, entities decoded, runs of spaces collapsed), so that a
    line which spans an inline tag is found too."""
    raw = raw.replace('\\u003C', '<').replace('\\u003c', '<')
    prose = re.sub(r'<(?:br|/p|/li|/h\d)[^>]*>', '\n', raw)
    prose = re.sub(r'<[^>]+>', ' ', prose)
    return raw + '\n' + htmllib.unescape(re.sub(r'[ \t]+', ' ', prose))


def row_text(row):
    return searchable(canon({c: row.get(c) for c in COLUMNS}))


def entries(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)['templates']


class Edits:
    """The edits file, applied as UpstreamClaimEdits applies it: the rules (case-sensitive), then the
    edits (plain text), over name, short_description, description and questions at any depth, then
    the structure changes. Each count is what the deploy's audit compares with the file.
    Upstream's structure is an object with a list of properties; an empty structure, properties as
    an object, the controls U+001C to U+001F, U+180E, combining marks in a word and a dotted or
    dotless i are read differently by PHP."""

    def __init__(self, path):
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
        self.rules = [{**r, 'regex': re.compile(r['pattern'])} for r in data.get('rules', [])]
        self.edits = {f'edits[{i}]': e for i, e in enumerate(data.get('edits', []))}
        self.structure = {f'structure[{i}]': s for i, s in enumerate(data.get('structure', []))}
        self.residual = [{**r, 'regexes': [re.compile(p, re.I) for p in r['patterns']]} for r in data.get('residual', [])]

    @staticmethod
    def map_strings(record, columns, edit):
        def walk(value):
            if isinstance(value, str):
                return edit(value)
            if isinstance(value, list):
                return [walk(v) for v in value]
            if isinstance(value, dict):
                return {k: walk(v) for k, v in value.items()}
            return value
        out = dict(record)
        for col in columns:
            if isinstance(out.get(col), (str, list, dict)):
                out[col] = walk(out[col])
        return out

    @staticmethod
    def strings(record, columns):
        found = []

        def walk(value, col):
            if isinstance(value, str):
                found.append((col, value))
            elif isinstance(value, list):
                for v in value:
                    walk(v, col)
            elif isinstance(value, dict):
                for v in value.values():
                    walk(v, col)
        for col in columns:
            walk(record.get(col), col)
        return found

    def apply(self, record):
        slug = record.get('slug') or ''
        counts = {}
        for rule in self.rules:
            found = [0]

            def sub(text, rule=rule, found=found):
                edited, n = rule['regex'].subn(rule['replace'], text)
                found[0] += n
                return edited
            record = self.map_strings(record, TEXT_COLUMNS, sub)
            if found[0] > 0 or slug in rule.get('expected', {}):
                counts[rule['id']] = found[0]
        for key, edit in self.edits.items():
            if edit['slug'] != slug:
                continue
            found = [0]

            def rep(text, edit=edit, found=found):
                found[0] += text.count(edit['find'])
                return text.replace(edit['find'], edit['replace'])
            record = self.map_strings(record, TEXT_COLUMNS, rep)
            counts[key] = found[0]
        for key, change in self.structure.items():
            if change['slug'] != slug:
                continue
            record, counts[key] = self.change_structure(record, change)
        return record, counts

    @staticmethod
    def change_structure(record, change):
        structure = record.get('structure')
        if not isinstance(structure, dict):
            return record, 0
        if 'property' not in change:
            return {**record, 'structure': {**structure, **change['set']}}, 1
        properties = structure.get('properties') if isinstance(structure.get('properties'), list) else []
        for i, prop in enumerate(properties):
            if isinstance(prop, dict) and prop.get('id') == change['property']:
                props = list(properties)
                props[i] = {**prop, **change['set']}
                return {**record, 'structure': {**structure, 'properties': props}}, 1
        return record, 0

    def expected(self, key, slug):
        for rule in self.rules:
            if rule['id'] == key:
                return int(rule.get('expected', {}).get(slug, 0))
        return int(self.edits.get(key, {}).get('expected', 1))

    def residuals(self, record):
        """Residual readings over the allowance, as {pattern id: (found, allowed, first excerpt)}."""
        out = {}
        texts = self.strings(record, RESIDUAL_COLUMNS)
        for residual in self.residual:
            hits = [(col, m, text) for col, text in texts for rx in residual['regexes'] for m in rx.finditer(text)]
            allowed = int(residual.get('allow', {}).get(record.get('slug') or '', 0))
            if len(hits) > allowed:
                col, m, text = hits[0]
                excerpt = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', text[max(0, m.start() - 60):m.end() + 60])).strip()
                out[residual['id']] = (len(hits), allowed, f'{col}: {excerpt}')
        return out

    @classmethod
    def zapier_mentions(cls, record):
        return sum(len(ZAPIER.findall(text)) for _, text in cls.strings(record, RESIDUAL_COLUMNS))


def upstream_of(index):
    return [r for r in index if source(r) == 'upstream']


def pre(args):
    edits = Edits(args.edits)
    baseline, bad = {'rows': {}, 'upstream': {}}, 0
    for entry in entries(args.file):
        slug, columns = entry['slug'], entry['columns']
        text = row_text(columns)
        stale = [m for m in ROW_MARKERS.get(slug, []) if m in text] + [n for n in ROW_NEW.get(slug, []) if n not in text]
        if stale:
            print(f"BAD {slug:52s} the file's entry: {' | '.join(stale)}")
            bad += 1
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        differs = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        unedited = row.get('created_at') is not None and row.get('created_at') == row.get('updated_at')
        moved = [c for c in COLUMNS if digest(row.get(c)) != AS_READ.get(slug, {}).get(c)]
        own = ROW_MARKERS.get(slug, [])
        text = row_text(row)
        held = f"{len([m for m in own if m in text])}/{len(own)}" if own else '-'
        # The command skips a row with a creator; an absent key would prove nothing.
        creator = row['creator_id'] if 'creator_id' in row else 'ABSENT'
        ok = (status == 200 and source(row) == 'db' and creator is None and unedited
              and differs == EXPECTED_CHANGES.get(slug) and not moved)
        bad += not ok
        baseline['rows'][slug] = {
            'id': row.get('id'), 'created_at': row.get('created_at'), 'updated_at': row.get('updated_at'),
            'digests': {c: digest(row.get(c)) for c in COLUMNS},
        }
        print(f"{'OK ' if ok else 'BAD'} {slug:52s} http={status} id={row.get('id')} source={source(row)} creator={creator} "
              f"unedited={unedited} will_change={','.join(differs) or '-'} "
              f"as_read_2026_11_15={'yes' if not moved else 'NO: ' + ','.join(moved)} markers={held}")
    rows_ok = len(baseline['rows']) - bad

    status, index = fetch_index()
    records = upstream_of(index)
    diffs, totals, mentions = [], {}, 0
    for record in records:
        edited, counts = edits.apply(record)
        mentions += Edits.zapier_mentions(edited)
        for key, found in counts.items():
            expected = edits.expected(key, record['slug'])
            totals.setdefault(key, [0, 0, 0])
            totals[key][0] += found
            totals[key][1] += expected
            totals[key][2] += found > 0
            if found != expected:
                diffs.append(f"DIFF {record['slug']:52s} {key}: matches {found}, the file expects {expected}")
        for pattern, (n, allowed, excerpt) in edits.residuals(edited).items():
            diffs.append(f"DIFF {record['slug']:52s} residual {pattern}: {n} (allowed {allowed}): {excerpt[:120]}")
    listed = ({slug for rule in edits.rules for slug in rule.get('expected', {})}
              | {e['slug'] for e in edits.edits.values()} | {s['slug'] for s in edits.structure.values()})
    missing = sorted(listed - {r['slug'] for r in records})
    diffs += [f"DIFF {slug:52s} the file edits it, and the API no longer serves it from upstream" for slug in missing]
    baseline['upstream'] = {'records': len(records), 'zapier_mentions_after_edits': mentions}
    print(f"\nUPS GET /api/templates http={status}: {len(index)} templates, {len(records)} from upstream")
    for key in [r['id'] for r in edits.rules] + list(edits.edits) + list(edits.structure):
        found, expected, in_records = totals.get(key, [0, 0, 0])
        print(f"UPS {key:16s} matches {found} in {in_records} records (the file expects {expected})")
    print(f"UPS Zapier mentions left once the edits apply: {mentions} (beside webhooks; post expects the same)")
    for line in diffs:
        print(line)
    with open(args.baseline, 'w', encoding='utf-8') as f:
        json.dump(baseline, f, ensure_ascii=False, indent=2)
    print(f"\n{rows_ok}/{len(baseline['rows'])} rows will be written as the runbook expects; "
          f"upstream: {'every count as the file expects' if not diffs else str(len(diffs)) + ' difference(s), not a stop (see the runbook)'}; "
          f"baseline saved to {os.path.abspath(args.baseline)}")
    return 1 if bad or status != 200 else 0


def post(args):
    edits = Edits(args.edits)
    with open(args.baseline, encoding='utf-8') as f:
        baseline = json.load(f)
    bad = 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        base = baseline['rows'].get(slug, {})
        mismatched = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        kept_time = row.get('updated_at') == base.get('updated_at')
        text = row_text(row)
        found = [m for m in ROW_MARKERS.get(slug, []) if m in text]
        lacking = [n for n in ROW_NEW.get(slug, []) if n not in text]
        ok = status == 200 and not mismatched and kept_time and not found and not lacking
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {slug:52s} http={status} id={row.get('id')} equals_entry={'yes' if not mismatched else 'NO: ' + ','.join(mismatched)} "
              f"updated_at={'kept' if kept_time else 'CHANGED ' + str(row.get('updated_at'))} markers={','.join(found) or '-'} new={'yes' if not lacking else 'NO'}")

    status, index = fetch_index()
    records = {r['slug']: r for r in upstream_of(index)}
    print(f"\nUPS GET /api/templates http={status}: {len(index)} templates, {len(records)} from upstream (pre: {baseline['upstream']['records']})")
    bad += status != 200 or len(records) != baseline['upstream']['records']
    left = {slug: n for slug, r in records.items()
            if (n := sum(len(rule['regex'].findall(text)) for rule in edits.rules for _, text in Edits.strings(r, TEXT_COLUMNS)))}
    bad += bool(left)
    print(f"{'OK ' if not left else 'BAD'} the Zapier phrase: {sum(left.values())} left" + ''.join(f"\n      {slug}: {n}" for slug, n in left.items()))
    for key, edit in edits.edits.items():
        texts = [t for _, t in Edits.strings(records.get(edit['slug'], {}), TEXT_COLUMNS)]
        finds = sum(t.count(edit['find']) for t in texts)
        replaced = sum(t.count(edit['replace']) for t in texts)
        ok = edit['slug'] in records and finds == 0 and replaced >= int(edit.get('expected', 1))
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {key:14s} {edit['slug']:52s} find={finds} replace={replaced}")
    for key, change in edits.structure.items():
        structure = records.get(change['slug'], {}).get('structure')
        structure = structure if isinstance(structure, dict) else {}
        if 'property' in change:
            target = next((p for p in structure.get('properties') or [] if isinstance(p, dict) and p.get('id') == change['property']), {})
        else:
            target = structure
        missing = [k for k, v in change['set'].items() if target.get(k) != v]
        bad += bool(missing)
        print(f"{'OK ' if not missing else 'BAD'} {key:14s} {change['slug']:52s} {'set' if not missing else 'NOT SET: ' + ','.join(missing)}")
    hits = {slug: found for slug, r in records.items() if (found := edits.residuals(r))}
    bad += bool(hits)
    print(f"{'OK ' if not hits else 'BAD'} residual readings: {sum(len(v) for v in hits.values())} record-pattern pairs over the file's allowance")
    for slug, found in hits.items():
        for pattern, (n, allowed, excerpt) in found.items():
            print(f"      {slug} {pattern}: {n} (allowed {allowed}): {excerpt[:160]}")
    mentions = sum(Edits.zapier_mentions(r) for r in records.values())
    expected = baseline['upstream']['zapier_mentions_after_edits']
    bad += mentions != expected
    print(f"{'OK ' if mentions == expected else 'BAD'} Zapier mentions left: {mentions} (pre: {expected})")
    print(f"\n{'all rows and records as expected' if not bad else str(bad) + ' line(s) need a look'}")
    return 1 if bad else 0


def html(args):
    slugs = [e['slug'] for e in entries(args.file)] + CONTENT_ONLY
    pages = {'/templates', '/features/payment-forms'}
    content_dir = os.path.join(args.checkout, 'client/data/templates/content')
    for name in sorted(os.listdir(content_dir)):
        if not name.endswith('.json'):
            continue
        with open(os.path.join(content_dir, name), encoding='utf-8') as f:
            content = json.load(f)
        record = content.get('template') or content.get('fallback') or {}
        related = record.get('related_templates') or []
        slug = name[:-5]
        if slug in slugs or any(s in related for s in slugs):
            pages.add(f'/templates/{slug}')
    rule = re.compile(r'\bwebhooks? (?:or|and) Zapier integration\b')
    bad = 0
    for path in sorted(pages):
        status, body = get(path)
        key = path if path.startswith('/features/') else path.rsplit('/', 1)[-1]
        text = searchable(body)
        found = [m for m in PAGE_GONE.get(key, []) if m in text] + [m.group(0) for m in rule.finditer(text)][:1]
        lacking = [n for n in PAGE_NEW.get(key, []) if n not in text]
        lacking += [] if f'{BASE}{path}' in body else ['the page itself']
        ok = status == 200 and not found and not lacking
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {path:70s} http={status} markers={' | '.join(found) or '-'}"
              + (f" new=NO: {' | '.join(lacking)}" if lacking else (' new=yes' if key in PAGE_NEW else '')))
    status, body = get('/_templates/thumbs')
    try:
        thumbs = json.loads(body).get('thumbs') or {}
    except (ValueError, AttributeError):
        thumbs = {}
    absent = [s for s in THUMBS_KEPT if s not in thumbs]
    ok = status == 200 and len(thumbs) == args.thumbs and not absent
    bad += not ok
    print(f"{'OK ' if ok else 'BAD'} /_templates/thumbs http={status}: {len(thumbs)} card images (expected {args.thumbs})"
          + (f"; absent: {', '.join(absent)}" if absent else ''))
    print(f"\n{len(pages)} pages and the card images, {bad} line(s) with a claim line, a missing change or an error")
    return 1 if bad else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('mode', choices=['pre', 'post', 'html'])
    parser.add_argument('--file', required=True, help='content-refresh-2026-11-16.json from the shipped commit')
    parser.add_argument('--edits', help='upstream-claim-edits.json from the shipped commit (pre and post)')
    parser.add_argument('--checkout', default='.', help='repository root, for html mode')
    parser.add_argument('--baseline', default='d6-baseline.json', help='written by pre, read by post (default: in the current directory)')
    parser.add_argument('--thumbs', type=int, default=179, help='card images the gallery should list (html mode; default 179)')
    args = parser.parse_args()
    if args.mode in ('pre', 'post') and not args.edits:
        parser.error('--edits is required for pre and post')
    sys.exit({'pre': pre, 'post': post, 'html': html}[args.mode](args))
