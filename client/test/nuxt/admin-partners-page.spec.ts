// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import he from '../../i18n/lang/he.json'

const { get, downloadCsv } = vi.hoisted(() => ({ get: vi.fn(), downloadCsv: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { get } }))
vi.mock('~/composables/useBackofficeExport.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('~/composables/useBackofficeExport.js')>(),
  downloadCsv,
}))
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    locale: ref('he'),
    t: (key: string, params: Record<string, unknown> = {}) => {
      const message = key.split('.').reduce<any>((node, part) => node?.[part], he)
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_match, part) => String(params[part] ?? `{${part}}`)) : key
    },
  }
}
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PartnersPage from '../../pages/admin/partners.vue'

const copy = he.admin.backoffice.partners
const wrappers: VueWrapper[] = []

function account(id: number, overrides: Record<string, unknown> = {}) {
  return {
    account_id: id, email: `client-${id}@business-fixture.invalid`,
    signup_at: '2026-10-05T11:00:00+03:00', commission_until: '2028-10-05T11:00:00+03:00',
    signed_up_in_month: false, paid_in_month: true, paid_to_date: true,
    payments_in_month: 10000, payments_to_date: 20000, refunds_in_month: 0, refunds_to_date: 0,
    commission_base_in_month: 10000, commission_in_month: 2000, commission_to_date: 4000,
    ...overrides,
  }
}

function statement(overrides: Record<string, unknown> = {}) {
  return {
    contract: 'partner-statement-v1', month: '2026-11', timezone: 'Asia/Jerusalem',
    period_from: '2026-11-01T00:00:00+02:00', period_to_exclusive: '2026-12-01T00:00:00+02:00',
    observed_until: '2026-12-01T00:00:00+02:00', month_complete: true, currency: 'ILS', unit: 'minor',
    refunds: { status: 'checked', reason: null, source: 'paddle_adjustments_api' },
    totals: { commission_in_month: 22000, payable: 24000, carried_forward: 2000 },
    partners: [
      {
        partner_code: 'partner_alpha', signups_in_month: 1, signups_to_date: 2, excluded_accounts: 0,
        paying_accounts_in_month: 2, paying_accounts_to_date: 2,
        payments_in_month: 110000, payments_to_date: 120000, refunds_in_month: 0, refunds_to_date: 0,
        commission_base_in_month: 110000, commission_in_month: 22000, commission_to_date: 24000,
        balance_brought_forward: 2000, balance_due: 24000, payable: 24000, carried_forward: 0, assumed_paid_before: 0,
        accounts: [account(11), account(12, { payments_in_month: 100000, commission_in_month: 20000 })],
      },
      {
        partner_code: 'partner_beta', signups_in_month: 0, signups_to_date: 1, excluded_accounts: 2,
        paying_accounts_in_month: 1, paying_accounts_to_date: 1,
        payments_in_month: 10000, payments_to_date: 20000, refunds_in_month: 0, refunds_to_date: 0,
        commission_base_in_month: 0, commission_in_month: 0, commission_to_date: 2000,
        balance_brought_forward: 2000, balance_due: 2000, payable: 0, carried_forward: 2000, assumed_paid_before: 0,
        accounts: [account(21)],
      },
    ],
    ...overrides,
  }
}

function mountPage() {
  const wrapper = mount(PartnersPage, {
    global: {
      stubs: {
        VForm: { template: '<form @submit="$emit(\'submit\', $event)"><slot /></form>', emits: ['submit'] },
        TextInput: {
          props: ['id', 'name', 'modelValue', 'nativeType', 'label', 'help'],
          emits: ['update:modelValue'],
          template: '<div><label :for="id">{{ label }}</label><input :id="id" :name="name" :type="nativeType || \'text\'" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><p>{{ help }}</p></div>',
        },
        UButton: {
          props: ['type', 'loading', 'disabled'],
          template: '<button :type="type || \'button\'" :disabled="disabled || loading"><slot /></button>',
        },
        UAlert: { props: ['title', 'description'], template: '<div><h4>{{ title }}</h4><p>{{ description }}</p></div>' },
        USkeleton: { template: '<div />' },
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function load(wrapper: VueWrapper, month = '2026-11') {
  await wrapper.get('[data-testid="partner-statement-month"] input').setValue(month)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T10:00:00Z'))
  get.mockReset().mockImplementation((_path, options) => Promise.resolve(
    options.params.format === 'csv' ? 'row_type,month\npartner,2026-11\n' : statement(),
  ))
  downloadCsv.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount())
  vi.useRealTimers()
})

describe('admin partner statement', () => {
  it('starts on last month with a labelled field and asks for nothing until told to', () => {
    const wrapper = mountPage()
    const input = wrapper.get('[data-testid="partner-statement-month"] input')
    expect((input.element as HTMLInputElement).value).toBe('2026-11')
    expect(input.attributes('type')).toBe('month')
    expect(wrapper.find(`label[for="${input.attributes('id')}"]`).exists()).toBe(true)
    expect(wrapper.get('[data-testid="partner-statement-idle"]').text()).toBe(copy.idle)
    expect(wrapper.get('[data-testid="partner-statement-csv"]').attributes('disabled')).toBeDefined()
    expect(get).not.toHaveBeenCalled()
  })

  it('shows each partner code with its balance, and its accounts on demand', async () => {
    const wrapper = mountPage()
    await load(wrapper)

    expect(get).toHaveBeenCalledExactlyOnceWith('/admin/partners/statement', expect.objectContaining({ params: { month: '2026-11' } }))
    expect(wrapper.get('[data-testid="partner-statement-summary-payable"]').text()).toContain('240.00')
    expect(wrapper.get('[data-testid="partner-statement-summary-codes"]').text()).toBe('2')
    expect(wrapper.get('[data-testid="partner-row-partner_alpha"]').text()).toContain('1 / 2')
    expect(wrapper.get('[data-testid="partner-partner_alpha-payable"]').text()).toContain('240.00')
    expect(wrapper.get('[data-testid="partner-partner_beta-carried_forward"]').text()).toContain('20.00')
    expect(wrapper.get('[data-testid="partner-row-partner_beta"]').text()).toContain('ועוד 2 שלא נספרו')
    expect(wrapper.find('[data-testid="partner-statement-refunds-unavailable"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="partner-accounts-partner_alpha"]').exists()).toBe(false)

    const toggle = wrapper.get('[data-testid="partner-accounts-toggle-partner_alpha"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    const accounts = wrapper.get('[data-testid="partner-accounts-partner_alpha"]')
    expect(accounts.findAll(':scope > tbody > tr')).toHaveLength(2)
    expect(accounts.get('a').attributes('href')).toBe('/admin/lookup?user=11')
    expect(accounts.text()).toContain('client-11@business-fixture.invalid')
    expect(wrapper.text()).not.toContain('admin.backoffice.')
  })

  it('warns when refunds could not be read and when the month is not over', async () => {
    get.mockImplementation(() => Promise.resolve(statement({
      month: '2026-12', month_complete: false, observed_until: '2026-12-15T12:00:00+02:00',
      refunds: { status: 'unavailable', reason: 'paddle_http_403', source: 'paddle_adjustments_api' },
    })))
    const wrapper = mountPage()
    await load(wrapper, '2026-12')

    expect(wrapper.get('[data-testid="partner-statement-refunds-unavailable"]').text()).toContain('paddle_http_403')
    expect(wrapper.find('[data-testid="partner-statement-incomplete"]').exists()).toBe(true)
  })

  it('downloads the server CSV for the month on screen', async () => {
    const wrapper = mountPage()
    await load(wrapper)
    await wrapper.get('[data-testid="partner-statement-csv"]').trigger('click')
    await flushPromises()

    expect(get).toHaveBeenLastCalledWith('/admin/partners/statement', expect.objectContaining({
      params: { month: '2026-11', format: 'csv' }, responseType: 'text',
    }))
    expect(downloadCsv).toHaveBeenCalledExactlyOnceWith('row_type,month\npartner,2026-11\n', 'formy-partner-statement-2026-11.csv')
  })

  it('refuses a month that has not started and reports a failed load', async () => {
    const wrapper = mountPage()
    await load(wrapper, '2027-01')
    expect(wrapper.find('[data-testid="partner-statement-invalid"]').exists()).toBe(true)
    expect(get).not.toHaveBeenCalled()

    get.mockImplementation(() => Promise.reject(new Error('boom')))
    await load(wrapper, '2026-10')
    expect(wrapper.get('[data-testid="partner-statement-error"]').text()).toContain(copy.error_title)
  })
})
