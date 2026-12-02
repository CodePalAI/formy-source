#!/usr/bin/env python3
"""Read-only check of the 2026-11-15 template content refresh (D5) against production's public API.
Runbook: docs/deployment/template-content-refresh-2026-11-15.md. Run it from a scratch directory
outside the checkout: pre saves d5-baseline.json there, and post reads it back.

  python3 d5-check.py pre  --file <checkout>/api/resources/data/forms/templates/content-refresh-2026-11-15.json
  python3 d5-check.py post --file <same file>
  python3 d5-check.py html --file <same file> --checkout <checkout>

pre  : before the ship. Every row should be HTTP 200, a database row (not served from an owned
       content file or from the upstream catalog), creator null, created_at == updated_at (the
       command's guard), differ from its entry in exactly the columns the runbook's table lists,
       and still hold what it held when the file was cut (as_read: the column digests of the rows
       read on 2026-11-15). markers counts the claim lines each row still holds. The five templates
       whose forms stop offering "save and continue later" follow, with the save_for_later the API
       serves today. Saves the baseline (--baseline).
post : after the ship. A row the API serves from the database should equal its entry in every
       column, keep updated_at (against the baseline) and carry no claim line. The three owned
       templates and health-declaration should serve save_for_later false. purchase-order is
       upstream: the API still serves upstream's structure, and only its page and "use this
       template" put the Hebrew layer's false over it, which this script cannot see.
html : the gallery, the 28 template pages and the pages that list one of them as related, for the
       claim lines in the served HTML, __NUXT_DATA__ included. A page's own lines count only on
       that page: "webhook or Zapier integration" is also in upstream rows this refresh can't write.
       The gallery and hubs are cached for up to an hour (swr 3600); template pages are not cached.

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
# D1's retired phrases. No page and no content file carries them.
MARKERS = ['מחייב משפטית', 'מד אוץ']
# A line of each claim row as production served it on 2026-11-15: an upload or photo offered with no
# plan named, Formy's Zapier app, the petition's alerts to a team, the pest control report "sent
# automatically" to the customer, the hedge on Free's field limit, the maintenance agreement's hedge
# on signing ("ובהתאם למסלול הנוכחי", stored with a link inside it). The subcontractor agreement's
# summary offers uploads with no plan named, and its row also relays the Ministry of Labor's pages,
# which its page no longer cites. The Pest test pins the same lines (B82_ROW_CLAIMS).
PAGE_MARKERS = {
    'political-petition-form-template': ['התראות לצוות', 'webhook or Zapier-style workflows'],
    'pest-control-log-form-template': ['נשלח אוטומטית למייל הלקוח', 'לצרף תמונות מהשטח, לקבל חתימת לקוח'],
    'alumni-awards-nomination-template': ['webhooks and Zapier', 'לקבל קבצים תומכים'],
    'alumni-testimonial-submission-form-template': ['webhooks and Zapier integration', 'תשובות וקבצים במקום אחד'],
    'alumni-transcript-request-form-template': ['and supporting files in one clear flow', 'אפשר להוסיף העלאת מסמך מזהה'],
    'contract-proposal-submission-form-template': ['and supporting files in one contract proposal intake form'],
    'customer-onboarding-form-template': ['business needs and documents', 'any documents you need'],
    'cybersecurity-incident-report-form-template': ['any screenshots, files, or logs', 'לקבל קבצים תומכים ולחבר'],
    'form-116': ['ומצרפים תלושים ומסמכים.', 'התלוש האחרון מכל מעסיק, האישור'],
    'form-119': ['צירוף אישור הזכאות והערות', 'צירוף אישור הזכאות ואת ההורדה'],
    'form-1345': ['וצירוף מסמכים, למשל'],
    'form-1346': ['מצרף מסמכים ומאשר'],
    'form-250': ['ומסמכים ותמונות. חלק 4'],
    'form-5329': ['המסמכים שנוגעים לו, ומאשר'],
    'hardware-or-software-purchase-request-form-template': ['webhook or Zapier integration'],
    'job-application-form-template': ['webhook or Zapier integration'],
    'maintenance-agreement-form-template': ['הנוסח המקצועי שלכם ובהתאם ל'],
    'photo-video-publication-consent-form-template': ['העתקה של התבנית במלואה עשויה לדרוש מסלול גבוה יותר'],
    'trade-in-valuation-request-form-template': ['ומצרף תמונות, כדי לקבל', 'מהנייד עם תמונות. כל בקשה'],
    'transaction-dispute-resolution-form-template': ['webhook or Zapier integration', 'לקבל קבצים תומכים ולרכז'],
    'vehicle-damage-report-form-template': ['ומצרף תמונות. הארגון מקבל', 'וצירוף תמונות מזירת האירוע ומהנזק.'],
    'vehicle-handover-form-template': ['דיגיטלי עם תמונות וחתימה', 'נשמרת עם תמונות וחתימה, אפשר להפיק PDF ולחבר'],
    'vehicle-inspection-checklist-form-template': ['לכל פריט, צירוף תמונות וחתימה', 'אפשר לצרף תמונות, להוסיף הערות'],
    'work-log-form-template': ['חתימה וצירוף תמונות מהשטח', 'לצרף תמונות ולחתום'],
    'subcontractor-agreement-form-template': ['www.gov.il', 'משרד העבודה', 'מצרף מסמכים וחותם'],
}
# The columns D5 writes in each row (the runbook's table).
EXPECTED_CHANGES = {
    'political-petition-form-template': COLUMNS,
    'pest-control-log-form-template': COLUMNS,
    'alumni-awards-nomination-template': COLUMNS,
    'alumni-testimonial-submission-form-template': COLUMNS,
    'alumni-transcript-request-form-template': COLUMNS,
    'contract-proposal-submission-form-template': COLUMNS,
    'customer-onboarding-form-template': COLUMNS,
    'cybersecurity-incident-report-form-template': COLUMNS,
    'form-116': ['description'],
    'form-119': ['description'],
    'form-1345': ['description'],
    'form-1346': ['description'],
    'form-250': ['description'],
    'form-5329': ['description'],
    'hardware-or-software-purchase-request-form-template': COLUMNS,
    'job-application-form-template': COLUMNS,
    'maintenance-agreement-form-template': ['description'],
    'photo-video-publication-consent-form-template': ['description'],
    'trade-in-valuation-request-form-template': ['short_description', 'description', 'questions'],
    'transaction-dispute-resolution-form-template': COLUMNS,
    'vehicle-damage-report-form-template': ['short_description', 'description', 'questions', 'structure'],
    'vehicle-handover-form-template': ['description', 'questions'],
    'vehicle-inspection-checklist-form-template': ['short_description', 'description', 'questions'],
    'work-log-form-template': ['short_description', 'description', 'questions', 'structure'],
    'subcontractor-agreement-form-template': ['short_description', 'description', 'questions'],
    'health-declaration-form-template': ['description', 'questions', 'structure'],
    'game-merchandise-purchase-form-template': COLUMNS,
    'work-completion-confirmation-form-template': ['short_description', 'description', 'questions', 'structure'],
}
# sha256(canonical JSON)[:16] of each column as GET /api/templates/<slug> served it on 2026-11-15:
# between 04:45 and 04:48 IST, when the file was cut, and form-1346 at 10:56, when it joined. The
# Pest test pins the same digests.
AS_READ = {
    'political-petition-form-template': {'name': '7c3826cab37c1e49', 'short_description': '846d48e0dd2fe2ba', 'description': 'fe902a806a7c9052', 'questions': '3c9597df683a203d', 'structure': '800ebf2073971426'},
    'pest-control-log-form-template': {'name': '5972034ee85f9261', 'short_description': '2be0d7859d086775', 'description': '239bcaf4645c2879', 'questions': '433fd2995b0ae841', 'structure': 'fed94bc5b9ea422b'},
    'alumni-awards-nomination-template': {'name': '288f8e3bd5045a19', 'short_description': '074bd0fd98cf60d5', 'description': '770d0b8cbae702d3', 'questions': '77d1997b10308be1', 'structure': '0ec7587c74897f0c'},
    'alumni-testimonial-submission-form-template': {'name': '4a071ab0a03935d7', 'short_description': 'a15e5a0dcd109e78', 'description': '6d2530a5016d972e', 'questions': '8c4801b3016e448c', 'structure': '0c801052e4d445a0'},
    'alumni-transcript-request-form-template': {'name': '51e8c2f00f8a4fd6', 'short_description': 'c05bbc3c0e69c2ed', 'description': 'caca347b4d3f7093', 'questions': 'bae3f688619ef01d', 'structure': '0ecbbe8c54c60c17'},
    'contract-proposal-submission-form-template': {'name': 'ede9d03a6db18957', 'short_description': '952ecc31bce756e5', 'description': 'ee3b8b9995bc2fef', 'questions': '4f53cda18c2baa0c', 'structure': '303e3a1d2feda7f0'},
    'customer-onboarding-form-template': {'name': 'f6cd7d57250fb73c', 'short_description': 'a12c7183905577bc', 'description': 'a7abbde88ec3dc5e', 'questions': '18c7e5a26131187c', 'structure': 'ee1483eb8c2bb6ba'},
    'cybersecurity-incident-report-form-template': {'name': '890ee7058bea6795', 'short_description': '026d011f61388c0d', 'description': 'ab3a5fe697e87c8c', 'questions': '7bfd94e931559cd8', 'structure': 'b316a1d10833025b'},
    'form-116': {'name': 'bf0e2d765962c716', 'short_description': '056bce9ce8a18c7d', 'description': 'ee79031ee528bc3a', 'questions': '105cba0958792fbe', 'structure': 'b78723a28ad81913'},
    'form-119': {'name': '9ae31b22d51882bd', 'short_description': '9b98635f350f557d', 'description': 'e377def0c4637ed7', 'questions': '94f84cc208d8f7e3', 'structure': '64014d723c3bd237'},
    'form-1345': {'name': '75057f5718671112', 'short_description': '821697de20b62d7d', 'description': '57e40f7d9014795b', 'questions': '56f2778a6844646c', 'structure': 'f89eb56460367348'},
    'form-1346': {'name': '6c136fad4ffe7a8f', 'short_description': '4c46b5a0848972ac', 'description': 'ca6e463ad7de769a', 'questions': 'd123db57fed52912', 'structure': 'ac4be7ca11486c20'},
    'form-250': {'name': '187a783caf5abc71', 'short_description': '05000a183e99b043', 'description': '4a7bf265647092dc', 'questions': '6e8fe6faeab377ee', 'structure': 'cb66d1103d9c89b2'},
    'form-5329': {'name': 'bb0e1e9b0585f611', 'short_description': '3f399602ffde3608', 'description': 'cce91c8ff345517e', 'questions': '93604ec4d0feb1dd', 'structure': '6ef4d6a221acbdb5'},
    'hardware-or-software-purchase-request-form-template': {'name': 'ecf5d3f65891bb9b', 'short_description': 'bdfef8b4565a10d4', 'description': 'c0ee0be3b047be09', 'questions': '146561d174f89afb', 'structure': 'c7d7c20220fa700e'},
    'job-application-form-template': {'name': '7af0a5e79cd0fb7e', 'short_description': '33a4c96728609310', 'description': 'd3dfa999e3da3c6e', 'questions': '4f53cda18c2baa0c', 'structure': '3cd5c9e0549c41ba'},
    'maintenance-agreement-form-template': {'name': '762e57855b6171f1', 'short_description': '68b9dbab29a74aa3', 'description': 'cf13cf24018cb1ab', 'questions': '90e9d3c04fa13c77', 'structure': '4e17f6aae3f13278'},
    'photo-video-publication-consent-form-template': {'name': '04a4d78a451e27b5', 'short_description': 'dcaa3ce03f4f06c7', 'description': 'efc066ffb888310f', 'questions': '9a78ec4076177ae5', 'structure': '7e118d34dcd02d60'},
    'trade-in-valuation-request-form-template': {'name': 'd4a21593db6b7c42', 'short_description': '34ab2b49713c61c3', 'description': 'e895caecf62c595d', 'questions': 'cb128d77c445b01a', 'structure': '78dcf895a8bae12d'},
    'transaction-dispute-resolution-form-template': {'name': 'd9ec0db0612d99e3', 'short_description': '26939d57657892ef', 'description': '686af5eb8244296c', 'questions': '104863b2e6717f4f', 'structure': '59839d2c7b960e40'},
    'vehicle-damage-report-form-template': {'name': 'b2c0919acd347f28', 'short_description': 'd47028a67976bb67', 'description': '5be4ba418b7de84f', 'questions': '40dabb3fdaeef52b', 'structure': '91045ac916f0b48a'},
    'vehicle-handover-form-template': {'name': 'a3845575948c62a9', 'short_description': '54b793568d1d652b', 'description': 'f4cab8fcaa0c1702', 'questions': '96aacf5e281183ad', 'structure': '2f9e55b6fe1eff3f'},
    'vehicle-inspection-checklist-form-template': {'name': 'fdad67378557f7d6', 'short_description': 'f37a1717a9ee5058', 'description': '6e7ae7ad391cf00b', 'questions': '86bed17f90622fd4', 'structure': 'a9e6fcc0b0f9a6f5'},
    'work-log-form-template': {'name': '1b717040bcd59790', 'short_description': '6394919a6248ccbf', 'description': 'ad795e09bfb1598d', 'questions': '0e5562bb7717fd6d', 'structure': '74f9930a4575a6fb'},
    'subcontractor-agreement-form-template': {'name': '20ee8ad03e8c5a15', 'short_description': 'cd4cc36ea99698e4', 'description': '8f45d236cc957658', 'questions': '53476d95b789d82c', 'structure': '0e8c85b760f342e1'},
    'health-declaration-form-template': {'name': '990d6558b1771527', 'short_description': '590ec3a4c00145d2', 'description': '110af803750622a8', 'questions': 'a5732f4cbc5ed0fa', 'structure': '4e6c16288c037bbf'},
    'game-merchandise-purchase-form-template': {'name': '6156b26af45a4136', 'short_description': '12376d48f1af9f52', 'description': '12ae32cb1ec02d01', 'questions': 'acda9e85f14bd55d', 'structure': 'c88a74533c72f346'},
    'work-completion-confirmation-form-template': {'name': '9d94f2bdcc816e39', 'short_description': '5d50b84eb08a4d69', 'description': '54a78e310ab11357', 'questions': '4f53cda18c2baa0c', 'structure': '8d536011eb3f8d83'},
}
# The five templates whose forms no longer offer "save and continue later", and where the API reads
# each one's structure: the three owned templates from their content files (provenance.origin
# "formy"), health-declaration from its row (it is in the file), purchase-order from the upstream
# catalog.
SAVE_FOR_LATER = {
    'employee-onboarding-form-template': 'owned',
    'performance-evaluation-form-template': 'owned',
    'employee-performance-appraisal-form-template': 'owned',
    'health-declaration-form-template': 'db',
    'purchase-order-form-template': 'upstream',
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


def markers_in(slug, row):
    text = searchable(canon({c: row.get(c) for c in COLUMNS}))
    return [m for m in MARKERS + PAGE_MARKERS.get(slug, []) if m in text]


def save_for_later(row):
    structure = row.get('structure') if isinstance(row.get('structure'), dict) else {}
    return structure.get('save_for_later', 'absent')


def held(slug, row):
    """How many of the row's own claim lines it still holds, and any retired phrase of D1's."""
    found, own = markers_in(slug, row), PAGE_MARKERS.get(slug, [])
    count = f"{len([m for m in found if m in own])}/{len(own)}" if own else '-'
    return count + ''.join(f' +{m}' for m in found if m in MARKERS)


def entries(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)['templates']


def pre(args):
    baseline, rows, bad = {}, {}, 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        rows[slug] = row
        differs = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        unedited = row.get('created_at') is not None and row.get('created_at') == row.get('updated_at')
        moved = [c for c in COLUMNS if digest(row.get(c)) != AS_READ.get(slug, {}).get(c)]
        ok = (status == 200 and source(row) == 'db' and row.get('creator_id') is None and unedited
              and differs == EXPECTED_CHANGES.get(slug) and not moved)
        bad += not ok
        baseline[slug] = {
            'id': row.get('id'), 'created_at': row.get('created_at'), 'updated_at': row.get('updated_at'),
            'digests': {c: digest(row.get(c)) for c in COLUMNS},
        }
        print(f"{'OK ' if ok else 'BAD'} {slug:52s} http={status} id={row.get('id')} source={source(row)} creator={row.get('creator_id')} "
              f"unedited={unedited} will_change={','.join(differs) or '-'} "
              f"as_read_2026_11_15={'yes' if not moved else 'NO: ' + ','.join(moved)} markers={held(slug, row)}")
    print()
    for slug, expected in SAVE_FOR_LATER.items():
        status, row = (200, rows[slug]) if slug in rows else fetch_row(slug)
        print(f"SFL {slug:52s} http={status} source={source(row)} (expected {expected}) save_for_later={save_for_later(row)}")
    with open(args.baseline, 'w', encoding='utf-8') as f:
        json.dump(baseline, f, ensure_ascii=False, indent=2)
    print(f"\n{len(baseline) - bad}/{len(baseline)} rows will be written as the runbook expects; baseline saved to {os.path.abspath(args.baseline)}")
    return 1 if bad else 0


def post(args):
    with open(args.baseline, encoding='utf-8') as f:
        baseline = json.load(f)
    rows, bad = {}, 0
    for entry in entries(args.file):
        slug = entry['slug']
        status, row = fetch_row(slug)
        rows[slug] = row
        found = markers_in(slug, row)
        if source(row) == 'owned':
            ok = status == 200 and not found
            print(f"{'OK ' if ok else 'BAD'} {slug:52s} served from its owned file: confirm 'update {slug}' in the deploy log; markers={','.join(found) or '-'}")
            bad += not ok
            continue
        base = baseline.get(slug, {})
        mismatched = [c for c in COLUMNS if canon(row.get(c)) != canon(entry['columns'][c])]
        kept_time = row.get('updated_at') == base.get('updated_at')
        ok = status == 200 and not mismatched and kept_time and not found
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {slug:52s} http={status} id={row.get('id')} equals_entry={'yes' if not mismatched else 'NO: ' + ','.join(mismatched)} "
              f"updated_at={'kept' if kept_time else 'CHANGED ' + str(row.get('updated_at'))} markers={','.join(found) or '-'}")
    print()
    for slug, expected in SAVE_FOR_LATER.items():
        status, row = (200, rows[slug]) if slug in rows else fetch_row(slug)
        value = save_for_later(row)
        if expected == 'upstream':
            ok = status == 200 and source(row) == 'upstream'
            note = "upstream's structure; the page puts the Hebrew layer's false over it"
        else:
            ok = status == 200 and source(row) == expected and value is False
            note = 'expected false'
        bad += not ok
        print(f"{'OK ' if ok else 'BAD'} {slug:52s} http={status} source={source(row)} save_for_later={value} ({note})")
    print(f"\n{'all rows as expected' if not bad else str(bad) + ' line(s) need a look'}")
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
        text = searchable(body)
        found = [m for m in MARKERS + own if m in text]
        bad += bool(found) or status != 200
        print(f"{'OK ' if not found and status == 200 else 'BAD'} {path:70s} http={status} markers={' | '.join(found) or '-'}")
    print(f"\n{len(pages)} pages, {bad} with a claim line or an error")
    return 1 if bad else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('mode', choices=['pre', 'post', 'html'])
    parser.add_argument('--file', required=True, help='content-refresh-2026-11-15.json from the shipped commit')
    parser.add_argument('--checkout', default='.', help='repository root, for html mode')
    parser.add_argument('--baseline', default='d5-baseline.json', help='written by pre, read by post (default: in the current directory)')
    args = parser.parse_args()
    sys.exit({'pre': pre, 'post': post, 'html': html}[args.mode](args))
