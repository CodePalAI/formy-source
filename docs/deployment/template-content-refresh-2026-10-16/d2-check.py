#!/usr/bin/env python3
"""Read-only check of the D2 template content refresh against production's public API.
Runbook: docs/deployment/template-content-refresh-2026-10-16.md. Run it from a scratch directory
outside the checkout: pre saves d2-baseline.json there, and post reads it back.

  python3 d2-check.py pre  --file <checkout>/api/resources/data/forms/templates/content-refresh-2026-10-16.json \
                           --previous <checkout>/api/resources/data/forms/templates/content-hotfix-2026-10-14.json
  python3 d2-check.py post --file <same file>
  python3 d2-check.py html --file <same file> --checkout <checkout>

pre  : before the ship. Every row should be HTTP 200, creator null, created_at == updated_at
       (the command's guard) and differ from its entry. With --previous it also reports whether
       the row still holds that file's entry, as it should once D1 has run. Saves the baseline
       (--baseline).
post : after the ship. A row the API serves from the database should equal its entry in every
       column the entry carries, keep the columns it does not carry and keep updated_at (both
       against the baseline), and carry no retired phrase. A slug the API serves from its owned
       content file (provenance.origin "formy") hides its row: check the deploy log for it instead.
html : the gallery, the template pages and the pages that list one of them as related, for the
       retired phrases in the served HTML, __NUXT_DATA__ included. Before the ship the rental page
       shows four: its payload carries the row's old description and the content file's old FAQ.
       The gallery and hubs are cached for up to an hour (swr 3600); template pages are not cached.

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
# Unambiguous on these pages: no page and no content file carries them.
MARKERS = ['מחייב משפטית', 'מד אוץ']
# The rental page's __NUXT_DATA__ carries copy that the page override hides from the markup: the row's
# description, which D2 replaces (the first sentence), and the content file's old Hebrew FAQ, which the
# rental content-file commit replaces (the other three). No other page carries them, and only the
# first is left in the content file, in its fallback layer, which the page uses only when the API
# fails. Before the ship the rental page shows each of them once, after it none.
HTML_MARKERS = MARKERS + [
    'בתבנית אפשר ליצור הסכם הארכה',
    'גם כשאין חובה פורמלית',
    'בתבנית אפשר להפיק הסכם הארכה',
    'עותק מתועד עם חותמת זמן לכל צד',
]
# Rows only. D1's retired phrases; the old National Insurance name, which migration 2026_10_14_120000
# took out of the house rows; and what the rental page dropped after D1 was cut. The rental content
# file's fallback layer still carries the two 2026 phrases, so the HTML scan leaves those out.
ROW_MARKERS = MARKERS + [
    'טופס 101 מקוון',
    'המוסד לביטוח לאומי',
    'מעודכנת ל-2026',
    'מעודכן ל-2026',
    'גם כשאין חובה פורמלית',
    'בתבנית אפשר ליצור הסכם הארכה',
]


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
    return [m for m in ROW_MARKERS if m in text]


def owned(row):
    return (row.get('provenance') or {}).get('origin') == 'formy'


def entries(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)['templates']


def pre(args):
    previous = {e['slug']: e['columns'] for e in entries(args.previous)} if args.previous else {}
    baseline, bad = {}, 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        differs = [c for c in entry['columns'] if canon(row.get(c)) != canon(entry['columns'][c])]
        unedited = row.get('created_at') is not None and row.get('created_at') == row.get('updated_at')
        ok = status == 200 and row.get('creator_id') is None and unedited and differs and not owned(row)
        bad += not ok
        baseline[slug] = {
            'id': row.get('id'), 'created_at': row.get('created_at'), 'updated_at': row.get('updated_at'),
            'digests': {c: digest(row.get(c)) for c in COLUMNS},
        }
        held = ''
        if slug in previous:
            stale = [c for c in previous[slug] if canon(row.get(c)) != canon(previous[slug][c])]
            held = f" holds_previous={'yes' if not stale else 'NO: ' + ','.join(stale)}"
        print(f"{'OK ' if ok else 'BAD'} {slug:44s} http={status} id={row.get('id')} creator={row.get('creator_id')} "
              f"owned={owned(row)} unedited={unedited} will_change={','.join(differs) or '-'}{held} markers={','.join(markers_in(slug, row)) or '-'}")
    with open(args.baseline, 'w', encoding='utf-8') as f:
        json.dump(baseline, f, ensure_ascii=False, indent=2)
    print(f"\n{len(baseline) - bad}/{len(baseline)} rows will be written; baseline saved to {os.path.abspath(args.baseline)}")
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
        mismatched = [c for c in entry['columns'] if canon(row.get(c)) != canon(entry['columns'][c])]
        moved = [c for c in COLUMNS if c not in entry['columns'] and digest(row.get(c)) != base.get('digests', {}).get(c)]
        kept_time = row.get('updated_at') == base.get('updated_at')
        ok = status == 200 and not mismatched and not moved and kept_time and not found
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {slug:44s} http={status} id={row.get('id')} equals_entry={'yes' if not mismatched else 'NO: ' + ','.join(mismatched)} "
              f"other_columns={'kept' if not moved else 'CHANGED: ' + ','.join(moved)} updated_at={'kept' if kept_time else 'CHANGED ' + str(row.get('updated_at'))} "
              f"markers={','.join(found) or '-'}")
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
        found = {m: body.count(m) for m in HTML_MARKERS if m in body}
        bad += bool(found) or status != 200
        print(f"{'OK ' if not found and status == 200 else 'BAD'} {path:60s} http={status} markers={found or '-'}")
    print(f"\n{len(pages)} pages, {bad} with a retired phrase or an error")
    return 1 if bad else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('mode', choices=['pre', 'post', 'html'])
    parser.add_argument('--file', required=True, help='content-refresh-2026-10-16.json from the shipped commit')
    parser.add_argument('--previous', help='content-hotfix-2026-10-14.json, for pre: report whether each row still holds its entry')
    parser.add_argument('--checkout', default='.', help='repository root, for html mode')
    parser.add_argument('--baseline', default='d2-baseline.json', help='written by pre, read by post (default: in the current directory)')
    args = parser.parse_args()
    sys.exit({'pre': pre, 'post': post, 'html': html}[args.mode](args))
