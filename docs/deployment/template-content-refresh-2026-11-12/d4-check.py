#!/usr/bin/env python3
"""Read-only check of the 2026-11-12 template content refresh (D4) against production's public API.
Runbook: docs/deployment/template-content-refresh-2026-11-12.md. Run it from a scratch directory
outside the checkout: pre saves d4-baseline.json there, and post reads it back.

  python3 d4-check.py pre  --file <checkout>/api/resources/data/forms/templates/content-refresh-2026-11-12.json
  python3 d4-check.py post --file <same file>
  python3 d4-check.py html --file <same file> --checkout <checkout>

pre  : before the ship. Every row should be HTTP 200, creator null, created_at == updated_at
       (the command's guard), differ from its entry in exactly the columns the runbook's table
       lists, and still hold what it held when the file was cut (as_read: the column digests of
       the rows read on 2026-11-12). Saves the baseline (--baseline).
post : after the ship. A row the API serves from the database should equal its entry in every
       column, keep updated_at (against the baseline) and carry no retired phrase. A slug the API
       serves from its owned content file (provenance.origin "formy") hides its row: check the
       deploy log for it instead.
html : the gallery, the eleven template pages and the pages that list one of them as related, for
       the retired phrases in the served HTML, __NUXT_DATA__ included. A page's own phrases count
       only on that page: "לביטוח לאומי" is also in the official name, "המוסד לביטוח לאומי", which
       form-250's, form-501's and form-101's pages use. The gallery and hubs are cached for up to an
       hour (swr 3600); template pages are not cached.

Sequential GETs, about one request per 1.3 s. Writes nothing but the baseline file.
"""
import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

BASE = 'https://formy.co.il'
COLUMNS = ['name', 'short_description', 'description', 'questions', 'structure']
# D1's retired phrases. No page and no content file carries the first two.
MARKERS = ['מחייב משפטית', 'מד אוץ']
# Rows only: the form-101 page still lists "טופס 101 מקוון" among its search phrases and its
# JSON-LD alternate names.
ROW_MARKERS = MARKERS + ['טופס 101 מקוון']
# What each page dropped and its row still said: form-250's treatment paid "on National Insurance's
# account"; the letters' stamp, which neither template's signature field sets; the letters "for
# National Insurance"; the termination letter's old date field and reason help; the confirmation
# letter's "signature and stamp" field.
PAGE_MARKERS = {
    'form-250': ['על חשבון הביטוח הלאומי'],
    'termination-letter-template': ['להוסיף חותמת', 'לביטוח לאומי', 'תאריך המכתב', 'אין חובה חוקית לפרט'],
    'employment-confirmation-letter-template': ['להוסיף חותמת', 'לביטוח לאומי', 'חתימה וחותמת מורשה החתימה'],
}
# The columns D4 writes in each row (the runbook's table).
EXPECTED_CHANGES = {
    'termination-letter-template': ['short_description', 'description', 'questions', 'structure'],
    'employment-confirmation-letter-template': ['short_description', 'description', 'questions', 'structure'],
    'form-250': ['short_description', 'description', 'questions', 'structure'],
    'form-501': COLUMNS,
    'form-101': ['description', 'questions', 'structure'],
    'form-116': ['short_description', 'description', 'questions', 'structure'],
    'form-119': ['short_description', 'description', 'questions', 'structure'],
    'form-135': ['name', 'description', 'questions'],
    'form-1345': COLUMNS,
    'form-1346': COLUMNS,
    'form-5329': COLUMNS,
}
# sha256(canonical JSON)[:16] of each column as GET /api/templates/<slug> served it on 2026-11-12,
# 17:03 IST, when the file was cut. The Pest test pins the same digests.
AS_READ = {
    'termination-letter-template': {'name': '7c93a9e0131c049c', 'short_description': 'c62c3c76a1d198aa', 'description': '24d88d0827be3e74', 'questions': '26766baf857a5ed9', 'structure': '34c8d459ed6ebc5c'},
    'employment-confirmation-letter-template': {'name': '03c1f7a7e678bcc9', 'short_description': 'c0afa4be1dc23968', 'description': '52ce26675f1f08cc', 'questions': 'be91a9281c124271', 'structure': '5c614b48b27cb8a5'},
    'form-250': {'name': '187a783caf5abc71', 'short_description': '406bb8e26d265b5d', 'description': 'fffa830074f4f72c', 'questions': '4f53cda18c2baa0c', 'structure': '0f4ad6f0d7b6ec3c'},
    'form-501': {'name': 'd0ceb6e5a306e80e', 'short_description': '17acadf5717ac8c7', 'description': '8d72c8ec26020327', 'questions': '65f5f810fb636de9', 'structure': 'ab7543edb9baa052'},
    'form-101': {'name': '46042a69f73d7827', 'short_description': '64dad4503e3a8a17', 'description': '7c86288712746356', 'questions': 'dfba1b834240b893', 'structure': '3339c15488dd70f9'},
    'form-116': {'name': 'bf0e2d765962c716', 'short_description': '7a7e9d83c50cd9bc', 'description': '370f7050347064b9', 'questions': 'a50b766e4b9b2c04', 'structure': '8ca3d82a22f6faa0'},
    'form-119': {'name': '9ae31b22d51882bd', 'short_description': '9ad4a36396f2479f', 'description': 'a14a1d1c5e0ed014', 'questions': '4336ff154fa48b78', 'structure': '9603addbed30b342'},
    'form-135': {'name': '20fc28df181b7e98', 'short_description': 'a5e7ec43213ee0ad', 'description': 'a661732708147b01', 'questions': 'b566e53b4e446d1e', 'structure': '4ef7f753e8f0411e'},
    'form-1345': {'name': '2ac8af8fd736b0f2', 'short_description': '306bc9df5172cb50', 'description': '6aac9b61ffc1cb31', 'questions': '4f53cda18c2baa0c', 'structure': '311c6e84b3adb375'},
    'form-1346': {'name': '5222abc93de85d08', 'short_description': '8bf13d3c85ea29ae', 'description': '47b5f893e548cc50', 'questions': '4f53cda18c2baa0c', 'structure': 'bc119dd8d8c86e87'},
    'form-5329': {'name': '6b3f8d98d6840cf2', 'short_description': 'a25e4e59e8a24f87', 'description': '8c156c1c10faacd5', 'questions': '4f53cda18c2baa0c', 'structure': 'e7efb2ab738f7b1c'},
}


def get(path):
    req = urllib.request.Request(BASE + path, headers={'User-Agent': 'formy-drift-readonly/1.0', 'Accept': 'application/json, text/html'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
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


def fetch_row(slug):
    status, body = get(f'/api/templates/{slug}')
    try:
        row = json.loads(body)
    except ValueError:
        row = {}
    if isinstance(row, dict) and isinstance(row.get('data'), dict):
        row = row['data']
    row = row if isinstance(row, dict) else {}
    for col in ('questions', 'structure'):
        row[col] = parsed(row.get(col))
    return status, row


def markers_in(slug, row):
    text = canon({c: row.get(c) for c in COLUMNS})
    return [m for m in ROW_MARKERS + PAGE_MARKERS.get(slug, []) if m in text]


def owned(row):
    return (row.get('provenance') or {}).get('origin') == 'formy'


def entries(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)['templates']


def pre(args):
    baseline, bad = {}, 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        differs = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        unedited = row.get('created_at') is not None and row.get('created_at') == row.get('updated_at')
        moved = [c for c in COLUMNS if digest(row.get(c)) != AS_READ.get(slug, {}).get(c)]
        ok = (status == 200 and row.get('creator_id') is None and unedited and not owned(row)
              and differs == EXPECTED_CHANGES.get(slug) and not moved)
        bad += not ok
        baseline[slug] = {
            'id': row.get('id'), 'created_at': row.get('created_at'), 'updated_at': row.get('updated_at'),
            'digests': {c: digest(row.get(c)) for c in COLUMNS},
        }
        print(f"{'OK ' if ok else 'BAD'} {slug:44s} http={status} id={row.get('id')} creator={row.get('creator_id')} "
              f"owned={owned(row)} unedited={unedited} will_change={','.join(differs) or '-'} "
              f"as_read_2026_11_12={'yes' if not moved else 'NO: ' + ','.join(moved)} markers={','.join(markers_in(slug, row)) or '-'}")
    with open(args.baseline, 'w', encoding='utf-8') as f:
        json.dump(baseline, f, ensure_ascii=False, indent=2)
    print(f"\n{len(baseline) - bad}/{len(baseline)} rows will be written as the runbook expects; baseline saved to {os.path.abspath(args.baseline)}")
    return 1 if bad else 0


def post(args):
    with open(args.baseline, encoding='utf-8') as f:
        baseline = json.load(f)
    bad = 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        found = markers_in(slug, row)
        if owned(row):
            ok = status == 200 and not found
            print(f"{'OK ' if ok else 'BAD'} {slug:44s} served from its owned file: confirm 'update {slug}' in the deploy log; markers={','.join(found) or '-'}")
            bad += not ok
            continue
        base = baseline.get(slug, {})
        mismatched = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        kept_time = row.get('updated_at') == base.get('updated_at')
        ok = status == 200 and not mismatched and kept_time and not found
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {slug:44s} http={status} id={row.get('id')} equals_entry={'yes' if not mismatched else 'NO: ' + ','.join(mismatched)} "
              f"updated_at={'kept' if kept_time else 'CHANGED ' + str(row.get('updated_at'))} markers={','.join(found) or '-'}")
    print(f"\n{'all rows as expected' if not bad else str(bad) + ' row(s) need a look'}")
    return 1 if bad else 0


def html(args):
    slugs = [e['slug'] for e in entries(args.file)]
    pages = {'/templates'}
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
    bad = 0
    for path in sorted(pages):
        status, body = get(path)
        own = PAGE_MARKERS.get(path.rsplit('/', 1)[-1], [])
        found = {m: body.count(m) for m in MARKERS + own if m in body}
        bad += bool(found) or status != 200
        print(f"{'OK ' if not found and status == 200 else 'BAD'} {path:60s} http={status} markers={found or '-'}")
    print(f"\n{len(pages)} pages, {bad} with a retired phrase or an error")
    return 1 if bad else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('mode', choices=['pre', 'post', 'html'])
    parser.add_argument('--file', required=True, help='content-refresh-2026-11-12.json from the shipped commit')
    parser.add_argument('--checkout', default='.', help='repository root, for html mode')
    parser.add_argument('--baseline', default='d4-baseline.json', help='written by pre, read by post (default: in the current directory)')
    args = parser.parse_args()
    sys.exit({'pre': pre, 'post': post, 'html': html}[args.mode](args))
