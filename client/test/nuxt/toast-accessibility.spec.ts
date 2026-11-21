import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { ToastProvider, ToastRoot, ToastTitle, ToastViewport } from 'reka-ui'

enableAutoUnmount(afterEach)

function mountToasts() {
  return mount(defineComponent({
    setup: () => () => h(ToastProvider, { label: 'התראה', duration: Infinity }, {
      default: () => [
        h(ToastRoot, { open: true }, {
          default: () => h(ToastTitle, {}, { default: () => 'יש לתקן את השדות המסומנים' }),
        }),
        h(ToastViewport, { label: 'התראות (F8)' }),
      ],
    }),
  }), { attachTo: document.body })
}

describe('pinned Reka toast accessibility fixes', () => {
  it('retains list semantics without making tabbable focus proxies aria-hidden', async () => {
    const wrapper = mountToasts()
    await flushPromises()
    const viewport = wrapper.get('ol')
    const items = viewport.findAll('li')
    expect(items).toHaveLength(1)
    expect(items[0].attributes('role')).toBeUndefined()
    expect(items[0].attributes('aria-live')).toBe('off')
    expect(wrapper.findAll('[tabindex="0"][aria-hidden="true"]')).toHaveLength(0)
  })

  it('announces plain Hebrew text, not a serialized array', async () => {
    const wrapper = mountToasts()
    await expect.poll(() => wrapper.find('[role="alert"][aria-live="assertive"]').text()).toContain('יש לתקן את השדות המסומנים')
    const announcement = wrapper.get('[role="alert"][aria-live="assertive"]').text()
    expect(announcement).toContain('התראה')
    expect(announcement).not.toMatch(/[\[\]"]/)
  })
})
