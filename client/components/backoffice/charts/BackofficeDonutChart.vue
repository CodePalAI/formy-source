<template>
  <div
    v-if="hasData"
    :style="{ height: `${height}px` }"
    :role="ariaLabel ? 'img' : undefined"
    :aria-label="ariaLabel || undefined"
  >
    <!-- vue-chartjs renders an unnamed role="img" canvas; the div carries the name. -->
    <Doughnut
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
import { Doughnut } from 'vue-chartjs'
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js'

ChartJS.register(Title, Tooltip, Legend, ArcElement)

const props = defineProps({
  // [{ label, value }]
  items: { type: Array, default: () => [] },
  height: { type: Number, default: 260 },
  emptyLabel: { type: String, default: '' },
  // Text alternative, so the split is not conveyed by colour alone.
  ariaLabel: { type: String, default: '' },
})

const { text, surface, colorAt } = useChartTheme()

const hasData = computed(() => props.items.some((item) => (item.value || 0) > 0))

const chartData = computed(() => ({
  labels: props.items.map((item) => item.label),
  datasets: [
    {
      data: props.items.map((item) => item.value),
      backgroundColor: props.items.map((_, index) => colorAt(index)),
      borderColor: surface.value,
      borderWidth: 2,
      hoverOffset: 6,
    },
  ],
}))

const chartOptions = computed(() => ({
  responsive: true,
  maintainAspectRatio: false,
  cutout: '58%',
  plugins: {
    legend: {
      position: 'bottom',
      rtl: true,
      textDirection: 'rtl',
      labels: { color: text.value, usePointStyle: true, boxWidth: 8, padding: 12 },
    },
    tooltip: { rtl: true, textDirection: 'rtl' },
  },
}))
</script>
