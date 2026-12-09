// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import SubscriptionModal from '~/components/pages/pricing/SubscriptionModal.vue'

enableAutoUnmount(afterEach)

const { changePlan, warning, push, planMatrix, partnerOffer } = vi.hoisted(() => ({
  changePlan: vi.fn(), warning: vi.fn(), push: vi.fn(),
  planMatrix: { value: {} as Record<string, unknown> },
  partnerOffer: { value: null as Record<string, unknown> | null },
}))
const active = ref({ id: 1, plan_tier: 'pro', is_admin: true, plan_billing_interval: 'monthly' })
const workspaces = ref([
  active.value,
  { id: 8, plan_tier: 'basic', is_admin: true, plan_billing_interval: 'monthly' },
])
const user = ref({
  name: 'Owner', email: 'owner@example.test', plan_tier: 'basic', is_subscribed: true,
})

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: active, currentId: computed(() => active.value.id), workspaces }),
}))
vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({
    matrix: planMatrix,
    pro: ref(FALLBACK_PLAN_MATRIX.tiers.pro),
    paidFamilies: ['lite', 'basic', 'pro'],
    tiersByKey: ref(FALLBACK_PLAN_MATRIX.tiers),
    isPurchasable: () => true,
    formatPlanPrice: (price: unknown) => String(price),
  }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: () => ref(true),
}))
vi.mock('~/composables/components/paddle/useCheckoutRoute', () => ({
  useCheckoutRoute: () => ref({ name: 'redirect-checkout' }),
}))
vi.mock('~/api/auth', () => ({
  authApi: { user: { get: vi.fn() } },
}))
vi.mock('~/composables/query/usePartnerDiscountOffer', () => ({
  usePartnerDiscountOffer: () => ({ offer: computed(() => partnerOffer.value) }),
}))
vi.mock('~/api/billing', () => ({
  billingApi: { changePlan, updateCustomerDetails: vi.fn() },
}))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: user }), invalidateUser: vi.fn() }))
mockNuxtImport('useWorkspaces', () => () => ({ invalidateAll: vi.fn() }))
mockNuxtImport('useIsAuthenticated', () => () => ({ isAuthenticated: ref(true) }))
mockNuxtImport('useAlert', () => () => ({ warning, success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useRouter', () => () => ({ push }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useCheckoutEvidence', () => () => ({ track: vi.fn() }))
mockNuxtImport('useConfetti', () => () => ({ play: vi.fn() }))
mockNuxtImport('useAppDirection', () => () => ({ isRtl: ref(false) }))

const stubs = {
  UModal: { template: '<div><slot name="body" /></div>' },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  TrackClick: { template: '<div><slot /></div>' },
  MonthlyYearlySelector: true,
  VForm: { template: '<div><slot /></div>' },
  ToggleSwitchInput: true,
  TextInput: true,
  UBadge: true,
  Icon: true,
  PlanTrialGateOffer: { template: '<div data-testid="trial-gate-offer" />' },
}

const render = (props = {}) => mount(SubscriptionModal, {
  props: { modelValue: true, plan: 'pro', scenario: 'custom_code', workspaceId: 8, ...props },
  global: { stubs },
})

beforeEach(() => {
  vi.clearAllMocks()
  active.value = { id: 1, plan_tier: 'pro', is_admin: true, plan_billing_interval: 'monthly' }
  workspaces.value = [active.value, { id: 8, plan_tier: 'basic', is_admin: true, plan_billing_interval: 'monthly' }]
  user.value = { name: 'Owner', email: 'owner@example.test', plan_tier: 'basic', is_subscribed: true }
  changePlan.mockResolvedValue({ message: 'Changed' })
  push.mockResolvedValue(undefined)
  planMatrix.value = {}
  partnerOffer.value = null
})

describe('feature pricing keeps its workspace and account context', () => {
  it('quotes and changes the requested workspace without changing the active selection', async () => {
    const wrapper = render()
    expect(wrapper.vm.currentFamily).toBe('basic')
    expect(wrapper.vm.currentWorkspace.id).toBe(8)
    wrapper.vm.onSelectPlan('pro')

    active.value = { ...active.value, id: 3 }
    wrapper.vm.confirmSelection()
    await flushPromises()

    expect(changePlan).toHaveBeenCalledWith({ workspace_id: 8, plan: 'pro', interval: 'yearly' })
    expect(active.value.id).toBe(3)
    expect(push).not.toHaveBeenCalled()
  })

  it('does not substitute an unrelated workspace while the requested one hydrates', async () => {
    workspaces.value = [active.value]
    const wrapper = render()
    expect(wrapper.get('[role="status"]').text()).toContain('pricing.subscription.errors.no_workspace')
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    expect(changePlan).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()

    workspaces.value.push({ id: 8, plan_tier: 'basic', is_admin: true, plan_billing_interval: 'monthly' })
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.vm.currentFamily).toBe('basic')
  })

  it('keeps pricing visible for members, and asks them to tell the account owner', async () => {
    workspaces.value[1].is_admin = false
    const wrapper = render()
    expect(wrapper.findAll('article')).toHaveLength(3)
    expect(wrapper.get('[role="status"]').text()).toContain('signed_allowance.ask_owner')
    expect(wrapper.findAll('article button').every(button => button.attributes('disabled') !== undefined)).toBe(true)
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    await flushPromises()
    expect(changePlan).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('asks a co-admin to tell the account owner rather than start a second subscription', async () => {
    workspaces.value[1] = { ...workspaces.value[1], is_quota_owner: false }
    const wrapper = render()
    expect(wrapper.findAll('article')).toHaveLength(3)
    expect(wrapper.get('[role="status"]').text()).toContain('signed_allowance.ask_owner')
    expect(wrapper.findAll('article button').every(button => button.attributes('disabled') !== undefined)).toBe(true)
    expect(wrapper.text()).toContain('pricing.subscription.compare_all_plans')
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    await flushPromises()
    expect(warning).toHaveBeenCalled()
    expect(changePlan).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('applies to a quota opened without a workspace id, on the active workspace', () => {
    active.value = { ...active.value, is_quota_owner: false }
    workspaces.value = [active.value]
    const wrapper = render({ workspaceId: null, scenario: 'signed_submissions', plan: 'lite' })
    expect(wrapper.get('[role="status"]').text()).toContain('signed_allowance.ask_owner')
  })

  it('lets the account owner buy for the workspace', async () => {
    workspaces.value[1] = { ...workspaces.value[1], is_quota_owner: true }
    const wrapper = render()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    await flushPromises()
    expect(changePlan).toHaveBeenCalledWith({ workspace_id: 8, plan: 'pro', interval: 'yearly' })
  })

  it.each([
    { what: 'AI usage, which is the signed-in account\'s own', props: { workspaceId: null, scenario: 'ai_generations', plan: 'lite' } },
    { what: 'an account limit the dialog only has generic copy for', props: { workspaceId: 8, scenario: 'generic', plan: 'lite', accountLimit: true } },
    { what: 'plans opened without a workspace or a wall', props: { workspaceId: null, scenario: null, plan: 'pro' } },
  ])('lets a co-admin buy for $what', ({ props }) => {
    active.value = { ...active.value, is_quota_owner: false }
    workspaces.value = [active.value, { id: 8, plan_tier: 'basic', is_admin: true, is_quota_owner: false, plan_billing_interval: 'monthly' }]
    const wrapper = render(props)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
  })

  it('rechecks workspace permissions on confirmation without discarding billing details', async () => {
    const wrapper = render()
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.form.name = 'Billing draft'
    workspaces.value[1].is_admin = false
    await flushPromises()
    wrapper.vm.confirmSelection()
    expect(wrapper.vm.form.name).toBe('Billing draft')
    expect(warning).toHaveBeenCalledOnce()
    expect(changePlan).not.toHaveBeenCalled()
  })

  it('uses the account tier for workspace creation instead of another admin subscription', async () => {
    const wrapper = render({ workspaceId: null, scenario: 'workspaces' })
    expect(wrapper.vm.currentFamily).toBe('basic')
    expect(wrapper.vm.familyCards.find(card => card.key === 'pro').isCurrent).toBe(false)
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    await flushPromises()
    expect(changePlan).toHaveBeenCalledWith({ workspace_id: 1, plan: 'pro', interval: 'yearly' })
  })

  it('uses an administered workspace for an account upgrade when the active one is read-only', async () => {
    active.value.is_admin = false
    const wrapper = render({ workspaceId: null, scenario: 'workspaces' })
    wrapper.vm.onSelectPlan('pro')
    wrapper.vm.confirmSelection()
    await flushPromises()
    expect(changePlan).toHaveBeenCalledWith({ workspace_id: 8, plan: 'pro', interval: 'yearly' })
  })

  it('offers the billing portal for an existing account with no administered workspace', () => {
    active.value.is_admin = false
    workspaces.value = [active.value]
    const wrapper = render({ workspaceId: null, scenario: 'workspaces' })
    expect(wrapper.vm.showFamilyCards).toBe(false)
    expect(wrapper.text()).toContain('pricing.subscription.manage_plan')
    expect(changePlan).not.toHaveBeenCalled()
  })
})

describe('the first-time-buyer trial in the plan modal', () => {
  const trialMatrix = { trial: { days: 14, plans: {
    lite: { monthly: true, yearly: true }, basic: { monthly: true, yearly: true }, pro: { monthly: true, yearly: true },
  } } }

  function freeUser(eligible: boolean) {
    user.value = { name: 'Owner', email: 'owner@example.test', plan_tier: 'free', is_subscribed: false, checkout_trial_eligible: eligible } as typeof user.value
    active.value = { id: 1, plan_tier: 'free', is_admin: true, plan_billing_interval: 'monthly' }
    workspaces.value = [active.value]
  }

  it('names the free days on every plan and the terms before the card is asked for', async () => {
    planMatrix.value = trialMatrix
    freeUser(true)
    const wrapper = render({ workspaceId: null, scenario: null, plan: null })

    expect(wrapper.findAll('[data-testid="subscription-trial-line"]')).toHaveLength(3)

    wrapper.vm.onSelectPlan('lite')
    await flushPromises()
    expect(wrapper.get('[data-testid="subscription-trial-summary"]').text()).toContain('pricing.subscription.trial_title')
    expect(wrapper.text()).toContain('pricing.subscription.confirm_trial_cta')
  })

  it('promises nothing to an account that has already had its trial', async () => {
    planMatrix.value = trialMatrix
    freeUser(false)
    const wrapper = render({ workspaceId: null, scenario: null, plan: null })

    expect(wrapper.find('[data-testid="subscription-trial-line"]').exists()).toBe(false)
    wrapper.vm.onSelectPlan('lite')
    await flushPromises()
    expect(wrapper.find('[data-testid="subscription-trial-summary"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('pricing.subscription.confirm_checkout_cta')
  })

  it('offers the no-card trial at a workspace wall to the account owner only', () => {
    freeUser(true)
    const owner = render({ workspaceId: null, scenario: 'signed_submissions', plan: 'lite' })
    expect(owner.find('[data-testid="trial-gate-offer"]').exists()).toBe(true)

    active.value = { ...active.value, is_quota_owner: false }
    workspaces.value = [active.value]
    const coAdmin = render({ workspaceId: null, scenario: 'signed_submissions', plan: 'lite' })
    expect(coAdmin.find('[data-testid="trial-gate-offer"]').exists()).toBe(false)
  })
})

describe('a partner member discount in the plan modal', () => {
  function freeUser() {
    user.value = { name: 'Owner', email: 'owner@example.test', plan_tier: 'free', is_subscribed: false } as typeof user.value
    active.value = { id: 1, plan_tier: 'free', is_admin: true, plan_billing_interval: 'monthly' }
    workspaces.value = [active.value]
  }

  it('says the member discount for the cycle on screen before checkout', async () => {
    freeUser()
    partnerOffer.value = {
      partnerCode: 'partner_forum_cpa',
      name: { he: 'פורום רואי חשבון', en: 'Forum CPA' },
      monthly: { percent: 30, payments: 4 },
      yearly: { percent: 10, payments: 1 },
    }
    const wrapper = render({ workspaceId: null, scenario: null, plan: null })

    wrapper.vm.onSelectPlan('lite')
    await flushPromises()
    expect(wrapper.vm.checkoutDiscountPercent).toBe(10)
    expect(wrapper.get('[data-testid="subscription-discount-line"]').text()).toBe('partner_discount.plan_modal.yearly_one')
  })

  it('says nothing when there is no partner offer', async () => {
    freeUser()
    const wrapper = render({ workspaceId: null, scenario: null, plan: null })

    wrapper.vm.onSelectPlan('lite')
    await flushPromises()
    expect(wrapper.vm.checkoutDiscountPercent).toBeNull()
    expect(wrapper.find('[data-testid="subscription-discount-line"]').exists()).toBe(false)
  })

  it('says it when opened the way useAppModals opens it, through the overlay `open` prop', async () => {
    freeUser()
    partnerOffer.value = {
      partnerCode: 'partner_forum_cpa',
      name: { he: 'פורום רואי חשבון', en: 'Forum CPA' },
      monthly: { percent: 30, payments: 4 },
      yearly: { percent: 10, payments: 1 },
    }
    const wrapper = mount(SubscriptionModal, {
      props: { open: true, yearly: false },
      global: { stubs },
    })

    wrapper.vm.onSelectPlan('basic')
    await flushPromises()
    expect(wrapper.vm.checkoutDiscountPercent).toBe(30)
    expect(wrapper.get('[data-testid="subscription-discount-line"]').text()).toBe('partner_discount.plan_modal.monthly_many')
  })
})

describe('opened through the overlay `open` prop', () => {
  // useAppModals opens the modal with useOverlay({ destroyOnClose: false }):
  // it passes `open`, never modelValue, mounts the modal already open and
  // keeps the same instance between opens.
  const overlayOpen = (props = {}) => mount(SubscriptionModal, {
    props: { open: true, plan: 'pro', ...props },
    global: { stubs },
  })

  beforeEach(() => {
    user.value = { name: 'Owner', email: 'owner@example.test', plan_tier: 'free', is_subscribed: false } as typeof user.value
    active.value = { id: 1, plan_tier: 'free', is_admin: true, plan_billing_interval: 'monthly' }
    workspaces.value = [active.value]
  })

  it('goes straight to the requested plan on the very first open', () => {
    const wrapper = overlayOpen()
    expect(wrapper.vm.currentStep).toBe(2)
    expect(wrapper.vm.currentPlan).toBe('pro')
  })

  it('stays on the plan grid when a wall opens it', () => {
    const wrapper = overlayOpen({ scenario: 'custom_code' })
    expect(wrapper.vm.currentStep).toBe(1)
  })

  it('starts afresh on every reopen of the kept instance', async () => {
    const wrapper = overlayOpen({ plan: null })
    expect(wrapper.vm.currentStep).toBe(1)
    wrapper.vm.onSelectPlan('basic')
    wrapper.vm.onTrialAccepted()
    wrapper.vm.isYearly = false
    expect(wrapper.vm.currentStep).toBe(2)
    expect(wrapper.vm.trialAccepted).toBe(true)

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.vm.currentStep).toBe(1)
    expect(wrapper.vm.trialAccepted).toBe(false)

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true, plan: 'lite', yearly: true })
    expect(wrapper.vm.currentStep).toBe(2)
    expect(wrapper.vm.currentPlan).toBe('lite')
    expect(wrapper.vm.isYearly).toBe(true)
  })
})
