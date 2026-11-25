import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import IntegrationEvent from '../../components/open/integrations/components/IntegrationEvent.vue'
import { formatHeDateTimeSlash } from '../../lib/formatDate.js'

const { copy } = vi.hoisted(() => ({ copy: vi.fn() }))
const copied = ref(false)
const isSupported = ref(true)
vi.mock('@vueuse/core', () => ({
  useClipboard: () => ({ copy, copied, isSupported }),
}))

const event = {
  date: '2026-09-15 09:10',
  status: 'error',
  data: { reason: '{"error":{"message":"Range exceeds grid limits. Max columns: 21"}}', status: 400 },
}
const wrappers: ReturnType<typeof mount>[] = []
function mountEvent(value: { id?: number; date: string; created_at?: string; status: string; data: Record<string, unknown> } = event) {
  const wrapper = mount(IntegrationEvent, {
    props: { event: value },
    global: {
      stubs: {
        UBadge: { props: ['label'], template: '<span>{{ label }}</span>' },
        UButton: { props: ['label', 'loading'], template: '<button :disabled="loading">{{ label }}</button>' },
        UCollapsible: {
          props: ['open'], emits: ['update:open'],
          template: '<div><div @click="$emit(\'update:open\', !open)"><slot /></div><slot v-if="open" name="content" /></div>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}
beforeEach(() => {
  copy.mockReset().mockResolvedValue(undefined)
  copied.value = false
  isSupported.value = true
})
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('integration technical details', () => {
  it('renders a machine-readable instant using the same local clock as submission timestamps', async () => {
    const value = { ...event, created_at: '2026-09-17T07:35:17.000000Z' }
    const wrapper = mountEvent(value)
    const time = wrapper.get('time')
    expect(time.attributes('datetime')).toBe('2026-09-17T07:35:17.000Z')
    expect(time.attributes('dir')).toBe('ltr')
    expect(time.text()).toBe(formatHeDateTimeSlash(value.created_at))
    await wrapper.get('button').trigger('click')
    expect(JSON.parse(wrapper.get('pre').text())).toEqual(value)
  })

  it('does not display a fabricated time for malformed data', () => {
    const wrapper = mountEvent({ ...event, date: 'bad time' })
    expect(wrapper.find('time').exists()).toBe(false)
    expect(wrapper.text()).toContain('integrations.events.time_unavailable')
  })

  it('keeps raw errors out of the initial view and expands them as text in LTR', async () => {
    const wrapper = mountEvent()
    expect(wrapper.text()).toContain('integrations.events.messages.sheets_grid')
    expect(wrapper.find('pre').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(event.data.reason)
    await wrapper.get('button').trigger('click')
    expect(JSON.parse(wrapper.get('pre').text())).toEqual(event)
    expect(wrapper.get('pre').attributes('dir')).toBe('ltr')
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('pre').exists()).toBe(false)
  })

  it('copies the recorded date, status and diagnostics', async () => {
    const wrapper = mountEvent()
    await wrapper.get('button').trigger('click')
    await wrapper.findAll('button')[1].trigger('click')
    await flushPromises()
    expect(copy).toHaveBeenCalledWith(JSON.stringify(event, null, 2))
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('includes the stable run ID in copied support diagnostics', async () => {
    const value = { ...event, id: 17 }
    const wrapper = mountEvent(value)
    await wrapper.get('button').trigger('click')
    await wrapper.findAll('button')[1].trigger('click')
    await flushPromises()
    expect(JSON.parse(copy.mock.calls[0][0])).toEqual(value)
  })

  it.each(['denied', 'unsupported'])('reports clipboard %s without claiming success', async failure => {
    if (failure === 'unsupported') isSupported.value = false
    else copy.mockRejectedValueOnce(new Error('Clipboard denied'))
    const wrapper = mountEvent()
    await wrapper.get('button').trigger('click')
    await wrapper.findAll('button')[1].trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('integrations.events.copy_failed')
    expect(wrapper.text()).not.toContain('integrations.events.copied')
  })

  it('renders provider HTML as inert diagnostic text', async () => {
    const wrapper = mountEvent({ ...event, data: { status: 500, reason: '<img src=x onerror=alert(1)>' } })
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.get('pre').text()).toContain('<img src=x onerror=alert(1)>')
  })

  it('does not offer empty technical details', () => {
    const wrapper = mountEvent({ ...event, data: {} })
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
