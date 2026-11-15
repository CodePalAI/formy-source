// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, h, ref } from 'vue'
import en from '~/i18n/lang/en.json'

const workspaceRef = ref<{ id: string; name: string; plan_tier?: string; is_admin?: boolean; is_quota_owner?: boolean } | null>({
  id: 'ws-1',
  name: 'Workspace',
  plan_tier: 'pro',
})
const isSelfHostedRef = ref(false)
const billingEnabledRef = ref(true)
const dashboardFullModeState = { enabled: ref(true) }
const mockOpenSubscriptionModal = vi.fn()
const mockLogEvent = vi.fn()
const trialState = vi.hoisted(() => ({
  grant: null as null | { tier: string; days_left: number; ending_soon?: boolean; checkout_tier?: string; collects_signatures?: boolean },
}))
const offerState = vi.hoisted(() => ({
  offer: null as null | { has_signature_form: boolean; dismissed: boolean },
  inline: false,
  markShown: vi.fn(),
}))
const { mockNavigateTo } = vi.hoisted(() => ({ mockNavigateTo: vi.fn() }))

// Resolve against the copy we actually ship rather than a hand-maintained
// stub map. The upgrade card's line is assembled from plan-matrix bullets, so
// a stub would either need every `pricing.plans.*` key copied into it or would
// silently assert on raw key names.
const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => {
  const message = key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    en,
  )

  if (typeof message !== 'string') return key

  const forms = message.split(' | ')
  const chosen = forms.length > 1 && plural !== undefined ? forms[plural === 1 ? 0 : 1] : message

  return chosen.replace(/\{(\w+)\}/g, (match, name) => String(params[name] ?? match))
}

vi.mock('~/components/layouts/BaseSidebar.vue', () => ({
  default: {
    name: 'BaseSidebarStub',
    // The real sidebar probes its slots by calling them with no props
    // (`hasHeaderContent`), so a slot that destructures its props must survive
    // that call. Doing the same here is what catches it.
    setup(_props: unknown, { slots }: { slots: Record<string, Function> }) {
      slots.header?.()
      slots['footer-top']?.()
    },
    template: '<aside><header><slot name="header" /></header><nav><slot name="navigation" /></nav><footer><slot name="footer-top" /><slot name="footer" /></footer></aside>',
  },
}))

vi.mock('~/components/dashboard/WorkspaceDropdown.vue', () => ({
  default: {
    name: 'WorkspaceDropdownStub',
    setup(_props: unknown, { slots }: { slots: Record<string, Function> }) {
      return () => h('div', { class: 'workspace-dropdown-stub' }, slots.default?.({ workspace: workspaceRef.value }))
    },
  },
}))

vi.mock('~/components/workspaces/WorkspaceIcon.vue', () => ({
  default: { template: '<span class="workspace-icon-stub" />' },
}))

vi.mock('~/components/dashboard/UserDropdown.vue', () => ({
  default: {
    name: 'UserDropdownStub',
    setup(_props: unknown, { slots }: { slots: Record<string, Function> }) {
      return () => h('div', { class: 'user-dropdown-stub' }, slots.default?.({
        user: { name: 'Test User', photo_url: '/avatar.png' },
      }))
    },
  },
}))

vi.mock('~/components/global/NavigationList.vue', () => ({
  default: { props: ['items'], template: '<div class="navigation-list-stub" />' },
}))

vi.mock('~/composables/components/useSharedNavigation', () => ({
  useSharedNavigation: () => ({
    sharedNavigationSections: computed(() => []),
    createNavItem: (item: Record<string, unknown>) => item,
  }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspaceRef }),
}))

// Whether the workspace may use the Document Studio is the API's answer
// (`GET /studio/{workspace}/access`); the gate's own behaviour is covered by
// studio-gate.test.ts, so here it is just a switch.
const studioEnabledRef = ref(false)
vi.mock('~/composables/studio/useStudioGate', () => ({
  useStudioGate: () => ({ enabled: studioEnabledRef, paused: ref(false) }),
}))

vi.mock('~/composables/annual-report/useAnnualReportGate', () => ({
  useAnnualReportGate: () => ({ enabled: ref(false) }),
}))

// The same for "עין שנייה" (`GET /review/{workspace}/access`, the
// `review:access` workspace allowlist).
const reviewEnabledRef = ref(false)
vi.mock('~/composables/review/useReviewGate', () => ({
  useReviewGate: () => ({ enabled: reviewEnabledRef }),
}))

// And for employee onboarding (`GET /employees/{workspace}/access`, the
// `employee_onboarding` account flag).
const employeesEnabledRef = ref(false)
vi.mock('~/composables/employees/useEmployeesGate', () => ({
  useEmployeesGate: () => ({ enabled: employeesEnabledRef, workspaceId: ref(null) }),
}))

// AppSidebar auto-imports `useFeatureFlagRef` and `usePlanMatrix` imports it
// explicitly; mocking the module covers both resolution paths. `plans` falls
// through to the caller's default so the real plan-tier ladder still drives
// `canUpgrade`.
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (flag: string, defaultValue: unknown = null) => {
    if (flag === 'billing.enabled') return billingEnabledRef
    if (flag === 'self_hosted') return isSelfHostedRef
    return computed(() => defaultValue)
  },
}))

vi.mock('~/composables/useDashboardFullMode', () => ({
  useDashboardFullMode: () => dashboardFullModeState,
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: mockOpenSubscriptionModal }),
}))

vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent: mockLogEvent }),
}))

// The composable's own wording is covered by plan-gift-banner.spec.ts; here
// only whether the account is on the signature-form trial matters.
vi.mock('~/composables/usePlanTrial', async () => {
  const { computed } = await import('vue')
  return {
    usePlanTrial: () => ({
      isTrial: computed(() => Boolean(trialState.grant)),
      tier: computed(() => trialState.grant?.tier ?? null),
      planName: computed(() => (trialState.grant ? 'Basic' : '')),
      title: computed(() => (trialState.grant ? `Basic trial: ${trialState.grant.days_left} days left` : '')),
      daysLeft: computed(() => trialState.grant?.days_left ?? 0),
      endsAtLabel: computed(() => (trialState.grant ? '13 October 2026' : '')),
      endingSoon: computed(() => Boolean(trialState.grant?.ending_soon)),
      freeSigned: computed(() => 5),
      collectsSignatures: computed(() => trialState.grant?.collects_signatures !== false),
      checkoutTier: computed(() => trialState.grant?.checkout_tier ?? trialState.grant?.tier ?? null),
      checkoutPlanName: computed(() => {
        const tier = trialState.grant?.checkout_tier ?? trialState.grant?.tier
        return tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : ''
      }),
      appliesToWorkspace: (ws: { is_admin?: boolean; is_quota_owner?: boolean; plan_tier?: string } | null) => Boolean(trialState.grant
        && ws?.is_admin === true && ws?.is_quota_owner !== false && ws?.plan_tier === trialState.grant.tier),
    }),
  }
})

// The offer's own wording and API calls are covered by plan-trial-offer.spec.ts;
// here only which card the sidebar shows, and where it leads.
vi.mock('~/composables/usePlanTrialOffer', async () => {
  const { computed } = await import('vue')
  return {
    usePlanTrialOffer: () => ({
      available: computed(() => Boolean(offerState.offer)),
      hasSignatureForm: computed(() => Boolean(offerState.offer?.has_signature_form)),
      dismissed: computed(() => Boolean(offerState.offer?.dismissed)),
      planName: computed(() => 'Basic'),
      title: computed(() => 'Try Basic free for 14 days'),
      freeSigned: computed(() => 5),
      trialSigned: computed(() => 150),
      reasons: computed(() => []),
      markShown: offerState.markShown,
      inlineShown: computed(() => offerState.inline),
    }),
  }
})

mockNuxtImport('navigateTo', () => mockNavigateTo)

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({ t, locale: ref('en') })
;(globalThis as unknown as Record<string, unknown>).useRoute = () => ({ name: 'home' })
;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({ current: workspaceRef })
;(globalThis as unknown as Record<string, unknown>).useFeatureFlagRef = (key: string) => {
  if (key === 'billing.enabled') return billingEnabledRef
  return isSelfHostedRef
}
;(globalThis as unknown as Record<string, unknown>).useDashboardFullMode = () => dashboardFullModeState
;(globalThis as unknown as Record<string, unknown>).useAppModals = () => ({ openSubscriptionModal: mockOpenSubscriptionModal })
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent: mockLogEvent })

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import AppSidebar from '../../components/layouts/AppSidebar.vue'
// @ts-expect-error — resolves to the NavigationList stub mocked above.
import NavigationList from '~/components/global/NavigationList.vue'
import { usePlanMatrix } from '../../composables/usePlanMatrix'

// Each test's sidebar is gone before the next one changes the shared refs.
enableAutoUnmount(afterEach)

function mountSidebar() {
  return mount(AppSidebar, {
    global: {
      mocks: {
        $t: t,
      },
      stubs: {
        NuxtLink: {
          props: ['to'],
          template: '<a :data-to="JSON.stringify(to)" v-bind="$attrs"><slot /></a>',
        },
        UBadge: {
          props: ['color', 'icon'],
          template: '<span class="u-badge-stub" :data-testid="$attrs[\'data-testid\']" :data-color="color" :data-icon="icon"><slot /></span>',
        },
      },
    },
  })
}

beforeEach(() => {
  studioEnabledRef.value = false
  reviewEnabledRef.value = false
  employeesEnabledRef.value = false
  workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'pro' }
  isSelfHostedRef.value = false
  billingEnabledRef.value = true
  dashboardFullModeState.enabled.value = true
  mockOpenSubscriptionModal.mockReset()
  mockLogEvent.mockReset()
  mockNavigateTo.mockReset()
  offerState.markShown.mockReset()
  trialState.grant = null
  offerState.offer = null
  offerState.inline = false
})

describe('AppSidebar plan badge', () => {
  it('shows the current plan badge for paid workspaces', () => {
    const wrapper = mountSidebar()
    const badge = wrapper.find('[data-testid="sidebar-workspace-plan-badge"]')

    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('Pro')
    expect(badge.attributes('data-color')).toBe('primary')
    expect(badge.attributes('data-icon')).toBe('i-heroicons-sparkles-solid')
  })

  it('shows a neutral Free badge so the current plan is always visible', () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }

    const wrapper = mountSidebar()
    const badge = wrapper.find('[data-testid="sidebar-workspace-plan-badge"]')

    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('Free')
    expect(badge.attributes('data-color')).toBe('neutral')
    // Free is the icon-less baseline (no sparkle) so paid tiers stand out.
    expect(badge.attributes('data-icon')).toBeUndefined()
    expect(wrapper.find('[data-testid="sidebar-user-menu"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="sidebar-user-avatar"]').exists()).toBe(true)
  })

  it('labels Lite and Basic tiers distinctly instead of a generic Pro badge', () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'lite' }
    expect(
      mountSidebar().find('[data-testid="sidebar-workspace-plan-badge"]').text(),
    ).toBe('Lite')

    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'basic' }
    expect(
      mountSidebar().find('[data-testid="sidebar-workspace-plan-badge"]').text(),
    ).toBe('Basic')
  })

  it('omits the badge when the workspace has no resolved plan tier', () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace' }

    const wrapper = mountSidebar()
    const badge = wrapper.find('[data-testid="sidebar-workspace-plan-badge"]')

    expect(badge.exists()).toBe(false)
    expect(wrapper.find('[data-testid="sidebar-user-menu"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="sidebar-user-avatar"]').exists()).toBe(true)
  })

  it('keeps a one-tap upgrade in the phone top bar for Free workspaces only', async () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }
    const wrapper = mountSidebar()
    const chip = wrapper.find('[data-testid="mobile-header-upgrade"]')

    expect(chip.exists()).toBe(true)
    expect(chip.classes()).toContain('sm:hidden')
    expect(chip.text()).toBe(en.dashboard.sidebar.mobile_upgrade)

    await chip.trigger('click')

    expect(mockOpenSubscriptionModal).toHaveBeenCalledWith({
      plan: 'lite',
      modal_title: en.dashboard.sidebar.upgrade_modal_title,
    })
    expect(mockLogEvent).toHaveBeenCalledWith('app_mobile_header_upgrade_click')

    for (const plan_tier of ['lite', 'basic', 'pro']) {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier }
      expect(mountSidebar().find('[data-testid="mobile-header-upgrade"]').exists()).toBe(false)
    }

    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }
    billingEnabledRef.value = false
    expect(mountSidebar().find('[data-testid="mobile-header-upgrade"]').exists()).toBe(false)
  })

  it('offers the next plan up rather than the top tier, and opens the pricing modal', async () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }

    const wrapper = mountSidebar()
    const prompt = wrapper.find('[data-testid="sidebar-upgrade-prompt"]')

    expect(prompt.exists()).toBe(true)
    // One rung, one decision: a Free workspace is asked for Lite, not for the
    // plan four steps and ~5x the price away.
    expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text()).toBe(
      en.dashboard.upgrade_nudge.title.lite,
    )
    expect(prompt.text()).not.toContain('Pro')

    await prompt.trigger('click')

    expect(mockOpenSubscriptionModal).toHaveBeenCalledWith({
      plan: 'lite',
      modal_title: en.dashboard.sidebar.upgrade_modal_title,
    })
    expect(mockLogEvent).toHaveBeenCalledWith('app_sidebar_upgrade_prompt_click')
  })

  it('opens the next plan described by its selling points and price', async () => {
    const { tiersByKey, formatPlanPrice } = usePlanMatrix()

    // Derived from the live matrix rather than hardcoded: plans get repriced
    // (entry moved 29 -> 35 mid-flight once already), and a stale magic number
    // here would fail for the wrong reason.
    for (const [plan_tier, next] of [
      ['free', 'lite'],
      ['lite', 'basic'],
      ['basic', 'pro'],
    ] as const) {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier }

      const prompt = mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]')
      const description = prompt.find('[data-testid="sidebar-upgrade-prompt-description"]').text()

      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text()).toBe(
        en.dashboard.upgrade_nudge.title[next],
      )
      // The line is assembled from the plan matrix, so it must never fall back
      // to raw i18n keys.
      expect(description).not.toContain('pricing.plans')
      expect(description.length).toBeGreaterThan(0)
      // Signed documents is the meter Formy bills on, so it leads.
      expect(description).toContain(String(tiersByKey.value[next].signedLimit))

      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-price"]').text()).toContain(
        formatPlanPrice(tiersByKey.value[next].monthly),
      )
      await prompt.trigger('click')
      expect(mockOpenSubscriptionModal).toHaveBeenLastCalledWith({
        plan: next,
        modal_title: en.dashboard.sidebar.upgrade_modal_title,
      })
    }
  })

  it('asks the top-tier workspace for a conversation instead of a checkout', async () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'pro' }

    const prompt = mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]')

    expect(prompt.exists()).toBe(true)
    expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text()).toBe(
      en.dashboard.upgrade_nudge.title.enterprise,
    )
    // Enterprise is quoted, not bought: it carries no self-serve price, so the
    // card must not print a currency symbol next to nothing.
    expect(prompt.find('[data-testid="sidebar-upgrade-prompt-price"]').text()).toBe(
      en.dashboard.upgrade_nudge.price_custom,
    )
    await prompt.trigger('click')
    expect(mockOpenSubscriptionModal).toHaveBeenCalledWith({
      plan: 'enterprise',
      modal_title: en.dashboard.sidebar.upgrade_modal_title,
    })
  })

  it('hides the upgrade prompt on the top plan and when billing is off', () => {
    billingEnabledRef.value = false
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }
    expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)

    billingEnabledRef.value = true
    // Nothing left to sell an Unlimited workspace.
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'enterprise' }
    expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)
  })

  describe('on the signature-form trial', () => {
    beforeEach(() => {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'basic', is_admin: true }
      trialState.grant = { tier: 'basic', days_left: 9 }
    })

    it('marks the plan badge as a trial', () => {
      expect(mountSidebar().find('[data-testid="sidebar-workspace-plan-badge"]').text())
        .toBe(en.dashboard.plan_trial.badge.replace('{plan}', 'Basic'))
    })

    it('names the trial and offers to keep its plan instead of pitching the next one', async () => {
      const prompt = mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]')

      expect(prompt.exists()).toBe(true)
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text()).toBe('Basic trial: 9 days left')
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-description"]').text())
        .toBe(en.dashboard.plan_trial.sidebar_description.replace('{free}', '5'))
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-price"]').exists()).toBe(false)

      await prompt.trigger('click')
      expect(mockOpenSubscriptionModal).toHaveBeenCalledWith({
        plan: 'basic',
        modal_title: en.dashboard.sidebar.upgrade_modal_title,
      })
    })

    it('leaves Free\'s signing allowance out for an account without signature forms', () => {
      trialState.grant = { tier: 'basic', days_left: 9, collects_signatures: false }
      expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt-description"]').text())
        .toBe(en.dashboard.plan_trial.sidebar_description_plain)

      trialState.grant = { tier: 'basic', days_left: 2, ending_soon: true, collects_signatures: false }
      expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt-description"]').text())
        .toBe("On 13 October 2026 you're back on Free, and what the trial opened closes. Your forms and responses are kept.")
    })

    it('keeps a teammate\'s workspace on its own plan copy', () => {
      // Member, not admin: this workspace's plan is not the user's trial.
      workspaceRef.value = { id: 'ws-2', name: 'Team', plan_tier: 'pro', is_admin: false }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-workspace-plan-badge"]').text()).toBe('Pro')
      const title = wrapper.find('[data-testid="sidebar-upgrade-prompt-title"]')
      expect(title.exists() ? title.text() : '').not.toContain('trial')
    })

    it('turns into the warning in its last days, and offers the plan the trial\'s use fits', async () => {
      trialState.grant = { tier: 'basic', days_left: 2, ending_soon: true, checkout_tier: 'lite' }
      const prompt = mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]')

      expect(prompt.attributes('data-state')).toBe('trial_ending')
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text())
        .toBe('Your Basic trial ends in 2 days')
      // The consequence a signature form meets first, with Free's real number.
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-description"]').text())
        .toBe("On 13 October 2026 you're back on Free: 5 signed documents a month, then no signing until next month.")
      expect(prompt.text()).toContain('Subscribe to Lite')

      await prompt.trigger('click')
      expect(mockOpenSubscriptionModal).toHaveBeenCalledWith({
        plan: 'lite',
        yearly: true,
        modal_title: 'Subscribe to Lite',
      })
    })

    it('says tomorrow on the last day', () => {
      trialState.grant = { tier: 'basic', days_left: 1, ending_soon: true }
      expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt-title"]').text())
        .toBe('Your Basic trial ends tomorrow')
    })

    it('does not call a workspace on another plan a trial', () => {
      workspaceRef.value = { id: 'ws-3', name: 'Paid', plan_tier: 'enterprise', is_admin: true }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-workspace-plan-badge"]').text()).toBe('Unlimited')
      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)
    })
  })

  describe('while the trial is on offer', () => {
    beforeEach(() => {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free', is_admin: true }
      offerState.offer = { has_signature_form: true, dismissed: false }
    })

    it('offers it in place of the next plan, and opens the explanation rather than starting it', async () => {
      const wrapper = mountSidebar()
      const prompt = wrapper.find('[data-testid="sidebar-upgrade-prompt"]')

      expect(prompt.attributes('data-state')).toBe('trial_offer')
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-title"]').text()).toBe('Try Basic free for 14 days')
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-description"]').text()).toBe(
        en.dashboard.plan_trial.offer.sidebar_description.replace('{trial}', '150').replace('{free}', '5'),
      )
      expect(prompt.text()).toContain(en.dashboard.plan_trial.offer.sidebar_cta)
      expect(prompt.find('[data-testid="sidebar-upgrade-prompt-price"]').exists()).toBe(false)
      expect(offerState.markShown).toHaveBeenCalledWith('sidebar')

      await prompt.trigger('click')
      expect(mockNavigateTo).toHaveBeenCalledWith({ name: 'plan-trial', query: { surface: 'sidebar' } })
      expect(mockOpenSubscriptionModal).not.toHaveBeenCalled()

      const chip = wrapper.find('[data-testid="mobile-header-upgrade"]')
      expect(chip.text()).toBe(en.dashboard.plan_trial.offer.mobile_chip)
      await chip.trigger('click')
      expect(mockNavigateTo).toHaveBeenCalledTimes(2)
    })

    it('goes back to the next plan after "not now", with the trial one quiet link away', () => {
      offerState.offer = { has_signature_form: true, dismissed: true }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').attributes('data-state')).toBe('nudge')
      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt-title"]').text())
        .toBe(en.dashboard.upgrade_nudge.title.lite)
      const link = wrapper.find('[data-testid="sidebar-trial-quiet-link"]')
      expect(link.text()).toBe('Or try Basic free')
      expect(JSON.parse(link.attributes('data-to') ?? '{}')).toEqual({ name: 'plan-trial', query: { surface: 'sidebar' } })
    })

    it('steps back while the page makes the offer itself, keeping the header chip', () => {
      offerState.inline = true
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)
      expect(offerState.markShown).not.toHaveBeenCalled()
      expect(wrapper.find('[data-testid="mobile-header-upgrade"]').text()).toBe(en.dashboard.plan_trial.offer.mobile_chip)
    })

    it('waits for a published signature form', () => {
      offerState.offer = { has_signature_form: false, dismissed: false }
      expect(mountSidebar().find('[data-testid="sidebar-upgrade-prompt"]').attributes('data-state')).toBe('nudge')
    })
  })

  // A workspace's plan is bought by its account owner. A member's purchase
  // would not change it, and a co-admin's would move it onto a second
  // subscription, so neither is offered one from the chrome.
  describe('for anyone but the account owner', () => {
    it.each([
      ['a co-admin', { is_admin: true, is_quota_owner: false }],
      ['a member', { is_admin: false, is_quota_owner: false }],
    ])('shows %s no upgrade card, no phone chip and no trial', (_label, role) => {
      offerState.offer = { has_signature_form: true, dismissed: false }
      workspaceRef.value = { id: 'ws-2', name: 'Team', plan_tier: 'free', ...role }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="mobile-header-upgrade"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="sidebar-trial-quiet-link"]').exists()).toBe(false)
      expect(offerState.markShown).not.toHaveBeenCalled()

      offerState.offer = { has_signature_form: true, dismissed: true }
      expect(mountSidebar().find('[data-testid="sidebar-trial-quiet-link"]').exists()).toBe(false)
    })

    it('still shows the workspace\'s plan, and not as their own trial', () => {
      trialState.grant = { tier: 'basic', days_left: 9 }
      workspaceRef.value = { id: 'ws-2', name: 'Team', plan_tier: 'basic', is_admin: true, is_quota_owner: false }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-workspace-plan-badge"]').text()).toBe('Basic')
      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(false)
    })

    it('keeps the card and the chip for the account owner', () => {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free', is_admin: true, is_quota_owner: true }
      const wrapper = mountSidebar()

      expect(wrapper.find('[data-testid="sidebar-upgrade-prompt"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="mobile-header-upgrade"]').exists()).toBe(true)
    })
  })
})

describe('AppSidebar document studio entry', () => {
  function navigationTargets(wrapper: ReturnType<typeof mountSidebar>) {
    return wrapper.findAllComponents(NavigationList)
      .flatMap(list => (list.props('items') as Array<{ to?: { name?: string } }>) ?? [])
      .map(item => item.to?.name)
      .filter(Boolean)
  }

  it('is absent while the workspace has no studio access', () => {
    expect(navigationTargets(mountSidebar())).not.toContain('studio')
  })

  it('appears once the access check says the workspace may use it', () => {
    studioEnabledRef.value = true

    expect(navigationTargets(mountSidebar())).toContain('studio')
  })
})

describe('AppSidebar employee onboarding entry', () => {
  function navigationTargets(wrapper: ReturnType<typeof mountSidebar>) {
    return wrapper.findAllComponents(NavigationList)
      .flatMap(list => (list.props('items') as Array<{ to?: { name?: string } }>) ?? [])
      .map(item => item.to?.name)
      .filter(Boolean)
  }

  it('is absent while the account does not have the flag', () => {
    expect(navigationTargets(mountSidebar())).not.toContain('employees')
  })

  it('appears once the access check says the workspace may use it', () => {
    employeesEnabledRef.value = true

    expect(navigationTargets(mountSidebar())).toContain('employees')
  })
})

describe('AppSidebar proposal review entry', () => {
  function navigationTargets(wrapper: ReturnType<typeof mountSidebar>) {
    return wrapper.findAllComponents(NavigationList)
      .flatMap(list => (list.props('items') as Array<{ to?: { name?: string } }>) ?? [])
      .map(item => item.to?.name)
      .filter(Boolean)
  }

  it('is absent for a workspace not on the review allowlist', () => {
    expect(navigationTargets(mountSidebar())).not.toContain('review')
  })

  it('appears once the access check says the workspace may use it', () => {
    reviewEnabledRef.value = true

    expect(navigationTargets(mountSidebar())).toContain('review')
  })
})
