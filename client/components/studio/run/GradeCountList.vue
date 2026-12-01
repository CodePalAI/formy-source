<template>
  <ul class="grade-counts" :aria-label="t('studio.grades.list_aria')" data-testid="studio-grade-counts">
    <li v-for="row in rows" :key="row.key">
      <!-- Pointing at a grade (or focusing it) picks out its forms on the map; a click keeps them picked out -->
      <button
        type="button"
        class="grade-row"
        :class="{ 'is-zero': !row.count }"
        :disabled="!row.count"
        :aria-pressed="row.count ? pinned === row.key : undefined"
        :data-testid="`studio-grade-count-${row.key}`"
        @pointerenter="light(row.key)"
        @pointerleave="light(pinned)"
        @focus="light(row.key)"
        @blur="light(pinned)"
        @click="togglePin(row.key)"
      >
        <span class="grade-swatch" :class="`is-${row.key}`" aria-hidden="true" />
        <span class="grade-label">{{ t(`studio.grades.${row.key}.label`) }}</span>
        <span class="grade-count">{{ formatCount(row.count) }}</span>
      </button>
    </li>
  </ul>
</template>

<script setup>
/**
 * A run's counts by grade, as one list: each row the grade's own map cell in
 * its colour, its word, and its number at the end, so no number floats
 * between two labels. Running and finished read the same way.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { count as formatNumberLocal } from '~/lib/studio/format'

const props = defineProps({
  counts: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['focus-grade'])

const { t, locale } = useI18n()

const rows = computed(() => ['green', 'yellow', 'red', 'unchanged'].map(key => ({ key, count: Number(props.counts?.[key]) || 0 })))

/** The grade a click picked out: it stays lit on the map until clicked again, as the template page's legend does. */
const pinned = ref(null)
/** What this list has lit on the map, pinned or only pointed at. */
let lit = null
function light(key) {
  lit = key ?? null
  emit('focus-grade', lit)
}

function togglePin(key) {
  pinned.value = pinned.value === key ? null : key
  light(pinned.value ?? key)
}

// A grade left with no forms has nothing to light
watch(rows, (current) => {
  if (pinned.value && !current.find(row => row.key === pinned.value)?.count) {
    pinned.value = null
    light(null)
  }
})

// The list goes with its panel (the מתווה closed, a run's progress giving way to its results):
// what it lit goes too, or the map stays dimmed with no pressed row to undo it.
onBeforeUnmount(() => {
  if (lit) emit('focus-grade', null)
})

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>

<style scoped>
.grade-counts {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.grade-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.5rem;
  border-radius: 0.5rem;
  padding: 0.25rem 0.375rem;
  text-align: start;
  font-size: 0.8125rem;
  color: var(--color-ink-800);
  transition: background-color 150ms ease-out;
}

.grade-row:hover:not(:disabled) {
  background: var(--color-ink-50);
}

.grade-row[aria-pressed="true"] {
  background: var(--color-ink-100);
}

.grade-row:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.grade-row:disabled {
  cursor: default;
}

/* Nothing in this grade: said, but quietly. */
.grade-row.is-zero {
  color: var(--color-ink-500);
}

.grade-row.is-zero .grade-swatch {
  opacity: 0.4;
}

/* The grade's own map cell, as the map draws it. */
.grade-swatch {
  width: 0.625rem;
  height: 0.8125rem;
  flex-shrink: 0;
  border-radius: 2px;
}

.grade-swatch.is-green { background: var(--color-emerald-500); }
.grade-swatch.is-yellow { background: var(--color-amber-400); }
.grade-swatch.is-red { background: var(--color-red-500); }

.grade-swatch.is-unchanged {
  background: var(--color-white);
  box-shadow: inset 0 0 0 1.5px var(--color-ink-500);
}

.grade-label {
  min-width: 0;
  flex: 1 1 auto;
}

.grade-count {
  flex-shrink: 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.grade-row.is-zero .grade-count {
  font-weight: 400;
}

@media (prefers-reduced-motion: reduce) {
  .grade-row {
    transition: none;
  }
}
</style>
