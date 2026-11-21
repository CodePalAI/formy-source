<template>
  <div
    class="min-w-0 space-y-5"
    data-testid="creator-activation-results"
  >
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.creator_activation.cohort') }}
      </h4>
      <p
        class="text-2xl font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
        data-testid="activation-cohort-count"
      >
        {{ number.format(report.totals.cohort_accounts) }}
      </p>
    </div>
    <p
      v-if="report.totals.cohort_accounts === 0"
      class="text-sm text-neutral-600 dark:text-neutral-400"
      data-testid="activation-empty"
      role="status"
    >
      {{ t('admin.backoffice.creator_activation.no_accounts') }}
    </p>
    <div
      class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800"
      role="region"
      tabindex="0"
      :aria-label="t('admin.backoffice.creator_activation.totals_caption')"
      data-testid="activation-totals-scroll"
    >
      <table class="w-full min-w-[48rem] text-start text-sm">
        <caption class="sr-only">
          {{ t('admin.backoffice.creator_activation.totals_caption') }}
        </caption>
        <thead class="border-b border-neutral-200 bg-neutral-50 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
          <tr>
            <th
              scope="col"
              class="p-3 text-start font-medium"
            >
              {{ t('admin.backoffice.creator_activation.horizon') }}
            </th>
            <th
              v-for="column in columns"
              :key="column"
              scope="col"
              class="max-w-40 p-3 text-start font-medium"
            >
              {{ t(`admin.backoffice.creator_activation.${column}`) }}
            </th>
            <th
              scope="col"
              class="w-48 p-3 text-start font-medium"
            >
              {{ t('admin.backoffice.creator_activation.rate') }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
          <tr
            v-for="key in ACTIVATION_HORIZONS"
            :key="key"
            :data-testid="`activation-totals-${key}`"
          >
            <th
              scope="row"
              class="p-3 text-start align-top font-medium text-neutral-900 dark:text-neutral-100"
            >
              {{ horizonLabel(key) }}
            </th>
            <td
              v-for="column in columns"
              :key="column"
              class="p-3 align-top tabular-nums"
              :data-metric="column"
            >
              {{ number.format(report.totals[key][column]) }}
            </td>
            <td class="p-3 align-top">
              <BackofficeActivationRate
                :metrics="report.totals[key]"
                :locale="locale"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="space-y-2 text-xs leading-6 text-neutral-600 dark:text-neutral-400">
      <p>{{ t('admin.backoffice.creator_activation.maturity_note') }}</p>
      <p>{{ t('admin.backoffice.creator_activation.scope_note') }}</p>
      <p
        class="border-s-2 border-neutral-300 ps-3 dark:border-neutral-700"
        data-testid="activation-history-note"
      >
        {{ t('admin.backoffice.creator_activation.history_note') }}
      </p>
    </div>

    <div class="space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.creator_activation.breakdown_title') }}
        </h4>
        <div
          class="flex flex-wrap gap-1"
          role="group"
          :aria-label="t('admin.backoffice.creator_activation.breakdown_horizon')"
        >
          <UButton
            v-for="key in ACTIVATION_HORIZONS"
            :key="key"
            color="neutral"
            size="xs"
            :variant="horizon === key ? 'solid' : 'outline'"
            :aria-pressed="horizon === key"
            :data-testid="`activation-horizon-${key}`"
            @click="horizon = key"
          >
            {{ horizonLabel(key) }}
          </UButton>
        </div>
      </div>
      <p class="text-xs leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_activation.segments_note') }}
      </p>
      <p
        class="text-xs leading-6 text-neutral-600 dark:text-neutral-400"
        data-testid="activation-source-note"
      >
        {{ t('admin.backoffice.creator_activation.source_note') }}
      </p>
      <div
        v-if="report.segments.length"
        class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800"
        role="region"
        tabindex="0"
        :aria-label="t('admin.backoffice.creator_activation.segments_caption', { horizon: horizonLabel(horizon) })"
        data-testid="activation-segments-scroll"
      >
        <table class="w-full min-w-[80rem] text-start text-xs">
          <caption class="sr-only">
            {{ t('admin.backoffice.creator_activation.segments_caption', { horizon: horizonLabel(horizon) }) }}
          </caption>
          <thead class="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            <tr>
              <th
                v-for="column in segmentColumns"
                :key="column"
                scope="col"
                class="max-w-48 p-3 text-start font-medium"
              >
                {{ t(`admin.backoffice.creator_activation.${column}`) }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <tr
              v-for="(row, index) in visibleSegments"
              :key="index"
              class="align-top"
              data-testid="activation-segment"
            >
              <th
                scope="row"
                class="max-w-56 space-y-1 break-words p-3 text-start font-medium"
              >
                <bdi
                  dir="ltr"
                  class="text-sm text-neutral-950 dark:text-neutral-50"
                  data-testid="activation-source"
                >{{ sourceLabel(row.acquisition.source) }}</bdi>
                <p
                  class="font-normal leading-5 text-neutral-500"
                  data-testid="activation-source-basis"
                >
                  {{ dimensionLabel('source_basis', row.acquisition.source_basis) }}
                </p>
              </th>
              <td
                class="p-3"
                data-testid="activation-original-channel"
              >
                {{ t(`admin.backoffice.channels.${row.acquisition.channel}`) }}
              </td>
              <td class="max-w-48 p-3 leading-5">
                {{ dimensionLabel('landing_family', row.acquisition.landing_family) }}
              </td>
              <td class="max-w-48 space-y-1 p-3 leading-5">
                <p>{{ dimensionLabel('capture_coverage', row.acquisition.capture_coverage) }}</p>
                <p class="text-neutral-500">
                  {{ dimensionLabel('payload_source', row.acquisition.payload_source) }}
                </p>
              </td>
              <td class="p-3 tabular-nums">
                {{ number.format(row.cohort_accounts) }}
              </td>
              <td
                v-for="column in columns"
                :key="column"
                class="p-3 tabular-nums"
                :data-metric="column"
              >
                {{ number.format(row[horizon][column]) }}
              </td>
              <td class="min-w-40 p-3">
                <BackofficeActivationRate
                  :metrics="row[horizon]"
                  :locale="locale"
                />
              </td>
              <td class="min-w-44 space-y-1 p-3 leading-5">
                <p>{{ t('admin.backoffice.creator_activation.publication_gaps', { count: number.format(row[horizon].accounts_with_missing_publication_evidence) }) }}</p>
                <p>{{ t('admin.backoffice.creator_activation.completion_gaps', { count: number.format(row[horizon].accounts_with_undated_completed_responses) }) }}</p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-if="report.segments.length"
        class="flex flex-wrap items-center justify-between gap-3"
      >
        <p class="text-xs tabular-nums text-neutral-500">
          {{ t('admin.backoffice.list.showing', { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, report.segments.length), total: report.segments.length }) }}
        </p>
        <UPagination
          v-if="report.segments.length > PAGE_SIZE"
          v-model:page="page"
          :total="report.segments.length"
          :items-per-page="PAGE_SIZE"
          :sibling-count="0"
          size="xs"
          :aria-label="t('admin.backoffice.creator_activation.segment_pages')"
        />
      </div>
    </div>

    <section
      class="space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
      :aria-label="t('admin.backoffice.creator_activation.evidence_title', { horizon: horizonLabel(horizon) })"
      data-testid="activation-evidence"
    >
      <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.creator_activation.evidence_title', { horizon: horizonLabel(horizon) }) }}
      </h4>
      <p class="text-xs leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_activation.evidence_note') }}
      </p>
      <dl class="grid gap-x-6 sm:grid-cols-2">
        <div
          v-for="metric in evidenceMetrics"
          :key="metric"
          class="flex items-baseline justify-between gap-4 border-b border-neutral-100 py-2 text-xs dark:border-neutral-800"
        >
          <dt class="leading-5 text-neutral-600 dark:text-neutral-400">
            {{ t(`admin.backoffice.creator_activation.${metric}`) }}
          </dt>
          <dd
            class="shrink-0 font-medium tabular-nums"
            :data-metric="metric"
          >
            {{ number.format(report.totals[horizon][metric]) }}
          </dd>
        </div>
      </dl>
    </section>

    <BackofficeCreatorReportAudit
      :coverage="report.audit_coverage"
      :locale="locale"
    />
    <div class="space-y-2 border-t border-neutral-200 pt-4 text-xs leading-6 text-neutral-500 dark:border-neutral-800">
      <p>{{ t('admin.backoffice.creator_activation.exclusions', report.excluded_accounts) }}</p>
      <dl class="grid gap-x-6 gap-y-1 sm:grid-cols-3">
        <div
          v-for="key in ['contract', 'exclusion_policy', 'base_exclusion_policy']"
          :key="key"
          class="min-w-0"
        >
          <dt>{{ t(`admin.backoffice.creator_activation.${key}`) }}</dt>
          <dd class="break-all">
            <bdi dir="ltr">{{ report[key] }}</bdi>
          </dd>
        </div>
      </dl>
    </div>
  </div>
</template>

<script setup>
import { ACTIVATION_EVIDENCE_COUNTS, ACTIVATION_HORIZONS } from '~/lib/backoffice/creator-activation.js'
import BackofficeActivationRate from './BackofficeActivationRate.vue'
import BackofficeCreatorReportAudit from './BackofficeCreatorReportAudit.vue'

const props = defineProps({
  report: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})
const { t } = useI18n()
const PAGE_SIZE = 25
const page = ref(1)
const horizon = ref('d7')
const number = computed(() => new Intl.NumberFormat(props.locale))
const columns = ['eligible_accounts', 'immature_accounts', 'accounts_created', 'accounts_published', 'accounts_completed_response']
const segmentColumns = ['source_and_basis', 'original_channel', 'landing_family', 'capture_provenance', 'cohort', ...columns, 'rate', 'evidence_gaps']
const evidenceMetrics = ['created_forms', 'published_forms', 'completed_response_forms', ...ACTIVATION_EVIDENCE_COUNTS]
const orderedSegments = computed(() => [...props.report.segments].sort((left, right) => {
  const key = (row) => ['source', 'source_basis', 'channel', 'landing_family', 'capture_coverage', 'payload_source']
    .map((field) => row.acquisition[field]).join('|')
  return key(left).localeCompare(key(right), 'en')
}))
const visibleSegments = computed(() => orderedSegments.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
watch(() => props.report, () => { page.value = 1 })

function horizonLabel(key) {
  return t(`admin.backoffice.creator_activation.horizon_${key}`)
}

function sourceLabel(source) {
  return ['unknown', 'other_recorded'].includes(source)
    ? t(`admin.backoffice.creator_activation.source_${source}`) : source
}

function dimensionLabel(field, value) {
  return t(`admin.backoffice.creator_activation.${field}_${value}`)
}

</script>
