import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import { AI_PROMPT_MAX_LENGTH, useAiPromptLimits } from '../../composables/forms/useAiPromptLimits.js'

/**
 * The prompt ceiling exists twice — once in the browser, once in
 * `AiRequestLimits` — and the two halves are edited independently.
 *
 * They were out of step for the whole of the product's life, and the direction
 * of the drift is what made it expensive: the client stopped at 2,000
 * characters where the server accepted 20,000, and it stopped by way of a
 * `maxlength` attribute, which truncates a paste without saying so. Twenty-two
 * percent of every prompt typed into the composer landed on exactly the cap,
 * cut mid-word, and the authors who hit it simply submitted the clipped text
 * again — being charged each time.
 *
 * A client ceiling *above* the server's is the mirror failure: no truncation,
 * but a 422 at submit. Pin them to each other so neither can move alone.
 */

const apiPath = (relative: string) => resolve(__dirname, '../../../api', relative)
const limitsSource = readFileSync(apiPath('app/Service/AI/AiRequestLimits.php'), 'utf8')

describe('AI prompt length ceiling', () => {
  it('matches the API limit exactly', () => {
    const serverMax = limitsSource.match(/MAX_PROMPT_CHARS\s*=\s*([\d_]+)\s*;/)

    expect(serverMax, 'AiRequestLimits must declare MAX_PROMPT_CHARS').not.toBeNull()
    expect(AI_PROMPT_MAX_LENGTH).toBe(Number(serverMax![1].replace(/_/g, '')))
  })

  it('reports the overshoot rather than silently trimming', () => {
    const { overBy, isOverLimit } = useAiPromptLimits()

    expect(overBy('a'.repeat(AI_PROMPT_MAX_LENGTH))).toBe(0)
    expect(isOverLimit('a'.repeat(AI_PROMPT_MAX_LENGTH))).toBe(false)
    expect(overBy('a'.repeat(AI_PROMPT_MAX_LENGTH + 340))).toBe(340)
    expect(isOverLimit('a'.repeat(AI_PROMPT_MAX_LENGTH + 1))).toBe(true)
  })

  it('warns before the ceiling, not at it', () => {
    const { isNearLimit } = useAiPromptLimits()

    expect(isNearLimit('a'.repeat(100))).toBe(false)
    expect(isNearLimit('a'.repeat(AI_PROMPT_MAX_LENGTH))).toBe(true)
    // Past the ceiling the over-limit message takes over, so the softer
    // "getting close" styling must stand down rather than compete with it.
    expect(isNearLimit('a'.repeat(AI_PROMPT_MAX_LENGTH + 1))).toBe(false)
  })
})

describe('AI prompt over-limit copy', () => {
  const locales = { en, he } as Record<string, any>

  it.each(['en', 'he'])('%s tells the author how much to remove', (locale) => {
    const composer = locales[locale].forms.create.ai.composer.prompt_over_limit
    const chat = locales[locale].editor.ai_chat.prompt_over_limit

    for (const [name, copy] of [['composer', composer], ['chat', chat]] as const) {
      expect(copy, `${locale} ${name} over-limit copy is missing`).toBeTruthy()
      // "Too long" is a complaint; "340 characters over" is an edit.
      expect(copy, `${locale} ${name} must name the overshoot`).toContain('{count}')
    }
  })
})
