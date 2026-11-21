<template>
  <div class="space-y-1">
    <p
      class="font-semibold tabular-nums text-neutral-950 dark:text-neutral-50"
      data-testid="return-rate"
    >
      {{ rate }}
    </p>
    <p
      class="text-xs font-normal leading-5 text-neutral-500"
      data-testid="return-outcome"
    >
      {{ t(`admin.backoffice.creator_return.outcome_${creatorReturnOutcome(group)}`) }}
    </p>
    <p
      v-if="group.return_24h_30d.denominator > 0"
      class="text-xs font-normal tabular-nums text-neutral-500"
    >
      {{ t('admin.backoffice.creator_return.ratio', {
        numerator: number.format(group.return_24h_30d.numerator),
        denominator: number.format(group.return_24h_30d.denominator),
      }) }}
    </p>
  </div>
</template>

<script setup>
import { creatorReturnOutcome } from '~/lib/backoffice/creator-return.js'

const props = defineProps({
  group: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})
const { t } = useI18n()
const number = computed(() => new Intl.NumberFormat(props.locale))
const rate = computed(() => props.group.return_24h_30d.rate === null
  ? '—' : new Intl.NumberFormat(props.locale, { style: 'percent', maximumFractionDigits: 2 }).format(props.group.return_24h_30d.rate))
</script>
