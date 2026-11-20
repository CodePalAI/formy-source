<template>
  <div
    class="min-w-0 space-y-5"
    data-testid="creator-return-results"
  >
    <div class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 sm:grid-cols-3 xl:grid-cols-4 dark:border-neutral-800">
      <dl
        v-for="key in CREATOR_RETURN_COUNTS"
        :key="key"
        class="border-b border-s border-neutral-100 p-3 dark:border-neutral-800"
      >
        <dt class="text-xs leading-5 text-neutral-500">
          {{ t(`admin.backoffice.creator_return.${key}`) }}
        </dt>
        <dd
          class="mt-1 text-xl font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
          :data-metric="key"
        >
          {{ number.format(report.totals[key]) }}
        </dd>
      </dl>
      <div class="col-span-2 space-y-2 border-s border-neutral-100 p-3 xl:col-span-1 dark:border-neutral-800">
        <p class="text-xs leading-5 text-neutral-500">
          {{ t('admin.backoffice.creator_return.rate') }}
        </p>
        <BackofficeCreatorReturnRate
          :group="report.totals"
          :locale="locale"
          data-testid="return-total-rate"
        />
      </div>
    </div>
    <p
      v-if="report.totals.cohort_accounts === 0"
      class="text-sm leading-6 text-neutral-600 dark:text-neutral-400"
      role="status"
      data-testid="return-empty"
    >
      {{ t('admin.backoffice.creator_return.no_anchors') }}
    </p>
    <div class="space-y-2 text-xs leading-6 text-neutral-600 dark:text-neutral-400">
      <p data-testid="return-maturity-note">
        {{ t('admin.backoffice.creator_return.maturity_note') }}
      </p>
      <p>{{ t('admin.backoffice.creator_return.response_note') }}</p>
      <p
        class="border-s-2 border-neutral-300 ps-3 dark:border-neutral-700"
        data-testid="return-history-note"
      >
        {{ t('admin.backoffice.creator_return.history_note', { count: number.format(report.totals.coverage.left_censored_accounts) }) }}
      </p>
      <p
        class="font-medium"
        data-testid="return-unseeded"
      >
        {{ t('admin.backoffice.creator_return.unseeded_note') }}
      </p>
      <p>{{ t('admin.backoffice.creator_return.interpretation_note') }}</p>
    </div>

    <section
      class="space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
      :aria-label="t('admin.backoffice.creator_return.discovery_title')"
    >
      <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.creator_return.discovery_title') }}
      </h4>
      <p class="text-xs leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_return.discovery_note') }}
      </p>
      <dl class="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        <div
          v-for="key in ['candidate_accounts', 'eligible_candidate_accounts']"
          :key="key"
          class="flex items-baseline justify-between gap-4 text-sm"
        >
          <dt class="text-neutral-600 dark:text-neutral-400">
            {{ t(`admin.backoffice.creator_return.${key}`) }}
          </dt>
          <dd
            class="font-medium tabular-nums"
            :data-population="key"
          >
            {{ number.format(report.population[key]) }}
          </dd>
        </div>
      </dl>
      <p class="text-xs leading-6 text-neutral-500">
        {{ t('admin.backoffice.creator_return.exclusions', report.population.excluded_candidate_accounts) }}
      </p>
      <dl class="grid gap-x-6 sm:grid-cols-2">
        <div
          v-for="key in CREATOR_RETURN_SELECTION"
          :key="key"
          class="flex items-baseline justify-between gap-4 border-b border-neutral-100 py-2 text-xs dark:border-neutral-800"
        >
          <dt class="leading-5 text-neutral-600 dark:text-neutral-400">
            {{ t(`admin.backoffice.creator_return.selection_${key}`) }}
          </dt>
          <dd
            class="shrink-0 font-medium tabular-nums"
            :data-selection="key"
          >
            {{ number.format(report.population.selection[key]) }}
          </dd>
        </div>
      </dl>
    </section>

    <section
      class="min-w-0 space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
      :aria-label="t('admin.backoffice.creator_return.segments_title')"
    >
      <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.creator_return.segments_title') }}
      </h4>
      <p class="text-xs leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_return.segments_note') }}
      </p>
      <p
        class="text-xs leading-6 text-neutral-600 dark:text-neutral-400"
        data-testid="return-source-note"
      >
        {{ t('admin.backoffice.creator_activation.source_note') }}
      </p>
      <div
        v-if="report.segments.length"
        class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800"
        role="region"
        tabindex="0"
        :aria-label="t('admin.backoffice.creator_return.segments_title')"
        data-testid="return-segments-scroll"
      >
        <table class="w-full min-w-[80rem] text-start text-xs">
          <caption class="sr-only">
            {{ t('admin.backoffice.creator_return.segments_title') }}
          </caption>
          <thead class="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            <tr>
              <th
                v-for="key in ['source_and_basis', 'original_channel', 'landing_family', 'capture_provenance']"
                :key="key"
                scope="col"
                class="max-w-48 p-3 text-start font-medium"
              >
                {{ t(`admin.backoffice.creator_activation.${key}`) }}
              </th>
              <th
                v-for="key in segmentMetrics"
                :key="key"
                scope="col"
                class="max-w-40 p-3 text-start font-medium"
              >
                {{ t(`admin.backoffice.creator_return.${key}`) }}
              </th>
              <th
                scope="col"
                class="p-3 text-start font-medium"
              >
                {{ t('admin.backoffice.creator_return.rate') }}
              </th>
              <th
                scope="col"
                class="p-3 text-start font-medium"
              >
                {{ t('admin.backoffice.creator_return.segment_gaps') }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <tr
              v-for="(row, index) in visibleSegments"
              :key="index"
              class="align-top"
              data-testid="return-segment"
            >
              <th
                scope="row"
                class="max-w-56 space-y-1 break-words p-3 text-start font-medium"
              >
                <bdi
                  dir="ltr"
                  class="text-sm text-neutral-950 dark:text-neutral-50"
                  data-testid="return-source"
                >{{ sourceLabel(row.acquisition.source) }}</bdi>
                <p
                  class="font-normal leading-5 text-neutral-500"
                  data-testid="return-source-basis"
                >
                  {{ dimensionLabel('source_basis', row.acquisition.source_basis) }}
                </p>
              </th>
              <td
                class="p-3"
                data-testid="return-original-channel"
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
              <td
                v-for="key in segmentMetrics"
                :key="key"
                class="p-3 tabular-nums"
                :data-metric="key"
              >
                {{ number.format(row[key]) }}
              </td>
              <td class="min-w-44 p-3">
                <BackofficeCreatorReturnRate
                  :group="row"
                  :locale="locale"
                />
              </td>
              <td class="min-w-48 space-y-1 p-3 leading-5">
                <p>{{ t('admin.backoffice.creator_return.left_censored_short', { count: number.format(row.coverage.left_censored_accounts) }) }}</p>
                <p>{{ t('admin.backoffice.creator_activation.publication_gaps', { count: number.format(row.coverage.accounts_with_missing_publication_evidence) }) }}</p>
                <p>{{ t('admin.backoffice.creator_activation.completion_gaps', { count: number.format(row.coverage.accounts_with_undated_completed_responses) }) }}</p>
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
    </section>

    <section
      class="min-w-0 space-y-3 border-t border-neutral-200 pt-5 dark:border-neutral-800"
      :aria-label="t('admin.backoffice.creator_return.coverage_title')"
      data-testid="return-coverage"
    >
      <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ t('admin.backoffice.creator_return.coverage_title') }}
      </h4>
      <p class="text-xs leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.creator_return.coverage_note') }}
      </p>
      <div
        class="min-w-0 max-w-full overflow-x-auto rounded-lg border border-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-neutral-800"
        role="region"
        tabindex="0"
        :aria-label="t('admin.backoffice.creator_return.coverage_title')"
        data-testid="return-coverage-scroll"
      >
        <table class="w-full min-w-[40rem] text-start text-xs">
          <caption class="sr-only">
            {{ t('admin.backoffice.creator_return.coverage_title') }}
          </caption>
          <thead class="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">
            <tr>
              <th
                scope="col"
                class="p-3 text-start font-medium"
              >
                {{ t('admin.backoffice.creator_return.evidence_counter') }}
              </th>
              <th
                scope="col"
                class="p-3 text-start font-medium"
              >
                {{ t('admin.backoffice.creator_return.cohort_coverage') }}
              </th>
              <th
                scope="col"
                class="p-3 text-start font-medium"
              >
                {{ t('admin.backoffice.creator_return.candidate_coverage') }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-neutral-100 dark:divide-neutral-800">
            <tr
              v-for="key in CREATOR_RETURN_COVERAGE"
              :key="key"
              :data-coverage="key"
            >
              <th
                scope="row"
                class="p-3 text-start font-normal leading-5 text-neutral-600 dark:text-neutral-400"
              >
                {{ coverageLabel(key) }}
              </th>
              <td class="p-3 tabular-nums">
                {{ number.format(report.totals.coverage[key]) }}
              </td>
              <td class="p-3 tabular-nums">
                {{ Object.hasOwn(report.population.candidate_coverage, key) ? number.format(report.population.candidate_coverage[key]) : t('admin.backoffice.creator_return.not_reported') }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <BackofficeCreatorReportAudit
      :coverage="report.audit_coverage"
      :locale="locale"
    />
    <details class="border-t border-neutral-200 pt-4 dark:border-neutral-800">
      <summary class="cursor-pointer rounded text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
        {{ t('admin.backoffice.creator_return.limits_title') }}
      </summary>
      <dl class="mt-3 grid gap-x-6 sm:grid-cols-2">
        <template
          v-for="section in ['limits', 'inspected_rows']"
          :key="section"
        >
          <div
            v-for="(value, key) in report[section]"
            :key="`${section}-${key}`"
            class="flex items-baseline justify-between gap-4 border-b border-neutral-100 py-2 text-xs dark:border-neutral-800"
          >
            <dt class="text-neutral-600 dark:text-neutral-400">
              {{ t(`admin.backoffice.creator_return.${section}_${key}`) }}
            </dt>
            <dd class="shrink-0 tabular-nums">
              {{ number.format(value) }}
            </dd>
          </div>
        </template>
      </dl>
    </details>
    <dl class="grid gap-x-6 gap-y-1 border-t border-neutral-200 pt-4 text-xs leading-6 text-neutral-500 sm:grid-cols-3 dark:border-neutral-800">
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
</template>

<script setup>
import { ACTIVATION_EVIDENCE_COUNTS } from '~/lib/backoffice/creator-activation.js'
import { CREATOR_RETURN_COUNTS, CREATOR_RETURN_COVERAGE, CREATOR_RETURN_SELECTION } from '~/lib/backoffice/creator-return.js'
import BackofficeCreatorReturnRate from './BackofficeCreatorReturnRate.vue'
import BackofficeCreatorReportAudit from './BackofficeCreatorReportAudit.vue'

const props = defineProps({
  report: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})
const { t } = useI18n()
const PAGE_SIZE = 25
const page = ref(1)
const number = computed(() => new Intl.NumberFormat(props.locale))
const segmentMetrics = CREATOR_RETURN_COUNTS.filter((key) => key !== 'mature_accounts_without_observed_return')
const orderedSegments = computed(() => [...props.report.segments].sort((left, right) => {
  const key = (row) => ['source', 'source_basis', 'channel', 'landing_family', 'capture_coverage', 'payload_source']
    .map((field) => row.acquisition[field]).join('|')
  return key(left).localeCompare(key(right), 'en')
}))
const visibleSegments = computed(() => orderedSegments.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
watch(() => props.report, () => { page.value = 1 })

function sourceLabel(source) {
  return ['unknown', 'other_recorded'].includes(source)
    ? t(`admin.backoffice.creator_activation.source_${source}`) : source
}

function dimensionLabel(field, value) {
  return t(`admin.backoffice.creator_activation.${field}_${value}`)
}

function coverageLabel(key) {
  const prefix = ACTIVATION_EVIDENCE_COUNTS.includes(key) ? 'creator_activation' : 'creator_return'
  return t(`admin.backoffice.${prefix}.${key}`)
}
</script>
