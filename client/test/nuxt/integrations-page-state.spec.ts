import { mount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import IntegrationsPage from '../../pages/forms/[slug]/show/integrations/index.vue'

const { retry } = vi.hoisted(() => ({ retry: vi.fn() }))
const routing = vi.hoisted(() => ({ query: {} as Record<string, string>, replace: vi.fn() }))
const data = ref<Record<string, unknown>[] | undefined>()
const isError = ref(false)
const isLoading = ref(false)
const isSuccess = ref(false)
const isFetching = ref(false)
const workspace = ref({ id: 1, plan_tier: 'free' })

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
mockNuxtImport('useFeatureFlag', () => (_key: string, fallback = false) => fallback)

mockNuxtImport('useFormIntegrations', () => () => ({
  list: () => ({ data, isError, isLoading, isSuccess, isFetching, refetch: retry }),
  availableIntegrations: ref(new Map([
    ['google_sheets', { id: 'google_sheets', is_configured: true }],
  ])),
  integrationsBySection: ref({}),
}))
mockNuxtImport('useOpnSeoMeta', () => vi.fn())
mockNuxtImport('useAlert', () => () => ({ error: vi.fn(), warning: vi.fn() }))
mockNuxtImport('useRoute', () => () => routing)
mockNuxtImport('useRouter', () => () => ({ replace: routing.replace }))

const wrappers: ReturnType<typeof mount>[] = []

function mountPage() {
  const wrapper = mount(IntegrationsPage, {
    props: { form: { id: 7, title: 'Invoice allocations', properties: [] } },
    global: {
      stubs: {
        UAlert: {
          props: ['title', 'description'],
          template: '<div role="alert">{{ title }} {{ description }}<slot name="actions" /></div>',
        },
        UButton: {
          props: ['label', 'loading'],
          emits: ['click'],
          template: '<button :disabled="loading" @click="$emit(\'click\', $event)">{{ label }}</button>',
        },
        UIcon: true,
        VTransition: { template: '<div><slot /></div>' },
        IntegrationCard: { template: '<div data-test="saved-connection" />' },
        IntegrationCardSkeleton: { template: '<div data-test="skeleton" />' },
        IntegrationListOption: true,
        IntegrationCatalogModal: true,
        IntegrationModal: {
          props: ['formIntegrationId', 'show'],
          template: '<div v-if="show" data-test="integration-editor" :data-edit-id="formIntegrationId ?? \'new\'" />',
        },
        FormAutomationReference: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  retry.mockReset()
  routing.query = {}
  routing.replace.mockReset()
  data.value = undefined
  isError.value = false
  isLoading.value = false
  isSuccess.value = false
  isFetching.value = false
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('integrations page loading states', () => {
  it('opens the new-connection deep link as creation, not an edit of a saved connection', async () => {
    routing.query = { integration: 'google_sheets' }
    data.value = [{ id: 51, integration_id: 'google_sheets', status: 'inactive', last_event: null }]
    isSuccess.value = true
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('[data-test="integration-editor"]').attributes('data-edit-id')).toBe('new')
    expect(data.value[0].status).toBe('inactive')
  })

  it('opens an authorized shared-connection deep link for editing the exact saved connection', async () => {
    routing.query = { integration: 'google_sheets', edit: '72' }
    data.value = [{ id: 72, integration_id: 'google_sheets', status: 'active', last_event: null }]
    isSuccess.value = true
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('[data-test="integration-editor"]').attributes('data-edit-id')).toBe('72')
  })

  it('does not turn an unavailable shared-connection link into a new or unrelated connection', async () => {
    routing.query = { integration: 'google_sheets', edit: '72' }
    data.value = [{ id: 51, integration_id: 'google_sheets', status: 'inactive', last_event: null }]
    isSuccess.value = true
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('[data-test="integration-editor"]').exists()).toBe(false)
    expect(routing.replace).toHaveBeenCalled()
  })

  it('keeps connector-made types out of the catalogue and out of a creation deep link', async () => {
    // n8n and Activepieces rows are created by Formy's connectors on those
    // platforms; Formy has nothing to configure for them.
    routing.query = { integration: 'n8n' }
    data.value = []
    isSuccess.value = true
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-test="integration-editor"]').exists()).toBe(false)

    const sections = wrapper.findComponent({ name: 'IntegrationCatalogModal' }).props('sections') as Record<string, Record<string, unknown>>
    const offered = Object.values(sections).flatMap(section => Object.keys(section))
    expect(offered).toContain('make')
    expect(offered).not.toContain('n8n')
    expect(offered).not.toContain('activepieces')
  })

  it('shows loading only while the initial request is pending', () => {
    isLoading.value = true
    expect(mountPage().findAll('[data-test="skeleton"]')).toHaveLength(3)
  })

  it('offers retry after a failed request instead of endless skeletons or an empty account', async () => {
    isError.value = true
    const wrapper = mountPage()

    expect(wrapper.get('[role="alert"]').text()).toContain('forms.integrations.load_error')
    expect(wrapper.find('[data-test="skeleton"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('forms.integrations.empty_title')

    await wrapper.get('[role="alert"] button').trigger('click')
    expect(retry).toHaveBeenCalledOnce()
  })

  it('keeps saved connections visible when refreshing fails', () => {
    data.value = [{ id: 51, integration_id: 'google_sheets', status: 'active', last_event: null }]
    isError.value = true
    const wrapper = mountPage()

    expect(wrapper.find('[data-test="saved-connection"]').exists()).toBe(true)
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })

  it('shows the true empty state after a successful retry', async () => {
    isError.value = true
    const wrapper = mountPage()
    data.value = []
    isError.value = false
    isSuccess.value = true
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('forms.integrations.empty_title')
    expect(wrapper.find('[data-test="skeleton"]').exists()).toBe(false)
  })
})
