import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { solutionPages } from '../../data/seo/solution-pages.js'

const root = fileURLToPath(new URL('../../', import.meta.url))

/**
 * GEN-AISEARCH. Answer engines quote a passage, not a page. A page that never states plainly
 * what its subject *is* can rank perfectly well in a blue-link SERP and still be unquotable,
 * because there is no self-contained sentence to lift.
 *
 * Every solution page therefore carries a definitional Q&A. It is not decoration: the same
 * `faqs` array is the single source of truth for the visible accordion and for the FAQPage
 * JSON-LD emitted by pages/solutions/[slug].vue, so a definitional answer added here becomes
 * a structured, attributable passage rather than prose buried mid-page.
 *
 * The audit that motivated this found 15 of 18 solution pages had no definitional answer
 * anywhere in their FAQ list - they opened on a capability question ("what can I build?")
 * that only makes sense to a reader who already knows what the product category is.
 */
const DEFINITIONAL_QUESTION = /^(מה זה|מהו|מהי|מהם|מה הם|מה נחשב)/

/**
 * An answer that opens with a bare confirmation is answering the *question*, not defining the
 * *subject*. Lifted out of the page it reads as a fragment ("Yes. Formy supports...") and an
 * answer engine cannot use it, so a definitional answer must stand on its own feet.
 */
const CONTEXT_DEPENDENT_OPENER = /^(כן|לא|בהחלט|נכון|אפשר|בדיוק)[.,\s]/

/** Long enough to define the subject, short enough to be quoted whole. */
const MIN_ANSWER_LENGTH = 120
const MAX_ANSWER_LENGTH = 700

const definitionalFaq = (page: { faqs?: { question?: string, answer?: string }[] }) =>
  (page.faqs ?? []).find((faq) => DEFINITIONAL_QUESTION.test((faq.question ?? '').trim()))

describe('definitional answers for answer engines', () => {
  it('gives every solution page a definitional question', () => {
    const missing = solutionPages.filter((page) => !definitionalFaq(page)).map((page) => page.slug)

    expect(missing).toEqual([])
  })

  it('answers each definition without depending on the surrounding page', () => {
    const dependent = solutionPages
      .map((page) => ({ slug: page.slug, answer: definitionalFaq(page)?.answer ?? '' }))
      .filter((entry) => CONTEXT_DEPENDENT_OPENER.test(entry.answer.trim()))
      .map((entry) => `${entry.slug}: ${entry.answer.slice(0, 60)}`)

    expect(dependent).toEqual([])
  })

  it('keeps every definitional answer inside the quotable length band', () => {
    const offenders = solutionPages
      .map((page) => ({ slug: page.slug, answer: definitionalFaq(page)?.answer ?? '' }))
      .filter(
        (entry) =>
          entry.answer.length < MIN_ANSWER_LENGTH || entry.answer.length > MAX_ANSWER_LENGTH,
      )
      .map((entry) => `${entry.slug}: ${entry.answer.length} chars`)

    expect(offenders).toEqual([])
  })

  it('never repeats one definition across two pages', () => {
    const seen = new Map<string, string>()
    const duplicates: string[] = []

    for (const page of solutionPages) {
      const answer = definitionalFaq(page)?.answer?.trim() ?? ''
      if (!answer) continue
      const owner = seen.get(answer)
      if (owner) duplicates.push(`${page.slug} duplicates ${owner}`)
      else seen.set(answer, page.slug)
    }

    expect(duplicates).toEqual([])
  })
})

/**
 * Hebrew and Latin brand forms have to resolve to one entity. Google's site-name system and
 * every answer engine read the brand from the pages that *define* it, so the primary brand
 * owners carry the explicit Hebrew/Latin bridge. Spraying it across all 18 solution pages or
 * onto the company-about page would read as keyword stuffing without adding a second signal.
 */
describe('brand entity bridging', () => {
  const bridgingPages = ['pages/index.vue', 'pages/solutions/index.vue']

  it.each(bridgingPages)('ties the Hebrew brand to the Latin brand on %s', (relativePath) => {
    const source = readFileSync(join(root, relativePath), 'utf8')

    expect(source).toContain('פורמי')
  })

  it('keeps /about from targeting bare brand queries in metadata or H1', () => {
    const source = readFileSync(join(root, 'pages/about.vue'), 'utf8')
    const aboutFields = ['pageHeading', 'seoTitle', 'seoDescription']
      .map((field) => source.match(new RegExp(`const ${field} = '([^']*)'`))?.[1] ?? '')

    // /about is the dated fact sheet (who runs the service, prices, quotas,
    // signature boundary) that llms.txt points assistants at; it answers "who is
    // behind it" and "what does it cost", not "formy".
    expect(aboutFields).toEqual([
      'השירות בעובדות: מי עומד מאחוריו, מה הוא עושה וכמה הוא עולה',
      'אודות: מי עומד מאחורי השירות, מחירים, מכסות ואבטחה',
      'מי הקים את השירות ומי מפעיל אותו, איך הוא התחיל, ומה הוא עולה: מחירים, מכסות מסמכים חתומים, סוג החתימה, אחסון הנתונים ונגישות, עם תאריך בדיקה.',
    ])
    expect(aboutFields.join(' ')).not.toMatch(/Formy|פורמי/)
    expect(source).toContain('titleTemplate: (titleChunk) => titleChunk')
  })
})
