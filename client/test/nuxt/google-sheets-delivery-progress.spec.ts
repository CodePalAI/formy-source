import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import Progress from '../../components/open/integrations/components/GoogleSheetsDeliveryProgress.vue'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const { state, refresh, support } = vi.hoisted(() => ({
  state: {} as Record<string, any>, refresh: vi.fn(), support: vi.fn(),
}))
mockNuxtImport('useFormIntegrations', () => () => ({
  list: () => ({ refetch: refresh, isFetching: state.fetching, isError: state.error }),
}))
mockNuxtImport('useSupport', () => () => ({ open: support }))

beforeEach(() => {
  state.fetching = ref(false)
  state.error = ref(false)
  state.messages = he
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params: Record<string, unknown> = {}) => {
      const value = key.split('.').reduce((node: any, part) => node?.[part], state.messages)
      return typeof value === 'string' ? value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? '')) : key
    },
  }))
  refresh.mockReset()
  support.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

const integration = {
  id: 51, status: 'active', data: { drive_integration_id: 11 },
  sheets_delivery_summary: { drive_waiting: 1 },
}
function setup(value: Record<string, unknown> = integration) {
  return mount(Progress, {
    props: { integration: value, form: { id: 7, slug: 'invoice-form' } },
    global: { stubs: {
      UButton: {
        props: ['label', 'to', 'loading'],
        template: '<a v-if="to" :href="to">{{ label }}</a><button v-else :disabled="loading">{{ label }}</button>',
      },
    } },
  })
}

describe.each([he, en])('Drive waiting guidance', messages => {
  it('explains automatic checks and offers only a status read and an unsent support draft', async () => {
    state.messages = messages
    const wrapper = setup()
    expect(wrapper.text()).toContain(messages.integrations.google_sheets.file_links_waiting_help)
    expect(wrapper.find('a').exists()).toBe(false)
    await wrapper.get('[data-testid="sheets-delivery-refresh"]').trigger('click')
    expect(refresh).toHaveBeenCalledOnce()
    expect(support).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="sheets-delivery-support"]').trigger('click')
    expect(support).toHaveBeenCalledWith({
      message: messages.integrations.google_sheets.delivery_support_message.replace('{formId}', '7').replace('{integrationId}', '51'),
    })
    expect(integration.status).toBe('active')
    wrapper.unmount()
  })
})

it('reports stale status when refreshing fails and prevents overlapping refreshes', async () => {
  const wrapper = setup()
  state.fetching.value = true
  await wrapper.vm.$nextTick()
  expect(wrapper.get('[data-testid="sheets-delivery-refresh"]').attributes('disabled')).toBeDefined()
  await wrapper.get('[data-testid="sheets-delivery-refresh"]').trigger('click')
  expect(refresh).not.toHaveBeenCalled()
  state.fetching.value = false
  state.error.value = true
  await wrapper.vm.$nextTick()
  expect(wrapper.get('[role="alert"]').text()).toBe(he.integrations.google_sheets.delivery_refresh_failed)
  wrapper.unmount()
})

it('does not tell a paused connection or an uncertain write to wait for automatic file transfer', async () => {
  const wrapper = setup({ ...integration, status: 'inactive' })
  expect(wrapper.find('[data-testid="sheets-delivery-progress"]').exists()).toBe(false)
  await wrapper.setProps({ integration: { ...integration, sheets_delivery_summary: { uncertain: 1, drive_waiting: 1 } } })
  expect(wrapper.find('[data-testid="sheets-delivery-progress"]').exists()).toBe(false)
  await wrapper.setProps({ integration: { ...integration, sheets_delivery_summary: {} } })
  expect(wrapper.find('[data-testid="sheets-delivery-progress"]').exists()).toBe(false)
  wrapper.unmount()
})

it('offers the exact saved Drive connection for unavailable files, not a misleading manual verification step', () => {
  const wrapper = setup({ ...integration, sheets_delivery_summary: { drive_unavailable: 1 } })
  expect(wrapper.text()).toContain(he.integrations.google_sheets.file_links_unavailable_help)
  expect(wrapper.text()).not.toContain(he.integrations.google_sheets.file_links_waiting_help)
  const link = wrapper.get('a')
  expect(link.attributes('href')).toBe('/forms/invoice-form/show/integrations?integration=google_drive&edit=11')
  expect(link.attributes('rel')).toBe('noopener noreferrer')
  wrapper.unmount()
})
