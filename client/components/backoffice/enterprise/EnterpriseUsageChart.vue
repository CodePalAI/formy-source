<template>
  <div :data-testid="testId">
    <ClientOnly>
      <BackofficeLineChart
        :labels="labels"
        :series="lines"
        :tooltip-titles="titles"
        :aria-label="ariaLabel"
        :locale="locale === 'he' ? 'he-IL' : 'en-US'"
        :empty-label="t('admin.backoffice.enterprise.chart.empty')"
        :height="240"
      />
      <template #fallback>
        <USkeleton class="h-60 w-full rounded-lg" />
      </template>
    </ClientOnly>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import BackofficeLineChart from '~/components/backoffice/charts/BackofficeLineChart.vue'
import { contractDay, number, seriesDays, seriesSummary } from '~/lib/backoffice/enterprise.js'

/**
 * A pool's contract year day by day: what was used by each day so far, the
 * limit that day (packs and adjustments raise it the day they are added),
 * and a dashed projection from today at the rate so far.
 */
const props = defineProps({
  // { first_day, today, used[], limit[], projected[] } from the usage summary.
  series: { type: Object, default: null },
  metric: { type: String, required: true },
  testId: { type: String, default: 'enterprise-usage-chart' },
})

const { t, locale } = useI18n()

const days = computed(() => seriesDays(props.series))
const labels = computed(() => days.value.map((day) => contractDay(day, locale.value, { day: 'numeric', month: 'short' })))
const titles = computed(() => days.value.map((day) => contractDay(day, locale.value)))

const lines = computed(() => {
  if (!days.value.length) return []
  const usedLabel = props.metric === 'messages'
    ? t('admin.backoffice.enterprise.chart.used_messages')
    : t('admin.backoffice.enterprise.chart.used_ai_units')
  const result = [
    { label: usedLabel, values: props.series.used, colorIndex: 0, fill: true },
    { label: t('admin.backoffice.enterprise.chart.limit'), values: props.series.limit, colorIndex: 6 },
  ]
  if ((props.series.projected || []).some((value) => value !== null)) {
    result.push({ label: t('admin.backoffice.enterprise.chart.projected'), values: props.series.projected, colorIndex: 1, dashed: true })
  }
  return result
})

const ariaLabel = computed(() => {
  const summary = seriesSummary(props.series)
  if (!summary) return ''
  const day = (value) => contractDay(value, locale.value)
  if (summary.state === 'upcoming') {
    return t('admin.backoffice.enterprise.chart.aria_upcoming', { first_day: day(summary.firstDay) })
  }
  const params = {
    used: number(summary.used, locale.value),
    limit: number(summary.limit, locale.value),
    day: day(summary.day),
    last_day: day(summary.lastDay),
    projected: number(summary.projected, locale.value),
  }
  return summary.state === 'closed'
    ? t('admin.backoffice.enterprise.chart.aria_closed', params)
    : t('admin.backoffice.enterprise.chart.aria', params)
})
</script>
