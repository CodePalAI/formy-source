<template>
  <div class="flex flex-wrap items-center gap-1">
    <UBadge
      :color="planColor"
      variant="subtle"
      size="sm"
      class="text-xs font-medium tracking-normal"
    >{{ translateEnum(t, 'admin.backoffice.users.plan_', user.plan_tier || 'free') }}</UBadge>
    <!--
      The tier alone reads "Basic" for a paying customer, a cardless trial and a
      staff gift alike. This says which, and for a trial how long it has left.
    -->
    <UBadge
      v-if="sourceBadge"
      :color="sourceBadge.color"
      variant="subtle"
      size="sm"
      :icon="sourceBadge.icon"
      :title="sourceBadge.label"
      :aria-label="sourceBadge.label"
      :data-testid="sourceBadge.testId"
      :data-source="sourceBadge.kind"
      class="text-xs font-medium tracking-normal"
    >{{ compact ? sourceBadgeCompactLabel : sourceBadge.label }}</UBadge>
    <UBadge
      v-if="user.is_blocked"
      color="error"
      variant="subtle"
      size="sm"
      class="text-xs font-medium tracking-normal"
    >{{ t('admin.backoffice.users.status_blocked') }}</UBadge>
    <UBadge
      v-else-if="!user.email_verified_at"
      color="warning"
      variant="subtle"
      size="sm"
      class="text-xs font-medium tracking-normal"
    >{{ t('admin.backoffice.users.status_unverified') }}</UBadge>
    <UBadge
      v-if="compact && user.feature_flags?.length"
      color="neutral"
      variant="subtle"
      size="sm"
      icon="i-heroicons-flag"
      :title="user.feature_flags.map(flagLabel).join(', ')"
      :aria-label="`${t('admin.backoffice.users.feature_flags')}: ${user.feature_flags.map(flagLabel).join(', ')}`"
      class="text-xs font-medium tracking-normal"
    >{{ user.feature_flags.length }}</UBadge>
    <template v-else>
      <UBadge
        v-for="flag in user.feature_flags || []"
        :key="flag"
        color="secondary"
        variant="subtle"
        size="sm"
        icon="i-heroicons-flag"
        :data-testid="`users-feature-flag-${flag}`"
        class="text-xs font-medium tracking-normal"
      >{{ flagLabel(flag) }}</UBadge>
    </template>
  </div>
</template>

<script setup>
import { translateEnum } from '~/lib/backoffice/labels.js'
import { billingSourceBadge, billingSourceLabel, runningTrial, trialDaysLeftLabel } from '~/lib/backoffice/billing.js'

const props = defineProps({
  user: { type: Object, required: true },
  compact: { type: Boolean, default: false },
})
const { t } = useI18n()

const planColor = computed(() => {
  switch (props.user.plan_tier) {
    case 'enterprise': return 'primary'
    case 'pro': return 'success'
    case 'basic':
    case 'lite': return 'info'
    default: return 'neutral'
  }
})

const sourceBadge = computed(() => billingSourceBadge(t, props.user))

// The dense row keeps the part that changes day to day; the kind of trial
// stays in the tooltip.
const sourceBadgeCompactLabel = computed(() => {
  const trial = runningTrial(props.user)
  return (trial && trialDaysLeftLabel(t, trial.days_left))
    || billingSourceLabel(t, sourceBadge.value?.kind)
})

function flagLabel(flag) {
  return translateEnum(t, 'admin.backoffice.users.flag_', flag)
}
</script>
