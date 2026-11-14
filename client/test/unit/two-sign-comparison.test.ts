import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { getComparisonPage } from '../../data/seo/comparison-pages.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { resolveInternalNavigationRef } from '../../lib/seo/internal-ref'
import { localCatalogRecords } from '../support/template-content.js'
import { legacyExample } from '../support/template-ownership.js'

const page = getComparisonPage('2sign')!
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const row = (feature: string) => {
  const result = page.matrixRows.find((item) => item.feature === feature)
  expect(result, feature).toBeDefined()
  return result!
}
const faq = (question: string) => {
  const result = page.faqs.find((item) => item.question === question)
  expect(result, question).toBeDefined()
  return result!.answer
}

describe('2SIGN comparison: dated buyer-facing terms', () => {
  it('names each advertised tier without shifting template or contact allowances', () => {
    expect(page.verifiedOn).toBe('17 באוקטובר 2026')
    expect(row('מגבלת תבניות').competitor).toBe('Starter: 1; Pro: 20; Business: 30')
    expect(row('אנשי קשר שמורים').competitor).toBe('Starter: 50; Pro: 1,000; Business: 2,500')
    expect(faq('האם יש מגבלת תבניות?')).toContain('Starter: תבנית אחת')
  })

  it('quotes exact advertised annual totals, not rounded monthly equivalents times twelve', () => {
    const copy = faq('כמה עולים מסלולי 2SIGN?')
    for (const amount of ['39', '421', '79', '853', '175', '1,890']) {
      expect(copy).toContain(`${amount} ₪`)
    }
    expect(copy).toContain('לא כוללים מע"מ')
    expect(copy).not.toMatch(/420 ₪|852 ₪|1,896 ₪/)
    expect(row('מסלול חינמי').competitor).toContain('חודש ניסיון')
    expect(row('מסלול חינמי').competitor).toContain('לא מסלול חינמי קבוע')
  })

  it('credits Starter rounds and file merging and qualifies conflicting public terms', () => {
    expect(row('סבב חתימות').competitor).toContain('טורי ומקבילי כבר ב-Starter')
    // Formy's rounds are sequential only, and the cell says so next to a rival that offers both.
    expect(row('סבב חתימות').formy).toContain('טורי בלבד')
    expect(row('שליחה מרוכזת').competitor).toContain('מיזוג קבצים')
    expect(row('שליחה מרוכזת').competitor).toContain('Starter')
    const period = faq('מה קורה למכסה בחיוב שנתי או בחודש עמוס?')
    expect(period).toContain('במחירון')
    expect(period).toContain('מתאפסת כל חודש')
    expect(period).toContain('בתקנון')
    expect(period).toContain('שנתית')
    expect(period).toContain('שירות הלקוחות')
    const channels = faq('האם השליחה בוואטסאפ זהה לסבב חתימות?')
    expect(channels).toContain('Pro')
    expect(channels).toContain('מדריך הסבבים')
    expect(channels).toContain('אין אפשרות')
  })

  it('separates sends, pending or signed documents, and participants from completed acceptance', () => {
    const copy = faq('מה ההבדל בין שליחה, מסמך חתום וחתימה?')
    expect(copy).toContain('ללא תלות')
    expect(copy).toContain('שליחה חוזרת')
    expect(copy).toContain('מסמך אחד הוא יחידה אחת')
    expect(copy).toContain('ממתין')
    expect(copy).toContain('PDF')
    expect(copy).toContain('אינה אישור של הלקוח')
    expect(row('תגובות ללא חתימה').competitor).not.toContain('נגרעות ממכסת השליחות')
    expect(JSON.stringify(page)).not.toMatch(/נספרות חתימות בלבד|המכסה נמדדת בחתימות בלבד/)
  })

  it('preserves the shared Free and Lite entitlement truth', () => {
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    const lite = FALLBACK_PLAN_MATRIX.tiers.lite
    expect(row('מסלול חינמי').formy).toContain(`${free.limits.signed_submissions_limit} מסמכים`)
    expect(row('מסלול חינמי').formy).toContain('חודש קלנדרי')
    expect(row('מגבלת תבניות').formy).toContain('ללא הגבלה')
    const entry = row('מסלול כניסה').formy
    for (const value of [
      lite.price.monthly, lite.price.yearly, lite.price.yearly * 12,
      lite.limits.signed_submissions_limit, lite.limits.signed_submissions_limit * 12,
    ]) expect(entry).toContain(String(value))
    expect(row('סבב חתימות').formy).toContain(`${free.limits.max_signing_steps} ב-Free`)
    expect(row('סבב חתימות').formy).toContain(`${lite.limits.max_signing_steps} ב-Lite`)
    expect(row('שליחה מרוכזת').formy).toContain('Lite')
    expect(faq('מתי צריך מסלול בתשלום ב-Formy?')).toContain('העלאת קבצים')
    expect(row('אימות ותיעוד').formy).toContain('Free')
  })
})

// A complete catalog template a Free trial can run whose form carries a
// signature of its own, the supplier's, apart from the recipient's: the price
// quote while it is not Formy-owned, else the first other legacy template that
// fits. The owned price quote has no signature field, and its customer signs in
// a signing round; price-quote-form-template.test.ts pins that, the Free field
// limit and its computed VAT and total.
const catalogRecords: any[] = localCatalogRecords()
const catalogRecord = (slug: string) => catalogRecords.find((item: { slug: string }) => item.slug === slug)
const SUPPLIER_SIGNED = legacyExample('price-quote-form-template', (_file: unknown, slug: string) => {
  const properties: Array<{ type: string }> = catalogRecord(slug)?.structure?.properties ?? []
  return properties.length > 0
    && properties.length <= FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form
    && properties.some(field => field.type === 'signature')
})

describe('2SIGN comparison: bounded quotation trial', () => {
  it.runIf(SUPPLIER_SIGNED)('uses a real complete catalog template and distinguishes supplier and recipient signatures', () => {
    const template = catalogRecord(SUPPLIER_SIGNED!)
    expect(template).toBeDefined()
    expect(template.structure.properties.length).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
    expect(template.structure.properties.find((field: { type: string }) => field.type === 'signature').name)
      .toEqual(expect.any(String))
    const instructions = page.migrationSteps.map((step) => step.body).join('\n')
    expect(instructions).toContain('הלקוח חותם בסבב חתימות, לא בשדה בתוך התבנית')
    expect(instructions).toContain('נמען')
    expect(instructions).toContain('הצעה שנייה')
    expect(instructions).toContain('שתי יחידות')
    expect(instructions).not.toContain('ייבוא אוטומטי')
  })

  it('provides a clean template preview and an explicit Free-trial signup preserving ref and template', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/templates/:slug', component: {} },
        { path: '/register', name: 'register', component: {} },
      ],
    })
    const preview = page.templateLinks.find((link) => router.resolve(link.to).path === '/templates/price-quote-form-template')
    expect(preview).toBeDefined()
    expect(router.resolve(preview!.to).href).toBe('/templates/price-quote-form-template')
    await router.push(preview!.to)
    expect(resolveInternalNavigationRef({ historyState: router.options.history.state })).toBe('compare_2sign')

    const start = page.templateLinks.find((link) => router.resolve(link.to).name === 'register')
    expect(start).toBeDefined()
    const target = router.resolve(start!.to)
    expect(target.query).toMatchObject({ ref: 'compare_2sign', template: 'price-quote-form-template' })
    expect(target.query).not.toHaveProperty('plan')
    expect(resolvePostAuthDestination({ isNewUser: true, template: target.query.template }))
      .toEqual({ name: 'forms-create', query: { template: 'price-quote-form-template' } })
  })

  it('keeps source links and the existing canonical and visible FAQ schema contract', () => {
    expect(page.guideLinks.map((link) => link.to)).toContain('https://www.2sign.co.il/pricing/')
    const renderer = read('../../pages/compare/[slug].vue')
    expect(renderer).toContain('/compare/${page.slug}')
    expect(renderer).toContain("rel: 'canonical'")
    expect(renderer).toContain('v-for="faq in page.faqs"')
    expect(renderer).toContain('mainEntity: page.faqs.map(')
    expect(page.metaDescription).toContain('אוקטובר 2026')
    expect(page.slug).toBe('2sign')
    expect(page.heroImage).toBe('/img/social-preview.jpg')
  })
})
