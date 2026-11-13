import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerSentence from '~/components/studio/map/AnswerSentence.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioAnswerLine from '~/components/studio/map/StudioAnswerLine.vue'

/**
 * A phrase changed or added in the answer's sentence is sent for its Arabic
 * (POST /query `arabic_for`), as a first answer's terms are. The answer says
 * it was searched in Hebrew alone only when none came back.
 */
const stubs = {
  UIcon: true,
  UPopover: { props: ['open'], template: '<span><slot /><span v-if="open" class="popover-content"><slot name="content" /></span></span>' },
  UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">' },
  UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' },
  UCheckbox: true,
}

const bilingual = {
  all: [{ phrase: 'פקס', morphology: 'he_noun', equivalents: [{ language: 'ar', phrase: 'فاكس', count: 14 }] }],
  any: [],
  variants_of: null,
  filters: {},
}

async function edit(wrapper: any, key: string, token: any, phrase: string) {
  ;(wrapper.vm as any).setOpen(key, true, token)
  await wrapper.vm.$nextTick()
  await wrapper.find('.popover-content input').setValue(phrase)
  await wrapper.find('.popover-content form').trigger('submit')
}

describe('the sentence asks for the Arabic of what it changes', () => {
  it('sends a changed phrase for its Arabic', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query: bilingual, count: 168 }, global: { stubs } })
    await edit(wrapper, 'has:פקס', { key: 'has:פקס', phrase: 'פקס', negated: false, indices: [0], equivalents: bilingual.all[0].equivalents }, 'מספר פקס')
    const [query, options] = wrapper.emitted('rerun')?.[0] as any
    expect(query.all[0].phrase).toBe('מספר פקס')
    expect(options).toEqual({ arabicFor: ['מספר פקס'], notify: true })
  })

  it('sends nothing for the same words (the term keeps its Arabic)', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query: bilingual, count: 168 }, global: { stubs } })
    await edit(wrapper, 'has:פקס', { key: 'has:פקס', phrase: 'פקס', negated: false, indices: [0], equivalents: bilingual.all[0].equivalents }, 'פקס')
    const [query, options] = wrapper.emitted('rerun')?.[0] as any
    expect(query.all[0].equivalents).toHaveLength(1)
    expect(options).toBeUndefined()
  })

  it('sends an added phrase for its Arabic', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query: bilingual, count: 168 }, global: { stubs } })
    ;(wrapper.vm as any).setOpen('add', true)
    await wrapper.vm.$nextTick()
    await wrapper.find('.popover-content input').setValue('וואטסאפ')
    await wrapper.find('.popover-content form').trigger('submit')
    const [query, options] = wrapper.emitted('rerun')?.[0] as any
    expect(query.all.at(-1).phrase).toBe('וואטסאפ')
    expect(options).toEqual({ arabicFor: ['וואטסאפ'], notify: true })
  })

  it('does not say beforehand that a new phrase is searched in Hebrew alone', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query: bilingual, count: 168 }, global: { stubs } })
    ;(wrapper.vm as any).setOpen('add', true)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="studio-sentence-add-hebrew-only"]').exists()).toBe(false)
  })
})

describe('the answer after the sentence was edited', () => {
  const turn = (hebrewOnly: string[]) => ({
    id: 'turn-1',
    phase: 'answered',
    message: { kind: 'question', query: { ...bilingual, all: [{ phrase: 'מספר פקס', morphology: 'he_noun' }] }, count: 40, documentIds: [], hebrewOnly },
  })

  it('says a phrase was searched in Hebrew alone when no Arabic came back', async () => {
    const wrapper = await mountSuspended(StudioAnswerLine, { props: { turn: turn(['מספר פקס']) }, shallow: true })
    const notes = wrapper.findAll('[data-testid="studio-answer-hebrew-only"]')
    expect(notes).toHaveLength(1)
    expect(notes[0].text()).toContain('studio.sentence.hebrew_only_found')
  })

  it('says nothing when the Arabic came back', async () => {
    const wrapper = await mountSuspended(StudioAnswerLine, { props: { turn: turn([]) }, shallow: true })
    expect(wrapper.find('[data-testid="studio-answer-hebrew-only"]').exists()).toBe(false)
  })
})
