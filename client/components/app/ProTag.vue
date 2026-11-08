<template>
  <span
    v-if="shouldDisplayProTag && !interactive"
    class="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200"
    :title="tooltipText"
  >
    {{ badgeLabel }}
  </span>
  <UTooltip
    v-else-if="shouldDisplayProTag"
    :text="tooltipText"
    class="inline normal-case"
  >
    <TrackClick
      name="pro_tag_click"
      :properties="{ title: upgradeModalTitle, feature, scenario: resolvedScenario }"
    >
      <button
        type="button"
        class="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        :aria-label="tooltipText"
        @click.stop="onClick"
      >
        {{ badgeLabel }}
      </button>
    </TrackClick>
  </UTooltip>
</template>

<script setup>
import { computed } from 'vue'
import TrackClick from "~/components/global/TrackClick.vue"
import {
  minimumFamilyForScenario,
  scenarioForPlanFeature,
  trialWithheldCopy,
  workspaceHasPlanFeature,
  workspaceTrialWithholds,
} from '~/lib/plan/feature-gates'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'

const props = defineProps({
  feature: {
    type: String,
    default: null,
  },
  scenario: {
    type: String,
    default: null,
  },
  badgeText: {
    type: String,
    default: null,
  },
  plan: {
    type: String,
    default: null,
  },
  allowed: {
    type: Boolean,
    default: undefined,
  },
  interactive: {
    type: Boolean,
    default: true,
  },
  workspace: {
    type: Object,
    default: undefined,
  },
  upgradeModalTitle: {
    type: String
  },
  upgradeModalDescription: {
    type: String
  }
})

const { openSubscriptionModal } = useAppModals()
const { current: workspace } = useCurrentWorkspace()
const { t } = useI18n()

const entitlement = computed(() => props.workspace === undefined ? workspace.value : props.workspace)
const resolvedScenario = computed(() => props.scenario || scenarioForPlanFeature(props.feature))
// Held back by a trial on a plan that includes it: the badge says "after the
// trial", not the name of a cheaper plan than the one the workspace is on.
const trialWithheld = computed(() => props.allowed !== true
  && workspaceTrialWithholds(entitlement.value, props.feature))
const minimumPlan = computed(() => props.plan || minimumFamilyForScenario(resolvedScenario.value))
const planLabel = computed(() => t(`plan_limits.plan_labels.${minimumPlan.value}`))
const tooltipText = computed(() => (trialWithheld.value
  ? t('plan_limits.trial_withheld.tooltip')
  : t('plan_limits.feature_badge_tooltip', { plan: planLabel.value })))
const badgeLabel = computed(() => props.badgeText
  || (trialWithheld.value ? t('plan_limits.trial_withheld.badge') : planLabel.value))

const shouldDisplayProTag = computed(() => {
  if (props.feature === 'phone_delivery' && entitlement.value?.plan_tier === 'free') return true
  if (!useFeatureFlag('billing.enabled')) return false
  if (props.allowed !== undefined) return !props.allowed
  if (!entitlement.value) return true
  if (props.feature) {
    return !workspaceHasPlanFeature(entitlement.value, props.feature)
  }
  if (entitlement.value.plan_tier) {
    const order = FALLBACK_PLAN_MATRIX.tier_order
    return order.indexOf(entitlement.value.plan_tier) < order.indexOf(minimumPlan.value)
  }
  return !entitlement.value.is_pro
})

function onClick () {
  const trialCopy = trialWithheld.value ? trialWithheldCopy(t, props.feature) : null
  if (resolvedScenario.value) {
    return openPlanLimitUpgrade(
      {
        type: 'plan_limit',
        code: resolvedScenario.value,
        feature: props.feature || resolvedScenario.value,
        target_plan: minimumPlan.value,
      },
      {
        modal_title: trialCopy?.title || props.upgradeModalTitle,
        modal_description: trialCopy?.description || props.upgradeModalDescription,
        ...(trialCopy ? { recommendedPlan: entitlement.value.plan_tier } : {}),
        workspaceId: entitlement.value?.id,
      },
    )
  }
  openSubscriptionModal({
    plan: minimumPlan.value,
    ...(entitlement.value?.id != null ? { workspaceId: entitlement.value.id } : {}),
    modal_title: props.upgradeModalTitle,
    modal_description: props.upgradeModalDescription
  }, { preserveSettings: true })
}
</script>
