<template>
  <section
    v-if="shouldShow"
    class="mb-6 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-4 sm:px-5"
    role="status"
    data-testid="plan-usage-banner"
  >
    <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div class="min-w-0 flex-1">
        <div class="flex items-start gap-3">
          <span class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700" aria-hidden="true">
            <UIcon :name="isBlocked ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-chart-bar-square'" class="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="text-sm font-semibold text-amber-950">
              {{ t(isBlocked ? 'dashboard.plan_usage.reached_title' : 'dashboard.plan_usage.near_title') }}
            </h2>
            <p class="mt-0.5 text-sm leading-6 text-amber-900">
              {{ t(canBuy ? 'dashboard.plan_usage.description' : 'dashboard.plan_usage.description_ask_owner', { plan: currentPlanLabel }) }}
            </p>
            <!-- Only the account owner's purchase lifts these for the
                 workspace; anyone else is asked to tell them. -->
            <p
              v-if="!canBuy"
              class="mt-1.5 max-w-[70ch] text-sm leading-6 text-amber-900"
              data-testid="plan-usage-ask-owner"
            >
              {{ t('signed_allowance.ask_owner') }}
              <ULink
                :to="{ name: 'pricing' }"
                target="_blank"
                class="font-medium text-amber-950 underline underline-offset-4"
              >
                {{ t('signed_allowance.compare_plans') }}
              </ULink>
            </p>
            <p
              v-if="trialReoffer"
              class="mt-1.5 max-w-[70ch] text-sm leading-6 text-amber-900"
              data-testid="plan-usage-trial-line"
            >
              {{ trialLine }}
            </p>
            <p v-if="trialError" role="alert" class="mt-1 text-sm text-red-700">
              {{ trialError }}
            </p>
          </div>
        </div>

        <div class="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <div v-for="item in quotaItems" :key="item.key" class="min-w-0">
            <div class="flex items-center justify-between gap-3 text-xs">
              <span class="font-medium text-amber-950">{{ item.label }}</span>
              <span
                dir="ltr"
                class="flex-shrink-0 tabular-nums text-amber-800"
              >{{ item.usageLabel }}</span>
            </div>
            <div class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-amber-200" aria-hidden="true">
              <div
                class="h-full rounded-full"
                :class="item.ratio >= 1 ? 'bg-red-600' : 'bg-amber-600'"
                :style="{ width: `${Math.min(100, Math.round(item.ratio * 100))}%` }"
              />
            </div>
            <p
              v-if="item.scope"
              class="mt-1 text-[11px] leading-4 text-amber-800"
            >
              {{ item.scope }}
            </p>
          </div>
        </div>
      </div>

      <div
        v-if="canBuy"
        class="flex flex-shrink-0 flex-wrap items-center gap-2 self-start lg:self-center"
      >
        <UButton
          v-if="trialReoffer"
          color="warning"
          class="bg-amber-700 text-white hover:bg-amber-800 active:bg-amber-800 disabled:bg-amber-700"
          :icon="trialReoffer === 'workspace_storage' ? 'i-lucide-hard-drive' : 'i-lucide-signature'"
          :loading="trialStarting"
          :label="t('dashboard.plan_trial.offer.quota_cta', { plan: offerPlanName })"
          data-testid="plan-usage-trial-start"
          @click="startTrial"
        />
        <!-- Solid, it takes the trial's darker amber: white on Nuxt UI's
             amber 500 is about 2.15:1. -->
        <UButton
          color="warning"
          :variant="trialReoffer ? 'outline' : 'solid'"
          :class="trialReoffer
            ? 'text-amber-800 ring-amber-300 hover:bg-amber-100'
            : 'bg-amber-700 text-white hover:bg-amber-800 active:bg-amber-800'"
          icon="i-heroicons-arrow-up-circle"
          :label="t(!mostUrgent?.targetPlan
            ? 'dashboard.plan_usage.details_cta'
            : mostUrgent.targetPlan === 'enterprise'
              ? 'dashboard.plan_usage.contact_unlimited'
              : 'dashboard.plan_usage.upgrade_cta')"
          data-testid="plan-usage-upgrade"
          @click="requestUpgrade"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { usePlanTrialOffer } from '~/composables/usePlanTrialOffer'
import { buysForWorkspace } from '~/lib/billing/quota-owner.js'

const props = defineProps({
  activeFormsUsed: {
    type: Number,
    default: 0,
  },
})

const { t, locale } = useI18n()
const { current: workspace } = useCurrentWorkspace()
const { minimumTierForLimit, matrix: planMatrix } = usePlanMatrix()
const billingEnabled = useFeatureFlagRef('billing.enabled')
// Upgrades and the trial are for the account owner, whose plan the workspace
// runs on; co-admins and members are asked to tell them.
const canBuy = computed(() => buysForWorkspace(workspace.value))

const numberFormatter = computed(() => new Intl.NumberFormat(locale.value))
const formatNumber = (value) => numberFormatter.value.format(Number(value) || 0)
const formatBytes = (bytes) => {
  const value = Number(bytes) || 0
  if (value >= 1_000_000_000) {
    return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(value / 1_000_000_000)}GB`
  }
  return `${new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 }).format(value / 1_000_000)}MB`
}

const currentPlanLabel = computed(() => t(`plan_limits.plan_labels.${workspace.value?.plan_tier || 'free'}`))

const quotaItems = computed(() => {
  if (!workspace.value?.limits) return []

  const definitions = [
    {
      key: 'active_forms',
      label: t('dashboard.plan_usage.active_forms'),
      current: Number(props.activeFormsUsed) || 0,
      limit: workspace.value.limits.forms,
      limitKey: 'forms',
      feature: 'forms',
      format: formatNumber,
    },
    {
      key: 'signed_submissions',
      label: t('dashboard.plan_usage.signed_submissions'),
      // Pooled across every workspace the plan owner administers, unlike the
      // two meters either side of it, so it says so rather than reading as a
      // per-workspace cap that happens to be identical everywhere.
      scope: t('dashboard.plan_usage.account_scope'),
      current: Number(workspace.value.signed_submissions_used) || 0,
      limit: workspace.value.signed_submissions_limit === undefined
        ? workspace.value.limits.signed_submissions_limit
        : workspace.value.signed_submissions_limit,
      limitKey: 'signed_submissions_limit',
      feature: 'signed_submissions_limit',
      format: formatNumber,
    },
    {
      key: 'workspace_storage',
      label: t('dashboard.plan_usage.storage'),
      current: Number(workspace.value.storage_used_bytes) || 0,
      limit: workspace.value.limits.workspace_storage_bytes,
      limitKey: 'workspace_storage_bytes',
      feature: 'workspace_storage_bytes',
      format: formatBytes,
    },
  ]

  return definitions
    .filter((item) => item.limit !== null && Number(item.limit) > 0)
    .map((item) => {
      const limit = Number(item.limit)
      const ratio = item.current / limit
      return {
        ...item,
        limit,
        ratio,
        usageLabel: t('dashboard.plan_usage.usage', {
          current: item.format(item.current),
          limit: item.format(limit),
        }),
        targetPlan: minimumTierForLimit(item.limitKey, Math.max(item.current, limit) + 1, {
          interval: workspace.value.plan_billing_interval || 'monthly',
          currentTier: workspace.value.plan_tier,
        }),
      }
    })
})

const mostUrgent = computed(() => {
  return [...quotaItems.value].sort((left, right) => right.ratio - left.ratio)[0] || null
})
const shouldShow = computed(() => billingEnabled.value && (mostUrgent.value?.ratio ?? 0) >= 0.75)
const isBlocked = computed(() => (mostUrgent.value?.ratio ?? 0) >= 1)

// While the no-card trial is still on offer, a quota the trial's plan lifts
// gets it next to the upgrade: one click, said in full, with the number the
// trial would give. Signing runs out first on a signature form; storage is the
// other quota Free meters.
const {
  available: offerAvailable,
  hasForm: offerHasForm,
  tier: offerTier,
  planName: offerPlanName,
  days: offerDays,
  trialSigned: offerTrialSigned,
  starting: trialStarting,
  error: trialError,
  markShown: markTrialOfferShown,
  start: startPlanTrial,
  trackInline,
} = usePlanTrialOffer()

const offerStorageBytes = computed(() => {
  const bytes = planMatrix.value?.tiers?.[offerTier.value]?.limits?.workspace_storage_bytes
  return bytes === null || bytes === undefined ? null : Number(bytes)
})

// Which quota the trial is offered for: 'signed_submissions',
// 'workspace_storage', or null when there is nothing to offer.
const trialReoffer = computed(() => {
  if (!shouldShow.value || !offerAvailable.value || !offerHasForm.value) return null
  if (!canBuy.value || workspace.value?.is_admin !== true || workspace.value?.plan_tier !== 'free') return null
  const item = mostUrgent.value
  if (item?.key === 'signed_submissions' && offerTrialSigned.value !== null && offerTrialSigned.value > item.limit) {
    return item.key
  }
  if (item?.key === 'workspace_storage' && offerStorageBytes.value !== null && offerStorageBytes.value > item.limit) {
    return item.key
  }
  return null
})

const trialLine = computed(() => (trialReoffer.value === 'workspace_storage'
  ? t('dashboard.plan_trial.offer.quota_line_storage', {
    plan: offerPlanName.value,
    count: offerDays.value,
    storage: formatBytes(offerStorageBytes.value),
  }, offerDays.value)
  : t('dashboard.plan_trial.offer.quota_line', {
    plan: offerPlanName.value,
    count: offerDays.value,
    trial: offerTrialSigned.value,
  }, offerDays.value)))

watch(trialReoffer, (shown) => {
  if (shown) markTrialOfferShown('quota_banner', { quota: shown })
}, { immediate: true })
// The sidebar's offer card steps back while this banner makes the offer.
trackInline(trialReoffer)

const startTrial = () => {
  startPlanTrial({ surface: 'quota_banner', properties: { quota: trialReoffer.value } })
    .then((response) => {
      if (response?.message) useAlert().success(response.message)
    })
}

const requestUpgrade = () => {
  const item = mostUrgent.value
  if (!item || !canBuy.value) return

  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: item.key,
    feature: item.feature,
    limit: item.limit,
    current: item.current,
    target_plan: item.targetPlan,
  })
}
</script>
