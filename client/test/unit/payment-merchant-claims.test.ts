import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { ownTemplateContentHe as templateContent } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import integrationMeta from '../../data/integrations/meta.he.js'
import { INTEGRATION_ENTRIES } from '../../data/integrations/directory.js'
import { resolveIntegrationLimits } from '../../lib/integrations/directory.js'
import { integrationFaqs } from '../../data/seo/integration-faqs.js'
import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')
const page = read('pages/features/payment-forms.vue')
// The Stripe guide and the payment blog article left the site on 26 Nov 2026
// (the 4 Nov helpful content verdicts); /features/payment-forms owns the topic.
const stripeSlug = 'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe'
const BOOKING = 'session-booking-and-payment-form-template'
const booking = templateContent[BOOKING]
const event = getSolutionPage('event-registration')

describe('merchant payment claims across the qualified entry path', () => {
  it('keeps the canonical guide and distinguishes eligibility from ILS and Israeli payers', () => {
    expect(page).toContain("useFeatureFlagRef('payments.enabled', false)")
    expect(page).toContain('/features/payment-forms')
    // Out of the index until payments are served (owner decision 2026-11-26); the
    // page itself reads that from the contract rather than hard-coding it.
    expect(page).toContain("isNoindexedMarketingPath('/features/payment-forms')")
    expect(page).toContain('מדינת הישות העסקית')
    expect(page).toContain('מדינת חשבון הבנק')
    expect(page).toContain('Express')
    expect(page).toContain('Custom')
    for (const url of [
      'https://stripe.com/global',
      'https://docs.stripe.com/connect/accounts',
      'https://docs.stripe.com/payments/currencies/settlement-payouts',
      'https://docs.stripe.com/security/guide',
    ]) {
      expect(page).toContain(url)
    }
  })

  // 2026-11-20 (lane H, H1c; the coordinator's ruling of 06:05): both Stripe sources behind the eligibility box were
  // read again; Israel is still missing from the country list and the Connect page still lists it for Express and
  // Custom accounts, so only the date moved. docs/competitive/stripe-2026-11-20.md holds the reads.
  it('dates the Stripe country list by its 20 November 2026 record', () => {
    expect(page).toContain('ישראל אינה מופיעה ברשימת המדינות של Stripe Payments שנבדקה ב-<time datetime="2026-11-20">20 בנובמבר 2026</time>.')
    expect(page).toContain('Stripe מתעדת גם הסדרי Express ו-Custom הכוללים את ישראל בתנאים מסוימים')
    expect(page).not.toContain('5 בספטמבר')
    const record = read('../docs/competitive/stripe-2026-11-20.md')
    expect(record).toContain('| S1 | https://stripe.com/global | 2026-11-20 ')
    expect(record).toContain('| S2 | https://docs.stripe.com/connect/accounts | 2026-11-20 ')
    expect(record).toContain('שנבדקה ב-20 בנובמבר 2026')
  })

  it('removes the disproven settlement, fee, security and pending-submission promises', () => {
    for (const claim of [
      'מהתשלום לחשבון הבנק העסקי בישראל',
      'וממנו לחשבון הבנק העסקי בישראל',
      'Formy לא גובה אחוז מהעסקה',
      'ל-Formy אין גישה לכספי הלקוח',
      'ברירת המחדל לעסקים בישראל היא',
      'מבלי לבצע בעצמכם הסמכת PCI',
      'בלי שתעברו הסמכת PCI',
      'ההגשה נשמרת בסטטוס "ממתינה לתשלום"',
      'שני המיילים נשלחים מיד',
      'תאימות לחוק הגנת הפרטיות בישראל ול-GDPR',
    ]) {
      expect(page).not.toContain(claim)
    }
    expect(page).toContain('אין כאן הבטחה לסנכרון אוטומטי')
    expect(page).toContain('מנוי Formy')
    expect(page).toContain('Paddle')
    expect(page).toContain('Morning')
  })

  it('does not describe unavailable payments as an InStock offer or guaranteed setup time', () => {
    expect(page).not.toContain("'@type': 'Service'")
    expect(page).not.toContain("'@type': 'SoftwareApplication'")
    expect(page).not.toContain('InStock')
    expect(page).not.toContain('#service')
    expect(page).not.toContain('totalTime:')
    expect(page).toContain('איך בודקים התאמה לתשלום בטופס')
  })

  it('qualifies event registration before promising collection and links the eligibility guide', () => {
    expect(event).toBeTruthy()
    expect(event.subtitle).toContain('כרגע אין גבייה בתוך הטופס')
    expect(event.metaDescription).toContain('ללא תשלום')
    expect(event.sections[0].body).toContain('ILS')
    expect(event.sections[0].body).toContain('כרגע אין גבייה בתוך הטופס')
    expect(event.guideLinks).toContainEqual({
      label: 'תשלום בטופס: זמינות, זכאות העסק ומגבלות',
      to: '/features/payment-forms#eligibility',
    })
    expect(JSON.stringify(event)).not.toContain('גובה תשלום בתוך הטופס')
  })

  it('retires the payment article into the feature page', () => {
    expect(blogPosts.some(post => post.slug === 'online-payment-form-guide')).toBe(false)
    expect(JSON.stringify(blogPosts)).not.toContain('/blog/online-payment-form-guide')
  })

  // The Hebrew overlay relabels the API's fields by position, so it must keep
  // their count and order. An owned booking template is its own file.
  it.runIf(!isOwnedTemplateSlug(BOOKING))('keeps booking field positions and removes generic-field card capture instructions', () => {
    expect(booking.structure.properties).toHaveLength(11)
    expect(booking.structure.properties[5].select?.options).toHaveLength(4)
    const field = booking.structure.properties[8]
    expect(field.name).toBe('תשלום והמשך טיפול')
    expect(field.help).toContain('אין להזין מספר כרטיס או CVV בשדה טקסט')
    expect(field.placeholder).toContain('ללא פרטי כרטיס')
    expect(field).not.toHaveProperty('type')
    expect(field).not.toHaveProperty('id')
    expect(booking.structure.submit_button_text).toBe('שליחת בקשה לפגישה')
  })

  it('keeps the booking template from taking card details or promising a payment', () => {
    expect(JSON.stringify(booking.structure)).toContain('אין להזין מספר כרטיס או CVV בשדה טקסט')
    expect(booking.structure.submitted_text).toContain('אין בכך אישור למועד או לתשלום')
    // In-form payment is not served today, so the booking page names the free
    // route (a payment link) instead of an eligibility check for a charge.
    expect(booking.description).toContain('כרגע אין גבייה בתוך הטופס')
    expect(booking.description).not.toContain('Stripe')
    expect(booking.seo_description).toContain('גבייה בתוך הטופס אינה זמינה כעת')
  })

  it('keeps integration cards and FAQ within the one-time eligible-account scope', () => {
    expect(page).toContain('id="eligibility"')
    expect(page).toContain('תשלום חד-פעמי')
    expect(page).not.toContain('אפשר להגדיר תשלומים חוזרים')
    // /integrations names in-form payment only in its "not available" list
    // while payments are off, and the retired Stripe guide is gone from it.
    expect(integrationMeta[stripeSlug]).toBeUndefined()
    expect(integrationFaqs[stripeSlug]).toBeUndefined()
    expect(INTEGRATION_ENTRIES.some((entry) => entry.guide === stripeSlug)).toBe(false)
    expect(resolveIntegrationLimits({ flags: { payments: { enabled: false } } }).find((limit) => limit.id === 'no-payments')?.guide).toBeNull()
    expect(resolveIntegrationLimits({ flags: { payments: { enabled: true } } }).some((limit) => limit.id === 'no-payments')).toBe(false)
  })

  // payments.enabled is off in production, so the page describes the
  // business's own payment page instead of offering an in-form charge.
  it('answers with what works while in-form payment is off', () => {
    expect(page).toContain('אפשר לאסוף בטופס את פרטי ההרשמה ולשלוח את הלקוח לעמוד התשלום של העסק')
    expect(page).toContain('Formy עצמה לא מפיקה קבלות')
    expect(page).not.toContain('/img/pages/welcome/product-cover.jpg')
  })

  it('shows in its hero only what exists: a thank-you message that links to the business\'s own payment page', () => {
    // The hero is a real capture (SEO + GEO plan item #34), not the coded
    // illustration: while in-form charging is off, it shows the path every
    // plan has, and says so in its caption.
    const hero = FEATURE_HERO_SCREENSHOTS['/features/payment-forms']
    expect(page).toContain("const heroShot = FEATURE_HERO_SCREENSHOTS['/features/payment-forms']")
    expect(page).not.toContain('formy-product-proof')
    expect(hero.alt).toContain('עמוד התשלום של המאפייה של נועה')
    expect(hero.alt).not.toMatch(/סליקה|כרטיס אשראי|Stripe/)
    expect(hero.caption).toContain('כשאין גבייה בתוך הטופס')
    expect(hero.caption).toContain('מ-Lite')
    expect(hero.caption).toContain('נתונים בדויים')
  })

  it('documents deployment prerequisites without confusing subscription checkout with acquiring', () => {
    const docs = read('../docs/configuration/oauth-setup.mdx')
    const stripe = docs.split('## Stripe OAuth')[1].split('## Telegram OAuth')[0]
    for (const term of [
      'payments.enabled=true', 'self-hosted', 'STRIPE_KEY', 'STRIPE_SECRET',
      'STRIPE_REDIRECT_URL', 'read_write', 'direct charges', 'Paddle',
      'annual', 'Morning',
    ]) {
      expect(stripe).toContain(term)
    }
    expect(stripe).not.toContain('Formy handles these automatically')
    expect(docs).not.toContain('Stripe and Telegram do not need per-URI')
  })
})
