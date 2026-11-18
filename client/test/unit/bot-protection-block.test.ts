import { describe, it, expect } from 'vitest'

import blocksTypes from '../../data/blocks_types.json'
import { createFieldSearcher } from '../../lib/forms/field-search.js'
import {
  BOT_PROTECTION_TYPE,
  BOT_PROTECTION_APPEARANCE,
  botProtectionPaletteBlock,
  isBotProtectionEnabled,
} from '../../lib/forms/bot-protection.js'
import {
  clarificationFormSettings,
  defaultClarificationAnswers,
  isClarificationUnchanged,
  clarificationInstructions,
} from '../../lib/forms/aiClarifications.js'

const t = (key: string) => key

describe('bot protection as a palette block', () => {
  // The whole design rests on this: `blocks_types.json` lists what may appear
  // in `properties`, and roughly twenty consumers (addBlock, the drag handler,
  // plan gates, the PDF renderer, the logic editor, the mention dropdown)
  // assume every key in it is a real block. Bot protection is a boolean on the
  // form, so a fake entry there would leak into all of them.
  it('is deliberately not a block type', () => {
    expect(Object.keys(blocksTypes)).not.toContain(BOT_PROTECTION_TYPE)
  })

  it('is findable by the words an owner would actually type', () => {
    const blocks = [...Object.values(blocksTypes), botProtectionPaletteBlock(t)]
    const searcher = createFieldSearcher(blocks)
    const search = (term: string) => searcher.search(term).map((block: any) => block.name)

    for (const term of ['ספאם', 'בוטים', 'captcha', 'recaptcha', 'אימות אנושי', 'spam']) {
      expect(search(term), `"${term}" should surface bot protection`).toContain(BOT_PROTECTION_TYPE)
    }
  })

  it('carries a description, because its name does not explain the trade', () => {
    const block = botProtectionPaletteBlock(t)
    expect(block.description).toBeTruthy()
    expect(block.is_input).toBe(false)
  })

  // The palette, the fields list and the preview all draw the same icon, and
  // BlockTypeIcon reads it from the shared appearance rather than a copy.
  it('shares one appearance with BlockTypeIcon', () => {
    const block = botProtectionPaletteBlock(t)
    expect(block.icon).toBe(BOT_PROTECTION_APPEARANCE.icon)
    expect(block.bg_class).toBe(BOT_PROTECTION_APPEARANCE.bg_class)
  })

  it('reads its state off the form, not off a duplicate flag', () => {
    expect(isBotProtectionEnabled({ use_captcha: true })).toBe(true)
    expect(isBotProtectionEnabled({ use_captcha: false })).toBe(false)
    expect(isBotProtectionEnabled(null)).toBe(false)
    expect(isBotProtectionEnabled(undefined)).toBe(false)
  })
})

describe('bot protection as a clarification answer', () => {
  // The API appends this question itself; the model's schema has no
  // `form_settings` key. See BotProtectionClarification on the API side.
  const question = {
    header: 'הגנה מספאם',
    question: 'להוסיף אימות קצר?',
    kind: 'choice',
    multi_select: false,
    options: [
      { label: 'בלי אימות', recommended: true, instruction: null, undo_instruction: null },
      {
        label: 'להוסיף אימות',
        recommended: false,
        instruction: null,
        undo_instruction: null,
        form_settings: { use_captcha: true },
      },
    ],
  }

  it('opens with protection off, matching the form as generated', () => {
    const [answer] = defaultClarificationAnswers([question])
    expect(answer.optionIndexes).toEqual([0])
    expect(clarificationFormSettings([question], [answer])).toEqual({})
  })

  // Without this the answer looks like agreement with the generator: it carries
  // no instruction, so the review screen would count zero changes, say
  // "המשך" instead of "החל", and drop the setting on the floor.
  it('counts as a change even though it sends no instruction', () => {
    const answer = { optionIndexes: [1], freeText: '' }

    expect(isClarificationUnchanged(question, answer)).toBe(false)
    expect(clarificationInstructions([question], [answer])).toEqual([])
    expect(clarificationFormSettings([question], [answer])).toEqual({ use_captcha: true })
  })

  it('still reads the recommended answer as unchanged', () => {
    expect(isClarificationUnchanged(question, { optionIndexes: [0], freeText: '' })).toBe(true)
  })
})
