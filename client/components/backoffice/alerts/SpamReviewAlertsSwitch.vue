<template>
  <!--
    The switch for "Review needed" spam alerts. Detection runs either way and
    abuse verdicts always alert; this only decides whether an uncertain verdict
    lands on this queue and in the operators' inbox. Off by default.
  -->
  <section
    class="flex items-start justify-between gap-4 rounded-xl border border-neutral-200 bg-white px-4 py-3 sm:px-5 dark:border-neutral-800 dark:bg-neutral-900"
    data-testid="spam-review-alerts"
  >
    <div class="min-w-0">
      <h3
        id="spam-review-alerts-title"
        class="flex flex-wrap items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100"
      >
        {{ t('admin.backoffice.abuse_alerts.review_alerts.title') }}
        <UBadge
          v-if="settings"
          :color="enabled ? 'primary' : 'neutral'"
          variant="subtle"
          size="sm"
          data-testid="spam-review-alerts-state"
        >
          {{ enabled
            ? t('admin.backoffice.abuse_alerts.review_alerts.state_on')
            : t('admin.backoffice.abuse_alerts.review_alerts.state_off') }}
        </UBadge>
      </h3>
      <p
        id="spam-review-alerts-description"
        class="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400"
      >
        {{ t('admin.backoffice.abuse_alerts.review_alerts.description') }}
      </p>
      <p
        v-if="error"
        class="mt-1 text-xs text-rose-600 dark:text-rose-400"
        role="alert"
      >
        {{ t('admin.backoffice.abuse_alerts.review_alerts.load_error') }}
      </p>
      <p
        v-else-if="settings"
        class="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-neutral-500 dark:text-neutral-400"
        data-testid="spam-review-alerts-meta"
      >
        <template v-if="settings.set_at">
          <span>
            {{ settings.set_by_name
              ? t('admin.backoffice.abuse_alerts.review_alerts.set_by', { name: settings.set_by_name })
              : t('admin.backoffice.abuse_alerts.review_alerts.set') }}
          </span>
          <BackofficeTimeAgo :value="settings.set_at" />
        </template>
        <span v-else>{{ t('admin.backoffice.abuse_alerts.review_alerts.default_off') }}</span>
      </p>
    </div>

    <USwitch
      :model-value="enabled"
      :disabled="!settings || isSaving"
      :loading="isSaving"
      aria-labelledby="spam-review-alerts-title"
      aria-describedby="spam-review-alerts-description"
      data-testid="spam-review-alerts-toggle"
      class="mt-0.5 shrink-0"
      @update:model-value="onToggle"
    />
  </section>
</template>

<script setup>
import { computed } from 'vue'
import BackofficeTimeAgo from '~/components/backoffice/BackofficeTimeAgo.vue'
// One name per line: the nested-query-import guard matches an import
// statement on a single line, and a wrapped list reads as "not imported".
import { useSpamReviewAlertSettings } from '~/composables/query/useBackoffice.js'
import { useUpdateSpamReviewAlertSettings } from '~/composables/query/useBackoffice.js'

const { t } = useI18n()

const { data: settings, error } = useSpamReviewAlertSettings()
const update = useUpdateSpamReviewAlertSettings()

const enabled = computed(() => settings.value?.enabled === true)
const isSaving = computed(() => Boolean(update.isPending?.value))

function onToggle(value) {
  const next = Boolean(value)
  update
    .mutateAsync(next)
    .then(() => {
      useAlert().success(next
        ? t('admin.backoffice.abuse_alerts.review_alerts.saved_on')
        : t('admin.backoffice.abuse_alerts.review_alerts.saved_off'))
    })
    .catch((requestError) => {
      useAlert().error(requestError?.data?.message || t('admin.backoffice.abuse_alerts.review_alerts.save_error'))
    })
}
</script>
