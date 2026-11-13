<template>
  <section
    v-if="phase"
    :class="[
      'rounded-xl border px-4 py-4 sm:px-5',
      phase === 'ending' ? 'border-amber-200 bg-amber-50/70' : 'border-ink-200 bg-white',
      spaced ? 'mb-6' : '',
    ]"
    role="status"
    :aria-labelledby="headingId"
    :data-testid="`plan-trial-notice-${phase}`"
  >
    <div class="flex items-start gap-3">
      <span
        :class="[
          'flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg',
          phase === 'ending' ? 'bg-amber-100 text-amber-700' : 'bg-ink-100 text-ink-600',
        ]"
        aria-hidden="true"
      >
        <UIcon :name="phase === 'ending' ? 'i-heroicons-clock' : (collectsSignatures ? 'i-lucide-signature' : 'i-lucide-calendar-days')" class="h-5 w-5" />
      </span>
      <h2
        :id="headingId"
        :class="['min-w-0 flex-1 self-center text-sm font-semibold text-pretty', phase === 'ending' ? 'text-amber-950' : 'text-ink-900']"
        data-testid="plan-trial-notice-title"
      >
        {{ heading }}
      </h2>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        square
        icon="i-heroicons-x-mark"
        class="-me-1.5 flex-shrink-0"
        :aria-label="closeLabel"
        :title="closeLabel"
        data-testid="plan-trial-notice-dismiss"
        @click="dismiss"
      />
    </div>

    <!-- Full width on a phone; aligned under the title from sm up. -->
    <div class="mt-2 min-w-0 sm:mt-0.5 sm:ps-12">
      <p
        :class="['max-w-[70ch] text-sm leading-6', phase === 'ending' ? 'text-amber-900' : 'text-ink-700']"
        data-testid="plan-trial-notice-consequence"
      >
        {{ body }}
      </p>
      <p
        :class="['mt-1 max-w-[70ch] text-xs leading-5', phase === 'ending' ? 'text-amber-800' : 'text-ink-500']"
      >
        {{ phase === 'ending' ? t('dashboard.plan_trial.ending.also') : t('dashboard.plan_trial.ended.also') }}
      </p>

      <div v-if="billingEnabled" class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <UButton
          :color="phase === 'ending' ? 'warning' : 'primary'"
          size="sm"
          :label="ctaLabel"
          :class="phase === 'ending' ? 'bg-amber-700 text-white hover:bg-amber-800 active:bg-amber-800 disabled:bg-amber-700' : ''"
          data-testid="plan-trial-notice-cta"
          @click="openCheckout"
        />
        <span
          v-if="fitLine"
          :class="['text-xs leading-5', phase === 'ending' ? 'text-amber-800' : 'text-ink-500']"
          data-testid="plan-trial-notice-fit"
        >
          {{ fitLine }}
        </span>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { authApi } from '~/api/auth'
import { usePlanTrial, trialPlanLabel, freeSignedAllowance } from '~/composables/usePlanTrial'
import { usePlanTrialOffer } from '~/composables/usePlanTrialOffer'

/**
 * The end of the no-card trial, said in the app as well as by email.
 *
 * Two phases. "Ending" covers the last days, the same window as the reminder
 * email; "ended" is shown once after the account went back to Free. For an
 * account with a signature form both say the consequence that matters most,
 * Free's monthly signing cap, with the numbers from the trial itself, and
 * offer the plan that fits that pace rather than the plan that was tried.
 * Every account also hears about live forms over Free's question cap.
 *
 * Dismissal is per phase: closing the "trial started" banner never hides the
 * warning, and closing the warning never hides the "it ended" notice.
 */
defineProps({
  // Pages that stack banners give each a bottom margin; the forms area does
  // its own spacing.
  spaced: { type: Boolean, default: false },
})

const ENDING_COOKIE = 'plan_trial_notice_dismissed'

const { t, locale } = useI18n()
const authStore = useAuthStore()
const { current: workspace } = useCurrentWorkspace()
const billingEnabled = useFeatureFlagRef('billing.enabled')
const { openSubscriptionModal } = useAppModals()
const { applyUser, trackInline } = usePlanTrialOffer()
const {
  trial,
  planName: trialPlanName,
  daysLeft,
  endsAtLabel,
  endingSoon,
  usage: trialUsage,
  freeSigned: trialFreeSigned,
  collectsSignatures: trialCollectsSignatures,
  longForms: trialLongForms,
  freeFields: trialFreeFields,
  checkoutTier: trialCheckoutTier,
  appliesToWorkspace,
} = usePlanTrial()

const headingId = useId()

const endingCookie = useCookie(ENDING_COOKIE, {
  default: () => '',
  maxAge: 30 * 24 * 60 * 60,
  sameSite: 'lax',
})
const endingKey = computed(() => `ending:${trial.value?.ends_at ?? ''}`)
const hiddenLocally = ref('')

const ended = computed(() => authStore.user?.plan_trial_ended ?? null)

const phase = computed(() => {
  if (endingSoon.value && appliesToWorkspace(workspace.value)) {
    if (hiddenLocally.value === endingKey.value || endingCookie.value === endingKey.value) return null
    return 'ending'
  }
  // The account is back on Free; the notice is for the workspaces it runs.
  if (ended.value && workspace.value?.is_admin === true && workspace.value?.plan_tier === 'free') {
    if (hiddenLocally.value === `ended:${ended.value.offer_id}`) return null
    return 'ended'
  }
  return null
})

trackInline(phase)

const usage = computed(() => (phase.value === 'ending' ? trialUsage.value : ended.value?.usage ?? null))
const freeSigned = computed(() => (phase.value === 'ending'
  ? trialFreeSigned.value
  : freeSignedAllowance(ended.value?.free_signed, ended.value?.usage?.free_signed)))
const checkoutTier = computed(() => (phase.value === 'ending'
  ? trialCheckoutTier.value
  : ended.value?.usage?.checkout_tier ?? null))
const checkoutPlanName = computed(() => trialPlanLabel(t, checkoutTier.value))
// Free's signing allowance is said only to an account it concerns; a payload
// from before the field said nothing and meant yes.
const collectsSignatures = computed(() => (phase.value === 'ending'
  ? trialCollectsSignatures.value
  : ended.value?.collects_signatures !== false))
const longForms = computed(() => Number((phase.value === 'ending' ? trialLongForms.value : ended.value?.long_forms) ?? 0))
const freeFields = computed(() => (phase.value === 'ending' ? trialFreeFields.value : ended.value?.free_fields) ?? null)

const heading = computed(() => {
  if (phase.value === 'ending') {
    return t('dashboard.plan_trial.ending.title', { plan: trialPlanName.value, count: daysLeft.value }, daysLeft.value)
  }
  return t('dashboard.plan_trial.ended.title', { plan: trialPlanLabel(t, ended.value?.tier) })
})

const formatNumber = value => new Intl.NumberFormat(locale.value).format(Number(value) || 0)

const usedLine = computed(() => {
  const signed = Number(usage.value?.signed ?? 0)
  if (signed <= 0) return ''
  return t('dashboard.plan_trial.ending.used', { count: formatNumber(signed) }, signed)
})

const consequence = computed(() => {
  const plain = collectsSignatures.value ? '' : '_plain'
  return phase.value === 'ending'
    ? t(`dashboard.plan_trial.ending.consequence${plain}`, { date: endsAtLabel.value, free: freeSigned.value })
    : t(`dashboard.plan_trial.ended.consequence${plain}`, { free: freeSigned.value })
})

// The long forms the trial let the account publish: they stay up, but a
// change is saved only on a plan or once cut back to Free's cap.
const longFormsLine = computed(() => {
  if (longForms.value <= 0 || !freeFields.value) return ''
  return t(`dashboard.plan_trial.${phase.value}.long_forms`, {
    count: formatNumber(longForms.value),
    limit: formatNumber(freeFields.value),
  }, longForms.value)
})

const body = computed(() => [usedLine.value, consequence.value, longFormsLine.value].filter(Boolean).join(' '))

// "At this pace" is a signing pace; without signed documents there is none.
const fitLine = computed(() => {
  const allowance = usage.value?.checkout_signed
  if (!usage.value || !checkoutTier.value || allowance === null || allowance === undefined) return ''
  if (Number(usage.value?.signed ?? 0) <= 0) return ''
  return t('dashboard.plan_trial.ending.fit', { plan: checkoutPlanName.value, count: formatNumber(allowance) })
})

const ctaLabel = computed(() => (checkoutTier.value
  ? t('dashboard.plan_trial.ending.cta', { plan: checkoutPlanName.value })
  : t('dashboard.plan_trial.ended.cta_compare')))

const closeLabel = computed(() => t(phase.value === 'ending'
  ? 'dashboard.plan_trial.ending.close'
  : 'dashboard.plan_trial.ended.close'))

function openCheckout() {
  useAmplitude().logEvent('plan_trial_notice_cta_click', { phase: phase.value, plan: checkoutTier.value })
  openSubscriptionModal(checkoutTier.value
    ? { plan: checkoutTier.value, yearly: true, modal_title: ctaLabel.value }
    : {})
}

function dismiss() {
  if (phase.value === 'ending') {
    hiddenLocally.value = endingKey.value
    endingCookie.value = endingKey.value
    return
  }
  const offerId = ended.value?.offer_id
  hiddenLocally.value = `ended:${offerId}`
  authApi.planTrial.dismissEnded()
    .then(response => applyUser(response?.user))
    .catch(() => null)
}
</script>
