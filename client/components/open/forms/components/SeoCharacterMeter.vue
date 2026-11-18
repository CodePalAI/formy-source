<template>
  <div class="mt-1.5 space-y-1">
    <div class="h-1 w-full overflow-hidden rounded-full bg-ink-100">
      <div
        class="h-full rounded-full transition-all duration-300"
        :class="barClass"
        :style="{ width: `${meter.percent}%` }"
      />
    </div>
    <div class="flex items-center justify-between gap-3 text-[11px] leading-tight">
      <span :class="textClass">{{ statusLabel }}</span>
      <span class="shrink-0 tabular-nums" :class="textClass" dir="ltr">
        {{ meter.length }}/{{ meter.limit }}
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  meter: {
    type: Object,
    required: true,
  },
  /** i18n key prefix, e.g. `editor.form_settings.seo.meter.title` */
  labelKey: {
    type: String,
    required: true,
  },
  /**
   * Overrides the `.empty` string. The empty state has to name the *actual*
   * fallback, which depends on whether the form itself carries a description.
   */
  emptyLabel: {
    type: String,
    default: null,
  },
})

const { t } = useI18n()

const barClass = computed(() => ({
  empty: 'bg-ink-200',
  short: 'bg-amber-400',
  good: 'bg-emerald-500',
  long: 'bg-amber-500',
  over: 'bg-red-500',
}[props.meter.status] || 'bg-ink-200'))

const textClass = computed(() => ({
  empty: 'text-ink-400',
  short: 'text-amber-600',
  good: 'text-emerald-600',
  long: 'text-amber-600',
  over: 'text-red-600',
}[props.meter.status] || 'text-ink-400'))

const statusLabel = computed(() => {
  if (props.meter.status === 'empty' && props.emptyLabel) return props.emptyLabel
  return t(`${props.labelKey}.${props.meter.status}`, {
    min: props.meter.min,
    max: props.meter.limit,
    over: Math.abs(props.meter.remaining),
  })
})
</script>
