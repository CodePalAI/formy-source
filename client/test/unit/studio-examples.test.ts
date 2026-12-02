import { describe, expect, it } from 'vitest'
import { DEFAULT_EXAMPLES, normalizeExamples } from '~/lib/studio/examples'
import { quotePhrase } from '~/lib/studio/format'

/** The request bar's questions come from the workspace; the generic four stand in for none. */
describe('the questions to start from', () => {
  it('takes the workspace\'s own, in order, at most four, each once', () => {
    expect(normalizeExamples({ source: 'workspace', examples: [{ text_he: 'א?' }, { text_he: ' ב? ' }, { text_he: 'א?' }, { text_he: 'ג?' }, { text_he: 'ד?' }, { text_he: 'ה?' }] }))
      .toEqual(['א?', 'ב?', 'ג?', 'ד?'])
  })

  it('falls back to the generic four, which name no customer', () => {
    expect(normalizeExamples({ examples: [] })).toEqual(DEFAULT_EXAMPLES)
    expect(normalizeExamples(null)).toEqual(DEFAULT_EXAMPLES)
    const customer = /ביטוח לאומי|פקס|וואטסאפ|לוגו|8003/
    expect(DEFAULT_EXAMPLES.some(text => customer.test(text))).toBe(false)
    expect(DEFAULT_EXAMPLES).toHaveLength(4)
  })
})

describe('a phrase quoted the Israeli way', () => {
  it('wraps it in straight quotes, its gershayim kept as ״', () => {
    expect(quotePhrase('בפקס')).toBe('"בפקס"')
    expect(quotePhrase('אני הח"מ')).toBe('"אני הח״מ"')
    expect(quotePhrase('04-8812345')).toBe('"04-8812345"')
  })
})
