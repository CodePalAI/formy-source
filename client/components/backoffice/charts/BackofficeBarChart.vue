<template>
  <div
    v-if="items.length"
    :style="{ height: `${height}px` }"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel || undefined"
  >
    <!-- vue-chartjs renders an unnamed role="img" canvas; the div carries the name. -->
    <Bar
      :data="chartData"
      :options="chartOptions"
      aria-hidden="true"
    />
  </div>
  <p
    v-else
    class="text-sm text-neutral-500 py-6 text-center"
  >
    {{ emptyLabel }}
  </p>
</template>

<script setup>
import { computed } from 'vue'
import { Bar } from 'vue-chartjs'
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  BarElement,
  LinearScale,
  CategoryScale,
} from 'chart.js'

ChartJS.register(Title, Tooltip, Legend, BarElement, LinearScale, CategoryScale)

const props = defineProps({
  // [{ key, count }]
  items: { type: Array, default: () => [] },
  height: { type: Number, default: 260 },
  emptyLabel: { type: String, default: '' },
  // Optional map/function to prettify raw keys for display.
  formatKey: { type: Function, default: null },
  // Text alternative, so the ranking is not conveyed by bar length alone.
  ariaLabel: { type: String, default: '' },
})

const { text, grid, colorAt } = useChartTheme()

const labels = computed(() =>
  props.items.map((item) => (props.formatKey ? props.formatKey(item.key) : item.key)),
)

const chartData = computed(() => ({
  labels: labels.value,
  datasets: [
    {
      data: props.items.map((item) => item.count),
      backgroundColor: props.items.map((_, index) => colorAt(index)),
      borderRadius: 6,
      barThickness: 'flex',
      maxBarThickness: 26,
    },
  ],
}))

const chartOptions = computed(() => ({
  indexAxis: 'y',
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      rtl: true,
      textDirection: 'rtl',
      callbacks: {
        label: (context) => ` ${Number(context.parsed.x || 0).toLocaleString('he-IL')}`,
      },
    },
  },
  scales: {
    x: {
      beginAtZero: true,
      grid: { color: grid.value },
      ticks: { color: text.value, precision: 0 },
    },
    y: {
      grid: { display: false },
      ticks: {
        color: text.value,
        autoSkip: false,
        // On a 390px viewport a long plan name eats the entire plot area.
        callback(value) {
          const label = String(this.getLabelForValue(value) ?? '')
          return label.length > 18 ? `${label.slice(0, 17)}…` : label
        },
      },
    },
  },
}))
</script>
