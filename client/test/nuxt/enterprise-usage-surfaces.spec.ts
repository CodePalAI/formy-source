// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, ref } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { clearNuxtState } from '#app'

enableAutoUnmount(afterEach)

/**
 * What a member of a workspace an organisation's contract covers is shown
 * about the pool every colleague draws on: the counter beside each AI control,
 * the chip in the studio, the notices and the "שימוש ומכסות" tab.
 *
 * The rules that matter here are the ones the quote promises: the figures are
 * the organisation's and not the author's month, nothing offers a plan upgrade
 * as the way out, a pool that is merely spent under a contract that lets AI run
 * on is not a refusal, and the breakdown belongs to admins.
 */

const formsUsage = vi.fn()
vi.mock('~/api/forms', () => ({
  formsApi: { ai: { usage: (...args: unknown[]) => formsUsage(...args) } },
}))

const usageApi = vi.fn()
const breakdownApi = vi.fn()
const exportApi = vi.fn()
const reportsApi = vi.fn()
const downloadReportApi = vi.fn()
vi.mock('~/api/workspace', () => ({
  workspaceApi: {
    enterprise: {
      usage: (...args: unknown[]) => usageApi(...args),
      breakdown: (...args: unknown[]) => breakdownApi(...args),
      exportCsv: (...args: unknown[]) => exportApi(...args),
      reports: (...args: unknown[]) => reportsApi(...args),
      downloadReport: (...args: unknown[]) => downloadReportApi(...args),
    },
  },
}))

const downloadCsv = vi.fn()
vi.mock('~/composables/useBackofficeExport', () => ({
  downloadCsv: (...args: unknown[]) => downloadCsv(...args),
}))

const openWorkspaceSettings = vi.fn()
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openWorkspaceSettings }),
}))

const alertError = vi.fn()
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: alertError, success: vi.fn(), warning: vi.fn() }),
}))

const currentWorkspace = ref<Record<string, unknown> | null>(null)
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: currentWorkspace }),
}))

import { contractQuotaRefusal, useAiQuota } from '~/composables/forms/useAiQuota'
import { useAiQuotaText } from '~/composables/forms/useAiQuotaText'
import EnterpriseUsageNotice from '~/components/enterprise/EnterpriseUsageNotice.vue'
import EnterpriseUsageChip from '~/components/enterprise/EnterpriseUsageChip.vue'
import WorkspaceEnterpriseUsage from '~/components/workspaces/settings/EnterpriseUsage.vue'

const PERIOD_START = '2026-11-01T00:00:00+02:00'
const PERIOD_END = '2027-11-01T00:00:00+02:00'

function meter(overrides: Record<string, unknown> = {}) {
  return {
    used: 1234,
    limit: 5000,
    remaining: 3766,
    percent: 24.68,
    paused: false,
    paused_manually: false,
    overage_policy: 'pause',
    pack_units: 1000,
    level: 'ok',
    period_end: PERIOD_END,
    ...overrides,
  }
}

function usagePayload(overrides: Record<string, unknown> = {}) {
  return {
    contract: {
      id: 9,
      phase: 'active',
      starts_at: PERIOD_START,
      ends_at: PERIOD_END,
      grace_ends_at: '2027-11-15T00:00:00+02:00',
      export_ends_at: '2027-12-15T00:00:00+02:00',
      period_start: PERIOD_START,
      period_end: PERIOD_END,
      days_left: 200,
    },
    ai: meter(),
    messages: meter({ used: 120, limit: 6000, remaining: 5880, percent: 2 }),
    weights: [
      { operation: 'studio_question', units: 1, label: 'שאלה או בקשת שינוי בסטודיו' },
      { operation: 'form_from_document', units: 5, included_pages: 5, extra_page_units: 1, label: 'טופס ממסמך' },
      { operation: 'spam_check', units: 0, label: 'בדיקת ספאם' },
    ],
    alert_level: 'ok',
    customer: { name: 'הביטוח הלאומי' },
    is_customer_admin: false,
    can_see_breakdown: false,
    breakdown_scope: null,
    ...overrides,
  }
}

const COVERED = { id: 7, enterprise: { customer_name: 'הביטוח הלאומי', phase: 'active' } }

const stubs = {
  UIcon: true,
  USkeleton: true,
  UPopover: { template: '<div class="popover-stub"><slot /><div class="popover-content"><slot name="content" /></div></div>' },
  UButton: {
    props: ['label'],
    emits: ['click'],
    template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\')">{{ label }}<slot /></button>',
  },
  UAlert: {
    props: ['description', 'actions'],
    template: '<div role="alert">{{ description }}<button v-for="action in actions || []" :key="action.label" type="button" data-testid="alert-action" @click="action.onClick()">{{ action.label }}</button></div>',
  },
}

let client: QueryClient

function mountWithQuery(component: unknown, props: Record<string, unknown> = {}) {
  return mount(component as never, {
    props,
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

type Mounted = ReturnType<typeof mountWithQuery>

/** The options of the radio group named `name`, as read out, and the one that is checked. */
function radioGroup(wrapper: Mounted, name: string) {
  const group = wrapper.get(`[role="radiogroup"][aria-label="${name}"]`)
  const radios = group.findAll('[role="radio"]')
  return {
    options: radios.map((radio) => radio.text().trim()),
    checked: radios.filter((radio) => radio.attributes('aria-checked') === 'true').map((radio) => radio.text().trim()),
    option: (label: string) => {
      const radio = radios.find((candidate) => candidate.text().trim() === label)
      if (!radio) throw new Error(`no "${label}" in ${name}`)
      return radio
    },
  }
}

/** Ids that an aria-controls names but the page does not have: a tab strip with no panels fails axe (aria-valid-attr-value). */
function danglingAriaControls(wrapper: Mounted) {
  return wrapper.findAll('[aria-controls]')
    .flatMap((element) => (element.attributes('aria-controls') ?? '').split(/\s+/).filter(Boolean))
    .filter((id) => !wrapper.find(`[id="${id}"]`).exists())
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clearNuxtState(['ai-generation-quota', 'ai-generation-quota-loading', 'ai-generation-quota-loaded', 'ai-generation-quota-limits'])
  formsUsage.mockReset()
  usageApi.mockReset()
  breakdownApi.mockReset()
  exportApi.mockReset()
  reportsApi.mockReset()
  reportsApi.mockResolvedValue({ data: [] })
  downloadReportApi.mockReset()
  downloadCsv.mockReset()
  openWorkspaceSettings.mockReset()
  alertError.mockReset()
  currentWorkspace.value = COVERED
  window.localStorage.clear()
})

describe('useAiQuota under a contract', () => {
  function mountQuota(workspaceId: number | null) {
    return mount(defineComponent({
      setup: () => useAiQuota({ workspaceId: () => workspaceId }),
      render: () => h('div'),
    })).vm
  }

  it('asks for the workspace on screen, so the figure is the organisation\'s pool', async () => {
    formsUsage.mockResolvedValue({ ai_usage: { scope: 'contract', used: 10, limit: 5000, remaining: 4990, paused: false } })
    const quota = mountQuota(7)

    await quota.refresh()

    expect(formsUsage).toHaveBeenCalledWith({ params: { workspace_id: 7 } })
    expect(quota.isContract).toBe(true)
    expect(quota.remaining).toBe(4990)
  })

  it('still asks for the author\'s own allowance outside any workspace', async () => {
    formsUsage.mockResolvedValue({ ai_usage: { used: 3, limit: 30, remaining: 27 } })
    const quota = mountQuota(null)

    await quota.refresh()

    expect(formsUsage).toHaveBeenCalledWith()
    expect(quota.isContract).toBe(false)
  })

  it('does not refuse a pool that is spent when the contract lets AI run on', async () => {
    formsUsage.mockResolvedValue({ ai_usage: { scope: 'contract', used: 5000, limit: 5000, remaining: 0, paused: false } })
    const quota = mountQuota(7)

    await quota.refresh()

    expect(quota.isExhausted).toBe(false)
  })

  it('refuses up front once the pool is paused', async () => {
    formsUsage.mockResolvedValue({ ai_usage: { scope: 'contract', used: 5000, limit: 5000, remaining: 0, paused: true } })
    const quota = mountQuota(7)

    await quota.refresh()

    expect(quota.isExhausted).toBe(true)
  })

  it('builds the same refusal the server would send, with no plan to upgrade to', () => {
    expect(contractQuotaRefusal({ used: 5000, limit: 5000, paused_manually: false, period_end: PERIOD_END })).toEqual({
      type: 'plan_limit',
      code: 'enterprise_ai_quota',
      feature: 'ai_units',
      limit: 5000,
      current: 5000,
      target_plan: null,
      context: { scope: 'contract', reason: 'exhausted', period_end: PERIOD_END },
    })
    expect(contractQuotaRefusal({ used: 12, limit: 5000, paused_manually: true }).context.reason).toBe('paused')
  })
})

describe('useAiQuotaText', () => {
  function text(quotaValue: Record<string, unknown> | null, isContract: unknown) {
    return mount(defineComponent({
      setup: () => {
        const quota = ref(quotaValue)
        const remaining = computed(() => (typeof quota.value?.remaining === 'number' ? quota.value.remaining : null))
        return useAiQuotaText({ quota, remaining, isContract: computed(() => isContract) })
      },
      render: () => h('div'),
    })).vm
  }

  it('words a contract\'s figure as the organisation\'s year, and never offers an upgrade', () => {
    const copy = text({ scope: 'contract', used: 10, limit: 5000, remaining: 4990 }, true)

    expect(copy.isContract).toBe(true)
    expect(copy.hasFigure).toBe(true)
    expect(copy.remainingSentence).toBe('ai_quota.contract.remaining')
    expect(copy.remainingShort).toBe('ai_quota.contract.remaining_short')
    expect(copy.exhaustedTitle).toBe('ai_quota.contract.exhausted_title')
    expect(copy.exhaustedBody).toBe('ai_quota.contract.exhausted_body')
    expect(copy.canUpgrade).toBe(false)
  })

  it('says the pool is spent rather than counting below zero', () => {
    const copy = text({ scope: 'contract', used: 5003, limit: 5000, remaining: 0 }, true)

    expect(copy.remainingSentence).toBe('ai_quota.contract.over')
    expect(copy.remainingShort).toBe('ai_quota.contract.over_short')
  })

  it('names a pause Formy made as a pause, not as a spent pool', () => {
    const copy = text({ scope: 'contract', used: 12, limit: 5000, remaining: 4988, paused: true, paused_manually: true }, true)

    expect(copy.exhaustedTitle).toBe('ai_quota.contract.paused_title')
    expect(copy.exhaustedBody).toBe('ai_quota.contract.paused_body')
  })

  it('has nothing to count under a contract with no AI quota', () => {
    expect(text({ scope: 'contract', used: 40, limit: null, remaining: null }, true).hasFigure).toBe(false)
  })

  it('keeps the author\'s monthly wording, and the upgrade, everywhere else', () => {
    // A surface handed a `useAiQuota()` without the flag is not a contract.
    const copy = text({ used: 3, limit: 30, remaining: 27 }, undefined)

    expect(copy.isContract).toBe(false)
    expect(copy.remainingSentence).toBe('ai_quota.remaining')
    expect(copy.remainingShort).toBe('ai_quota.remaining_short')
    expect(copy.exhaustedTitle).toBe('ai_quota.exhausted_title')
    expect(copy.canUpgrade).toBe(true)
  })
})

describe('EnterpriseUsageNotice', () => {
  it('warns at 80% with what is left and when the year ends', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ ai: meter({ used: 4100, remaining: 900, percent: 82, level: 'warn' }) }) })
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()

    expect(usageApi).toHaveBeenCalledWith(7, expect.objectContaining({ signal: expect.anything() }))
    const notice = wrapper.get('[data-testid="enterprise-notice-ai_warn"]')
    expect(notice.text()).toContain('enterprise.notice.ai_warn_title')
    expect(notice.text()).toContain('enterprise.notice.ai_warn_body')
    expect(notice.attributes('role')).toBe('status')
  })

  it('tells a contract that lets AI run on where to get more, not that AI will stop', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ ai: meter({ percent: 85, level: 'warn', overage_policy: 'allow' }) }) })
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-notice-ai_warn"]').text()).toContain('enterprise.notice.ai_warn_body_allow')
  })

  it('says AI is paused and the rest keeps working, as an alert', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ ai: meter({ used: 5000, remaining: 0, percent: 100, paused: true, level: 'paused' }) }) })
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()

    const notice = wrapper.get('[data-testid="enterprise-notice-ai_paused"]')
    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain('enterprise.notice.ai_paused_body')
  })

  it('stays hidden once dismissed, until a pack changes the limit', async () => {
    const warn = usagePayload({ ai: meter({ used: 4100, remaining: 900, percent: 82, level: 'warn' }) })
    usageApi.mockResolvedValue({ enterprise: warn })
    const first = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()

    await first.get('[data-testid="enterprise-notice-dismiss-ai_warn"]').trigger('click')
    expect(first.find('[data-testid="enterprise-notice-ai_warn"]').exists()).toBe(false)
    first.unmount()

    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const again = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()
    expect(again.find('[data-testid="enterprise-notice-ai_warn"]').exists()).toBe(false)
    again.unmount()

    // A pack raised the limit; past 80% of the new one is news again.
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    usageApi.mockResolvedValue({ enterprise: usagePayload({ ai: meter({ used: 4900, limit: 6000, remaining: 1100, percent: 81.6, level: 'warn' }) }) })
    const afterPack = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()
    expect(afterPack.find('[data-testid="enterprise-notice-ai_warn"]').exists()).toBe(true)
  })

  it('keeps the export window in sight after the term, and drops the meters', async () => {
    usageApi.mockResolvedValue({
      enterprise: usagePayload({
        contract: { ...usagePayload().contract, phase: 'export_only' },
        ai: meter({ paused: true, level: 'paused' }),
      }),
    })
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED, subjects: ['contract', 'ai'] })
    await flushPromises()

    const notice = wrapper.get('[data-testid="enterprise-notice-export_only"]')
    expect(notice.text()).toContain('enterprise.notice.export_body')
    expect(wrapper.find('[data-testid="enterprise-notice-dismiss-export_only"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="enterprise-notice-ai_paused"]').exists()).toBe(false)
  })

  it('opens the usage tab from a notice', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ messages: meter({ used: 6000, limit: 6000, remaining: 0, percent: 100, level: 'full' }) }) })
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: COVERED })
    await flushPromises()

    await wrapper.get('[data-testid="enterprise-notice-messages_full"] [data-testid="enterprise-notice-details"]').trigger('click')
    expect(openWorkspaceSettings).toHaveBeenCalledWith('enterprise-usage')
  })

  it('asks nothing for a workspace no contract covers', async () => {
    const wrapper = mountWithQuery(EnterpriseUsageNotice, { workspace: { id: 3 } })
    await flushPromises()

    expect(usageApi).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="enterprise-usage-notices"]').exists()).toBe(false)
  })
})

describe('EnterpriseUsageChip', () => {
  it('shows used, left and until, with how requests are counted behind it', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload() })
    const wrapper = mountWithQuery(EnterpriseUsageChip, { workspace: COVERED })
    await flushPromises()

    const chip = wrapper.get('[data-testid="enterprise-usage-chip"]')
    expect(chip.text()).toContain('enterprise.chip.ai_label')
    expect(chip.text()).toContain('enterprise.meter.used_of')
    expect(chip.text()).toContain('enterprise.meter.remaining')
    expect(chip.text()).toContain('enterprise.meter.until')
    expect(chip.attributes('aria-label')).toBe('enterprise.chip.aria')

    // A weight of zero is free, which the line under the list says already.
    const details = wrapper.get('[data-testid="enterprise-usage-details"]')
    expect(details.text()).toContain('שאלה או בקשת שינוי בסטודיו')
    expect(details.text()).toContain('enterprise.usage.weights_document')
    expect(details.text()).not.toContain('בדיקת ספאם')

    await wrapper.get('[data-testid="enterprise-usage-chip-details"]').trigger('click')
    expect(openWorkspaceSettings).toHaveBeenCalledWith('enterprise-usage')
  })

  it('says AI is paused instead of counting', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ ai: meter({ used: 5000, remaining: 0, percent: 100, paused: true, level: 'paused' }) }) })
    const wrapper = mountWithQuery(EnterpriseUsageChip, { workspace: COVERED })
    await flushPromises()

    const chip = wrapper.get('[data-testid="enterprise-usage-chip"]')
    expect(chip.text()).toContain('enterprise.chip.paused')
    expect(chip.text()).not.toContain('enterprise.meter.used_of')
    expect(chip.classes()).toContain('bg-red-50')
  })

  it('is gone once only export is left, when AI is the owner\'s own plan again', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ contract: { ...usagePayload().contract, phase: 'export_only' } }) })
    const wrapper = mountWithQuery(EnterpriseUsageChip, { workspace: COVERED })
    await flushPromises()

    expect(wrapper.find('[data-testid="enterprise-usage-chip"]').exists()).toBe(false)
  })
})

describe('workspace settings: שימוש ומכסות', () => {
  it('shows customer admins the separate support allowance without presenting it as development usage', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({
      is_customer_admin: true,
      hours: {
        bank_hours: 20, used_hours: 3, remaining_hours: 17, committed_hours: 2, free_hours: 1,
        support_hours: 12, support_used_hours: 5, support_remaining_hours: 7, support_committed_hours: 1,
      },
    }) })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()
    const hours = wrapper.get('[data-testid="workspace-enterprise-hours"]')
    expect(hours.text()).toContain('5 / 12')
    expect(hours.findAll('dd').map((item) => item.text())).toEqual(['20', '3', '17', '2', '1', '5 / 12', '7', '1'])
    expect(hours.findAll('dt')).toHaveLength(8)
  })

  it('does not expose an hours section to an ordinary member even if an old payload has hours', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({
      hours: { bank_hours: 20, used_hours: 3, overage_agorot: 35000 },
    }) })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()
    expect(wrapper.find('[data-testid="workspace-enterprise-hours"]').exists()).toBe(false)
  })

  it('shows a member the pool without the breakdown', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload() })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    expect(wrapper.get('[data-testid="enterprise-usage-ai"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="enterprise-usage-messages"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="workspace-enterprise-breakdown"]').exists()).toBe(false)
    expect(breakdownApi).not.toHaveBeenCalled()
    // The quarterly reports name people across the organisation: admins only.
    expect(wrapper.find('[data-testid="workspace-enterprise-reports"]').exists()).toBe(false)
    expect(reportsApi).not.toHaveBeenCalled()
  })

  it('lets an organisation admin download each quarterly report as PDF or Excel', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ is_customer_admin: true, can_see_breakdown: true, breakdown_scope: 'customer' }) })
    breakdownApi.mockResolvedValue({ data: [] })
    reportsApi.mockResolvedValue({
      data: [
        { id: 31, contract_year: 1, quarter: 2, period_start: '2027-02-01T00:00:00+00:00', period_end: '2027-05-01T00:00:00+00:00', status: 'ready', formats: ['pdf', 'xlsx'] },
        { id: 30, contract_year: 1, quarter: 1, period_start: '2026-11-01T00:00:00+00:00', period_end: '2027-02-01T00:00:00+00:00', status: 'ready', formats: ['xlsx'] },
      ],
    })
    const blob = new Blob(['%PDF'])
    downloadReportApi.mockResolvedValue(blob)
    // The test DOM has no object URLs.
    const createObjectURL = vi.fn(() => 'blob:report')
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    const names: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    expect(reportsApi).toHaveBeenCalledWith(7, expect.anything())
    expect(wrapper.findAll('[data-testid="workspace-enterprise-reports-list"] li')).toHaveLength(2)
    // A report whose PDF could not be made still offers its workbook.
    expect(wrapper.find('[data-testid="workspace-enterprise-report-30-pdf"]').exists()).toBe(false)

    await wrapper.get('[data-testid="workspace-enterprise-report-31-pdf"]').trigger('click')
    await flushPromises()

    expect(downloadReportApi).toHaveBeenCalledWith(7, 31, 'pdf')
    expect(createObjectURL).toHaveBeenCalledWith(blob)
    expect(names).toEqual(['formy-usage-report-2027-02-01-y1-q2.pdf'])

    click.mockRestore()
  })

  it('says so when a report cannot be downloaded', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ is_customer_admin: true }) })
    reportsApi.mockResolvedValue({
      data: [{ id: 31, contract_year: 1, quarter: 2, period_start: '2027-02-01T00:00:00+00:00', period_end: '2027-05-01T00:00:00+00:00', status: 'ready', formats: ['pdf'] }],
    })
    downloadReportApi.mockRejectedValue(new Error('gone'))
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    await wrapper.get('[data-testid="workspace-enterprise-report-31-pdf"]').trigger('click')
    await flushPromises()

    expect(alertError).toHaveBeenCalledWith('enterprise.usage.report_failed')
  })

  it('gives an organisation admin the breakdown across workspaces, and the ledger as CSV', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ is_customer_admin: true, can_see_breakdown: true, breakdown_scope: 'customer' }) })
    breakdownApi.mockResolvedValue({ data: [{ key: '11', label: 'אביב', units: 40, count: 22 }] })
    exportApi.mockResolvedValue('date,units\n')
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    expect(breakdownApi).toHaveBeenCalledWith(7, { metric: 'ai_units', by: 'user' }, expect.anything())
    expect(wrapper.text()).toContain('enterprise.usage.scope_customer')
    expect(wrapper.text()).toContain('אביב')

    // Plain radio groups, each named: no tab strip pointing at panels that are never drawn.
    const metric = radioGroup(wrapper, 'enterprise.usage.metric_label')
    expect(metric.options).toEqual(['enterprise.usage.metric_ai', 'enterprise.usage.metric_messages'])
    expect(metric.checked).toEqual(['enterprise.usage.metric_ai'])
    const grouping = radioGroup(wrapper, 'enterprise.usage.group_label')
    expect(grouping.options).toEqual(['enterprise.usage.by_user', 'enterprise.usage.by_workspace', 'enterprise.usage.by_operation', 'enterprise.usage.by_month'])
    expect(grouping.checked).toEqual(['enterprise.usage.by_user'])
    expect(danglingAriaControls(wrapper)).toEqual([])

    await grouping.option('enterprise.usage.by_workspace').trigger('click')
    await flushPromises()
    expect(breakdownApi).toHaveBeenLastCalledWith(7, { metric: 'ai_units', by: 'workspace' }, expect.anything())
    expect(radioGroup(wrapper, 'enterprise.usage.group_label').checked).toEqual(['enterprise.usage.by_workspace'])

    await metric.option('enterprise.usage.metric_messages').trigger('click')
    await flushPromises()
    expect(breakdownApi).toHaveBeenLastCalledWith(7, { metric: 'messages', by: 'workspace' }, expect.anything())
    expect(radioGroup(wrapper, 'enterprise.usage.metric_label').checked).toEqual(['enterprise.usage.metric_messages'])

    await wrapper.get('[data-testid="workspace-enterprise-export"]').trigger('click')
    await flushPromises()
    expect(exportApi).toHaveBeenCalledWith(7, { metric: 'messages' })
    expect(downloadCsv).toHaveBeenCalledWith('date,units\n', 'usage-messages-7.csv')
  })

  it('keeps a workspace admin to their own workspace', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ can_see_breakdown: true, breakdown_scope: 'workspace' }) })
    breakdownApi.mockResolvedValue({ data: [] })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    expect(wrapper.text()).toContain('enterprise.usage.scope_workspace')
    expect(radioGroup(wrapper, 'enterprise.usage.group_label').options).toEqual(['enterprise.usage.by_user', 'enterprise.usage.by_operation', 'enterprise.usage.by_month'])
  })

  it('offers no choice of quota when the contract meters AI alone', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ messages: null, can_see_breakdown: true, breakdown_scope: 'workspace' }) })
    breakdownApi.mockResolvedValue({ data: [] })
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    expect(wrapper.find('[role="radiogroup"][aria-label="enterprise.usage.metric_label"]').exists()).toBe(false)
    expect(wrapper.findAll('[role="radiogroup"]')).toHaveLength(1)
    expect(breakdownApi).toHaveBeenLastCalledWith(7, { metric: 'ai_units', by: 'user' }, expect.anything())
  })

  it('says so when the export fails', async () => {
    usageApi.mockResolvedValue({ enterprise: usagePayload({ can_see_breakdown: true, breakdown_scope: 'workspace' }) })
    breakdownApi.mockResolvedValue({ data: [] })
    exportApi.mockRejectedValue(new Error('boom'))
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)
    await flushPromises()

    await wrapper.get('[data-testid="workspace-enterprise-export"]').trigger('click')
    await flushPromises()
    expect(alertError).toHaveBeenCalledWith('enterprise.usage.export_failed')
    expect(downloadCsv).not.toHaveBeenCalled()
  })

  it('offers a retry when the pool cannot be read', async () => {
    usageApi.mockRejectedValue(new Error('down'))
    const wrapper = mountWithQuery(WorkspaceEnterpriseUsage)

    // The read is retried once on its own before the page gives up on it.
    await vi.waitFor(() => expect(wrapper.find('[role="alert"]').exists()).toBe(true), { timeout: 4000 })
    expect(wrapper.get('[role="alert"]').text()).toContain('enterprise.usage.load_failed')

    usageApi.mockResolvedValue({ enterprise: usagePayload() })
    await wrapper.get('[data-testid="alert-action"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="enterprise-usage-ai"]').exists()).toBe(true)
  })
})
