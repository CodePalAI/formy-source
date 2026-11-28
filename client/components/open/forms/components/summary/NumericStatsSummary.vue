<template>
  <div class="p-4">
    <!-- Empty state -->
    <div
      v-if="!hasData"
      class="flex flex-col items-center justify-center py-8 text-neutral-500"
    >
      <UIcon name="i-heroicons-chart-bar" class="w-8 h-8 mb-2 opacity-50" />
      <span class="text-sm">{{ t('forms.stats.summary.no_numeric') }}</span>
    </div>

    <template v-else>
      <div data-testid="numeric-readout">
        <dl>
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt class="text-sm font-medium text-neutral-600">
              {{ lead.label }}
            </dt>
            <dd
              class="text-2xl font-semibold leading-tight text-neutral-900 tabular-nums"
              data-testid="numeric-lead-value"
            >
              <SummaryNumber :value="lead.value" :formatter="formatter" />
            </dd>
          </div>
        </dl>
        <p
          v-if="scope.isLimited"
          class="mt-1 text-xs leading-5 text-neutral-500"
          data-testid="numeric-limited-note"
        >
          {{ t('forms.stats.summary.limited_total', { processed: formatCount(scope.processed, locale), total: formatCount(scope.total, locale) }) }}
        </p>

        <!-- One quiet data line that wraps whole pairs, never cutting a figure. -->
        <dl
          class="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-neutral-100 pt-3"
          data-testid="numeric-secondary"
        >
          <div
            v-for="stat in secondary"
            :key="stat.key"
            class="flex items-baseline gap-1.5"
          >
            <dt class="text-xs text-neutral-500">
              {{ stat.label }}
            </dt>
            <dd class="text-sm font-medium text-neutral-900 tabular-nums">
              <SummaryNumber :value="stat.value" :formatter="stat.key === 'count' ? countFormatter : formatter" />
            </dd>
          </div>
        </dl>
      </div>

      <NumericBreakdown
        v-if="form?.id"
        class="mt-4"
        :field="field"
        :form="form"
        :filters="filters"
        :scope="scope"
        :formatter="formatter"
      />
    </template>
  </div>
</template>

<script setup>
import NumericBreakdown from './NumericBreakdown.vue'
import SummaryNumber from './SummaryNumber.vue'
import { formatCount, summaryValueFormatter } from '~/lib/forms/summary-format'

const { t, locale } = useI18n()
const props = defineProps({
  field: { type: Object, required: true },
  form: { type: Object, default: null },
  filters: { type: Object, default: () => ({}) },
  // How much of the filtered range the numbers cover (FormSummary): totals
  // over a capped subset have to say so.
  scope: { type: Object, default: () => ({ isLimited: false, processed: 0, total: 0 }) },
})

const data = computed(() => props.field.data || {})
const hasData = computed(() => data.value.count > 0)
const property = computed(() => (props.form?.properties || []).find(item => item?.id === props.field.id) ?? null)
const formatter = computed(() => summaryValueFormatter(property.value, data.value, locale.value))
const countFormatter = { ltr: true, unit: null }

const lead = computed(() => {
  const kind = formatter.value.kind
  if (kind === 'measure') {
    return { label: t('forms.stats.summary.average'), value: formatter.value.average(data.value.average) }
  }
  return {
    label: kind === 'duration' ? t('forms.stats.summary.total_time') : t('forms.stats.summary.sum'),
    value: formatter.value.total(data.value.sum),
  }
})

const secondary = computed(() => {
  const { kind, average, extreme, ltr } = formatter.value
  const stats = []
  if (kind !== 'measure') {
    stats.push({ key: 'average', label: t('forms.stats.summary.average'), value: average(data.value.average), ltr })
  }
  stats.push(
    { key: 'min', label: t('forms.stats.summary.minimum'), value: extreme(data.value.min), ltr },
    { key: 'max', label: t('forms.stats.summary.maximum'), value: extreme(data.value.max), ltr },
    { key: 'count', label: t('forms.stats.summary.answers_count'), value: formatCount(data.value.count, locale.value), ltr: true },
  )
  return stats
})
</script>
