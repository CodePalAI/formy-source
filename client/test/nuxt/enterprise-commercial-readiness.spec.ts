// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import EnterpriseProfitPanel from '~/components/backoffice/enterprise/EnterpriseProfitPanel.vue'
import EnterpriseReadinessPanel from '~/components/backoffice/enterprise/EnterpriseReadinessPanel.vue'
import EnterpriseContractPanel from '~/components/backoffice/enterprise/EnterpriseContractPanel.vue'
import EnterpriseOverview from '~/components/backoffice/enterprise/EnterpriseOverview.vue'

enableAutoUnmount(afterEach)

const state = vi.hoisted(() => ({
  profit: null as Record<string, unknown> | null,
  update: vi.fn(),
  guarded: vi.fn(),
}))

vi.mock('~/composables/query/useBackofficeEnterprise.js', () => ({
  useBackofficeEnterpriseProfitability: () => ({ data: ref(state.profit), isLoading: ref(false) }),
  useBackofficeEnterpriseNotes: () => ({ data: ref([{ id: 4, body: 'Explicit approved storage and scope bounds.' }]) }),
  useBackofficeEnterpriseActivity: () => ({ data: ref([]), isLoading: ref(false), isError: ref(false) }),
  useBackofficeEnterpriseMutations: () => ({
    updateContract: { mutateAsync: state.update },
    evaluateAlerts: { isPending: ref(false), mutateAsync: vi.fn() },
  }),
}))
mockNuxtImport('useEnterpriseStepUp', () => () => ({
  guarded: state.guarded,
  errorMessage: (error: Error) => error.message,
}))
mockNuxtImport('useRoute', () => () => ({ query: {} }))
mockNuxtImport('useRouter', () => () => ({ push: vi.fn() }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({
    locale: ref('he'),
    t: (key: string, params?: Record<string, unknown>) => `${key}${params ? ` ${JSON.stringify(params)}` : ''}`,
  }),
}))

const stubs = {
  EnterpriseNoContract: true,
  EnterpriseDocuments: true,
  UModal: true,
  UBadge: { template: '<span><slot /></span>' },
  UInput: true,
  USwitch: true,
  UIcon: true,
  USkeleton: true,
  UCard: { template: '<section><slot name="header" /><slot /></section>' },
  UAlert: { props: ['title', 'description', 'color'], template: '<div role="alert" :data-color="color">{{ title }} {{ description }}</div>' },
  UFormField: { props: ['label', 'description'], template: '<label>{{ label }}<slot /><small>{{ description }}</small></label>' },
  UButton: { props: ['disabled', 'loading'], template: '<button :disabled="disabled"><slot /></button>' },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>',
  },
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
}
const customer = {
  slug: 'readiness-test',
  documents: [
    { id: 1, contract_id: 3, kind: 'po', title: 'Purchase order' },
    { id: 2, contract_id: 3, kind: 'quote', title: 'Signed quote' },
    { id: 5, contract_id: 3, kind: 'approval', title: 'Signed numeric scope annex' },
    { id: 9, contract_id: 8, kind: 'po', title: 'Other contract PO' },
  ],
}

function readiness(contract: Record<string, unknown> = {}) {
  return mount(EnterpriseReadinessPanel, {
    props: {
      customer,
      contract: {
        id: 3, status: 'draft', readiness_version: 1,
        readiness: { data_use: 'pending', checks: {} },
        readiness_status: { ready: false, missing: ['legal', 'internal_hour_ils'], checks: {} },
        ...contract,
      },
    },
    global: { stubs },
  })
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({
    locale: ref('he'),
    t: (key: string, params?: Record<string, unknown>) => `${key}${params ? ` ${JSON.stringify(params)}` : ''}`,
  }))
  state.update.mockReset().mockResolvedValue({})
  state.guarded.mockReset().mockImplementation((_purpose, _target, payload, send) => send(payload))
  state.profit = {
    revenue: { total_agorot: 840000 },
    costs: { total_agorot: null, ai_agorot: 0, messaging_agorot: 0, infra_agorot: 280000, hours_agorot: null },
    incomplete: true,
    missing_inputs: ['internal_hour_ils'],
    margin_agorot: null,
    margin_percent: null,
    assumptions: { internal_hour_ils: null, infra_ils_per_year: 2800, usd_ils: 3.7, sms_agorot: 8, whatsapp_agorot: 20 },
  }
})

afterEach(() => vi.unstubAllGlobals())

describe('unknown enterprise cost inputs', () => {
  it('propagates completeness and financial deferral into the overview instead of hiding missing costs', async () => {
    const wrapper = mount(EnterpriseOverview, {
      props: {
        customer: { ...customer, revenue_agorot: 840000, margin_agorot: null, cost_estimate_complete: false },
        contract: { id: 3, phase: 'draft', pool_open: false },
      },
      global: { stubs: {
        ...stubs,
        EnterpriseUsageMeter: true,
        EnterpriseGrantModal: true,
        EnterpriseLedgerList: true,
        EnterpriseAiPauseButton: true,
      } },
    })
    expect(wrapper.get('[data-testid="enterprise-kpi-revenue"]').text()).toContain('profit.incomplete')
    await wrapper.setProps({ contract: { id: 3, phase: 'draft', pool_open: false, readiness_status: { financial_review_deferred: true } } })
    expect(wrapper.get('[data-testid="enterprise-kpi-revenue"]').text()).toContain('profit.financial_deferred')
  })

  it('shows unknown margin neutrally, missing input and assumed infrastructure without a zero hourly cost', () => {
    const wrapper = mount(EnterpriseProfitPanel, { props: { customer, contract: { id: 3 } }, global: { stubs } })
    expect(wrapper.get('[data-testid="enterprise-profit-incomplete"]').text()).toContain('internal_hour_ils')
    const margin = wrapper.get('[data-testid="enterprise-profit-margin"]')
    expect(margin.text()).toContain('profit.unknown')
    expect(margin.html()).not.toContain('emerald')
    expect(wrapper.text()).toContain('profit.infra_assumption')
    expect(wrapper.text()).toContain('"amount":"admin.backoffice.enterprise.profit.unknown"')
  })

  it('retains an explicitly configured zero hourly cost and a complete estimate', () => {
    Object.assign(state.profit!, {
      incomplete: false, missing_inputs: [], margin_agorot: 560000, margin_percent: 66.7,
      costs: { total_agorot: 280000, ai_agorot: 0, messaging_agorot: 0, infra_agorot: 280000, hours_agorot: 0 },
      assumptions: { internal_hour_ils: 0, infra_ils_per_year: 2800, usd_ils: 3.7, sms_agorot: 8, whatsapp_agorot: 20 },
    })
    const wrapper = mount(EnterpriseProfitPanel, { props: { customer, contract: { id: 3 } }, global: { stubs } })
    expect(wrapper.find('[data-testid="enterprise-profit-incomplete"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="enterprise-profit-margin"]').text()).not.toContain('profit.unknown')
  })

  it('labels deferred financial review without showing an approved or invented margin', () => {
    state.profit!.financial_review_deferred = true
    const wrapper = mount(EnterpriseProfitPanel, { props: { customer, contract: { id: 3 } }, global: { stubs } })
    expect(wrapper.get('[data-testid="enterprise-profit-incomplete"]').text()).toContain('profit.financial_deferred')
    expect(wrapper.get('[data-testid="enterprise-profit-margin"]').text()).toContain('profit.unknown')
    expect(wrapper.get('[data-testid="enterprise-profit-margin"]').html()).not.toContain('emerald')
  })
})

describe('documented enterprise readiness', () => {
  it('blocks only new unready contracts in the activation UI', async () => {
    const wrapper = mount(EnterpriseContractPanel, {
      props: { customer, contract: { id: 3, status: 'draft', readiness_version: 1, readiness_status: { ready: false } } },
      global: { stubs: { ...stubs, EnterpriseReadinessPanel: true } },
    })
    expect(wrapper.get('[data-testid="enterprise-contract-activate"]').attributes('disabled')).toBeDefined()
    await wrapper.setProps({ contract: { id: 3, status: 'draft', readiness_version: 1, readiness_status: { ready: true, financial_review_deferred: true } } })
    expect(wrapper.get('[data-testid="enterprise-contract-activate"]').attributes('disabled')).toBeUndefined()
    await wrapper.setProps({ contract: { id: 3, status: 'draft' } })
    expect(wrapper.get('[data-testid="enterprise-contract-activate"]').attributes('disabled')).toBeUndefined()
  })

  it('starts pending and offers only this contract’s appropriate document evidence', () => {
    const wrapper = readiness()
    expect(wrapper.get('[data-testid="enterprise-readiness-status"]').text()).toContain('readiness.pending')
    const evidence = wrapper.get('[data-testid="enterprise-readiness-evidence"]')
    expect(evidence.text()).toContain('Purchase order')
    expect(evidence.text()).not.toContain('Other contract PO')
    expect(evidence.text()).not.toContain('Signed quote')
    expect(wrapper.get('[data-testid="enterprise-readiness-data-use"]').element.value).toBe('pending')
  })

  it('shows operational readiness with financial review deferred rather than fully approved', () => {
    const wrapper = readiness({
      readiness_status: {
        ready: true, financial_review_deferred: true, missing: [],
        checks: { commercial: { required: true, complete: true, approved: false, status: 'deferred' } },
      },
    })
    const status = wrapper.get('[data-testid="enterprise-readiness-status"]')
    expect(status.text()).toContain('readiness.operationally_ready_deferred')
    expect(status.attributes('data-color')).toBe('warning')
    expect(wrapper.get('ul').text()).toContain('readiness.status.deferred')
    expect(wrapper.get('ul').text()).not.toContain('readiness.status.approved')
  })

  it('offers financial deferral only for the commercial review and records evidence instead of approval', async () => {
    const wrapper = readiness()
    await wrapper.get('[data-testid="enterprise-readiness-data-use"]').setValue('non_personal')
    await wrapper.get('[data-testid="enterprise-readiness-requirement"]').setValue('commercial')
    await wrapper.get('[data-testid="enterprise-readiness-decision"]').setValue('deferred')
    expect(wrapper.get('[data-testid="enterprise-readiness-save"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="enterprise-readiness-evidence"]').setValue('note:4')
    await wrapper.get('[data-testid="enterprise-readiness-reason"]').setValue('Staff defers financial review; cost remains unknown')
    await wrapper.get('[data-testid="enterprise-readiness-form"]').trigger('submit')
    await flushPromises()
    expect(state.update).toHaveBeenCalledWith({
      contractId: 3,
      data: { readiness: { data_use: 'non_personal', checks: { commercial: {
        status: 'deferred', note_id: 4, document_id: null, reason: 'Staff defers financial review; cost remains unknown',
      } } } },
    })
    await wrapper.get('[data-testid="enterprise-readiness-requirement"]').setValue('scope')
    expect(wrapper.get('[data-testid="enterprise-readiness-decision"]').text()).not.toContain('readiness.status.deferred')
  })

  it('records one explicit decision using existing notes, without client-authored audit fields', async () => {
    const wrapper = readiness()
    await wrapper.get('[data-testid="enterprise-readiness-data-use"]').setValue('non_personal')
    await wrapper.get('[data-testid="enterprise-readiness-requirement"]').setValue('storage')
    await wrapper.get('[data-testid="enterprise-readiness-decision"]').setValue('approved')
    expect(wrapper.get('[data-testid="enterprise-readiness-save"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="enterprise-readiness-evidence"]').setValue('note:4')
    await wrapper.get('[data-testid="enterprise-readiness-reason"]').setValue('  Actual authorizing party and bounds  ')
    await wrapper.get('[data-testid="enterprise-readiness-form"]').trigger('submit')
    await flushPromises()
    expect(state.update).toHaveBeenCalledWith({
      contractId: 3,
      data: { readiness: { data_use: 'non_personal', checks: { storage: {
        status: 'approved', note_id: 4, document_id: null, reason: 'Actual authorizing party and bounds',
      } } } },
    })
  })

  it('requires a contract document instead of a note for the signed numeric scope annex', async () => {
    const wrapper = readiness()
    await wrapper.get('[data-testid="enterprise-readiness-requirement"]').setValue('scope')
    const options = wrapper.get('[data-testid="enterprise-readiness-evidence"]')
    expect(options.text()).toContain('Signed numeric scope annex')
    expect(options.find('option[value="note:4"]').exists()).toBe(false)
    expect(options.find('option[value="document:2"]').exists()).toBe(false)
    await wrapper.get('[data-testid="enterprise-readiness-decision"]').setValue('approved')
    await options.setValue('document:5')
    await wrapper.get('[data-testid="enterprise-readiness-reason"]').setValue('Staff attests the signed annex contains the actual agreed numeric bounds')
    await wrapper.get('[data-testid="enterprise-readiness-form"]').trigger('submit')
    await flushPromises()
    expect(state.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { readiness: { data_use: 'pending', checks: { scope: {
        status: 'approved', document_id: 5, note_id: null,
        reason: 'Staff attests the signed annex contains the actual agreed numeric bounds',
      } } } },
    }))
  })

  it('retains entered evidence and reason when the server rejects a decision', async () => {
    state.update.mockRejectedValue(new Error('Evidence no longer matches'))
    const wrapper = readiness()
    await wrapper.get('[data-testid="enterprise-readiness-reason"]').setValue('Keep this text')
    await wrapper.get('[data-testid="enterprise-readiness-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-testid="enterprise-readiness-error"]').text()).toContain('Evidence no longer matches')
    expect(wrapper.get('[data-testid="enterprise-readiness-reason"]').element.value).toBe('Keep this text')
  })

  it('preserves an unsaved decision during a same-contract background refresh', async () => {
    const wrapper = readiness()
    await wrapper.get('[data-testid="enterprise-readiness-reason"]').setValue('Still being reviewed')
    await wrapper.setProps({ contract: { ...wrapper.props('contract'), revision: 2 } })
    expect(wrapper.get('[data-testid="enterprise-readiness-reason"]').element.value).toBe('Still being reviewed')
  })

  it('requires a money step-up for readiness changes on an active contract', async () => {
    const wrapper = readiness({ status: 'active' })
    await wrapper.get('[data-testid="enterprise-readiness-form"]').trigger('submit')
    await flushPromises()
    expect(state.guarded).toHaveBeenCalledWith('enterprise.money', 'contract:3', expect.any(Object), expect.any(Function))
  })
})
