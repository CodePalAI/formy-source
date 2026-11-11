<template>
  <VTransition>
    <section
      v-if="shouldShowWarning"
      class="rounded-lg border border-ink-200/70 bg-ink-50/70 dark:border-ink-800 dark:bg-ink-900/40 px-2.5 py-1.5"
      aria-labelledby="form-cleanings-summary"
      data-testid="form-cleanings"
    >
      <div class="flex items-center gap-2">
        <Icon
          name="i-heroicons-sparkles-16-solid"
          class="w-4 h-4 shrink-0 text-ink-400"
        />
        <p
          id="form-cleanings-summary"
          class="flex-1 min-w-0 text-xs text-ink-500 truncate"
        >
          <span v-if="specifyFormOwner" class="text-ink-500">{{ t('forms.cleanings.owner_only') }} · </span>
          {{ t('forms.cleanings.summary') }}
        </p>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :aria-expanded="showDetails"
          aria-controls="form-cleanings-details"
          @click.prevent="showDetails = !showDetails"
        >
          {{ showDetails ? t('forms.cleanings.details_hide') : t('forms.cleanings.details_show') }}
        </UButton>
        <TrackClick
          name="form_cleanings_unlock_all_features"
          :properties="{}"
        >
          <UButton
            size="xs"
            variant="soft"
            @click.prevent="onUpgradeClick"
          >
            {{ t('forms.cleanings.upgrade_cta') }}
            <ProTag
              v-if="upgradeScenario"
              :scenario="upgradeScenario"
              :allowed="false"
              :workspace="planWorkspace"
              :interactive="false"
            />
          </UButton>
        </TrackClick>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-x-mark-20-solid"
          :aria-label="t('forms.cleanings.dismiss')"
          data-testid="form-cleanings-dismiss"
          @click.prevent="dismissWarning"
        />
      </div>

      <div
        v-if="showDetails"
        id="form-cleanings-details"
        class="mt-1.5 pt-1.5 border-t border-ink-200/60 dark:border-ink-800 text-xs text-ink-500 space-y-1"
      >
        <div
          v-for="group in cleaningGroups"
          :key="group.key"
        >
          <span class="font-medium text-ink-600 dark:text-ink-300">{{ group.label }}</span>
          <ul class="list-disc list-inside">
            <li
              v-for="(message, index) in group.items"
              :key="index"
              class="break-words"
            >
              {{ message }}
            </li>
          </ul>
        </div>
      </div>
    </section>
  </VTransition>
</template>

<script setup>
import VTransition from '~/components/global/transitions/VTransition.vue'
import TrackClick from '~/components/global/TrackClick.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace, minimumFamilyForScenario, SCENARIO_MIN_FAMILY, scenarioForPlanFeature } from '~/lib/plan/feature-gates'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'

const props = defineProps({
  form: { type: Object, required: true },
  specifyFormOwner: { type: Boolean, default: false }
})

const { t } = useI18n()
const { openSubscriptionModal } = useAppModals()
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const upgradeScenario = computed(() => {
  const codes = (props.form.plan_stripped_features ?? [])
    .map(scenarioForPlanFeature)
    .filter(code => SCENARIO_MIN_FAMILY[code])
  const order = FALLBACK_PLAN_MATRIX.tier_order
  return codes.reduce((highest, code) => !highest
    || order.indexOf(minimumFamilyForScenario(code)) > order.indexOf(minimumFamilyForScenario(highest))
    ? code : highest, null)
})
const { requestUpgrade } = usePlanFeatureGate(null, {
  scenario: upgradeScenario,
  workspace: planWorkspace,
  modalTitle: () => t('forms.cleanings.upgrade_modal_title'),
  modalDescription: () => t('forms.cleanings.upgrade_modal_description'),
})

// Dismissal is remembered per form so the nudge does not come back on every page view
const dismissedCookie = useCookie(`form_cleanings_dismissed_${props.form.id}`, {
  default: () => null,
  maxAge: 60 * 60 * 24 * 7 // 7 days
})

const hideWarning = ref(false)
const showDetails = ref(false)

const cleanings = computed(() => props.form.cleanings ?? {})

const cleaningGroups = computed(() => {
  return Object.keys(cleanings.value).map((key) => ({
    key,
    label: key.toLowerCase() === 'form'
      ? t('forms.cleanings.form_section')
      : t('forms.cleanings.field_section', { name: key }),
    items: (cleanings.value[key] ?? []).filter(Boolean)
  })).filter((group) => group.items.length > 0)
})

const shouldShowWarning = computed(() => {
  if (hideWarning.value) return false
  if (cleaningGroups.value.length === 0) return false
  if (dismissedCookie.value) return false

  return true
})

const onUpgradeClick = () => {
  if (upgradeScenario.value) {
    requestUpgrade()
    return
  }
  openSubscriptionModal({
    modal_title: t('forms.cleanings.upgrade_modal_title'),
    modal_description: t('forms.cleanings.upgrade_modal_description')
  })
}

const dismissWarning = () => {
  dismissedCookie.value = Date.now()
  hideWarning.value = true
}
</script>
