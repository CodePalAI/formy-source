<template>
  <section :aria-labelledby="headingId" class="space-y-3" data-testid="employees-activity">
    <div class="flex flex-wrap items-center gap-3">
      <h2 :id="headingId" class="flex-1 text-base font-semibold text-ink-900">{{ t('employees.events.title') }}</h2>
      <USwitch v-model="showViews" size="sm" :label="t('employees.events.show_views')" />
    </div>

    <ul v-if="query.isPending.value" class="space-y-3" aria-hidden="true">
      <li v-for="n in 4" :key="n" class="flex items-center gap-3">
        <span class="h-2 w-2 rounded-full bg-ink-200" />
        <span class="h-3.5 animate-pulse rounded bg-ink-100" :style="{ width: `${40 + n * 9}%` }" />
      </li>
    </ul>

    <DashboardErrorState
      v-else-if="query.isError.value"
      :title="t('employees.events.error')"
      :loading="query.isFetching.value"
      @retry="query.refetch()"
    />

    <p v-else-if="!days.length" class="text-sm text-ink-500">{{ t('employees.events.empty') }}</p>

    <ol v-else class="space-y-5">
      <li v-for="day in days" :key="day.key">
        <h3 class="mb-2 text-xs font-medium text-ink-500 tabular-nums">{{ day.label }}</h3>
        <ol class="emp-activity">
          <li v-for="event in day.events" :key="event.id" class="emp-activity__row">
            <span class="emp-activity__dot" :data-tone="tone(event.action)" aria-hidden="true" />
            <p class="min-w-0 flex-1 text-sm text-ink-700">
              <span>{{ describe(event) }}</span>
              <span v-if="detail(event)" class="text-ink-500"> · {{ detail(event) }}</span>
            </p>
            <time class="shrink-0 text-xs tabular-nums text-ink-500" :datetime="event.created_at">{{ formatTime(event.created_at, locale) }}</time>
          </li>
        </ol>
      </li>
    </ol>

    <UButton
      v-if="query.hasNextPage.value"
      color="neutral"
      variant="ghost"
      size="sm"
      :label="t('employees.events.more')"
      :loading="query.isFetchingNextPage.value"
      @click="query.fetchNextPage()"
    />
  </section>
</template>

<script setup>
/**
 * The file's activity: who did what, quietly, newest first and grouped by
 * day. Views and downloads are recorded too, but hidden until asked for.
 */
import { computed, ref, useId } from 'vue'
import { formatDate, formatTime, isoDay } from '~/lib/employees/format'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { useEmployeeEvents } from '~/composables/employees/useEmployeesQueries'

const QUIET = new Set(['case.viewed', 'item.viewed', 'item.downloaded', 'page.downloaded', 'summary.viewed', 'summary.downloaded', 'archive.downloaded'])
const KNOWN = new Set([
  'case.created', 'case.updated', 'case.sent', 'case.reminded', 'case.opened', 'case.status_changed', 'case.archived', 'case.links_revoked', 'case.viewed',
  'item.submitted', 'item.approved', 'item.rejected', 'item.reopened', 'item.viewed', 'item.downloaded',
  'page.downloaded', 'page.moved', 'file.uploaded', 'file.deleted', 'file.filed', 'file.confirmed',
  'summary.viewed', 'summary.downloaded', 'archive.downloaded', 'portal.opened', 'link.expired_attempt',
  'sample.loaded', 'sample.removed',
])

const props = defineProps({
  caseId: { type: [Number, String], required: true },
  items: { type: Array, default: () => [] },
})

const { t, locale } = useI18n()
const headingId = `emp-activity-${useId()}`
const showViews = ref(false)
const query = useEmployeeEvents(() => props.caseId)

const events = computed(() => (query.data.value?.pages ?? [])
  .flatMap((page) => page?.data ?? [])
  .filter((event) => showViews.value || !QUIET.has(event.action)))

const days = computed(() => {
  const groups = new Map()
  events.value.forEach((event) => {
    const key = isoDay(event.created_at) ?? 'unknown'
    if (!groups.has(key)) groups.set(key, { key, label: formatDate(event.created_at, locale.value), events: [] })
    groups.get(key).events.push(event)
  })
  return Array.from(groups.values())
})

function actor(event) {
  if (event.actor?.type === 'hire') return event.actor?.name || t('employees.events.actor_hire')
  if (event.actor?.type === 'system') return t('employees.events.actor_system')
  return event.actor?.name || t('employees.events.actor_someone')
}

function describe(event) {
  const key = KNOWN.has(event.action) ? event.action.replace('.', '_') : 'other'
  return t(`employees.events.${key}`, { actor: actor(event) })
}

function detail(event) {
  if (['item', 'employee_case_item'].includes(event.subject_type) || event.meta?.item_id) {
    const id = event.meta?.item_id ?? event.subject_id
    const item = props.items.find((entry) => String(entry.id) === String(id))
    if (item) return `${item.station?.index ?? item.document_type?.index ?? ''} · ${item.station?.name ?? item.document_type?.name ?? ''}`
  }
  if (event.action === 'item.rejected' && event.meta?.reason) return event.meta.reason
  if (['case.sent', 'case.reminded'].includes(event.action) && event.meta?.channel) {
    return t(`employees.console.channel.${event.meta.channel}`)
  }
  if (event.action === 'case.status_changed' && event.meta?.to) return t(`employees.status.${event.meta.to}`)
  return ''
}

function tone(action) {
  if (action === 'item.approved' || action === 'file.confirmed') return 'done'
  if (action === 'item.rejected' || action === 'link.expired_attempt' || action === 'case.archived') return 'danger'
  if (action === 'item.submitted' || action === 'file.filed') return 'review'
  return 'quiet'
}
</script>

<style scoped>
.emp-activity {
  position: relative;
}

.emp-activity__row {
  position: relative;
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  padding-block: 0.3125rem;
}

/* The thin line the dots sit on, the same track as the route. */
.emp-activity__row::before {
  content: '';
  position: absolute;
  inset-inline-start: 0.1875rem;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--color-ink-200);
}

.emp-activity__row:first-child::before {
  top: 0.75rem;
}

.emp-activity__row:last-child::before {
  bottom: calc(100% - 0.75rem);
}

.emp-activity__dot {
  position: relative;
  flex: none;
  width: 0.4375rem;
  height: 0.4375rem;
  border-radius: 9999px;
  background: var(--color-ink-300);
  box-shadow: 0 0 0 2px #fff;
  transform: translateY(-0.0625rem);
}

.emp-activity__dot[data-tone='done'] {
  background: var(--color-state-done);
}

.emp-activity__dot[data-tone='danger'] {
  background: var(--color-state-danger);
}

.emp-activity__dot[data-tone='review'] {
  background: var(--color-state-review-edge);
}
</style>
