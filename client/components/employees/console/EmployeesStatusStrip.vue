<template>
  <div
    ref="root"
    role="radiogroup"
    :aria-label="t('employees.console.strip_aria')"
    class="emp-strip relative flex gap-1 overflow-x-auto rounded-2xl border border-ink-200/70 bg-ink-50/60 p-1"
    data-testid="employees-status-strip"
    @keydown="onKeydown"
  >
    <!-- The selection: a white plate that slides between segments on a spring -->
    <span
      ref="plate"
      class="emp-strip__plate"
      :class="{ 'opacity-0': !measured }"
      aria-hidden="true"
    />

    <button
      v-for="segment in segments"
      :key="segment.value"
      :ref="(el) => setSegmentRef(segment.value, el)"
      type="button"
      role="radio"
      :aria-checked="segment.value === modelValue"
      :tabindex="segment.value === modelValue ? 0 : -1"
      class="emp-strip__segment relative z-10 flex min-w-[6.5rem] flex-1 shrink-0 flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-start t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
      :class="segment.value === modelValue ? 'text-ink-900' : 'text-ink-600 hover:bg-white/60 hover:text-ink-900'"
      :data-tone="segment.tone"
      :data-testid="`employees-strip-${segment.value || 'all'}`"
      @click="select(segment.value)"
    >
      <span class="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
        <span class="emp-strip__dot" aria-hidden="true" />
        {{ segment.label }}
      </span>
      <span v-if="loading" class="block h-6 w-8 rounded-md bg-ink-100/80 motion-safe:animate-pulse" aria-hidden="true" />
      <span v-else class="text-xl font-semibold leading-tight tabular-nums">{{ formatNumber(segment.count, locale) }}</span>
    </button>
  </div>
</template>

<script setup>
/**
 * The status strip: every stage of the pipeline as a count that is also the
 * register's filter. One segmented control (a radio group: arrows move and
 * select, Home/End jump), its white plate sliding to the chosen stage on a
 * critically damped spring that a quick second choice redirects mid-flight.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { CASE_TONE, PIPELINE } from '~/lib/employees/status'
import { formatNumber } from '~/lib/employees/format'
import { createSpring } from '~/lib/motion/spring'

const props = defineProps({
  modelValue: { type: String, default: '' },
  counts: { type: Object, default: () => ({}) },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const { t, locale } = useI18n()
const { isRtl } = useAppDirection()

const segments = computed(() => {
  const counts = props.counts ?? {}
  const total = Number(counts.total ?? PIPELINE.reduce((sum, status) => sum + Number(counts[status] ?? 0), 0))
  return [
    { value: '', label: t('employees.console.strip_all'), count: total, tone: 'all' },
    ...PIPELINE.map((status) => ({
      value: status,
      label: t(`employees.status_short.${status}`),
      count: Number(counts[status] ?? 0),
      tone: CASE_TONE[status],
    })),
  ]
})

const root = ref(null)
const plate = ref(null)
const measured = ref(false)
const segmentEls = new Map()

function setSegmentRef(value, el) {
  if (el) segmentEls.set(value, el)
  else segmentEls.delete(value)
}

let x = 0
let w = 0
const paint = () => {
  if (plate.value) plate.value.style.transform = `translateX(${x}px)`
  if (plate.value) plate.value.style.width = `${w}px`
}
const xSpring = createSpring({ value: 0, stiffness: 520, onUpdate: (v) => { x = v; paint() } })
const wSpring = createSpring({ value: 0, stiffness: 520, onUpdate: (v) => { w = v; paint() } })

function place({ animate = true } = {}) {
  const el = segmentEls.get(props.modelValue)
  if (!el || !plate.value) return
  if (!animate || !measured.value) {
    xSpring.set(el.offsetLeft)
    wSpring.set(el.offsetWidth)
    measured.value = true
    return
  }
  xSpring.to(el.offsetLeft)
  wSpring.to(el.offsetWidth)
}

function select(value) {
  if (value === props.modelValue) return
  emit('update:modelValue', value)
}

function focusSegment(value) {
  nextTick(() => {
    const el = segmentEls.get(value)
    el?.focus()
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  })
}

function onKeydown(event) {
  const values = segments.value.map((segment) => segment.value)
  const index = values.indexOf(props.modelValue)
  const forward = isRtl.value ? 'ArrowLeft' : 'ArrowRight'
  const backward = isRtl.value ? 'ArrowRight' : 'ArrowLeft'
  let next = null
  if (event.key === forward || event.key === 'ArrowDown') next = values[(index + 1) % values.length]
  else if (event.key === backward || event.key === 'ArrowUp') next = values[(index - 1 + values.length) % values.length]
  else if (event.key === 'Home') next = values[0]
  else if (event.key === 'End') next = values[values.length - 1]
  if (next === null) return
  event.preventDefault()
  select(next)
  focusSegment(next)
}

watch(() => props.modelValue, () => nextTick(() => place()))
watch(() => props.loading, () => nextTick(() => place({ animate: false })))

useResizeObserver(root, () => place({ animate: false }))

onMounted(() => nextTick(() => place({ animate: false })))
onBeforeUnmount(() => {
  xSpring.stop()
  wSpring.stop()
})
</script>

<style scoped>
.emp-strip {
  scrollbar-width: none;
}

.emp-strip::-webkit-scrollbar {
  display: none;
}

/* Physical offsets on purpose: the plate follows each segment's measured
 * offsetLeft, which is physical in both directions. */
.emp-strip__plate {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 0;
  z-index: 0;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  box-shadow: var(--shadow-sm), 0 0 0 1px var(--color-ink-100);
  will-change: transform, width;
}

.emp-strip__segment:active {
  transform: scale(0.98);
}

.emp-strip__dot {
  inline-size: 6px;
  block-size: 6px;
  border-radius: 9999px;
  background: var(--color-ink-300);
}

.emp-strip__segment[data-tone='all'] .emp-strip__dot {
  background: var(--color-brand-500);
}

.emp-strip__segment[data-tone='moving'] .emp-strip__dot {
  background: var(--color-brand-400);
}

.emp-strip__segment[data-tone='attention'] .emp-strip__dot {
  background: var(--color-state-review-edge);
  box-shadow: inset 0 0 0 1px var(--color-state-review-ink);
}

.emp-strip__segment[data-tone='danger'] .emp-strip__dot {
  background: var(--color-state-danger);
}

.emp-strip__segment[data-tone='done'] .emp-strip__dot {
  background: var(--color-state-done);
}

@media (prefers-contrast: more) {
  .emp-strip {
    border-color: var(--color-ink-500);
  }

  .emp-strip__plate {
    box-shadow: 0 0 0 2px var(--color-ink-900);
  }
}

@media (forced-colors: active) {
  .emp-strip__segment[aria-checked='true'] {
    outline: 2px solid CanvasText;
  }
}
</style>
