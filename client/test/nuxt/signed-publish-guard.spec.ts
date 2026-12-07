// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, ref } from 'vue'

enableAutoUnmount(afterEach)

const { overlay, billingEnabled, openUpgrade, fetchQuery, alerts, logEvent } = vi.hoisted(() => ({
  overlay: { create: vi.fn() },
  billingEnabled: { value: true },
  openUpgrade: vi.fn(),
  fetchQuery: vi.fn(),
  alerts: { success: vi.fn(), warning: vi.fn() },
  logEvent: vi.fn(),
}))

mockNuxtImport('useAlert', () => () => alerts)
mockNuxtImport('useAmplitude', () => () => ({ logEvent }))

vi.mock('~/composables/useFeatureFlag', async () => {
  const { computed, ref } = await import('vue')
  return {
    useFeatureFlagRef: (key: string, fallback: unknown) => (key === 'billing.enabled'
      ? computed(() => billingEnabled.value)
      : ref(fallback)),
  }
})
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown, options: unknown) => openUpgrade(payload, options),
}))
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ fetchQuery }),
}))

const { useSignedPublishGuard, useSignedAllowanceToasts } = await import('~/composables/useSignedAllowance')

const signatureForm = { id: 5, workspace_id: 3, visibility: 'draft', properties: [{ id: 'sig', type: 'signature' }] }
const workspaceAt = (used: number) => ({
  id: 3,
  plan_tier: 'free',
  is_quota_owner: true,
  signed_submissions_used: used,
  signed_submissions_limit: 5,
})

function guard() {
  let api: ReturnType<typeof useSignedPublishGuard> | null = null
  mount(defineComponent({
    setup() {
      api = useSignedPublishGuard()
      return () => null
    },
  }))
  return api!
}

function answers(...choices: unknown[]) {
  for (const choice of choices) {
    overlay.create.mockImplementationOnce(() => ({ open: vi.fn(() => Promise.resolve(choice)) }))
  }
}

beforeEach(() => {
  overlay.create.mockReset()
  openUpgrade.mockReset()
  alerts.success.mockReset()
  alerts.warning.mockReset()
  fetchQuery.mockReset().mockImplementation(() => Promise.resolve([workspaceAt(4)]))
  billingEnabled.value = true
  // The Nuxt test setup stubs `useOverlay` globally; this spec watches it.
  vi.stubGlobal('useOverlay', () => overlay)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('en') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('asking before a signature form is published', () => {
  it('publishes without asking while plenty is left, nobody signs, or billing is off', async () => {
    const { confirmPublish } = guard()
    fetchQuery.mockResolvedValue([workspaceAt(1)])
    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(1), surface: 'editor' })).toBe('publish')
    expect(await confirmPublish({ form: { ...signatureForm, properties: [] }, workspace: workspaceAt(5), surface: 'editor' })).toBe('publish')
    billingEnabled.value = false
    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(5), surface: 'editor' })).toBe('publish')
    expect(overlay.create).not.toHaveBeenCalled()
  })

  it('asks with the freshly read balance, and asks again on every later publish', async () => {
    const { confirmPublish } = guard()
    answers('cancel', 'publish')

    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(1), surface: 'editor' })).toBe('cancel')
    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(1), surface: 'editor' })).toBe('publish')

    // A new overlay each time: a closed `destroyOnClose` overlay is gone.
    expect(overlay.create).toHaveBeenCalledTimes(2)
    const opened = overlay.create.mock.results[0].value.open
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({
      form: signatureForm,
      workspace: expect.objectContaining({ signed_submissions_used: 4 }),
      surface: 'editor',
    }))
  })

  it('leaves the form as it is and opens the next plan when the author chooses to upgrade', async () => {
    const { confirmPublish } = guard()
    answers('upgrade')

    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(4), surface: 'share_page' })).toBe('cancel')
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'signed_submissions', current: 4, limit: 5, target_plan: 'lite' }),
      { workspaceId: 3 },
    )
  })

  it('publishes after the trial starts', async () => {
    const { confirmPublish } = guard()
    answers('trial')
    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(5), surface: 'editor' })).toBe('publish')
  })

  it('never stands in the way when the question cannot be asked', async () => {
    const { confirmPublish } = guard()
    overlay.create.mockImplementationOnce(() => { throw new Error('Overlay not found') })

    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(5), surface: 'editor' })).toBe('publish')
  })

  it('reads the cached balance when a fresh one does not arrive', async () => {
    const { confirmPublish } = guard()
    fetchQuery.mockRejectedValueOnce(new Error('offline'))
    answers('cancel')

    expect(await confirmPublish({ form: signatureForm, workspace: workspaceAt(5), surface: 'editor' })).toBe('cancel')
    expect(overlay.create.mock.results[0].value.open).toHaveBeenCalledWith(expect.objectContaining({
      workspace: expect.objectContaining({ signed_submissions_used: 5 }),
    }))
  })
})

describe('the summary after a publish', () => {
  function toasts() {
    let api: ReturnType<typeof useSignedAllowanceToasts> | null = null
    mount(defineComponent({
      setup() {
        api = useSignedAllowanceToasts()
        return () => null
      },
    }))
    return api!
  }
  const payload = (used: number, targetPlan: string | null = 'lite') => ({
    limit: 5,
    used,
    window: 'calendar_month',
    resets_at: '2026-11-01T00:00:00+02:00',
    target_plan: targetPlan,
  })

  it('stays a quiet line while plenty is left', () => {
    const { announce } = toasts()
    expect(announce({ payload: payload(1), workspace: workspaceAt(1), surface: 'share_page' })).toBe(true)
    expect(alerts.success).toHaveBeenCalledWith('signed_allowance.toast.published_line', 10000, {})
    expect(alerts.warning).not.toHaveBeenCalled()
  })

  it('counts what is left, says what happens next, and offers the next plan as the primary action', () => {
    const { announce } = toasts()
    announce({ payload: payload(4), workspace: workspaceAt(4), publishedCount: 3, signatureCount: 2, surface: 'bulk_publish' })

    const [body, , options] = alerts.warning.mock.calls[0]
    expect(options.title).toBe('signed_allowance.low_title')
    expect(body).toBe('signed_allowance.toast.bulk_forms signed_allowance.low_body')
    expect(options.actions).toHaveLength(1)
    expect(options.actions[0]).toMatchObject({ color: 'primary', variant: 'solid' })

    options.actions[0].onClick()
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'signed_submissions', current: 4, limit: 5, target_plan: 'lite' }),
      { workspaceId: 3 },
    )
  })

  it('points everyone else at the account owner, with nothing to buy', () => {
    const { announce } = toasts()
    announce({ payload: payload(5), workspace: { ...workspaceAt(5), is_quota_owner: false }, surface: 'editor' })

    const [body, , options] = alerts.warning.mock.calls[0]
    expect(options.title).toBe('signed_allowance.toast.exhausted_title')
    expect(body).toBe('signed_allowance.exhausted_body signed_allowance.ask_owner')
    expect(options.actions).toEqual([])
  })
})

// Duplicating a live signature form, or restoring one from the trash, puts
// it live without anyone pressing publish. The summary says that first.
describe('the summary after a duplicate or a restore', () => {
  function toasts() {
    let api: ReturnType<typeof useSignedAllowanceToasts> | null = null
    mount(defineComponent({
      setup() {
        api = useSignedAllowanceToasts()
        return () => null
      },
    }))
    return api!
  }
  const payload = (used: number) => ({ limit: 5, used, window: 'month', resets_at: '2026-11-01T00:00:00+02:00', target_plan: 'lite' })

  it('says the copy is live, with the balance, under the action\'s own title', () => {
    const { announce } = toasts()
    announce({ payload: payload(1), workspace: workspaceAt(1), surface: 'duplicate', action: 'duplicate', successTitle: 'Duplicated' })

    expect(alerts.success).toHaveBeenCalledWith(
      'signed_allowance.toast.duplicated_live signed_allowance.toast.balance', 10000, { title: 'Duplicated' },
    )
  })

  it('says a restored form is live again, and how many of several are', () => {
    const { announce } = toasts()
    announce({ payload: payload(1), workspace: workspaceAt(1), surface: 'trash_restore', action: 'restore', successTitle: 'Restored' })
    expect(alerts.success).toHaveBeenLastCalledWith(
      'signed_allowance.toast.restored_live signed_allowance.toast.balance', 10000, { title: 'Restored' },
    )

    announce({ payload: payload(1), workspace: workspaceAt(1), publishedCount: 3, signatureCount: 2, surface: 'trash_bulk_restore', action: 'restore' })
    expect(alerts.success).toHaveBeenLastCalledWith(
      'signed_allowance.toast.restored_bulk_live signed_allowance.toast.balance', 10000, {},
    )
  })

  it('warns with the next step for the account owner once the balance is low', () => {
    const { announce } = toasts()
    announce({ payload: payload(4), workspace: workspaceAt(4), surface: 'duplicate', action: 'duplicate', successTitle: 'Duplicated' })

    const [body, , options] = alerts.warning.mock.calls[0]
    expect(options.title).toBe('signed_allowance.low_title')
    expect(body).toBe('signed_allowance.toast.duplicated_live signed_allowance.low_body')
    expect(options.actions).toHaveLength(1)
    expect(alerts.success).not.toHaveBeenCalled()
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_notice_shown', {
      surface: 'duplicate', state: 'low', tier: 'free', is_quota_owner: true,
    })
  })
})
