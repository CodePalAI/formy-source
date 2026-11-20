import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { CAPABILITY_ROWS } from '../../data/seo/capability-directory.js'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

/**
 * Next to a signature or a signed PDF, "חותמת זמן" reads as a trusted
 * timestamp, and Formy makes none. The time it stores with a signature is the
 * server's clock (StoreFormSubmissionJob, signed_at), and the submission PDF
 * prints the time the server stored the submission. S's batch 8 put "מועד
 * השליחה לפי שעון השרת" in its place on other workstreams' pages, and fixed
 * the directory's unconditional signature-image upload
 * (docs/seo/decision-log/2026-11-06-helpful-content-batch-8.md). The
 * field-trip package in [slug].vue, which that template's page file
 * overrides, now says what the file serves, so no package there names one.
 * Batch 9 gave a survey response's time the same treatment, "עם מועד
 * השליחה", and named the signing time on the signing software comparison by
 * the server's clock (docs/seo/decision-log/2026-11-07-helpful-content-batch-9.md).
 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const count = (text: string, needle: string) => text.split(needle).length - 1

const TIMESTAMP = 'חותמת זמן'
const SERVER_TIME = 'מועד השליחה לפי שעון השרת'

describe('the time stored with a signature, on other workstreams\' pages', () => {
  it('is the server\'s clock when the signed submission is stored', () => {
    expect(read('api/app/Jobs/Form/StoreFormSubmissionJob.php'))
      .toContain('\'signed_at\' => $existing[\'signed_at\'] ?? now()->toIso8601String(),')
  })

  it('/solutions/digital-forms says the server\'s time in its paper-vs-digital row', () => {
    const page = getSolutionPage('digital-forms')!
    const row = page.comparison.rows.find((item: { label: string }) => item.label === 'חתימה')!

    expect(JSON.stringify(page)).not.toContain(TIMESTAMP)
    expect(row.after).toBe(`חתימה דיגיטלית במסך, עם ${SERVER_TIME}`)
  })

  it('/features/multi-step-forms and /features/embed-forms say the server\'s time', () => {
    const multiStep = read('client/pages/features/multi-step-forms.vue')
    const embed = read('client/pages/features/embed-forms.vue')

    expect(multiStep).not.toContain(TIMESTAMP)
    expect(count(multiStep, `תיעוד IP, מכשיר ו${SERVER_TIME}`)).toBe(4)
    expect(embed).not.toContain(TIMESTAMP)
    expect(embed).toContain(`עם תיעוד של ${SERVER_TIME} ושרשרת ראיות לבדיקת עקביות`)
  })

  it('/tools says the PDF carries the server\'s time', () => {
    const tools = read('client/pages/tools/index.vue')

    expect(tools).not.toContain(TIMESTAMP)
    expect(tools).toContain(`כל הגשה הופכת ל-PDF מסודר עם ${SERVER_TIME}`)
  })

  it('the NDA template says the server\'s time in its content file and its legacy package', () => {
    const content = read('client/data/templates/content/non-disclosure-agreement-nda-request-template.json')
    const slugPage = read('client/pages/templates/[slug].vue')

    expect(content).not.toContain(TIMESTAMP)
    expect(count(content, SERVER_TIME)).toBe(3)
    expect(slugPage).toContain(`ומקבלים PDF חתום עם ${SERVER_TIME} ומסלול ביקורת.`)
    expect(slugPage).toContain(`לאחר החתימה מתקבל קובץ PDF חתום, עם הפרטים שמילא החותם ו${SERVER_TIME}.`)
  })

  it('no template package in [slug].vue names a timestamp, and the field-trip package says what its page file serves', () => {
    const slugPage = read('client/pages/templates/[slug].vue')
    const fieldTrip = JSON.parse(read('client/data/templates/pages/field-trip-permission-slip-form-template.json'))
    const sectionLine = (id: string) => fieldTrip.page_sections.find((item: { id: string }) => item.id === id).description
    const step = fieldTrip.howto.steps.find((item: { name: string }) => item.name === 'בודקים מי חסר לפני היציאה')

    expect(slugPage).not.toContain(TIMESTAMP)
    expect(slugPage).toContain(`description: '${sectionLine('field-trip-tracking')}',`)
    expect(slugPage).toContain(`description: '${sectionLine('field-trip-signature')}',`)
    expect(slugPage).toContain(`text: '${step.text}',`)
  })

  it('/blog/freelancer-vs-employee-contract says the server\'s time', () => {
    const copy = JSON.stringify(getBlogPost('freelancer-vs-employee-contract'))

    expect(copy).not.toContain(TIMESTAMP)
    expect(count(copy, SERVER_TIME)).toBe(4)
  })
})

describe('the time stored with a response, and the signing time, on batch 9\'s pages', () => {
  const SENT = 'עם מועד השליחה'

  it('is the time the response was sent, on F\'s survey pages', () => {
    const builder = JSON.stringify(getSolutionPage('online-survey-builder'))
    const feedback = JSON.stringify(getSolutionPage('customer-feedback-survey'))

    expect(builder).not.toContain(TIMESTAMP)
    expect(count(builder, SENT)).toBe(3)
    expect(feedback).not.toContain(TIMESTAMP)
    expect(feedback).toContain(`כל תשובה נאספת במקום אחד ${SENT}`)
  })

  it('is the time the answer was sent, on /blog/open-ended-survey-questions', () => {
    const copy = JSON.stringify(getBlogPost('open-ended-survey-questions'))

    expect(copy).not.toContain(TIMESTAMP)
    expect(copy).toContain(`כל תשובה נאספת בדשבורד אחד ${SENT}`)
  })

  it('is the time the form was sent, on D2\'s client feedback and warehouse check-in templates', () => {
    const feedback = read('client/data/templates/content/client-feedback-form-template.json')
    const warehouse = read('client/data/templates/content/warehouse-inventory-check-in-form-template.json')

    expect(feedback).not.toContain(TIMESTAMP)
    expect(feedback).toContain(`כל תשובה נכנסת לדשבורד אחד ${SENT}`)
    expect(warehouse).not.toContain(TIMESTAMP)
    expect(warehouse).toContain('כל קליטה נכנסת לרשימה אחת עם מועד שליחת הטופס ושם הקולט')
  })

  // The one "חותמות זמן" it had was in iForms' list, which left the post on
  // 2026-11-18 with every other iForms fact (lane H, batch H1b).
  it('/blog/digital-signature-software-israel names the signing time by the server\'s clock, and never "חותמות זמן"', () => {
    const copy = JSON.stringify(getBlogPost('digital-signature-software-israel'))

    expect(copy).not.toContain(TIMESTAMP)
    expect(copy).toContain('תיעוד ההסכמה לחתום ועל מה בדיוק, מועד החתימה לפי שעון השרת ולא רק לפי שעון הדפדפן,')
    expect(copy).toContain('זיהוי החותם, תיעוד ההסכמה, מועד החתימה לפי שעון השרת, ומנגנון')
    expect(count(copy, 'חותמות זמן')).toBe(0)
    expect(copy).not.toContain('iForms')
  })
})

describe('the signature-image upload in the capability directory', () => {
  it('says the upload starts at Lite, the lowest plan with file uploads in the plan matrix', () => {
    const row = CAPABILITY_ROWS.find((item: { id: string }) => item.id === 'signature-field')!

    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
    expect(row.line).not.toMatch(/או מעלה תמונה/)
    expect(row.line).toContain('ממסלול לייט אפשר גם להעלות תמונה של חתימה')
    expect(row.line).not.toMatch(/Free|Lite|Basic/)
    expect(row.details).toContainEqual({ feature: 'file_upload', label: 'העלאת תמונת חתימה' })
  })
})
