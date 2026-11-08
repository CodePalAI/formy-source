<template>
  <EmployeesRouteLine
    class="portal-route"
    orientation="vertical"
    size="lg"
    :stations="stations"
    :current-id="currentId"
    :aria-label="label"
  >
    <template #station="{ station }">
      <button
        type="button"
        class="row"
        :data-current="station.id === currentId ? 'true' : null"
        :data-state="station.state"
        :aria-current="station.id === currentId ? 'step' : null"
        @click="emit('open', itemFor(station.id))"
      >
        <span class="row__name">{{ station.name }}</span>
        <span class="row__line">
          <span
            v-if="stateText(itemFor(station.id))"
            class="row__state"
          >{{ stateText(itemFor(station.id)) }}</span>
          <span
            v-if="station.required === false"
            class="row__optional"
          >· {{ t('employees.portal.optional') }}</span>
        </span>
        <span
          v-if="dueFor(itemFor(station.id))"
          class="row__due"
          :data-tone="dueFor(itemFor(station.id)).tone"
        >
          <UIcon
            :name="dueFor(itemFor(station.id)).tone === 'late' ? 'i-heroicons-exclamation-triangle-16-solid' : 'i-heroicons-clock-16-solid'"
            class="size-3.5 shrink-0"
            aria-hidden="true"
          />
          {{ dueFor(itemFor(station.id)).text }}
        </span>
        <UIcon
          name="i-heroicons-chevron-left-20-solid"
          class="row__chevron ltr:rotate-180"
          aria-hidden="true"
        />
      </button>
    </template>
  </EmployeesRouteLine>
</template>

<script setup>
/**
 * The hire's checklist as a route: one row per item on the vertical track,
 * each row a button that opens its step. The whole row is the target (its
 * ::before covers the station mark too), the next station sits raised on a
 * card, and state is told three ways: the mark's fill and glyph, and words.
 */
import { computed } from 'vue'
import EmployeesRouteLine from '~/components/employees/EmployeesRouteLine.vue'

const props = defineProps({
  items: { type: Array, default: () => [] },
  currentId: { type: [Number, String], default: null },
  label: { type: String, default: null },
})

const emit = defineEmits(['open'])
const { t } = useI18n()

const stations = computed(() => props.items.map(item => ({
  ...(item.station ?? {}),
  id: item.id,
  index: item.station?.index ?? '',
  name: item.station?.name ?? '',
  state: item.state,
  required: item.required,
})))

const byId = computed(() => new Map(props.items.map(item => [item.id, item])))

function itemFor(id) {
  return byId.value.get(id)
}

function stateText(item) {
  if (!item) return ''
  if (item.state === 'missing') {
    if ((item.files ?? []).length && item.kind !== 'fill' && item.kind !== 'contract') return t('employees.portal.row.unsent')
    return t(`employees.portal.row.missing.${item.kind}`)
  }
  if (item.state === 'rejected') return t('employees.portal.state.rejected')
  return t(`employees.portal.state.${item.state}`)
}

function dueFor(item) {
  if (!item || !['missing', 'rejected'].includes(item.state)) return null
  const left = item.pension?.days_left ?? item.days_left
  if (left === null || left === undefined) return null
  if (left < 0) return { tone: 'late', text: t('employees.portal.due.late') }
  if (left === 0) return { tone: 'soon', text: t('employees.portal.due.today') }
  return { tone: left <= 3 ? 'soon' : 'calm', text: t('employees.portal.due.left', { count: left }, left) }
}
</script>

<style scoped>
.portal-route :deep(.emp-route__stop) {
  isolation: isolate;
}

.portal-route :deep(.emp-route__mark) {
  pointer-events: none;
}

.row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  inline-size: 100%;
  min-block-size: 68px;
  padding-block: 12px;
  padding-inline: 0 36px;
  color: inherit;
  text-align: start;
  -webkit-tap-highlight-color: transparent;
}

/* The whole row, mark included, is the button. */
.row::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset-block: 3px;
  inset-inline: -10px -8px;
  border: 1px solid transparent;
  border-radius: var(--radius-xl);
  transition:
    background-color var(--dur-fast) var(--ease-out),
    box-shadow 260ms var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}

.row:hover::before {
  background: var(--color-ink-50);
}

.row:active::before {
  background: var(--color-ink-100);
  transform: scale(0.985);
}

.row:focus-visible {
  outline: none;
}

.row:focus-visible::before {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.row[data-current='true']::before {
  border-color: color-mix(in oklab, var(--color-brand-500) 22%, transparent);
  background: var(--color-surface);
  box-shadow: var(--shadow-md);
}

.row[data-current='true']:active::before {
  background: var(--color-brand-50);
}

.row__name {
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
  line-height: var(--leading-snug, 1.35);
}

.row[data-state='approved'] .row__name,
.row[data-state='submitted'] .row__name {
  color: var(--color-ink-700);
  font-weight: var(--weight-medium);
}

.row__line {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
}

.row[data-state='rejected'] .row__state {
  color: var(--color-state-danger);
  font-weight: var(--weight-semibold);
}

.row[data-state='approved'] .row__state,
.row[data-state='submitted'] .row__state {
  color: var(--color-state-done);
  font-weight: var(--weight-medium);
}

.row[data-state='review'] .row__state {
  color: var(--color-state-review-ink);
}

.row__optional {
  color: var(--color-ink-500);
}

.row__due {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-block-start: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--color-surface-sunken);
  color: var(--color-ink-700);
  font-size: var(--text-xs);
  font-weight: var(--weight-semibold);
  font-variant-numeric: tabular-nums;
}

.row__due[data-tone='soon'] {
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
}

.row__due[data-tone='late'] {
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
}

.row__chevron {
  position: absolute;
  inset-block-start: calc(50% - 10px);
  inset-inline-end: 4px;
  inline-size: 20px;
  block-size: 20px;
  color: var(--color-ink-400);
}

.row[data-current='true'] .row__chevron {
  color: var(--color-brand-600);
}

@media (prefers-contrast: more) {
  .row::before {
    border-color: var(--color-ink-300);
  }

  .row[data-current='true']::before {
    border: 2px solid var(--color-brand-700);
  }
}

@media (forced-colors: active) {
  .row::before {
    border-color: CanvasText;
  }

  .row[data-current='true']::before {
    border: 3px solid Highlight;
  }
}
</style>
