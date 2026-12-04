<template>
  <section ref="rootEl" class="answer-variants-docked" :class="{ 'has-lit': litKey !== null }" :aria-labelledby="titleId" data-testid="studio-answer-variants" @scroll.passive="measure">
    <h2 :id="titleId" class="variants-title">
      <UIcon name="i-heroicons-queue-list" class="h-4 w-4 text-brand-600" aria-hidden="true" />
      {{ t('studio.answer.variants_title') }}
    </h2>

    <ul class="variant-rows">
      <!-- The forms that mix wordings: the answer's point, first; lit while pointed at, kept lit when pressed -->
      <li v-if="mixed">
        <button
          type="button"
          class="variant-row is-mixed"
          :class="{ 'is-lit': litKey === MIXED }"
          :aria-pressed="pinned === MIXED"
          data-testid="studio-answer-variant-mixed"
          @pointerenter="hover(MIXED)"
          @pointerleave="unhover(MIXED)"
          @focus="onFocus(MIXED, $event)"
          @blur="unhover(MIXED)"
          @click="pin(MIXED)"
        >
          <span class="variant-text">{{ t('studio.answer.mixed', { count: formatCount(mixed.count) }, mixed.count) }}</span>
        </button>
      </li>
      <li v-for="(variant, index) in variants" :key="variant.text">
        <button
          type="button"
          class="variant-row"
          :class="{ 'is-lit': litKey === index }"
          :aria-pressed="pinned === index"
          :data-testid="`studio-answer-variant-${index}`"
          @pointerenter="hover(index)"
          @pointerleave="unhover(index)"
          @focus="onFocus(index, $event)"
          @blur="unhover(index)"
          @click="pin(index)"
        >
          <span class="variant-text" dir="auto">{{ variant.text }}</span>
          <span class="variant-count">{{ t('studio.answer.variant_documents', { count: formatCount(variant.documents) }, variant.documents) }}</span>
          <span class="variant-times">{{ t('studio.answer.variant_count', { count: formatCount(variant.count) }, variant.count) }}</span>
          <span class="variant-bar" aria-hidden="true"><span :style="{ inlineSize: `${share(variant)}%` }" /></span>
        </button>
      </li>
    </ul>
    <!-- More rows below the column's edge: the list does not end where the window does -->
    <div class="variants-fade" :class="{ 'is-shown': hasMore }" aria-hidden="true" />
  </section>
</template>

<script setup>
/**
 * A question about wordings ("באילו ניסוחים מופיע "מספר זהות"?"), beside the
 * map in the checks' place: each wording with the forms that use it, and the
 * forms that mix wordings, the answer's point, first. Pointing at a row lights
 * its forms; a press keeps them lit (and the answer's actions take them), a
 * second press lets go. Nothing is pressed for the person: the same at every
 * width as the chips under the answer.
 */
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { count as formatNumberLocal } from '~/lib/studio/format'

const props = defineProps({
  /** A normalised `question` message with `variants` (and `mixed`). */
  message: { type: Object, required: true },
})

const emit = defineEmits(['preview', 'pin'])

const { t, locale } = useI18n()
const titleId = `studio-answer-variants-${useId()}`
const MIXED = 'mixed'

const variants = computed(() => props.message.variants ?? [])
// Shown only with forms behind it: an empty set pressed would read as no scope
const mixed = computed(() => (props.message.mixed?.count && props.message.mixed.documentIds?.length ? props.message.mixed : null))
const largest = computed(() => Math.max(1, ...variants.value.map(variant => variant.documents)))

const hovered = ref(null)
const pinned = ref(null)
const litKey = computed(() => hovered.value ?? pinned.value)

function idsOf(key) {
  if (key === MIXED) return mixed.value?.documentIds ?? null
  return variants.value[key]?.documentIds ?? null
}

function share(variant) {
  return Math.max(2, Math.round((variant.documents / largest.value) * 100))
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

function light() {
  const key = litKey.value
  emit('preview', key !== null ? idsOf(key) : null)
}

function hover(key) {
  hovered.value = key
  light()
}

/** A row lets go only of its own light. */
function unhover(key) {
  if (hovered.value !== key) return
  hovered.value = null
  light()
}

/** Focus lights a row when it comes from the keyboard; a tap's focus is the tap's. */
function onFocus(key, event) {
  if (event?.target?.matches?.(':focus-visible')) hover(key)
}

function pin(key) {
  if (pinned.value !== key && !idsOf(key)?.length) return
  pinned.value = pinned.value === key ? null : key
  emit('pin', pinned.value !== null ? idsOf(pinned.value) : null)
  light()
}

function release() {
  if (hovered.value !== null || pinned.value !== null) emit('preview', null)
  if (pinned.value !== null) emit('pin', null)
  hovered.value = null
  pinned.value = null
}

watch(() => props.message?.id, release)
onBeforeUnmount(release)

const rootEl = ref(null)
const hasMore = ref(false)

function measure() {
  const el = rootEl.value
  hasMore.value = Boolean(el && el.scrollHeight - el.clientHeight - el.scrollTop > 2)
}

useResizeObserver(rootEl, measure)
</script>

<style scoped>
.answer-variants-docked {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

.variants-title {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-900);
}


.variant-rows {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

/* Each row holds its own screen-reader text, so it stays inside the column's scroll. */
.variant-row {
  position: relative;
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  column-gap: 0.75rem;
  row-gap: 0.25rem;
  border-radius: var(--ui-radius);
  padding: 0.375rem 0.5rem;
  text-align: start;
  transition: background-color 150ms ease-out, box-shadow 150ms ease-out;
}

.variant-row.is-lit {
  background: var(--color-brand-50);
}

.variant-row[aria-pressed='true'] {
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.variant-row.is-mixed {
  grid-template-columns: minmax(0, 1fr);
  margin-block-end: 0.25rem;
}

.variant-text {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-900);
}

.variant-row.is-mixed[aria-pressed='true'] .variant-text {
  color: var(--color-brand-800);
}

.variant-count {
  font-size: 0.8125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
}

.variant-times {
  grid-column: 1 / -1;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-500);
}

.variant-bar {
  grid-column: 1 / -1;
  display: block;
  height: 0.25rem;
  overflow: hidden;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

.variant-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-brand-400);
}

/* With one row lit, the bars say what the map says: that one in colour, the rest at rest. */
.answer-variants-docked.has-lit .variant-bar > span {
  background: var(--color-ink-400);
}

.answer-variants-docked.has-lit .variant-row.is-lit .variant-bar > span {
  background: var(--color-brand-600);
}

.variants-fade {
  position: sticky;
  bottom: 0;
  flex-shrink: 0;
  height: 2.5rem;
  margin-block-start: -2.5rem;
  background: linear-gradient(to bottom, transparent, var(--color-white));
  opacity: 0;
  pointer-events: none;
  transition: opacity 150ms ease-out;
}

.variants-fade.is-shown {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .variant-row,
  .variants-fade {
    transition: none;
  }
}
</style>
