import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * How many separate responses must repeat a value before it is offered to the
 * next respondent lives in one PHP constant, and is stated to the author in two
 * locales as a word — "three", "שלוש".
 *
 * The threshold is the whole reason an author sees nothing after switching the
 * feature on: they test their own form once, no suggestion appears, and the
 * only honest explanation is this number. If the constant is ever tuned and the
 * copy is not, the product starts telling authors something untrue about the
 * one thing they need to know here.
 */
const SOURCE = readFileSync(
  resolve(__dirname, '../../../api/app/Service/Forms/PastAnswerSuggestions.php'),
  'utf8',
)

const NUMBER_WORDS: Record<number, { en: string, he: string }> = {
  2: { en: 'two', he: 'שתי' },
  3: { en: 'three', he: 'שלוש' },
  4: { en: 'four', he: 'ארבע' },
  5: { en: 'five', he: 'חמש' },
}

describe('past-answer suggestion threshold', () => {
  const threshold = Number(SOURCE.match(/MIN_OCCURRENCES\s*=\s*(\d+)/)?.[1])

  it('is a number the author-facing copy can actually name', () => {
    expect(threshold).toBeGreaterThan(0)
    expect(NUMBER_WORDS[threshold], `no spelled-out word for ${threshold}`).toBeDefined()
  })

  it('is stated on the switch itself, not only in the empty state', () => {
    // An author reads the switch before turning it on. Leaving the rule to the
    // empty state means it is only ever read by someone already confused.
    const word = NUMBER_WORDS[threshold]

    expect(he.editor.field_options.suggest_past_answers_help).toContain(word.he)
    expect(en.editor.field_options.suggest_past_answers_help).toContain(word.en)
  })

  it('is stated in the empty state, which is where the question gets asked', () => {
    const word = NUMBER_WORDS[threshold]

    expect(he.editor.field_options.suggest_past_answers_empty).toContain(word.he)
    expect(en.editor.field_options.suggest_past_answers_empty).toContain(word.en)
  })

  it('counts submissions rather than occurrences', () => {
    // Three copies of one word in a single answer is one person, not three. The
    // dedupe is what makes the number mean what the copy says it means.
    expect(SOURCE).toMatch(/array_unique|\$seen/)
  })
})
