import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, toValue } from 'vue'
import IntegrationEventsModal from '../../components/open/integrations/components/IntegrationEventsModal.vue'

const { query, retry } = vi.hoisted(() => ({ query: vi.fn(), retry: vi.fn() }))
const data = ref<{ id: number }[]>([])
const isError = ref(false)
const isFetching = ref(false)

vi.mock('~/composables/query/forms/useFormIntegrations.js', () => ({
  useFormIntegrations: () => ({ integrationEvents: query }),
}))

const wrappers: ReturnType<typeof mount>[] = []
function mountEvents(props = {}) {
  const wrapper = mount(IntegrationEventsModal, {
    props: { show: true, form: { id: 7 }, formIntegrationId: 51, ...props },
    global: {
      stubs: {
        USkeleton: true,
        IntegrationEvent: {
          props: ['event'],
          data: () => ({ expanded: false }),
          template: '<div data-test="event" :data-event-id="event.id"><button @click="expanded = !expanded">{{ event.id }}</button><p v-if="expanded" data-test="details">Details</p></div>',
        },
        UModal: { template: '<div><slot name="body" /><slot name="footer" /></div>' },
        UAlert: {
          props: ['title'],
          template: '<div role="alert">{{ title }}<slot name="actions" /></div>',
        },
        UButton: {
          props: ['label', 'loading'],
          emits: ['click'],
          template: '<button :disabled="loading" @click="$emit(\'click\', $event)">{{ label }}</button>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  data.value = []
  isError.value = false
  isFetching.value = false
  query.mockReturnValue({ data, isError, isFetching, refetch: retry })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('integration run history', () => {
  it('loads an initially open modal and tracks the selected form and connection', async () => {
    const wrapper = mountEvents()
    const [formId, integrationId, options] = query.mock.calls[0]

    expect(toValue(formId)).toBe(7)
    expect(toValue(integrationId)).toBe(51)
    expect(toValue(options.enabled)).toBe(true)

    await wrapper.setProps({ form: { id: 8 }, formIntegrationId: 52, show: false })

    expect(toValue(formId)).toBe(8)
    expect(toValue(integrationId)).toBe(52)
    expect(toValue(options.enabled)).toBe(false)
  })

  it('offers retry while preserving previously loaded run history', async () => {
    data.value = [{ id: 12 }]
    isError.value = true
    const wrapper = mountEvents()

    expect(wrapper.get('[data-test="event"]').text()).toBe('12')
    expect(wrapper.get('[role="alert"]').text()).toContain('integrations.events.load_failed')
    await wrapper.get('[role="alert"] button').trigger('click')
    expect(retry).toHaveBeenCalledOnce()
  })

  it('uses the translated empty-state explanation when no runs exist', () => {
    expect(mountEvents().text()).toContain('integrations.events.empty')
  })

  it('does not describe unavailable history as a connection with no runs', () => {
    isError.value = true
    const wrapper = mountEvents()

    expect(wrapper.get('[role="alert"]').text()).toContain('integrations.events.load_failed')
    expect(wrapper.text()).not.toContain('integrations.events.empty')
  })

  it('shows loading instead of an empty history while fetching', () => {
    isFetching.value = true
    const wrapper = mountEvents()
    expect(wrapper.get('[role="status"]').attributes('aria-label')).toBe('integrations.events.loading')
    expect(wrapper.text()).not.toContain('integrations.events.empty')
  })

  it('keeps expanded diagnostics attached to their run when newer events arrive', async () => {
    data.value = [{ id: 12 }]
    const wrapper = mountEvents()
    await wrapper.get('[data-event-id="12"] button').trigger('click')
    data.value = [{ id: 13 }, { id: 12 }]
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-event-id="13"] [data-test="details"]').exists()).toBe(false)
    expect(wrapper.find('[data-event-id="12"] [data-test="details"]').exists()).toBe(true)
  })
})
