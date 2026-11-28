<template>
  <section
    ref="rootEl"
    class="answer-groups"
    :class="{ 'is-docked': docked, 'has-lit': litKey !== null, 'has-more': docked && hasMore }"
    :aria-labelledby="docked ? titleId : undefined"
    :aria-label="docked ? undefined : t('studio.answer.groups_title')"
    data-testid="studio-answer-groups"
    @scroll.passive="measure"
  >
    <template v-if="docked">
      <h2 :id="titleId" class="groups-title">
        <UIcon name="i-heroicons-folder" class="h-4 w-4 text-brand-600" aria-hidden="true" />
        {{ t('studio.answer.groups_title') }}
      </h2>
    </template>

    <!-- Beside the map every folder is a row with its size as a bar; under the answer, the largest are chips -->
    <ul :class="docked ? 'group-rows' : 'group-chips'">
      <li v-for="(group, index) in shown" :key="keyOf(group)">
        <button
          type="button"
          :class="[docked ? 'group-row' : 'group-chip', { 'is-lit': litKey === keyOf(group) }]"
          :aria-pressed="pinned === keyOf(group)"
          :data-testid="`studio-answer-group-${index}`"
          @pointerenter="hover(group)"
          @pointerleave="unhover(group)"
          @focus="onFocus(group, $event)"
          @blur="unhover(group)"
          @click="pin(group)"
        >
          <template v-if="docked">
            <span class="group-label" dir="auto">{{ labelOf(group) }}</span>
            <span class="group-count">{{ formatCount(group.count) }}<span class="sr-only"> {{ t('studio.answer.group_forms_unit', group.count) }}</span></span>
            <span class="group-bar" aria-hidden="true"><span :style="{ inlineSize: `${share(group)}%` }" /></span>
          </template>
          <template v-else>
            <UIcon name="i-heroicons-folder" class="h-3.5 w-3.5 shrink-0 self-center text-ink-500" aria-hidden="true" />
            <span class="font-semibold text-ink-900" dir="auto">{{ labelOf(group) }}</span>
            <span class="tabular-nums text-ink-600">{{ formatCount(group.count) }}<span class="sr-only"> {{ t('studio.answer.group_forms_unit', group.count) }}</span></span>
          </template>
        </button>
      </li>
      <li v-if="hidden > 0">
        <button type="button" class="group-chip is-more" aria-expanded="false" data-testid="studio-answer-groups-more" @click="expand">
          {{ t('studio.answer.more_groups', { count: formatCount(hidden) }, hidden) }}
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * An answer by folder ("כמה טפסים יש בכל תיקייה?"): each folder with its forms,
 * the largest first. Pointing at a folder lights its forms on the map, a click
 * keeps them lit until clicked again (as a change's rules do in the מתווה).
 * Beside the map it takes the checks' place, every folder a row; on a narrower
 * screen it follows the answer, the largest as chips and the rest a click away.
 */
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { count as formatNumberLocal } from '~/lib/studio/format'

const props = defineProps({
  /** A normalised `question` message with `groups` (see `normalizeChatMessage`). */
  message: { type: Object, required: true },
  /** In the side column beside the map, under its own heading. */
  docked: { type: Boolean, default: false },
})

const emit = defineEmits(['preview', 'pin'])

const { t, locale } = useI18n()
const titleId = `studio-answer-groups-${useId()}`

const CHIPS_SHOWN = 10

const groups = computed(() => props.message.groups ?? [])
const showAll = ref(false)
const shown = computed(() => (props.docked || showAll.value ? groups.value : groups.value.slice(0, CHIPS_SHOWN)))
const hidden = computed(() => groups.value.length - shown.value.length)
const largest = computed(() => Math.max(1, ...groups.value.map(group => group.count)))

const hovered = ref(null)
const pinned = ref(null)
/** The folder lit on the map: the one pointed at, else the one kept lit. */
const litKey = computed(() => hovered.value ?? pinned.value)

function keyOf(group) {
  return group.folder || `label:${group.label}`
}

/** Forms with no folder are named as the map names them. */
function labelOf(group) {
  return group.folder ? group.label : t('studio.map.no_folder')
}

function share(group) {
  return Math.max(2, Math.round((group.count / largest.value) * 100))
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

/** The folder pointed at lights its forms, or else the one kept lit, or else the whole answer. */
function light() {
  const key = litKey.value
  const group = key ? groups.value.find(item => keyOf(item) === key) : null
  emit('preview', group ? group.documentIds : null)
}

function hover(group) {
  hovered.value = keyOf(group)
  light()
}

/** A row lets go only of its own light: leaving one row never clears another. */
function unhover(group) {
  if (hovered.value !== keyOf(group)) return
  hovered.value = null
  light()
}

/** Focus lights a folder when it comes from the keyboard; a tap's focus is the tap's. */
function onFocus(group, event) {
  if (event?.target?.matches?.(':focus-visible')) hover(group)
}

/** A folder kept lit is what the answer's actions then act on. */
function pin(group) {
  const key = keyOf(group)
  pinned.value = pinned.value === key ? null : key
  emit('pin', pinned.value ? group.documentIds : null)
  light()
}

function release() {
  if (hovered.value || pinned.value) emit('preview', null)
  if (pinned.value) emit('pin', null)
  hovered.value = null
  pinned.value = null
}

const rootEl = ref(null)

/** The rest of the folders after "ועוד": focus goes to the first of them. */
function expand() {
  showAll.value = true
  nextTick(() => rootEl.value?.querySelector(`[data-testid="studio-answer-group-${CHIPS_SHOWN}"]`)?.focus())
}

const hasMore = ref(false)

function measure() {
  const el = rootEl.value
  hasMore.value = Boolean(el && props.docked && el.scrollHeight - el.clientHeight - el.scrollTop > 2)
}

useResizeObserver(rootEl, measure)
// The rows arrive after the column has its size: measure again once they are drawn
watch(() => shown.value.length, () => nextTick(measure), { immediate: true })

watch(() => props.message?.id, () => {
  release()
  showAll.value = false
})

onBeforeUnmount(release)
</script>

<style scoped>
.answer-groups {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

.groups-title {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-900);
}


.group-rows {
  display: flex;
  flex-direction: column;
}

/* Each row holds its own screen-reader text, so it stays inside the column's scroll. */
.group-row {
  position: relative;
  display: grid;
  width: 100%;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  column-gap: 0.75rem;
  row-gap: 0.3125rem;
  border-radius: var(--ui-radius);
  padding: 0.3125rem 0.5rem;
  text-align: start;
  transition: background-color 150ms ease-out, box-shadow 150ms ease-out;
}

.group-row.is-lit {
  background: var(--color-brand-50);
}

.group-row[aria-pressed='true'] {
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.group-label {
  overflow-wrap: anywhere;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-900);
}

.group-count {
  font-size: 0.8125rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
}

.group-bar {
  grid-column: 1 / -1;
  display: block;
  height: 0.25rem;
  overflow: hidden;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

.group-bar > span {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--color-brand-400);
}

/* With one folder lit, the bars say what the map says: that one in colour, the rest at rest. */
.answer-groups.has-lit .group-bar > span {
  background: var(--color-ink-400);
}

.answer-groups.has-lit .group-row.is-lit .group-bar > span {
  background: var(--color-brand-600);
}

/* More rows below the column's edge: the last ones fade out, so the list never ends on a sliced row */
.answer-groups.has-more {
  mask-image: linear-gradient(to bottom, #000 calc(100% - 3rem), transparent);
}

.group-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.group-chip {
  position: relative;
  display: inline-flex;
  align-items: baseline;
  gap: 0.625rem;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-white, #fff);
  padding: 0.375rem 0.75rem;
  font-size: 0.8125rem;
  transition: border-color 150ms ease-out, background-color 150ms ease-out;
}

.group-chip:hover,
.group-chip.is-lit {
  border-color: var(--color-brand-300);
  background: var(--color-brand-50);
}

.group-chip[aria-pressed='true'] {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.group-chip.is-more {
  border-style: dashed;
  color: var(--color-ink-700);
}

@media (prefers-reduced-motion: reduce) {
  .group-row,
  .group-chip {
    transition: none;
  }
}
</style>
