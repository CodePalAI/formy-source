// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import en from '~/i18n/lang/en.json'

/**
 * The banner is no longer mounted on the dashboard — the sidebar card carries
 * the offer there — but the component is kept for any surface that needs a
 * banner-shaped nudge, so this file guards the half that is easy to break: it
 * must name the workspace's *next* plan — never a fixed "Pro" — and must
 * disappear once there is nothing left to sell.
 */

const workspaceRef = ref<{ id: string; name: string; plan_tier?: string; is_admin?: boolean; is_quota_owner?: boolean } | null>({
  id: 'ws-1',
  name: 'Workspace',
  plan_tier: 'free',
})
const billingEnabledRef = ref(true)
const mockOpenSubscriptionModal = vi.fn()

const t = (key: string, params: Record<string, unknown> = {}) => {
  const message = key.split('.').reduce<unknown>(
    (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    en,
  )

  if (typeof message !== 'string') return key

  return message.replace(/\{(\w+)\}/g, (match, name) => String(params[name] ?? match))
}

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspaceRef }),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: mockOpenSubscriptionModal }),
}))

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (flag: string, defaultValue: unknown = null) => {
    if (flag === 'billing.enabled') return billingEnabledRef
    return computed(() => defaultValue)
  },
}))

;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({ current: workspaceRef })
;(globalThis as unknown as Record<string, unknown>).useFeatureFlagRef = (flag: string) => {
  if (flag === 'billing.enabled') return billingEnabledRef
  return computed(() => null)
}
;(globalThis as unknown as Record<string, unknown>).useAppModals = () => ({
  openSubscriptionModal: mockOpenSubscriptionModal,
})
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({ t, locale: ref('en') })

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import UpgradeBanner from '../../components/dashboard/UpgradeBanner.vue'

function mountBanner() {
  return mount(UpgradeBanner, {
    global: {
      mocks: { $t: t },
      stubs: {
        UButton: { props: ['label'], template: '<button class="u-button-stub">{{ label }}</button>' },
        UIcon: { template: '<span class="u-icon-stub" />' },
      },
    },
  })
}

beforeEach(() => {
  workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }
  billingEnabledRef.value = true
  mockOpenSubscriptionModal.mockReset()
})

describe('dashboard UpgradeBanner', () => {
  it('opens the same next plan that the banner advertises', async () => {
    for (const [plan_tier, next] of [
      ['free', 'lite'],
      ['lite', 'basic'],
      ['basic', 'pro'],
      ['pro', 'enterprise'],
    ] as const) {
      workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier }

      const banner = mountBanner()

      expect(
        banner.find('[data-testid="upgrade-banner"]').exists(),
        `expected an upgrade banner for the ${plan_tier} plan`,
      ).toBe(true)
      expect(banner.find('[data-testid="upgrade-banner-title"]').text()).toBe(
        en.dashboard.upgrade_nudge.title[next],
      )
      await banner.get('button').trigger('click')
      expect(mockOpenSubscriptionModal).toHaveBeenLastCalledWith({
        plan: next,
        modal_title: en.dashboard.sidebar.upgrade_modal_title,
      })
      banner.unmount()
    }
  })

  it('renders the same offer as the sidebar card', () => {
    // Both surfaces read `useUpgradeNudge`, so this is really a guard against
    // one of them being re-hardcoded later.
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'lite' }

    const description = mountBanner().find('[data-testid="upgrade-banner-description"]').text()

    expect(description).not.toContain('pricing.plans')
    expect(description).not.toContain('undefined')
    expect(description.length).toBeGreaterThan(0)
  })

  it('leads the Lite -> Basic offer with Morning again now that an account can be connected', () => {
    // docs/morning-integration-runbook.md, "Switch-on checklist", item 5: while
    // nobody could connect a Morning account, the offer left Morning out. With
    // connecting open, "Morning invoicing integration" is what Basic adds first
    // after the meter.
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'lite' }

    const description = mountBanner().find('[data-testid="upgrade-banner-description"]').text()

    expect(description).toContain(en.pricing.plans.features.morning_integration)
  })

  it('shows when the workspace has no resolved plan tier', () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace' }

    // An unknown tier under-sells rather than showing nothing.
    expect(mountBanner().find('[data-testid="upgrade-banner-title"]').text()).toBe(
      en.dashboard.upgrade_nudge.title.lite,
    )
  })

  it('hides on the top plan, when billing is unavailable, or with no workspace', () => {
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'enterprise' }
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(false)

    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free' }
    billingEnabledRef.value = false
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(false)

    billingEnabledRef.value = true
    workspaceRef.value = null
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(false)
  })

  it('is offered only to the workspace\'s account owner', () => {
    // A member's purchase would not change the workspace, and a co-admin's
    // would move it onto a second subscription.
    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free', is_admin: true, is_quota_owner: false }
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(false)

    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free', is_admin: false }
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(false)

    workspaceRef.value = { id: 'ws-1', name: 'Workspace', plan_tier: 'free', is_admin: true, is_quota_owner: true }
    expect(mountBanner().find('[data-testid="upgrade-banner"]').exists()).toBe(true)
  })
})
