<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to || undefined"
    class="group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
  >
    <UCard
      :ui="{ body: 'p-3 sm:p-4' }"
      :class="to ? 'h-full transition hover:border-primary-300 hover:shadow-sm dark:hover:border-primary-700' : 'h-full'"
    >
      <div class="flex items-center gap-3">
        <div
          class="rounded-md p-2"
          :class="iconBgClass"
        >
          <UIcon
            :name="icon"
            :class="['size-5', iconColorClass]"
            aria-hidden="true"
          />
        </div>
        <div class="min-w-0 flex-1">
          <p
            class="text-xs text-neutral-500"
            :class="wrap ? 'line-clamp-2' : 'truncate'"
          >
            {{ label }}
          </p>
          <p
            class="text-lg font-semibold text-neutral-900 dark:text-neutral-100"
            :class="isMeasurement ? 'font-mono' : 'text-balance'"
            :dir="isMeasurement ? 'ltr' : null"
          >
            <USkeleton
              v-if="showSkeleton"
              class="h-6 w-16"
            />
            <template v-else>
              {{ formattedValue }}
            </template>
          </p>
          <USkeleton
            v-if="showSkeleton && (comparisonLabel || hint)"
            class="mt-1 h-3 w-20"
          />
          <template v-else>
            <p
              v-if="comparisonLabel"
              class="mt-0.5 text-xs"
              :class="[comparisonClass, wrap ? '' : 'truncate']"
            >
              {{ comparisonLabel }}
            </p>
            <p
              v-if="hint"
              class="mt-0.5 text-xs text-neutral-500"
              :class="wrap ? '' : 'truncate'"
            >
              {{ hint }}
            </p>
          </template>
          <!--
            Decorative by design: the same movement is stated in words by
            `comparisonLabel`, so a screen reader gets the trend without having
            to interpret a path. Sits under the text rather than beside it so
            it never competes with the label for width, and is dropped on
            phones where the card is already at its minimum readable size.
          -->
          <svg
            v-if="sparklinePoints && !showSkeleton"
            class="mt-1.5 hidden h-6 w-full text-primary-400 dark:text-primary-500 sm:block"
            viewBox="0 0 64 32"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <polyline
              :points="sparklinePoints"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              vector-effect="non-scaling-stroke"
            />
          </svg>
        </div>
        <UIcon
          v-if="to"
          name="i-heroicons-arrow-small-left"
          class="size-4 shrink-0 text-neutral-300 transition group-hover:text-primary-500 rtl:rotate-0 ltr:rotate-180"
          aria-hidden="true"
        />
      </div>
    </UCard>
  </component>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { NuxtLink } from '#components'

const props = defineProps({
  icon: {
    type: String,
    required: true,
  },
  label: {
    type: String,
    required: true,
  },
  value: {
    type: [Number, String],
    default: 0,
  },
  // When set the whole card becomes a link into the matching tab, which is
  // the action an operator almost always wants after reading the number.
  to: {
    type: String,
    default: '',
  },
  loading: {
    type: Boolean,
    default: false,
  },
  color: {
    type: String,
    default: 'primary',
    validator: (value) => ['primary', 'success', 'warning', 'error', 'neutral'].includes(value),
  },
  // Optional secondary line: a second, smaller figure that gives the headline
  // number context ("30 days: 62") without earning a card of its own.
  hint: {
    type: String,
    default: '',
  },
  // Optional movement against the previous, equal-length window. Phrased and
  // toned by the caller so the wording matches the rest of the console.
  comparisonLabel: {
    type: String,
    default: '',
  },
  comparisonTone: {
    type: String,
    default: 'neutral',
    validator: (value) => ['positive', 'negative', 'neutral'].includes(value),
  },
  // Optional recent history for the metric, oldest first.
  sparkline: {
    type: Array,
    default: () => [],
  },
  // Lets the label wrap to two lines, and its secondary lines wrap freely,
  // instead of being clipped. Off by default so existing callers keep their
  // fixed card height; worth turning on where the copy is long and the column
  // is narrow, which on a 390px phone is every two-up grid.
  wrap: {
    type: Boolean,
    default: false,
  },
})

const colorMap = {
  primary: { bg: 'bg-primary-50 dark:bg-primary-950/40', icon: 'text-primary-600 dark:text-primary-300' },
  success: { bg: 'bg-emerald-50 dark:bg-emerald-950/40', icon: 'text-emerald-600 dark:text-emerald-300' },
  warning: { bg: 'bg-amber-50 dark:bg-amber-950/40', icon: 'text-amber-600 dark:text-amber-300' },
  error: { bg: 'bg-rose-50 dark:bg-rose-950/40', icon: 'text-rose-600 dark:text-rose-300' },
  neutral: { bg: 'bg-neutral-100 dark:bg-neutral-800', icon: 'text-neutral-600 dark:text-neutral-300' },
}

// The placeholder is a client-only affordance: the server has no in-flight
// query, so branching on `loading` during SSR guarantees a hydration mismatch.
const hydrated = ref(false)
onMounted(() => {
  hydrated.value = true
})
const showSkeleton = computed(() => hydrated.value && props.loading)

const iconBgClass = computed(() => colorMap[props.color]?.bg || colorMap.primary.bg)
const iconColorClass = computed(() => colorMap[props.color]?.icon || colorMap.primary.icon)

const formattedValue = computed(() => {
  if (typeof props.value === 'number') {
    return new Intl.NumberFormat('he-IL').format(props.value)
  }
  return props.value ?? '—'
})

/**
 * Whether the value is a figure rather than a phrase.
 *
 * A measurement wants tabular digits and forced LTR so "12.4%" or a date never
 * reorders inside an RTL page. A phrase wants neither: "עדיין לא התקבלה" set
 * LTR in a monospace face inside a narrow two-up card breaks a character per
 * line, which is how a perfectly ordinary empty state ends up looking broken.
 */
const isMeasurement = computed(() => !/[\u0590-\u05FF\u0600-\u06FF]/.test(String(formattedValue.value)))

const comparisonClass = computed(() => ({
  positive: 'text-emerald-700 dark:text-emerald-400',
  negative: 'text-rose-700 dark:text-rose-400',
  neutral: 'text-neutral-500',
}[props.comparisonTone] || 'text-neutral-500'))

/**
 * Points for a 64x32 sparkline, oldest on the left. A flat series (or a
 * single point) draws a centred line rather than collapsing onto the
 * baseline, which would read as "dropped to zero".
 */
const sparklinePoints = computed(() => {
  const values = props.sparkline
    .map((entry) => Number(entry))
    .filter((entry) => Number.isFinite(entry))

  if (values.length < 2) return ''

  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min
  const step = 64 / (values.length - 1)

  return values
    .map((entry, index) => {
      const ratio = span === 0 ? 0.5 : (entry - min) / span
      return `${(index * step).toFixed(2)},${(29 - ratio * 26).toFixed(2)}`
    })
    .join(' ')
})
</script>
