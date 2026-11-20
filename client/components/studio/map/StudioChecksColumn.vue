<template>
  <section class="saved-questions" :aria-labelledby="titleId" data-testid="studio-checks">
    <div class="saved-head">
      <h2 :id="titleId" ref="title" class="saved-title" tabindex="-1">{{ t('studio.checks.title') }}</h2>
      <span v-if="computing" class="saved-computing" role="status">
        <UIcon name="i-heroicons-arrow-path" class="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
        {{ t('studio.checks.computing') }}
      </span>
    </div>

    <ul class="saved-list">
      <li v-for="item in items" :key="item.key" class="saved-row" :class="{ 'is-active': active === item.key }">
        <!-- What the count counts, on hover and focus, and read with the button. -->
        <UTooltip :text="item.description" :disabled="!item.description" :content="{ side: 'top' }">
          <button
            type="button"
            class="saved-main"
            :aria-pressed="active === item.key"
            :aria-label="`${item.name}: ${item.count === null ? '—' : formatCount(item.count)}`"
            :aria-describedby="item.description ? `${titleId}-${item.key}` : undefined"
            :title="item.name"
            :data-testid="`studio-check-${item.key}`"
            @click="emit('toggle', item.key)"
          >
            <span class="saved-label" :class="{ 'is-question': item.isQuestion }" :dir="textDir(item.name)">{{ item.name }}</span>
            <span class="saved-count">{{ item.count === null ? '—' : formatCount(item.count) }}</span>
          </button>
        </UTooltip>
        <span v-if="item.description" :id="`${titleId}-${item.key}`" class="sr-only">{{ item.description }}</span>
        <button
          type="button"
          class="saved-remove"
          :disabled="busy === item.key"
          :aria-label="t('studio.checks.remove', { label: item.name })"
          :data-testid="`studio-check-remove-${item.key}`"
          @click="emit('remove', item.key)"
        >
          <UIcon :name="busy === item.key ? 'i-heroicons-arrow-path' : 'i-heroicons-x-mark'" class="h-3.5 w-3.5" :class="{ 'motion-safe:animate-spin': busy === item.key }" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * "השאלות שלי": the questions the person saved from an answer ("שמירה
 * כבדיקה"), one quiet line each with the count of forms it holds now; a click
 * lights them on the map, and ✕ (on hover or focus) lets one go. The studio
 * watches nothing it was not asked to: there are no default checks, and the
 * page shows this list only when it has a question in it.
 */
import { computed, ref, useId } from 'vue'
import { count as formatNumberLocal, textDir } from '~/lib/studio/format'
import { shortQuestionName } from '~/lib/studio/sentence'

const props = defineProps({
  checks: { type: Array, default: () => [] },
  active: { type: String, default: null },
  computing: { type: Boolean, default: false },
  busy: { type: String, default: null },
})

const emit = defineEmits(['toggle', 'remove'])

const { t, locale } = useI18n()
const titleId = `studio-checks-${useId()}`

const items = computed(() => props.checks
  .filter(check => !check.isDefault && check.removable !== false)
  .map(check => ({
    key: check.id,
    // The question as the person asked it; a check saved otherwise, by what sets it apart.
    name: check.question || shortQuestionName(check.label),
    isQuestion: Boolean(check.question),
    // The server's definition: the saved question's reading.
    description: check.description || '',
    count: check.count,
  })))

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

const title = ref(null)

/** Takes focus to the list's name, when it comes back in a closed panel's place. */
function focusTitle() {
  title.value?.focus()
}

defineExpose({ focusTitle })
</script>

<style scoped>
.saved-questions {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.375rem;
}

.saved-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}

.saved-title {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-800);
}

.saved-title:focus-visible {
  border-radius: 0.25rem;
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.saved-computing {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--color-ink-500);
}

.saved-list {
  display: flex;
  flex-direction: column;
}

.saved-row {
  position: relative;
  display: flex;
  align-items: center;
  border-radius: var(--ui-radius);
  transition: background-color 150ms ease-out;
}

.saved-row:hover,
.saved-row:focus-within {
  background: var(--color-ink-50);
}

.saved-row.is-active {
  background: var(--color-brand-50);
}

.saved-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: baseline;
  gap: 0.75rem;
  border-radius: var(--ui-radius);
  padding: 0.375rem 0.5rem;
  text-align: start;
  transition: transform 120ms ease-out;
}

.saved-main:active {
  transform: scale(0.97);
}

.saved-main:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: -2px;
}

.saved-label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.8125rem;
  color: var(--color-ink-800);
}

/* A question in the person's words reads whole, on up to two lines */
.saved-label.is-question {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
  line-height: 1.25rem;
}

.saved-row.is-active .saved-label {
  color: var(--color-brand-800);
}

.saved-count {
  flex-shrink: 0;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-500);
}

/* Letting a question go is always in reach, quietly; pointing at the row only darkens it. */
.saved-remove {
  position: relative;
  display: inline-flex;
  height: 1.75rem;
  width: 1.75rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--ui-radius);
  color: var(--color-ink-500);
  transition: color 150ms ease-out;
}

.saved-row:hover .saved-remove,
.saved-row:focus-within .saved-remove {
  color: var(--color-ink-700);
}

/* A finger's reach on a touch screen */
@media (pointer: coarse) {
  .saved-remove::after {
    content: '';
    position: absolute;
    inset: -0.5rem;
  }
}

.saved-remove:hover {
  color: var(--color-ink-900);
}

.saved-remove:focus-visible {
  opacity: 1;
  outline: 2px solid var(--color-brand-500);
  outline-offset: -2px;
}

@media (hover: none) {
  .saved-remove {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .saved-row,
  .saved-main,
  .saved-remove {
    transition: none;
  }
}
</style>
