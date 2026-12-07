// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

enableAutoUnmount(afterEach)

/*
 * Adding a signature field to a form that is already live makes it a
 * signature form the moment autosave runs. The editor says so once: the quiet
 * balance and what happens when it runs out while plenty is left, the notice
 * with the next step (for the account owner) once it is low or spent. Nothing
 * is held up.
 */

type Workspace = Record<string, unknown>

const workspace = ref<Workspace | null>(null)
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const billingEnabled = ref(true)
const openUpgrade = vi.fn()
const logEvent = vi.fn()

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace, workspaces: ref([]) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (key: string, fallback: unknown) => {
    if (key === 'billing.enabled') return billingEnabled
    return key === 'plans' ? matrix : ref(fallback)
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown, options: unknown) => openUpgrade(payload, options),
}))
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent }),
}))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ id: 7 }) }) }),
}))
vi.mock('~/composables/usePlanTrialOffer', async () => {
  const { computed, ref } = await import('vue')
  return {
    trialCoversWall: () => true,
    usePlanTrialOffer: () => ({
      available: computed(() => false),
      tier: computed(() => 'basic'),
      planName: computed(() => 'Basic'),
      days: computed(() => 14),
      starting: ref(false),
      error: ref(''),
      markShown: vi.fn(),
      start: vi.fn(),
      trackInline: vi.fn(),
    }),
  }
})

const SignedAllowanceEditorStatus = (await import('~/components/open/forms/components/SignedAllowanceEditorStatus.vue')).default

const stubs = {
  UIcon: true,
  UButton: {
    props: ['label', 'ariaLabel'],
    emits: ['click'],
    template: '<button :data-label="label" :aria-label="$attrs[\'aria-label\']" :data-testid="$attrs[\'data-testid\']" @click="$emit(\'click\')">{{ label }}</button>',
  },
  Transition: { template: '<div><slot /></div>' },
}

const stripIsolates = (value: string) => value.replace(/[\u2066-\u2069]/g, '')

function workspaceOn(tier: string, used: number, extra: Workspace = {}): Workspace {
  const limit = FALLBACK_PLAN_MATRIX.tiers[tier as keyof typeof FALLBACK_PLAN_MATRIX.tiers].limits.signed_submissions_limit
  return {
    id: 3,
    plan_tier: tier,
    plan_billing_interval: 'monthly',
    is_admin: true,
    is_quota_owner: true,
    signed_submissions_used: used,
    signed_submissions_limit: limit,
    signed_submissions_window: tier === 'free' ? 'month' : 'period',
    signed_submissions_resets_at: '2026-11-01T00:00:00+02:00',
    ...extra,
  }
}

const liveSignatureForm = { id: 41, workspace_id: 3, visibility: 'public', properties: [{ id: 'sig', type: 'signature' }] }

function mountStatus(props: Record<string, unknown> = {}) {
  return mount(SignedAllowanceEditorStatus, {
    props: { form: liveSignatureForm, justCollecting: true, ...props },
    global: { stubs },
  })
}

beforeEach(() => {
  workspace.value = workspaceOn('lite', 3)
  billingEnabled.value = true
  openUpgrade.mockReset()
  logEvent.mockReset()
  const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => translateWith(
    'en', key, typeof plural === 'number' ? { ...params, n: plural } : params,
  )
  vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('SignedAllowanceEditorStatus when a live form starts collecting signatures', () => {
  it('states the balance and what happens when it runs out, with nothing to buy', () => {
    const wrapper = mountStatus()
    const line = stripIsolates(wrapper.get('[data-testid="signed-allowance-editor-line"]').text())

    expect(line).toContain('This form collects signatures. 22 of 25 signed documents left this billing period.')
    expect(line).toContain("Once they're used, people can't sign this form until")
    expect(wrapper.find('[data-label]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="signed-allowance-editor-status"]').exists()).toBe(false)
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_notice_shown', {
      surface: 'editor', state: 'ok', tier: 'lite', is_quota_owner: true,
    })
  })

  it('stays quiet while plenty is left unless the form has just started collecting signatures', () => {
    const wrapper = mountStatus({ justCollecting: false })

    expect(wrapper.find('[data-testid="signed-allowance-editor-line"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="signed-allowance-editor-status"]').exists()).toBe(false)
  })

  it('says nothing for a draft, or with billing off', () => {
    expect(mountStatus({ form: { ...liveSignatureForm, visibility: 'draft' } }).html()).not.toContain('signed-allowance-editor')

    billingEnabled.value = false
    expect(mountStatus().html()).not.toContain('signed-allowance-editor')
  })

  it('can be closed', async () => {
    const wrapper = mountStatus()
    await wrapper.get('[data-testid="signed-allowance-editor-dismiss"]').trigger('click')
    await nextTick()

    expect(wrapper.find('[data-testid="signed-allowance-editor-line"]').exists()).toBe(false)
  })

  it('shows the account owner the next step once the balance is low', async () => {
    workspace.value = workspaceOn('lite', 21)
    const wrapper = mountStatus()

    expect(wrapper.find('[data-testid="signed-allowance-editor-line"]').exists()).toBe(false)
    const status = wrapper.get('[data-testid="signed-allowance-editor-status"]')
    expect(stripIsolates(status.text())).toContain('4 signed documents left this billing period')
    await wrapper.get('[data-testid="signed-allowance-editor-upgrade"]').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'signed_submissions', target_plan: 'basic' }), { workspaceId: 3 })
  })

  it('asks a co-admin to tell the account owner instead of offering a purchase', () => {
    workspace.value = workspaceOn('free', 5, { is_quota_owner: false })
    const wrapper = mountStatus()
    const status = wrapper.get('[data-testid="signed-allowance-editor-status"]')

    expect(status.text()).toContain('Only the account owner can upgrade the plan.')
    expect(wrapper.find('[data-testid="signed-allowance-editor-upgrade"]').exists()).toBe(false)
  })

  it('brings the notice back when the balance runs low after the quiet line was closed', async () => {
    const wrapper = mountStatus()
    await wrapper.get('[data-testid="signed-allowance-editor-dismiss"]').trigger('click')

    workspace.value = workspaceOn('lite', 22)
    await nextTick()
    await nextTick()

    expect(wrapper.find('[data-testid="signed-allowance-editor-status"]').exists()).toBe(true)
  })
})
