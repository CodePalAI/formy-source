<template>
  <NuxtLink
    v-if="enabled"
    :to="{ name: 'employees' }"
    class="employees-home-entry group mb-5 flex items-center gap-4 rounded-2xl border border-ink-100 bg-white px-4 py-3.5 shadow-xs t-fast hover:border-brand-200 hover:shadow-sm active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2 sm:px-5"
    data-testid="home-employees-entry"
  >
    <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600" aria-hidden="true">
      <UIcon name="i-heroicons-identification" class="size-5" />
    </span>
    <span class="min-w-0 flex-1">
      <span class="block text-sm font-semibold text-ink-900">{{ $t('employees.product_name') }}</span>
      <span class="mt-0.5 block truncate text-sm text-ink-500">
        <template v-if="digest">
          <bdi class="tabular-nums">{{ digest }}</bdi>
        </template>
        <template v-else>{{ $t('employees.home.tagline') }}</template>
      </span>
    </span>
    <span class="hidden shrink-0 items-center gap-1 text-sm font-medium text-brand-700 sm:inline-flex">
      {{ $t('employees.home.open') }}
      <UIcon :name="chevronIcon" class="size-4" aria-hidden="true" />
    </span>
  </NuxtLink>
</template>

<script setup>
/**
 * The dashboard home's way into employee onboarding: one quiet row, present
 * only when the workspace has the `employee_onboarding` flag. It names what is
 * waiting on HR (documents to review, hires that need a nudge) so the row is
 * worth reading, and stays a plain link when there is nothing to report.
 */
import { computed } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { employeesApi } from '~/api/employees'

const { t } = useI18n()
const { isRtl } = useAppDirection()
const chevronIcon = computed(() => (isRtl.value ? 'i-heroicons-chevron-left' : 'i-heroicons-chevron-right'))
const { enabled, workspaceId } = useEmployeesGate()

const overview = useQuery({
  queryKey: computed(() => ['employees', workspaceId.value, 'overview']),
  queryFn: ({ signal }) => employeesApi.overview(workspaceId.value, { signal }),
  enabled: computed(() => enabled.value && Boolean(workspaceId.value)),
  staleTime: 60_000,
  retry: false,
})

const digest = computed(() => {
  const data = overview.data.value
  if (!data) return null
  const parts = []
  const review = Number(data.review_queue_count ?? 0)
  const attention = Number(data.attention_total ?? 0)
  const active = Number(data.counts?.total_active ?? 0)
  if (review > 0) parts.push(t('employees.home.to_review', { count: review }, review))
  if (attention > 0) parts.push(t('employees.home.attention', { count: attention }, attention))
  if (!parts.length && active > 0) parts.push(t('employees.home.active', { count: active }, active))
  return parts.length ? parts.join(' · ') : null
})
</script>
