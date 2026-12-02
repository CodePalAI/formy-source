<template>
  <section class="rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900" data-testid="partner-funnel">
    <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 class="text-base font-semibold text-neutral-950 dark:text-neutral-50">משפך שותפים</h2>
        <p class="text-sm text-neutral-500">התקדמות חיבורים שהגיעו דרך שותפים, לפי מועד זיהוי ראשון.</p>
      </div>
      <div class="flex gap-2">
        <USelect v-model="filters.range" :items="rangeOptions" class="w-28" aria-label="טווח משפך שותפים" />
        <USelect v-model="filters.partner" :items="partnerOptions" class="w-36" aria-label="שותף למשפך" />
      </div>
    </div>

    <div v-if="isLoading" class="grid gap-2 sm:grid-cols-4"><USkeleton v-for="i in 4" :key="i" class="h-20" /></div>
    <div v-else-if="error" class="text-sm text-rose-600">לא הצלחנו לטעון את משפך השותפים.</div>
    <div v-else-if="data" class="space-y-4">
      <div class="grid gap-2 md:grid-cols-7">
        <div v-for="step in data.steps" :key="step.step" class="rounded-lg border border-neutral-100 p-3 dark:border-neutral-800">
          <div class="text-xs text-neutral-500">{{ partnerFunnelLabel(step.step) }}</div>
          <div class="mt-1 text-xl font-semibold">{{ step.count }}</div>
          <div class="text-xs text-neutral-500">{{ conversion(step.conversion_from_previous) }}</div>
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-3">
        <BackofficeStatCard icon="i-heroicons-clock" label="זמן חציוני לערך" :value="formatPartnerMetric(data.time_to_value_median_hours, ' שעות')" />
        <BackofficeStatCard icon="i-heroicons-bolt" label="תצוגה ראשונה p50" :value="formatSeconds(data.time_to_first_preview_ms?.p50)" />
        <BackofficeStatCard icon="i-heroicons-bolt" label="תצוגה ראשונה p90" :value="formatSeconds(data.time_to_first_preview_ms?.p90)" />
      </div>
    </div>
  </section>
</template>

<script setup>
import { reactive } from 'vue'
import { useBackofficePartnerFunnel } from '~/composables/query/useBackoffice.js'
import { formatPartnerMetric, partnerFunnelLabel } from '~/lib/backoffice/partner-connections.js'

const filters = reactive({ range: '30d', partner: 'all' })
const { data, isLoading, error } = useBackofficePartnerFunnel(filters)
const rangeOptions = [
  { label: '7 ימים', value: '7d' },
  { label: '30 יום', value: '30d' },
  { label: '90 יום', value: '90d' },
]
const partnerOptions = [
  { label: 'כל השותפים', value: 'all' },
  { label: 'Fireberry', value: 'fireberry' },
  { label: 'CashCow', value: 'cashcow' },
  { label: 'Morning', value: 'morning' },
]
function formatSeconds(ms) {
  return ms === null || ms === undefined ? '—' : formatPartnerMetric(Number(ms) / 1000, ' שנ׳')
}

function conversion(value) {
  if (value === null || value === undefined) return '—'
  return `${Math.round(Number(value) * 100)}% מהשלב הקודם`
}
</script>
