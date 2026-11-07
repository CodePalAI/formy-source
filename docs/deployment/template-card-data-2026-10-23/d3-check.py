#!/usr/bin/env python3
"""Read-only check of the template card-data fix (D3) against production.
Runbook: docs/deployment/template-card-data-2026-10-23.md. Run it from a scratch directory outside
the checkout: pre saves d3-baseline.json there, and post reads it back.

  python3 d3-check.py pre
  python3 d3-check.py post
  python3 d3-check.py html

pre  : before the ship. Both slugs come from the upstream catalog (no provenance), and their API
       records and page payloads still ask for card data. Saves what the pages are known by (title,
       meta description, canonical, H1, FAQ questions, breadcrumbs, sitemap entry, list position,
       types and industries); a slug with any of them missing is BAD and is not a usable baseline.
post : after the ship. The API serves each slug from its Formy-owned file, once in the list and on
       its own, and no field asks for a card number, expiry, CVV or PIN, or shows a 4580... example.
       The page keeps its title, description, canonical, H1, breadcrumbs and the baseline's FAQ
       questions, and gains the new ones; the slug keeps its list position, types and industries
       and stays in the sitemap with a newer lastmod; the page payload has none of the old fields.
html : the gallery, the hubs and the template pages that list either template still link to it.
       The gallery and hubs are cached for up to an hour (swr 3600); template pages are not cached.

The prose on both pages names the CVV, the PIN and the card number on purpose (why a form must not
ask for them), so the page checks look at the form's fields only: the API record, and the exact
field labels and placeholders the old forms had in the page payload (__NUXT_DATA__).

Sequential GETs, about one request per 1.3 s. Writes nothing but the baseline file.
"""
import argparse
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

BASE = 'https://formy.co.il'
SLUGS = ['bill-payment-authorization-form-template', 'atm-card-activation-form-template']
# A field label or placeholder that asks for card data, as the old forms and upstream did.
CARD_FIELD = re.compile(r'card\s*(?:number|no\b)|\bcvv|\bcvc|\bPIN\b|expir|מספר\s+(?:ה)?כרטיס(?![\u05D0-\u05EA])|'
                        r'קוד\s+(?:ה)?אבטחה|קוד\s+(?:ה)?סודי|תוקף\s+(?:ה)?כרטיס|תאריך\s+תפוגה|\d{13,19}', re.I)
# The old forms' exact field labels and placeholders, as JSON strings in the page payload.
OLD_PAYLOAD_STRINGS = [
    'מספר כרטיס', 'קוד אבטחה (CVV)', 'תוקף הכרטיס', 'קוד סודי (PIN)', 'תאריך תפוגה', 'קוד הפעלה',
    'למשל: 4580123412341234', 'הזינו את מספר הכרטיס', 'הזינו את הקוד הסודי', 'הזינו את קוד האבטחה',
    'Card Number', 'CVV', 'PIN',
]
# Pages that link to the templates: their hubs, and the templates that list them as related.
# The rental agreement lists the bill payment form only in its content file's fallback layer; its
# page override's list is the live one, so it does not link it.
LINKING_PAGES = {
    'bill-payment-authorization-form-template': [
        '/templates/industries/banking_forms', '/templates/industries/business_forms',
        '/templates/industries/insurance_forms', '/templates/industries/real_estate_forms',
        '/templates/types/payment_forms', '/templates/types/authorization_forms',
        '/templates/building-committee-receipt-template', '/templates/mobile-banking-enrollment-form-template',
        '/templates/joint-account-opening-form-template',
    ],
    'atm-card-activation-form-template': [
        '/templates/industries/banking_forms', '/templates/industries/business_forms',
        '/templates/industries/customer_service_forms', '/templates/types/application_forms',
    ],
}
# The FAQ after the ship: the five questions each page had, plus the new ones.
FAQ_AFTER = {'bill-payment-authorization-form-template': 8, 'atm-card-activation-form-template': 7}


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


def record_fields(record):
    structure = parsed(record.get('structure')) or {}
    return [f for f in structure.get('properties') or [] if isinstance(f, dict)]


def card_fields(record):
    found = []
    for field in record_fields(record):
        if str(field.get('type', '')).startswith('nf-'):
            continue
        for key in ('name', 'placeholder'):
            value = field.get(key)
            if isinstance(value, str) and CARD_FIELD.search(value):
                found.append(value)
    return found


def origin(record):
    return (record.get('provenance') or {}).get('origin') or 'upstream'


def fetch_api(slug):
    status, body = get(f'/api/templates/{slug}')
    try:
        record = json.loads(body)
    except ValueError:
        record = {}
    if isinstance(record, dict) and isinstance(record.get('data'), dict):
        record = record['data']
    return status, record if isinstance(record, dict) else {}


def fetch_list():
    status, body = get('/api/templates')
    try:
        items = json.loads(body)
    except ValueError:
        items = []
    return status, [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []


def text(value):
    return htmllib.unescape(re.sub(r'<[^>]+>', '', value or '')).strip()


def page_facts(slug):
    status, body = get(f'/templates/{slug}')
    meta = lambda name: (re.search(r'<meta[^>]+name="%s"[^>]+content="([^"]*)"' % name, body) or [None, None])[1]
    ld = []
    for block in re.findall(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', body, re.S):
        try:
            node = json.loads(block)
        except ValueError:
            continue
        ld.extend(node.get('@graph', [node]) if isinstance(node, dict) else node)
    faq = next((n for n in ld if isinstance(n, dict) and n.get('@type') == 'FAQPage'), {})
    crumbs = next((n for n in ld if isinstance(n, dict) and n.get('@type') == 'BreadcrumbList'), {})
    payload = (re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', body, re.S) or [None, ''])[1]
    return {
        'status': status,
        'title': text((re.search(r'<title>(.*?)</title>', body, re.S) or [None, ''])[1]),
        'description': htmllib.unescape(meta('description') or ''),
        'robots': meta('robots'),
        'canonical': (re.search(r'<link[^>]+rel="canonical"[^>]+href="([^"]*)"', body) or [None, None])[1],
        'h1': [text(h) for h in re.findall(r'<h1[^>]*>(.*?)</h1>', body, re.S)],
        'faq': [q.get('name') for q in faq.get('mainEntity') or []],
        'breadcrumbs': [i.get('name') for i in crumbs.get('itemListElement') or []],
        'og_image': htmllib.unescape((re.search(r'<meta[^>]+property="og:image"[^>]+content="([^"]*)"', body) or [None, ''])[1]),
        'old_fields_in_payload': [s for s in OLD_PAYLOAD_STRINGS if json.dumps(s, ensure_ascii=False) in payload],
        'has_4580': '4580' in body,
    }


def sitemap_entry(slug, sitemap):
    match = re.search(r'<url>\s*<loc>%s/templates/%s</loc>\s*<lastmod>([^<]*)</lastmod>' % (re.escape(BASE), re.escape(slug)), sitemap)
    return match.group(1) if match else None


def taxonomy(record):
    return {key: sorted(record.get(key) or []) for key in ('types', 'industries')}


def pre(args):
    _, sitemap = get('/sitemap.xml')
    _, listed = fetch_list()
    slugs = [i.get('slug') for i in listed]
    baseline, bad = {}, 0
    for slug in SLUGS:
        status, record = fetch_api(slug)
        page = page_facts(slug)
        fields = card_fields(record)
        entry = {'page': page, 'sitemap_lastmod': sitemap_entry(slug, sitemap),
                 'list_index': slugs.index(slug) if slug in slugs else None, 'list_count': slugs.count(slug),
                 'api_id': record.get('id'), 'taxonomy': taxonomy(record)}
        missing = [name for name, value in [
            ('title', page['title']), ('description', page['description']), ('canonical', page['canonical']),
            ('h1', page['h1']), ('faq', page['faq']), ('breadcrumbs', page['breadcrumbs']),
            ('sitemap', entry['sitemap_lastmod']), ('types', entry['taxonomy']['types']),
            ('industries', entry['taxonomy']['industries']),
        ] if not value]
        ok = status == 200 and origin(record) == 'upstream' and page['status'] == 200 and entry['list_count'] == 1 and not missing
        bad += not ok
        baseline[slug] = entry
        print(f"{'OK ' if ok else 'BAD'} {slug:42s} api={status} served_from={origin(record)} id={record.get('id')} "
              f"card_fields={','.join(fields) or '-'} list_index={entry['list_index']} listed={entry['list_count']}x "
              f"sitemap={entry['sitemap_lastmod']}")
        print(f"    page={page['status']} title={page['title']!r} h1={page['h1']} faq={len(page['faq'])} "
              f"old_fields_in_payload={','.join(page['old_fields_in_payload']) or '-'} 4580={page['has_4580']}")
        if missing:
            print(f"    missing from the baseline: {', '.join(missing)}")
    with open(args.baseline, 'w', encoding='utf-8') as f:
        json.dump(baseline, f, ensure_ascii=False, indent=2)
    print(f"\n{len(SLUGS) - bad}/{len(SLUGS)} as expected before the ship; baseline saved to {os.path.abspath(args.baseline)}")
    return 1 if bad else 0


def post(args):
    with open(args.baseline, encoding='utf-8') as f:
        baseline = json.load(f)
    # Without the bundle the API reads no owned file and serves the upstream records again.
    _, health = get('/api/healthcheck')
    bundle = (parsed(health) or {}).get('template_content') if isinstance(parsed(health), dict) else None
    print(f"{'OK ' if bundle == 'bundled' else 'BAD'} /api/healthcheck template_content={bundle}")
    _, sitemap = get('/sitemap.xml')
    _, listed = fetch_list()
    bad = 0
    for slug in SLUGS:
        base = baseline.get(slug, {})
        status, record = fetch_api(slug)
        problems = []
        if status != 200:
            problems.append(f'api http {status}')
        provenance = record.get('provenance') or {}
        if provenance.get('origin') != 'formy' or provenance.get('replaced') != 'upstream_proxy':
            problems.append(f'api served from {origin(record)}')
        if card_fields(record):
            problems.append('api card fields: ' + ','.join(card_fields(record)))
        if '4580' in json.dumps(record, ensure_ascii=False):
            problems.append('api 4580')
        # Every entry with the slug: an upstream duplicate beside the owned one must not hide.
        entries = [(i, item) for i, item in enumerate(listed) if item.get('slug') == slug]
        index = entries[0][0] if entries else None
        if len(entries) != 1:
            problems.append(f'listed {len(entries)} times in /api/templates')
        for _, item in entries:
            if origin(item) != 'formy':
                problems.append(f'list entry from {origin(item)}')
            if card_fields(item):
                problems.append('list entry card fields: ' + ','.join(card_fields(item)))
        if index != base.get('list_index'):
            problems.append(f"list position moved: {base.get('list_index')} -> {index}")
        if taxonomy(record) != base.get('taxonomy'):
            problems.append(f"taxonomy changed: {base.get('taxonomy')} -> {taxonomy(record)}")
        page = page_facts(slug)
        before = base.get('page', {})
        for key in ('title', 'description', 'canonical', 'h1', 'breadcrumbs'):
            if page[key] != before.get(key):
                problems.append(f'{key} changed: {before.get(key)!r} -> {page[key]!r}')
        if page['status'] != 200 or (page['robots'] or '').find('noindex') >= 0:
            problems.append(f"page http {page['status']} robots {page['robots']}")
        lost = [q for q in before.get('faq', []) if q not in page['faq']]
        if lost:
            problems.append('FAQ lost: ' + ' | '.join(lost))
        if len(page['faq']) < FAQ_AFTER[slug]:
            problems.append(f"FAQ has {len(page['faq'])} questions, expected {FAQ_AFTER[slug]}")
        if page['old_fields_in_payload']:
            problems.append('payload old fields: ' + ','.join(page['old_fields_in_payload']))
        if page['has_4580']:
            problems.append('page 4580')
        lastmod = sitemap_entry(slug, sitemap)
        if not lastmod:
            problems.append('missing from sitemap.xml')
        elif lastmod <= (base.get('sitemap_lastmod') or ''):
            problems.append(f"sitemap lastmod did not move: {lastmod} (the gallery and sitemap may still be cached)")
        bad += bool(problems)
        print(f"{'OK ' if not problems else 'BAD'} {slug:42s} api={status} served_from={origin(record)} id={record.get('id')} "
              f"fields={len(record_fields(record))} faq={len(before.get('faq', []))}->{len(page['faq'])} "
              f"list_index={base.get('list_index')}->{index} sitemap={base.get('sitemap_lastmod')}->{lastmod}")
        print(f"    og:image {before.get('og_image', '')[:60]}... -> {page['og_image']}")
        for problem in problems:
            print(f'    {problem}')
    bad += bundle != 'bundled'
    print(f"\n{'all as expected' if not bad else str(bad) + ' check(s) need a look'}")
    return 1 if bad else 0


def html(args):
    bad, pages = 0, {}
    for slug, paths in LINKING_PAGES.items():
        for path in ['/templates'] + paths:
            pages.setdefault(path, []).append(slug)
    for path, slugs in sorted(pages.items()):
        status, body = get(path)
        missing = [s for s in slugs if f'href="/templates/{s}"' not in body]
        # The gallery renders only its first cards on the server; a missing link there is not a finding.
        finding = status != 200 or (missing and path != '/templates')
        bad += bool(finding)
        print(f"{'BAD' if finding else 'OK '} {path:60s} http={status} links={','.join(s.split('-form-template')[0] for s in slugs if s not in missing) or '-'}"
              f"{' missing=' + ','.join(missing) if missing else ''}")
    print(f"\n{len(pages)} pages, {bad} with an error or a lost link")
    return 1 if bad else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('mode', choices=['pre', 'post', 'html'])
    parser.add_argument('--baseline', default='d3-baseline.json', help='written by pre, read by post (default: in the current directory)')
    args = parser.parse_args()
    sys.exit({'pre': pre, 'post': post, 'html': html}[args.mode](args))
