import { describe, expect, it } from 'vitest'
import { comparisonPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'

// SEO #37 (2026-10-17): the 19 comparison pages that predate SEO #36 were
// re-read against each competitor's own live pages and against production
// (feature flags version 9db1b6fae). The claims ledger is
// docs/seo/briefs/compare/_batch-2026-10-17-refresh.md. These guards keep the
// dates, the corrected Formy claims and the fairness sections together. Nine of
// the 19 (typeform, microsoft-forms, surveymonkey, wix, 2sign, iforms, isign,
// docusign, docusign-alternatives-israel) became switching pages on 2026-11-18
// (compare-switch-pages.test.ts).

const REFRESHED = [
  'google-forms', 'jotform', 'tally', 'gravity-forms',
  'powerdoc', 'adobe-sign', 'comsign', 'tofsy', 'easy2sign', 'signflow',
] as const

const READ_ON = '17 באוקטובר 2026'
// Pages whose competitor facts were all read again later, with the day of that reading
// (lane H, compare item 1: google-forms, docs/seo/decision-log/2026-11-21-google-forms-cluster.md;
// lane H, H3: tofsy, its app, pricing page and home page, docs/competitive/tofsy-2026-11-21.md).
const COMPETITOR_REREAD: Readonly<Record<string, { on: string, iso: string }>> = {
  'google-forms': { on: '21 בנובמבר 2026', iso: '2026-11-21' },
  'tofsy': { on: '21 בנובמבר 2026', iso: '2026-11-21' },
}
// Pages whose Formy claims were all read again against production later than
// the competitor facts. The two re-checked on 2026-11-12 (typeform and
// surveymonkey) are switching pages since 2026-11-18.
const PRODUCT_RECHECKED_2026_11_12: readonly string[] = []
const text = (slug: string) => JSON.stringify(getComparisonPage(slug))
const guideTargets = (slug: string) => (getComparisonPage(slug)!.guideLinks ?? []).map(link => link.to)

describe('SEO #37 refresh: every older comparison is re-dated, sourced and fair', () => {
  it('covers every comparison that SEO #36 did not create', () => {
    const fresh = ['zoho-forms', 'pandadoc']
    expect([...REFRESHED, ...fresh].sort()).toEqual(comparisonPages.map(page => page.slug).sort())
  })

  it.each(REFRESHED)('%s dates the competitor check 2026-10-17 or its later full re-read, its product check no earlier, and keeps no older reading', (slug) => {
    const page = getComparisonPage(slug)!
    expect(page.verifiedOn).toBe(COMPETITOR_REREAD[slug]?.on ?? READ_ON)
    expect(page.verifiedOnIso).toBe(COMPETITOR_REREAD[slug]?.iso ?? '2026-10-17')
    const lastVerified = PRODUCT_RECHECKED_2026_11_12.includes(slug) ? '2026-11-12' : '2026-10-17'
    expect(page.provenance).toMatchObject({ lastVerified, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval })
    expect(text(slug)).not.toMatch(/10 באוקטובר 2026|14 באוגוסט 2026/)
  })

  it.each(REFRESHED)('%s says where the competitor is stronger', (slug) => {
    expect(getComparisonPage(slug)!.whenCompetitorWins!.points.length).toBeGreaterThanOrEqual(3)
  })

  it('cites the final URL of every source that moved', () => {
    const all = JSON.stringify(comparisonPages)
    expect(all).not.toContain('https://www.docusign.com/products-and-pricing')
    expect(all).not.toContain('surveymonkey.com/mp/free-vs-paid-plans')
    expect(all).not.toContain('helpx.adobe.com/sign/using/transaction-limits')
    expect(all).not.toContain('https://easy2sign.co.il/יצירת-טופס-דיגיטלי-חינם/')
  })
})

describe('SEO #37 refresh: Formy claims match production', () => {
  it.each(REFRESHED)('%s describes the signer code as optional and never as identity proof', (slug) => {
    const copy = text(slug)
    expect(copy).not.toMatch(/קוד אימות למייל|קוד חד-פעמי למייל|קוד אימות חד-פעמי|קוד חד-פעמי הנשלח/)
    expect(copy).not.toMatch(/אימות זהות ב-?SMS|מאמת את זהות החותם/)
    if (/קוד חד-פעמי/.test(copy)) expect(copy).toMatch(/כבוי כברירת מחדל/)
  })

  it.each(REFRESHED)('%s promises no in-form payment, WhatsApp sending or certified signature from Formy', (slug) => {
    const copy = text(slug)
    expect(copy).not.toMatch(/Formy (?:שולחת|שולח) (?:ב-?)?WhatsApp|Formy מנפיקה חתימה מאושרת|חתימה מאושרת של Formy|SSO ב-Formy/)
    expect(copy).not.toMatch(/תשלומים והצהרות|הוסיפו תשלומים|זמינות הגבייה בתוך הטופס מופיעה/)
  })

  it('says how the import really works: a JSON definition from four builders, never a link', () => {
    expect(text('tally')).toContain('JSON')
    expect(text('google-forms')).toContain('JSON של הגדרת הטופס')
    expect(text('tally')).not.toMatch(/tally\.so\/r\/|הדביקו קישור/)
  })

  it.each(['powerdoc', 'adobe-sign', 'easy2sign'])('%s says Formy can also sign an existing PDF', (slug) => {
    expect(text(slug)).toMatch(/PDF קיים/)
    expect(text('powerdoc')).not.toContain('מוסיף תמונת PNG לקובץ שלכם')
  })

  it.each(['powerdoc', 'tofsy', 'easy2sign', 'signflow'])('%s states Formy\'s final price and Paddle invoice next to VAT-exclusive rivals', (slug) => {
    const copy = text(slug)
    expect(copy).toContain('לא מתווסף מע״מ בקופה')
    expect(copy).toContain('Paddle ולא חשבונית מס ישראלית')
  })

  it('links the owner page of each capability a page adds', () => {
    expect(guideTargets('google-forms')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/features/calculated-fields', '/features/google-drive-integration']))
    expect(guideTargets('powerdoc')).toEqual(expect.arrayContaining(['/blog/how-to-sign-a-pdf', '/features/paper-form-to-digital']))
    expect(guideTargets('tofsy')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/developers']))
    expect(guideTargets('signflow')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/features/google-drive-integration']))
  })

  it('keeps Google Drive to what it saves: uploads and drawn signatures, never the signed PDF', () => {
    expect(text('signflow')).toContain('ה-PDF החתום לא נשמר שם')
  })
})

describe('SEO #37 refresh: competitor corrections stay corrected', () => {
  it('credits Acrobat Pro web forms and drops the unchecked logic and RTL claims', () => {
    const copy = text('adobe-sign')
    expect(copy).toContain('Web Forms')
    expect(copy).not.toMatch(/מוגבל יחסית במסמך סטטי|תלוי בקובץ שמכינים מראש בכלי חיצוני/)
    expect(getComparisonPage('adobe-sign')!.sources!.map(source => source.href))
      .toContain('https://helpx.adobe.com/sign/web/system-level-resources/transaction-limits.html')
  })

  it('records SignFlow\'s conflicting free plan and signer terms instead of picking one', () => {
    const copy = text('signflow')
    expect(copy).toContain('3 קרדיטים חד-פעמיים')
    expect(copy).toContain('עד 5 מסמכים בחודש')
    expect(copy).toContain('ללא הגבלה על מספר החותמים')
  })

  it('cites the WeSign page of ComSign and links the registry and the law for the reader', () => {
    const page = getComparisonPage('comsign')!
    // The dated note lists what was checked; the registry on gov.il is a place for the reader to check, not a source
    // the page rests on, so it sits with the links, next to the law's text (read on Wikisource on 18 Nov 2026).
    expect(page.sources!.map(source => source.href)).toEqual([
      'https://www.comsigntrust.com/wesign/',
    ])
    expect(guideTargets('comsign')).toEqual(expect.arrayContaining([
      'https://www.gov.il/he/pages/approving_authorities',
      'https://he.wikisource.org/wiki/חוק_חתימה_אלקטרונית#סעיף_2',
    ]))
    expect(text('comsign')).toContain('Formy אינה מציעה SSO')
  })
})
