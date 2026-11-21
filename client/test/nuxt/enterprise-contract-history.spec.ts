// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, ref } from 'vue'

enableAutoUnmount(afterEach)

/**
 * A customer's past and next contracts on the customer page: the sections
 * that show one contract (AI, messages, hours, alerts, reports, margin, the
 * contract and its entitlements) can open any of the customer's contracts
 * and keep it open from tab to tab, under a banner that leads back to the
 * current one. The sections about the customer as it is now ignore it.
 * A past contract's pools are history: no packs, adjustments or pause.
 */

const state = vi.hoisted(() => ({
  route: { params: { slug: 'btl', section: 'ai' } as Record<string, string>, query: {} as Record<string, string>, path: '/admin/enterprise/btl/ai' },
  push: vi.fn(),
  customer: null as Record<string, unknown> | null,
  contracts: {} as Record<number, Record<string, unknown> | undefined>,
  requested: [] as unknown[],
  usage: null as Record<string, unknown> | null,
  usageError: false,
  breakdownParams: null as { value: Record<string, unknown> } | null,
  customerError: null as Record<string, unknown> | null,
  refetch: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({ push: state.push, replace: vi.fn() }))
mockNuxtImport('useAlert', () => () => ({ error: vi.fn(), success: vi.fn(), confirm: vi.fn() }))

vi.mock('~/composables/query/useBackofficeEnterprise.js', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useBackofficeEnterpriseCustomer: () => ({
    data: ref(state.customer),
    isLoading: ref(false),
    isFetching: ref(false),
    error: ref(state.customerError),
    refetch: state.refetch,
  }),
  useBackofficeEnterpriseContract: (id: { value: number | null }) => ({
    data: computed(() => {
      state.requested.push(id.value)
      return id.value ? state.contracts[id.value] : undefined
    }),
    error: ref(null),
    refetch: vi.fn(),
  }),
  useBackofficeEnterpriseUsage: () => ({ data: ref(state.usage), isLoading: ref(false), isError: ref(state.usageError) }),
  useBackofficeEnterpriseBreakdown: (_id: unknown, params: { value: Record<string, unknown> }) => {
    state.breakdownParams = params
    return { data: ref([]), isLoading: ref(false) }
  },
  useBackofficeEnterpriseLedger: () => ({ data: ref({ data: [], meta: { total: 0 } }) }),
  useBackofficeEnterpriseGrants: () => ({ data: ref([]) }),
}))

const { panel } = vi.hoisted(() => ({
  panel: (name: string) => ({
    default: {
      name,
      props: ['customer', 'contract', 'stepUpRequired'],
      template: `<div data-testid="panel" data-name="${name}" :data-contract="contract ? contract.id : 'none'" />`,
    },
  }),
}))
vi.mock('~/components/backoffice/enterprise/EnterpriseAiPanel.vue', () => panel('ai'))
vi.mock('~/components/backoffice/enterprise/EnterpriseWorkspacesPanel.vue', () => panel('workspaces'))
vi.mock('~/components/backoffice/enterprise/EnterpriseHoursPanel.vue', () => panel('hours'))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    t: (key: string, params?: Record<string, unknown>) => (params && 'quote' in params ? `${key}[${params.quote}]` : key),
    locale: ref('he'),
  }
}

// @ts-expect-error SFC import transformed by Nuxt Vitest
import CustomerPage from '~/pages/admin/enterprise/[slug]/[[section]].vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import EnterpriseUsagePanel from '~/components/backoffice/enterprise/EnterpriseUsagePanel.vue'

const CURRENT = { id: 9, quote_number: '2027-001', phase: 'active', starts_at: '2026-11-01T00:00:00+00:00', ends_at: '2027-11-01T00:00:00+00:00', pool_open: true }
const PAST = { id: 8, quote_number: '2026-001', phase: 'export_only', starts_at: '2025-11-01T00:00:00+00:00', ends_at: '2026-11-01T00:00:00+00:00', pool_open: false }
const NEXT = { id: 10, quote_number: null, phase: 'draft', starts_at: null, ends_at: null, pool_open: false }

const stubs = {
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UIcon: true,
  UBadge: { template: '<span><slot /></span>' },
  USkeleton: { template: '<div data-testid="skeleton" />' },
  UButton: { props: ['to'], template: '<button :data-to="to ? JSON.stringify(to) : null"><slot /></button>' },
  UAlert: {
    props: ['title', 'description', 'color'],
    template: '<section :data-color="color"><h3>{{ title }}</h3><p>{{ description }}</p><slot name="actions" /></section>',
  },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :data-value="modelValue" @change="$emit(\'update:modelValue\', Number($event.target.value))"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>',
  },
}

function open(section: string, query: Record<string, string> = {}) {
  state.route.params = { slug: 'btl', section }
  state.route.query = query
  state.route.path = `/admin/enterprise/btl/${section}`
  return mountSuspended(CustomerPage, { global: { stubs } })
}

beforeEach(() => {
  vi.stubGlobal('useI18n', i18nStub)
  vi.stubGlobal('useOpnSeoMeta', vi.fn())
  vi.stubGlobal('useChildBreadcrumbs', vi.fn())
  state.push.mockReset()
  state.refetch.mockReset()
  state.requested = []
  state.customerError = null
  state.usageError = false
  state.customer = {
    id: 1,
    slug: 'btl',
    name: 'הביטוח הלאומי',
    status: 'active',
    current_contract: CURRENT,
    contracts: [NEXT, CURRENT, PAST],
    step_up_required: true,
  }
  state.contracts = { 8: PAST, 10: NEXT }
  state.usage = null
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('customer page: contract history', () => {
  it('opens a past contract in a contract tab, keeps it from tab to tab, and leads back', async () => {
    const wrapper = await open('ai', { contract: '8' })
    await flushPromises()

    expect(wrapper.get('[data-testid="panel"]').attributes('data-contract')).toBe('8')
    const banner = wrapper.get('[data-testid="enterprise-viewing-other"]')
    expect(banner.attributes('data-standing')).toBe('past')
    expect(banner.attributes('data-color')).toBe('warning')
    expect(banner.text()).toContain('admin.backoffice.enterprise.history.viewing_past[2026-001]')
    expect(JSON.parse(wrapper.get('[data-testid="enterprise-back-to-current"]').attributes('data-to') as string)).toEqual({ query: {} })

    // The contract tabs keep the past contract; the others show the customer now.
    expect(wrapper.get('[data-testid="enterprise-section-hours"]').attributes('href')).toBe('/admin/enterprise/btl/hours?contract=8')
    expect(wrapper.get('[data-testid="enterprise-section-profit"]').attributes('href')).toBe('/admin/enterprise/btl/profit?contract=8')
    expect(wrapper.get('[data-testid="enterprise-section-workspaces"]').attributes('href')).toBe('/admin/enterprise/btl/workspaces')
    expect(wrapper.get('[data-testid="enterprise-section-overview"]').attributes('href')).toBe('/admin/enterprise/btl')
    expect(wrapper.get('[data-testid="enterprise-section-ai"]').attributes('aria-current')).toBe('page')

    const switcher = wrapper.get('[data-testid="enterprise-contract-switcher"]')
    expect(switcher.attributes('data-value')).toBe('8')
    expect(switcher.findAll('option').map((option) => option.text())).toEqual([
      'admin.backoffice.enterprise.history.option_undated[#10]',
      'admin.backoffice.enterprise.history.option[2027-001]',
      'admin.backoffice.enterprise.history.option[2026-001]',
    ])
  })

  it('switches contracts through the URL, and the current one clears it', async () => {
    const wrapper = await open('hours', { contract: '8' })
    const switcher = wrapper.get('[data-testid="enterprise-contract-switcher"]')

    await switcher.setValue('10')
    expect(state.push).toHaveBeenLastCalledWith({ query: { contract: '10' } })
    await switcher.setValue('9')
    expect(state.push).toHaveBeenLastCalledWith({ query: {} })
  })

  it('shows the next contract under its own banner', async () => {
    const wrapper = await open('ai', { contract: '10' })

    expect(wrapper.get('[data-testid="panel"]').attributes('data-contract')).toBe('10')
    const banner = wrapper.get('[data-testid="enterprise-viewing-other"]')
    expect(banner.attributes('data-standing')).toBe('upcoming')
    expect(banner.attributes('data-color')).toBe('info')
  })

  it('draws the current contract outside the contract tabs, with no switcher', async () => {
    const wrapper = await open('workspaces', { contract: '8' })

    expect(wrapper.get('[data-testid="panel"]').attributes('data-contract')).toBe('9')
    expect(wrapper.find('[data-testid="enterprise-viewing-other"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-contract-switcher"]').exists()).toBe(false)
  })

  it('ignores a contract that is not this customer\'s', async () => {
    state.contracts[77] = { ...PAST, id: 77, quote_number: 'OTHER' }
    const wrapper = await open('ai', { contract: '77' })

    expect(wrapper.get('[data-testid="panel"]').attributes('data-contract')).toBe('9')
    expect(wrapper.find('[data-testid="enterprise-viewing-other"]').exists()).toBe(false)
    expect(state.requested).not.toContain(77)
  })

  it('waits for the other contract rather than drawing the current one under its banner', async () => {
    delete state.contracts[8]
    const wrapper = await open('ai', { contract: '8' })

    expect(wrapper.find('[data-testid="panel"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="skeleton"]').length).toBeGreaterThan(0)
  })

  it('offers no switcher to a customer with one contract', async () => {
    state.customer = { ...state.customer, contracts: [CURRENT] }
    const wrapper = await open('ai')

    expect(wrapper.get('[data-testid="panel"]').attributes('data-contract')).toBe('9')
    expect(wrapper.find('[data-testid="enterprise-contract-switcher"]').exists()).toBe(false)
  })
})

describe('customer page: security key and load errors', () => {
  it('asks for a security key before the guarded actions, and links to where one is registered', async () => {
    state.customer = { ...state.customer, security_key: { state: 'none', not_before: null } }
    const wrapper = await open('ai')

    const hint = wrapper.get('[data-testid="enterprise-security-key-hint"]')
    expect(hint.attributes('data-state')).toBe('none')
    expect(hint.text()).toContain('admin.backoffice.enterprise.security_key.none_title')
    expect(JSON.parse(wrapper.get('[data-testid="enterprise-security-key-register"]').attributes('data-to') as string))
      .toBe('/admin/signing-service#signing-section-keys')
  })

  it('says when a new key starts to approve, with nothing more to register', async () => {
    state.customer = { ...state.customer, security_key: { state: 'cooling_off', not_before: '2026-10-24T09:00:00+00:00' } }
    const wrapper = await open('ai')

    const hint = wrapper.get('[data-testid="enterprise-security-key-hint"]')
    expect(hint.attributes('data-state')).toBe('cooling_off')
    expect(hint.text()).toContain('admin.backoffice.enterprise.security_key.cooling_title')
    expect(hint.text()).toContain('admin.backoffice.enterprise.security_key.cooling_help')
    expect(wrapper.find('[data-testid="enterprise-security-key-register"]').exists()).toBe(false)
  })

  it('says nothing once a key approves, or where nothing asks for one', async () => {
    state.customer = { ...state.customer, security_key: { state: 'ready', not_before: null } }
    const ready = await open('ai')
    expect(ready.find('[data-testid="enterprise-security-key-hint"]').exists()).toBe(false)
    ready.unmount()

    state.customer = { ...state.customer, step_up_required: false, security_key: { state: 'none', not_before: null } }
    const off = await open('ai')
    expect(off.find('[data-testid="enterprise-security-key-hint"]').exists()).toBe(false)
  })

  it('leads a customer that does not exist back to the list, with nothing to retry', async () => {
    state.customer = null
    state.customerError = { response: { status: 404 } }
    const wrapper = await open('ai')

    expect(wrapper.text()).toContain('admin.backoffice.enterprise.errors.not_found')
    expect(JSON.parse(wrapper.get('[data-testid="enterprise-back-to-list"]').attributes('data-to') as string)).toBe('/admin/enterprise')
    expect(wrapper.text()).not.toContain('admin.backoffice.list.retry')
    expect(wrapper.find('[data-testid="panel"]').exists()).toBe(false)
  })

  it('offers a retry when the customer failed to load', async () => {
    state.customer = null
    state.customerError = { status: 500 }
    const wrapper = await open('ai')

    expect(wrapper.text()).toContain('admin.backoffice.enterprise.errors.load')
    expect(wrapper.find('[data-testid="enterprise-back-to-list"]').exists()).toBe(false)
    const retry = wrapper.findAll('button').find((button) => button.text() === 'admin.backoffice.list.retry')
    expect(retry).toBeDefined()
    await retry!.trigger('click')
    expect(state.refetch).toHaveBeenCalledTimes(1)
  })
})

describe('a contract\'s pool', () => {
  const panelStubs = {
    UAlert: { props: ['title'], template: '<section role="alert">{{ title }}</section>' },
    UCard: { template: '<div><slot name="header" /><slot /></div>' },
    UButton: { template: '<button><slot /></button>' },
    UBadge: { template: '<span><slot /></span>' },
    USelect: true,
    USwitch: true,
    UPagination: true,
    EnterpriseUsageMeter: true,
    EnterpriseBreakdownList: true,
    EnterpriseLedgerList: true,
    EnterpriseCsvButton: true,
    EnterpriseUsageChart: true,
    EnterpriseGrantModal: true,
    EnterpriseNoContract: true,
    EnterpriseAiPauseButton: { template: '<button data-testid="pause" />' },
  }

  function forecast(ended: boolean) {
    return { per_day: 1, per_month: 30, projected: 4200, limit: 5000, exhausts_at: null, elapsed_days: 365, period_days: 365, ended }
  }

  function mountPanel(contract: Record<string, unknown>) {
    return mountSuspended(EnterpriseUsagePanel, {
      props: { customer: state.customer, contract, metric: 'ai_units' },
      global: { stubs: panelStubs },
    })
  }

  it('sells packs, adjusts and pauses while the pool is open', async () => {
    state.usage = { ai: { limited: true, limit: 5000, used: 0 }, forecast: { ai_units: forecast(false) } }
    const wrapper = await mountPanel(CURRENT)

    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-ai_units-adjust"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="pause"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="enterprise-ai_units-pool-closed"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.forecast.projected')
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.forecast.exhausts')
  })

  it('offers nothing to change once the pool is closed, and totals the year', async () => {
    state.usage = { ai: null, forecast: { ai_units: forecast(true) } }
    const wrapper = await mountPanel(PAST)

    expect(wrapper.get('[data-testid="enterprise-ai_units-pool-closed"]').text()).toBe('admin.backoffice.enterprise.history.pool_closed')
    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai_units-adjust"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pause"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.forecast.year_total')
    expect(wrapper.text()).not.toContain('admin.backoffice.enterprise.forecast.exhausts')
  })

  it('tells staff a draft\'s pool opens at activation, and offers nothing to change before it', async () => {
    state.usage = { ai: null, forecast: { ai_units: forecast(false) } }
    const wrapper = await mountPanel(NEXT)

    expect(wrapper.get('[data-testid="enterprise-ai_units-pool-closed"]').text()).toBe('admin.backoffice.enterprise.history.pool_not_started')
    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai_units-adjust"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pause"]').exists()).toBe(false)
  })

  it('offers no pack or adjustment on a quota with no limit, which the server would refuse', async () => {
    state.usage = { ai: { limited: false, limit: null, used: 120 }, forecast: { ai_units: null } }
    const wrapper = await mountPanel(CURRENT)

    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai_units-adjust"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pause"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('admin.backoffice.enterprise.forecast.unlimited')
  })

  it('says the pool failed to load, rather than drawing it empty', async () => {
    state.usage = null
    state.usageError = true
    const wrapper = await mountPanel(CURRENT)

    expect(wrapper.get('[data-testid="enterprise-ai_units-usage-error"]').text()).toBe('admin.backoffice.enterprise.errors.load')
    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai_units-adjust"]').exists()).toBe(false)
  })

  it('sells nothing while the pool has not loaded', async () => {
    state.usage = null
    const wrapper = await mountPanel(CURRENT)

    expect(wrapper.find('[data-testid="enterprise-ai_units-usage-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-ai-add-pack"]').exists()).toBe(false)
  })

  it('groups the breakdown with a named radio group, not a tab strip with no panels', async () => {
    state.usage = { ai: { limited: true, limit: 5000, used: 0 }, forecast: { ai_units: forecast(false) } }
    const wrapper = await mountPanel(CURRENT)

    const group = wrapper.get('[role="radiogroup"][aria-label="admin.backoffice.enterprise.breakdown.group_label"]')
    const radios = () => group.findAll('[role="radio"]')
    const checked = () => radios().filter((radio) => radio.attributes('aria-checked') === 'true').map((radio) => radio.text().trim())
    expect(radios().map((radio) => radio.text().trim())).toEqual(['user', 'workspace', 'operation', 'month'].map((by) => `admin.backoffice.enterprise.breakdown.by_${by}`))
    expect(checked()).toEqual(['admin.backoffice.enterprise.breakdown.by_user'])
    expect(state.breakdownParams?.value).toMatchObject({ metric: 'ai_units', by: 'user' })
    expect(wrapper.find('[aria-controls]').exists()).toBe(false)

    await radios().find((radio) => radio.text().trim() === 'admin.backoffice.enterprise.breakdown.by_month')!.trigger('click')
    await flushPromises()
    expect(checked()).toEqual(['admin.backoffice.enterprise.breakdown.by_month'])
    expect(state.breakdownParams?.value).toMatchObject({ metric: 'ai_units', by: 'month' })
  })
})
