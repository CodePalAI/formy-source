<template>
  <section
    class="users-snapshot overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900/40"
    :aria-label="t('admin.backoffice.users.snapshot_title')"
    :aria-busy="isLoading"
    data-testid="users-snapshot"
  >
    <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-neutral-200 px-3 py-2 text-xs dark:border-neutral-800">
      <span class="text-neutral-600 dark:text-neutral-300">
        {{ t('admin.backoffice.users.snapshot_scope') }}
      </span>
      <button
        type="button"
        class="rounded font-medium text-primary-700 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-primary-300"
        data-testid="users-view-all"
        @click="$emit('apply-view', {})"
      >
        {{ t('admin.backoffice.users.snapshot_all') }}
        <span
          v-if="summary && !error"
          class="ms-1 tabular-nums"
        >{{ formatNumber(summary.total) }}</span>
      </button>
      <span
        v-if="summary && !error"
        class="flex w-full items-center gap-1 text-neutral-600 dark:text-neutral-300"
        data-testid="users-snapshot-freshness"
      >
        <span>{{ t('admin.backoffice.users.snapshot_generated') }}</span>
        <BackofficeTimeAgo :value="summary.generated_at" />
      </span>
    </div>

    <div
      v-if="error"
      class="flex items-center justify-between gap-3 px-3 py-3"
      role="alert"
      data-testid="users-snapshot-error"
    >
      <span class="text-sm text-red-700 dark:text-red-300">{{ t('admin.backoffice.users.snapshot_error') }}</span>
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        :loading="isFetching"
        @click="$emit('refresh')"
      >
        {{ t('admin.backoffice.list.retry') }}
      </UButton>
    </div>
    <div
      v-else
      class="grid grid-cols-5 gap-px bg-neutral-200 dark:bg-neutral-800"
    >
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="flex min-w-0 flex-col items-start justify-between gap-1 rounded-none! bg-white px-2 py-2 text-start transition-colors hover:bg-primary-50 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary-500 sm:flex-row sm:items-center sm:gap-3 sm:px-3 sm:py-3 dark:bg-neutral-950 dark:hover:bg-primary-950"
        :class="{ 'bg-primary-50! dark:bg-primary-950!': matchesUserView(filters, item.patch) }"
        :aria-pressed="matchesUserView(filters, item.patch)"
        :data-testid="`users-snapshot-${item.key}`"
        @click="$emit('apply-view', item.patch)"
      >
        <span class="min-w-0 text-xs font-medium text-neutral-700 dark:text-neutral-200">{{ item.label }}</span>
        <USkeleton
          v-if="!summary"
          class="h-6 w-10 shrink-0"
        />
        <span
          v-else
          class="text-xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-100"
        >{{ formatNumber(summary[item.key]) }}</span>
      </button>
    </div>
  </section>
</template>

<script setup>
import { matchesUserView } from '~/lib/backoffice/user-directory.js'

defineProps({
  summary: { type: Object, default: null },
  error: { type: [Object, Error], default: null },
  isLoading: { type: Boolean, default: false },
  isFetching: { type: Boolean, default: false },
  filters: { type: Object, required: true },
})
defineEmits(['apply-view', 'refresh'])

const { t, locale } = useI18n()
const numberFormat = computed(() => new Intl.NumberFormat(locale.value || 'he'))
const items = computed(() => [
  { key: 'new_7d', label: t('admin.backoffice.users.snapshot_new'), patch: { signup: '7d' } },
  { key: 'unverified', label: t('admin.backoffice.users.segment_unverified'), patch: { status: 'unverified' } },
  { key: 'without_forms', label: t('admin.backoffice.users.segment_no_forms'), patch: { usage: 'without_forms' } },
  // `trials` is both trial kinds; `paying` is real Paddle subscriptions only,
  // so neither a trial nor a staff grant is counted as revenue.
  { key: 'trials', label: t('admin.backoffice.users.segment_trials'), patch: { plan: 'trial' } },
  { key: 'paying', label: t('admin.backoffice.users.segment_paying'), patch: { plan: 'subscribed' } },
])

function formatNumber(value) {
  return numberFormat.value.format(value)
}
</script>
