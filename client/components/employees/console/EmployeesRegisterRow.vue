<template>
  <li
    class="emp-row group relative border-b border-ink-100 last:border-b-0"
    :data-selected="selected ? 'true' : null"
    :data-testid="`employees-row-${row.id}`"
  >
    <div class="emp-row__grid px-3 py-3 sm:px-4 sm:py-2.5" :data-selectable="selectable ? 'true' : null">
      <div v-if="selectable" class="emp-row__check relative z-10 flex items-center">
        <UCheckbox
          :model-value="selected"
          :aria-label="t('employees.console.select_row', { name: row.full_name })"
          @update:model-value="emit('toggle', row.id)"
        />
      </div>

      <span
        class="emp-row__avatar flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-50 text-xs font-semibold text-ink-600 ring-1 ring-inset ring-ink-200/80"
        aria-hidden="true"
      >{{ initials(row.full_name) }}</span>

      <div class="emp-row__name min-w-0">
        <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <NuxtLink
            :to="{ name: 'employees-id', params: { id: row.id } }"
            class="emp-row__link truncate text-sm font-semibold text-ink-900 focus-visible:outline-none"
          >
            {{ row.full_name }}
          </NuxtLink>
          <span
            v-if="row.is_sample"
            class="shrink-0 rounded-md bg-ink-50 px-1.5 py-px text-xs font-medium text-ink-600 ring-1 ring-inset ring-ink-200"
          >{{ t('employees.sample_badge') }}</span>
        </div>
        <div class="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
          <bdi v-if="row.id_number" dir="ltr" class="tabular-nums tracking-wide">{{ row.id_number }}</bdi>
          <span
            v-if="row.contract_type?.name"
            class="truncate rounded-md bg-brand-50/70 px-1.5 py-px font-medium text-brand-800"
          >{{ row.contract_type.name }}</span>
          <span v-if="row.site" class="truncate">{{ row.site }}</span>
        </div>
      </div>

      <div class="emp-row__route min-w-0 overflow-hidden">
        <EmployeesRouteLine
          v-if="stations.length"
          :stations="stations"
          size="sm"
          :aria-label="routeLabel"
        />
        <span v-else class="text-xs text-ink-500">{{ t('employees.console.no_stations') }}</span>
      </div>

      <div class="emp-row__meta flex flex-col items-end gap-1 text-end">
        <EmployeesStatusBadge :status="row.status" short size="sm" />
        <span class="text-xs text-ink-500 tabular-nums">
          <span v-if="pensionChip" class="me-1.5 font-medium" :class="pensionChip.tone === 'danger' ? 'text-[var(--color-state-danger)]' : 'text-[var(--color-state-review-ink)]'">{{ pensionChip.text }}</span>
          <time v-if="activityAt" :datetime="activityAt" :title="formatDateTime(activityAt, locale)">{{ relativeTime(activityAt, locale) }}</time>
        </span>
      </div>
    </div>
  </li>
</template>

<script setup>
/**
 * One hire in the register: who, their ID, their contract and the route of
 * stations in one line, so a glance down the list shows who is stuck where.
 * The whole row is the link to the employee file (a stretched link; the
 * checkbox sits above it), pressed down the instant a pointer lands.
 */
import { computed } from 'vue'
import EmployeesRouteLine from '~/components/employees/EmployeesRouteLine.vue'
import EmployeesStatusBadge from '~/components/employees/console/EmployeesStatusBadge.vue'
import { formatDateTime, initials, relativeTime } from '~/lib/employees/format'

const props = defineProps({
  row: { type: Object, required: true },
  selectable: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
})

const emit = defineEmits(['toggle'])

const { t, locale } = useI18n()

const stations = computed(() => props.row.stations ?? [])

const routeLabel = computed(() => {
  const progress = props.row.progress ?? {}
  return t('employees.console.row_route', {
    name: props.row.full_name,
    done: Number(progress.done ?? 0),
    total: Number(progress.total ?? stations.value.length),
  })
})

const activityAt = computed(() => props.row.last_hire_activity_at
  ?? props.row.status_changed_at
  ?? props.row.sent_at
  ?? null)

const pensionChip = computed(() => {
  const reasons = (props.row.attention ?? []).map((entry) => entry.reason)
  const pension = props.row.pension
  if (!pension || pension.done || pension.days_left === null || pension.days_left === undefined) return null
  const days = Number(pension.days_left)
  if (reasons.includes('pension_overdue') || days < 0) {
    const late = Math.abs(days)
    return { tone: 'danger', text: t('employees.console.pension_overdue_short', { count: late }, late) }
  }
  if (reasons.includes('pension_due')) {
    return { tone: 'attention', text: t('employees.console.pension_due_short', { count: days }, days) }
  }
  return null
})
</script>

<style scoped>
.emp-row {
  container-type: inline-size;
  transition: background-color var(--dur-fast) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-row:hover {
  background: color-mix(in oklab, var(--color-ink-50) 70%, transparent);
}

.emp-row[data-selected] {
  background: color-mix(in oklab, var(--color-brand-50) 70%, transparent);
}

/* Pointer-down feedback lands at once; only the release eases back. */
.emp-row:has(.emp-row__link:active) {
  background: var(--color-ink-50);
  transform: scale(0.995);
  transition-duration: 0s;
}

.emp-row:has(.emp-row__link:focus-visible) {
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
}

/* The name's link covers the whole row. */
.emp-row__link::after {
  content: '';
  position: absolute;
  inset: 0;
}

.emp-row__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'name meta'
    'route route';
  column-gap: 12px;
  row-gap: 8px;
  align-items: center;
}

.emp-row__grid[data-selectable] {
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-areas:
    'check name meta'
    'route route route';
}

/* The initials only come in where there is room to spare; on a phone and in
 * a narrow column the name has the space. */
.emp-row__avatar { display: none; }

.emp-row__check { grid-area: check; }
.emp-row__avatar { grid-area: avatar; }
.emp-row__name { grid-area: name; }
.emp-row__route { grid-area: route; }

/* On a phone the route takes the row's full width, stations a little closer,
 * so a full route of ten still fits. From 39rem a hire is one line: name,
 * route, status. */
.emp-row__route :deep(.emp-route) {
  --route-gap: 4px;
}

/* A phone-width row holds a route of ten at 24px marks; the figures stay at
 * the mark's 11px. */
.emp-row__route :deep(.emp-station[data-size='sm']) {
  --station-size: 24px;
}

@container (min-width: 30rem) {
  .emp-row__route :deep(.emp-station[data-size='sm']) {
    --station-size: 26px;
  }
}

/* Room inside the clip for the badges that sit on a station's corner. */
.emp-row__route {
  margin-block-start: -6px;
  margin-inline-end: -6px;
  padding-block-start: 6px;
  padding-inline-end: 6px;
}

.emp-row__meta { grid-area: meta; max-inline-size: 9.5rem; }

@container (min-width: 39rem) {
  .emp-row__meta { max-inline-size: none; }

  /* Name and status take set widths, so every row's route starts at the same
   * place and a station's column reads straight down the register. */
  .emp-row__grid {
    grid-template-columns: minmax(8rem, 13rem) minmax(max-content, 1fr) minmax(6rem, 8rem);
    grid-template-areas: 'name route meta';
  }

  .emp-row__grid[data-selectable] {
    grid-template-columns: auto minmax(8rem, 13rem) minmax(max-content, 1fr) minmax(6rem, 8rem);
    grid-template-areas: 'check name route meta';
  }
}

@container (min-width: 50rem) {
  .emp-row__grid { column-gap: 16px; }

  .emp-row__route :deep(.emp-route) {
    --route-gap: 6px;
  }
}

@container (min-width: 56rem) {
  .emp-row__avatar { display: flex; }

  .emp-row__grid {
    grid-template-columns: auto minmax(9rem, 14rem) minmax(max-content, 1fr) minmax(6.5rem, 8.5rem);
    grid-template-areas: 'avatar name route meta';
  }

  .emp-row__grid[data-selectable] {
    grid-template-columns: auto auto minmax(9rem, 14rem) minmax(max-content, 1fr) minmax(6.5rem, 8.5rem);
    grid-template-areas: 'check avatar name route meta';
  }
}

@media (prefers-contrast: more) {
  .emp-row {
    border-color: var(--color-ink-400);
  }
}
</style>
