<template>
  <div :data-testid="testId">
    <div
      v-if="loading"
      class="space-y-2"
    >
      <USkeleton
        v-for="index in 4"
        :key="index"
        class="h-7 w-full"
      />
    </div>
    <p
      v-else-if="!rows.length"
      class="py-3 text-sm text-neutral-500 dark:text-neutral-400"
    >
      {{ emptyText || t('enterprise.breakdown.empty') }}
    </p>
    <ul
      v-else
      class="divide-y divide-neutral-100 dark:divide-neutral-800"
    >
      <li
        v-for="row in rows"
        :key="String(row.key)"
        class="py-2"
      >
        <div class="flex items-baseline justify-between gap-3 text-sm">
          <span class="min-w-0 truncate text-neutral-800 dark:text-neutral-200">
            <bdi>{{ row.label }}</bdi>
          </span>
          <span class="shrink-0 tabular-nums text-neutral-700 dark:text-neutral-300">
            {{ t('enterprise.breakdown.units', { units: fmt(row.units) }, Number(row.units) || 0) }}
            <span class="text-xs text-neutral-500 dark:text-neutral-400">
              ({{ t('enterprise.breakdown.requests', { count: fmt(row.count) }, Number(row.count) || 0) }})
            </span>
          </span>
        </div>
        <div
          class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
          aria-hidden="true"
        >
          <div
            class="h-full rounded-full bg-primary-500/70"
            :style="{ width: `${shareOf(row.units, rows)}%` }"
          />
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
import { number, shareOf } from '~/lib/backoffice/enterprise.js'

/**
 * A contract's charged units grouped by one dimension (member, workspace,
 * operation or month), with each row's share of the total drawn as a bar.
 */
defineProps({
  rows: {
    type: Array,
    default: () => [],
  },
  loading: {
    type: Boolean,
    default: false,
  },
  emptyText: {
    type: String,
    default: '',
  },
  testId: {
    type: String,
    default: 'enterprise-breakdown',
  },
})

const { t, locale } = useI18n()

function fmt(value) {
  return number(value, locale.value)
}
</script>
