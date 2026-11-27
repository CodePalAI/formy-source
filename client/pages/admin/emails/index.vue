<template>
  <div class="space-y-3 sm:space-y-4" data-testid="email-workbench">
    <BackofficeEmailsSectionNav />

    <UAlert
      v-if="breaker?.paused"
      color="warning"
      variant="subtle"
      icon="i-heroicons-pause-circle"
      :title="t('admin.backoffice.emails.breaker_paused_title')"
      :description="`${breakerReason} ${t('admin.backoffice.emails.breaker_still_sending', { categories: protectedCategories })}`"
      data-testid="email-breaker-paused"
    />

    <div class="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_15rem] xl:gap-5">
      <BackofficeEmailsOperationsRail
        class="xl:col-start-2 xl:row-start-1"
        :presets="broadcastOptions?.presets || []"
        :presets-loading="optionsLoading"
        :presets-error="optionsError"
        :summary="campaignSummary"
        :summary-loading="campaignsLoading"
        :summary-error="campaignsError"
        @retry-options="refetchOptions"
        @retry-summary="refetchCampaigns"
      />

      <div class="min-w-0 space-y-3 sm:space-y-4 xl:col-start-1 xl:row-start-1">
        <section class="space-y-2" :aria-label="t('admin.backoffice.email_workbench.delivery_health')">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                <button type="button" class="flex min-h-11 items-center gap-2 underline-offset-4 hover:underline sm:hidden" :aria-expanded="healthExpanded" aria-controls="email-delivery-metrics" data-testid="emails-toggle-health" @click="healthExpanded = !healthExpanded">
                  {{ t('admin.backoffice.email_workbench.delivery_health') }}
                  <UIcon :name="healthExpanded ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'" class="size-4" aria-hidden="true" />
                </button>
                <span class="hidden sm:inline">{{ t('admin.backoffice.email_workbench.delivery_health') }}</span>
              </h2>
              <p class="text-xs text-neutral-600 dark:text-neutral-400" data-testid="email-summary-scope">
                {{ t('admin.backoffice.email_workbench.summary_scope', { category: filters.category === 'all' ? t('admin.backoffice.emails.category_all') : categoryLabel(filters.category) }) }}
              </p>
            </div>
            <USelect v-model="filters.days" :items="windowOptions" :aria-label="t('admin.backoffice.emails.window_label')" class="w-28 shrink-0" data-testid="emails-window" />
          </div>
          <UAlert v-if="summaryError" color="error" variant="subtle" :title="t('admin.backoffice.email_workbench.summary_error')" data-testid="email-summary-error">
            <template #actions>
              <UButton size="sm" color="neutral" variant="outline" @click="refetchSummary()">{{ t('admin.backoffice.list.retry') }}</UButton>
            </template>
          </UAlert>
          <div v-else id="email-delivery-metrics" :class="{ 'hidden sm:block': !healthExpanded }">
            <div class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 sm:grid-cols-4 dark:border-neutral-800" data-testid="email-health-strip">
              <div v-for="metric in metrics" :key="metric.key" class="border-e border-b border-neutral-200 px-3 py-2 last:border-e-0 sm:border-b-0 dark:border-neutral-800">
                <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ metric.label }}</p>
                <USkeleton v-if="isSummaryLoading" class="mt-1 h-7 w-16" />
                <p v-else class="mt-0.5 text-xl font-semibold leading-tight" :class="metric.color">{{ metric.value }}</p>
                <p v-if="!isSummaryLoading" class="mt-1 text-xs text-neutral-600 dark:text-neutral-400">{{ metric.hint }}</p>
              </div>
            </div>
            <details v-if="summary" class="text-xs text-neutral-600 dark:text-neutral-400">
              <summary class="min-h-11 cursor-pointer py-3 underline-offset-4 hover:underline">{{ t('admin.backoffice.email_workbench.rate_methodology') }}</summary>
              <p class="max-w-3xl pb-2 leading-relaxed">{{ t('admin.backoffice.email_workbench.rate_basis') }}</p>
            </details>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            <span class="text-neutral-600 dark:text-neutral-400" data-testid="email-system-state">
              {{ breakerError ? t('admin.backoffice.email_workbench.sending_unknown') : !breaker ? t('admin.backoffice.email_workbench.checking_sending') : breaker.paused ? t('admin.backoffice.email_workbench.sending_paused') : t('admin.backoffice.email_workbench.sending_available') }}
            </span>
            <UButton
              size="xs"
              color="neutral"
              variant="link"
              class="min-h-11 p-0 sm:min-h-8"
              :disabled="!breaker || Boolean(breakerError) || breakerFetching"
              data-testid="email-sending-controls"
              @click="openSendingControl"
            >{{ t('admin.backoffice.email_workbench.sending_controls') }}</UButton>
          </div>
        </section>

        <div v-if="filters.user_id" class="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 dark:border-blue-900 dark:bg-blue-950/40" data-testid="email-user-scope">
          <p class="min-w-0 flex-1 text-sm text-blue-900 dark:text-blue-200">
            {{ t('admin.backoffice.user_journey.scoped_to_user', { name: journey?.user?.name || journey?.user?.email || filters.user_id }) }}
          </p>
          <UButton size="sm" color="neutral" variant="outline" icon="i-heroicons-map" @click="filters.view = 'journey'">{{ t('admin.backoffice.user_journey.open') }}</UButton>
          <UButton size="sm" color="neutral" variant="ghost" icon="i-heroicons-x-mark" :aria-label="t('admin.backoffice.user_journey.clear_scope')" @click="clearUserFilter" />
        </div>

        <BackofficeListShell
          :title="t('admin.backoffice.emails.nav_log')"
          :description="t('admin.backoffice.emails.description')"
          :data="data"
          :is-loading="isLoading"
          :is-fetching="isFetching"
          :is-filtered="isFiltered"
          :per-page="filters.per_page"
          :error="error"
          :auto-refresh="autoRefresh"
          :toggleable-columns="toggleableColumns"
          :is-column-visible="isVisible"
          :hidden-count="hiddenCount"
          :density="density"
          :exportable="true"
          :is-exporting="exporter.isExporting.value"
          :export-progress="exporter.progress.value"
          :show-clear-filters="false"
          compact-mobile
          @update:page="filters.page = $event"
          @update:per-page="filters.per_page = $event"
          @update:auto-refresh="autoRefresh = $event"
          @update:density="setDensity"
          @toggle-column="toggle"
          @show-all-columns="showAll"
          @export="exportLog"
          @refresh="refresh"
          @clear-filters="reset"
        >
          <template #summary>
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400">
              <span v-if="isReviewing" data-testid="email-review-held">{{ t('admin.backoffice.email_workbench.review_held') }}</span>
              <span v-else-if="dataUpdatedAt">{{ t('admin.backoffice.email_workbench.log_read_at') }} <BackofficeTimeAgo :value="new Date(dataUpdatedAt).toISOString()" /></span>
              <UButton size="xs" color="neutral" variant="link" class="ms-auto min-h-11 p-0 sm:min-h-8" icon="i-heroicons-link" data-testid="email-copy-view" @click="copyView">{{ t('admin.backoffice.email_workbench.copy_view') }}</UButton>
              <UButton v-if="exporter.isExporting.value" size="xs" color="neutral" variant="outline" @click="exporter.cancel">{{ t('admin.backoffice.email_workbench.cancel_export') }}</UButton>
            </div>
          </template>
          <template #filters>
            <div class="grid w-full min-w-0 grid-cols-4 gap-2 lg:grid-cols-[minmax(0,1fr)_8.5rem_8.5rem_auto]">
              <UInput
                v-model="filters.q"
                :dir="fieldDir(filters.q)"
                icon="i-heroicons-magnifying-glass"
                :placeholder="t('admin.backoffice.emails.search_placeholder')"
                :aria-label="t('admin.backoffice.emails.search_placeholder')"
                class="col-span-3 min-w-0 w-full lg:col-span-1 lg:col-start-1 lg:row-start-1"
                data-testid="emails-search"
              />
              <UButton class="col-start-4 row-start-1 justify-center" color="neutral" variant="outline" icon="i-heroicons-adjustments-horizontal" :aria-label="t('admin.backoffice.email_workbench.more_filters')" :aria-expanded="advanced" aria-controls="email-advanced-filters" data-testid="emails-more-filters" @click="advanced = !advanced" />
              <USelect v-model="filters.status" :items="statusOptions" :aria-label="t('admin.backoffice.emails.col_status')" class="col-span-2 min-w-0 w-full lg:col-span-1 lg:col-start-2 lg:row-start-1" data-testid="emails-status" />
              <USelect v-model="filters.category" :items="categoryOptions" :aria-label="t('admin.backoffice.emails.col_category')" class="col-span-2 min-w-0 w-full lg:col-span-1 lg:col-start-3 lg:row-start-1" data-testid="emails-category" />
            </div>
            <div v-if="advanced" id="email-advanced-filters" class="grid w-full gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 sm:grid-cols-2 dark:border-neutral-800 dark:bg-neutral-900">
              <UFormField :label="t('admin.backoffice.emails.field_template')">
                <UInput v-model="filters.template_key" class="w-full" dir="ltr" data-testid="emails-template-filter" />
              </UFormField>
              <UFormField :label="t('admin.backoffice.list.sort_label')">
                <USelect v-model="filters.sort" :items="sortOptions" class="w-full" data-testid="emails-sort" />
              </UFormField>
              <div class="flex flex-wrap gap-2 sm:col-span-2">
                <UButton v-for="segment in segments" :key="segment.id" size="sm" color="neutral" :variant="segmentActive(segment) ? 'soft' : 'outline'" :aria-pressed="segmentActive(segment)" @click="applySegment(segment)">{{ segment.label }}</UButton>
              </div>
            </div>
          </template>
          <template #toolbar>
            <div v-if="activeChips.length" class="flex flex-wrap gap-1.5" data-testid="email-active-filters">
              <UButton v-for="chip in activeChips" :key="chip.key" size="sm" color="neutral" variant="soft" trailing-icon="i-heroicons-x-mark" class="max-w-full" :aria-label="t('admin.backoffice.email_workbench.remove_filter', { label: chip.label })" @click="filters[chip.key] = defaultFilters[chip.key]">
                <span class="truncate">{{ chip.label }}</span>
              </UButton>
              <UButton size="sm" color="neutral" variant="ghost" @click="reset">{{ t('admin.backoffice.list.clear_filters') }}</UButton>
            </div>
          </template>
          <template #table="{ rows }">
            <UTable
              v-model:column-visibility="columnVisibility"
              :data="rows"
              :columns="columns"
              :meta="tableMeta"
              :ui="{ th: 'px-2 sm:px-3', td: 'px-2 sm:px-3' }"
              data-testid="emails-table"
              @select="openMessage"
            >
              <template #recipient-cell="{ row }">
                <div class="flex w-44 min-w-0 flex-col gap-1 sm:w-auto sm:min-w-40 sm:max-w-72">
                  <span class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100" :title="row.original.to_email" dir="ltr">{{ row.original.to_email }}</span>
                  <span v-if="!columnVisibility.subject" class="truncate text-xs text-neutral-700 dark:text-neutral-200" :title="row.original.subject">{{ row.original.subject || '—' }}</span>
                  <NuxtLink v-if="row.original.user" :to="`/admin/lookup?user=${encodeURIComponent(row.original.user.id)}`" class="truncate text-xs text-neutral-600 underline-offset-4 hover:underline dark:text-neutral-400" @click.stop>{{ row.original.user.name }}</NuxtLink>
                </div>
              </template>
              <template #subject-cell="{ row }">
                <div class="min-w-48 max-w-80 space-y-1">
                  <p class="truncate text-sm text-neutral-900 dark:text-neutral-100" :title="row.original.subject">{{ row.original.subject || '—' }}</p>
                  <p class="truncate text-xs text-neutral-600 dark:text-neutral-400">{{ templateLabel(row.original.template_key) }}</p>
                </div>
              </template>
              <template #status-cell="{ row }">
                <div class="max-w-32 space-y-1 sm:max-w-48">
                  <UBadge :color="emailStatusColor(row.original.status)" :icon="emailStatusIcon(row.original.status)" variant="subtle" size="sm" class="text-xs font-medium normal-case tracking-normal">{{ statusLabel(row.original.status) }}</UBadge>
                  <p v-if="row.original.error" class="truncate text-xs text-red-700 dark:text-red-300" :title="row.original.error">{{ row.original.error }}</p>
                </div>
              </template>
              <template #engagement-cell="{ row }">
                <span class="whitespace-nowrap text-xs text-neutral-600 dark:text-neutral-400" :title="t('admin.backoffice.email_workbench.engagement_caveat')">
                  {{ t('admin.backoffice.email_workbench.engagement_counts', { opens: count(row.original.open_count), clicks: count(row.original.click_count) }) }}
                </span>
              </template>
              <template #created_at-cell="{ row }"><BackofficeTimeAgo :value="row.original.created_at" /></template>
              <template #category-cell="{ row }"><span class="text-xs">{{ categoryLabel(row.original.category) }}</span></template>
            </UTable>
          </template>
        </BackofficeListShell>

        <details v-if="!summaryError && templateHealth.length" class="rounded-lg border border-neutral-200 dark:border-neutral-800" data-testid="email-template-diagnostics">
          <summary class="cursor-pointer px-3 py-2 text-sm font-medium text-neutral-800 dark:text-neutral-100">{{ t('admin.backoffice.emails.by_template') }}</summary>
          <p class="px-3 pb-2 text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.template_scope') }}</p>
          <div class="max-h-64 overflow-y-auto border-t border-neutral-200 dark:border-neutral-800">
            <button v-for="row in templateHealth" :key="row.template_key" type="button" class="flex min-h-11 w-full items-center gap-3 border-b border-neutral-100 px-3 py-2 text-start last:border-b-0 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800" :aria-pressed="filters.template_key === row.template_key" @click="filterByTemplate(row.template_key)">
              <span class="min-w-0 flex-1 truncate text-sm">{{ row.label }}</span>
              <span class="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">{{ count(row.total) }}</span>
              <span class="shrink-0 text-xs">{{ row.deliveredRate }}</span>
              <UBadge v-if="row.problems" color="error" variant="subtle">{{ count(row.problems) }}</UBadge>
            </button>
          </div>
        </details>
      </div>
    </div>

    <BackofficeEmailsMessageInspector v-model="openUuid" :rows="data?.data || []" :return-focus="restoreMessageFocus" />
    <USlideover v-model:open="isJourneyOpen" :side="isRtl ? 'left' : 'right'" :title="t('admin.backoffice.user_journey.title', { name: journey?.user?.name || journey?.user?.email || '' })" :ui="{ content: 'email-inspector max-w-2xl' }">
      <template #body>
        <BackofficeEmailsUserJourney :journey="journey" :is-loading="isJourneyLoading" :error="journeyError" @open-message="openJourneyMessage" />
      </template>
    </USlideover>

    <UModal v-model:open="sendingControlOpen" :title="t(`admin.backoffice.email_workbench.${sendingAction}_title`)" :description="t(`admin.backoffice.email_workbench.${sendingAction}_help`)" :dismissible="!sendingPending" :ui="{ content: 'email-send-review' }">
      <template #body>
        <UFormField v-if="sendingAction === 'pause'" :label="t('admin.backoffice.email_workbench.pause_reason')" :help="t('admin.backoffice.email_workbench.pause_reason_help')" required>
          <UTextarea v-model="pauseReason" :dir="fieldDir(pauseReason)" class="w-full" :rows="3" :disabled="sendingPending" data-testid="email-pause-reason" />
        </UFormField>
        <p v-else class="text-sm">{{ breakerReason }}</p>
        <p class="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.emails.breaker_still_sending', { categories: protectedCategories }) }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="outline" :disabled="sendingPending" @click="sendingControlOpen = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
          <UButton :color="sendingAction === 'pause' ? 'warning' : 'primary'" :loading="sendingPending" :disabled="Boolean(breakerError) || breakerFetching || (sendingAction === 'pause' && !pauseReason.trim())" data-testid="email-confirm-sending-control" @click="changeSending">
            {{ t(`admin.backoffice.email_workbench.${sendingAction}_confirm`) }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { useClipboard, useWindowSize } from '@vueuse/core'
import { useQueryClient } from '@tanstack/vue-query'
import { backofficeApi } from '~/api/backoffice'
import { useBackofficeExport } from '~/composables/useBackofficeExport.js'
import { useBackofficeTablePrefs } from '~/composables/useBackofficeTablePrefs.js'
import { readEmailLedger } from '~/lib/backoffice/email-workbench.js'
import { fieldDir } from '~/lib/bidi.js'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import {
  useBackofficeEmails, useBackofficeEmailSummary, useBackofficeEmailDeliverability,
  useBackofficeEmailDeliverabilityMutations, useBackofficeUserEmailJourney,
  useBackofficeEmailBroadcastOptions, useBackofficeEmailBroadcastsSummary,
} from '~/composables/query/useBackoffice.js'
import { emailCount, emailNeedsAttention, emailRate, emailStatusColor, emailStatusIcon, emailTemplateLabel } from '~/lib/backoffice/emails.js'

definePageMeta({ middleware: 'admin', layout: 'dashboard' })

const { t, locale } = useI18n()
const { isRtl } = useAppDirection()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const queryClient = useQueryClient()
const { copy } = useClipboard({ legacy: true })
const { width } = useWindowSize()
const defaultFilters = { q: '', status: 'all', category: 'all', template_key: '', user_id: '', view: '', sort: 'newest', days: 30, page: 1, per_page: 25 }
const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters, { controlKeys: ['page', 'per_page', 'view', 'sort', 'days'] })
const openUuid = ref(typeof route.query.message === 'string' ? route.query.message : '')
watch(() => route.query.message, value => { openUuid.value = typeof value === 'string' ? value : '' })
watch(openUuid, value => {
  if (value || !route.query.message) return
  const query = { ...route.query }
  delete query.message
  router.replace({ query }).catch(error => {
    console.error('Unable to synchronize the inspected email with the URL.', error)
    alert.error(t('admin.backoffice.email_workbench.url_sync_failed'))
  })
})
const isReviewing = computed(() => Boolean(openUuid.value || filters.view === 'journey'))
const advanced = ref(false)
const healthExpanded = ref(false)
const autoRefresh = ref(false)
const live = computed(() => autoRefresh.value && !isReviewing.value)
const { data, isLoading, isFetching, isPlaceholderData, dataUpdatedAt, error, refetch } = useBackofficeEmails(params, {
  refetchInterval: computed(() => live.value ? 30000 : false),
  refetchOnWindowFocus: live,
  refetchOnReconnect: live,
  refetchIntervalInBackground: false,
})
watch(isReviewing, reviewing => {
  if (reviewing) queryClient.cancelQueries({ queryKey: ['backoffice', 'emails'] })
})
const { data: summary, isLoading: isSummaryLoading, error: summaryError, refetch: refetchSummary } = useBackofficeEmailSummary(
  computed(() => ({ days: filters.days, category: filters.category })),
  { refetchInterval: computed(() => autoRefresh.value ? 30000 : false) },
)
const { data: breaker, error: breakerError, isFetching: breakerFetching, refetch: refetchBreaker } = useBackofficeEmailDeliverability()
const deliverability = useBackofficeEmailDeliverabilityMutations()
const { data: broadcastOptions, isLoading: optionsLoading, error: optionsError, refetch: refetchOptions } = useBackofficeEmailBroadcastOptions()
const { data: campaignSummary, isLoading: campaignsLoading, error: campaignsError, refetch: refetchCampaigns } = useBackofficeEmailBroadcastsSummary({ refetchInterval: 30000 })
const { data: journey, isLoading: isJourneyLoading, error: journeyError } = useBackofficeUserEmailJourney(computed(() => filters.user_id || ''))
const isJourneyOpen = computed({
  get: () => Boolean(filters.user_id) && filters.view === 'journey',
  set: value => { filters.view = value ? 'journey' : '' },
})
const count = value => emailCount(value, locale.value)
const templateLabel = emailTemplateLabel
const statusLabel = status => t(`admin.backoffice.emails.status_${status}`, String(status || '—'))
const categoryLabel = category => t(`admin.backoffice.emails.category_${category}`, String(category || '—'))
const absoluteTime = value => formatAbsolute(value, { locale: locale.value })
const metrics = computed(() => [
  { key: 'delivered', label: t('admin.backoffice.emails.rate_delivered'), value: emailRate(summary.value?.rates?.delivered, locale.value), hint: t('admin.backoffice.email_workbench.rate_denominator', { count: count(summary.value?.attempted) }) },
  { key: 'bounced', label: t('admin.backoffice.emails.rate_bounced'), value: emailRate(summary.value?.rates?.bounced, locale.value), hint: t('admin.backoffice.emails.messages_count', { count: count(summary.value?.counts?.bounced) }) },
  { key: 'complained', label: t('admin.backoffice.emails.rate_complained'), value: emailRate(summary.value?.rates?.complained, locale.value), hint: t('admin.backoffice.emails.messages_count', { count: count(summary.value?.counts?.complained) }) },
  { key: 'opened', label: t('admin.backoffice.emails.rate_opened'), value: emailRate(summary.value?.engagement?.open_rate, locale.value), hint: t('admin.backoffice.emails.of_delivered', { count: count(summary.value?.engagement?.delivered) }) },
].map(metric => ({
  ...metric,
  color: ['bounced', 'complained'].includes(metric.key) && summary.value?.counts?.[metric.key] > 0
    ? 'text-red-700 dark:text-red-300' : 'text-neutral-900 dark:text-neutral-100',
})))
const windowOptions = computed(() => [1, 7, 30, 90, 365].map(value => ({ label: t(`admin.backoffice.emails.window_${value}`), value })))
const categoryOptions = computed(() => ['all', 'transactional', 'lifecycle', 'marketing', 'operational'].map(value => ({ label: value === 'all' ? t('admin.backoffice.emails.category_all') : categoryLabel(value), value })))
const statusOptions = computed(() => ['all', 'attention', 'queued', 'sent', 'delivered', 'bounced', 'complained', 'failed', 'suppressed', 'shadow', 'cancelled'].map(value => ({ label: statusLabel(value), value })))
const sortOptions = computed(() => [
  { label: t('admin.backoffice.list.sort_newest'), value: 'newest' },
  { label: t('admin.backoffice.list.sort_oldest'), value: 'oldest' },
  ...['severity', 'most_opened', 'recipient'].map(value => ({ label: t(`admin.backoffice.emails.sort_${value}`), value })),
])
const segments = computed(() => [
  { id: 'problems', label: t('admin.backoffice.emails.segment_problems'), patch: { status: 'attention', sort: 'severity' } },
  { id: 'marketing', label: t('admin.backoffice.emails.segment_marketing'), patch: { category: 'marketing' } },
  { id: 'suppressed', label: t('admin.backoffice.emails.segment_suppressed'), patch: { status: 'suppressed' } },
])
const segmentActive = segment => Object.entries(segment.patch).every(([key, value]) => String(filters[key]) === String(value))
function applySegment(segment) {
  const active = segmentActive(segment)
  for (const [key, value] of Object.entries(segment.patch)) filters[key] = active ? defaultFilters[key] : value
}
const activeChips = computed(() => [
  { key: 'q', label: filters.q },
  { key: 'status', label: statusLabel(filters.status) },
  { key: 'category', label: categoryLabel(filters.category) },
  { key: 'template_key', label: filters.template_key },
].filter(chip => filters[chip.key] !== defaultFilters[chip.key]))
const columns = computed(() => [
  { accessorKey: 'recipient', header: t('admin.backoffice.emails.col_recipient'), alwaysVisible: true },
  { accessorKey: 'subject', header: t('admin.backoffice.emails.col_subject'), defaultHiddenBelow: 768 },
  { accessorKey: 'status', header: t('admin.backoffice.emails.col_status'), alwaysVisible: true },
  { accessorKey: 'engagement', header: t('admin.backoffice.emails.col_engagement'), defaultHidden: true },
  { accessorKey: 'created_at', header: t('admin.backoffice.email_workbench.created_at'), defaultHiddenBelow: 768 },
  { accessorKey: 'category', header: t('admin.backoffice.emails.col_category'), defaultHidden: true },
])
const { columnVisibility, toggleableColumns, hiddenCount, density, isVisible, toggle, showAll, setDensity, load } = useBackofficeTablePrefs('emails', columns, { defaultDensity: 'compact', viewportWidth: width })
onMounted(load)
const tableMeta = computed(() => ({ class: { tr: row => isPlaceholderData.value ? 'pointer-events-none opacity-60' : emailNeedsAttention(row?.original?.status) ? 'cursor-pointer bg-red-50/60 dark:bg-red-950/20' : 'cursor-pointer' } }))
let messageOpener = null
function openMessage(row, event) {
  if (isPlaceholderData.value || !row?.original?.uuid) return
  messageOpener = event?.currentTarget || document.activeElement
  openUuid.value = row.original.uuid
}
function restoreMessageFocus() { if (messageOpener?.isConnected) messageOpener.focus() }
function openJourneyMessage(uuid) { filters.view = ''; openUuid.value = uuid }
function clearUserFilter() { filters.user_id = ''; filters.view = '' }
function filterByTemplate(key) { filters.template_key = filters.template_key === key ? '' : key }
const templateHealth = computed(() => (summary.value?.top_templates || []).map(row => ({
  ...row, label: templateLabel(row.template_key),
  deliveredRate: emailRate(row.total ? row.delivered / row.total * 100 : null, locale.value),
  problems: (row.bounced || 0) + (row.complained || 0) + (row.failed || 0),
})))
function refresh() { refetch(); refetchSummary(); refetchBreaker(); refetchCampaigns() }
function copyView() {
  const url = new URL(window.location.href)
  url.searchParams.delete('message')
  for (const [key, value] of Object.entries(filters)) {
    if (value === defaultFilters[key]) url.searchParams.delete(key)
    else url.searchParams.set(key, String(value))
  }
  return copy(url.href).then(() => alert.success(t('admin.backoffice.email_workbench.copied')))
    .catch(() => alert.error(t('admin.backoffice.email_workbench.copy_failed')))
}
const exporter = useBackofficeExport({
  fetchPage: params => backofficeApi.emails(params).then(readEmailLedger),
  filename: 'formy-email-log',
  columns: () => [
    { label: t('admin.backoffice.emails.col_recipient'), value: row => row.to_email },
    { label: t('admin.backoffice.emails.col_subject'), value: row => row.subject },
    { label: t('admin.backoffice.emails.col_status'), value: row => statusLabel(row.status) },
    { label: t('admin.backoffice.emails.col_category'), value: row => categoryLabel(row.category) },
    { label: t('admin.backoffice.emails.field_template'), value: row => row.template_key },
    { label: t('admin.backoffice.emails.field_provider_id'), value: row => row.provider_message_id },
    { label: t('admin.backoffice.emails.field_sent_at'), value: row => row.sent_at },
    { label: t('admin.backoffice.emails.field_delivered_at'), value: row => row.delivered_at },
  ],
  onWarn: count => alert.warning(t('admin.backoffice.email_workbench.export_capped', { count })),
})
function exportLog() {
  return exporter.run({ ...filters }).catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_workbench.export_failed')))
}
onBeforeUnmount(exporter.cancel)
const breakerReason = computed(() => {
  const state = breaker.value?.state
  if (!state) return ''
  const reason = t(`admin.backoffice.emails.breaker_reason_${state.reason}`, String(state.reason || ''))
  return state.paused_at ? `${reason} · ${absoluteTime(state.paused_at)}` : reason
})
const protectedCategories = computed(() => (breaker.value?.protected_categories || []).map(categoryLabel).join(', '))
const sendingControlOpen = ref(false)
const sendingAction = ref('pause')
const pauseReason = ref('')
const sendingPending = computed(() => deliverability.pause.isPending.value || deliverability.resume.isPending.value)
function openSendingControl() {
  if (!breaker.value || breakerError.value || breakerFetching.value) return
  sendingAction.value = breaker.value.paused ? 'resume' : 'pause'
  pauseReason.value = ''
  sendingControlOpen.value = true
}
function changeSending() {
  if (sendingPending.value || breakerError.value || breakerFetching.value) return
  if (sendingAction.value === 'pause' && !pauseReason.value.trim()) return
  const request = sendingAction.value === 'pause' ? deliverability.pause.mutateAsync({ reason: pauseReason.value.trim() }) : deliverability.resume.mutateAsync()
  return request.then(() => {
    sendingControlOpen.value = false
    alert.success(t(`admin.backoffice.email_workbench.${sendingAction.value}_done`))
  }).catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_workbench.sending_change_failed')))
}
useHead({ title: () => t('admin.backoffice.nav.emails') })
</script>
