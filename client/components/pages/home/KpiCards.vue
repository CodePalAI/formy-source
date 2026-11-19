<template>
  <section
    class="grid grid-cols-3 overflow-hidden rounded-2xl border border-ink-200/70 bg-white"
    :aria-busy="loading"
    data-testid="dashboard-kpis"
  >
    <h2 class="sr-only">{{ t('dashboard.kpis.overview') }}</h2>
    <div
      v-for="cell in cells"
      :key="cell.key"
      class="min-w-0 border-s border-ink-100 px-4 py-4 first-of-type:border-s-0 sm:px-6 sm:py-5"
      :data-testid="`dashboard-kpi-${cell.key}`"
    >
      <span class="block text-xs font-medium text-ink-500 sm:text-sm">
        {{ cell.label }}
      </span>
      <USkeleton v-if="loading" class="my-2 h-8 w-12" />
      <span
        v-else
        class="mt-2 block text-2xl font-semibold leading-none tracking-tight tabular-nums text-ink-900 sm:text-3xl"
      >
        <bdi>{{ cell.value }}</bdi>
      </span>
      <USkeleton v-if="loading" class="mt-2 h-3 w-16" />
      <span v-else class="mt-2 hidden text-xs leading-relaxed text-ink-500 sm:block">{{ cell.caption }}</span>
    </div>
  </section>
</template>

<script setup>
import { formatNumber } from '~/lib/utils.js'

const props = defineProps({
  stats: {
    type: Object,
    default: () => ({ forms: 0, submissions: 0, views: 0 }),
  },
  counts: { type: Object, default: () => ({ public: 0 }) },
  loading: { type: Boolean, default: false },
  // Workspace-wide series, independent of filters and pagination.
  weeklySeries: {
    type: Array,
    default: () => [],
  },
})

const { t } = useI18n()
const hasWeeklySeries = computed(() => props.weeklySeries.length === 7)

const weeklyTotal = computed(() =>
  (props.weeklySeries || []).reduce((sum, n) => sum + (Number(n) || 0), 0)
)

const cells = computed(() => [
  {
    key: 'forms',
    label: t('dashboard.forms.stats.forms'),
    value: formatNumber(props.stats?.forms ?? 0),
    caption: t('dashboard.kpis.published', { count: formatNumber(props.counts?.public ?? 0) }),
  },
  {
    key: 'submissions',
    label: t('dashboard.forms.stats.submissions'),
    value: formatNumber(props.stats?.submissions ?? 0),
    caption: hasWeeklySeries.value
      ? t('dashboard.kpis.this_week', { count: formatNumber(weeklyTotal.value) })
      : t('dashboard.kpis.all_time'),
  },
  {
    key: 'views',
    label: t('dashboard.forms.stats.views'),
    value: formatNumber(props.stats?.views ?? 0),
    caption: t('dashboard.kpis.all_time'),
  },
])
</script>
