// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateEn } from '../support/i18n'

enableAutoUnmount(afterEach)

type Tier = keyof typeof FALLBACK_PLAN_MATRIX.tiers
type Workspace = {
  id: number
  plan_tier: Tier
  is_admin?: boolean
  is_quota_owner?: boolean
  is_yearly_plan?: boolean
  plan_billing_interval?: 'monthly' | 'yearly'
  signed_submissions_limit?: number | null
  limits: Record<string, number | string | null>
  signed_submissions_used: number
  storage_used_bytes: number
}

function workspaceFor(tier: Tier): Workspace {
  return {
    id: 1,
    plan_tier: tier,
    limits: { ...FALLBACK_PLAN_MATRIX.tiers[tier].limits },
    signed_submissions_used: 0,
    storage_used_bytes: 0,
  }
}

const workspace = ref(workspaceFor('basic'))
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const billingEnabled = ref(true)
const openUpgrade = vi.fn()

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (key: string, fallback: unknown) => {
    if (key === 'billing.enabled') return billingEnabled
    return key === 'plans' ? matrix : ref(fallback)
  },
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown) => openUpgrade(payload),
}))

// The no-card trial, while it is on offer. Its API call and wording are
// covered by plan-trial-offer.spec.ts; here, only when the banner offers it.
const trialOffer = vi.hoisted(() => ({
  available: false,
  hasForm: false,
  start: vi.fn(),
  markShown: vi.fn(),
  trackInline: vi.fn(),
}))
vi.mock('~/composables/usePlanTrialOffer', async () => {
  const { computed, ref } = await import('vue')
  return {
    usePlanTrialOffer: () => ({
      available: computed(() => trialOffer.available),
      hasForm: computed(() => trialOffer.hasForm),
      tier: computed(() => 'basic'),
      planName: computed(() => 'Basic'),
      days: computed(() => 14),
      trialSigned: computed(() => 150),
      starting: ref(false),
      error: ref(''),
      markShown: trialOffer.markShown,
      start: trialOffer.start,
      trackInline: trialOffer.trackInline,
    }),
  }
})

const PlanUsageBanner = (await import('~/components/dashboard/PlanUsageBanner.vue')).default

function mountBanner() {
  return mount(PlanUsageBanner, {
    global: {
      stubs: {
        UIcon: true,
        UButton: { props: ['label'], template: '<button>{{ label }}</button>' },
        ULink: { props: ['to', 'target'], template: '<a :data-route="to?.name" :target="target"><slot /></a>' },
      },
    },
  })
}

beforeEach(() => {
  workspace.value = workspaceFor('basic')
  matrix.value = structuredClone(FALLBACK_PLAN_MATRIX)
  billingEnabled.value = true
  openUpgrade.mockReset()
  trialOffer.available = false
  trialOffer.hasForm = false
  trialOffer.start.mockReset().mockResolvedValue(null)
  trialOffer.markShown.mockReset()
  vi.stubGlobal('useI18n', () => ({ t: translateEn, locale: ref('en') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('plan usage upgrade recommendations', () => {
  it.each([
    { tier: 'free', used: 4, target: 'lite' },
    { tier: 'lite', used: 20, target: 'basic' },
    { tier: 'basic', used: 120, target: 'pro' },
    { tier: 'pro', used: 400, target: 'enterprise' },
    { tier: 'basic', used: 501, target: 'enterprise' },
  ] satisfies { tier: Tier, used: number, target: Tier }[])(
    'offers $target rather than the current $tier plan at $used signed documents',
    async ({ tier, used, target }) => {
      workspace.value = workspaceFor(tier)
      workspace.value.signed_submissions_used = used
      const wrapper = mountBanner()

      await wrapper.get('button').trigger('click')

      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({
        code: 'signed_submissions',
        current: used,
        limit: workspace.value.limits.signed_submissions_limit,
        target_plan: target,
      }))
    },
  )

  it('offers more storage before the current allowance is completely full', async () => {
    workspace.value.storage_used_bytes = 4_000_000_000
    const wrapper = mountBanner()

    await wrapper.get('button').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      code: 'workspace_storage',
      target_plan: 'pro',
    }))
  })

  it.each([
    { tier: 'lite', limit: 300, used: 275, target: 'basic' },
    { tier: 'basic', limit: 1800, used: 1500, target: 'pro' },
    { tier: 'pro', limit: 6000, used: 5500, target: 'enterprise' },
    { tier: 'basic', limit: 1800, used: 7000, target: 'enterprise' },
  ] satisfies { tier: Tier, limit: number, used: number, target: Tier }[])(
    'compares the annual $tier allowance with annual $target capacity',
    async ({ tier, limit, used, target }) => {
      workspace.value = workspaceFor(tier)
      workspace.value.is_yearly_plan = true
      workspace.value.plan_billing_interval = 'yearly'
      workspace.value.signed_submissions_limit = limit
      workspace.value.signed_submissions_used = used
      const wrapper = mountBanner()

      expect(wrapper.text()).toContain(`${used.toLocaleString('en')} / ${limit.toLocaleString('en')}`)
      await wrapper.get('button').trigger('click')

      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({
        code: 'signed_submissions',
        current: used,
        limit,
        target_plan: target,
      }))
    },
  )

  it('does not warn after one monthly allocation when the annual pool is still mostly unused', () => {
    workspace.value.plan_billing_interval = 'yearly'
    workspace.value.signed_submissions_limit = 1800
    workspace.value.signed_submissions_used = 160

    expect(mountBanner().find('button').exists()).toBe(false)
  })

  it('uses the quota owner cadence rather than an annual lower-tier co-admin', async () => {
    workspace.value = workspaceFor('pro')
    workspace.value.is_yearly_plan = true
    workspace.value.plan_billing_interval = 'monthly'
    workspace.value.signed_submissions_limit = 500
    workspace.value.signed_submissions_used = 400

    await mountBanner().get('button').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      limit: 500,
      target_plan: 'enterprise',
    }))
  })

  it('preserves an explicitly unlimited effective allowance', () => {
    workspace.value.signed_submissions_limit = null
    workspace.value.signed_submissions_used = 900

    expect(mountBanner().find('button').exists()).toBe(false)
  })

  it('offers details instead of a plan that cannot satisfy the quota', async () => {
    workspace.value = workspaceFor('pro')
    workspace.value.signed_submissions_used = 550
    matrix.value.tiers.enterprise.limits.signed_submissions_limit = 500
    const wrapper = mountBanner()

    expect(wrapper.get('button').text()).toBe('View limit details')
    await wrapper.get('button').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: null }))
  })

  it('does not show an upgrade prompt below the warning threshold', () => {
    workspace.value.signed_submissions_used = 100
    expect(mountBanner().find('button').exists()).toBe(false)
  })

  it('does not warn about quotas that are unlimited', () => {
    workspace.value = workspaceFor('enterprise')
    workspace.value.signed_submissions_used = 50_000
    expect(mountBanner().find('button').exists()).toBe(false)
  })

  describe('who is offered the upgrade', () => {
    beforeEach(() => {
      workspace.value = { ...workspaceFor('free'), is_admin: true, is_quota_owner: true, signed_submissions_used: 4 }
    })

    it('offers it to the account owner, whose plan the workspace runs on', async () => {
      const wrapper = mountBanner()

      expect(wrapper.find('[data-testid="plan-usage-ask-owner"]').exists()).toBe(false)
      expect(wrapper.text()).toContain('Upgrade before they stop publishing or signed submissions.')
      await wrapper.get('button').trigger('click')
      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'signed_submissions', target_plan: 'lite' }))
    })

    it.each([
      { who: 'a co-admin', is_admin: true },
      { who: 'a member', is_admin: false },
    ])('asks $who to tell the account owner, with plans to compare and nothing to buy', ({ is_admin }) => {
      workspace.value = { ...workspace.value, is_admin, is_quota_owner: false }
      const wrapper = mountBanner()

      expect(wrapper.findAll('button')).toHaveLength(0)
      const ask = wrapper.get('[data-testid="plan-usage-ask-owner"]')
      expect(ask.text()).toContain('Only the account owner can upgrade the plan. Let them know.')
      const compare = ask.get('a')
      expect(compare.text()).toBe('Compare plans')
      expect(compare.attributes('data-route')).toBe('pricing')
      expect(compare.attributes('target')).toBe('_blank')
      // Nothing here tells them they can upgrade.
      expect(wrapper.text()).toContain('When they fill up, they stop publishing or signed submissions.')
      expect(wrapper.text()).not.toContain('Upgrade before')
      // The usage itself is still theirs to see.
      expect(wrapper.text()).toContain('4 / 5')
    })

    it('keeps the trial for the account owner while it is on offer', () => {
      trialOffer.available = true
      trialOffer.hasForm = true
      workspace.value = { ...workspace.value, is_quota_owner: false }
      const wrapper = mountBanner()

      expect(wrapper.find('[data-testid="plan-usage-trial-line"]').exists()).toBe(false)
      expect(trialOffer.markShown).not.toHaveBeenCalled()
      expect(trialOffer.trackInline.mock.calls.at(-1)![0].value).toBeFalsy()
    })
  })

  describe('while the no-card trial is on offer', () => {
    beforeEach(() => {
      workspace.value = { ...workspaceFor('free'), is_admin: true, signed_submissions_used: 4 }
      trialOffer.available = true
      trialOffer.hasForm = true
    })

    it('offers the trial next to the upgrade when signing is what runs out', async () => {
      const wrapper = mountBanner()

      expect(wrapper.get('[data-testid="plan-usage-trial-line"]').text()).toBe(
        'You can also try Basic free for 14 days, with 150 signed documents a month. No card, and your account goes back to Free on its own.',
      )
      expect(trialOffer.markShown).toHaveBeenCalledWith('quota_banner', { quota: 'signed_submissions' })
      // So the sidebar's own offer card steps back on this screen.
      expect(trialOffer.trackInline.mock.calls.at(-1)![0].value).toBeTruthy()

      const buttons = wrapper.findAll('button')
      expect(buttons.map(button => button.text())).toEqual(['Start the Basic trial', 'View a suitable plan'])

      await buttons[0].trigger('click')
      expect(trialOffer.start).toHaveBeenCalledWith({ surface: 'quota_banner', properties: { quota: 'signed_submissions' } })
      expect(openUpgrade).not.toHaveBeenCalled()

      await buttons[1].trigger('click')
      expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'signed_submissions', target_plan: 'lite' }))
    })

    it('offers it for storage too, with the storage the trial gives', async () => {
      workspace.value.signed_submissions_used = 0
      workspace.value.storage_used_bytes = Number(workspace.value.limits.workspace_storage_bytes)
      const wrapper = mountBanner()

      expect(wrapper.get('[data-testid="plan-usage-trial-line"]').text()).toBe(
        'You can also try Basic free for 14 days, with 5GB of storage. No card, and your account goes back to Free on its own.',
      )
      expect(trialOffer.markShown).toHaveBeenCalledWith('quota_banner', { quota: 'workspace_storage' })

      await wrapper.findAll('button')[0].trigger('click')
      expect(trialOffer.start).toHaveBeenCalledWith({ surface: 'quota_banner', properties: { quota: 'workspace_storage' } })
    })

    it('keeps to the upgrade when the trial would not lift the quota', () => {
      matrix.value.tiers.basic.limits.workspace_storage_bytes = matrix.value.tiers.free.limits.workspace_storage_bytes
      workspace.value.signed_submissions_used = 0
      workspace.value.storage_used_bytes = Number(workspace.value.limits.workspace_storage_bytes)
      const wrapper = mountBanner()

      expect(wrapper.find('[data-testid="plan-usage-trial-line"]').exists()).toBe(false)
      expect(wrapper.findAll('button')).toHaveLength(1)
    })

    it('waits for a first form, and a workspace this user runs', () => {
      trialOffer.hasForm = false
      expect(mountBanner().find('[data-testid="plan-usage-trial-line"]').exists()).toBe(false)

      trialOffer.hasForm = true
      workspace.value.is_admin = false
      expect(mountBanner().find('[data-testid="plan-usage-trial-line"]').exists()).toBe(false)
    })
  })
})
