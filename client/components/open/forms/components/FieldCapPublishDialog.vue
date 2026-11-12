<template>
  <UModal
    v-model:open="isOpen"
    :title="t('editor.field_cap.dialog_title', { limit })"
    :description="t('editor.field_cap.dialog_body', { count: current })"
    :ui="{ content: 'sm:max-w-xl' }"
  >
    <template #body>
      <div data-testid="field-cap-dialog">
        <!--
          The count against the cap, drawn once: what fits in blue, what is over
          in amber, so "how many do I remove" is visible before it is read.
        -->
        <div
          class="flex h-2 w-full overflow-hidden rounded-full bg-ink-100"
          role="img"
          :aria-label="t('editor.field_cap.meter_label', { count: current, limit })"
        >
          <span class="h-full bg-brand-500" :style="{ width: `${fitsPercent}%` }" />
          <span class="h-full bg-amber-400" :style="{ width: `${100 - fitsPercent}%` }" />
        </div>
        <p class="mt-2 flex justify-between text-xs text-ink-500">
          <span>{{ t('editor.field_cap.meter_fits', { limit }) }}</span>
          <span class="font-medium text-amber-700">{{ t('editor.field_cap.meter_over', { count: excess }, excess) }}</span>
        </p>

        <div class="mt-5 grid gap-3 sm:grid-cols-2">
          <section class="flex flex-col rounded-xl border border-brand-200 bg-brand-50/60 p-4" data-testid="field-cap-upgrade">
            <h3 class="text-sm font-semibold text-ink-900">
              {{ t('editor.field_cap.upgrade_title') }}
            </h3>
            <p class="mt-1 grow text-sm leading-6 text-ink-600">
              {{ showTrial ? trialBody : upgradeBody }}
            </p>
            <UButton
              v-if="showTrial"
              class="mt-3 min-h-11 justify-center"
              color="primary"
              :loading="trialBusy"
              :label="t('editor.field_cap.trial_cta')"
              data-testid="field-cap-trial-cta"
              @click="startTrial"
            />
            <UButton
              v-else
              class="mt-3 min-h-11 justify-center"
              color="primary"
              :label="t('editor.field_cap.upgrade_cta', { plan: planLabel })"
              data-testid="field-cap-upgrade-cta"
              @click="upgrade"
            />
          </section>

          <section class="flex flex-col rounded-xl border border-ink-200 p-4" data-testid="field-cap-trim">
            <h3 class="text-sm font-semibold text-ink-900">
              {{ t('editor.field_cap.trim_title') }}
            </h3>
            <p class="mt-1 grow text-sm leading-6 text-ink-600">
              {{ t('editor.field_cap.trim_body', { count: excess }, excess) }}
            </p>
            <UButton
              class="mt-3 min-h-11 justify-center"
              color="neutral"
              variant="outline"
              :label="t('editor.field_cap.trim_cta')"
              data-testid="field-cap-trim-cta"
              :disabled="trialBusy"
              @click="isOpen = false"
            />
          </section>
        </div>

        <p
          v-if="trialError"
          role="alert"
          class="mt-3 text-sm text-red-700"
          data-testid="field-cap-trial-error"
        >
          {{ trialError }}
        </p>
        <!-- With the trial on offer, paying now is still one tap away. -->
        <div v-if="showTrial" class="mt-2 flex justify-center">
          <UButton
            variant="link"
            color="primary"
            class="min-h-11 px-1 font-medium"
            :disabled="trialBusy"
            :label="t('editor.field_cap.trial_or_plan', { plan: planLabel })"
            data-testid="field-cap-upgrade-cta"
            @click="upgrade"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * A draft with more questions than Free publishes, and the author pressed
 * publish.
 *
 * The draft is saved as it stands, so nothing is at stake here but the next
 * step, and the dialog says so before it offers anything. Both ways forward
 * are laid side by side with what each one costs: keep every question on a
 * paid plan, or remove the difference and publish for free. The upgrade path
 * hands over to the shared plan modal, which owns checkout.
 *
 * For a Free account that has not had the no-card trial, keeping every
 * question is the trial instead: it starts here, the workspace picks up the
 * trial's plan, and the editor publishes the form as it stands.
 */
import { useQueryClient } from '@tanstack/vue-query'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { usePlanTrial } from '~/composables/usePlanTrial'
import { trialCoversWall, usePlanTrialOffer } from '~/composables/usePlanTrialOffer'
import { checkoutTrialDays } from '~/lib/billing/checkout-trial'

const props = defineProps({
  /** The overage from `fieldLimitOverage()`: `{ current, limit, target_plan, ... }`. */
  overage: { type: Object, default: null },
  /** The saved draft, for the trial's record of where it started. */
  formId: { type: [Number, String], default: null },
})

const isOpen = defineModel('open', { type: Boolean, default: false })
// `upgrade`: before the plan modal takes over, so the editor can keep the form
// for the way back from checkout. `trial-started`: the workspace is on the
// trial's plan now, so the editor can publish.
const emit = defineEmits(['upgrade', 'trial-started'])

const { t } = useI18n()
let queryClient = null
try {
  queryClient = useQueryClient()
} catch {
  queryClient = null
}
const { current: workspace } = useCurrentWorkspace()
const {
  available: trialAvailable,
  tier: trialTier,
  planName: trialPlanName,
  days: trialOfferDays,
  starting: trialStarting,
  error: trialError,
  markShown: markTrialShown,
  start: startPlanTrial,
} = usePlanTrialOffer()
const { planName: activeTrialPlan, endsAtLabel: activeTrialEnds } = usePlanTrial()
const { matrix, tiersByKey, formatPlanPrice } = usePlanMatrix()
const { logEvent } = useAmplitude()
const { data: user } = useAuth().user()

const current = computed(() => Number(props.overage?.current ?? 0))
const limit = computed(() => Number(props.overage?.limit ?? 0))
const excess = computed(() => Math.max(0, current.value - limit.value))
const fitsPercent = computed(() => (current.value > 0 ? Math.round((limit.value / current.value) * 100) : 100))
const targetPlan = computed(() => props.overage?.target_plan || 'lite')
const planLabel = computed(() => t(`plan_limits.plan_labels.${targetPlan.value}`))
const priceLabel = computed(() => {
  const tier = tiersByKey.value?.[targetPlan.value]
  const prices = [tier?.monthly, tier?.yearly].filter(value => Number.isFinite(Number(value)) && Number(value) > 0)
  return prices.length ? formatPlanPrice(Math.min(...prices.map(Number))) : ''
})

// A first-time buyer's checkout opens on a free trial; saying so here is
// the difference between "pay to publish" and "publish now, decide later".
const trialDays = computed(() => checkoutTrialDays({
  matrix: matrix.value,
  family: targetPlan.value,
  interval: 'monthly',
  user: user.value,
}))
const upgradeBody = computed(() => {
  if (trialDays.value) return t('editor.field_cap.upgrade_body_trial', { plan: planLabel.value, days: trialDays.value })
  return priceLabel.value
    ? t('editor.field_cap.upgrade_body', { plan: planLabel.value, price: priceLabel.value })
    : t('editor.field_cap.upgrade_body_plain', { plan: planLabel.value })
})

// The draft on screen is the account's form, so no account flag is needed.
const trialOffered = computed(() => trialAvailable.value
  && props.formId !== null
  && workspace.value?.is_admin === true
  && workspace.value?.plan_tier === 'free'
  && trialCoversWall({ tier: trialTier.value, scenario: 'fields_per_form' }))
const refreshing = ref(false)
const trialBusy = computed(() => trialStarting.value || refreshing.value)
// Once the trial starts the offer is gone, but the card has to keep saying
// what is happening until the editor takes over.
const trialTerms = ref(null)
watch(trialOffered, (offered) => {
  if (offered) trialTerms.value = { plan: trialPlanName.value, days: trialOfferDays.value }
}, { immediate: true })
const showTrial = computed(() => trialOffered.value || (trialBusy.value && Boolean(trialTerms.value)))
const trialBody = computed(() => (trialTerms.value
  ? t('editor.field_cap.trial_body', { ...trialTerms.value, questions: current.value }, trialTerms.value.days)
  : ''))

watch(isOpen, (open) => {
  if (!open) return
  logEvent('field_cap_publish_dialog', { current: current.value, limit: limit.value, trial_offered: trialOffered.value })
  if (trialOffered.value) markTrialShown('field_cap', { scenario: 'fields_per_form' })
}, { immediate: true })

function startTrial() {
  startPlanTrial({ surface: 'field_cap', formId: props.formId, properties: { scenario: 'fields_per_form' } })
    .then((response) => {
      if (!response) return null
      // Publishing reads the cap from the workspace, so wait for it to carry
      // the trial's plan; otherwise the editor would open this dialog again.
      refreshing.value = true
      return Promise.resolve(queryClient?.refetchQueries({ queryKey: ['workspaces'] }))
        .catch(() => null)
        .then(() => {
          useAlert().success(t('editor.field_cap.trial_started', {
            plan: activeTrialPlan.value,
            date: activeTrialEnds.value,
          }))
          isOpen.value = false
          emit('trial-started')
        })
    })
    .finally(() => {
      refreshing.value = false
    })
}

function upgrade() {
  logEvent('field_cap_publish_upgrade', { current: current.value, limit: limit.value })
  emit('upgrade')
  isOpen.value = false
  openPlanLimitUpgrade(props.overage, {
    modal_title: t('editor.field_cap.upgrade_modal_title', { count: current.value }),
    modal_description: t('editor.field_cap.upgrade_modal_description', { limit: limit.value }),
  })
}
</script>
