// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'

enableAutoUnmount(afterEach)

/**
 * The console's quarterly reports: every quarter of the contract year, made
 * once it closes. Staff make a missing one, make a sent one again only after
 * saying so, download either file under the name the API gives it, and email
 * it to the customer's report recipients or to one other address.
 */

const reportsApi = vi.fn()
const generateApi = vi.fn()
const sendApi = vi.fn()
const downloadApi = vi.fn()
vi.mock('~/api/backoffice', () => ({
  backofficeApi: {
    enterprise: {
      reports: (...args: unknown[]) => reportsApi(...args),
      generateReport: (...args: unknown[]) => generateApi(...args),
      sendReport: (...args: unknown[]) => sendApi(...args),
      downloadReport: (...args: unknown[]) => downloadApi(...args),
    },
  },
}))

const alertSuccess = vi.fn()
const alertError = vi.fn()
const alertWarning = vi.fn()
const alertConfirm = vi.fn()
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: alertError, warning: alertWarning, confirm: alertConfirm }),
}))

vi.mock('~/composables/useEnterpriseStepUp', () => ({
  useEnterpriseStepUp: () => ({
    guarded: (_purpose: string, _target: string, payload: unknown, action: (body: unknown) => unknown) => action(payload),
    errorMessage: (error: { message?: string }) => error?.message || 'error',
  }),
}))

import EnterpriseReportsPanel from '~/components/backoffice/enterprise/EnterpriseReportsPanel.vue'

const SUMMARY = {
  ai_used: 1234,
  ai_used_year: 1234,
  ai_limit: 5000,
  messages_used: 120,
  messages_used_year: 120,
  messages_limit: 6000,
  hours_used: 4.5,
  hours_bank: 20,
  responses: 812,
  studio_questions: 40,
  studio_runs: 12,
}

function report(overrides: Record<string, unknown> = {}) {
  return {
    id: 51,
    contract_id: 9,
    contract_year: 1,
    quarter: 1,
    period_start: '2026-11-01T00:00:00+00:00',
    period_end: '2027-02-01T00:00:00+00:00',
    status: 'ready',
    summary: SUMMARY,
    formats: ['pdf', 'xlsx'],
    generated_at: '2027-02-01T05:45:00+00:00',
    sent_at: null,
    sent_count: 0,
    generated_by: null,
    error: null,
    ...overrides,
  }
}

function quarters(rows: Array<Record<string, unknown> | null>) {
  const bounds = [
    ['2026-11-01', '2027-02-01'],
    ['2027-02-01', '2027-05-01'],
    ['2027-05-01', '2027-08-01'],
    ['2027-08-01', '2027-11-01'],
  ]
  return rows.map((row, index) => ({
    year: 1,
    quarter: index + 1,
    period_start: `${bounds[index][0]}T00:00:00+00:00`,
    period_end: `${bounds[index][1]}T00:00:00+00:00`,
    closed: index < 3,
    report: row,
  }))
}

const stubs = {
  UIcon: true,
  USkeleton: true,
  EnterpriseNoContract: { template: '<div data-testid="no-contract" />' },
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UCard: { template: '<section><slot name="header" /><slot /></section>' },
  UBadge: { template: '<span v-bind="$attrs"><slot /></span>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
  },
  UAlert: { props: ['title', 'color'], template: '<div role="alert" :data-color="color">{{ title }}</div>' },
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open" data-testid="modal"><slot name="body" /><slot name="footer" /></div>',
  },
  UFormField: { template: '<label><slot /></label>' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
}

let client: QueryClient

function mountPanel(contract: Record<string, unknown> | null = { id: 9, status: 'active' }) {
  return mount(EnterpriseReportsPanel as never, {
    props: { customer: { id: 3, slug: 'btl', name: 'הביטוח הלאומי' }, contract, stepUpRequired: false },
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  for (const mock of [reportsApi, generateApi, sendApi, downloadApi, alertSuccess, alertError, alertWarning, alertConfirm]) {
    mock.mockReset()
  }
})

describe('EnterpriseReportsPanel', () => {
  it('shows each quarter where it stands, with what can be done to it', async () => {
    reportsApi.mockResolvedValue({
      data: quarters([
        report({ sent_at: '2027-02-01T05:46:00+00:00', sent_count: 2 }),
        report({ id: 52, quarter: 2, status: 'failed', summary: null, formats: [], error: 'disk full' }),
        null,
        null,
      ]),
      recipients: ['aviv@example.test'],
    })
    const wrapper = mountPanel()
    await flushPromises()

    expect(reportsApi).toHaveBeenCalledWith(9, expect.anything())
    const state = (quarter: number) => wrapper.get(`[data-testid="enterprise-report-state-1-${quarter}"]`).text()
    expect(state(1)).toBe('admin.backoffice.enterprise.reports.state.ready')
    expect(state(2)).toBe('admin.backoffice.enterprise.reports.state.failed')
    expect(state(3)).toBe('admin.backoffice.enterprise.reports.state.missing')
    expect(state(4)).toBe('admin.backoffice.enterprise.reports.state.open')

    // Only a ready report downloads or sends; any closed quarter can be made.
    expect(wrapper.find('[data-testid="enterprise-report-download-1-1-pdf"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-report-download-1-1-xlsx"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-report-send-1-1"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-report-download-1-2-pdf"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-report-send-1-2"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-report-generate-1-3"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-report-generate-1-4"]').exists()).toBe(false)

    expect(wrapper.get('[data-testid="enterprise-report-1-2"] [role="alert"]').attributes('data-color')).toBe('error')
    expect(wrapper.find('[data-testid="enterprise-report-summary-1-1"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('aviv@example.test')
  })

  it('flags a report whose PDF could not be made, and still offers its workbook', async () => {
    reportsApi.mockResolvedValue({
      data: quarters([report({ formats: ['xlsx'], error: 'PDF: chromium missing' }), null, null, null]),
      recipients: [],
    })
    const wrapper = mountPanel()
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-report-1-1"] [role="alert"]').attributes('data-color')).toBe('warning')
    expect(wrapper.find('[data-testid="enterprise-report-download-1-1-pdf"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-report-download-1-1-xlsx"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-reports-no-recipients"]').exists()).toBe(true)
  })

  it('makes a missing report for its quarter', async () => {
    reportsApi.mockResolvedValue({ data: quarters([null, null, null, null]), recipients: [] })
    generateApi.mockResolvedValue({ data: report({ quarter: 3 }) })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-generate-1-3"]').trigger('click')
    await flushPromises()

    expect(alertConfirm).not.toHaveBeenCalled()
    expect(generateApi).toHaveBeenCalledWith(9, { year: 1, quarter: 3 })
    expect(alertSuccess).toHaveBeenCalledWith('admin.backoffice.enterprise.reports.generated_ok')
  })

  it('asks before making a report the customer already has again', async () => {
    reportsApi.mockResolvedValue({ data: quarters([report({ sent_at: '2027-02-01T05:46:00+00:00' }), null, null, null]), recipients: [] })
    generateApi.mockResolvedValue({ data: report() })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-generate-1-1"]').trigger('click')
    expect(alertConfirm).toHaveBeenCalledWith('admin.backoffice.enterprise.reports.regenerate_confirm', expect.any(Function))
    expect(generateApi).not.toHaveBeenCalled()

    alertConfirm.mock.calls[0][1]()
    await flushPromises()
    expect(generateApi).toHaveBeenCalledWith(9, { year: 1, quarter: 1 })
  })

  it('says what went wrong when a report cannot be made', async () => {
    reportsApi.mockResolvedValue({ data: quarters([null, null, null, null]), recipients: [] })
    generateApi.mockRejectedValue(new Error('לא הצלחנו להפיק את הדוח.'))
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-generate-1-1"]').trigger('click')
    await flushPromises()

    expect(alertError).toHaveBeenCalledWith('לא הצלחנו להפיק את הדוח.')
  })

  it('downloads a report under the name the API gives it', async () => {
    reportsApi.mockResolvedValue({ data: quarters([report(), null, null, null]), recipients: [] })
    const blob = new Blob(['xlsx'])
    downloadApi.mockResolvedValue(blob)
    // The test DOM has no object URLs.
    const createObjectURL = vi.fn(() => 'blob:report')
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    const names: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-download-1-1-xlsx"]').trigger('click')
    await flushPromises()

    expect(downloadApi).toHaveBeenCalledWith(51, 'xlsx')
    expect(names).toEqual(['formy-usage-report-2026-11-01-y1-q1.xlsx'])

    click.mockRestore()
  })

  it('sends to the report recipients, or a copy to one other address', async () => {
    reportsApi.mockResolvedValue({ data: quarters([report(), null, null, null]), recipients: ['aviv@example.test', 'ops@example.test'] })
    sendApi.mockResolvedValue({ data: report({ sent_at: '2027-02-02T08:00:00+00:00' }), sent: 2 })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-send-1-1"]').trigger('click')
    await wrapper.get('[data-testid="enterprise-report-send-confirm"]').trigger('click')
    await flushPromises()

    expect(sendApi).toHaveBeenCalledWith(51, {})
    expect(alertSuccess).toHaveBeenCalledWith('admin.backoffice.enterprise.reports.sent_ok')
    expect(wrapper.find('[data-testid="modal"]').exists()).toBe(false)

    sendApi.mockResolvedValue({ data: report(), sent: 1 })
    await wrapper.get('[data-testid="enterprise-report-send-1-1"]').trigger('click')
    await wrapper.get('[data-testid="enterprise-report-send-email"]').setValue(' copy@example.test ')
    await wrapper.get('[data-testid="enterprise-report-send-confirm"]').trigger('click')
    await flushPromises()

    expect(sendApi).toHaveBeenLastCalledWith(51, { email: 'copy@example.test' })
  })

  it('cannot send to nobody', async () => {
    reportsApi.mockResolvedValue({ data: quarters([report(), null, null, null]), recipients: [] })
    const wrapper = mountPanel()
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-report-send-1-1"]').trigger('click')
    expect(wrapper.get('[data-testid="enterprise-report-send-confirm"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="enterprise-report-send-email"]').setValue('copy@example.test')
    expect(wrapper.get('[data-testid="enterprise-report-send-confirm"]').attributes('disabled')).toBeUndefined()
  })

  it('asks for nothing without a contract', async () => {
    const wrapper = mountPanel(null)
    await flushPromises()

    expect(wrapper.find('[data-testid="no-contract"]').exists()).toBe(true)
    expect(reportsApi).not.toHaveBeenCalled()
  })
})
