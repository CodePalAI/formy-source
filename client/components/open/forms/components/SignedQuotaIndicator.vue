<template>
  <button
    v-if="visible"
    type="button"
    class="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs tabular-nums ring-1 ring-inset hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
    :class="toneClass"
    :data-tone="tone"
    data-testid="signed-quota-indicator"
    :title="hint"
    @click="onClick"
  >
    <UIcon name="i-heroicons-pencil-square" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span>{{ label }}</span>
  </button>
</template>

<script setup>
import { computed } from 'vue'
import { formatNumber } from '~/lib/billing/plan-presentation.js'
import { ltr } from '~/lib/bidi.js'
import { collectsSignedDocuments, signedAllowanceFrom, signedAllowanceNextPlan } from '~/lib/billing/signed-allowance.js'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { usePlanMatrix } from '~/composables/usePlanMatrix'

/**
 * "How many signed responses are left" for a form that collects signatures on
 * a capped plan, in the responses header. Quiet while there is plenty; amber
 * once the first balance alert would fire (80%), red when none are left.
 *
 * From 80% the quota owner's click opens the plan that lifts the limit, with
 * the form's workspace carried into pricing. Everyone else, and anyone below
 * 80%, opens the billing tab: buying from here is the quota owner's call.
 */
const props = defineProps({
  form: { type: Object, required: true },
  workspace: { type: Object, default: null },
})

const { t } = useI18n()
const { openUserSettings } = useAppModals()
const billingEnabled = useFeatureFlagRef('billing.enabled', false)
const { matrix } = usePlanMatrix()

const allowance = computed(() => (billingEnabled.value ? signedAllowanceFrom(props.workspace) : null))
const visible = computed(() => allowance.value !== null && collectsSignedDocuments(props.form))
const tone = computed(() => allowance.value?.state ?? 'ok')
const escalated = computed(() => tone.value !== 'ok')
const isQuotaOwner = computed(() => props.workspace?.is_quota_owner === true)
const nextPlan = computed(() => signedAllowanceNextPlan(allowance.value, {
  matrix: matrix.value,
  currentTier: props.workspace?.plan_tier || 'free',
  interval: props.workspace?.plan_billing_interval || 'monthly',
}))
const offersUpgrade = computed(() => escalated.value && isQuotaOwner.value && Boolean(nextPlan.value))

const toneClass = computed(() => {
  if (tone.value === 'exhausted') return 'text-red-700 ring-red-200'
  if (tone.value === 'low') return 'bg-amber-50/70 text-amber-800 ring-amber-300 hover:bg-amber-100/70'
  return 'text-ink-600 ring-ink-200 hover:text-ink-900'
})

const hint = computed(() => {
  if (!escalated.value) return t('forms.submissions.signed_quota.hint')
  return offersUpgrade.value
    ? t('signed_allowance.indicator.upgrade_hint')
    : t('signed_allowance.indicator.ask_owner_hint')
})

// Numbers are isolated so a thousands separator never reorders inside the
// Hebrew sentence.
const label = computed(() => {
  const remaining = allowance.value?.remaining ?? 0
  if (remaining === 0) return t('forms.submissions.signed_quota.exhausted')
  const params = { count: ltr(formatNumber(remaining)), limit: ltr(formatNumber(allowance.value.limit)) }
  return remaining === 1
    ? t('forms.submissions.signed_quota.remaining_one', params)
    : t('forms.submissions.signed_quota.remaining', params)
})

function onClick() {
  if (!offersUpgrade.value) {
    openUserSettings('billing')
    return
  }
  useAmplitude().logEvent('signed_allowance_upgrade_clicked', {
    surface: 'responses_indicator',
    state: tone.value,
    target_plan: nextPlan.value,
  })
  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'signed_submissions',
    feature: 'signed_submissions_limit',
    limit: allowance.value.limit,
    current: allowance.value.used,
    target_plan: nextPlan.value,
  }, { workspaceId: props.workspace?.id ?? null })
}
</script>
