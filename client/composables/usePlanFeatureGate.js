import { computed, toValue } from 'vue'
import {
  minimumFamilyForScenario,
  scenarioForPlanFeature,
  trialWithheldCopy,
  workspaceHasPlanFeature,
  workspaceTrialWithholds,
} from '~/lib/plan/feature-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'

export function usePlanFeatureGate(feature, options = {}) {
  const { current: workspace } = useCurrentWorkspace()
  const { t } = useI18n()
  const entitlement = computed(() => {
    const provided = toValue(options.workspace)
    return provided === undefined ? workspace.value : provided
  })
  const scenario = computed(() => toValue(options.scenario) || scenarioForPlanFeature(toValue(feature)))

  const isAllowed = computed(() => {
    if (toValue(feature) === 'phone_delivery' && entitlement.value?.plan_tier === 'free') return false
    if (!useFeatureFlag('billing.enabled')) return true
    return workspaceHasPlanFeature(entitlement.value, toValue(feature))
  })

  // Locked only until someone pays, on a plan that already includes it.
  const trialWithheld = computed(() => !isAllowed.value
    && workspaceTrialWithholds(entitlement.value, toValue(feature)))

  const minimumPlanFamily = computed(
    () => toValue(options.plan) || minimumFamilyForScenario(scenario.value),
  )
  const minimumPlanLabel = computed(() => t(`plan_limits.plan_labels.${minimumPlanFamily.value}`))

  const requestUpgrade = () => {
    const resolvedFeature = toValue(feature)
    // The trial's explanation replaces a caller's "available from {plan}"
    // copy, which would contradict the plan the workspace is visibly on.
    const trialCopy = trialWithheld.value ? trialWithheldCopy(t, resolvedFeature) : null
    return openPlanLimitUpgrade(
      {
        type: 'plan_limit',
        code: scenario.value,
        feature: resolvedFeature,
        target_plan: minimumPlanFamily.value,
      },
      {
        modal_title: trialCopy?.title || toValue(options.modalTitle),
        modal_description: trialCopy?.description || toValue(options.modalDescription),
        // Lead with the plan they have been trying; a cheaper one that also
        // unlocks the feature would take away the rest of what they use.
        ...(trialCopy ? { recommendedPlan: entitlement.value.plan_tier } : {}),
        workspaceId: entitlement.value?.id,
      },
    )
  }

  const guard = (action) => {
    if (isAllowed.value) {
      action?.()
      return true
    }
    requestUpgrade()
    return false
  }

  return {
    isAllowed,
    trialWithheld,
    minimumPlanFamily,
    minimumPlanLabel,
    requestUpgrade,
    guard,
  }
}
