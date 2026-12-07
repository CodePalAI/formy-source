<template>
  <section
    v-if="visible"
    class="rounded-2xl border border-brand-100 bg-white p-5 shadow-sm sm:p-6"
    :aria-labelledby="headingId"
    data-testid="plan-trial-offer"
  >
    <div aria-live="polite">
      <!-- Publishing this signature form is starting the trial by itself. -->
      <div v-if="autoPhase === 'pending'" data-testid="plan-trial-auto-pending">
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-arrow-path" class="h-5 w-5 animate-spin motion-reduce:animate-none" />
          </span>
          <h2 :id="headingId" class="min-w-0 text-base font-semibold text-ink-900 text-pretty">
            {{ t('dashboard.plan_trial.auto.pending_title', { plan: autoPlanName }) }}
          </h2>
        </div>
        <p class="mt-3 max-w-[65ch] text-sm leading-6 text-ink-600 sm:mt-1 sm:ps-[3.25rem]">
          {{ t('dashboard.plan_trial.auto.pending_body', { plan: autoPlanName, count: autoDays }, autoDays) }}
        </p>
      </div>

      <div v-else-if="autoPhase === 'started'" data-testid="plan-trial-auto-started">
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-gift" class="h-5 w-5" />
          </span>
          <h2 :id="headingId" class="min-w-0 text-base font-semibold text-ink-900 text-pretty">
            {{ t('dashboard.plan_trial.started_title', { plan: trialPlanName, count: trialDays }, trialDays) }}
          </h2>
        </div>
        <!-- Full width on a phone; aligned under the title from sm up. -->
        <div class="mt-3 min-w-0 sm:mt-1 sm:ps-[3.25rem]">
          <p class="max-w-[65ch] text-sm leading-6 text-ink-700">
            {{ t('dashboard.plan_trial.auto.lead', { plan: trialPlanName }) }}
          </p>

          <ul v-if="autoReasons.length" class="mt-2 space-y-1.5" data-testid="plan-trial-auto-reasons">
            <li v-for="reason in autoReasons" :key="reason" class="flex items-start gap-2 text-sm leading-6 text-ink-800">
              <UIcon name="i-heroicons-check" class="mt-1 h-4 w-4 flex-shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{{ reason }}</span>
            </li>
          </ul>

          <p class="mt-3 max-w-[65ch] text-sm leading-6 text-ink-600" data-testid="plan-trial-auto-terms">
            {{ t('dashboard.plan_trial.offer.gate_terms', { date: trialEndsAtLabel }) }}
          </p>
          <p v-if="autoWithheld" class="mt-1 max-w-[65ch] text-xs leading-5 text-ink-500">
            {{ autoWithheld }}
          </p>
          <p class="mt-1 max-w-[65ch] text-xs leading-5 text-ink-500">
            {{ t('dashboard.plan_trial.offer.gate_accepted_followup') }}
          </p>
        </div>
      </div>

      <div v-else-if="acceptedLabel" data-testid="plan-trial-offer-accepted">
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-check-circle" class="h-5 w-5" />
          </span>
          <h2 :id="headingId" class="min-w-0 text-base font-semibold text-ink-900 text-pretty">
            {{ acceptedLabel }}
          </h2>
        </div>
        <p class="mt-3 max-w-[65ch] text-sm leading-6 text-ink-600 sm:mt-1 sm:ps-[3.25rem]">
          {{ t('dashboard.plan_trial.offer.accepted_body') }}
          {{ trialCollectsSignatures
            ? t('dashboard.plan_trial.sidebar_description', { free: trialFreeSigned })
            : t('dashboard.plan_trial.sidebar_description_plain') }}
        </p>
      </div>

      <div v-else>
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"
            aria-hidden="true"
          >
            <UIcon :name="form || hasSignatureForm ? 'i-lucide-signature' : 'i-lucide-calendar-days'" class="h-5 w-5" />
          </span>
          <h2 :id="headingId" class="min-w-0 text-base font-semibold text-ink-900 text-pretty">
            {{ title }}
          </h2>
        </div>
        <!-- Full width on a phone; aligned under the title from sm up. -->
        <div class="mt-3 min-w-0 sm:mt-1 sm:ps-[3.25rem]">
          <p class="text-sm leading-6 text-ink-700">
            {{ t(leadKey) }}
          </p>

          <ul v-if="reasons.length" class="mt-2 space-y-1.5" data-testid="plan-trial-offer-reasons">
            <li v-for="reason in reasons" :key="reason" class="flex items-start gap-2 text-sm leading-6 text-ink-800">
              <UIcon name="i-heroicons-check" class="mt-1 h-4 w-4 flex-shrink-0 text-brand-600" aria-hidden="true" />
              <span>{{ reason }}</span>
            </li>
          </ul>

          <p class="mt-3 max-w-[65ch] text-sm leading-6 text-ink-600" data-testid="plan-trial-offer-terms">
            {{ t('dashboard.plan_trial.offer.terms', { date: endsAtLabel }) }}
          </p>
          <p v-if="withheldLabel" class="mt-1 max-w-[65ch] text-xs leading-5 text-ink-500">
            {{ withheldLabel }}
          </p>

          <div class="mt-4 flex flex-wrap items-center gap-2">
            <UButton
              color="primary"
              :loading="starting"
              :label="t('dashboard.plan_trial.offer.start')"
              data-testid="plan-trial-offer-start"
              @click="accept"
            />
            <UButton
              v-if="!ignoreDismissal"
              color="neutral"
              variant="ghost"
              :disabled="starting"
              :label="t('dashboard.plan_trial.offer.not_now')"
              data-testid="plan-trial-offer-dismiss"
              @click="notNow"
            />
          </div>
          <p v-if="error" role="alert" class="mt-2 text-sm text-red-700" data-testid="plan-trial-offer-error">
            {{ error }}
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { collectsSignatures, usePlanTrialArrivalState } from '~/composables/usePlanTrialArrival'
import { usePlanTrial, trialPlanLabel } from '~/composables/usePlanTrial'
import { usePlanTrialOffer, trialReasonLabels, trialWithheldLabel } from '~/composables/usePlanTrialOffer'
import { buysForWorkspace } from '~/lib/billing/quota-owner.js'

/**
 * The no-card trial, offered where the author lands after publishing.
 *
 * On the share page it is about the form on screen: shown once that form is
 * public and collects signatures. Without a form (the /plan-trial page) it is
 * about the account, which needs to have built a form.
 *
 * Where publishing a signature form starts the trial by itself (the API's
 * `hybrid` mode), the share page of the form just published offers nothing:
 * it says the trial is starting, then that it started, with what it opened,
 * until when, and that no card is involved. If it never comes, the offer
 * returns.
 */
const props = defineProps({
  form: { type: Object, default: null },
  surface: { type: String, default: 'share_page' },
  // The /plan-trial page is the offer someone came to open; "not now" there
  // would only send them back.
  ignoreDismissal: { type: Boolean, default: false },
})

const emit = defineEmits(['accepted', 'dismissed'])

const { t, locale } = useI18n()
const { current: workspace } = useCurrentWorkspace()
const {
  available,
  hasForm,
  hasSignatureForm,
  dismissed,
  title,
  reasons,
  withheldLabel,
  endsAtLabel,
  starting,
  error,
  markShown,
  start,
  dismiss,
  trackInline,
} = usePlanTrialOffer()
const {
  isTrial,
  trial,
  planName: trialPlanName,
  endsAtLabel: trialEndsAtLabel,
  freeSigned: trialFreeSigned,
  collectsSignatures: trialCollectsSignatures,
} = usePlanTrial()

const headingId = useId()
const accepted = ref(false)
const hidden = ref(false)

const offeredHere = computed(() => {
  if (!available.value) return false
  if (dismissed.value && !props.ignoreDismissal) return false
  if (!props.form) return hasForm.value
  // The cached account may predate this publish, so the form itself is the
  // evidence. Only in a free workspace the author runs as its account owner:
  // a co-admin's trial would move the workspace onto their own grant.
  return props.form.visibility === 'public'
    && collectsSignatures(props.form)
    && buysForWorkspace(workspace.value)
    && workspace.value?.is_admin === true
    && workspace.value?.plan_tier === 'free'
})

const leadKey = computed(() => {
  if (props.form) return 'dashboard.plan_trial.offer.lead_form'
  return hasSignatureForm.value ? 'dashboard.plan_trial.offer.lead_account' : 'dashboard.plan_trial.offer.lead_plain'
})

const acceptedLabel = computed(() => (accepted.value && isTrial.value
  ? t('dashboard.plan_trial.offer.accepted_title', { plan: trialPlanName.value, date: trialEndsAtLabel.value })
  : ''))

// The trial this form's publish is starting, if it is.
const arrival = usePlanTrialArrivalState()
const arrivalHere = computed(() => (props.form?.id && arrival.value
  && String(arrival.value.formId) === String(props.form.id)
  ? arrival.value
  : null))
const autoPhase = computed(() => {
  const here = arrivalHere.value
  if (!here || accepted.value) return null
  if (here.status === 'started') return isTrial.value ? 'started' : null
  // Waiting is only said where the trial could land: the form is live and
  // collects signatures, in a workspace the author runs as its account owner.
  // Not gated on the workspace reading Free: the account was eligible at
  // publish (that is when the arrival was set), and the workspace list can
  // already read the trial's plan before /user does.
  if (here.status === 'pending') {
    return props.form.visibility === 'public'
      && collectsSignatures(props.form)
      && buysForWorkspace(workspace.value)
      && workspace.value?.is_admin === true
      ? 'pending'
      : null
  }
  return null
})
const autoPlanName = computed(() => trialPlanLabel(t, arrivalHere.value?.offer?.tier))
const autoDays = computed(() => Number(arrivalHere.value?.offer?.days ?? 0))
const trialDays = computed(() => Number(trial.value?.days_left ?? autoDays.value))
const autoReasons = computed(() => trialReasonLabels(t, arrivalHere.value?.offer))
const autoWithheld = computed(() => trialWithheldLabel(t, locale.value, arrivalHere.value?.offer))

// While this card says it, the arrival's toast stays quiet.
watch(autoPhase, (phase) => {
  if (phase && arrival.value === arrivalHere.value) arrival.value.claimed = true
}, { immediate: true })
onBeforeUnmount(() => {
  if (arrivalHere.value) arrivalHere.value.claimed = false
})

const visible = computed(() => !hidden.value && (Boolean(autoPhase.value) || Boolean(acceptedLabel.value) || offeredHere.value))
trackInline(visible)

watch(() => offeredHere.value && !accepted.value && !autoPhase.value, (shown) => {
  if (shown) markShown(props.surface)
}, { immediate: true })

let startedLogged = false
watch(autoPhase, (phase) => {
  if (phase !== 'started' || startedLogged) return
  startedLogged = true
  useAmplitude().logEvent('plan_trial_auto_started_shown', { surface: props.surface, tier: trial.value?.tier ?? null })
}, { immediate: true })

function accept() {
  start({ surface: props.surface, formId: props.form?.id ?? null })
    .then((response) => {
      if (!response) return
      accepted.value = true
      emit('accepted', response)
    })
}

function notNow() {
  hidden.value = true
  dismiss({ surface: props.surface })
    .then(() => emit('dismissed'))
}
</script>
