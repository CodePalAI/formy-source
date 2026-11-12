import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import templatePageFallbacks, { ownTemplateContentHe } from '../support/template-content.js'
import { resolveInheritedProse } from '../../lib/templates/localized-template-prose.js'
import { applyTemplatePageOverride } from '../../lib/templates/template-page-override.js'

/**
 * The template pages repeated one stock pitch: copy the template, adapt it,
 * publish it with no code, and it closes on "נקודת פתיחה חזקה", under a
 * "למה ... Formy" heading or FAQ. Batch 5 of the template series deleted it
 * where it said nothing about the page's own form, and kept a sentence that
 * did (docs/seo/decision-log/2026-11-07-helpful-content-template-series-batch-5.md).
 *
 * This guard reads the text each page renders: the template's Hebrew content,
 * with its page override (data/templates/pages/<slug>.json) on top. Text an
 * override replaces is never shown, so it is not read.
 * - The closing formula appears on no page.
 * - A "למה ... Formy" section or FAQ appears only where the lists below name
 *   it. Each one that stayed says something about its page's form, or carries
 *   a claim (a plan, a law, a number, a named integration) or a link that the
 *   page's owner decides on. A new one fails here until it is listed, and that
 *   is the moment to ask whether it says anything about the form.
 */

// Pages the batch left as they are, because they are going anyway.
const LEFT_AS_THEY_ARE = new Set([
  // On hold: its merge into /features/appointment-booking waits for the owner.
  'appointment-request-form-template',
  // Open merges: their verdicts send each one to another page.
  'direct-deposit-authorization-form-template',
  'legal-petition-form-template',
  'warranty-registration-form-template',
])

const CLOSING_FORMULA = /נקודת\s+פתיחה\s+(?:חזקה|מצוינת|מקצועית|שחוסכת|שמקדמת)/
const WHY_FORMY_H2 = /<h2[^>]*>([^<]*למה[^<]*Formy[^<]*)<\/h2>/g
const WHY_FORMY_QUESTION = /^\s*למה\s.*Formy/

const KEPT_WHY_FORMY_SECTIONS = [
  ['alumni-career-development-survey-template', 'למה לבנות את הסקר ב-Formy'],
  ['alumni-testimonial-submission-form-template', 'למה כדאי לבנות את הטופס הזה ב-Formy'],
  ['bill-payment-authorization-form-template', 'למה כדאי לבנות את הטופס הזה ב-Formy'],
  ['car-sale-agreement-form-template', 'למה לחתום על זיכרון דברים דיגיטלי ב-Formy'],
  ['charitable-program-evaluation-survey-template', 'למה כדאי לבנות את הסקר ב-Formy'],
  ['client-feedback-form-template', 'למה לבנות את טופס המשוב ב-Formy'],
  ['customer-onboarding-form-template', 'למה כדאי לבנות את טופס קליטת הלקוח ב-Formy'],
  ['employment-confirmation-letter-template', 'למה להפיק אישור העסקה ב-Formy'],
  ['gaming-tournament-registration-form-template', 'למה לבנות את טופס ההרשמה ב-Formy'],
  ['garbage-collection-form-template', 'למה לבנות את טופס פינוי האשפה ב-Formy'],
  ['gym-health-declaration-form-template', 'למה לבנות את ההצהרה ב-Formy'],
  ['interactive-feedback-qr-scan-form-template', 'למה לבנות את טופס ה-QR ב-Formy'],
  ['joint-account-opening-form-template', 'למה כדאי לבנות את הטופס הזה ב-Formy'],
  ['non-disclosure-agreement-nda-request-template', 'למה ליצור ולחתום על NDA ב-Formy'],
  ['parent-teacher-conference-request-form-template', 'למה כדאי לבנות את הטופס ב-Formy'],
  ['personal-trainer-agreement-form-template', 'למה כדאי לבנות את ההסכם ב-Formy'],
  ['pest-control-log-form-template', 'למה לבנות את יומן ההדברה ב-Formy'],
  ['political-petition-form-template', 'למה לבנות את טופס העצומה ב-Formy'],
  ['product-review-template', 'למה כדאי לבנות את הטופס ב-Formy'],
  ['rental-agreement-form-template', 'למה לבנות את הסכם השכירות ב-Formy'],
  ['termination-letter-template', 'למה להפיק מכתב סיום העסקה ב-Formy'],
  ['test-drive-booking-form-template', 'למה לבנות את הטופס ב-Formy'],
  ['trade-in-valuation-request-form-template', 'למה לבנות את הטופס ב-Formy'],
  ['vehicle-damage-report-form-template', 'למה לבנות את הטופס ב-Formy'],
  ['vehicle-handover-form-template', 'למה לבנות את הטופס ב-Formy'],
  ['vehicle-inspection-checklist-form-template', "למה לבנות את הצ'ק ליסט ב-Formy"],
  ['vehicle-service-booking-form-template', 'למה לבנות את הטופס ב-Formy'],
  ['warehouse-inventory-check-in-form-template', 'למה לבנות את הטופס ב-Formy'],
].map(([slug, heading]) => `${slug}: ${heading}`)

const KEPT_WHY_FORMY_QUESTIONS = [
  ['customer-onboarding-form-template', 'למה כדאי להשתמש ב-Formy כדי ליצור טופס קליטת לקוח?'],
  ['employment-confirmation-letter-template', 'למה כדאי להפיק אישור העסקה דיגיטלי ב-Formy?'],
  ['gym-health-declaration-form-template', 'למה לבנות את הצהרת הבריאות ב-Formy?'],
  ['healthcare-provider-feedback-form-template', 'למה כדאי לבנות את טופס המשוב הזה ב-Formy?'],
  ['joint-account-opening-form-template', 'למה כדאי לבנות את הפרוטוקול ב-Formy?'],
  ['pest-control-log-form-template', 'למה כדאי לבנות את יומן ההדברה ב-Formy?'],
  ['termination-letter-template', 'למה כדאי להפיק מכתב סיום העסקה דיגיטלי ב-Formy?'],
  ['vehicle-damage-report-form-template', 'למה כדאי להשתמש ב-Formy?'],
  ['vehicle-handover-form-template', 'למה כדאי להשתמש ב-Formy?'],
  ['vehicle-inspection-checklist-form-template', 'למה כדאי להשתמש ב-Formy?'],
].map(([slug, question]) => `${slug}: ${question}`)

type Question = { question?: string, answer?: string }
type RenderedTemplate = {
  slug: string
  seo_description?: string
  short_description?: string
  description?: string
  questions?: Question[]
  intro?: string
}

const pagesDir = fileURLToPath(new URL('../../data/templates/pages/', import.meta.url))
const pageOverrides: Record<string, Record<string, unknown>> = Object.fromEntries(
  readdirSync(pagesDir)
    .filter(file => file.endsWith('.json'))
    .map(file => [file.slice(0, -'.json'.length), JSON.parse(readFileSync(`${pagesDir}${file}`, 'utf8'))]),
)

const content = ownTemplateContentHe as Record<string, Record<string, unknown>>
const fallbacks = templatePageFallbacks as Record<string, Record<string, unknown>>

const renderedTemplates: RenderedTemplate[] = Object.keys(content).sort().map((slug) => {
  const he = content[slug] || {}
  const localized = {
    slug,
    seo_description: he.seo_description,
    short_description: resolveInheritedProse(he.short_description, fallbacks[slug]?.short_description),
    description: resolveInheritedProse(he.description, fallbacks[slug]?.description),
    questions: Array.isArray(he.questions) ? he.questions : [],
  }
  const override = pageOverrides[slug]
  return { ...applyTemplatePageOverride(localized, override), intro: override?.intro as string | undefined }
})

const pagesInScope = renderedTemplates.filter(template => !LEFT_AS_THEY_ARE.has(template.slug))

const renderedText = (template: RenderedTemplate) => [
  template.seo_description,
  template.short_description,
  template.description,
  template.intro,
  ...(template.questions || []).flatMap(item => [item?.question, item?.answer]),
]
  .filter((value): value is string => typeof value === 'string')
  .join('\n')
  .replace(/<[^>]+>/g, ' ')

describe('the template pages\' stock pitch', () => {
  it('reads every template, with its page override on top', () => {
    expect(renderedTemplates.length).toBeGreaterThan(150)
    expect(Object.keys(pageOverrides).length).toBeGreaterThan(30)
    expect(renderedTemplates.filter(template => template.slug in pageOverrides).length)
      .toBe(Object.keys(pageOverrides).length)
  })

  it('closes no page on "נקודת פתיחה חזקה" or its variants', () => {
    const closing = pagesInScope
      .filter(template => CLOSING_FORMULA.test(renderedText(template)))
      .map(template => template.slug)

    expect(closing).toEqual([])
  })

  it('keeps a "למה ... Formy" section only where it says something about the page\'s form', () => {
    const sections = pagesInScope.flatMap(template =>
      [...(template.description || '').matchAll(WHY_FORMY_H2)].map(match => `${template.slug}: ${match[1].trim()}`),
    )

    expect(sections).toEqual(KEPT_WHY_FORMY_SECTIONS)
  })

  it('keeps a "למה ... Formy" FAQ only where it says something about the page\'s form', () => {
    const questions = pagesInScope.flatMap(template =>
      (template.questions || [])
        .map(item => item?.question)
        .filter((question): question is string => typeof question === 'string' && WHY_FORMY_QUESTION.test(question))
        .map(question => `${template.slug}: ${question.trim()}`),
    )

    expect(questions).toEqual(KEPT_WHY_FORMY_QUESTIONS)
  })
})
