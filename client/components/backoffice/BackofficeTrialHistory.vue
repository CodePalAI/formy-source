<template>
  <section
    :aria-label="t('admin.backoffice.billing.trial_title')"
    data-testid="user-detail-trial"
    :data-kind="trial.kind"
    :data-outcome="trial.outcome"
  >
    <h3 class="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
      {{ t('admin.backoffice.billing.trial_title') }}
      <UBadge
        :color="outcomeColor"
        variant="subtle"
        size="sm"
        class="text-xs font-medium tracking-normal"
        data-testid="user-detail-trial-outcome"
      >{{ outcomeLabel }}</UBadge>
    </h3>

    <dl class="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      <div class="flex items-start justify-between gap-2">
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.billing.trial_kind') }}
        </dt>
        <dd class="text-end text-neutral-800 dark:text-neutral-100">
          {{ kindLabel }}
        </dd>
      </div>

      <div class="flex items-start justify-between gap-2">
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.billing.trial_started') }}
        </dt>
        <dd class="text-end text-neutral-800 dark:text-neutral-100">
          <BackofficeTimeAgo :value="trial.started_at" />
          <time
            v-if="trial.started_at"
            :datetime="trial.started_at"
            class="block text-xs tabular-nums text-neutral-500"
            dir="ltr"
          >{{ absoluteTime(trial.started_at) }}</time>
        </dd>
      </div>

      <!--
        The signature-form trial starts when a form goes public; naming that
        form is the quickest way to see what the customer was building.
      -->
      <div
        v-if="isAppTrial"
        class="flex items-start justify-between gap-2"
      >
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.billing.trial_started_by') }}
        </dt>
        <dd
          class="min-w-0 text-end text-neutral-800 dark:text-neutral-100"
          data-testid="user-detail-trial-form"
        >
          <template v-if="trial.form">
            <NuxtLink
              v-if="canOpenForm && trial.form.slug && !trial.form.deleted"
              :to="`/admin/forms/${encodeURIComponent(trial.form.slug)}`"
              class="break-words text-primary-700 underline-offset-4 hover:underline dark:text-primary-300"
              dir="auto"
              data-testid="user-detail-trial-form-link"
            >{{ formName }}</NuxtLink>
            <span
              v-else
              dir="auto"
            >{{ formName }}</span>
            <span
              v-if="trial.form.deleted"
              class="ms-1 text-xs text-neutral-500"
            >{{ t('admin.backoffice.billing.trial_form_deleted') }}</span>
          </template>
          <span
            v-else
            class="text-neutral-400"
          >—</span>
        </dd>
      </div>

      <div class="flex items-start justify-between gap-2">
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.billing.trial_ends') }}
        </dt>
        <dd class="text-end text-neutral-800 dark:text-neutral-100">
          <BackofficeTimeAgo :value="trial.ends_at" />
          <time
            v-if="trial.ends_at"
            :datetime="trial.ends_at"
            class="block text-xs tabular-nums text-neutral-500"
            dir="ltr"
          >{{ absoluteTime(trial.ends_at) }}</time>
        </dd>
      </div>

      <template v-if="isAppTrial">
        <div
          v-for="email in emails"
          :key="email.key"
          class="flex items-start justify-between gap-2"
          :data-testid="`user-detail-trial-${email.key}`"
        >
          <dt class="shrink-0 text-neutral-500">
            {{ email.label }}
          </dt>
          <dd class="text-end text-neutral-800 dark:text-neutral-100">
            <BackofficeTimeAgo
              :value="email.value"
              :empty-text="t('admin.backoffice.billing.trial_not_sent')"
            />
          </dd>
        </div>
      </template>

      <div
        v-if="trial.converted_at"
        class="flex items-start justify-between gap-2"
      >
        <dt class="shrink-0 text-neutral-500">
          {{ t('admin.backoffice.billing.trial_converted_at') }}
        </dt>
        <dd class="text-end text-neutral-800 dark:text-neutral-100">
          <BackofficeTimeAgo :value="trial.converted_at" />
        </dd>
      </div>
    </dl>

    <p
      v-if="!isAppTrial"
      class="mt-2 text-xs text-neutral-500"
    >
      {{ t('admin.backoffice.billing.trial_paddle_emails') }}
    </p>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { translateEnum } from '~/lib/backoffice/labels.js'
import { billingSourceLabel, trialDaysLeftLabel, trialOutcomeColor, trialOutcomeLabel } from '~/lib/backoffice/billing.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'

/**
 * An account's trial, current or past: what kind, what started it, when it
 * ends, which of our emails went out, and how it turned out.
 *
 * The payload is `TrialHistory::present()` on the API. Only the signature-form
 * trial is emailed by us; a Paddle checkout trial is Paddle's to email, so its
 * email rows would only ever say "not sent" and are left out.
 */
const props = defineProps({
  trial: { type: Object, required: true },
  canOpenForm: { type: Boolean, default: true },
})

const { t, locale } = useI18n()

const isAppTrial = computed(() => props.trial.kind === 'app_trial')

const kindLabel = computed(() => {
  const tier = props.trial.tier
    ? translateEnum(t, 'admin.backoffice.users.plan_', props.trial.tier)
    : ''
  return [billingSourceLabel(t, props.trial.kind), tier].filter(Boolean).join(' · ')
})

const outcomeLabel = computed(() => {
  const label = trialOutcomeLabel(t, props.trial.outcome)
  const daysLeft = props.trial.outcome === 'active' ? trialDaysLeftLabel(t, props.trial.days_left) : ''
  return [label, daysLeft].filter(Boolean).join(' · ')
})

const outcomeColor = computed(() => trialOutcomeColor(props.trial.outcome))

const formName = computed(() => {
  const form = props.trial.form
  return form?.title || form?.slug || `#${form?.id}`
})

const emails = computed(() => [
  { key: 'reminder', label: t('admin.backoffice.billing.trial_reminder_email'), value: props.trial.reminder_sent_at },
  { key: 'ended-email', label: t('admin.backoffice.billing.trial_ended_email'), value: props.trial.ended_email_sent_at },
])

function absoluteTime(value) {
  return formatAbsolute(value, { locale: locale.value || 'he' })
}
</script>
