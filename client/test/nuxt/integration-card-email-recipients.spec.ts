// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ref } from 'vue'

const en = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'))

// Resolve against the real locale file so the assertions below check the copy
// owners actually see, not a stub.
const t = (key: string, ...args: unknown[]) => {
  const value = key.split('.').reduce<any>((node, part) => node?.[part], en)
  if (typeof value !== 'string') return key
  const count = typeof args[0] === 'number' ? args[0] : null
  const named = (args.find(arg => arg && typeof arg === 'object') ?? {}) as Record<string, unknown>
  const chosen = count === null
    ? value
    : (value.split(' | ')[count === 1 ? 0 : 1] ?? value)

  return chosen.replace(/\{(\w+)\}/g, (_match, name) => String(named[name] ?? ''))
}

const emailIntegrationType = { name: 'Email notification', icon: 'i-heroicons-envelope' }

const alertStub = { error: vi.fn(), success: vi.fn(), confirm: vi.fn(), warning: vi.fn() }

vi.mock('~/composables/useAlert', () => ({ useAlert: () => alertStub }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1, plan_tier: 'free' }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
}))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({
  useFormIntegrations: () => ({
    availableIntegrations: ref(new Map([
      ['email', emailIntegrationType],
      ['google_sheets', { name: 'Google Sheets', icon: 'i-heroicons-table-cells' }],
    ])),
    deleteIntegration: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
    setIntegrationStatus: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({ t, locale: ref('en') })

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import IntegrationCard from '../../components/open/integrations/components/IntegrationCard.vue'

const mentionFor = (name: string, id: string) =>
  `<span mention="true" mention-field-id="${id}" mention-field-name="${name}">${name}</span>`

const stubs = {
  Icon: true,
  UIcon: true,
  USkeleton: true,
  UButton: true,
  USwitch: true,
  UDropdownMenu: {
    props: ['items'],
    template: '<div><button v-for="item in items" :key="item.label" @click="item.onClick?.()">{{ item.label }}</button></div>',
  },
  Loader: true,
  ProTag: true,
  IntegrationModal: true,
  IntegrationRecordModal: true,
  IntegrationEventsModal: true,
  GoogleSheetsDeliveryProgress: {
    template: '<div data-test="delivery-progress" />',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UTooltip: { template: '<span><slot /></span>' },
}

const mountCard = (integration: Record<string, unknown>) => mount(IntegrationCard, {
  props: {
    integration: { id: 1, integration_id: 'email', status: 'active', ...integration },
    form: { id: 7, slug: 'service-report' },
  },
  global: { mocks: { $t: t }, stubs },
})

describe('IntegrationCard email recipients', () => {
  it('shows the fixed recipient so two email notifications can be told apart', () => {
    const wrapper = mountCard({ data: { send_to: 'doron@arbel-systems.co.il' } })

    expect(wrapper.text()).toContain('doron@arbel-systems.co.il')
    expect(wrapper.text()).not.toContain('Copy to the form filler')
  })

  it('names the linked field and badges the field-linked notification', () => {
    const wrapper = mountCard({
      data: {
        send_to: mentionFor('Customer email', 'customer_email'),
        purpose: 'email_field_submission_copy',
        recipient_field_id: 'customer_email',
      },
    })

    expect(wrapper.text()).toContain('Customer email')
    expect(wrapper.text()).toContain('Copy to the form filler')
  })

  it('lists fixed addresses next to linked fields', () => {
    const wrapper = mountCard({
      data: {
        send_to: `office@arbel.example<br>${mentionFor('Customer email', 'customer_email')}`,
        purpose: 'email_field_submission_copy',
        recipient_field_id: 'customer_email',
      },
    })

    expect(wrapper.text()).toContain('office@arbel.example')
    expect(wrapper.text()).toContain('Customer email')
  })

  it('says when no recipient is set', () => {
    expect(mountCard({ data: { send_to: '' } }).text()).toContain('No recipient set')
  })

  it('shows the paused state', () => {
    const wrapper = mountCard({
      status: 'inactive',
      data: { send_to: 'doron@arbel-systems.co.il' },
    })

    expect(wrapper.text()).toContain('Paused')
  })

  it('leaves non-email integrations without a recipient line', () => {
    const wrapper = mountCard({ integration_id: 'slack', data: {} })

    expect(wrapper.text()).not.toContain('No recipient set')
  })

  it('describes a prepared spreadsheet without claiming a response was delivered', () => {
    const wrapper = mountCard({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      last_event: { status: 'success', reason: 'sheets_setup_ready' },
    })

    expect(wrapper.text()).toContain(en.integrations.events.reasons.sheets_setup_ready)
    expect(wrapper.text()).not.toContain('Last delivery')
  })

  it('shows the current setup failure even with a cached successful delivery', () => {
    const wrapper = mountCard({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'failed' },
      last_event: { status: 'success' },
    })

    expect(wrapper.text()).toContain(en.integrations.google_sheets.setup_failed_title)
  })

  it('names the automatic file wait and exposes the unclamped recovery controls, not a vague verification request', () => {
    const wrapper = mountCard({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      sheets_delivery_summary: { drive_waiting: 1 },
    })
    expect(wrapper.get('[data-testid="integration-health-pill"]').text()).toContain(en.integrations.google_sheets.file_links_waiting_title)
    expect(wrapper.find('[data-test="delivery-progress"]').exists()).toBe(true)
    expect(wrapper.findAll('p').some(p => p.text() === en.integrations.google_sheets.file_links_waiting_help)).toBe(false)
    wrapper.unmount()
  })

  it('does not offer automatic delivery guidance on a paused connection with old waiting responses', () => {
    const wrapper = mountCard({
      integration_id: 'google_sheets', status: 'inactive',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      sheets_delivery_summary: { drive_waiting: 1 },
    })
    expect(wrapper.find('[data-test="delivery-progress"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain(en.integrations.google_sheets.file_links_waiting_help)
    wrapper.unmount()
  })

  it('does not let a file wait hide another delivery failure', () => {
    const wrapper = mountCard({
      integration_id: 'google_sheets',
      data: { spreadsheet_id: 'file', columns: [], setup_status: 'ready' },
      sheets_delivery_summary: { drive_waiting: 1, blocked: 2 },
    })
    expect(wrapper.get('[data-testid="integration-health-pill"]').text()).toContain(en.integrations.health.state.failing)
    expect(wrapper.text()).toContain(en.integrations.health.failing_detail)
    expect(wrapper.find('[data-test="delivery-progress"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('names the Google destination and explains what deleting a connection preserves', async () => {
    alertStub.confirm.mockClear()
    const wrapper = mountCard({
      integration_id: 'google_sheets',
      provider: { email: 'billing@example.test' },
      data: { mode: 'existing', sheet_name: 'Invoice allocations' },
    })
    const remove = wrapper.findAll('button').find(button => button.text() === 'Delete integration')
    expect(remove).toBeDefined()
    await remove!.trigger('click')

    expect(alertStub.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Invoice allocations'),
      expect.any(Function),
    )
    expect(alertStub.confirm.mock.calls[0][0]).toContain('stay intact')
  })
})
