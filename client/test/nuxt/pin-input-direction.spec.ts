// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { ConfigProvider, PinInputInput, PinInputRoot } from 'reka-ui'

// Reka's PinInput, which UPinInput wraps, reads its direction from the nearest
// ConfigProvider, and that is RTL across the Hebrew app. In RTL the first box
// sits on the right, so a code typed in reading order reached the server
// reversed. A wrapper element with dir="ltr" does not change that; only the
// component's own dir prop does, which UPinInput passes through.
const inRtlApp = (rootProps: Record<string, unknown> = {}) => defineComponent({
  setup: () => () => h(ConfigProvider, { dir: 'rtl' }, () => h(
    'div',
    { dir: 'ltr' },
    h(PinInputRoot, { 'otp': true, 'type': 'number', 'data-testid': 'pin-root', ...rootProps }, () => Array.from({ length: 6 }, (_, index) => h(PinInputInput, { index }))),
  )),
})

describe('pin input direction', () => {
  it('follows the app and runs right to left even inside an LTR wrapper', () => {
    const wrapper = mount(inRtlApp())
    expect(wrapper.get('[data-testid="pin-root"]').attributes('dir')).toBe('rtl')
    wrapper.unmount()
  })

  it('runs left to right when given its own dir prop', () => {
    const wrapper = mount(inRtlApp({ dir: 'ltr' }))
    expect(wrapper.get('[data-testid="pin-root"]').attributes('dir')).toBe('ltr')
    wrapper.unmount()
  })
})
