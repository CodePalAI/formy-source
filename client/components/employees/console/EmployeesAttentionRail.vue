<template>
  <aside
    class="emp-rail rounded-2xl border border-ink-200/70 bg-white"
    :aria-labelledby="headingId"
    data-testid="employees-attention-rail"
  >
    <div class="flex items-center gap-2 border-b border-ink-100 px-4 py-3">
      <h2 :id="headingId" class="text-sm font-semibold text-ink-900">{{ t('employees.console.attention_title') }}</h2>
      <span
        v-if="!loading && total"
        class="inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--color-state-review-surface)] px-1.5 text-xs font-semibold text-[var(--color-state-review-ink)] ring-1 ring-inset ring-[var(--color-state-review-edge)] tabular-nums"
      >{{ formatNumber(total, locale) }}</span>
    </div>

    <div v-if="loading" class="space-y-3 p-4" aria-busy="true">
      <div v-for="n in 4" :key="n" class="flex items-center gap-3">
        <USkeleton class="h-7 w-7 shrink-0 rounded-lg" />
        <div class="min-w-0 flex-1 space-y-1.5">
          <USkeleton class="h-3.5 w-28 rounded-md" />
          <USkeleton class="h-3 w-40 rounded-md" />
        </div>
      </div>
    </div>

    <div v-else-if="!groups.length" class="px-5 py-8 text-center">
      <span class="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-state-done-surface)] text-[var(--color-state-done)]" aria-hidden="true">
        <UIcon name="i-heroicons-check" class="h-5 w-5" />
      </span>
      <p class="mt-3 text-sm font-medium text-ink-900">{{ t('employees.console.attention_empty_title') }}</p>
      <p class="mt-1 text-xs leading-5 text-ink-500">{{ t('employees.console.attention_empty_body') }}</p>
    </div>

    <div v-else class="divide-y divide-ink-100">
      <section v-for="group in groups" :key="group.reason" :aria-labelledby="`${headingId}-${group.reason}`" class="py-2">
        <h3
          :id="`${headingId}-${group.reason}`"
          class="flex items-center gap-1.5 px-4 pb-1 pt-1.5 text-xs font-medium"
          :class="group.tone === 'danger' ? 'text-[var(--color-state-danger)]' : group.tone === 'attention' ? 'text-[var(--color-state-review-ink)]' : 'text-ink-500'"
        >
          <UIcon :name="group.icon" class="h-3.5 w-3.5" aria-hidden="true" />
          {{ t(`employees.console.attention_group.${group.reason}`) }}
        </h3>
        <ul>
          <li v-for="entry in group.entries" :key="`${entry.case.id}-${entry.reason}`">
            <NuxtLink
              :to="caseLink(entry)"
              class="emp-rail__entry flex items-center gap-3 px-4 py-2 t-fast hover:bg-ink-50/70 focus-visible:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/60"
            >
              <EmployeesStation
                v-if="entry.detail?.item?.index"
                :index="entry.detail.item.index"
                :state="stationState(entry)"
                size="sm"
              />
              <span v-else class="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-ink-50 text-ink-400 ring-1 ring-inset ring-ink-200" aria-hidden="true">
                <UIcon :name="group.icon" class="h-3 w-3" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium text-ink-900">{{ entry.case.full_name }}</span>
                <span class="block truncate text-xs text-ink-500">{{ reasonText(entry) }}</span>
              </span>
              <UIcon :name="chevron" class="h-4 w-4 shrink-0 text-ink-300" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>

    <div v-if="canReview" class="border-t border-ink-100 p-2">
      <NuxtLink
        :to="{ name: 'employees-review' }"
        class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-brand-700 t-fast hover:bg-brand-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 active:bg-brand-50"
        data-testid="employees-rail-review"
      >
        <UIcon name="i-heroicons-inbox-stack" class="h-4 w-4" aria-hidden="true" />
        {{ t('employees.console.review_queue_link') }}
        <span class="ms-auto tabular-nums text-ink-500">{{ formatNumber(reviewCount, locale) }}</span>
        <UIcon :name="chevron" class="h-4 w-4 text-brand-400" aria-hidden="true" />
      </NuxtLink>
    </div>
  </aside>
</template>

<script setup>
/**
 * "דורש טיפול": what is waiting on HR, grouped by why and in order of
 * urgency (overdue pensions first, then documents waiting for review, …).
 * Each line names the hire and says how long, and opens their file at the
 * station concerned.
 */
import { computed, useId } from 'vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import { formatDate, formatNumber } from '~/lib/employees/format'

const REASONS = [
  { reason: 'pension_overdue', tone: 'danger', icon: 'i-heroicons-exclamation-circle' },
  { reason: 'review_waiting', tone: 'attention', icon: 'i-heroicons-clock' },
  { reason: 'rejected_unfixed', tone: 'danger', icon: 'i-heroicons-arrow-uturn-left' },
  { reason: 'pension_due', tone: 'attention', icon: 'i-heroicons-banknotes' },
  { reason: 'stalled', tone: 'quiet', icon: 'i-heroicons-pause-circle' },
  { reason: 'not_opened', tone: 'quiet', icon: 'i-heroicons-envelope' },
  { reason: 'link_expired', tone: 'quiet', icon: 'i-heroicons-link-slash' },
]

const props = defineProps({
  attention: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  reviewCount: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
  canReview: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const { isRtl } = useAppDirection()
const headingId = `emp-rail-${useId()}`
const chevron = computed(() => (isRtl.value ? 'i-heroicons-chevron-left-20-solid' : 'i-heroicons-chevron-right-20-solid'))

const groups = computed(() => REASONS
  .map((meta) => ({ ...meta, entries: props.attention.filter((entry) => entry.reason === meta.reason && entry.case) }))
  .filter((group) => group.entries.length))

function caseLink(entry) {
  const item = entry.detail?.item?.id
  return { name: 'employees-id', params: { id: entry.case.id }, query: item ? { doc: item } : undefined }
}

function stationState(entry) {
  if (entry.reason === 'review_waiting') return 'review'
  if (entry.reason === 'rejected_unfixed') return 'rejected'
  return 'missing'
}

function reasonText(entry) {
  const detail = entry.detail ?? {}
  const days = Math.max(0, Math.abs(Number(detail.days ?? 0)))
  switch (entry.reason) {
    case 'review_waiting': {
      const count = Number(detail.count ?? 1)
      const waiting = t('employees.console.reason.review_waiting', { count: days }, days)
      return count > 1 ? `${t('employees.console.reason.review_count', { count }, count)} · ${waiting}` : waiting
    }
    case 'pension_due':
      return t('employees.console.reason.pension_due', { count: days }, days)
    case 'pension_overdue':
      return t('employees.console.reason.pension_overdue', { count: days }, days)
    case 'rejected_unfixed': {
      const what = detail.item?.name ? `${detail.item.name} · ` : ''
      return what + t('employees.console.reason.rejected_unfixed', { count: days }, days)
    }
    case 'stalled':
      return t('employees.console.reason.stalled', { count: days }, days)
    case 'not_opened':
      return t('employees.console.reason.not_opened', { count: days }, days)
    case 'link_expired':
      return detail.due_date
        ? t('employees.console.reason.link_expired_on', { date: formatDate(detail.due_date, locale.value) })
        : t('employees.console.reason.link_expired')
    default:
      return ''
  }
}
</script>

<style scoped>
.emp-rail__entry:active {
  background: var(--color-ink-50);
  transform: scale(0.99);
  transition-duration: 0s;
}
</style>
