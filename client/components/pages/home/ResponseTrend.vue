<template>
  <section class="rounded-2xl border border-ink-200/70 bg-white p-5 sm:p-6" data-testid="dashboard-response-trend">
    <header class="flex items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-semibold text-ink-900">{{ $t('dashboard.kpis.response_activity') }}</h2>
        <p class="mt-1 text-xs text-ink-500">{{ $t('dashboard.kpis.last_seven_days') }}</p>
      </div>
      <span v-if="hasSeries" class="text-2xl font-semibold text-brand-700 tabular-nums">
        <bdi>{{ formatNumber(total) }}</bdi>
      </span>
    </header>

    <ol v-if="hasSeries" class="mt-6 grid grid-cols-7 gap-2" dir="ltr">
      <li v-for="day in days" :key="day.date" class="min-w-0 text-center">
        <div class="relative flex h-36 items-end justify-center">
          <span
            class="w-full max-w-9 rounded-t-md bg-brand-500/80"
            :class="day.value ? '' : 'border-t-2 border-dashed border-brand-200 bg-transparent'"
            :style="{ height: `${Math.max(1, day.value / maximum * 100)}%` }"
            aria-hidden="true"
          />
          <span class="absolute -top-5 text-xs font-medium tabular-nums text-ink-700">{{ formatNumber(day.value) }}</span>
        </div>
        <time :datetime="day.date" :title="day.fullDate" class="mt-3 block truncate text-xs text-ink-500">{{ day.label }}</time>
      </li>
    </ol>
    <p v-else class="py-12 text-center text-sm text-ink-500">{{ $t('dashboard.kpis.trend_unavailable') }}</p>
    <p v-if="hasSeries && total === 0" class="mt-4 text-sm text-ink-500">{{ $t('dashboard.kpis.no_recent_responses') }}</p>
  </section>
</template>

<script setup>
import { formatNumber } from '~/lib/utils.js'

const props = defineProps({
  values: { type: Array, default: () => [] },
  dates: { type: Array, default: () => [] },
})

const { locale } = useI18n()
const hasSeries = computed(() => props.values.length === 7 && props.dates.length === 7)
const total = computed(() => props.values.reduce((sum, value) => sum + Number(value), 0))
const maximum = computed(() => Math.max(1, ...props.values))
const days = computed(() => {
  if (!hasSeries.value) return []
  const shortDate = new Intl.DateTimeFormat(locale.value, { weekday: 'short', timeZone: 'UTC' })
  const fullDate = new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeZone: 'UTC' })
  return props.dates.map((date, index) => ({
    date,
    value: Number(props.values[index]),
    label: shortDate.format(new Date(`${date}T12:00:00Z`)),
    fullDate: fullDate.format(new Date(`${date}T12:00:00Z`)),
  }))
})
</script>
