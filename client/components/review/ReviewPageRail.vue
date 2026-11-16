<template>
  <nav class="rail" :aria-label="t('review.rail.aria')" data-testid="review-page-rail">
    <ol class="flex flex-col gap-0.5">
      <li v-for="index in pageCount" :key="index">
        <button
          type="button"
          class="rail-item"
          :class="{ 'is-current': index === current }"
          :aria-label="label(index)"
          :aria-current="index === current ? 'true' : undefined"
          @click="emit('go', index)"
        >
          <span class="tabular-nums">{{ index }}</span>
          <span v-if="marks[index]?.blocking" class="dot bg-red-600" aria-hidden="true" />
          <span v-else-if="marks[index]?.review" class="dot bg-amber-600" aria-hidden="true" />
        </button>
      </li>
    </ol>
  </nav>
</template>

<script setup>
/**
 * A thin rail of every page for long proposals (12 and more): each number
 * with a red or amber dot where findings are, so 40 pages stay navigable.
 * Clicking a page brings it to the middle of the table (unfolding it if it
 * sits in a clean run).
 */
const props = defineProps({
  pageCount: { type: Number, required: true },
  marks: { type: Object, default: () => ({}) },
  current: { type: Number, default: null },
})

const emit = defineEmits(['go'])
const { t } = useI18n()

function label(index) {
  const mark = props.marks[index]
  const count = (mark?.blocking || 0) + (mark?.review || 0)
  return count
    ? t('review.table.open_page_findings', { page: index, count }, count)
    : t('review.table.page', { page: index })
}
</script>

<style scoped>
.rail {
  position: sticky;
  top: 16px;
  max-height: calc(100% - 32px);
  overflow-y: auto;
  border-radius: var(--radius-lg);
  background: rgb(255 255 255 / 0.92);
  padding: 4px;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.8), var(--shadow-sm);
  scrollbar-width: none;
}

.rail-item {
  position: relative;
  display: flex;
  width: 36px;
  height: 30px;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-md);
  font-size: 0.75rem;
  color: var(--color-ink-600);
  transition: background-color 120ms ease-out, color 120ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  .rail-item:hover {
    background: var(--color-ink-50);
    color: var(--color-ink-900);
  }
}

.rail-item.is-current {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
}

.rail-item:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.dot {
  position: absolute;
  top: 5px;
  inset-inline-end: 4px;
  width: 5px;
  height: 5px;
  border-radius: var(--radius-full);
}
</style>
