import { describe, expect, it } from 'vitest'
import { comparisonCategories, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { auditTitle, BRAND } from '../../lib/seo/serp-appearance.js'

// The comparisons added by SEO #36 (2026-10-17), each only after an Israeli
// demand check (docs/seo/briefs/compare/_batch-2026-10-17-new-comparisons.md).
// Every competitor fact on them was read on the vendor's own site that day, so
// these guards keep the date, the sources and the honest framing together.

const PAGES = [
  { slug: 'easydo', competitor: 'EasyDo', vendorHost: 'easydo.co.il', category: 'israeli-signature', currency: '₪' },
  { slug: 'zoho-forms', competitor: 'Zoho Forms', vendorHost: 'www.zoho.com', category: 'form-builders', currency: 'דולר' },
  { slug: 'pandadoc', competitor: 'PandaDoc', vendorHost: 'pandadoc.com', category: 'global-signature', currency: 'דולר' },
  { slug: 'fillout', competitor: 'Fillout', vendorHost: 'www.fillout.com', category: 'form-builders', currency: 'דולר' },
] as const

const READ_ON = '17 באוקטובר 2026'
const { lite, basic, pro } = FALLBACK_PLAN_MATRIX.tiers
const HEBREW_FIRST = /^[\u0590-\u05FF]/

describe('SEO #36 comparisons: dated, sourced and registered', () => {
  it.each(PAGES)('$slug carries the 2026-10-17 check, its provenance and a hub category', ({ slug, category }) => {
    const page = getComparisonPage(slug)!
    expect(page).toBeTruthy()
    expect(page.verifiedOn).toBe(READ_ON)
    expect(page.verifiedOnIso).toBe('2026-10-17')
    expect(page.provenance).toMatchObject({ lastVerified: '2026-10-17', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval })
    expect(page.provenance.capabilities.length).toBeGreaterThan(0)
    expect(page.category).toBe(category)
    expect(comparisonCategories.find(group => group.id === category)!.slugs).toContain(slug)
  })

  it.each(PAGES)('$slug cites the vendor\'s own pages or an official source, never a third party', ({ slug, vendorHost }) => {
    const page = getComparisonPage(slug)!
    expect(page.sources!.length).toBeGreaterThanOrEqual(3)
    for (const source of page.sources!) {
      const host = new URL(source.href).hostname
      const vendor = host.endsWith(vendorHost.replace(/^www\./, ''))
      const official = host === 'gov.il' || host.endsWith('.gov.il')
      expect(vendor || official, source.href).toBe(true)
      expect(source.label).toMatch(/[\u0590-\u05FF]/)
    }
  })

  it('states EasyDo\'s Form 101 approval from the Tax Authority circular, with both caveats and Formy\'s exact line', () => {
    const page = getComparisonPage('easydo')!
    const circular = 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf'
    expect(page.sources!.map(source => source.href)).toContain(circular)
    const row = page.matrixRows.find(item => item.feature === 'טופס 101 אלקטרוני')!
    expect(row.competitor).toContain('2026-000058')
    expect(row.competitor).toContain('תוכנת איזידו Easydo')
    expect(row.competitor).toContain('ג.9')
    expect(row.competitor).toContain('ב.3.ד')
    expect(row.formy).toBe('Formy אינה ברשימת המערכות שרשות המסים אישרה לשנת 2026, וחתימה ב-Formy אינה החתימה האלקטרונית המאושרת שהנוהל דורש')
    const faq = page.faqs.find(item => item.question === 'האם EasyDo היא מערכת מאושרת לטופס 101 אלקטרוני?')!
    for (const part of ['2026-000058', 'לשנת 2026', 'ג.9', 'ב.1', 'ב.2.ח', 'ב.3.ד', 'Formy אינה ברשימה לשנת 2026']) expect(faq.answer).toContain(part)
    expect(page.guideLinks!.map(link => link.to)).toContain('/templates/form-101')
  })

  it.each(PAGES)('$slug states the competitor price with its currency, both billing periods and the read date', ({ slug, competitor, currency }) => {
    const page = getComparisonPage(slug)!
    const priceFaq = page.faqs.find(faq => faq.question.startsWith('כמה עולה'))!
    expect(priceFaq.question).toContain(competitor.split(' ')[0])
    expect(priceFaq.answer).toContain(READ_ON)
    expect(priceFaq.answer).toContain(currency)
    expect(priceFaq.answer).toContain('בחיוב חודשי')
    expect(priceFaq.answer).toContain('בחיוב שנתי')
  })

  it.each(PAGES)('$slug quotes Formy prices exactly as the plan matrix does', ({ slug }) => {
    const page = getComparisonPage(slug)!
    const formyCopy = page.matrixRows.map(row => row.formy).join('\n')
    for (const price of [lite.price.monthly, lite.price.yearly, lite.price.yearly * 12, basic.price.monthly, basic.price.yearly, pro.price.monthly, pro.price.yearly]) {
      const shown = slug === 'easydo' || slug === 'pandadoc' || price !== lite.price.yearly * 12
      if (shown) expect(formyCopy, `${slug}: ${price}`).toContain(`${price} ₪`)
    }
    expect(formyCopy).toContain('לא מתווסף מע״מ בקופה')
    expect(formyCopy).toContain('Paddle')
  })

  it.each(PAGES)('$slug frames its snippet as Formy\'s comparison, Hebrew first', ({ slug, competitor }) => {
    const page = getComparisonPage(slug)!
    expect(auditTitle(page.metaTitle, BRAND)).toEqual([])
    expect(page.metaTitle).toMatch(HEBREW_FIRST)
    expect(page.metaTitle).toContain('השוואה')
    expect(page.metaTitle.endsWith('| Formy')).toBe(true)
    expect(page.metaTitle.length).toBeLessThanOrEqual(62)
    expect(page.metaDescription.length).toBeLessThanOrEqual(160)
    expect(page.metaDescription).toContain(READ_ON)
    expect(page.title.startsWith(`Formy מול ${competitor}`)).toBe(true)
  })

  it('frames the Israeli rival the way the other Israeli comparisons are framed', () => {
    const page = getComparisonPage('easydo')!
    expect(page.metaDescription.startsWith('השוואה של Formy, לא האתר של EasyDo')).toBe(true)
  })
})

describe('SEO #36 comparisons: what Formy does not do is said plainly', () => {
  it.each(PAGES)('$slug says where the competitor is stronger', ({ slug }) => {
    const page = getComparisonPage(slug)!
    expect(page.whenCompetitorWins!.points.length).toBeGreaterThanOrEqual(4)
  })

  it.each(PAGES)('$slug keeps the signature tier, payments, WhatsApp and data location honest', ({ slug }) => {
    const text = JSON.stringify(getComparisonPage(slug))
    expect(text).toContain('חתימה אלקטרונית רגילה')
    expect(text).toContain('אינה גורם מאשר')
    expect(text).toContain('אין גבייה בתוך הטופס')
    expect(text).toContain('us-east-1')
    if (/WhatsApp/.test(text)) expect(text).toContain('Formy אינה שולחת WhatsApp')
    expect(text).not.toMatch(/Formy (?:שולחת|שולח) (?:ב-?)?WhatsApp|SSO ב-Formy|Formy מנפיקה חתימה מאושרת|חתימה מאושרת של Formy/)
    // A one-time code shows access to an inbox or a phone; it never proves who signed.
    expect(text).not.toMatch(/אימות זהות ב-?SMS|מאמת את זהות החותם/)
  })
})
