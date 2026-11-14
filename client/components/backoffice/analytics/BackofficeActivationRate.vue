<template>
  <div class="space-y-1">
    <p
      class="font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
      data-testid="activation-rate"
    >
      {{ rate }}
    </p>
    <p
      class="text-xs font-normal leading-5 text-neutral-500"
      data-testid="activation-outcome"
    >
      {{ t(`admin.backoffice.creator_activation.outcome_${activationOutcome(metrics)}`) }}
    </p>
    <p
      v-if="metrics.activation.denominator > 0"
      class="text-xs font-normal tabular-nums text-neutral-500"
    >
      {{ t('admin.backoffice.creator_activation.ratio', {
        numerator: number.format(metrics.activation.numerator),
        denominator: number.format(metrics.activation.denominator),
      }) }}
    </p>
  </div>
</template>

<script setup>
import { activationOutcome } from '~/lib/backoffice/creator-activation.js'

const props = defineProps({
  metrics: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})
const { t } = useI18n()
const number = computed(() => new Intl.NumberFormat(props.locale))
const rate = computed(() => props.metrics.activation.rate === null
  ? '—'
  : new Intl.NumberFormat(props.locale, { style: 'percent', maximumFractionDigits: 2 }).format(props.metrics.activation.rate))
</script>
