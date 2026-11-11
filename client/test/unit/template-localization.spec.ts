import { describe, expect, it } from 'vitest'
import templatePageFallbacks, { localizeTemplateForLocale, templateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug, legacyExample } from '../support/template-ownership.js'

// A template as its Hebrew page renders it (lib/templates/template-localization.js).
const localizeTemplate = localizeTemplateForLocale

const templateUserCopyKeys = new Set([
  'closed_text',
  'content',
  'description',
  'editable_submissions_button_text',
  'error_message',
  'focused_next_button_text',
  'help',
  'label',
  'max_submissions_reached_text',
  'name',
  'next_btn_text',
  'placeholder',
  'previous_btn_text',
  're_fill_button_text',
  'submit_button_text',
  'submitted_text',
  'text',
  'title',
])

const allowedLatinOnlyTemplateValues = new Set([
  'Activepieces',
  'API',
  'CAPTCHA',
  'CRM',
  'CSS',
  'CSV',
  'Discord',
  'Facebook',
  'Facebook Gaming',
  'Formy',
  'GitHub',
  'Google',
  'Google Forms',
  'Google Sheets',
  'HTML',
  'Instagram',
  'JSON',
  'LinkedIn',
  'NPS',
  'Nintendo Switch',
  'Notion',
  'OAuth',
  'PDF',
  'PayPal',
  'PlayStation',
  'Slack',
  'SSO',
  'Stripe',
  'Telegram',
  'Typeform',
  'URL',
  'UUID',
  'WhatsApp',
  'Xbox',
  'YouTube',
  'Zapier',
  'n8n',
])

function findLatinOnlyTemplateCopy(value: unknown, path = ''): Array<[string, string]> {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findLatinOnlyTemplateCopy(item, `${path}.${index}`))
  }
  if (!value || typeof value !== 'object') return []

  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
    const childPath = path ? `${path}.${key}` : key
    if (typeof child !== 'string' || !templateUserCopyKeys.has(key)) {
      return findLatinOnlyTemplateCopy(child, childPath)
    }

    const plainText = child.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ').trim()
    if (!/[A-Za-z]{2,}/.test(plainText) || /[\u0590-\u05FF]/.test(plainText)) return []
    if (allowedLatinOnlyTemplateValues.has(plainText)) return []
    if (/^(?:https?:\/\/|mailto:|tel:)/i.test(plainText)) return []
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(plainText)) return []
    if (/^[A-Z0-9][A-Z0-9._\/-]{1,15}$/.test(plainText)) return []

    return [[childPath, child]]
  })
}

const affectedIndexedTemplateSlugs = [
  'appointment-request-form-template',
  'alumni-testimonial-submission-form-template',
  'alumni-awards-nomination-template',
  'customer-complaint-form-template',
  'field-trip-permission-slip-form-template',
  'purchase-order-form-template',
  'student-absence-reporting-form-template',
  'performance-evaluation-form-template',
  'customer-feedback-and-survey-form-template',
  'employee-feedback-and-satisfaction-survey-template',
  'newsletter-subscription-and-updates-preferences-template',
  'direct-deposit-authorization-form-template',
  'player-feedback-and-bug-report-template',
  'tutoring-request-form-template',
  'game-development-workshop-registration-template',
  'alumni-mentorship-program-application-form-template',
  'charitable-gift-receipt-request-form-template',
  'student-enrollment-application-form-template',
  'healthcare-provider-feedback-form-template',
  'customer-complaint-form-template',
  'leave-request-form-template',
]

// Each merge rule is shown on a template whose Hebrew content file uses it. A
// Formy-owned template's file is its whole page and merges nothing, so the
// example is a template that is not owned yet, and a rule no template uses any
// more skips. Cases that pin one template's legacy copy run while it is not
// owned: an owned template's copy is held by the content rules and its own spec.
const NAMED = legacyExample('form-101', file => typeof file.he?.name === 'string')
const DOWNLOAD_GAP = legacyExample('form-1345', file => file.he
  && file.he.download_url === undefined && file.he.download_label === undefined)
const NULL_CTA = legacyExample('committee-election-protocol-form-template', file => file.he?.fill_cta_url === null)
const FAQ = legacyExample('client-feedback-form-template', file => file.he?.questions?.length > 0)
const RESPONDENT = legacyExample('activepieces-lead-capture-automation-template', ({ he }) => (
  typeof he?.structure?.title === 'string'
  && typeof he.structure.submit_button_text === 'string'
  && typeof he.structure.properties?.[0]?.name === 'string'
  && he.structure.properties[0].type === undefined
))
const METADATA_ONLY = legacyExample('form-501', file => typeof file.he?.name === 'string' && file.he.structure === undefined)
const FORM_101 = 'form-101'
const PRODUCT_INQUIRY = 'product-inquiry-and-quote-request-form-template'

describe('template localization', () => {
  it.runIf(NAMED)('localizes without a component instance for deferred create-route loading', () => {
    const localized = localizeTemplateForLocale({
      slug: NAMED,
      name: 'English fallback',
      structure: { properties: [] },
    }, 'he')

    expect(localized.name).toBe(templateContentHe[NAMED].name)
  })

  it('has no Hebrew page for a slug the catalog does not know', () => {
    expect(localizeTemplateForLocale({ slug: 'missing' }, 'he')).toBeNull()
  })

  it.runIf(!isOwnedTemplateSlug(FORM_101))('applies evergreen Form 101 SEO fields and the separate employer CTA', () => {

    const localized = localizeTemplate({
      slug: FORM_101,
      name: 'Form 101',
      short_description: 'English fallback',
      description: 'English fallback',
      fill_cta_url: 'https://example.com/external-form',
      structure: {
        properties: [],
      },
    })

    expect(localized.name).toBe('טופס 101 - הורדה והסבר')
    expect(localized.seo_title).toBe('טופס 101 להדפסה - PDF רשמי להורדה חינם')
    expect(localized.seo_description).toContain('טופס 101 להדפסה')
    expect(localized.description).toContain('מהו טופס 101 ומתי מגישים אותו')
    expect(localized.description).toContain('מה בודקים לפני שנת מס חדשה?')
    expect(localized.description).toContain('הורדת טופס 101 PDF להדפסה')
    expect(localized.description).toContain('איך למלא טופס 101')
    expect(localized.description).toContain('שנת המס אינה מהדורת הקובץ')
    expect(localized.description).toContain('נקודות זיכוי בטופס 101')
    expect(localized.description).toContain('עבודה נוספת או קצבה: איפה מקבלים את נקודות הזיכוי')
    expect(localized.description).toContain('מה קורה אם לא מגישים טופס 101')
    expect(localized.description).toContain('טופס 101 לגמלאים ולמקבלי פנסיה')
    expect(localized.description).toContain('טופס 101 לעובדי מדינה, שב״ס ומשרד החינוך')
    expect(localized.description).toContain('טופס 101 דיגיטלי: הפניקס, חילן ומערכות שכר')
    expect(localized.description).toContain('אילו מסמכים לצרף לטופס 101')
    expect(localized.description).toContain('עדכון טופס 101 באמצע השנה')
    expect(localized.description).toContain('/solutions/hr-forms-and-recruitment')
    expect(localized.description).toContain('https://www.gov.il/he/service/itc101')
    expect(localized.description).toContain('kolzchut.org.il')
    expect(localized.description).toContain('https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf')
    expect(localized.fill_cta_label).toBe('למעסיקים: קליטת עובדים בנפרד מטופס 101')
    expect(localized.fill_cta_url).toBe('/solutions/hr-forms-and-recruitment')
    expect(localized.download_label).toBe('הורדת טופס 101 PDF להדפסה - חינם')
    expect(localized.download_url).toBe('https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf')
    // The FAQ answers only what the body doesn't (helpful content audit, 2026-11).
    expect(localized.questions).toHaveLength(5)
    expect(localized.questions?.some((item) => item.question === 'מה ההבדל בין משכורת חודש, משרה נוספת ומשכורת חלקית בחלק ד׳?')).toBe(true)
    expect(localized.questions?.some((item) => item.question === 'התחלתי לעבוד באמצע השנה. מה מסמנים בחלק ט׳?')).toBe(true)
    expect(localized.questions?.some((item) => item.question === 'עברתי עבודה. אפשר להשתמש בטופס 101 שמילאתי אצל המעסיק הקודם?')).toBe(true)
    expect(localized.questions?.some((item) => item.question === 'מה בודקים לפני ששולחים טופס 101 למעסיק?')).toBe(true)
    expect(localized.questions?.some((item) => item.question === 'מה ההבדל בין טופס 101 לטופס 106?')).toBe(true)
    expect(localized.questions?.some((item) => item.answer.includes('31 במרץ'))).toBe(true)
  })

  it.runIf(DOWNLOAD_GAP)('inherits the base download CTA when the localized entry omits it', () => {

    // form-1345's Hebrew override carried no `download_url`, so the official
    // gov.il PDF had to come through from the base template instead of being
    // clobbered with undefined (which hid the above-the-fold download button).
    const inherited = localizeTemplate({
      slug: DOWNLOAD_GAP,
      name: 'English fallback',
      short_description: 'English fallback',
      description: 'English fallback',
      download_label: 'הורדת הטופס הרשמי PDF',
      download_url: 'https://www.gov.il/BlobFolder/service/example/he/example.pdf',
      structure: { properties: [] },
    })

    expect(inherited.download_url).toBe('https://www.gov.il/BlobFolder/service/example/he/example.pdf')
    expect(inherited.download_label).toBe('הורדת הטופס הרשמי PDF')
  })

  it.runIf(NULL_CTA)('still honours an explicit null CTA in the localized entry', () => {
    const suppressed = localizeTemplate({
      slug: NULL_CTA,
      name: 'English fallback',
      short_description: 'English fallback',
      description: 'English fallback',
      fill_cta_url: 'https://example.com/external-form',
      structure: { properties: [] },
    })

    expect(suppressed.fill_cta_url).toBeNull()
  })

  it('resolves explicit SEO metadata for affected indexed template pages', () => {

    for (const templateSlug of affectedIndexedTemplateSlugs) {
      const localized = localizeTemplate({
        slug: templateSlug,
        name: 'English fallback',
        short_description: 'English fallback',
        description: 'English fallback',
        structure: {
          properties: [],
        },
      })

      expect(localized.seo_title, `${templateSlug} seo_title`).toEqual(expect.stringMatching(/\S/))
      expect(localized.seo_description, `${templateSlug} seo_description`).toEqual(expect.stringMatching(/\S/))
    }
  })

  it.runIf(FAQ)('uses Hebrew FAQs as the full source of truth instead of keeping English tails', () => {
    const hebrew = templateContentHe[FAQ].questions
    // One English question more than the Hebrew entry has: an English tail.
    const english = [...hebrew, null].map((_, index) => ({
      question: `What is English question ${index + 1}?`,
      answer: `English answer ${index + 1}`,
    }))

    const localized = localizeTemplate({
      slug: FAQ,
      name: 'Client Feedback Form Template',
      short_description: 'English fallback',
      description: 'English fallback',
      questions: english,
      structure: {
        properties: [],
      },
    })

    expect(localized.questions).toEqual(hebrew)
    expect(JSON.stringify(localized.questions)).not.toContain('English')
  })

  it.runIf(RESPONDENT)('uses Hebrew respondent copy before a complete template enters the create flow', () => {
    const hebrew = templateContentHe[RESPONDENT].structure

    // The Hebrew entry's first property has no type of its own: it relabels
    // the API's, which it matches by id, or by position when it has none.
    const localized = localizeTemplate({
      slug: RESPONDENT,
      name: 'Lead Capture Automation Template',
      structure: {
        title: 'Lead Capture Form',
        submit_button_text: 'Submit Lead',
        properties: [
          {
            id: hebrew.properties[0].id ?? 'overview',
            type: 'rich_text',
            name: 'Template overview',
            content: '<h1>Lead capture automation</h1>',
          },
        ],
      },
    })

    expect(localized.structure.title).toBe(hebrew.title)
    expect(localized.structure.submit_button_text).toBe(hebrew.submit_button_text)
    expect(localized.structure.properties[0].name).toBe(hebrew.properties[0].name)
    expect(localized.structure.properties[0].type).toBe('rich_text')
    expect(localized.structure.language).toBe('he')
    expect(localized.structure.layout_rtl).toBe(true)
    expect(JSON.stringify(localized.structure)).toMatch(/[\u0590-\u05ff]/)
  })

  it.runIf(METADATA_ONLY)('does not expose an English form structure for metadata-only Hebrew entries', () => {

    // The fixture must be a catalog slug whose Hebrew entry authors no
    // `structure` of its own, so the localizer has to decide what to do with
    // the upstream English one. It used to be client-feedback-form-template,
    // until that page was given a curated Hebrew preview of its own; it is now
    // the first such slug that is not owned, preferring form-501. The case
    // guards against leaking English fields onto a Hebrew page.
    const localized = localizeTemplate({
      slug: METADATA_ONLY,
      name: 'Employer Annual Report Form',
      structure: {
        title: 'Employer Annual Report',
        submit_button_text: 'Submit Report',
        properties: [{ id: 'name', type: 'text', name: 'Your name' }],
      },
    })

    expect(localized.name).toBe(templateContentHe[METADATA_ONLY].name)
    expect(localized.structure).toBeNull()
  })

  it('keeps every effective fallback template free of untranslated respondent copy', () => {
    const findings = Object.entries(templatePageFallbacks).flatMap(([slug, template]) => {
      const localized = localizeTemplate(template)
      if (!localized?.structure) return []

      return findLatinOnlyTemplateCopy(localized.structure, slug)
    })

    expect(findings).toEqual([])
  })

  it('removes templates without Hebrew content from localized output', () => {

    const localized = localizeTemplate({
      slug: 'template-without-hebrew-content',
      name: 'English template',
      questions: [
        {
          question: 'What is this template for?',
          answer: 'English answer',
        },
      ],
      structure: {
        properties: [],
      },
    })

    expect(localized).toBeNull()
  })

  it.runIf(!isOwnedTemplateSlug(PRODUCT_INQUIRY))('resolves Hebrew FAQ content for the canonical product-inquiry template', () => {

    const localized = localizeTemplate({
      slug: PRODUCT_INQUIRY,
      name: 'Product Inquiry and Quote Request Form Template',
      short_description: 'English fallback',
      description: 'English fallback',
      questions: [
        {
          question: 'When should I use this product inquiry form?',
          answer: 'English answer',
        },
      ],
      structure: {
        properties: [],
      },
    })

    expect(localized.name).toBe('תבנית לטופס בירור מוצר ובקשת הצעת מחיר')
    expect(localized.questions?.length).toBeGreaterThanOrEqual(5)
    expect(localized.questions?.some((item) => item.question === 'מתי נכון להשתמש בטופס בירור מוצר ובקשת הצעת מחיר?')).toBe(true)
  })
})
