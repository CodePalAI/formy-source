import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import AnswerSentence from '~/components/studio/map/AnswerSentence.vue'

/**
 * A question asked in both languages says so (R4 #1): how many in each, the
 * Arabic wording beside the Hebrew one, changeable like any word, and
 * «רק בעברית» / «רק בערבית» among the conditions.
 */
const stubs = {
  UIcon: true,
  UPopover: { props: ['open'], template: '<span><slot /><span v-if="open" class="popover-content"><slot name="content" /></span></span>' },
  UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">' },
  UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}</button>' },
  UCheckbox: true,
}

const query = {
  all: [{ phrase: 'המוסד לביטוח לאומי', morphology: 'he_definite_np', equivalents: [{ language: 'ar', phrase: 'مؤسسة التأمين الوطني', count: 106 }] }],
  any: [],
  variants_of: null,
  filters: {},
}

describe('AnswerSentence in Hebrew and Arabic', () => {
  it('says how many in each language, and the Arabic wording as a word of its own', async () => {
    const wrapper = await mountSuspended(AnswerSentence, {
      props: { query, count: 626, byLanguage: { he: 500, ar: 100, both: 26 }, languagesText: '626 טפסים: 500 בעברית · 100 בערבית · 26 בשתי השפות' },
      global: { stubs },
    })
    // Each form once, in three parts, and the count not said twice (the sentence leads with it)
    const split = wrapper.find('[data-testid="studio-answer-languages"]').text()
    expect(split).toContain('studio.sentence.split_he')
    expect(split).toContain('studio.sentence.split_both')
    expect(split).not.toContain('626')
    const arabic = wrapper.find('[data-testid="studio-sentence-equivalent-has-0"]')
    expect(arabic.find('bdi').attributes('lang')).toBe('ar')
    expect(arabic.text()).toContain('مؤسسة التأمين الوطني')
  })

  it('changes the Arabic wording and asks again without the model', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query, count: 626 }, global: { stubs } })
    await wrapper.find('[data-testid="studio-sentence-equivalent-has-0"]').trigger('click')
    // The popover opens through its own update; open it as the component does
    ;(wrapper.vm as any).setOpenEquivalent({ key: 'has:המוסד לביטוח לאומי', indices: [0] }, { index: 0, phrase: 'مؤسسة التأمين الوطني' }, true)
    await wrapper.vm.$nextTick()
    await wrapper.find('.popover-content input').setValue('التأمين الوطني')
    await wrapper.find('.popover-content form').trigger('submit')
    const sent = wrapper.emitted('rerun')?.[0]?.[0] as any
    expect(sent.all[0].equivalents).toEqual([{ language: 'ar', phrase: 'التأمين الوطني' }])
  })

  it('says no split once the question is narrowed to one language, nor "in both" when none', async () => {
    const narrowed = await mountSuspended(AnswerSentence, { props: { query: { ...query, languages: ['ar'] }, count: 3, byLanguage: { he: 0, ar: 3, both: 0 }, languagesText: '3 טפסים בערבית' }, global: { stubs } })
    expect(narrowed.find('[data-testid="studio-answer-languages"]').exists()).toBe(false)
    const plain = await mountSuspended(AnswerSentence, { props: { query, count: 4, byLanguage: { he: 1, ar: 3, both: 0 } }, global: { stubs } })
    expect(plain.find('[data-testid="studio-answer-languages"]').text()).not.toContain('split_both')
  })

  it('narrows to one language from «+ תנאי»', async () => {
    const wrapper = await mountSuspended(AnswerSentence, { props: { query, count: 626 }, global: { stubs } })
    ;(wrapper.vm as any).setOpen('add', true)
    await wrapper.vm.$nextTick()
    await wrapper.find('[data-testid="studio-sentence-only-ar"]').trigger('click')
    expect((wrapper.emitted('rerun')?.[0]?.[0] as any).languages).toEqual(['ar'])
  })
})
