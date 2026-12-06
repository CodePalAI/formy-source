<template>
  <div
    v-if="grant"
    class="relative mb-6 overflow-hidden rounded-2xl border border-brand-200/70 bg-gradient-to-br from-brand-50/90 via-white to-accent-50/50 px-4 py-3.5 shadow-sm sm:px-5"
    data-testid="plan-gift-banner"
  >
    <div
      class="pointer-events-none absolute -top-12 h-32 w-32 rounded-full bg-brand-300/25 blur-3xl"
      style="inset-inline-start: -2rem;"
      aria-hidden="true"
    />

    <div class="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div class="flex items-center gap-3.5 min-w-0">
        <div
          class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 text-white shadow-glow-brand"
          aria-hidden="true"
        >
          <UIcon
            :name="isTrial ? 'i-heroicons-sparkles-solid' : 'i-heroicons-gift-solid'"
            class="h-5 w-5"
          />
        </div>

        <div class="min-w-0">
          <p
            class="text-sm font-semibold text-ink-900"
            data-testid="plan-gift-banner-title"
          >
            {{ isTrial ? trialTitle : t('dashboard.plan_gift.title', { plan: planName }) }}
          </p>
          <p
            class="mt-0.5 text-sm leading-relaxed text-ink-600"
            data-testid="plan-gift-banner-description"
          >
            {{ description }}
          </p>
        </div>
      </div>

      <div class="flex flex-shrink-0 items-center gap-1.5 sm:self-center">
        <UButton
          v-if="isTrial"
          color="primary"
          size="sm"
          icon="i-heroicons-sparkles-solid"
          :label="t('dashboard.plan_trial.cta', { plan: planName })"
          data-testid="plan-trial-banner-cta"
          @click="continueTrialPlan"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          square
          icon="i-heroicons-x-mark"
          :aria-label="t(isTrial ? 'dashboard.plan_trial.close' : 'dashboard.plan_gift.close')"
          :title="t(isTrial ? 'dashboard.plan_trial.close' : 'dashboard.plan_gift.close')"
          data-testid="plan-gift-banner-dismiss"
          @click="dismiss"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { computed, ref } from 'vue'
import { usePlanTrial } from '~/composables/usePlanTrial'

/**
 * "You have <plan> on us until <date>" — the in-product half of an admin gift.
 *
 * The offer email and the accept page are both outside the app, so without
 * this a user who accepted a gift last week has no way to tell what they are
 * on or when it lapses. The banner names both without replaying the
 * acceptance page's celebration on dashboard visits.
 *
 * The signature-form trial arrives through the same grant payload, marked
 * `source: 'trial'`. It is worded as a trial and, unlike a gift, carries the
 * one action the trial exists for: keeping the plan.
 */

const DISMISS_COOKIE = 'plan_gift_banner_dismissed'

const { t } = useI18n()
const authStore = useAuthStore()

// A new gift or an extension should show again even if the previous banner
// was dismissed, so dismissal is keyed by the grant's end date.
const dismissedCookie = useCookie(DISMISS_COOKIE, {
  default: () => '',
  maxAge: 180 * 24 * 60 * 60,
  sameSite: 'lax',
})

const dismissedLocally = ref(false)

const activeGrant = computed(() => authStore.user?.active_plan_grant ?? null)

const grantKey = computed(() => activeGrant.value?.ends_at ?? '')

const { isTrial, endingSoon, freeSigned, collectsSignatures, title: trialTitle } = usePlanTrial()

const grant = computed(() => {
  if (!activeGrant.value) return null
  // In its last days the trial is PlanTrialNotice's: what changes at the end,
  // dismissed separately, so closing this banner never hid the warning.
  if (isTrial.value && endingSoon.value) return null
  if (dismissedLocally.value) return null
  if (dismissedCookie.value && dismissedCookie.value === grantKey.value) return null
  return activeGrant.value
})

const planName = computed(() => {
  const tier = activeGrant.value?.tier
  if (!tier) return ''
  const key = `pricing.plans.tiers.${tier}.name`
  const label = t(key)
  return label === key ? tier : label
})

const endsAtLabel = computed(() => {
  const value = activeGrant.value?.ends_at
  if (!value) return ''
  return formatDateTime(value, 'he-IL', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
})

const { openSubscriptionModal } = useAppModals()

const description = computed(() => (isTrial.value
  ? t(collectsSignatures.value ? 'dashboard.plan_trial.description' : 'dashboard.plan_trial.description_plain', {
    plan: planName.value,
    date: endsAtLabel.value,
    free: freeSigned.value,
  })
  : t('dashboard.plan_gift.description', {
    date: endsAtLabel.value,
    days: activeGrant.value?.days_left ?? 0,
  })))

function continueTrialPlan() {
  openSubscriptionModal({
    plan: activeGrant.value?.tier,
    yearly: true,
    modal_title: t('dashboard.plan_trial.cta', { plan: planName.value }),
  })
}

function dismiss() {
  dismissedLocally.value = true
  dismissedCookie.value = grantKey.value
}
</script>
