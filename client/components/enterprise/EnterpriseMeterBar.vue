<template>
  <div
    v-if="meter"
    class="flex min-w-24 flex-col gap-1"
    :title="meter.limit !== null && meter.limit !== undefined ? t('enterprise.meter.used_of', { used: number(meter.used, locale), limit: number(meter.limit, locale) }) : number(meter.used, locale)"
  >
    <span
      class="text-xs tabular-nums"
      :class="textClass"
    >
      {{ meter.limit !== null && meter.limit !== undefined ? percent(meter.percent, locale) : number(meter.used, locale) }}
    </span>
    <div
      v-if="meter.limit !== null && meter.limit !== undefined"
      class="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      aria-hidden="true"
    >
      <div
        class="h-full rounded-full"
        :class="fillClass"
        :style="{ width: meterWidth(meter.percent) }"
      />
    </div>
  </div>
  <span
    v-else
    class="text-neutral-400"
  >—</span>
</template>

<script setup>
import { computed } from 'vue'
import { meterWidth, number, percent } from '~/lib/backoffice/enterprise.js'

/** A pooled meter squeezed into a table cell: the percent and the bar. */
const props = defineProps({
  meter: {
    type: Object,
    default: null,
  },
})

const { t, locale } = useI18n()

const fillClass = computed(() => ({
  warn: 'bg-amber-500',
  full: 'bg-red-600',
  paused: 'bg-red-600',
}[props.meter?.level] || 'bg-primary-600'))

const textClass = computed(() => ({
  warn: 'font-semibold text-amber-700 dark:text-amber-400',
  full: 'font-semibold text-red-700 dark:text-red-400',
  paused: 'font-semibold text-red-700 dark:text-red-400',
}[props.meter?.level] || 'text-neutral-700 dark:text-neutral-300'))
</script>
