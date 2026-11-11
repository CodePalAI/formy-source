<template>
  <section
    class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
    :aria-labelledby="titleId"
    data-testid="analytics-conversion"
  >
    <div class="border-b border-neutral-200 p-4 dark:border-neutral-800">
      <h3
        :id="titleId"
        class="font-semibold text-neutral-950 dark:text-neutral-50"
      >
        {{ t('admin.backoffice.analytics.conversion_title') }}
      </h3>
      <p class="mt-1 text-xs text-neutral-500">
        {{ t('admin.backoffice.analytics.conversion_description') }}
      </p>
      <!--
        The window is stated because it is genuinely not the one in the range
        selector: views survive only as per-day totals, so this section always
        answers for whole days. Quietly reporting a different window than the
        one the operator picked is how a dashboard loses their trust.
      -->
      <p
        v-if="windowLabel"
        class="mt-1 text-xs text-neutral-400"
        data-testid="analytics-conversion-window"
      >
        {{ windowLabel }}
      </p>
    </div>

    <div class="grid grid-cols-2 divide-neutral-200 border-b border-neutral-200 sm:grid-cols-4 dark:divide-neutral-800 dark:border-neutral-800">
      <div
        v-for="stage in stages"
        :key="stage.key"
        class="border-s border-neutral-200 p-3 first:border-s-0 dark:border-neutral-800"
      >
        <p class="text-xs text-neutral-500">
          {{ stage.label }}
        </p>
        <p class="mt-1 text-lg font-semibold text-neutral-900 tabular-nums dark:text-neutral-100">
          {{ stage.value }}
        </p>
        <p
          v-if="stage.hint"
          class="mt-0.5 text-xs"
          :class="stage.tone"
        >
          {{ stage.hint }}
        </p>
      </div>
    </div>

    <div class="p-3 sm:p-5">
      <ClientOnly>
        <BackofficeLineChart
          v-if="hasSeries"
          :labels="labels"
          :tooltip-titles="tooltipTitles"
          :series="series"
          :height="220"
          :aria-label="chartAria"
          :empty-label="t('admin.backoffice.analytics.empty')"
        />
        <p
          v-else
          class="py-10 text-center text-sm text-neutral-500"
          data-testid="analytics-conversion-empty"
        >
          {{ t('admin.backoffice.analytics.conversion_empty') }}
        </p>
        <template #fallback>
          <USkeleton class="h-[220px] w-full" />
        </template>
      </ClientOnly>

      <details
        v-if="tableRows.length"
        class="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800"
      >
        <summary class="cursor-pointer text-xs text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300">
          {{ t('admin.backoffice.analytics.data_table_toggle') }}
        </summary>
        <div class="mt-3 max-h-72 overflow-auto">
          <table class="w-full text-start text-xs">
            <caption class="sr-only">
              {{ t('admin.backoffice.analytics.conversion_table_caption') }}
            </caption>
            <thead class="sticky top-0 bg-white text-neutral-500 dark:bg-neutral-950">
              <tr class="border-b border-neutral-200 dark:border-neutral-800">
                <th
                  scope="col"
                  class="py-1.5 pe-3 text-start font-medium"
                >
                  {{ t('admin.backoffice.analytics.data_table_bucket') }}
                </th>
                <th
                  scope="col"
                  class="py-1.5 pe-3 text-start font-medium"
                >
                  {{ t('admin.backoffice.analytics.views_series') }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in tableRows"
                :key="row.date"
                class="border-b border-neutral-100 last:border-0 dark:border-neutral-900"
              >
                <th
                  scope="row"
                  class="py-1.5 pe-3 text-start font-normal text-neutral-600 dark:text-neutral-300"
                >
                  {{ row.label }}
                </th>
                <td class="py-1.5 pe-3 tabular-nums">
                  {{ row.views }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'

/**
 * Views → starts → completions: the loop the product exists to run.
 *
 * The rest of the trends tab counts things that happened. This is the only
 * section that measures a *ratio*, and it is the one that separates the two
 * explanations a bad week always has: fewer people arrived, or the same
 * people arrived and could not finish. Those need opposite responses, and a
 * submissions chart on its own cannot tell them apart.
 */

const props = defineProps({
  conversion: { type: Object, default: () => ({}) },
  locale: { type: String, default: 'he' },
  timezone: { type: String, default: 'Asia/Jerusalem' },
})

const { t } = useI18n()
// Fixed rather than `useId()`, so the section index on the analytics page can
// link to it. Every sibling section already hardcodes its own id in the same
// shape; this one was the sole `useId()` holdout, and an auto-generated id
// changes between renders, which is exactly what an anchor cannot tolerate.
// The dashboard renders this section once, so there is nothing to collide with.
const titleId = 'analytics-conversion-title'

const numberFormatter = computed(() => new Intl.NumberFormat(props.locale))
const dayFormatter = computed(() => new Intl.DateTimeFormat(props.locale, {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
}))
const fullDayFormatter = computed(() => new Intl.DateTimeFormat(props.locale, {
  dateStyle: 'full',
  timeZone: 'UTC',
}))
const windowFormatter = computed(() => new Intl.DateTimeFormat(props.locale, {
  dateStyle: 'medium',
  timeZone: 'UTC',
}))

function formatNumber(value) {
  const count = Number(value)
  return Number.isFinite(count) ? numberFormatter.value.format(count) : '—'
}

const daily = computed(() => (Array.isArray(props.conversion?.daily) ? props.conversion.daily : []))
const hasSeries = computed(() => daily.value.some((point) => Number(point?.views) > 0))

const labels = computed(() => daily.value.map((point) => dayFormatter.value.format(new Date(`${point.date}T00:00:00Z`))))
const tooltipTitles = computed(() => daily.value.map((point) => fullDayFormatter.value.format(new Date(`${point.date}T00:00:00Z`))))

const series = computed(() => [{
  label: t('admin.backoffice.analytics.views_series'),
  values: daily.value.map((point) => Number(point?.views) || 0),
  colorIndex: 2,
  fill: true,
}])

const chartAria = computed(() => t('admin.backoffice.analytics.conversion_chart_aria', {
  count: daily.value.length,
}))

const tableRows = computed(() => daily.value.map((point) => ({
  date: point.date,
  label: windowFormatter.value.format(new Date(`${point.date}T00:00:00Z`)),
  views: formatNumber(point.views),
})))

/**
 * The four stages, each carrying the ratio that makes it readable. A count
 * with no denominator beside it is the thing this section exists to fix.
 */
const stages = computed(() => {
  const conversion = props.conversion || {}
  const views = Number(conversion.views) || 0
  const starts = Number(conversion.starts) || 0

  return [
    {
      key: 'views',
      label: t('admin.backoffice.analytics.stage_views'),
      value: formatNumber(conversion.views),
      hint: conversion.views_total
        ? t('admin.backoffice.analytics.stage_views_total', { count: formatNumber(conversion.views_total) })
        : '',
      tone: 'text-neutral-500',
    },
    {
      key: 'starts',
      label: t('admin.backoffice.analytics.stage_starts'),
      value: formatNumber(conversion.starts),
      hint: views > 0
        ? t('admin.backoffice.analytics.stage_of_views', { percent: Math.round((starts / views) * 100) })
        : '',
      tone: 'text-neutral-500',
    },
    {
      key: 'completed',
      label: t('admin.backoffice.analytics.stage_completed'),
      value: formatNumber(conversion.completed),
      hint: conversion.completion_rate === null || conversion.completion_rate === undefined
        ? t('admin.backoffice.analytics.stage_rate_unknown')
        : t('admin.backoffice.analytics.stage_of_views', {
          percent: Math.round(Number(conversion.completion_rate) * 100),
        }),
      tone: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      key: 'partial',
      label: t('admin.backoffice.analytics.stage_partial'),
      value: formatNumber(conversion.partial),
      hint: conversion.abandon_rate === null || conversion.abandon_rate === undefined
        ? ''
        : t('admin.backoffice.analytics.stage_of_starts', {
          percent: Math.round(Number(conversion.abandon_rate) * 100),
        }),
      // Amber means "somebody is dropping out". Nobody dropping out is the
      // good case, and colouring a zero as a caution teaches people to
      // discount the colour when it finally means something.
      tone: Number(conversion.partial) > 0
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-neutral-500',
    },
  ]
})

const windowLabel = computed(() => {
  const conversion = props.conversion || {}
  if (!conversion.window_start || !conversion.window_end) return ''

  // Built exactly the way the chart labels and table rows are built, from a
  // plain `YYYY-MM-DD` pinned to UTC. A value carrying a timezone offset gets
  // re-cut by the UTC formatter into the neighbouring calendar day, and the
  // header then disagrees with the bars underneath it.
  const from = new Date(`${conversion.window_start}T00:00:00Z`)
  const to = new Date(`${conversion.window_end}T00:00:00Z`)

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return ''

  return t('admin.backoffice.analytics.conversion_window', {
    from: windowFormatter.value.format(from),
    to: windowFormatter.value.format(to),
  })
})
</script>
