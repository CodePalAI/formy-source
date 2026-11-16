<template>
  <div
    class="min-w-0"
    :data-testid="testId"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
        {{ label }}
      </p>
      <p
        v-if="limited"
        class="text-xs text-neutral-600 dark:text-neutral-300"
      >
        {{ t('enterprise.meter.used_of', { used: fmt(meter.used), limit: fmt(meter.limit) }) }}
        <span aria-hidden="true">·</span>
        {{ t('enterprise.meter.remaining', { remaining: fmt(meter.remaining) }) }}
      </p>
      <p
        v-else-if="meter"
        class="text-xs text-neutral-600 dark:text-neutral-300"
      >
        {{ t('enterprise.meter.used_unlimited', { used: fmt(meter.used) }) }}
      </p>
    </div>

    <div
      v-if="limited"
      class="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800"
      role="progressbar"
      :aria-valuenow="Math.min(100, Number(meter.percent) || 0)"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-label="label"
    >
      <div
        class="h-full rounded-full transition-[width] duration-500"
        :class="fillClass"
        :style="{ width: meterWidth(meter.percent) }"
      />
    </div>

    <p
      v-if="!compact && meter"
      class="mt-1 text-xs text-neutral-500 dark:text-neutral-400"
    >
      <template v-if="meter.paused">
        {{ meter.paused_manually ? t('enterprise.meter.paused_manually') : t('enterprise.meter.paused') }}
      </template>
      <template v-else-if="meter.level === 'full'">
        {{ fullText }}
      </template>
      <template v-else-if="meter.period_end">
        {{ t('enterprise.meter.until', { date: contractLastDay(meter.period_end, locale) }) }}
      </template>
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { contractLastDay, meterWidth, number } from '~/lib/backoffice/enterprise.js'

/**
 * One pooled meter of an enterprise contract — AI requests or SMS/WhatsApp
 * messages — as used, limit and what is left, coloured by the level the
 * server computed (so the 80% line is the contract's, not a guess here).
 */
const props = defineProps({
  meter: {
    type: Object,
    default: null,
  },
  label: {
    type: String,
    required: true,
  },
  metric: {
    type: String,
    default: 'ai_units',
  },
  compact: {
    type: Boolean,
    default: false,
  },
  testId: {
    type: String,
    default: 'enterprise-usage-meter',
  },
})

const { t, locale } = useI18n()

const limited = computed(() => props.meter && props.meter.limit !== null && props.meter.limit !== undefined)

const fillClass = computed(() => {
  switch (props.meter?.level) {
    case 'warn':
      return 'bg-amber-500'
    case 'full':
    case 'paused':
      return 'bg-red-600'
    default:
      return 'bg-primary-600'
  }
})

const fullText = computed(() => {
  if (props.metric === 'messages') return t('enterprise.meter.full_messages')
  if (props.metric === 'hours') return t('enterprise.meter.full_hours')
  return t('enterprise.meter.full')
})

function fmt(value) {
  return number(value, locale.value)
}
</script>
