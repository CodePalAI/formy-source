<template>
  <UModal
    :title="title"
    :description="description"
    :close="{ 'aria-label': t('common.close') }"
    :ui="{ content: 'sm:max-w-xl', footer: 'justify-end' }"
    @update:open="onOpenChange"
  >
    <template #body>
      <div data-testid="signed-allowance-dialog">
        <!-- The balance, drawn once: what is used in amber, or red once it is
             all used, so the number reads before the sentence does. -->
        <div
          class="flex h-2 w-full overflow-hidden rounded-full bg-ink-100"
          role="img"
          :aria-label="meterLabel"
        >
          <span
            class="h-full"
            :class="exhausted ? 'bg-red-500' : 'bg-amber-400'"
            :style="{ width: `${allowance?.percent ?? 0}%` }"
          />
        </div>
        <p class="mt-2 text-xs tabular-nums text-ink-500" aria-hidden="true">
          {{ meterLabel }}
        </p>

        <p class="mt-4 text-sm leading-6 text-ink-700">
          {{ t('signed_allowance.dialog.not_blocked') }}
        </p>

        <p
          v-if="offerBody"
          class="mt-4 rounded-xl border border-brand-200 bg-brand-50/60 p-4 text-sm leading-6 text-ink-700"
          data-testid="signed-allowance-dialog-offer"
        >
          {{ offerBody }}
        </p>
        <p
          v-else-if="!isQuotaOwner"
          class="mt-4 rounded-xl border border-ink-200 bg-ink-50/70 p-4 text-sm leading-6 text-ink-700"
          data-testid="signed-allowance-dialog-ask-owner"
        >
          {{ t('signed_allowance.ask_owner') }}
          <ULink
            :to="{ name: 'pricing' }"
            target="_blank"
            class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >
            {{ t('signed_allowance.compare_plans') }}
          </ULink>
        </p>

        <p
          v-if="trialError"
          role="alert"
          class="mt-3 text-sm text-red-700"
          data-testid="signed-allowance-dialog-trial-error"
        >
          {{ trialError }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-col gap-2">
        <div class="flex w-full flex-wrap justify-end gap-3">
          <UButton
            :color="offersNextStep ? 'neutral' : 'primary'"
            :variant="offersNextStep ? 'outline' : 'solid'"
            class="min-h-11 justify-center whitespace-normal"
            :disabled="trialBusy"
            :label="t('signed_allowance.dialog.publish_anyway')"
            data-testid="signed-allowance-publish-anyway"
            @click="choose('publish_anyway')"
          />
          <UButton
            v-if="showTrial"
            color="primary"
            class="min-h-11 justify-center whitespace-normal"
            :loading="trialBusy"
            :label="t('signed_allowance.dialog.trial_cta')"
            data-testid="signed-allowance-trial"
            @click="startTrial"
          />
          <UButton
            v-else-if="canUpgrade"
            color="primary"
            class="min-h-11 justify-center whitespace-normal"
            :label="upgradeLabel"
            data-testid="signed-allowance-upgrade"
            @click="choose(contactSales ? 'contact' : 'upgrade')"
          />
        </div>
        <!-- With the trial on offer, paying now is still one tap away. -->
        <div v-if="showTrial && canUpgrade" class="flex justify-end">
          <UButton
            variant="link"
            color="primary"
            class="min-h-11 px-1 font-medium"
            :disabled="trialBusy"
            :label="t('signed_allowance.dialog.trial_or_plan', { plan: labels?.plan })"
            data-testid="signed-allowance-trial-or-plan"
            @click="choose('upgrade')"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * A signature form is about to be published while the account's signed
 * documents are low or used up. Says what that means for the people who will
 * fill it in, and offers the next step beside publishing anyway, which always
 * works: nothing here blocks a publish.
 *
 * Emits `close` with the choice: `publish` (publish anyway), `trial` (the
 * trial started, so publish), `upgrade` or `contact` (the caller opens the plan
 * dialog and leaves the form as it is), or `cancel`.
 */
import { useSignedAllowance } from '~/composables/useSignedAllowance'
import { usePlanMatrix } from '~/composables/usePlanMatrix'

const props = defineProps({
  form: { type: Object, required: true },
  /** The form's workspace record, freshly read where possible. */
  workspace: { type: Object, default: null },
  /** Where the publish was asked for, for analytics. */
  surface: { type: String, default: 'editor' },
})

const emit = defineEmits(['close'])

const { t } = useI18n()
const {
  allowance,
  state,
  isQuotaOwner,
  nextPlan,
  contactSales,
  canUpgrade,
  trialOffered,
  trial,
  labels,
  telemetry,
} = useSignedAllowance(() => props.form, { workspace: () => props.workspace })
const { tiersByKey } = usePlanMatrix()
const { logEvent } = useAmplitude()

const exhausted = computed(() => state.value === 'exhausted')
// The trial publishes the form it starts from, so it needs a saved one.
const showTrial = computed(() => trialOffered.value && props.form?.id != null)
// Without a trial or a plan to offer (anyone but the quota owner), publishing
// anyway is the one way forward, so it is the main button.
const offersNextStep = computed(() => showTrial.value || canUpgrade.value)
const trialBusy = computed(() => Boolean(trial.starting.value))
const trialError = computed(() => trial.error.value)

const title = computed(() => {
  if (!allowance.value) return ''
  if (exhausted.value) return t('signed_allowance.dialog.exhausted_title', { period: labels.value.period })
  return t('signed_allowance.dialog.low_title', {
    count: labels.value.remaining,
    period: labels.value.period,
  }, allowance.value.remaining)
})

const description = computed(() => {
  if (!allowance.value) return ''
  const date = labels.value.date
  const trial = labels.value.trial
  if (exhausted.value) {
    const body = date
      ? t('signed_allowance.dialog.exhausted_body', { date })
      : t('signed_allowance.dialog.exhausted_body_undated')
    return trial ? `${body} ${trial.resumes}` : body
  }
  const body = date
    ? t('signed_allowance.dialog.low_body', { date })
    : t('signed_allowance.dialog.low_body_undated')
  return trial ? `${body} ${trial.endsOn}` : body
})

const meterLabel = computed(() => (labels.value
  ? t('signed_allowance.dialog.meter', { used: labels.value.used, limit: labels.value.limit })
  : ''))

const upgradeLabel = computed(() => (contactSales.value
  ? t('dashboard.plan_usage.contact_unlimited')
  : t('signed_allowance.upgrade_cta', { plan: labels.value?.plan })))

const offerBody = computed(() => {
  if (showTrial.value) {
    return t('signed_allowance.dialog.trial_body', {
      plan: trial.planName.value,
      count: trial.days.value,
    }, trial.days.value)
  }
  if (!canUpgrade.value) return ''
  if (contactSales.value) return t('signed_allowance.dialog.unlimited_body', { plan: labels.value?.plan })
  const monthly = tiersByKey.value?.[nextPlan.value]?.signedLimit
  return Number.isFinite(monthly)
    ? t('signed_allowance.dialog.upgrade_body', { plan: labels.value?.plan, count: monthly })
    : ''
})

const RESULTS = { publish_anyway: 'publish', trial: 'trial', upgrade: 'upgrade', contact: 'contact', cancel: 'cancel' }
let settled = false

function choose(choice) {
  if (settled) return
  settled = true
  logEvent('signed_allowance_publish_choice', {
    choice,
    surface: props.surface,
    state: state.value,
    target_plan: nextPlan.value,
  })
  emit('close', RESULTS[choice])
}

function startTrial() {
  if (trialBusy.value || settled) return
  trial.start({ surface: 'plan_gate', formId: props.form?.id ?? null, properties: { gate: 'signed_allowance' } })
    .then((response) => {
      if (response) choose('trial')
    })
}

function onOpenChange(open) {
  if (!open) choose('cancel')
}

onMounted(() => {
  logEvent('signed_allowance_publish_dialog_shown', telemetry({
    surface: props.surface,
    target_plan: nextPlan.value,
  }))
  if (showTrial.value) trial.markShown('plan_gate', { gate: 'signed_allowance' })
})
</script>
