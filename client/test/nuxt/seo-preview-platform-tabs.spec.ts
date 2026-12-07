// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import SeoPreview from '../../components/open/forms/components/SeoPreview.vue'

// Six platform tabs do not fit the settings modal's ~19rem preview column.
// Nuxt UI's tabs shrink their triggers and truncate their labels by default,
// which in the RTL editor cut every Latin platform name from its start
// ("…ook"). The row has to scroll instead, with every label whole and the
// active underline inside the scrolling row, where it is not clipped.
//
// Nuxt UI's own components do not mount in this environment (other specs stub
// UTabs too), so the stub records what the preview asks of it; the rendered
// result was checked in a browser at 1440px and 390px.
const UTabs = {
  name: 'UTabs',
  props: ['items', 'ui', 'modelValue', 'content', 'variant', 'size'],
  template: '<div data-stub="tabs" />',
}

describe('SeoPreview platform tabs', () => {
  it('keeps every platform name whole and scrolls the row instead', async () => {
    const wrapper = await mountSuspended(SeoPreview, {
      props: { form: { title: 'טופס', properties: [] } },
      global: {
        stubs: { UTabs },
        mocks: { $t: (key: string) => key },
      },
    })

    const tabs = wrapper.findComponent({ name: 'UTabs' })
    expect(tabs.exists()).toBe(true)
    expect(tabs.props('items').map((item: { label: string }) => item.label)).toEqual(
      expect.arrayContaining(['Google', 'Facebook', 'WhatsApp', 'X', 'LinkedIn']),
    )

    const ui = tabs.props('ui') as Record<string, string>
    expect(ui.list.split(' ')).toContain('overflow-x-auto')
    expect(ui.trigger.split(' ')).toContain('shrink-0')
    expect(ui.label.split(' ')).toEqual(expect.arrayContaining(['overflow-visible', 'whitespace-nowrap']))
    expect(ui.indicator.split(' ')).toContain('bottom-0')
  })
})
