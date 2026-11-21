// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

/**
 * A computed read-out updates while the respondent answers other questions.
 * Its status line is what a screen reader announces, so the announcement has
 * to carry the field's name: four DISC totals changing at once would otherwise
 * be read as four bare numbers with nothing to say which is which.
 */
const totalBlock = {
  id: 'total',
  name: 'סה״כ ניקוד',
  type: 'computed',
  formula: '{a} + {b}',
  display_style: 'text',
}

function mountReadout(block: Record<string, unknown>, answers: Record<string, unknown>) {
  const form = reactive(answers)
  const config = ref({ language: 'he', layout_rtl: true, properties: [block] })
  const formManager = {
    form,
    config,
    displayData: computed(() => form),
    darkMode: ref(false),
    strategy: ref({}),
  }

  return {
    form,
    wrapper: mount(BlockRenderer, {
      props: { block, formManager },
      global: {
        stubs: { UIcon: true, USkeleton: true },
        mocks: { $t: (key: string) => key },
      },
    }),
  }
}

describe('computed read-out announcements', () => {
  it('announces the value together with its name and hides the duplicate visible name', async () => {
    const { form, wrapper } = mountReadout(totalBlock, { total: 18 })

    const status = wrapper.get('[role="status"]')
    expect(status.attributes('aria-live')).toBe('polite')
    expect(status.attributes('aria-atomic')).toBe('true')
    expect(status.text()).toBe('סה״כ ניקוד 18')

    const visibleName = wrapper.findAll('.nf-computed > div').find(node => node.text() === 'סה״כ ניקוד')
    expect(visibleName?.attributes('aria-hidden')).toBe('true')

    const value = wrapper.get('.nf-computed-value')
    expect(value.text()).toBe('18')
    // A bare number stays an isolated LTR run inside the Hebrew status line.
    expect(value.attributes('dir')).toBe('ltr')
    expect(status.attributes('dir')).toBeUndefined()

    form.total = 21
    await nextTick()
    expect(wrapper.get('[role="status"]').text()).toBe('סה״כ ניקוד 21')
  })

  it('keeps the name for assistive tech when the author hides it on screen', () => {
    const { wrapper } = mountReadout({ ...totalBlock, hide_field_name: true }, { total: 7 })

    expect(wrapper.findAll('.nf-computed > div')).toHaveLength(0)
    expect(wrapper.get('[role="status"]').text()).toBe('סה״כ ניקוד 7')
  })

  it('names a read-out that is still waiting for answers', () => {
    const { wrapper } = mountReadout(totalBlock, { total: null })

    expect(wrapper.get('.nf-computed-value').text()).toBe('')
    expect(wrapper.get('[role="status"]').text()).toMatch(/^סה״כ ניקוד \S/)
  })

  it('lets an authored sentence follow the form direction', () => {
    const { wrapper } = mountReadout({ ...totalBlock, display_template: 'סה"כ לתשלום: {value} ₪' }, { total: 120 })

    const value = wrapper.get('.nf-computed-value')
    expect(value.text()).toBe('סה"כ לתשלום: 120 ₪')
    expect(value.attributes('dir')).toBeUndefined()
    expect(wrapper.get('[role="status"]').text()).toBe('סה״כ ניקוד סה"כ לתשלום: 120 ₪')
  })
})
