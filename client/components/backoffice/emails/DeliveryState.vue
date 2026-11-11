<template>
  <div class="space-y-2 text-sm" data-testid="broadcast-delivery-state">
    <p v-if="!delivery" class="text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.delivery_unknown') }}</p>
    <template v-else>
      <UAlert v-if="delivery.legacy_unpinned" color="warning" variant="subtle" :title="t('admin.backoffice.email_workbench.legacy_configuration')" :description="t('admin.backoffice.email_workbench.legacy_configuration_help')" />
      <UAlert
        v-if="delivery.broadcasts_enabled === false || delivery.held"
        color="warning"
        variant="subtle"
        :title="delivery.broadcasts_enabled === false ? t('admin.backoffice.email_workbench.broadcasts_disabled') : t('admin.backoffice.email_workbench.delivery_held')"
        :description="delivery.reason ? t(`admin.backoffice.email_workbench.hold.${delivery.reason}`, String(delivery.reason)) : t('admin.backoffice.email_workbench.hold_help')"
      />
      <p v-else class="text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.no_hold_reported') }}</p>
      <p v-if="delivery.reason === 'deliverability_paused' && delivery.deliverability_reason" class="text-xs text-neutral-600 dark:text-neutral-400">
        {{ t(`admin.backoffice.email_workbench.hold.${delivery.deliverability_reason}`, delivery.deliverability_reason) }}
      </p>
      <p v-if="delivery.next_opening_at" class="text-xs text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.email_workbench.next_window', { time: date(delivery.next_opening_at), timezone: delivery.timezone || 'UTC' }) }}
      </p>
      <p class="text-xs text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.email_workbench.scheduler_last_seen') }}
        <BackofficeTimeAgo v-if="delivery.scheduler_last_success_at" :value="delivery.scheduler_last_success_at" />
        <span v-else>{{ t('admin.backoffice.email_workbench.scheduler_unknown') }}</span>
      </p>
    </template>
  </div>
</template>

<script setup>
import { formatAbsolute } from '~/lib/backoffice/time.js'

const props = defineProps({ delivery: { type: Object, default: null } })
const { t, locale } = useI18n()
const date = value => formatAbsolute(value, { locale: locale.value, timeZone: props.delivery?.timezone || 'UTC' })
</script>
