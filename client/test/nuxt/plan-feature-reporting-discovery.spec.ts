// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config, enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref, Teleport, toValue } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith, type Locale } from '../support/i18n'

enableAutoUnmount(afterEach)

type Tier = keyof typeof FALLBACK_PLAN_MATRIX.tiers
type Workspace = { id: number, plan_tier: Tier, is_readonly?: boolean, features?: Record<string, boolean> }
type Preference = { visible?: boolean, pinned?: string | boolean, order?: number, wrapped?: boolean }
const workspace = ref<Workspace>({ id: 1, plan_tier: 'free' })
const billingEnabled = ref(true)
const locale = ref<Locale>('en')
const upgrade = vi.fn()
const genericUpgrade = vi.fn()
const statsQuery = vi.fn()
const detailsQuery = vi.fn()
const invalidateStats = vi.fn()
const versionsQuery = vi.fn()
const templatesQuery = vi.fn()
const versionRestore = vi.fn()
const saveTemplate = vi.fn()
const dismissedCookie = ref<number | null>(null)
const preferences = ref<{ columns: Record<string, Preference>, globalSizing: Record<string, number> }>({
  columns: {}, globalSizing: {},
})
const viewMode = ref('table')
const setPreference = vi.fn((id: string, preference: Preference) => {
  preferences.value.columns[id] = { ...preferences.value.columns[id], ...preference }
})
const setSizing = vi.fn()
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)
const originalMocks = { ...config.global.mocks }

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => upgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: genericUpgrade }),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), confirm: vi.fn() }),
}))
vi.mock('vue-chartjs', () => ({
  Line: { name: 'LineChart', props: ['data'], template: '<div data-testid="real-chart" />' },
}))
mockNuxtImport('useCookie', () => () => dismissedCookie)
vi.mock('~/composables/query/forms/useFormStats', () => ({
  useFormStats: () => ({
    stats: (...args: unknown[]) => {
      statsQuery(...args)
      return { data: ref({ views: { '2026-08-01': 98765 }, partial_submissions: { '2026-08-01': 3 } }), isFetching: ref(false) }
    },
    statsDetails: (...args: unknown[]) => {
      detailsQuery(...args)
      return { data: ref({ views: 98765, meta_stats: {} }), isFetching: ref(false) }
    },
    invalidateStats,
  }),
}))
vi.mock('~/composables/query/forms/useFormVersions', () => ({
  useFormVersions: () => ({
    list: (...args: unknown[]) => {
      versionsQuery(...args)
      return { data: ref([]), isFetching: ref(false) }
    },
    restore: versionRestore,
    invalidate: vi.fn(),
  }),
}))
vi.mock('~/composables/query/forms/usePdfTemplates', () => ({
  usePdfTemplates: () => ({
    list: (...args: unknown[]) => {
      templatesQuery(...args)
      return { data: ref([]) }
    },
    create: saveTemplate, update: saveTemplate, invalidate: vi.fn(),
  }),
}))
vi.mock('~/composables/components/tables/useTableColumnPreferences', () => ({
  useTableColumnPreferences: () => ({
    preferences,
    getColumnPreference: (id: string) => preferences.value.columns[id] ?? {},
    setColumnPreference: setPreference,
    setColumnSizing: setSizing,
    viewMode,
    resetPreferences: vi.fn(),
    resetColumn: vi.fn(),
  }),
}))
vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    deleteSubmission: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
    deleteMultiSubmissions: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  }),
}))
vi.mock('~/components/open/forms/FormExportModal.vue', () => ({
  default: {
    name: 'FormExportModal',
    props: ['columns', 'status'],
    template: '<button type="button" data-testid="free-export">Export</button>',
  },
}))
vi.mock('~/components/open/components/ViewSubmissionModal.vue', () => ({
  default: { name: 'ViewSubmissionModal', props: ['data'], template: '<div />' },
}))
vi.mock('~/components/open/components/EditSubmissionModal.vue', () => ({
  default: { name: 'EditSubmissionModal', template: '<div />' },
}))

import FormStats from '../../components/open/forms/components/FormStats.vue'
import FormTrafficBreakdown from '../../components/open/forms/components/FormTrafficBreakdown.vue'
import StatsPage from '../../pages/forms/[slug]/show/stats.vue'
import FormCleanings from '../../components/pages/forms/show/FormCleanings.vue'
import OpenTable from '../../components/open/tables/OpenTable.vue'
import TableColumnManager from '../../components/open/tables/components/TableColumnManager.vue'
import { useTableState } from '../../composables/components/tables/useTableState'

const PassThrough = { template: '<div><slot /></div>' }
const PortalPicker = defineComponent({
  props: ['name', 'form', 'modelValue'],
  setup(props) {
    const open = ref(false)
    const id = () => props.name || 'status'
    return () => h('div', [
      h('button', { type: 'button', 'data-open-portal': id(), onClick: () => { open.value = true } }, 'Open picker'),
      open.value ? h(Teleport, { to: 'body' }, h('div', { 'data-plan-portal': id() }, 'Picker content')) : null,
    ])
  },
})
const PortalColumnMenu = defineComponent({
  props: ['items'],
  setup(_props, { slots }) {
    const open = ref(false)
    return () => h('div', [
      h('div', { onClick: () => { open.value = true } }, slots.default?.()),
      open.value ? h(Teleport, { to: 'body' }, h('div', { 'data-plan-portal': 'column-options' }, 'Column actions')) : null,
    ])
  },
})
const portal = (name: string) => document.querySelector(`[data-plan-portal="${name}"]`)
const stubs = {
  UButton: { props: ['label', 'disabled', 'loading'], template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>' },
  UTooltip: PassThrough,
  TrackClick: PassThrough,
  VForm: PassThrough,
  VTransition: PassThrough,
  UIcon: true,
  Icon: true,
  UCheckbox: true,
  UBadge: PassThrough,
  UDropdownMenu: { name: 'UDropdownMenu', props: ['items'], template: '<div><slot /></div>' },
  UInput: { props: ['modelValue'], template: '<input :value="modelValue" />' },
  UModal: {
    props: ['open'], emits: ['update:open'],
    template: '<div><span @click="$emit(\'update:open\', true)"><slot /></span><div v-if="open"><slot name="header" /><slot name="body" /><slot name="footer" /></div></div>',
  },
  UPopover: { template: '<div><slot /><slot name="content" /></div>' },
  USelectMenu: {
    props: ['items', 'modelValue'], emits: ['update:modelValue'],
    template: '<div><button v-for="item in items" :key="item.value" type="button" :data-status="item.value" @click="$emit(\'update:modelValue\', item.value)"><slot name="item-label" :item="item">{{ item.label }}</slot></button></div>',
  },
  UPagination: true,
  UAlert: true,
  USkeleton: true,
  UTable: { name: 'UTable', props: ['data', 'columns', 'caption'], template: '<table><tbody><tr v-for="row in data" :key="row.id"><td>{{ JSON.stringify(row) }}</td></tr></tbody></table>' },
  DateInput: { template: '<input type="date" />' },
  LineChart: { name: 'LineChart', props: ['data'], template: '<div data-testid="real-chart" />' },
  BarChart: true,
  SubmissionCards: true,
  SubmissionOverview: true,
  RecordOperations: true,
}

const form = (ownWorkspace = workspace.value) => ({
  id: 7, slug: 'reporting', title: 'Reporting', workspace_id: ownWorkspace.id, workspace: ownWorkspace,
  properties: [{ id: 'name', name: 'Name', type: 'text' }],
  enable_partial_submissions: true, enable_ip_tracking: true,
})
const rawRows = [
  { id: 1, name: 'Readable answer', status: 'completed', ip_address: '192.0.2.1' },
  { id: 2, name: 'Forbidden partial answer', status: 'partial', ip_address: '192.0.2.2' },
]
function useTier(tier: Tier) {
  workspace.value = { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
}

beforeEach(() => {
  useTier('free')
  billingEnabled.value = true
  locale.value = 'en'
  dismissedCookie.value = null
  preferences.value = { columns: {}, globalSizing: {} }
  viewMode.value = 'table'
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  config.global.mocks = { ...originalMocks, $t: t }
  vi.stubGlobal('defineShortcuts', () => {})
})
afterEach(() => {
  config.global.mocks = originalMocks
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('reporting plan discovery in %s', language => {
  beforeEach(() => { locale.value = language })

  it('shows Basic analytics controls without making the locked query or displaying cached metrics', async () => {
    const ownWorkspace: Workspace = { id: 2, plan_tier: 'lite' }
    useTier('pro')
    const wrapper = mount(FormStats, { props: { form: form(ownWorkspace) }, global: { stubs } })
    expect(wrapper.text()).toContain(t('plan_limits.plan_labels.basic'))
    expect(wrapper.text()).not.toContain('98765')
    expect(wrapper.get('[inert] input[type="date"]').attributes('disabled')).toBeUndefined()
    expect(toValue(statsQuery.mock.calls[0][4].enabled)).toBe(false)
    await wrapper.get(`button[aria-label="${t('forms.submissions.refresh')}"]`).trigger('click')
    expect(invalidateStats).not.toHaveBeenCalled()
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'analytics', target_plan: 'basic' }), expect.any(Object),
    )
  })

  it('shows both locked table capabilities without constructing forbidden columns or writing preferences', async () => {
    useTier('pro')
    const ownWorkspace: Workspace = { id: 2, plan_tier: 'free' }
    const tableState = useTableState(ref({ ...form(ownWorkspace), enable_partial_submissions: false, enable_ip_tracking: false }))
    const wrapper = mount(TableColumnManager, { props: { tableState }, global: { stubs, mocks: { $t: t } } })
    for (const id of ['status', 'ip_address']) {
      const button = wrapper.get(`[data-testid="submissions-locked-column-${id}"]`)
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.attributes('disabled')).toBeUndefined()
      expect(button.text()).toContain(t('plan_limits.plan_labels.basic'))
      expect(button.find('button').exists()).toBe(false)
      await button.trigger('click')
    }
    expect(upgrade).toHaveBeenCalledTimes(2)
    expect(tableState.tableColumns.value.map(column => column.id)).not.toContain('status')
    expect(tableState.tableColumns.value.map(column => column.id)).not.toContain('ip_address')
    expect(tableState.lockedColumns.value.every(column => !('accessorKey' in column) && !('accessorFn' in column))).toBe(true)
    expect(setPreference).not.toHaveBeenCalled()
  })
})

describe('analytics entry points', () => {
  it('uses Basic rather than any paid-plan bit and still honors billing-disabled deployments', () => {
    useTier('lite')
    const wrapper = mount(FormStats, { props: { form: form() }, global: { stubs } })
    expect(wrapper.find('[inert]').exists()).toBe(true)
    billingEnabled.value = false
    expect(toValue(statsQuery.mock.calls[0][4].enabled)).toBe(true)
  })

  it('does not render cached traffic data through an unrelated workspace entitlement', () => {
    const ownWorkspace: Workspace = { id: 2, plan_tier: 'free' }
    useTier('pro')
    const wrapper = mount(FormTrafficBreakdown, {
      props: { form: form(ownWorkspace), metaData: { referrers: { 'private.example.test': 999 } } },
      global: { stubs },
    })
    expect(wrapper.find('[inert]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Basic')
    expect(wrapper.text()).not.toContain('private.example.test')
  })

  it('keeps version-history and PDF-template entry points visible without opening their protected queries', async () => {
    const wrapper = mount(StatsPage, {
      props: { form: form() },
      global: { stubs: { ...stubs, FormStats: true, FormTrafficBreakdown: true } },
    })
    expect(wrapper.text()).toContain('היסטוריית גרסאות')
    expect(wrapper.text()).toContain('תבנית PDF')
    expect(toValue(detailsQuery.mock.calls[0][2].enabled)).toBe(false)
    expect(toValue(versionsQuery.mock.calls[0][2].enabled)).toBe(false)
    expect(toValue(templatesQuery.mock.calls[0][2].enabled)).toBe(false)
    await wrapper.get('button[aria-label*="היסטוריית גרסאות"]').trigger('click')
    await wrapper.get('button[aria-label*="תבנית PDF"]').trigger('click')
    expect(upgrade).toHaveBeenCalledTimes(2)
    expect(toValue(versionsQuery.mock.calls[0][2].enabled)).toBe(false)
    expect(toValue(templatesQuery.mock.calls[0][2].enabled)).toBe(false)
    expect(saveTemplate).not.toHaveBeenCalled()
    expect(versionRestore).not.toHaveBeenCalled()
  })

  it('closes an already-open history dialog on downgrade, without hiding its entry point', async () => {
    useTier('basic')
    const wrapper = mount(StatsPage, {
      props: { form: form() },
      global: { stubs: { ...stubs, FormStats: true, FormTrafficBreakdown: true } },
    })
    await wrapper.findAll('button').find(button => button.text() === 'היסטוריית גרסאות')!.trigger('click')
    expect(toValue(versionsQuery.mock.calls[0][2].enabled)).toBe(true)
    useTier('free')
    await nextTick()
    expect(toValue(versionsQuery.mock.lastCall![2].enabled)).toBe(false)
    expect(wrapper.find('button[aria-label*="היסטוריית גרסאות"]').exists()).toBe(true)
    expect(upgrade).not.toHaveBeenCalled()
  })
})

describe('submissions visibility and free controls', () => {
  it('rejects every locked-column preference path before writing', () => {
    preferences.value.columns = { ip_address: { visible: true, pinned: 'left' }, status: { visible: true } }
    const state = useTableState(ref(form()))
    for (const id of ['status', 'ip_address']) {
      state.toggleColumnVisibility(id)
      state.toggleColumnWrapping(id)
      state.toggleColumnPin(id)
      state.setColumnOrder(id, 0)
      state.handleColumnResize(id, 300)
      state.columnVisibility.value = { [id]: true }
      state.columnPinning.value = { left: [id], right: [] }
      state.columnOrder.value = [id]
    }
    expect(upgrade).toHaveBeenCalledTimes(16)
    expect(setPreference).not.toHaveBeenCalled()
    expect(setSizing).not.toHaveBeenCalled()
    expect(state.columnVisibility.value.ip_address).toBe(false)
    expect(state.columnVisibility.value.status).toBe(false)
  })

  it('shows all free fields without enabling locked columns or triggering an upgrade', async () => {
    const state = useTableState(ref(form()))
    const wrapper = mount(TableColumnManager, { props: { tableState: state }, global: { stubs, mocks: { $t: t } } })
    const lastMenu = wrapper.findAllComponents({ name: 'UDropdownMenu' }).at(-1)!
    expect(lastMenu.props('items')[0].find((item: { label: string }) => item.label === t('forms.submissions.fields.move_down')).disabled).toBe(true)
    await wrapper.findAll('button').find(button => button.text() === t('forms.submissions.fields.show_all'))!.trigger('click')
    expect(upgrade).not.toHaveBeenCalled()
    expect(state.columnVisibility.value.name).toBe(true)
    expect(state.columnVisibility.value.ip_address).toBe(false)
    expect(state.columnVisibility.value.status).toBe(false)
  })

  it('intercepts Partial before filter emission while keeping completed answers and export available', async () => {
    const wrapper = mount(OpenTable, {
      props: { form: form(), data: rawRows },
      global: { stubs, mocks: { $t: t } },
    })
    const partial = wrapper.get('[data-status="partial"]')
    expect(partial.text()).toContain('Basic')
    await partial.trigger('click')
    expect(wrapper.emitted('filter')).toBeUndefined()
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'partial_submissions', target_plan: 'basic' }), expect.any(Object))
    expect(wrapper.getComponent({ name: 'UTable' }).props('data')).toEqual([
      { id: 1, name: 'Readable answer', status: 'completed' },
    ])
    expect(wrapper.getComponent({ name: 'ViewSubmissionModal' }).props('data')).toEqual([
      { id: 1, name: 'Readable answer', status: 'completed' },
    ])
    expect(wrapper.text()).not.toContain('192.0.2.')
    expect(wrapper.text()).not.toContain('Forbidden partial answer')
    const exportButton = wrapper.get('[data-testid="free-export"]')
    expect(exportButton.element.closest('[inert]')).toBeNull()
    await exportButton.trigger('click')
    await wrapper.get('[data-status="completed"]').trigger('click')
    await wrapper.get('[data-status="all"]').trigger('click')
    expect(wrapper.emitted('filter')).toEqual([[{ status: 'completed' }], [{ status: 'all' }]])
    expect(upgrade).toHaveBeenCalledOnce()
  })

  it('allows Basic opt-in columns and drops cached forbidden data and filters immediately on downgrade', async () => {
    useTier('basic')
    const wrapper = mount(OpenTable, {
      props: { form: form(), data: rawRows },
      global: { stubs, mocks: { $t: t } },
    })
    expect(wrapper.getComponent({ name: 'UTable' }).props('data')).toEqual(rawRows)
    await wrapper.get('[data-status="partial"]').trigger('click')
    expect(wrapper.emitted('filter')).toEqual([[{ status: 'partial' }]])
    expect(upgrade).not.toHaveBeenCalled()
    useTier('free')
    await nextTick()
    expect(wrapper.emitted('filter')?.at(-1)).toEqual([{ status: 'all' }])
    expect(wrapper.getComponent({ name: 'UTable' }).props('data')).toEqual([
      { id: 1, name: 'Readable answer', status: 'completed' },
    ])
    expect(wrapper.getComponent({ name: 'FormExportModal' }).props('columns').ip_address).toBe(false)
    expect(wrapper.getComponent({ name: 'FormExportModal' }).props('columns').status).toBe(false)
  })

  it('respects opt-in form flags even when the plan includes the capability', () => {
    useTier('basic')
    const state = useTableState(ref({ ...form(), enable_partial_submissions: false, enable_ip_tracking: false }))
    expect(state.lockedColumns.value).toEqual([])
    expect(state.availableColumns.value.map(column => column.id)).not.toContain('status')
    expect(state.availableColumns.value.map(column => column.id)).not.toContain('ip_address')
    const wrapper = mount(OpenTable, {
      props: { form: { ...form(), enable_ip_tracking: false }, data: rawRows },
      global: { stubs, mocks: { $t: t } },
    })
    expect(wrapper.getComponent({ name: 'UTable' }).props('data').every((row: Record<string, unknown>) => !('ip_address' in row))).toBe(true)
  })
})

describe('reporting portals', () => {
  it('closes an analytics date picker on downgrade without resetting its selected dates', async () => {
    useTier('basic')
    const wrapper = mount(FormStats, {
      props: { form: form() },
      global: { stubs: { ...stubs, DateInput: PortalPicker } },
    })
    const filters = wrapper.getComponent(PortalPicker).props('form')
    filters.filter_date = ['2026-08-01', '2026-08-31']
    await wrapper.get('[data-open-portal="filter_date"]').trigger('click')
    expect(portal('filter_date')).not.toBeNull()
    useTier('lite')
    await nextTick()
    expect(portal('filter_date')).toBeNull()
    expect(wrapper.getComponent(PortalPicker).props('form')).toBe(filters)
    expect(filters.filter_date).toEqual(['2026-08-01', '2026-08-31'])
    expect(toValue(statsQuery.mock.calls[0][4].enabled)).toBe(false)
    expect(invalidateStats).not.toHaveBeenCalled()
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('closes the old status menu without changing the free All filter', async () => {
    useTier('basic')
    const wrapper = mount(OpenTable, {
      props: { form: form(), data: rawRows },
      global: { stubs: { ...stubs, USelectMenu: PortalPicker } },
    })
    await wrapper.get('[data-open-portal="status"]').trigger('click')
    expect(portal('status')).not.toBeNull()
    useTier('free')
    await nextTick()
    expect(portal('status')).toBeNull()
    expect(wrapper.getComponent(PortalPicker).props('modelValue')).toBe('all')
    expect(wrapper.emitted('filter')).toBeUndefined()
    expect(upgrade).not.toHaveBeenCalled()
  })

  it('unmounts a forbidden column submenu while keeping the free field chooser available', async () => {
    useTier('basic')
    const state = useTableState(ref(form()))
    const wrapper = mount(TableColumnManager, {
      props: { tableState: state },
      global: { stubs: { ...stubs, UDropdownMenu: PortalColumnMenu } },
    })
    const ipColumn = state.orderedColumns.value.find(column => column.id === 'ip_address')!
    const optionsLabel = t('forms.submissions.fields.options_for', { field: ipColumn.header })
    await wrapper.get(`button[aria-label="${optionsLabel}"]`).trigger('click')
    expect(portal('column-options')).not.toBeNull()
    useTier('free')
    await nextTick()
    expect(portal('column-options')).toBeNull()
    expect(wrapper.find('[data-testid="submissions-locked-column-ip_address"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="submissions-fields-panel"]').exists()).toBe(true)
    expect(setPreference).not.toHaveBeenCalled()
    expect(upgrade).not.toHaveBeenCalled()
  })
})

describe('cleaning notices', () => {
  it.each([
    [['remove_branding', 'analytics'], 'basic'],
    [['email_advanced_recipients'], 'lite'],
    [['pro_integrations', 'custom_css'], 'pro'],
  ])('targets the minimum tier that restores all structured stripped features: %j', async (features, tier) => {
    const wrapper = mount(FormCleanings, {
      props: { form: { ...form(), plan_stripped_features: features, cleanings: { form: ['Stored configuration is currently unavailable.'] } } },
      global: { stubs },
    })
    expect(wrapper.text()).toContain(t(`plan_limits.plan_labels.${tier}`))
    await wrapper.findAll('button').find(button => button.text().includes(t('forms.cleanings.upgrade_cta')))!.trigger('click')
    expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: tier, feature: null }), expect.any(Object))
    expect(genericUpgrade).not.toHaveBeenCalled()
  })
})
