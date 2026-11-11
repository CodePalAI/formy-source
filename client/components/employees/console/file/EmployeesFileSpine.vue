<template>
  <nav class="emp-spine" :aria-label="t('employees.file.spine_aria')" data-testid="employees-spine">
    <!-- Phones: the spine folds behind the current station. -->
    <button
      type="button"
      class="flex w-full items-center gap-3 rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-start lg:hidden"
      :aria-expanded="expanded"
      :aria-controls="listId"
      @click="expanded = !expanded"
    >
      <EmployeesStation v-if="selected" :index="selected.index" :state="selected.state" size="sm" />
      <span class="min-w-0 flex-1">
        <span class="block truncate text-sm font-medium text-ink-900">{{ selected?.name ?? t('employees.file.spine_aria') }}</span>
        <span class="block text-xs tabular-nums text-ink-500">{{ t('employees.route.summary', progress) }}</span>
      </span>
      <UIcon name="i-heroicons-chevron-down-20-solid" class="h-5 w-5 text-ink-400 t-fast" :class="expanded ? 'rotate-180' : ''" aria-hidden="true" />
    </button>

    <div :id="listId" ref="root" class="mt-2 lg:mt-0 lg:block" :class="expanded ? 'block' : 'hidden'">
      <EmployeesRouteLine orientation="vertical" size="md" :stations="stations" :current-id="selectedId">
        <template #station="{ station, label }">
          <button
            type="button"
            class="emp-spine__stop -my-1 flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-start t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            :class="station.id === selectedId ? 'bg-brand-50/70' : 'hover:bg-ink-50'"
            :aria-current="station.id === selectedId ? 'true' : undefined"
            :aria-label="label"
            :data-item-id="station.id"
            :data-testid="`employees-spine-${station.index}`"
            @click="select(station.id)"
            @keydown.down.prevent="move(station.id, 1)"
            @keydown.up.prevent="move(station.id, -1)"
          >
            <span class="min-w-0 flex-1" aria-hidden="true">
              <span class="block truncate text-sm" :class="station.id === selectedId ? 'font-semibold text-ink-900' : 'font-medium text-ink-800'">
                {{ station.name }}
              </span>
              <span class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-500">
                <span :class="stateTone(station.state)">{{ t(`employees.item_state.${station.state}`) }}</span>
                <span v-if="!station.required" class="text-ink-500">{{ t('employees.file.optional') }}</span>
                <span
                  v-if="station.pension && !isItemDone(station.state)"
                  class="rounded-md px-1.5 py-px tabular-nums"
                  :class="station.pension.days_left < 0 ? 'bg-[var(--color-state-danger-surface)] text-[var(--color-state-danger)]' : 'bg-[var(--color-state-review-surface)] text-[var(--color-state-review-ink)]'"
                >{{ pensionText(station.pension) }}</span>
                <span v-else-if="station.due_date && !isItemDone(station.state)" class="tabular-nums">{{ t('employees.file.due_short', { date: formatDate(station.due_date, locale, { withYear: false }) }) }}</span>
                <span
                  v-if="proposals[station.id]"
                  class="rounded-md bg-[var(--color-state-review-surface)] px-1.5 py-px text-[var(--color-state-review-ink)] ring-1 ring-inset ring-[var(--color-state-review-edge)]"
                >{{ t('employees.file.proposal_count', { count: proposals[station.id] }, proposals[station.id]) }}</span>
              </span>
            </span>
          </button>
        </template>
      </EmployeesRouteLine>
    </div>
  </nav>
</template>

<script setup>
/**
 * The spine of the employee file: every station of the hire's route, top to
 * bottom, the same marks as the register row at reading size. Choosing one
 * opens it beside the spine; the up and down arrows walk the route.
 */
import { computed, nextTick, ref, useId } from 'vue'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesRouteLine from '~/components/employees/EmployeesRouteLine.vue'
import { isItemDone, routeProgress } from '~/lib/employees/status'
import { formatDate } from '~/lib/employees/format'

const props = defineProps({
  items: { type: Array, default: () => [] },
  selectedId: { type: [Number, String], default: null },
  proposals: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['select'])

const { t, locale } = useI18n()
const listId = `emp-spine-${useId()}`
const root = ref(null)
const expanded = ref(false)

const stations = computed(() => props.items.map((item) => ({
  ...(item.station ?? {}),
  id: item.id,
  index: item.station?.index ?? item.document_type?.index,
  name: item.station?.name ?? item.document_type?.name,
  state: item.state,
  required: item.required !== false,
  due_date: item.due_date,
  pension: item.pension ?? null,
})))

const selected = computed(() => stations.value.find((station) => station.id === props.selectedId) ?? null)
const progress = computed(() => routeProgress(stations.value))

function stateTone(state) {
  if (state === 'approved') return 'text-[var(--color-state-done)]'
  if (state === 'rejected') return 'text-[var(--color-state-danger)]'
  if (state === 'review') return 'text-[var(--color-state-review-ink)]'
  return ''
}

function pensionText(pension) {
  const days = Number(pension.days_left ?? 0)
  return days < 0
    ? t('employees.console.pension_overdue_short', { count: -days }, -days)
    : t('employees.console.pension_due_short', { count: days }, days)
}

function select(id) {
  emit('select', id)
  expanded.value = false
}

function move(fromId, delta) {
  const index = stations.value.findIndex((station) => station.id === fromId)
  const next = stations.value[index + delta]
  if (!next) return
  emit('select', next.id)
  nextTick(() => root.value?.querySelector(`[data-item-id="${next.id}"]`)?.focus())
}

/** The station mark for an item, where a filed page lands. */
function markFor(itemId) {
  const position = stations.value.findIndex((station) => String(station.id) === String(itemId))
  if (position < 0 || !root.value) return null
  const stop = root.value.querySelectorAll('.emp-route__stop')[position]
  const mark = stop?.querySelector('.emp-route__mark')
  if (mark && mark.getBoundingClientRect().width) return mark
  // Folded on a phone: land on the summary button instead.
  return root.value.parentElement?.querySelector('button') ?? null
}

defineExpose({ markFor })
</script>

<style scoped>
.emp-spine__stop:active {
  background: var(--color-ink-100);
  transition-duration: 0s;
}
</style>
