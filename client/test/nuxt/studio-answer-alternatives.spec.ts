import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerSentence from '~/components/studio/map/AnswerSentence.vue'

/**
 * «אחד מהבאים» has a verb of its own, in agreement with the count: it read
 * «טופס אחד מזכירים אחד מהבאים», «אין טפסים מזכירים…», and after a phrase
 * «…מזכירים "חתימה" מזכירים אחד מהבאים».
 */
const stubs = {
  UIcon: true,
  UPopover: { props: ['open'], template: '<span><slot /><span v-if="open" class="popover-content"><slot name="content" /></span></span>' },
  UInput: true,
  UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' },
  UCheckbox: true,
}

const any = [{ phrase: 'פקס' }, { phrase: 'דואר' }]

async function wordsBeforeAnyOf(query: Record<string, unknown>, count: number) {
  const wrapper = await mountSuspended(AnswerSentence, { props: { query: { all: [], any, variants_of: null, filters: {}, ...query }, count }, global: { stubs } })
  const words = wrapper.findAll('.sentence-word').map(word => word.text())
  const at = words.findIndex(word => word.startsWith('studio.answer.any_of'))
  expect(at).toBeGreaterThan(0)
  return words[at - 1]
}

describe('«אחד מהבאים» in the answer sentence', () => {
  it('opens the sentence with the verb the count takes', async () => {
    expect(await wordsBeforeAnyOf({}, 1)).toBe('studio.sentence.mention')
    expect(await wordsBeforeAnyOf({}, 0)).toBe('studio.sentence.mention_none')
  })

  it('joins with «וגם» after what the forms mention', async () => {
    expect(await wordsBeforeAnyOf({ all: [{ phrase: 'חתימה' }] }, 251)).toBe('studio.sentence.and')
  })

  it('says the verb again after what the forms do not mention', async () => {
    expect(await wordsBeforeAnyOf({ all: [{ not: { phrase: 'וואטסאפ' } }] }, 12)).toBe('studio.sentence.and_mention')
    expect(await wordsBeforeAnyOf({ all: [{ not: { phrase: 'וואטסאפ' } }] }, 0)).toBe('studio.sentence.and_mention_none')
  })
})
