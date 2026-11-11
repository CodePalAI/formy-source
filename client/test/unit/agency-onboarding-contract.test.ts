import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { localCatalogRecords } from '../support/template-content.js'
import { legacyExample } from '../support/template-ownership.js'

const page = getSolutionPage('agency-forms')
const copy = JSON.stringify(page)
const { free, lite, basic, pro, enterprise } = FALLBACK_PLAN_MATRIX.tiers

interface CatalogTemplate {
  slug: string
  structure: {
    properties: Array<{ type: string; name: string; required?: boolean }>
  }
}

const templates: CatalogTemplate[] = localCatalogRecords()

// A catalog document that the one who fills it signs, and that computes
// nothing: the supplier's own quote, which is not the customer's decision. The
// price quote while it is not Formy-owned, else the first other legacy template
// that fits. The owned price quote has no signature field, computes VAT and the
// total, and its customer signs or approves only in a signing round added to
// the form; price-quote-form-template.test.ts pins all three.
const SUPPLIER_QUOTE = legacyExample('price-quote-form-template', (_file: unknown, slug: string) => {
  const properties = templates.find(template => template.slug === slug)?.structure.properties ?? []
  return properties.filter(field => field.type === 'signature').length === 1
    && !properties.some(field => field.type === 'formula' || field.type === 'computed')
})

describe('agency intake content contract, not runtime acceptance', () => {
  it('starts with useful unsigned intake, not a mandatory signing bundle', () => {
    expect(page.intro).toContain('לא חבילת ארבעה מסמכים מוכנה או פורטל לקוחות')
    expect(page.intro).toContain('טפסים והגשות ללא חתימה הם ללא הגבלה גם בחינם')
    expect(page.intro).toContain('אין העברה אוטומטית')
    expect(page.workflow.steps).toHaveLength(4)
    expect(page.workflow.steps[0].description).toContain('ללא חתימה')
    expect(page.workflow.steps[2].description).toContain('לפני חשיפת מידע רגיש, גם לפני הבריף')
    expect(free.limits.forms).toBeNull()
    expect(free.limits.submissions_per_month).toBeNull()
    expect(free.limits.signed_submissions_limit).toBe(5)
    expect(copy).toContain('מסמך נספר פעם אחת ללא תלות במספר החותמים')
    expect(copy).toContain('עשוי לתפוס יחידה עוד לפני החלטת הלקוח')
    expect(copy).not.toMatch(/₪|עלות למסמך|תיעוד ראיות מלא|תוקף משפטי מלא/)
  })

  it('keeps the original intake useful without its optional paid file field', () => {
    const intake = templates.find(template => template.slug === 'customer-onboarding-form-template')!
    expect(intake).toBeDefined()
    expect(intake.structure.properties.some(field => field.type === 'signature')).toBe(false)
    expect(intake.structure.properties.some(field => field.type === 'email' && field.required)).toBe(true)
    expect(intake.structure.properties.filter(field => field.type === 'files')).toEqual([
      expect.objectContaining({ required: false }),
    ])
    expect(free.features.file_upload).toBe(false)
    expect(lite.features.file_upload).toBe(true)
    expect(page.workflow.steps[0].description).toContain('מסירים את שדה ההעלאה האופציונלי')
    expect(page.templateLinks[0].to).toBe('/templates/customer-onboarding-form-template')
  })

  it.runIf(SUPPLIER_QUOTE)('distinguishes the original supplier quote from a customer decision and real record', () => {
    const quote = templates.find(template => template.slug === SUPPLIER_QUOTE)!
    expect(quote).toBeDefined()
    expect(quote.structure.properties.filter(field => field.type === 'signature')).toEqual([
      expect.objectContaining({ type: 'signature' }),
    ])
    expect(quote.structure.properties.some(field => field.type === 'formula')).toBe(false)
    expect(copy).toContain('שמירת ההצעה אינה אישור הלקוח')
    expect(copy).toContain('PDF שהופק אינם הוכחת אישור לקוח')
    expect(copy).toContain('והלקוח חותם או מאשר רק בסבב חתימות שמוסיפים לטופס')
    expect(page.workflow.steps[3].description).toContain('ההגשה השנייה אינה מחליפה את הראשונה או נושאת חתימה שלה')
    expect(page.templateLinks).toContainEqual({
      label: 'תבנית הצעת מחיר להכנת הספק', to: '/templates/price-quote-form-template',
    })
  })

  it('keeps catalog branding and mail gates separate from all-surface removal', () => {
    expect(free.features.remove_branding).toBe(false)
    expect(lite.features.remove_branding).toBe(true)
    expect(lite.features.email_appearance).toBe(true)
    expect(basic.features.custom_smtp).toBe(false)
    expect(pro.features.custom_smtp).toBe(true)
    const branding = page.comparison.rows.find(row => row.label === 'הסרת קרדיט שיווקי')!
    expect(branding.before).toBe('Lite ומעלה')
    expect(branding.after).toContain('קישורי פרטיות ודיווח נשארים')
    const mail = page.comparison.rows.find(row => row.label === 'מייל ועיצוב מסמך')!
    expect(mail.before).toBe('עיצוב התראות מ-Lite; SMTP מותאם מ-Pro')
    expect(mail.after).toContain('הזמנות חתימה ומיילי סיום')
    expect(mail.after).toContain('PDF נבדק בנפרד')
  })

  it('states domain allowances without selling a currently enabled hosted connection', () => {
    expect([free, lite, basic, pro, enterprise].map(tier => tier.limits.custom_domains)).toEqual([0, 0, 1, 1, null])
    const domain = page.comparison.rows.find(row => row.label === 'דומיין בבעלותכם')!
    expect(domain.before).toContain('Basic ו-Pro — דומיין אחד לסביבת עבודה')
    expect(domain.before).toContain('Unlimited — ללא הגבלה')
    expect(domain.after).toContain('חיבור דומיין לקוח אינו זמין כעת בשירות המתארח')
    expect(domain.after).toContain('זכאות אינה DNS פעיל או תעודת HTTPS')
  })

  it('does not equate separate client records with membership-based isolation', () => {
    expect([free, lite, basic, pro, enterprise].map(tier => tier.limits.workspaces)).toEqual([1, 1, 1, null, null])
    expect([basic.limits.included_seats, pro.limits.included_seats]).toEqual([3, 10])
    expect(basic.features.team_invites).toBe(true)
    expect(lite.features.team_invites).toBe(false)
    expect(copy).toContain('תפקיד צפייה בלבד אינו מגביל אותם לרשומה של לקוח אחד')
    expect(copy).toContain('מושבים כלולים אינם מכסה חדשה לכל לקוח')
    expect(copy).toContain('אין כאן פורטל לקוחות, העברת בעלות אוטומטית או הבטחת בידוד פרטיות')
    expect(page.relatedFeatureLinks.map(link => link.to)).toContain('/features/form-branding')
    expect(page.relatedFeatureLinks.map(link => link.to)).toContain('/features/custom-domain')
  })
})
