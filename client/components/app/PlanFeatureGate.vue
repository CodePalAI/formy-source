<template>
  <div class="relative">
    <div :inert="!isAllowed || undefined">
      <slot />
    </div>
    <button
      v-if="!isAllowed"
      type="button"
      class="absolute inset-0 z-10 cursor-pointer rounded-[inherit] bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      :aria-label="pricingLabel"
      :title="pricingLabel"
      @click.stop.prevent="requestUpgrade"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanFeatureGate } from '~/composables/usePlanFeatureGate'

const props = defineProps({
  feature: { type: String, default: null },
  scenario: { type: String, default: null },
  plan: { type: String, default: null },
  allowed: { type: Boolean, default: undefined },
  workspace: { type: Object, default: undefined },
  label: { type: String, default: null },
  upgradeModalTitle: { type: String, default: null },
  upgradeModalDescription: { type: String, default: null },
})

const { t } = useI18n()
const { isAllowed: featureAllowed, trialWithheld, minimumPlanLabel, requestUpgrade } = usePlanFeatureGate(
  () => props.feature,
  {
    scenario: () => props.scenario,
    plan: () => props.plan,
    workspace: () => props.workspace,
    modalTitle: () => props.upgradeModalTitle,
    modalDescription: () => props.upgradeModalDescription,
  },
)

const isAllowed = computed(() => props.allowed ?? featureAllowed.value)
const pricingLabel = computed(() => {
  // Optional: a gate that says nothing about a trial is not holding one.
  if (trialWithheld?.value) {
    return props.label
      ? t('plan_limits.trial_withheld.pricing_label', { feature: props.label })
      : t('plan_limits.trial_withheld.tooltip')
  }
  return props.label
    ? t('plan_limits.feature_pricing_label', { feature: props.label, plan: minimumPlanLabel.value })
    : t('plan_limits.feature_badge_tooltip', { plan: minimumPlanLabel.value })
})
</script>
