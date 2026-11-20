<template>
  <div class="flex min-h-screen flex-col bg-white">
    <div class="w-full md:max-w-3xl md:mx-auto px-4 mb-10 md:pb-20 md:pt-16 text-center flex-grow">
      <div
        class="mx-auto flex size-16 items-center justify-center rounded-full"
        :class="statusShellClass"
      >
        <Loader
          v-if="isChecking"
          class="h-7 w-7 text-brand-600"
        />
        <Icon
          v-else
          :name="statusIcon"
          class="h-8 w-8"
          :class="statusIconClass"
        />
      </div>

      <UBadge
        v-if="isActive"
        class="mt-6"
        color="primary"
        variant="subtle"
        icon="i-heroicons-sparkles-solid"
      >
        {{ activePlanLabel
          ? t('subscriptions.success.plan_badge', { plan: activePlanLabel })
          : t('subscriptions.success.active_badge') }}
      </UBadge>

      <h1 class="mt-6 text-4xl font-semibold text-ink-900">
        {{ statusTitle }}
      </h1>
      <p class="mx-auto mt-4 max-w-xl text-base leading-7 text-ink-500">
        {{ statusDescription }}
      </p>

      <div
        v-if="isActive"
        class="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
      >
        <UButton
          v-if="refusedFormRoute"
          :to="refusedFormRoute"
          color="primary"
          icon="i-heroicons-arrow-uturn-left"
          data-testid="subscription-back-to-form"
          :label="t('subscriptions.success.back_to_form_cta')"
        />
        <UButton
          :to="{ name: 'home' }"
          :color="refusedFormRoute ? 'neutral' : 'primary'"
          :variant="refusedFormRoute ? 'outline' : 'solid'"
          icon="i-heroicons-home"
          :label="t('subscriptions.success.dashboard_cta')"
        />
        <UButton
          :to="{ name: 'redirect-billing-portal' }"
          target="_blank"
          color="neutral"
          variant="outline"
          icon="i-heroicons-credit-card"
          :label="t('subscriptions.success.billing_cta')"
        />
      </div>

      <div
        v-else-if="isDelayed"
        class="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
      >
        <UButton
          color="primary"
          icon="i-heroicons-arrow-path"
          :loading="isRetrying"
          :label="t('subscriptions.success.retry_cta')"
          @click="checkSubscription({ manual: true })"
        />
        <UButton
          :to="{ name: 'home' }"
          color="neutral"
          variant="outline"
          :label="t('subscriptions.success.dashboard_cta')"
        />
      </div>
    </div>
    <SiteFooter compact />
  </div>
</template>


<script setup>
import { useBroadcastChannel } from '@vueuse/core'
import { planLimitedFormRoute, readPlanLimitedForm } from '~/lib/forms/plan-limited-form.js'
import { useWorkingFormStore } from '~/stores/working_form'

const { t } = useI18n()

definePageMeta({
  middleware: 'auth'
})

useOpnSeoMeta({
  title: t('subscriptions.success.seo_title')
})

const confetti = useConfetti()
const auth = useAuth()
const { data: user, refetch: refetchUser } = auth.user()
const subscribeBroadcast = useBroadcastChannel({ name: 'subscribe' })
const { invalidateAll: invalidateWorkspaces } = useWorkspaces()

const interval = ref(null)
const activationDelayTimer = ref(null)
const subscriptionStatus = ref(isSubscribed(user.value) ? 'active' : 'checking')
const successBroadcasted = ref(false)
const isRetrying = ref(false)

const pollIntervalMs = 5000
const activationDelayMs = 60000

const isActive = computed(() => subscriptionStatus.value === 'active')
const isChecking = computed(() => subscriptionStatus.value === 'checking')
const isDelayed = computed(() => subscriptionStatus.value === 'delayed')
const { tierOrder } = usePlanMatrix()
const activePlanLabel = computed(() => {
  const tier = user.value?.plan_tier
  return tier && tier !== 'free' && tierOrder.value.includes(tier)
    ? t(`plan_limits.plan_labels.${tier}`)
    : null
})
// Arrived from a checkout that opened on the plan's free trial: nothing was
// charged, so "payment received" would be the wrong thing to celebrate.
const route = useRoute()
const trialDays = computed(() => {
  const days = Number(Array.isArray(route.query.trial) ? route.query.trial[0] : route.query.trial)
  return Number.isInteger(days) && days > 0 ? days : null
})
const statusTitle = computed(() => {
  if (isActive.value && trialDays.value) return activePlanLabel.value
    ? t('subscriptions.success.trial_plan_title', { plan: activePlanLabel.value })
    : t('subscriptions.success.trial_title')
  if (isActive.value) return activePlanLabel.value
    ? t('subscriptions.success.active_plan_title', { plan: activePlanLabel.value })
    : t('subscriptions.success.active_title')
  if (isDelayed.value) return t('subscriptions.success.delayed_title')
  return t('subscriptions.success.pending_title')
})
const statusDescription = computed(() => {
  if (isActive.value && trialDays.value) return t('subscriptions.success.trial_description', { days: trialDays.value })
  if (isActive.value) return t('subscriptions.success.active_description')
  if (isDelayed.value) return trialDays.value
    ? t('subscriptions.success.delayed_description_trial')
    : t('subscriptions.success.delayed_description')
  return t('subscriptions.success.checking_status')
})
const statusIcon = computed(() => isActive.value ? 'i-heroicons-check-circle' : 'i-heroicons-clock')
const statusIconClass = computed(() => isActive.value ? 'text-brand-600' : 'text-amber-600')
const statusShellClass = computed(() => {
  if (isActive.value) return 'bg-brand-50 text-brand-600 ring-1 ring-brand-200'
  if (isDelayed.value) return 'bg-amber-50 text-amber-600 ring-1 ring-amber-200'
  return 'bg-brand-50 ring-1 ring-brand-100'
})

function isSubscribed(freshUser) {
  return Boolean(freshUser?.is_subscribed || freshUser?.is_pro)
}

const stopPolling = () => {
  if (interval.value) {
    clearInterval(interval.value)
    interval.value = null
  }
}

const stopActivationDelayTimer = () => {
  if (activationDelayTimer.value) {
    clearTimeout(activationDelayTimer.value)
    activationDelayTimer.value = null
  }
}

const markSubscriptionDelayed = () => {
  if (isActive.value) {
    return
  }

  stopPolling()
  subscriptionStatus.value = 'delayed'
}

const markSubscriptionActive = (freshUser = user.value) => {
  if (!isSubscribed(freshUser)) {
    return false
  }

  subscriptionStatus.value = 'active'
  stopPolling()
  stopActivationDelayTimer()

  if (!successBroadcasted.value) {
    subscribeBroadcast.post({ 'type': 'success' })
    successBroadcasted.value = true
    confetti.play()
    invalidateWorkspaces()
  }

  return true
}

const checkSubscription = ({ manual = false } = {}) => {
  if (isActive.value) {
    return Promise.resolve(true)
  }

  if (manual) {
    isRetrying.value = true
  }

  return refetchUser().then(({ data }) => {
    if (markSubscriptionActive(data)) {
      return true
    }
    if (!manual && !isDelayed.value) {
      subscriptionStatus.value = 'checking'
    }
    return false
  }).catch((error) => {
    console.error(error)
    return false
  }).finally(() => {
    if (manual) {
      isRetrying.value = false
    }
  })
}

// The form this checkout was for, when it was a form the plan refused to
// save: paying for it should lead straight back to it, not to the dashboard.
// Read after mount - it lives in this tab's sessionStorage, or still in memory.
const workingFormStore = useWorkingFormStore()
const refusedFormRoute = ref(null)

onMounted(() => {
  const refusedInMemory = workingFormStore.saveError === 'plan_limit'
    && workingFormStore.planLimitCode === 'fields_per_form'
    ? workingFormStore.content
    : null
  refusedFormRoute.value = planLimitedFormRoute(readPlanLimitedForm()) ?? planLimitedFormRoute(refusedInMemory)
})

onMounted(() => {
  if (markSubscriptionActive()) {
    return
  }

  checkSubscription()
  interval.value = setInterval(() => checkSubscription(), pollIntervalMs)
  activationDelayTimer.value = setTimeout(markSubscriptionDelayed, activationDelayMs)
})

onBeforeUnmount(() => {
  stopPolling()
  stopActivationDelayTimer()
  subscribeBroadcast.close()
})
</script>