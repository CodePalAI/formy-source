// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { h, ref } from 'vue'
import type { Component } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

const workspace = ref<Record<string, unknown>>({})
const billingEnabled = ref(true)
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const openSubscription = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, named?: Record<string, unknown>) => translateWith(locale.value, key, named)

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled' && billingEnabled.value,
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: openSubscription }),
}))

import ProTag from '../../components/app/ProTag.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'

function useTier(tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) {
  workspace.value = { id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier] }
}

function render(component: Component, props: Record<string, unknown>, slots = {}) {
  const wrapper = mount(component, {
    props,
    slots,
    global: {
      stubs: {
        TrackClick: { template: '<span><slot /></span>' },
        UTooltip: { template: '<span><slot /></span>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  useTier('free')
  billingEnabled.value = true
  locale.value = 'en'
  openUpgrade.mockReset()
  openSubscription.mockReset()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe.each(['en', 'he'] as const)('minimum-plan badges in %s', language => {
  beforeEach(() => { locale.value = language })

  it.each([
    ['file_upload', 'lite'],
    ['repeatable_groups', 'basic'],
    ['email_advanced_recipients', 'lite'],
    ['analytics', 'basic'],
    ['team_invites', 'basic'],
    ['pro_integrations', 'basic'],
    ['custom_code', 'pro'],
  ])('shows the plan that actually unlocks %s and opens its pricing', async (feature, tier) => {
    const wrapper = render(ProTag, { feature })
    const button = wrapper.get('button')
    const plan = t(`plan_limits.plan_labels.${tier}`)
    expect(button.text()).toBe(plan)
    expect(button.attributes('aria-label')).toBe(t('plan_limits.feature_badge_tooltip', { plan }))

    await button.trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature, target_plan: tier }),
      expect.any(Object),
    )
  })
})

describe('shared locked-feature interaction', () => {
  it('keeps actual controls visible, but gives activation to one accessible pricing button', async () => {
    const edit = vi.fn()
    const wrapper = render(PlanFeatureGate, { feature: 'custom_css', label: 'Custom CSS' }, {
      default: () => h('label', ['Custom CSS', h('input', { value: 'Saved CSS', onInput: edit })]),
    })

    expect(wrapper.text()).toContain('Custom CSS')
    expect(wrapper.get('input').element.value).toBe('Saved CSS')
    expect(wrapper.get('[inert]').find('input').exists()).toBe(true)
    const button = wrapper.get('button')
    expect(button.attributes('type')).toBe('button')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.attributes('aria-label')).toBe(t('plan_limits.feature_pricing_label', { feature: 'Custom CSS', plan: 'Pro' }))
    await button.trigger('click')

    expect(edit).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'pro' }), expect.any(Object))
    expect(wrapper.get('input').element.value).toBe('Saved CSS')
  })

  it('unlocks in place when refreshed workspace entitlements change', async () => {
    const edit = vi.fn()
    const wrapper = render(PlanFeatureGate, { feature: 'custom_css' }, {
      default: () => h('input', { value: 'Draft', onInput: edit }),
    })
    useTier('pro')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(wrapper.find('button').exists()).toBe(false)
    await wrapper.get('input').setValue('Updated draft')
    expect(edit).toHaveBeenCalledOnce()
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('uses explicit form entitlement for both the preview and the badge', () => {
    useTier('pro')
    const gate = render(PlanFeatureGate, { feature: 'analytics', allowed: false }, { default: 'Analytics' })
    const badge = render(ProTag, { feature: 'analytics', allowed: false })
    expect(gate.find('[inert]').exists()).toBe(true)
    expect(badge.text()).toBe('Basic')
  })

  it('can show a badge inside a button without nesting interactive elements', () => {
    const wrapper = render(ProTag, { feature: 'file_upload', interactive: false })
    expect(wrapper.text()).toBe('Lite')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('pins feature-badge pricing to its workspace rather than the sidebar selection', async () => {
    useTier('pro')
    const wrapper = render(ProTag, {
      feature: 'analytics', workspace: { id: 8, plan_tier: 'free', is_admin: false },
    })
    await wrapper.get('button').trigger('click')

    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ feature: 'analytics', target_plan: 'basic' }),
      expect.objectContaining({ workspaceId: 8 }),
    )
  })

  it('pins generic badge pricing to the same workspace and preserves settings', async () => {
    useTier('pro')
    const wrapper = render(ProTag, {
      plan: 'basic', workspace: { id: 8, plan_tier: 'free', is_admin: false },
    })
    await wrapper.get('button').trigger('click')

    expect(openSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'basic', workspaceId: 8 }),
      { preserveSettings: true },
    )
  })

  it('carries the active workspace when a badge does not need an explicit form context', async () => {
    const wrapper = render(ProTag, { feature: 'analytics' })
    await wrapper.get('button').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ workspaceId: 1 }))
  })

  it('does not upsell capabilities already included or deployments without billing', () => {
    useTier('basic')
    expect(render(ProTag, { feature: 'analytics' }).text()).toBe('')
    expect(render(ProTag, { feature: 'custom_css' }).text()).toBe('Pro')
    useTier('free')
    billingEnabled.value = false
    expect(render(ProTag, { feature: 'custom_css' }).text()).toBe('')
    expect(render(PlanFeatureGate, { feature: 'custom_css' }).find('[inert]').exists()).toBe(false)
  })

  it('names Unlimited rather than exposing the internal enterprise tier key', () => {
    const wrapper = render(ProTag, { scenario: 'workspaces', plan: 'enterprise', allowed: false })
    expect(wrapper.text()).toBe('Unlimited')
  })

  it('uses the actual next qualifying plan for a numeric-limit preview', async () => {
    useTier('basic')
    const wrapper = render(PlanFeatureGate, {
      scenario: 'team_seats', plan: 'pro', allowed: false, label: 'Another teammate',
    }, { default: 'Invite teammate' })
    expect(wrapper.get('button').attributes('aria-label')).toContain('Pro')
    await wrapper.get('button').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'team_seats', target_plan: 'pro' }), expect.any(Object))
  })
})
