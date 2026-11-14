import { describe, expect, it } from 'vitest'
import { comparisonPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'

// SEO #37 (2026-10-17): the 19 comparison pages that predate SEO #36 were
// re-read against each competitor's own live pages and against production
// (feature flags version 9db1b6fae). The claims ledger is
// docs/seo/briefs/compare/_batch-2026-10-17-refresh.md. These guards keep the
// dates, the corrected Formy claims and the fairness sections together.

const REFRESHED = [
  'google-forms', 'jotform', 'typeform', 'microsoft-forms', 'surveymonkey', 'wix', 'tally', 'gravity-forms',
  'powerdoc', 'adobe-sign', 'comsign', 'tofsy', 'easy2sign', '2sign', 'iforms', 'isign', 'signflow',
  'docusign', 'docusign-alternatives-israel',
] as const

const READ_ON = '17 באוקטובר 2026'
// Re-checked against production f2fbfb6cf on 2026-11-12, when the MCP
// connection stopped being read-only: every Formy claim on these pages was read
// again, so their product check moved. The competitor facts were not read
// again and keep 2026-10-17.
const PRODUCT_RECHECKED_2026_11_12: readonly string[] = ['typeform', 'surveymonkey']
const text = (slug: string) => JSON.stringify(getComparisonPage(slug))
const guideTargets = (slug: string) => (getComparisonPage(slug)!.guideLinks ?? []).map(link => link.to)

describe('SEO #37 refresh: every older comparison is re-dated, sourced and fair', () => {
  it('covers every comparison that SEO #36 did not create', () => {
    const fresh = ['easydo', 'zoho-forms', 'pandadoc', 'fillout']
    expect([...REFRESHED, ...fresh].sort()).toEqual(comparisonPages.map(page => page.slug).sort())
  })

  it.each(REFRESHED)('%s dates the competitor check 2026-10-17, its product check no earlier, and keeps no older reading', (slug) => {
    const page = getComparisonPage(slug)!
    expect(page.verifiedOn).toBe(READ_ON)
    expect(page.verifiedOnIso).toBe('2026-10-17')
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
    expect(getComparisonPage('docusign')!.sources!.map(source => source.href)).toEqual(['https://ecom.docusign.com/plans-and-pricing/esignature'])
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
    const typeform = text('typeform')
    expect(typeform).toContain('קובץ JSON')
    expect(typeform).not.toMatch(/typeform\.com\/to|תצוגת שאלה-אחר-שאלה/)
    expect(text('tally')).toContain('JSON')
    expect(text('surveymonkey')).toContain('אין ייבוא מ-SurveyMonkey')
  })

  it.each(['powerdoc', 'adobe-sign', 'isign', 'easy2sign'])('%s says Formy can also sign an existing PDF', (slug) => {
    expect(text(slug)).toMatch(/PDF קיים/)
    expect(text('powerdoc')).not.toContain('מוסיף תמונת PNG לקובץ שלכם')
  })

  it.each(['powerdoc', 'tofsy', 'easy2sign', 'iforms', 'isign', 'signflow'])('%s states Formy\'s final price and Paddle invoice next to VAT-exclusive rivals', (slug) => {
    const copy = text(slug)
    expect(copy).toContain('לא מתווסף מע״מ בקופה')
    expect(copy).toContain('Paddle ולא חשבונית מס ישראלית')
  })

  it('links the owner page of each capability a page adds', () => {
    expect(guideTargets('google-forms')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/features/calculated-fields', '/features/google-drive-integration']))
    expect(guideTargets('typeform')).toEqual(expect.arrayContaining(['/developers/webhooks', '/features/ai-assistants']))
    expect(guideTargets('surveymonkey')).toEqual(expect.arrayContaining(['/features/responses-and-exports', '/features/ai-assistants']))
    expect(guideTargets('powerdoc')).toEqual(expect.arrayContaining(['/blog/how-to-sign-a-pdf', '/features/paper-form-to-digital']))
    for (const slug of ['tofsy', 'iforms']) expect(guideTargets(slug)).toEqual(expect.arrayContaining(['/features/prefilled-links', '/developers']))
    expect(guideTargets('2sign')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/features/quote-acceptance']))
    expect(guideTargets('signflow')).toEqual(expect.arrayContaining(['/features/prefilled-links', '/features/google-drive-integration']))
    expect(guideTargets('docusign')).toContain('/developers')
  })

  it('keeps Google Drive to what it saves: uploads and drawn signatures, never the signed PDF', () => {
    for (const slug of ['isign', 'signflow']) expect(text(slug)).toContain('ה-PDF החתום לא נשמר שם')
  })
})

describe('SEO #37 refresh: competitor corrections stay corrected', () => {
  it('quotes Wix\'s RTL request as it reads today', () => {
    const copy = text('wix')
    expect(copy).not.toContain('הטקסט בטופס החי מתהפך')
    expect(copy).toContain('בבונה וגם באתר החי')
    expect(copy).not.toContain('הרבה משתמשים')
  })

  it('credits Acrobat Pro web forms and drops the unchecked logic and RTL claims', () => {
    const copy = text('adobe-sign')
    expect(copy).toContain('Web Forms')
    expect(copy).not.toMatch(/מוגבל יחסית במסמך סטטי|תלוי בקובץ שמכינים מראש בכלי חיצוני/)
    expect(getComparisonPage('adobe-sign')!.sources!.map(source => source.href))
      .toContain('https://helpx.adobe.com/sign/web/system-level-resources/transaction-limits.html')
  })

  it('gives DocuSign\'s signature levels and paid add-ons as its price page states them', () => {
    const copy = text('docusign')
    for (const fact of ['SES', 'AES', 'QES', 'Enhanced', '0.36 דולר', '2.40 דולר', 'עד 10 מעטפות למשתמש בחודש']) expect(copy).toContain(fact)
    expect(copy).not.toContain('לרוב זה שליש מהרשימה')
  })

  it('records SignFlow\'s conflicting free plan and signer terms instead of picking one', () => {
    const copy = text('signflow')
    expect(copy).toContain('3 קרדיטים חד-פעמיים')
    expect(copy).toContain('עד 5 מסמכים בחודש')
    expect(copy).toContain('ללא הגבלה על מספר החותמים')
  })

  it('lists every iForms template tier', () => {
    const prices = getComparisonPage('iforms')!.matrixRows.find(row => row.feature === 'מחיר חודשי לפי מספר תבניות')!.competitor
    for (const pair of ['₪50 / ₪150', '₪120 / ₪200', '₪150 / ₪250', '₪250 / ₪400', '₪400 / ₪750', '₪750 / ₪1,000', '₪1,500 / ₪1,750']) expect(prices).toContain(pair)
  })

  it('keeps the Israeli market map current and honest about certified signatures', () => {
    const copy = text('docusign-alternatives-israel')
    expect(copy).toContain('לשמונה מהמערכות ולקומסיין')
    expect(copy).not.toMatch(/Frondy|OKDOC|רוב העסקים|לרוב העסקים|אף מערכת אונליין לא תספק/)
    expect(copy).toContain('EasyDo')
    expect(copy).toContain('פרסונל איי.די')
  })

  it('verifies ComSign through the registry and its own WeSign page', () => {
    const page = getComparisonPage('comsign')!
    expect(page.sources!.map(source => source.href)).toEqual([
      'https://www.gov.il/he/pages/approving_authorities',
      'https://www.comsigntrust.com/wesign/',
    ])
    expect(text('comsign')).toContain('Formy אינה מציעה SSO')
  })
})
