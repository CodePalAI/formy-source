<template>
  <section class="space-y-4 border-y border-neutral-200 py-5 dark:border-neutral-800" data-testid="broadcast-recipients">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-sm font-semibold">{{ t('admin.backoffice.email_broadcasts.section_recipients') }}</h3>
      <div class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" size="sm" class="min-h-11" icon="i-heroicons-arrow-path" :loading="isFetching" data-testid="broadcast-recipients-refresh" @click="refetch()">{{ t('admin.backoffice.list.refresh') }}</UButton>
        <UButton color="neutral" variant="outline" size="sm" class="min-h-11" icon="i-heroicons-arrow-down-tray" :loading="exporter.isExporting.value" :disabled="Boolean(error) || isLoading" data-testid="broadcast-recipients-export" @click="exportRecipients">{{ t('admin.backoffice.email_workbench.export_outcomes') }}</UButton>
        <UButton v-if="exporter.isExporting.value" color="neutral" variant="ghost" class="min-h-11" @click="exporter.cancel">{{ t('admin.backoffice.email_workbench.cancel_export') }}</UButton>
      </div>
    </div>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
      <UInput v-model="search" :dir="fieldDir(search)" class="w-full" icon="i-heroicons-magnifying-glass" :placeholder="t('admin.backoffice.email_workbench.search_recipient')" :aria-label="t('admin.backoffice.email_workbench.search_recipient')" data-testid="broadcast-recipient-search" />
      <USelect v-model="status" class="w-full" :items="statusItems" :aria-label="t('admin.backoffice.email_broadcasts.recipient_filter')" data-testid="broadcast-recipient-status" />
    </div>
    <div v-if="error" role="alert" class="space-y-2 text-sm text-red-700 dark:text-red-300" data-testid="broadcast-recipients-error">
      <p>{{ t('admin.backoffice.email_workbench.recipients_error') }}</p>
      <UButton color="neutral" variant="outline" class="min-h-11" :loading="isFetching" @click="refetch()">{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <USkeleton v-else-if="isLoading" class="h-32 w-full" />
    <p v-else-if="!rows.length" class="py-4 text-sm text-neutral-600 dark:text-neutral-400" data-testid="broadcast-recipients-empty">{{ t('admin.backoffice.email_broadcasts.recipients_empty') }}</p>
    <ul v-else class="divide-y divide-neutral-100 dark:divide-neutral-800">
      <li v-for="recipient in rows" :key="recipient.id" class="flex flex-wrap items-start gap-3 py-3">
        <div class="min-w-0 flex-1 basis-48">
          <p class="break-words text-sm font-medium">{{ recipient.name || t('admin.backoffice.email_workbench.unnamed_account') }}</p>
          <p class="break-all text-xs text-neutral-600 dark:text-neutral-400" dir="ltr">{{ recipient.email }}</p>
          <p v-if="recipient.skip_reason" class="mt-1 text-xs text-neutral-600 dark:text-neutral-400">{{ reasonLabel(recipient.skip_reason) }}</p>
          <p v-if="recipient.error" class="mt-1 break-words text-xs text-red-700 dark:text-red-300">{{ reasonLabel(recipient.error) }}</p>
          <p v-if="recipient.delivered_at" class="mt-1 text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.emails.field_delivered_at') }} <BackofficeTimeAgo :value="recipient.delivered_at" /></p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UBadge :color="emailRecipientStatusColor(recipient.status)" variant="subtle">{{ t(`admin.backoffice.email_broadcasts.recipient_status.${recipient.status}`, recipient.status) }}</UBadge>
          <UBadge v-if="recipient.delivery_status" :color="emailStatusColor(recipient.delivery_status)" variant="outline">{{ t(`admin.backoffice.emails.status_${recipient.delivery_status}`, recipient.delivery_status) }}</UBadge>
          <UIcon v-if="recipient.opened" name="i-heroicons-envelope-open" class="size-4 text-green-700 dark:text-green-300" :title="t('admin.backoffice.email_broadcasts.opened')" />
          <UIcon v-if="recipient.clicked" name="i-heroicons-cursor-arrow-rays" class="size-4 text-sky-700 dark:text-sky-300" :title="t('admin.backoffice.email_broadcasts.clicked')" />
          <UButton v-if="recipient.message_uuid" :to="{ path: '/admin/emails', query: { message: recipient.message_uuid } }" target="_blank" rel="noopener" color="neutral" variant="outline" size="sm" class="min-h-11" icon="i-heroicons-arrow-top-right-on-square" :aria-label="t('admin.backoffice.email_workbench.inspect_recipient_message', { email: recipient.email })">{{ t('admin.backoffice.email_workbench.inspect_message') }}</UButton>
        </div>
      </li>
    </ul>
    <div v-if="!error && data" class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.inspection_results', { count: number(data.total) }) }}</p>
      <UPagination v-if="data.last_page > 1" v-model:page="page" :total="data.total" :items-per-page="PAGE_SIZE" :sibling-count="0" data-testid="broadcast-recipients-pagination" />
    </div>
  </section>
</template>

<script setup>
import { refDebounced } from '@vueuse/core'
import { backofficeApi } from '~/api/backoffice.js'
import { useBackofficeEmailBroadcastRecipients } from '~/composables/query/useBackoffice.js'
import { useBackofficeExport } from '~/composables/useBackofficeExport.js'
import { emailRecipientExportPage } from '~/lib/backoffice/email-campaign.js'
import { fieldDir } from '~/lib/bidi.js'
import { emailBroadcastReasonLabel, emailCount, emailRecipientStatusColor, emailStatusColor } from '~/lib/backoffice/emails.js'

const props = defineProps({ uuid: { type: String, required: true } })
const { t, te, locale } = useI18n()
const alert = useAlert()
const PAGE_SIZE = 25
const search = ref('')
const debouncedSearch = refDebounced(search, 300)
const status = ref('all')
const page = ref(1)
watch([() => props.uuid, status, debouncedSearch], () => { page.value = 1 }, { flush: 'sync' })
const { data, error, isLoading, isFetching, refetch } = useBackofficeEmailBroadcastRecipients(
  computed(() => props.uuid),
  computed(() => ({ q: debouncedSearch.value.trim(), status: status.value, page: page.value, per_page: PAGE_SIZE })),
  { refetchInterval: 15000 },
)
const rows = computed(() => data.value?.data || [])
const statusItems = computed(() => ['all', 'pending', 'claimed', 'sent', 'skipped', 'failed', 'uncertain'].map(value => ({
  value,
  label: value === 'all' ? t('admin.backoffice.email_broadcasts.status_all') : t(`admin.backoffice.email_broadcasts.recipient_status.${value}`),
})))
const number = value => emailCount(value, locale.value)
const reasonLabel = reason => emailBroadcastReasonLabel(reason, t, te)
const exporter = useBackofficeExport({
  fetchPage: ({ campaignUuid, ...params }) => backofficeApi.emailBroadcastRecipients(campaignUuid, params).then(emailRecipientExportPage),
  filename: 'email-campaign-recipients',
  columns: () => [
    { label: t('admin.backoffice.emails.col_recipient'), value: row => row.email },
    { label: t('admin.backoffice.email_broadcasts.field_name'), value: row => row.name },
    { label: t('admin.backoffice.emails.col_status'), value: row => row.status },
    { label: t('admin.backoffice.email_workbench.delivery_outcome'), value: row => row.delivery_status },
    { label: t('admin.backoffice.email_workbench.exclusion_reasons'), value: row => row.skip_reason },
    { label: t('admin.backoffice.emails.field_sent_at'), value: row => row.sent_at },
    { label: t('admin.backoffice.emails.field_delivered_at'), value: row => row.delivered_at },
    { label: t('admin.backoffice.email_workbench.message_id'), value: row => row.message_uuid },
    { label: t('admin.backoffice.email_workbench.error_detail'), value: row => row.error },
  ],
  onWarn: count => alert.warning(t('admin.backoffice.email_workbench.export_capped', { count })),
})
onBeforeUnmount(exporter.cancel)
function exportRecipients() {
  return exporter.run({ campaignUuid: props.uuid, q: search.value.trim(), status: status.value })
    .catch(() => alert.error(t('admin.backoffice.email_workbench.export_failed')))
}
</script>
