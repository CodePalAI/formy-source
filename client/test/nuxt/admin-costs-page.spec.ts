// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * /admin/costs: the strip names every vendor that needs a top-up with the
 * button that does it, each card shows its numbers and links, a vendor with
 * no balance API can be given one, and "refresh now" honours the server's
 * one-a-minute limit.
 */
const { costsState, refreshMutate, balanceMutate, thresholdsMutate, alertSpy } = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    costsState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      refetch: vi.fn(),
    },
    refreshMutate: vi.fn(() => Promise.resolve({ data: { checked: ['micropay', 'openai'] } })),
    balanceMutate: vi.fn(() => Promise.resolve({})),
    thresholdsMutate: vi.fn(() => Promise.resolve({})),
    alertSpy: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeCosts: () => costsState,
  useBackofficeCostsMutations: () => ({
    refresh: { mutateAsync: refreshMutate, isPending: { __v_isRef: true, value: false } },
    recordBalance: { mutateAsync: balanceMutate, isPending: { __v_isRef: true, value: false } },
    saveThresholds: { mutateAsync: thresholdsMutate, isPending: { __v_isRef: true, value: false } },
  }),
}))

mockNuxtImport('useAlert', () => () => alertSpy)

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'en' },
    t: (key: string, params?: Record<string, unknown>) => (params && Object.keys(params).length
      ? `${key}(${Object.entries(params).map(([name, value]) => `${name}=${value}`).join(',')})`
      : key),
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import CostsPage from '../../pages/admin/costs.vue'

const stubs = {
  BackofficeStatCard: { props: ['label', 'value', 'hint'], template: '<div class="stat">{{ label }}={{ value }}</div>' },
  BackofficeTimeAgo: { props: ['value', 'emptyText'], template: '<time>{{ value || emptyText }}</time>' },
  UButton: { props: ['to'], template: '<button type="button" :data-to="to" v-bind="$attrs"><slot /></button>' },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UIcon: { template: '<i />' },
  USkeleton: { template: '<div class="skeleton" />' },
  UProgress: { props: ['modelValue', 'color'], template: '<div class="progress" :data-value="modelValue" :data-color="color" />' },
  UModal: { props: ['open', 'title'], template: '<div v-if="open" class="modal"><slot name="body" /><slot name="footer" /></div>' },
  URadioGroup: { props: ['modelValue', 'items'], template: '<div class="radio" />' },
  UFormField: { template: '<div><slot /></div>' },
  // Stand-in for vue-i18n's <i18n-t>: keeps the key visible and renders the named slots.
  'i18n-t': { props: ['keypath', 'tag'], template: '<span :data-keypath="keypath"><slot name="amount" /><slot name="date" /></span>' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
}

function provider(overrides: Record<string, unknown> = {}) {
  return {
    id: 'micropay',
    name: 'Micropay SMS',
    billing: 'prepaid',
    unit: 'sms',
    in_use: true,
    checkable: true,
    env: ['MICROPAY_API_TOKEN'],
    links: { top_up: 'https://site.micropay.co.il/pricing.php', billing: 'https://www.micropay.co.il/', usage: null, keys: 'javascript:alert(1)' },
    status: 'critical',
    reasons: ['runway_critical'],
    error_code: null,
    checked_at: '2026-11-01T10:00:00Z',
    last_success_at: '2026-11-01T10:00:00Z',
    min_interval_minutes: 0,
    balance: { amount: 400, unit: 'sms', estimated: false },
    quota: null,
    spend: { mtd: null, forecast: null, per_day: null, currency: null, source: null },
    burn_per_day: 300,
    runway_days: 1.3,
    details: { sent_mtd: 1200 },
    last_exhausted_at: null,
    manual: { supported: false, balance: null, recorded_at: null },
    thresholds: { low_balance: 500, critical_balance: 100, runway_low_days: 14, runway_critical_days: 5 },
    threshold_fields: ['low_balance', 'critical_balance', 'runway_low_days', 'runway_critical_days'],
    custom_thresholds: [],
    ...overrides,
  }
}

function payload() {
  return {
    providers: [
      provider(),
      provider({
        id: 'openai',
        name: 'OpenAI',
        unit: 'USD',
        status: 'setup',
        reasons: ['balance_unknown'],
        links: { top_up: 'https://platform.openai.com/settings/organization/billing/overview' },
        balance: null,
        burn_per_day: null,
        runway_days: null,
        spend: { mtd: 26, forecast: 90, per_day: 3, currency: 'USD', source: 'internal' },
        manual: { supported: true, balance: null, recorded_at: null },
        details: { admin_key: false },
      }),
      provider({ id: 'twilio', name: 'Twilio', in_use: false, status: 'inactive', reasons: [], balance: null }),
    ],
    attention: [{ id: 'micropay', name: 'Micropay SMS', status: 'critical', reasons: ['runway_critical'], top_up_url: 'https://site.micropay.co.il/pricing.php' }],
    kpis: { spend_mtd_usd: 26, spend_forecast_usd: 90, spend_other_currencies: {}, attention: 1, critical: 1, monitored: 2, checked_at: '2026-11-01T10:00:00Z' },
    refresh: { cooldown_seconds: 60, fresh_minutes: 15 },
  }
}

async function mountPage() {
  costsState.data.value = payload()
  const wrapper = mount(CostsPage, { global: { stubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  costsState.data.value = null
  costsState.error.value = null
  refreshMutate.mockClear()
  balanceMutate.mockClear()
  alertSpy.success.mockClear()
  alertSpy.warning.mockClear()
})

describe('costs page', () => {
  it('puts every vendor needing a top-up in the strip, with the button that does it', async () => {
    const wrapper = await mountPage()

    const strip = wrapper.find('[data-testid="costs-attention"]')
    expect(strip.attributes('role')).toBe('alert')
    expect(strip.find('[data-testid="costs-attention-top-up-micropay"]').attributes('data-to'))
      .toBe('https://site.micropay.co.il/pricing.php')
    expect(strip.text()).toContain('admin.backoffice.costs.reasons.runway_critical')
  })

  it('shows a card\'s balance, burn and runway, and only its https links', async () => {
    const wrapper = await mountPage()

    const card = wrapper.find('[data-testid="costs-provider-micropay"]')
    expect(card.find('[data-testid="costs-balance-micropay"]').text()).toContain('400')
    expect(card.find('[data-testid="costs-runway-micropay"]').text()).toContain('days=1.3')
    expect(card.find('[data-testid="costs-link-micropay-top_up"]').exists()).toBe(true)
    expect(card.find('[data-testid="costs-link-micropay-billing"]').exists()).toBe(true)
    expect(card.find('[data-testid="costs-link-micropay-keys"]').exists()).toBe(false)
    expect(card.find('[data-testid="costs-record-micropay"]').exists()).toBe(false)
  })

  it('tells the owner how to light up a card that needs setup, and lets them record a balance', async () => {
    const wrapper = await mountPage()

    const card = wrapper.find('[data-testid="costs-provider-openai"]')
    expect(card.find('[data-testid="costs-setup-openai"]').text()).toContain('admin.backoffice.costs.setup.balance_unknown')

    await card.find('[data-testid="costs-record-openai"]').trigger('click')
    await wrapper.find('[data-testid="costs-balance-amount"]').setValue('120.5')
    await wrapper.find('[data-testid="costs-balance-form"]').trigger('submit')
    await flushPromises()

    expect(balanceMutate).toHaveBeenCalledWith({ provider: 'openai', mode: 'balance', amount: 120.5 })
  })

  it('isolates the dates in a card\'s small print where they are rendered', async () => {
    costsState.data.value = payload()
    const providers = (costsState.data.value as { providers: Record<string, unknown>[] }).providers
    providers[0].last_exhausted_at = '2026-10-30T08:00:00Z'
    providers[0].quota = { used: 10, limit: 100, unit: 'requests', period: 'month', percent: 10, resets_at: '2026-12-01T00:00:00Z' }
    const wrapper = mount(CostsPage, { global: { stubs } })
    await flushPromises()

    const card = wrapper.find('[data-testid="costs-provider-micropay"]')
    const dated = card.findAll('span[dir="auto"]')
    expect(dated.length).toBe(2)
    for (const span of dated) expect(span.text()).toMatch(/2026/)
  })

  it('keeps vendors this deployment does not use out of the way', async () => {
    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="costs-inactive"] [data-testid="costs-provider-twilio"]').exists()).toBe(true)
  })

  it('refreshes once, then waits out the minute', async () => {
    const wrapper = await mountPage()

    await wrapper.find('[data-testid="costs-refresh"]').trigger('click')
    await flushPromises()

    expect(refreshMutate).toHaveBeenCalledTimes(1)
    expect(alertSpy.success).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="costs-refresh"]').text()).toContain('refresh_wait')

    wrapper.unmount()
  })

  it('waits as long as the server says when it turns a refresh away', async () => {
    refreshMutate.mockImplementationOnce(() => Promise.reject({ status: 429, data: { retry_after: 42 } }))
    const wrapper = await mountPage()

    await wrapper.find('[data-testid="costs-refresh"]').trigger('click')
    await flushPromises()

    expect(alertSpy.warning).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="costs-refresh"]').text()).toContain('seconds=42')

    wrapper.unmount()
  })
})
