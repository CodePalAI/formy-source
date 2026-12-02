// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

/**
 * The catalogue's "we don't have the tool you need" panel.
 *
 * The catalogue can only ever list what we already built, so the panel is the
 * one place a customer can say what is missing. What matters here is that the
 * request actually leaves the browser with the tool name attached, that a
 * failure says so instead of pretending to have sent, and that a search which
 * found nothing carries its query into the request rather than making the
 * person type it a second time.
 */

const mockMutateAsync = vi.fn()
const mockLogEvent = vi.fn()
const isPending = ref(false)
const userRef = ref<{ email: string } | null>({ email: 'author@formy.test' })

vi.mock('~/composables/query/forms/useFormIntegrations.js', () => ({
  useFormIntegrations: () => ({
    requestIntegration: () => ({ mutateAsync: mockMutateAsync, isPending }),
  }),
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: userRef }) }),
}))

;(globalThis as unknown as Record<string, unknown>).useFormIntegrations = () => ({
  requestIntegration: () => ({ mutateAsync: mockMutateAsync, isPending }),
})
;(globalThis as unknown as Record<string, unknown>).useAuth = () => ({
  user: () => ({ data: userRef }),
})
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({
  logEvent: mockLogEvent,
})
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    (params ? `${key}:${Object.values(params).join(',')}` : key),
})

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import IntegrationRequestPanel from '../../components/open/integrations/components/IntegrationRequestPanel.vue'
// @ts-expect-error — Vue SFC import has no TS types in this harness.
import CatalogModal from '../../components/open/integrations/components/IntegrationCatalogModal.vue'

const stubs = {
  UIcon: { template: '<i />' },
  UButton: {
    props: ['label', 'loading', 'disabled', 'type'],
    template: `<button
      :type="type || 'button'"
      :disabled="disabled"
      :data-loading="String(!!loading)"
      :data-testid="$attrs['data-testid']"
      @click="$emit('click', $event)"
    >{{ label }}<slot /></button>`,
  },
  UFormField: { template: '<div><slot /></div>' },
  UInput: {
    props: ['modelValue', 'size'],
    template: `<input
      :value="modelValue"
      :data-testid="$attrs['data-testid']"
      @input="$emit('update:modelValue', $event.target.value)"
    />`,
  },
  UTextarea: {
    props: ['modelValue', 'rows'],
    template: `<textarea
      :value="modelValue"
      :data-testid="$attrs['data-testid']"
      @input="$emit('update:modelValue', $event.target.value)"
    />`,
  },
}

function mountPanel(props: Record<string, unknown> = {}) {
  return mount(IntegrationRequestPanel, {
    props: { formId: 42, ...props },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })
}

beforeEach(() => {
  mockMutateAsync.mockReset()
  mockMutateAsync.mockResolvedValue({ message: 'ok' })
  mockLogEvent.mockReset()
  isPending.value = false
  userRef.value = { email: 'author@formy.test' }
})

describe('IntegrationRequestPanel', () => {
  it('starts collapsed and opens the form on request', async () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-testid="integration-request-tool"]').exists()).toBe(false)

    await wrapper.find('[data-testid="integration-request-open"]').trigger('click')

    expect(wrapper.find('[data-testid="integration-request-tool"]').exists()).toBe(true)
  })

  it('does not display an email-address note in the form', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-testid="integration-request-open"]').trigger('click')

    expect(wrapper.find('form').text()).not.toContain('@')
    expect(wrapper.find('form').text()).not.toContain('integrations.catalog.request.reply_hint')
  })

  it('sends the tool, the details and the originating form, then confirms', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-testid="integration-request-open"]').trigger('click')

    await wrapper.find('[data-testid="integration-request-tool"]').setValue('Monday')
    await wrapper.find('[data-testid="integration-request-details"]').setValue('לפתוח פריט בלוח')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mockMutateAsync).toHaveBeenCalledWith({
      tool: 'Monday',
      details: 'לפתוח פריט בלוח',
      form_id: 42,
    })
    expect(wrapper.find('[data-testid="integration-request-sent"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Monday')
    expect(wrapper.find('[data-testid="integration-request-sent"]').text()).not.toContain('@')
  })

  it('refuses to send an empty tool name', async () => {
    const wrapper = mountPanel()
    await wrapper.find('[data-testid="integration-request-open"]').trigger('click')

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mockMutateAsync).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="integration-request-sent"]').exists()).toBe(false)
  })

  it('keeps the typed request and shows the server message when sending fails', async () => {
    mockMutateAsync.mockRejectedValue({ data: { message: 'לא ניתן לשלוח בקשות כרגע.' } })
    const wrapper = mountPanel()
    await wrapper.find('[data-testid="integration-request-open"]').trigger('click')

    await wrapper.find('[data-testid="integration-request-tool"]').setValue('Airtable')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="integration-request-sent"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('לא ניתן לשלוח בקשות כרגע.')
    expect(
      (wrapper.find('[data-testid="integration-request-tool"]').element as HTMLInputElement).value,
    ).toBe('Airtable')
  })

  it('carries a search query into the request when opened from the empty state', async () => {
    const wrapper = mountPanel()

    wrapper.vm.open('Salesforce')
    await flushPromises()

    expect(
      (wrapper.find('[data-testid="integration-request-tool"]').element as HTMLInputElement).value,
    ).toBe('Salesforce')
  })
})

describe('IntegrationCatalogModal — the request path out of an empty search', () => {
  const catalogStubs = {
    ...stubs,
    UModal: { template: '<div><slot name="body" /></div>' },
    IntegrationListOption: { props: ['integration'], template: '<div class="option-stub" />' },
  }

  const sections = {
    'התראות': { slack: { id: 'slack', name: 'Slack' } },
  }

  it('offers to request the searched tool when nothing matches, prefilled with the query', async () => {
    const wrapper = mount(CatalogModal, {
      props: { show: true, sections, formId: 7 },
      global: { stubs: catalogStubs, mocks: { $t: (key: string) => key } },
    })

    await wrapper.find('input').setValue('Salesforce')
    await flushPromises()

    const cta = wrapper.find('[data-testid="integration-request-from-empty"]')
    expect(cta.exists()).toBe(true)

    await cta.trigger('click')
    await flushPromises()

    expect(
      (wrapper.find('[data-testid="integration-request-tool"]').element as HTMLInputElement).value,
    ).toBe('Salesforce')
  })

  it('keeps the standing request offer visible even when results are found', async () => {
    const wrapper = mount(CatalogModal, {
      props: { show: true, sections, formId: 7 },
      global: { stubs: catalogStubs, mocks: { $t: (key: string) => key } },
    })

    expect(wrapper.find('[data-testid="integration-request-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="integration-request-open"]').exists()).toBe(true)
  })
})
