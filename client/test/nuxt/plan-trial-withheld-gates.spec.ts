// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { computed, defineComponent, h, ref } from 'vue'
import ProTag from '../../components/app/ProTag.vue'
import PlanFeatureGate from '../../components/app/PlanFeatureGate.vue'
import { usePlanFeatureGate } from '../../composables/usePlanFeatureGate'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith, type Locale } from '../support/i18n'

enableAutoUnmount(afterEach)

const locale = ref<Locale>('he')
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)
const upgrade = vi.fn()
const basic = FALLBACK_PLAN_MATRIX.tiers.basic
const workspace = ref<Record<string, unknown>>({})

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
  useFeatureFlagRef: () => computed(() => true),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => upgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))

function trialWorkspace() {
  return {
    id: 5,
    plan_tier: 'basic',
    features: { ...basic.features, bulk_send: false, phone_delivery: false, team_invites: false },
    limits: { ...basic.limits, messaging_credits_per_month: 0 },
    plan_trial_withheld_features: ['bulk_send', 'phone_delivery', 'team_invites'],
  }
}

beforeEach(() => {
  upgrade.mockReset()
  locale.value = 'he'
  workspace.value = trialWorkspace()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
})
afterEach(() => vi.unstubAllGlobals())

const passthrough = defineComponent({ setup: (_, { slots }) => () => h('span', slots.default?.()) })
const stubs = { UTooltip: passthrough, TrackClick: passthrough }

/**
 * A workspace on a signature-form trial is on Basic, but bulk send and SMS wait
 * for a payment. Every other lock names the cheapest plan with the feature,
 * which told someone visibly on Basic that they needed Lite.
 */
describe('locks a trial holds back', () => {
  it('badges the feature as waiting for a subscription, not as a cheaper plan', () => {
    const tag = mount(ProTag, { props: { feature: 'phone_delivery' }, global: { stubs } })

    expect(tag.text()).toBe('במנוי')
    expect(tag.text()).not.toContain('Lite')
    expect(tag.find('button').attributes('aria-label')).toBe(t('plan_limits.trial_withheld.tooltip'))
  })

  it('explains the trial in the upgrade prompt, and leads with the plan being tried', async () => {
    const tag = mount(ProTag, { props: { feature: 'bulk_send' }, global: { stubs } })
    await tag.find('button').trigger('click')

    // Lite still unlocks it and stays selectable; Basic keeps everything else.
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'bulk_send', target_plan: 'lite' }),
      expect.objectContaining({
        modal_title: t('plan_limits.trial_withheld.bulk_send.title'),
        modal_description: t('plan_limits.trial_withheld.bulk_send.description'),
        recommendedPlan: 'basic',
        workspaceId: 5,
      }),
    )
  })

  it('overrides a caller\'s "available from {plan}" copy in the shared gate', () => {
    let gate: ReturnType<typeof usePlanFeatureGate> | undefined
    mount(defineComponent({
      setup() {
        gate = usePlanFeatureGate('phone_delivery', { modalTitle: 'Available from Lite' })
        return () => h('div')
      },
    }))

    expect(gate!.isAllowed.value).toBe(false)
    expect(gate!.trialWithheld.value).toBe(true)
    gate!.requestUpgrade()
    expect(upgrade).toHaveBeenCalledWith(
      expect.objectContaining({ target_plan: 'lite' }),
      expect.objectContaining({
        modal_title: t('plan_limits.trial_withheld.phone_delivery.title'),
        recommendedPlan: 'basic',
      }),
    )
  })

  it('explains why teammates wait for a subscription', () => {
    let gate: ReturnType<typeof usePlanFeatureGate> | undefined
    mount(defineComponent({
      setup() {
        gate = usePlanFeatureGate('team_invites', { modalTitle: 'Available from Basic' })
        return () => h('div')
      },
    }))

    expect(gate!.trialWithheld.value).toBe(true)
    gate!.requestUpgrade()
    expect(upgrade).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ modal_title: t('plan_limits.trial_withheld.team_invites.title') }),
    )
    expect(t('plan_limits.trial_withheld.team_invites.title')).toContain('חברי צוות')
  })

  it('labels a gated control with the trial explanation', () => {
    const gate = mount(PlanFeatureGate, {
      props: { feature: 'phone_delivery', label: 'SMS' },
      slots: { default: () => h('input') },
      global: { stubs },
    })

    expect(gate.find('button').attributes('aria-label'))
      .toBe(t('plan_limits.trial_withheld.pricing_label', { feature: 'SMS' }))
  })

  it('keeps the usual plan copy where the trial is not what locks it', () => {
    workspace.value = { id: 6, plan_tier: 'free', features: FALLBACK_PLAN_MATRIX.tiers.free.features, plan_trial_withheld_features: [] }
    const tag = mount(ProTag, { props: { feature: 'bulk_send' }, global: { stubs } })

    expect(tag.text()).toBe(t('plan_limits.plan_labels.lite'))
  })

  it('shows nothing once the feature is open, for example after a teammate pays', () => {
    workspace.value = { ...trialWorkspace(), features: { ...basic.features }, plan_trial_withheld_features: [] }
    const tag = mount(ProTag, { props: { feature: 'bulk_send' }, global: { stubs } })

    expect(tag.html()).not.toContain('במנוי')
    expect(tag.text()).toBe('')
  })

  it('reads the same way in English', () => {
    locale.value = 'en'
    const tag = mount(ProTag, { props: { feature: 'phone_delivery' }, global: { stubs } })

    expect(tag.text()).toBe('Paid plan')
  })
})
