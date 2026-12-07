// @vitest-environment nuxt
//
// A number-mode computed value in the submissions table (and the cards,
// overview and answer reader, which share the cell). The cell keeps the
// table's direction so the number lines up under its own header; only the
// value is isolated left-to-right. With `dir="ltr"` on the cell block, a
// Hebrew table showed every score at the cell's far edge, under the next
// column's header (DISC responses: D/I/S scores read under I/S/C).

import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenComputed from '../../components/open/tables/components/OpenComputed.vue'

enableAutoUnmount(afterEach)
afterEach(() => {
  document.body.innerHTML = ''
})

function mountInRtlRow(props: Record<string, unknown>) {
  const row = document.createElement('div')
  row.setAttribute('dir', 'rtl')
  document.body.appendChild(row)
  const wrapper = mount(OpenComputed, {
    props,
    attrs: { class: 'border-neutral-100' },
    attachTo: row,
  })
  return { row, wrapper }
}

describe('computed cell in an RTL table', () => {
  it('isolates a plain score without turning the cell left-to-right', () => {
    const { row, wrapper } = mountInRtlRow({
      property: { id: 'score_d', type: 'computed', mode: 'number' },
      value: 6,
    })

    expect(wrapper.attributes('dir')).toBeUndefined()
    expect(wrapper.element.closest('[dir]')).toBe(row)
    expect(wrapper.classes()).toContain('border-neutral-100')
    expect(wrapper.attributes('title')).toBe('6')

    const value = wrapper.get('span')
    expect(value.attributes('dir')).toBe('ltr')
    expect(value.text()).toBe('6')
  })

  it('leaves a worded value in the table direction', () => {
    const { wrapper } = mountInRtlRow({
      property: {
        id: 'total',
        type: 'computed',
        mode: 'number',
        display_template: 'סה"כ {value} נקודות',
      },
      value: 18,
    })

    expect(wrapper.find('[dir]').exists()).toBe(false)
    expect(wrapper.attributes('dir')).toBeUndefined()
    expect(wrapper.text()).toBe('סה"כ 18 נקודות')
  })
})
