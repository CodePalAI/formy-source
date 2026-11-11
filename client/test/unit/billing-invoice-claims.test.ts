import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * What we tell buyers about VAT and invoices must match what the checkout does.
 *
 * Paddle is Formy's Merchant of Record. Every Israeli purchase it processed
 * through September 2026 carried tax 0, and the document it emails is Paddle's
 * invoice in shekels — not an Israeli tax invoice (חשבונית מס). The site used
 * to promise both "prices include VAT" and "חשבונית מס בשקלים" on some twenty
 * pages. A business buyer who believed that would find no VAT to reclaim.
 *
 */
const root = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

const featurePages = readdirSync(resolve(root, 'pages/features'))
  .filter(name => name.endsWith('.vue'))
  .map(name => `pages/features/${name}`)

const billingSurfaces = [
  ...featurePages,
  'pages/pricing.vue',
  'pages/templates/israeli-government-forms.vue',
  'pages/terms-conditions.vue',
  'pages/refund-policy.vue',
  'pages/redirect/checkout.vue',
  'components/pricing/Tiers.vue',
  'data/seo/comparison-pages.js',
]

describe('billing claims', () => {
  it.each(billingSurfaces)('%s promises no Israeli tax invoice or VAT-inclusive price for our own plans', (path) => {
    const source = read(path)
    // Singular or plural, followed by the words that make it a promise about
    // our own billing. A disclaimer ("אינו בהכרח חשבונית מס") stays allowed.
    expect(source).not.toMatch(/חשבוניו?ת מס (?:בש(?:קלים|"ח)|מסודרת|דיגיטליות|לעוסק)/)
    expect(source).not.toContain('חשבונית מס מסודרת')
    expect(source).not.toContain('חשבוניות מס דיגיטליות')
    expect(source).not.toMatch(/וכוללים מע["״]מ|כולל מע["״]מ כדין/)
    // The invoice is Paddle's: not issued by Formy, and not Israeli, so no
    // competitor is contrasted as lacking one.
    expect(source).not.toContain('מ-Formy ישראל')
    expect(source).not.toMatch(/ללא חשבונית (?:ישראלית|עסקית)/)
    expect(source).not.toContain('חשבונית מקומית')
    expect(source).not.toContain('מותאמת לדיווח בישראל')
  })

  it('does not promise every refund in full', () => {
    // The refund policy grants partial refunds in several cases; one
    // unconditional "the full amount" sentence would contradict them.
    expect(read('pages/refund-policy.vue')).not.toContain('מלוא הסכום ששולם')
  })

  it.each(['he', 'en'])('%s pricing copy says nothing is added at checkout and explains the invoice', (locale) => {
    const pricing = JSON.parse(read(`i18n/lang/${locale}.json`)).pricing

    expect(pricing.vat_note).not.toMatch(/include VAT|כוללים מע/)
    expect(pricing.seo_description).not.toMatch(/tax invoice|חשבונית מס/)
    // One answer covers paying and the invoice: Paddle's checkout, the cards,
    // the final price and what the invoice is.
    expect(pricing.faq.items.payment.answer).toMatch(/Paddle/)
    expect(pricing.faq.items.payment.answer).toMatch(/not an Israeli tax invoice|אינה חשבונית מס ישראלית/)
    expect(pricing.faq.items.payment.answer).toMatch(/no VAT added at checkout|לא מתווסף מע["״]מ בקופה/)
  })

  it('shows the payment and invoice question on the pricing page', () => {
    expect(read('pages/pricing.vue')).toContain("t('pricing.faq.items.payment.question')")
  })
})
