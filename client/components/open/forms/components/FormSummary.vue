<template>
  <div class="max-w-5xl mx-auto space-y-6">
    <PageSection
      :title="t('forms.stats.summary.title')"
      :description="t('forms.stats.summary.description')"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-path"
            :loading="isFetching"
            :aria-label="t('forms.submissions.refresh')"
            @click="refresh"
          />
          <DateInput
            :form="filterForm"
            size="sm"
            name="date_range"
            wrapper-class="mb-0"
            :date-range="true"
            :disable-future-dates="true"
            class="!mb-0 min-w-0 w-full sm:w-auto"
          />
        </div>
      </template>

      <div class="space-y-6">
        <!-- The response count lives in the filter line below. The overview
             row's completion-rate and completion-time panels only ever showed
             a dash, which read as broken rather than as not measured here. -->

    <!-- Filters Bar -->
    <div class="flex items-center justify-between py-3 border-b border-neutral-200">
      <div class="flex items-center gap-3">
         <SelectInput
          v-if="showsDraftResponses(form)"
          :form="filterForm"
          name="status"
          :options="statusOptions"
          class="w-40 !mb-0"
        />
      </div>
      <div v-if="summaryData" class="text-sm text-neutral-500">
        <template v-if="summaryData?.is_limited">
          {{ t('forms.stats.summary.showing_limited', {
            processed: summaryData?.processed_submissions?.toLocaleString(),
            total: summaryData?.total_submissions?.toLocaleString(),
          }) }}
        </template>
        <template v-else>
          {{ t('forms.stats.summary.showing_all', {
            total: summaryData?.total_submissions?.toLocaleString() || 0,
          }, summaryData.total_submissions) }}
        </template>
      </div>
    </div>

    <!-- Loading State -->
    <div v-if="isLoading" class="space-y-6">
      <DashboardPanel padding="sm">
        <USkeleton class="h-32 w-full" />
      </DashboardPanel>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
        <DashboardPanel
          v-for="i in 4"
          :key="i"
          padding="sm"
        >
          <USkeleton class="h-64 w-full" />
        </DashboardPanel>
      </div>
    </div>

    <!-- Error State -->
    <UAlert
      v-else-if="isError"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="t('forms.stats.summary.load_error_title')"
      :description="t('forms.stats.summary.try_again_later')"
      :actions="[{ label: t('forms.submissions.refresh'), color: 'neutral', variant: 'outline', onClick: refresh }]"
    />

    <!-- Empty State -->
    <DashboardEmptyState
      v-else-if="!summaryData?.fields?.length"
      icon="i-heroicons-document-chart-bar"
      :title="t('forms.stats.summary.empty_title')"
      :description="t('forms.stats.summary.empty_description')"
    />

    <!-- Summary Content -->
    <div v-else class="space-y-6">
      <!-- Limitation Notice -->
      <UAlert
        v-if="summaryData?.is_limited"
        color="info"
        variant="subtle"
        icon="i-heroicons-information-circle"
      >
        <template #title>
          {{ t('forms.stats.summary.recent_notice_title', {
            count: summaryData.processed_submissions.toLocaleString(),
          }) }}
        </template>
        <template #description>
          {{ limitationDescription }}
        </template>
      </UAlert>

      <!-- Field Cards -->
      <div class="grid grid-cols-1 gap-6">
        <SummaryFieldCard
          v-for="field in summaryData.fields"
          :key="field.id"
          :field="field"
          :form="form"
          :filters="currentFilters"
          :scope="summaryScope"
        />
      </div>
    </div>
      </div>
    </PageSection>
  </div>
</template>

<script setup>
import DashboardEmptyState from "~/components/dashboard/states/DashboardEmptyState.vue"
import DashboardPanel from "~/components/dashboard/DashboardPanel.vue"
import PageSection from "~/components/dashboard/PageSection.vue"
import SummaryFieldCard from "~/components/open/forms/components/summary/SummaryFieldCard.vue"
import { useFormSummary } from "~/composables/query/forms/useFormSummary"
import { useFormSubmissions } from "~/composables/query/forms/useFormSubmissions"
import { localDateString, viewerTimeZone } from "~/lib/forms/summary-format"
import { showsDraftResponses } from "~/lib/forms/save-for-later.js"

const props = defineProps({
  form: { type: Object, required: true },
})
const { t } = useI18n()

// Default to last 6 months, in the viewer's own calendar days: an ISO string
// is the UTC day, which in Israel is still yesterday until 02:00 or 03:00.
const toDate = new Date()
const fromDate = new Date(toDate)
fromDate.setMonth(toDate.getMonth() - 6)
const timezone = viewerTimeZone()

const filterForm = useForm({
  status: 'completed',
  date_range: [localDateString(fromDate), localDateString(toDate)],
})

const statusOptions = computed(() => [
  { value: 'all', name: t('forms.stats.summary.status_all') },
  { value: 'completed', name: t('forms.stats.summary.status_completed') },
  { value: 'partial', name: t('forms.stats.summary.status_partial') },
])

// The picker reports a local timestamp; the day it names is what counts.
const pickedDay = value => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value || null)
const dateFrom = computed(() => pickedDay(filterForm.date_range?.[0]))
const dateTo = computed(() => pickedDay(filterForm.date_range?.[1]))
const status = computed(() => filterForm.status || 'completed')

const currentFilters = computed(() => ({
  status: status.value,
  date_from: dateFrom.value,
  date_to: dateTo.value,
  tz: timezone,
}))

const { summary } = useFormSummary()
const { invalidateSubmissions } = useFormSubmissions()

const { data: summaryData, isLoading, isFetching, isError } = summary(
  computed(() => props.form?.workspace_id),
  computed(() => props.form?.id),
  {
    dateFrom,
    dateTo,
    status,
    timezone: ref(timezone),
    queryOptions: {
      enabled: computed(() => import.meta.client && !!props.form),
    }
  }
)

const refresh = () => invalidateSubmissions(props.form.id)

// How much of the filtered range the cards' totals cover.
const summaryScope = computed(() => ({
  isLimited: Boolean(summaryData.value?.is_limited),
  processed: summaryData.value?.processed_submissions ?? 0,
  total: summaryData.value?.total_submissions ?? 0,
}))

const limitationDescription = computed(() => {
  const total = summaryData.value?.total_submissions?.toLocaleString()
  const hasDateFilter = dateFrom.value || dateTo.value
  
  if (hasDateFilter) {
    return t('forms.stats.summary.limited_period_description', { total })
  }
  return t('forms.stats.summary.limited_total_description', { total })
})
</script>
