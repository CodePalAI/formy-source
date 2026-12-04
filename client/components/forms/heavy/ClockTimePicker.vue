<template>
  <div
    class="w-[264px] max-w-[80vw] p-3 select-none rounded-lg bg-white dark:bg-neutral-900"
    :class="{ dark: props.isDark }"
    :style="{ '--clock-accent': props.color }"
  >
    <!--
      The header is a run of numeric atoms ("09 : 30"), which the bidi
      algorithm reverses under the form's RTL direction. It is isolated as LTR
      so the hour always stays on the left of the minutes.
    -->
    <div
      dir="ltr"
      class="flex items-center justify-center gap-1"
    >
      <button
        ref="hourSegment"
        type="button"
        class="clock-segment text-2xl font-semibold tabular-nums rounded-lg px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2"
        :class="mode === 'hours' ? 'clock-segment--active' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'"
        :aria-label="$t('forms.timePicker.hourAria', { value: hourLabel })"
        :aria-pressed="mode === 'hours'"
        @click="focusMode('hours')"
        @keydown="onSegmentKeydown('hours', $event)"
      >
        {{ hourLabel }}
      </button>
      <span class="text-2xl font-semibold text-neutral-400 dark:text-neutral-500">:</span>
      <button
        ref="minuteSegment"
        type="button"
        class="clock-segment text-2xl font-semibold tabular-nums rounded-lg px-3 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2"
        :class="mode === 'minutes' ? 'clock-segment--active' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'"
        :aria-label="$t('forms.timePicker.minuteAria', { value: minuteLabel })"
        :aria-pressed="mode === 'minutes'"
        @click="focusMode('minutes')"
        @keydown="onSegmentKeydown('minutes', $event)"
      >
        {{ minuteLabel }}
      </button>

      <div
        v-if="!use24Hour"
        class="edge-clip relative flex flex-col ms-2 text-xs font-medium rounded-lg overflow-hidden border border-neutral-200 dark:border-neutral-700"
      >
        <button
          type="button"
          class="clock-segment px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset"
          :class="meridiem === 'am' ? 'clock-segment--active' : 'text-neutral-500 dark:text-neutral-400'"
          :aria-pressed="meridiem === 'am'"
          @click="setMeridiem('am')"
        >
          {{ $t('forms.timePicker.am') }}
        </button>
        <button
          type="button"
          class="clock-segment px-2 py-1 border-t border-neutral-200 dark:border-neutral-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset"
          :class="meridiem === 'pm' ? 'clock-segment--active' : 'text-neutral-500 dark:text-neutral-400'"
          :aria-pressed="meridiem === 'pm'"
          @click="setMeridiem('pm')"
        >
          {{ $t('forms.timePicker.pm') }}
        </button>
      </div>
    </div>

    <div
      ref="dial"
      dir="ltr"
      aria-hidden="true"
      class="relative mx-auto mt-3 rounded-full bg-neutral-100 dark:bg-neutral-800 touch-none cursor-pointer"
      :style="{ width: `${DIAL_SIZE}px`, height: `${DIAL_SIZE}px` }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <svg
        class="absolute inset-0 pointer-events-none"
        :viewBox="`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`"
        :width="DIAL_SIZE"
        :height="DIAL_SIZE"
        aria-hidden="true"
      >
        <template v-if="hand">
          <line
            :x1="CENTER"
            :y1="CENTER"
            :x2="hand.x"
            :y2="hand.y"
            stroke="var(--clock-accent)"
            stroke-width="2"
          />
          <circle
            :cx="hand.x"
            :cy="hand.y"
            :r="hand.knob"
            fill="var(--clock-accent)"
          />
        </template>
        <circle
          :cx="CENTER"
          :cy="CENTER"
          r="4"
          fill="var(--clock-accent)"
        />
      </svg>

      <div
        v-for="tick in ticks"
        :key="`${mode}-${tick.value}`"
        aria-hidden="true"
        class="absolute flex items-center justify-center rounded-full -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-colors"
        :class="[
          tick.selected ? 'text-white font-semibold' : 'text-neutral-700 dark:text-neutral-200',
          tick.small ? 'text-[11px] w-6 h-6' : 'text-sm w-8 h-8'
        ]"
        :style="{ left: `${tick.x}px`, top: `${tick.y}px` }"
      >
        {{ tick.label }}
      </div>
    </div>

    <div class="flex items-center justify-between gap-2 mt-3">
      <button
        type="button"
        class="clock-segment inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors focus-visible:outline-none focus-visible:ring-2"
        @click="setNow"
      >
        <Icon
          name="heroicons:bolt-20-solid"
          class="w-4 h-4"
          dynamic
        />
        {{ $t('forms.timePicker.now') }}
      </button>
      <button
        type="button"
        class="clock-segment px-3 py-1.5 text-sm font-medium rounded-lg text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        :style="{ backgroundColor: props.color }"
        @click="emit('close')"
      >
        {{ $t('forms.timePicker.done') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import {
  currentTimeValue,
  formatTimeParts,
  from12Hour,
  hourFromPoint,
  minuteFromPoint,
  pad2,
  parseTimeParts,
  polarToCartesian,
  to12Hour,
  wrapValue
} from '~/lib/forms/time-picker.js'

const props = defineProps({
  modelValue: { type: String, default: null },
  timeFormat: { type: [String, Number], default: '24' },
  color: { type: String, default: '#3B82F6' },
  // The popover content is portalled out of the form, so the dark class has to
  // travel with the picker instead of being inherited.
  isDark: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue', 'close'])

const DIAL_SIZE = 224
const CENTER = DIAL_SIZE / 2
const OUTER_RADIUS = 94
const INNER_RADIUS = 52
const INNER_RING_THRESHOLD = 73
const KNOB_RADIUS = 16
const INNER_KNOB_RADIUS = 13
const OFF_TICK_KNOB_RADIUS = 7

const use24Hour = computed(() => String(props.timeFormat) !== '12')

const parsed = computed(() => parseTimeParts(props.modelValue))
const hours = computed(() => parsed.value?.hours ?? null)
const minutes = computed(() => parsed.value?.minutes ?? null)

const mode = ref('hours')
const dial = ref(null)
const hourSegment = ref(null)
const minuteSegment = ref(null)
const dragging = ref(false)

// Typed digits are buffered so "0" then "9" reads as 09 rather than 0 then 9.
let typeBuffer = ''
let typeBufferTimer = null

const meridiem = computed(() => (hours.value === null ? 'am' : to12Hour(hours.value).meridiem))

const hourLabel = computed(() => {
  if (hours.value === null) return '--'
  return use24Hour.value ? pad2(hours.value) : pad2(to12Hour(hours.value).hour)
})

const minuteLabel = computed(() => (minutes.value === null ? '--' : pad2(minutes.value)))

const commit = (nextHours, nextMinutes) => {
  emit('update:modelValue', formatTimeParts(wrapValue(nextHours, 24), wrapValue(nextMinutes, 60)))
}

const setHours = (nextHours) => commit(nextHours, minutes.value ?? 0)
const setMinutes = (nextMinutes) => commit(hours.value ?? 0, nextMinutes)

const setMeridiem = (next) => {
  const base = hours.value ?? 0
  commit(from12Hour(to12Hour(base).hour, next), minutes.value ?? 0)
}

const setNow = () => {
  resetTypeBuffer()
  emit('update:modelValue', currentTimeValue())
  mode.value = 'hours'
}

const ticks = computed(() => {
  const result = []

  if (mode.value === 'minutes') {
    for (let index = 0; index < 12; index += 1) {
      const value = index * 5
      const { x, y } = polarToCartesian(CENTER, OUTER_RADIUS, index * 30)
      result.push({ value, label: pad2(value), x, y, small: false, selected: minutes.value === value })
    }
    return result
  }

  if (!use24Hour.value) {
    for (let index = 0; index < 12; index += 1) {
      const value = index === 0 ? 12 : index
      const { x, y } = polarToCartesian(CENTER, OUTER_RADIUS, index * 30)
      const selectedHour = hours.value === null ? null : to12Hour(hours.value).hour
      result.push({ value, label: String(value), x, y, small: false, selected: selectedHour === value })
    }
    return result
  }

  // 24h dial: the outer ring carries 00-11, the inner ring 12-23.
  for (let index = 0; index < 12; index += 1) {
    const outer = polarToCartesian(CENTER, OUTER_RADIUS, index * 30)
    result.push({ value: index, label: pad2(index), x: outer.x, y: outer.y, small: false, selected: hours.value === index })

    const innerValue = index + 12
    const inner = polarToCartesian(CENTER, INNER_RADIUS, index * 30)
    result.push({ value: innerValue, label: pad2(innerValue), x: inner.x, y: inner.y, small: true, selected: hours.value === innerValue })
  }
  return result
})

const hand = computed(() => {
  if (mode.value === 'minutes') {
    if (minutes.value === null) return null
    // A minute that sits between two labels gets a small knob so it does not
    // swallow the numbers on either side of it.
    return {
      ...polarToCartesian(CENTER, OUTER_RADIUS, minutes.value * 6),
      knob: minutes.value % 5 === 0 ? KNOB_RADIUS : OFF_TICK_KNOB_RADIUS
    }
  }
  if (hours.value === null) return null

  if (!use24Hour.value) {
    const hour12 = to12Hour(hours.value).hour
    return { ...polarToCartesian(CENTER, OUTER_RADIUS, (hour12 % 12) * 30), knob: KNOB_RADIUS }
  }

  const isInner = hours.value >= 12
  return {
    ...polarToCartesian(CENTER, isInner ? INNER_RADIUS : OUTER_RADIUS, (hours.value % 12) * 30),
    knob: isInner ? INNER_KNOB_RADIUS : KNOB_RADIUS
  }
})

const pointFromEvent = (event) => {
  const rect = dial.value?.getBoundingClientRect()
  if (!rect || !rect.width) return null
  const scale = DIAL_SIZE / rect.width
  return {
    x: (event.clientX - rect.left) * scale,
    y: (event.clientY - rect.top) * scale
  }
}

const applyPoint = (event) => {
  const point = pointFromEvent(event)
  if (!point) return
  resetTypeBuffer()

  if (mode.value === 'minutes') {
    setMinutes(minuteFromPoint(point.x, point.y, { center: CENTER }))
    return
  }

  const hour = hourFromPoint(point.x, point.y, {
    center: CENTER,
    innerRingThreshold: INNER_RING_THRESHOLD,
    use24Hour: use24Hour.value
  })
  setHours(use24Hour.value ? hour : from12Hour(hour, meridiem.value))
}

const onPointerDown = (event) => {
  dragging.value = true
  event.currentTarget.setPointerCapture?.(event.pointerId)
  applyPoint(event)
}

const onPointerMove = (event) => {
  if (!dragging.value) return
  applyPoint(event)
}

const onPointerUp = (event) => {
  if (!dragging.value) return
  dragging.value = false
  event.currentTarget.releasePointerCapture?.(event.pointerId)
  if (mode.value === 'hours') mode.value = 'minutes'
}

const resetTypeBuffer = () => {
  typeBuffer = ''
  if (typeBufferTimer) clearTimeout(typeBufferTimer)
  typeBufferTimer = null
}

/** Switching segments by pointer starts a fresh run of typed digits. */
const focusMode = (segment) => {
  resetTypeBuffer()
  mode.value = segment
}

const focusSegment = (segment) => {
  nextTick(() => {
    const target = segment === 'hours' ? hourSegment.value : minuteSegment.value
    target?.focus()
  })
}

const applyTypedDigit = (segment, digit) => {
  const max = segment === 'minutes' ? 59 : (use24Hour.value ? 23 : 12)
  const min = segment === 'hours' && !use24Hour.value ? 1 : 0

  const candidate = typeBuffer + digit
  const asNumber = Number(candidate)
  const fits = candidate.length <= 2 && asNumber <= max && asNumber >= (candidate.length === 2 ? min : 0)

  typeBuffer = fits ? candidate : digit
  const value = Number(typeBuffer)

  if (segment === 'minutes') {
    setMinutes(value)
  } else if (use24Hour.value) {
    setHours(value)
  } else {
    setHours(from12Hour(value === 0 ? 12 : value, meridiem.value))
  }

  if (typeBufferTimer) clearTimeout(typeBufferTimer)
  typeBufferTimer = setTimeout(resetTypeBuffer, 1200)

  // Two digits typed, or a third digit could not fit: the segment is done.
  if (typeBuffer.length === 2 || Number(`${typeBuffer}0`) > max) {
    resetTypeBuffer()
    if (segment === 'hours') {
      mode.value = 'minutes'
      focusSegment('minutes')
    }
  }
}

const onSegmentKeydown = (segment, event) => {
  if (/^\d$/.test(event.key)) {
    event.preventDefault()
    if (mode.value !== segment) {
      resetTypeBuffer()
      mode.value = segment
    }
    applyTypedDigit(segment, event.key)
    return
  }

  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    resetTypeBuffer()
    mode.value = segment
    const delta = event.key === 'ArrowUp' ? 1 : -1
    if (segment === 'minutes') setMinutes((minutes.value ?? 0) + delta)
    else setHours((hours.value ?? 0) + delta)
  }
}

onBeforeUnmount(() => {
  if (typeBufferTimer) clearTimeout(typeBufferTimer)
})

defineExpose({
  focus: () => focusSegment('hours')
})
</script>

<style scoped>
.clock-segment:focus-visible {
  --tw-ring-color: var(--clock-accent);
}

.clock-segment--active {
  color: var(--clock-accent);
  background-color: color-mix(in srgb, var(--clock-accent) 14%, transparent);
}
</style>
