<template>
  <UTooltip
    :text="tooltipText"
    :disabled="!tooltipText"
  >
    <TrackClick
      name="new_integration_click"
      :properties="{ name: integration.id }"
    >
      <div
        role="button"
        tabindex="0"
        :aria-disabled="unavailable"
        :aria-label="tooltipText ? `${integration.name}: ${tooltipText}` : integration.name"
        :class="{
          'hover:bg-neutral-100 dark:hover:bg-neutral-800 group cursor-pointer': !unavailable,
          'cursor-not-allowed opacity-50': unavailable,
          'pt-9': integration.id === 'sms' && requiresPlanUpgrade,
        }"
        class="border rounded-lg p-4 flex flex-col items-center justify-center text-center transition-colors w-full h-full relative"
        @click="onClick"
        @keydown.enter.self.prevent="onClick"
        @keydown.space.self.prevent="onClick"
      >
      <div class="flex-shrink-0">
        <Icon
          :name="integration.icon"
          class="w-8 h-8 text-neutral-500 transition-colors group-hover:text-neutral-700"
        />
      </div>
      <div class="flex-grow flex flex-col justify-center">
        <div class="font-semibold text-sm text-neutral-800 dark:text-neutral-200">
          {{ integration.name }}
          <span
            v-if="integration.coming_soon"
            class="text-xs text-neutral-500"
          >{{ t('integrations.list_option.coming_soon_label') }}</span>
        </div>
      </div>
      <pro-tag
        v-if="requiredFeature && !unavailableWithoutUpgrade"
        :feature="requiredFeature"
        :scenario="upgradeScenario"
        :allowed="hasRequiredFeature"
        :interactive="false"
        :workspace="workspace"
        :upgrade-modal-title="upgradeTitle"
        :upgrade-modal-description="upgradeDescription"
        class="absolute top-2 end-2"
      />
      <Icon
        v-if="integration.is_external"
        class="absolute bottom-2 end-2 h-4 w-4 text-neutral-400"
        name="heroicons:arrow-top-right-on-square-20-solid"
      />
      </div>
    </TrackClick>
  </UTooltip>
</template>

<script setup>
import { computed } from 'vue'
import ProTag from "~/components/app/ProTag.vue"
import TrackClick from "~/components/global/TrackClick.vue"
import { integrationHasPlanFeature, integrationUnavailableWithoutUpgrade } from './useIntegrationCatalog'
import { scenarioForPlanFeature } from '~/lib/plan/feature-gates'
import {
  integrationNeedsSalesContact,
  integrationRequiredFeature,
  integrationRequiresUpgrade,
  integrationUpgradeScenario,
} from "~/lib/plan/integration-gates"

const emit = defineEmits(["select"])
const { t } = useI18n()

const props = defineProps({
  integration: {
    type: Object,
    required: true,
  },
  workspace: { type: Object, default: undefined },
})

// Read from the registry entry rather than a hardcoded feature name, so an
// integration gated on a different plan feature is gated correctly here too.
const requiredFeature = computed(() => integrationRequiredFeature(props.integration))
const upgradeScenario = computed(() => scenarioForPlanFeature(integrationUpgradeScenario(props.integration)))
const needsSalesContact = computed(() => integrationNeedsSalesContact(props.integration))
const { current: currentWorkspace } = useCurrentWorkspace()
const unavailableWithoutUpgrade = computed(() => integrationUnavailableWithoutUpgrade(
  props.integration, props.workspace ?? currentWorkspace.value,
))

const upgradeTitle = computed(() => needsSalesContact.value
  ? t('integrations.list_option.contact_sales_modal_title')
  : t('integrations.list_option.upgrade_modal_title'))

const upgradeDescription = computed(() => needsSalesContact.value
  ? t('integrations.list_option.contact_sales_modal_description', { name: props.integration.name })
  : t('integrations.list_option.upgrade_modal_description', {
    name: props.integration.name,
    plan: integrationPlanLabel.value,
  }))

const {
  isAllowed: fallbackAllowed,
  trialWithheld,
  minimumPlanLabel: integrationPlanLabel,
  requestUpgrade: requestProIntegrationUpgrade,
} = usePlanFeatureGate(requiredFeature, {
  scenario: upgradeScenario,
  workspace: () => props.workspace,
  modalTitle: () => upgradeTitle.value,
  modalDescription: () => upgradeDescription.value,
})
const hasRequiredFeature = computed(() => integrationHasPlanFeature(
  requiredFeature.value, props.workspace ?? currentWorkspace.value, fallbackAllowed.value,
))

const requiresPlanUpgrade = computed(
  () => !unavailableWithoutUpgrade.value && integrationRequiresUpgrade(props.integration, hasRequiredFeature.value),
)

const transportBlocksSetup = computed(
  () => props.integration.is_configured === false && props.integration.id !== 'sms',
)

const unavailable = computed(() => {
  return (
    props.integration.coming_soon || 
    (transportBlocksSetup.value && !requiresPlanUpgrade.value)
  )
})

const tooltipText = computed(() => {
  if (props.integration.coming_soon) return t('integrations.list_option.tooltip_coming_soon')
  if (unavailableWithoutUpgrade.value) return t('plan_limits.unavailable.description')
  if (requiresPlanUpgrade.value) {
    if (needsSalesContact.value) return t('integrations.list_option.tooltip_contact_sales')
    return trialWithheld?.value
      ? t('plan_limits.trial_withheld.tooltip')
      : t('integrations.list_option.tooltip_subscription', { plan: integrationPlanLabel.value })
  }
  if (props.integration.is_configured === false)
    return props.integration.id === 'sms'
      ? t('integrations.sms.unavailable_title')
      : t('integrations.list_option.tooltip_unconfigured', { name: props.integration.name })
  return null
})

const onClick = () => {
  if (props.integration.coming_soon) return
  if (requiresPlanUpgrade.value) {
    requestProIntegrationUpgrade()
    return
  }
  if (transportBlocksSetup.value) return
  emit("select", props.integration.id)
}
</script>