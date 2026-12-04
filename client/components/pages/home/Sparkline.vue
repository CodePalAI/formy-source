<template>
  <svg
    v-if="hasData"
    :viewBox="`0 0 ${width} ${height}`"
    :width="width"
    :height="height"
    class="overflow-visible"
    preserveAspectRatio="none"
    role="img"
    :aria-label="ariaLabel"
  >
    <!-- Area fill under the line for a subtle, premium feel. -->
    <path :d="areaPath" :fill="`url(#${gradientId})`" stroke="none" />
    <!-- The trend line itself. -->
    <path
      :d="linePath"
      fill="none"
      :stroke="stroke"
      :stroke-width="strokeWidth"
      stroke-linecap="round"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
    />
    <!-- Last-point dot to anchor the eye on "now". -->
    <circle :cx="lastPoint.x" :cy="lastPoint.y" :r="2" :fill="stroke" />
    <defs>
      <linearGradient :id="gradientId" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" :stop-color="stroke" stop-opacity="0.22" />
        <stop offset="100%" :stop-color="stroke" stop-opacity="0" />
      </linearGradient>
    </defs>
  </svg>
  <!-- Flat baseline when there's no activity, so the card never looks broken. -->
  <svg
    v-else
    :viewBox="`0 0 ${width} ${height}`"
    :width="width"
    :height="height"
    class="overflow-visible"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <line
      :x1="0"
      :y1="height - 1"
      :x2="width"
      :y2="height - 1"
      :stroke="stroke"
      stroke-width="1.5"
      stroke-opacity="0.25"
      stroke-linecap="round"
      stroke-dasharray="2 3"
      vector-effect="non-scaling-stroke"
    />
  </svg>
</template>

<script setup>
import { computed, useId } from 'vue'

/**
 * Dependency-free sparkline. Renders a small SVG trend line from a numeric
 * series — used on dashboard form cards to show the 7-day submission trend
 * without pulling in a charting library. Direction-agnostic: the series is
 * always drawn left→right (chronological), which reads correctly under RTL
 * because time still flows oldest→newest.
 */
const props = defineProps({
  values: { type: Array, default: () => [] },
  width: { type: Number, default: 64 },
  height: { type: Number, default: 22 },
  color: { type: String, default: '#2563eb' },
  strokeWidth: { type: Number, default: 1.75 },
  ariaLabel: { type: String, default: '' },
})

const gradientId = `spark-${useId()}`
const stroke = computed(() => props.color)

const series = computed(() => (Array.isArray(props.values) ? props.values.map((n) => Number(n) || 0) : []))
const hasData = computed(() => series.value.length >= 2 && series.value.some((n) => n > 0))

const points = computed(() => {
  const data = series.value
  if (data.length < 2) return []
  const max = Math.max(...data, 1)
  const min = Math.min(...data, 0)
  const range = max - min || 1
  const stepX = props.width / (data.length - 1)
  // Pad vertically so the stroke never clips at the edges.
  const pad = props.strokeWidth + 1
  const usableH = props.height - pad * 2
  return data.map((value, i) => ({
    x: i * stepX,
    y: pad + (usableH - ((value - min) / range) * usableH),
  }))
})

const linePath = computed(() =>
  points.value.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
)

const areaPath = computed(() => {
  if (points.value.length < 2) return ''
  const line = points.value.map((p) => `L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')
  const first = points.value[0]
  const last = points.value[points.value.length - 1]
  return `M ${first.x.toFixed(2)} ${props.height} ${line} L ${last.x.toFixed(2)} ${props.height} Z`
})

const lastPoint = computed(() => points.value[points.value.length - 1] ?? { x: 0, y: 0 })
</script>
