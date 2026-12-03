<template>
  <div
    v-if="hasData"
    :style="{ height: `${height}px` }"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel || undefined"
  >
    <!-- vue-chartjs renders an unnamed role="img" canvas; the div carries the name. -->
    <Line
      :data="chartData"
      :options="chartOptions"
      aria-hidden="true"
    />
  </div>
  <div
    v-else
    class="flex items-center justify-center text-sm text-neutral-500"
    :style="{ height: `${height}px` }"
  >
    {{ emptyLabel }}
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  LineElement,
  LinearScale,
  CategoryScale,
  PointElement,
  Filler,
} from 'chart.js'

ChartJS.register(Title, Tooltip, Legend, LineElement, LinearScale, CategoryScale, PointElement, Filler)

const props = defineProps({
  labels: { type: Array, default: () => [] },
  values: { type: Array, default: () => [] },
  seriesLabel: { type: String, default: '' },
  // [{ label, values, colorIndex?, fill?, dashed?, partialFromIndex? }]
  series: { type: Array, default: () => [] },
  emptyLabel: { type: String, default: '' },
  height: { type: Number, default: 260 },
  // Unambiguous tooltip headings (e.g. the full date behind a short axis tick).
  tooltipTitles: { type: Array, default: () => [] },
  locale: { type: String, default: 'he-IL' },
  // Text alternative for operators who cannot read the plotted colours.
  ariaLabel: { type: String, default: '' },
})

const { text, grid, colorAt } = useChartTheme()

const normalizedSeries = computed(() => {
  if (props.series.length) return props.series

  return [{
    label: props.seriesLabel,
    values: props.values,
    colorIndex: 0,
    fill: true,
  }]
})

const hasData = computed(() =>
  normalizedSeries.value.some((series) =>
    series.values?.some((value) => Number(value || 0) > 0),
  ),
)

const chartData = computed(() => ({
  labels: props.labels,
  datasets: normalizedSeries.value.map((series, index) => {
    const colorIndex = series.colorIndex ?? index
    const color = colorAt(colorIndex)
    // A bucket that is still filling up is drawn dashed so its dip reads as
    // "incomplete", not as a collapse.
    const partialFrom = Number.isInteger(series.partialFromIndex) ? series.partialFromIndex : null

    return {
      label: series.label,
      data: series.values || [],
      borderColor: color,
      backgroundColor: series.fill ? `${color}1f` : 'transparent',
      fill: Boolean(series.fill),
      tension: 0.35,
      pointRadius: props.labels.length > 60 ? 0 : 2,
      pointHoverRadius: 4,
      borderWidth: 2,
      borderDash: series.dashed ? [5, 4] : undefined,
      // Opt-in: only the comparison overlay carries `null` padding, and the
      // existing consumers pass dense zero-filled series.
      spanGaps: series.spanGaps === true ? true : undefined,
      ...(partialFrom === null
        ? {}
        : {
            segment: {
              borderDash: (ctx) => (ctx.p1DataIndex >= partialFrom ? [3, 3] : series.dashed ? [5, 4] : undefined),
            },
          }),
    }
  }),
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  interaction: { intersect: false, mode: 'index' },
  plugins: {
    legend: {
      display: normalizedSeries.value.length > 1,
      position: 'bottom',
      rtl: true,
      textDirection: 'rtl',
      labels: { color: text.value, usePointStyle: true, boxWidth: 8, padding: 16 },
    },
    tooltip: {
      rtl: true,
      textDirection: 'rtl',
      callbacks: {
        title: (items) => {
          const index = items?.[0]?.dataIndex
          return props.tooltipTitles[index] ?? items?.[0]?.label ?? ''
        },
        label: (context) => {
          if (context.parsed.y === null || context.parsed.y === undefined) return null
          return `${context.dataset.label}: ${Number(context.parsed.y || 0).toLocaleString(props.locale)}`
        },
      },
    },
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: text.value, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
    },
    y: {
      beginAtZero: true,
      grid: { color: grid.value },
      ticks: { color: text.value, precision: 0 },
    },
  },
}))
</script>
