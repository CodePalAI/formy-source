// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, nextTick, reactive, ref } from 'vue'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import { resolveLiveComputedValues } from '~/lib/forms/computed/timeDifference.js'

vi.stubGlobal('useI18n', () => ({ t: key => key, locale: ref('he') }))
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))

describe('repeated calculations through the real form renderer', () => {
  it('passes live scalar definitions and computed-merged answers to every row', async () => {
    const group = {
      id: 'lines', name: 'סעיפים', type: 'repeater',
      repeater: { fields: [
        { id: 'amount', name: 'סכום', type: 'number' },
        { id: 'converted', name: 'ערך מחושב', type: 'computed', formula: '{amount} * {factor}' },
        { id: 'month', name: 'חודש', type: 'computed', formula: 'MONTH({invoice_date})' },
        { id: 'report', name: 'סכום לדוח', type: 'computed', hidden: true, formula: '-{amount}' },
      ] },
    }
    const form = reactive({ rate: 2, factor: 999, invoice_date: '2026-03-01T00:01:00+03:00', lines: [{ amount: 10 }] })
    const config = ref({ language: 'he', properties: [
      { id: 'rate', type: 'number' },
      { id: 'factor', type: 'computed', formula: '{rate} + 1' },
      { id: 'invoice_date', type: 'date' },
      group,
    ] })
    const formManager = {
      form, config,
      displayData: computed(() => ({ ...form, ...resolveLiveComputedValues(config.value, form) })),
      darkMode: ref(false), strategy: ref({}),
    }
    const wrapper = mount(BlockRenderer, {
      props: { block: group, formManager },
      global: { stubs: {
        InputWrapper: { template: '<div><slot name="label" /><slot /></div>' },
        UIcon: true, USkeleton: true,
      } },
    })
    await vi.waitFor(async () => {
      await flushPromises()
      expect(wrapper.findAll('output').map(output => output.text())).toEqual(['30', '3'])
    })
    expect(wrapper.text()).not.toContain('סכום לדוח')

    form.rate = 4
    form.invoice_date = '2026-12-31T23:59:59-08:00'
    await nextTick()
    expect(wrapper.findAll('output').map(output => output.text())).toEqual(['50', '12'])
    expect(form.lines).toEqual([{ amount: 10 }])
  })
})
