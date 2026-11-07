import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { getTemplatePageFallback } from '../support/template-content.js'
import { buildAuthSwitchTarget, parseAuthIntention } from '../../lib/auth/template-intent.js'

const page = getSolutionPage('forms-for-accountants')
const templateSlug = 'customer-onboarding-form-template'
const template = getTemplatePageFallback(templateSlug)

if (!page || !template) {
  throw new Error('Accountant solution and general onboarding template must exist')
}

const copy = JSON.stringify(page)

describe('accountant intake intent', () => {
  it('separates a firm-owned workflow from free official tax-form access', () => {
    expect(page.intro).toContain('המשרד יוצר את הטופס ומנהל את ההגשות')
    expect(page.intro).toContain('הלקוח ממלא את הקישור')
    expect(page.intro).toContain('PDF רשמי')
    expect(page.intro).toContain('בלי לפתוח חשבון ב-Formy')
    expect(page.guideLinks.map((link) => link.to)).toEqual(expect.arrayContaining([
      '/blog/form-116-explained',
      '/blog/form-119-explained',
    ]))
  })

  it('qualifies respondent uploads and team access in visible and search copy', () => {
    for (const value of [page.subtitle, page.metaDescription]) {
      expect(value).toContain('Free')
      expect(value).toContain('מ-Lite')
      expect(value).toContain('מ-Basic')
      expect(value).toContain('ללא חתימה')
    }
    expect(page.proof).toContain('מסמכי לקוח מ-Lite')
    expect(page.proof).toContain('צוות מ-Basic')
    expect(copy).toContain('נפרדת מהעלאת לוגו או נכס עיצוב')
    expect(copy).toContain('לא הפרדת תיקים בין עובדים')
  })

  it('labels registration and the existing template as preparation, not a ready packet', () => {
    expect(page.primaryCta).toBe('פתיחת חשבון להכנת טופס למשרד')
    expect(page.secondaryCta).toBe('עיון בתבניות להתאמה')
    expect(page.templateLinks[0]).toEqual({
      label: 'תבנית כללית לקליטת לקוח — להתאמה למשרד',
      to: `/templates/${templateSlug}`,
    })
    const links = page.templateLinks.map((link) => link.to)
    expect(new Set(links).size).toBe(links.length)
    expect(links).toEqual(expect.arrayContaining([
      '/templates/client-inquiry-service-request-form-template',
      '/templates/expense-reimbursement-form-template',
      '/templates/product-inquiry-and-quote-request-form-template',
      '/templates/price-quote-form-template',
      '/templates/account-statement-request-form-template',
      '/templates/non-disclosure-agreement-nda-request-template',
      '/templates/industries/accounting_forms',
    ]))
  })

  it('requires adapting the real optional-upload template for unsigned Free use', () => {
    const properties = template.structure.properties
    expect(properties.some((field) => field.type === 'signature')).toBe(false)
    const fileFields = properties.filter((field) => field.type === 'files' || field.type === 'file')
    expect(fileFields.length).toBeGreaterThan(0)
    expect(fileFields.every((field) => field.required !== true)).toBe(true)
    expect(template.structure.re_fillable).toBe(false)

    expect(page.sections[0].body).toContain('טפסים והגשות ללא חתימה אינם מוגבלים בכמות גם ב-Free')
    expect(page.sections[0].body).toContain('מסירים את שדה הקבצים האופציונלי')
    expect(page.workflow.steps[0].description).toContain('התצוגה המקדימה')
    expect(page.workflow.steps[0].description).toContain('מסירים את שדה הקבצים האופציונלי')
    expect(page.workflow.steps[0].description).toContain('אין חובה להוסיף חתימה')
  })

  it('keeps manual repeated requests distinct from signing reminders and a client portal', () => {
    expect(page.workflow.steps[2].description).toContain('שני פרופילי דפדפן נפרדים')
    expect(page.workflow.steps[2].description).toContain('שתי הגשות דמה שונות')
    expect(page.workflow.steps[3].title).toContain('ידנית')
    expect(page.workflow.steps[3].description).toContain('לא קישור להגשה קודמת')
    expect(copy).toContain('תזכורות לחתימה אינן תזכורות חודשיות')
    expect(copy).toContain('אינה מתמזגת אוטומטית לתיק לקוח')
  })

  it('distinguishes attachment retrieval from PDF contents and bearer access', () => {
    expect(page.sections[1].body).toContain('הורדת קובץ וייצוא PDF הם פעולות שונות')
    expect(page.sections[1].body).toContain('אין להניח שכל קובץ מצורף מוטמע ב-PDF')
    expect(page.sections[1].body).toContain('גישה למי שמחזיק בו עד לפקיעתו')
  })

  it('preserves filing and signing limits without unsupported legal or adoption claims', () => {
    expect(page.intro).toContain('אינה מגישה דיווחים לרשויות')
    expect(page.sections[3].body).toContain('אין להשתמש בה כמערכת מאושרת לטופס 101 אלקטרוני')
    expect(page.sections[3].body).toContain('לא חתימה אלקטרונית מאושרת')
    expect(copy).toContain('חתימה על נוסח ייפוי כוח אינה רישום')
    expect(copy).toContain('לא חבילה מוכנה של מסמכים נפרדים לחתימה')

    for (const unsupported of [
      'ברוב משרדי רואי החשבון',
      'כמעט תמיד',
      'מקטין משמעותית',
      'עם כל הפרטים והקבצים',
      'תיעוד ראיות מלא',
      'לרוב ההסכמים המסחריים',
      'חבילת קליטה אחת',
    ]) {
      expect(copy).not.toContain(unsupported)
    }
  })

  it('preserves explicit template intent without inventing profession or source attribution', () => {
    const genericRegistration = '/register?ref=solution_forms-for-accountants'
    expect(parseAuthIntention(genericRegistration)).toEqual({})

    const selectedTemplate = `${genericRegistration}&template=${templateSlug}`
    expect(parseAuthIntention(selectedTemplate)).toEqual({ template: templateSlug })
    // The page's own CTA ref is carried across the switch (normalised) so the
    // signup is attributed to it; nothing beyond what the URL says is added.
    expect(buildAuthSwitchTarget('register', selectedTemplate)).toEqual({
      name: 'login',
      query: { template: templateSlug, ref: 'solution_forms_for_accountants' },
    })
  })
})
