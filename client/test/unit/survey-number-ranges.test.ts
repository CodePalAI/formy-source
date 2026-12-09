import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { solutionPages } from '../../data/seo/solution-pages.js'

// /solutions/customer-feedback-survey writes its scales as ranges ("0-10").
// A word joiner (U+2060) after the hyphen keeps each range on one line, and a
// no-break space keeps a range with its label, as in "(NPS, 0-10)". Both are
// invisible, so the data file writes them as escapes: a retyped range would
// lose its joiner with nothing to see in the diff
// (docs/seo/decision-log/2026-11-13-blank-icons.md, "B7").

const JOINER = '\u2060'
const NO_BREAK = '\u00A0'

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings)
  return []
}

describe('the customer feedback survey keeps its ranges whole', () => {
  const page = solutionPages.find(entry => entry.slug === 'customer-feedback-survey')
  const text = strings([page?.sections, page?.useCases, page?.faqs]).join('\n')

  it('joins every range in its sections, use cases and questions', () => {
    expect(page).toBeTruthy()
    expect(text.match(/\d-\d/g) ?? []).toEqual([])
    expect(text.match(new RegExp(`\\d-${JOINER}\\d`, 'g'))).toHaveLength(23)
  })

  it('keeps each scale with its label', () => {
    for (const label of ['(CSAT, 1-5)', '(NPS, 0-10)', '(CES, 1-7)', '(סולם 1-5)', '(סולם 0-10)', 'בסולם 1-5', 'בסולם 0-10', 'בסולם 1-7']) {
      const joined = label.replace(' ', NO_BREAK).replace(/(\d)-(\d)/, `$1-${JOINER}$2`)
      expect(text).toContain(joined)
    }
  })

  it('writes them as escapes, not as invisible characters', () => {
    const source = readFileSync(resolve(__dirname, '../../data/seo/solution-pages.js'), 'utf8')
    expect(source).not.toContain(JOINER)
    expect(source).not.toContain(NO_BREAK)
  })
})
