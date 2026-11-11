import { describe, expect, it } from 'vitest'
import { localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { NOINDEXED_TEMPLATE_SLUGS } from '~/lib/seo/indexability-contract.js'
import { propertiesPlanRestriction } from '~/lib/forms/block-plan-gates.js'
import { conditionsMet, hasCompleteConditions, hasIncompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import { buildTemplateSitemapEntries } from '~/lib/templates/template-sitemap-entries.js'

// The page makes promises about the form under it: how many questions, which
// settings are off, what the business-number check does. Each test reads the
// form and the page from the same file, so neither can change alone.
type Item = Record<string, any>

const slug = 'vendor-registration-form-template'
const page: Item = localizeTemplateForLocale({ slug })
const structure: Item = page.structure
const properties: Item[] = structure.properties
const byId: Record<string, Item> = Object.fromEntries(properties.map(property => [property.id, property]))
const inputs = properties.filter(property => !property.type.startsWith('nf-'))
const faq = (question: string): string =>
  page.questions.find((item: Item) => item.question.includes(question))?.answer ?? ''

const freeWorkspace = { id: 1, plan_tier: 'free', ...FALLBACK_PLAN_MATRIX.tiers.free }

// Every template page the site publishes, read as template-page-files.test.ts
// reads it. A template with no local record (an API row with a Hebrew file of
// its own) is published too, and so is a noindexed one outside the sitemap.
const published = new Set([
  ...buildTemplateSitemapEntries({ templateContent: ownTemplateContentHe })
    .map((entry: Item) => entry.url.replace(/^\/templates\//, '')),
  ...NOINDEXED_TEMPLATE_SLUGS,
])

describe('vendor registration template', () => {
  it('keeps the settings its page describes', () => {
    // "הטופס לא שומר טיוטה בדפדפן, כי יש בו פרטי חשבון בנק"
    expect(page.description).toContain('לא שומר טיוטה בדפדפן')
    expect(structure.auto_save).toBe(false)
    expect(structure.enable_partial_submissions).toBe(false)
    // "השאירו כבויה גם את עריכת התגובות": an edit link could change the bank account.
    expect(page.description).toContain('השאירו כבויה גם את עריכת התגובות')
    expect(structure.editable_submissions).toBe(false)
    expect(structure.re_fillable).toBe(false)
    expect(page.description).toContain('בדיקת reCAPTCHA')
    expect(structure.use_captcha).toBe(true)
    expect(structure.captcha_provider).toBe('recaptcha')
    expect(structure.max_submissions_count).toBeNull()
  })

  it('has the number of questions the page states, and fits the free plan', () => {
    const required = inputs.filter(property => property.required)
    expect(page.description).toContain(`בטופס ${inputs.length} שאלות בחמישה חלקים, כולן בעמוד אחד`)
    expect(page.description).toContain(`${required.length} מהן חובה`)
    const headings = properties.filter(property => property.type === 'nf-text' && property.content.includes('<h3>'))
    expect(headings).toHaveLength(5)
    expect(properties.some(property => property.type === 'nf-page-break')).toBe(false)

    const freeAnswer = faq('במסלול החינמי')
    expect(freeAnswer).toContain(`יש בה ${inputs.length} שאלות`)
    expect(freeAnswer).toContain(`עד ${freeWorkspace.limits.fields_per_form} שאלות בטופס`)
    // A published copy on a free workspace hits no plan gate: no paid field
    // type, and not over the question cap.
    expect(propertiesPlanRestriction(properties, { visibility: 'public', properties: [] }, freeWorkspace)).toBeNull()
  })

  it('stops a supplier who is already registered from registering again', () => {
    const taxId = byId['vr-tax-id']
    expect(taxId.required).toBe(true)
    // "תבנית של תשע ספרות"
    expect(taxId.input_mask).toBe('9'.repeat(9))
    const conditions = taxId.validation.error_conditions.conditions
    expect(hasCompleteConditions(conditions)).toBe(true)
    expect(hasIncompleteConditions(conditions)).toBe(false)
    expect(conditions.children).toEqual([
      expect.objectContaining({
        identifier: taxId.id,
        value: expect.objectContaining({
          operator: 'does_not_exist_in_submissions',
          property_meta: { id: taxId.id, type: 'text' },
        }),
      }),
    ])
    // "ומציג לו שהמספר כבר רשום ושעליו להתקשר אליכם"
    expect(faq('ספק שכבר רשום')).toContain('שהמספר כבר רשום')
    expect(taxId.validation.error_message).toContain('כבר רשום')
    expect(taxId.validation.error_message).toContain('התקשרו')
  })

  it('takes a branch number of up to three digits and nothing else', () => {
    const branch = byId['vr-branch']
    const conditions = branch.validation.error_conditions.conditions
    expect(hasCompleteConditions(conditions)).toBe(true)
    expect(hasIncompleteConditions(conditions)).toBe(false)
    for (const child of conditions.children) {
      expect(child.identifier).toBe(branch.id)
      expect(child.value.property_meta).toEqual({ id: branch.id, type: 'text' })
    }
    // The server runs the pattern with the u modifier, where \d also matches
    // Arabic-Indic digits, so the digits are spelled [0-9].
    expect(conditions.children.map((child: Item) => child.value.value).join('')).not.toContain('\\d')

    // The conditions describe a valid answer; a submission that misses them is refused.
    const valid = (value: string) => conditionsMet(conditions, { [branch.id]: value })
    for (const value of ['612', '12', '7', '054']) expect(valid(value), value).toBe(true)
    for (const value of ['61a', '1234', '', ' 61', '٦١٢', '۶۱۲']) expect(valid(value), value).toBe(false)
    expect(branch.max_char_limit).toBe(3)
    expect(branch.validation.error_message).toContain(`עד ${branch.max_char_limit} ספרות`)
  })

  it('shows the billing contact only when the supplier says there is one', () => {
    const toggle = byId['vr-billing-separate']
    expect(toggle.type).toBe('checkbox')
    const gated = properties.filter(property => property.logic?.conditions?.children
      ?.some((child: Item) => child.identifier === toggle.id))
    expect(gated.map(property => property.type)).toEqual(['text', 'phone_number', 'email'])
    for (const field of gated) {
      expect(field.hidden, field.id).toBe(true)
      expect(field.required, field.id).not.toBe(true)
      expect(field.logic.actions, field.id).toContain('show-block')
      expect(conditionsMet(field.logic.conditions, { [toggle.id]: true }), field.id).toBe(true)
      expect(conditionsMet(field.logic.conditions, { [toggle.id]: false }), field.id).toBe(false)
    }
    // "השדות שלו מופיעים רק כשמסמנים שיש כזה, ואז השם והמייל שלו הם חובה"
    expect(page.description).toContain('ואז השם והמייל שלו הם חובה')
    expect(gated.filter(field => field.logic.actions.includes('require-answer')).map(field => field.type))
      .toEqual(['text', 'email'])
  })

  it('lists Israeli banks by code in a dropdown, with a way to name another', () => {
    const bank = byId['vr-bank']
    expect(bank.required).toBe(true)
    const codes = bank.select.options.map((option: Item) => option.name.match(/\((\d{2})\)$/)?.[1])
    expect(codes).toEqual(['12', '10', '11', '17', '20', '31', '54', '09'])
    // Eight banks and an "other" are a dropdown on a phone, not a column of radio buttons.
    expect(bank.without_dropdown).not.toBe(true)
    expect(bank.allow_other).toBe(true)
    expect(page.description).toContain(`הבנק מתוך רשימה עם "${bank.other_label}"`)
    expect(page.description).toContain('ורשימת הבנקים היא של בנקים בישראל')
  })

  it('ends with the privacy notice and asks for no marketing consent', () => {
    // "בסוף הטופס יש הודעה על איסוף המידע"
    expect(page.description).toContain('בסוף הטופס יש הודעה על איסוף המידע')
    const notice = properties[properties.length - 1]
    expect(notice.type).toBe('nf-text')
    // Section 11 of the Privacy Protection Law: whether the law requires the
    // data, what it is for, who collects it, who else receives it, and the
    // right to see and correct it.
    for (const part of ['החוק לא מחייב', 'כדי לפתוח לכם כרטיס ספק', '[שם הארגון]', 'הפרטים יגיעו', 'לעיין', 'לתקן']) {
      expect(notice.content, part).toContain(part)
    }
    expect(page.description).toContain('אין בטופס בקשת הסכמה לדיוור')
    const checkboxes = properties.filter(property => property.type === 'checkbox')
    expect(checkboxes.map(property => property.id)).toEqual(['vr-billing-separate', 'vr-declaration'])
    expect(byId['vr-declaration'].required).toBe(true)
  })

  it('links the laws to the Knesset and states only what was read', () => {
    for (const lawItemId of ['2000002', '2001149', '2000722', '2000920']) {
      expect(page.description, lawItemId).toContain(`href="https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=${lawItemId}"`)
    }
    // The withholding regulations and the payments order they point to have
    // no Knesset page. Each was compared in Wikisource's consolidated copy, and
    // the page says so; no other link goes there.
    const wikisource = [...page.description.matchAll(/href="(https:\/\/he\.wikisource\.org[^"]*)"/g)].map(match => match[1])
    expect(wikisource).toEqual([
      'https://he.wikisource.org/wiki/תקנות_מס_הכנסה_(ניכוי_מתשלומים_בעד_שירותים_או_נכסים)',
      'https://he.wikisource.org/wiki/צו_מס_הכנסה_(קביעת_תשלומים_בעד_שירותים_או_נכסים_כהכנסה)',
    ])
    expect(page.description).toContain('שכולל את התיקונים עד ק״ת 8104 מ-7.11.2018')
    expect(page.description).toContain('שכולל את התיקונים עד ק״ת 8336 מ-29.1.2020')
    // Payments order s.1: the payers it lists, in its own categories.
    expect(page.description).toContain('והצו מונה את המשלמים, כמו המדינה ורשות מקומית, מי שחייב בחובת ניהול מערכת חשבונות כפולה ומי שמחזור עסקיו עלה על הסכום שבתוספת א׳ לצו.')
    // No claim without a source: what a sole trader's business number usually
    // is, or how common a fraud is.
    for (const unsourced of ['הוא בדרך כלל מספר תעודת הזהות', 'לעוסק מורשה או פטור: מספר תעודת הזהות', 'אחת ההונאות המוכרות', 'דרך מוכרת להונאה']) {
      expect(JSON.stringify(page), unsourced).not.toContain(unsourced)
    }
    expect(byId['vr-tax-id'].help).toBe('9 ספרות: ח״פ, מספר עמותה, מספר שותפות או מספר עוסק. אם חסרות ספרות, הוסיפו 0 בהתחלה.')
    // The Tax Authority's certificate service is linked, but its details wait
    // until someone reads the service itself.
    expect(page.description).toContain('href="https://taxinfo.taxes.gov.il/gmishurim/firstPage.aspx"')
    for (const detail of ['עשרה מספרים', 'אסמכתא רק', 'פעם בחודש']) {
      expect(JSON.stringify(page), detail).not.toContain(detail)
    }
    // The plans go by the names the pricing page uses.
    expect(JSON.stringify(page)).not.toMatch(/\b(Free|Lite|Basic|Pro|Unlimited)\b/)
    expect(page.description).toContain('במסלול לייט ומעלה')
  })

  it('links only to templates that exist', () => {
    const linked = [...page.description.matchAll(/href="\/templates\/([a-z0-9-]+-template)"/g)].map(match => match[1])
    expect(linked.length).toBeGreaterThan(0)
    for (const related of [...page.related_templates, ...linked]) {
      expect(published.has(related), related).toBe(true)
    }
  })
})
