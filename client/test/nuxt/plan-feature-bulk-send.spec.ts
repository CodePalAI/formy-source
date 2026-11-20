// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import type { Ref } from 'vue'
import { FALLBACK_PLAN_MATRIX, normalizeTier } from '~/lib/billing/plan-matrix'
import { signedAllowance } from '~/lib/billing/plan-presentation'

const workspace = ref<Record<string, unknown>>({})
const openUpgrade = vi.fn()
const forms = ref([{ id: 7, slug: 'form', title: 'Form', visibility: 'public', has_signing_flow: true, definition_revision: 1 }])
const history = ref([{ id: 9, name: 'Earlier batch', form: { id: 7 }, mode: 'fill' }])
const mutation = () => ({ isPending: ref(false), mutate: vi.fn() })
const mutations = {
  estimate: mutation(), create: mutation(), send: mutation(),
  ensureRecipientStep: mutation(), remind: mutation(), createGroup: mutation(),
}
const query = () => ({ isLoading: ref(false), isFetching: ref(false), refetch: vi.fn().mockResolvedValue({}) })

vi.mock('@vueuse/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  refDebounced: <T>(source: Ref<T>) => source,
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback: unknown) => key === 'billing.enabled' ? true : fallback,
  useFeatureFlagRef: (key: string, fallback: unknown) => ref(key === 'billing.enabled' ? true : fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
  handlePlanLimitError: vi.fn(),
}))
vi.mock('~/composables/query/useContacts', () => ({
  useBulkSendForms: () => ({ forms, query: query() }),
  useContacts: () => ({ contacts: ref([]), total: ref(0), lastPage: ref(1), perPage: ref(20), query: query() }),
  useContactGroups: () => ({ groups: ref([]), query: query(), create: () => mutations.createGroup }),
  useBulkSends: () => ({
    bulkSends: history,
    query: query(),
    estimate: () => mutations.estimate,
    create: () => mutations.create,
    send: () => mutations.send,
    ensureRecipientStep: () => mutations.ensureRecipientStep,
    remind: () => mutations.remind,
  }),
  useBulkSend: () => ({ bulkSend: ref(null), recipients: ref([]), query: query() }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: ref({ bulk_send_tour_completed_at: '2026-01-01' }) }),
    completeTour: () => mutation(),
  }),
}))
vi.mock('~/composables/useBulkSendTour', () => ({
  useBulkSendTour: () => ({ startTour: vi.fn() }),
}))
vi.mock('~/composables/useBreadcrumbs', () => ({
  useBreadcrumbs: () => ({ dashboardCrumb: () => ({ label: 'Home' }) }),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: vi.fn() }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }),
}))

import BulkSendPage from '../../pages/bulk-send.vue'

const wrappers: ReturnType<typeof shallowMount>[] = []
function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, interval = 'monthly') {
  workspace.value = {
    id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier],
    plan_billing_interval: interval,
    signed_submissions_limit: signedAllowance(normalizeTier(tier, FALLBACK_PLAN_MATRIX.tiers[tier]), interval),
  }
}
function mountPage() {
  const wrapper = shallowMount(BulkSendPage, {
    global: { mocks: { $t: (key: string) => key } },
  })
  wrappers.push(wrapper)
  return wrapper
}
async function prepareBatch(wrapper: ReturnType<typeof mountPage>) {
  wrapper.vm.onFormSelected(7)
  wrapper.vm.selectedContacts = [{ id: 4, email: 'recipient@example.test' }]
  wrapper.vm.name = 'My prepared batch'
  await nextTick()
}

beforeEach(() => {
  vi.clearAllMocks()
  forms.value = [{ id: 7, slug: 'form', title: 'Form', visibility: 'public', has_signing_flow: true, definition_revision: 1 }]
  useTier('free')
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('en') }))
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('bulk-send plan entry points', () => {
  it('offers Lite before every paid mutation without losing prepared recipients', async () => {
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.runEstimate()
    wrapper.vm.confirmSend()
    wrapper.vm.doSend()
    wrapper.vm.retry(history.value[0])
    wrapper.vm.remindBatch(history.value[0])
    wrapper.vm.addRecipientStep(forms.value[0])

    for (const key of ['estimate', 'create', 'send', 'remind', 'ensureRecipientStep'] as const) {
      expect(mutations[key].mutate).not.toHaveBeenCalled()
    }
    expect(openUpgrade).toHaveBeenCalledTimes(5)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ target_plan: 'lite' }), expect.any(Object))
    expect(wrapper.vm.selectedContacts).toEqual([{ id: 4, email: 'recipient@example.test' }])
    expect(wrapper.vm.name).toBe('My prepared batch')
    expect(wrapper.vm.confirmOpen).toBe(false)
  })

  it('keeps history and reusable recipient-group preparation available on Free', async () => {
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.openBatch(history.value[0])
    wrapper.vm.saveGroup('Saved contacts')
    expect(wrapper.vm.openedBatchId).toBe(9)
    expect(wrapper.vm.openedBatch.name).toBe('Earlier batch')
    expect(mutations.createGroup.mutate).toHaveBeenCalledWith(
      { name: 'Saved contacts', contact_ids: [4] }, expect.any(Object),
    )
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not accept an estimate that finishes after a downgrade', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    const [, callbacks] = mutations.estimate.mutate.mock.lastCall!
    useTier('free')
    await nextTick()
    callbacks.onSuccess({ recipients: 1, total: 1, fits: true, can_send: true })
    expect(wrapper.vm.estimate).toBeNull()
    expect(wrapper.vm.canSend).toBe(false)
  })

  it('offers the next qualifying allowance rather than leaving a paid customer with a dead send button', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.estimate = { recipients: 1, total: 1, remaining: 0, fits: false, can_send: true }
    expect(wrapper.vm.quotaUpgradePlan).toBe('basic')
    wrapper.vm.confirmSend()
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'signed_submissions', target_plan: 'basic' }))
    expect(mutations.create.mutate).not.toHaveBeenCalled()
    expect(wrapper.vm.name).toBe('My prepared batch')
  })

  it('uses the pooled annual allowance when choosing the upgrade target', async () => {
    useTier('lite', 'yearly')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    const required = Math.max(
      Number(workspace.value.signed_submissions_limit),
      FALLBACK_PLAN_MATRIX.tiers.basic.limits.signed_submissions_limit,
    ) + 1
    wrapper.vm.estimate = {
      recipients: 1, total: required, remaining: workspace.value.signed_submissions_limit,
      fits: false, can_send: true,
    }
    expect(wrapper.vm.quotaUpgradePlan).toBe('basic')
  })

  it('does not reinterpret a configuration blocker as a purchasable allowance', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.estimate = { recipients: 1, total: 1, remaining: 0, fits: false, can_send: false }
    expect(wrapper.vm.quotaUpgradePlan).toBeNull()
  })

  it('still sends eligible paid batches and configures the form the owner actually selected', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.estimate = { recipients: 1, total: 0, fits: true, can_send: true }
    wrapper.vm.confirmSend()
    expect(wrapper.vm.confirmOpen).toBe(true)
    wrapper.vm.doSend()
    expect(mutations.create.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ form_id: 7, expected_form_revision: 1, contact_ids: [4], name: 'My prepared batch', send_now: true }),
      expect.any(Object),
    )
    wrapper.vm.addRecipientStep({ id: 8, definition_revision: 5 })
    expect(mutations.ensureRecipientStep.mutate).toHaveBeenCalledWith({ form_id: 8, expected_revision: 5 }, expect.any(Object))
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not replace a confirmed source or recipients with a later picker refresh', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.estimate = { recipients: 1, total: 0, fits: true, can_send: true }
    wrapper.vm.confirmSend()
    forms.value = [{ ...forms.value[0], definition_revision: 2, title: 'Changed elsewhere' }]
    wrapper.vm.selectedContacts.push({ id: 5, email: 'new@example.test' })
    await nextTick()
    wrapper.vm.estimate = { recipients: 2, total: 0, fits: true, can_send: true }
    wrapper.vm.doSend()
    expect(mutations.create.mutate).toHaveBeenCalledWith(expect.objectContaining({
      form_id: 7, expected_form_revision: 1, contact_ids: [4],
    }), expect.any(Object))
    expect(wrapper.vm.confirmedIntent.title).toBe('Form')
    expect(wrapper.vm.confirmedIntent.count).toBe(1)
  })

  it('ignores a late batch response after leaving and returning to a workspace', async () => {
    useTier('lite')
    const wrapper = mountPage()
    await prepareBatch(wrapper)
    wrapper.vm.estimate = { recipients: 1, total: 0, fits: true, can_send: true }
    wrapper.vm.confirmSend()
    wrapper.vm.doSend()
    const [, callbacks] = mutations.create.mutate.mock.lastCall!
    workspace.value = { ...workspace.value, id: 2 }
    await nextTick()
    workspace.value = { ...workspace.value, id: 1 }
    await nextTick()
    await prepareBatch(wrapper)
    wrapper.vm.name = 'Keep this local work'
    callbacks.onSuccess({ bulk_send: { id: 99 } })
    expect(wrapper.vm.name).toBe('Keep this local work')
    expect(wrapper.vm.selectedContacts).toHaveLength(1)
    expect(wrapper.vm.openedBatchId).toBeNull()
  })
})
