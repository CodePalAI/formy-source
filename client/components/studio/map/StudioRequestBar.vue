<template>
  <form
    ref="form"
    class="request-bar"
    :class="{ 'is-disabled': disabled }"
    data-testid="studio-request-bar"
    @submit.prevent="submit"
    @focusout="onFocusOut"
  >
    <label :for="inputId" class="sr-only">{{ t('studio.request.label') }}</label>
    <div class="request-anchor">
      <div class="request-field">
        <UIcon name="i-heroicons-sparkles" class="request-glyph" aria-hidden="true" />
        <textarea
          :id="inputId"
          ref="input"
          v-model="text"
          class="request-input"
          :class="{ 'is-clipped': clipped && !focused }"
          rows="1"
          :dir="fieldDir(text)"
          :placeholder="placeholder || t('studio.request.placeholder')"
          :disabled="disabled"
          :aria-describedby="describedBy"
          maxlength="1000"
          data-testid="studio-request-input"
          @input="grow"
          @focus="onFocus"
          @pointerdown="onPointerDown"
          @keydown.enter.exact.prevent="submit"
          @keydown.esc="onEscape"
          @keydown.down="openMenuAndFocus"
        />
        <!-- The way back, said in words: one click clears the text, the answer, its light, the selection and the panel -->
        <UButton
          v-if="clearable"
          type="button"
          color="neutral"
          variant="ghost"
          size="md"
          class="request-clear shrink-0 max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
          icon="i-heroicons-x-mark"
          :aria-label="t('studio.request.clear_label')"
          :title="t('studio.request.clear_label')"
          data-testid="studio-request-clear"
          @click="reset"
        >
          <span class="hidden sm:inline">{{ t('studio.request.clear') }}</span>
        </UButton>
        <!-- One filled action at a time: "שליחה" fills only once there is something new to ask -->
        <UButton
          type="submit"
          color="primary"
          :variant="unchanged ? 'ghost' : 'solid'"
          size="lg"
          class="shrink-0 rounded-xl px-4 max-sm:min-h-11"
          :loading="busy"
          :disabled="disabled || busy || !text.trim() || unchanged"
          :label="t('studio.request.send')"
          trailing-icon="i-heroicons-paper-airplane"
          :ui="{ trailingIcon: 'rtl:-scale-x-100' }"
          data-testid="studio-request-send"
        />
      </div>

      <!-- The empty bar offers what to ask: the latest questions, and once a
           question was asked, the examples too. Not a dialog: arrows walk it,
           Esc closes it, a click asks or brings an answer back. -->
      <div
        v-if="menuOpen"
        :id="`${inputId}-menu`"
        class="request-menu"
        data-testid="studio-request-menu"
        @keydown="onMenuKeydown"
      >
        <section v-if="recent.length" class="request-menu-group" :aria-labelledby="`${inputId}-recent`">
          <h3 :id="`${inputId}-recent`" class="request-menu-title">{{ t('studio.request.recent_title') }}</h3>
          <ul>
            <li v-for="(item, index) in recent" :key="item.key">
              <button type="button" class="request-menu-item" :data-testid="`studio-request-recent-${index}`" @click="pickRecent(item)">
                <UIcon name="i-heroicons-clock" class="h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
                <span class="request-menu-text" dir="auto">{{ requestText(item.text) }}</span>
                <span v-if="item.count !== null" class="request-menu-count">{{ formatCount(item.count) }}</span>
              </button>
            </li>
          </ul>
        </section>
        <section v-if="compact && chips.length" class="request-menu-group" :aria-labelledby="`${inputId}-examples`">
          <h3 :id="`${inputId}-examples`" class="request-menu-title">{{ t('studio.request.examples_title') }}</h3>
          <ul>
            <li v-for="chip in chips" :key="chip.key">
              <button type="button" class="request-menu-item" :data-testid="`studio-request-example-${chip.key}`" @click="send(chip.text)">
                <UIcon name="i-heroicons-light-bulb" class="h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
                <span class="request-menu-text" dir="rtl">{{ chip.text }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>
      <p v-if="menuOpen" :id="`${inputId}-menu-hint`" class="sr-only">{{ t('studio.request.menu_hint') }}</p>
    </div>

    <div class="request-meta">
      <!-- A change about what an answer found: said in words, no selection made -->
      <p v-if="changeScope?.count" :id="`${inputId}-scope`" class="request-scope is-change" data-testid="studio-request-change-scope">
        <UIcon name="i-heroicons-arrows-right-left" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <span>{{ t('studio.request.change_scope', { count: formatCount(changeScope.count) }, changeScope.count) }}</span>
        <button
          type="button"
          class="request-scope-clear"
          :aria-label="t('studio.request.change_scope_clear')"
          data-testid="studio-request-change-scope-clear"
          @click="emit('clear-change')"
        >
          {{ t('studio.request.change_scope_cancel') }}
        </button>
      </p>
      <!-- What a request will cover is said only when it is not the whole library: a selection -->
      <p v-else-if="scope?.count" :id="`${inputId}-scope`" class="request-scope" data-testid="studio-request-scope">
        <UIcon name="i-heroicons-cursor-arrow-rays" class="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{{ t(scope.past ? 'studio.request.scope_selected_past' : 'studio.request.scope_selected', { count: formatCount(scope.count) }, scope.count) }}</span>
        <button
          v-if="canExport"
          type="button"
          class="request-scope-clear"
          data-testid="studio-selection-export"
          @click="emit('export')"
        >
          {{ t('studio.selection.export') }}
        </button>
        <button
          type="button"
          class="request-scope-clear"
          data-testid="studio-request-scope-clear"
          @click="emit('clear-scope')"
        >
          {{ t('studio.request.scope_clear') }}
        </button>
      </p>

      <slot name="meta" />

      <!-- The questions to start from, said as plain text on one line; a click asks it.
           While they load the line keeps its height, so the map below does not jump. -->
      <ul v-if="!compact && (chips.length || examplesLoading)" class="request-examples-line" :aria-label="t('studio.request.examples')" :aria-busy="examplesLoading ? 'true' : undefined">
        <li v-for="chip in chips" :key="chip.key">
          <button
            type="button"
            class="request-example max-sm:min-h-11"
            :disabled="disabled || busy"
            :data-testid="`studio-request-chip-${chip.key}`"
            @click="send(chip.text)"
          >
            <span dir="rtl">{{ chip.text }}</span>
          </button>
        </li>
      </ul>
    </div>
  </form>
</template>

<script setup>
/**
 * "מה תרצו לעשות?": the one place a request starts, kept like a search box.
 * What was asked stays in it; "ניקוי" (or Esc) clears the text and brings the
 * calm map back. A question lights the matching forms; a change opens a plan
 * to approve. The examples are real requests over the workspace's own forms; each
 * sends at once, because nothing changes without the plan's approval anyway.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { count as formatNumberLocal, requestText } from '~/lib/studio/format'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  /** `{ count }` when the request is about a selection, else the whole library. */
  scope: { type: Object, default: null },
  /** `{ count }` while a change is being written about an answer's forms. */
  changeScope: { type: Object, default: null },
  total: { type: Number, default: 0 },
  busy: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  placeholder: { type: String, default: '' },
  /** A selection's download is offered here (on a wide screen over the map, where no bar floats). */
  canExport: { type: Boolean, default: false },
  /** Once a question was asked: the examples move from their line into the bar's menu. */
  compact: { type: Boolean, default: false },
  /** The request the page shows; the bar keeps its text, as a search box does. */
  asked: { type: String, default: '' },
  /** Something to clear besides the text: an answer, its light, a change's scope. */
  answered: { type: Boolean, default: false },
  /** The latest questions: `[{ key, text, count, turnId, conversationId }]`. */
  recent: { type: Array, default: () => [] },
  /** The workspace's example questions (texts), at most four. */
  examples: { type: Array, default: () => [] },
  /** They are still on their way: the line keeps its place. */
  examplesLoading: { type: Boolean, default: false },
})

const emit = defineEmits(['submit', 'clear-scope', 'clear-change', 'export', 'reset', 'escape', 'recent'])

const { t, locale } = useI18n()
const inputId = `studio-request-${useId()}`
const form = ref(null)
const input = ref(null)
const text = ref(props.asked)

// The questions to start from: the workspace's own (or the API's generic
// four), each asked whole. Changes are the person's to ask.
const chips = computed(() => props.examples.map((text, index) => ({ key: String(index), text })))

// The bar shows the request being looked at: a new one, one brought back, or none.
watch(() => props.asked, (value) => {
  if (value === text.value) return
  text.value = value ?? ''
  nextTick(grow)
})

const clearable = computed(() => !props.disabled && Boolean(text.value.trim() || props.answered || props.changeScope))

/** The bar holds the question already answered: sending it again would only ask it again. */
const unchanged = computed(() => Boolean(props.asked?.trim()) && text.value.trim() === props.asked.trim() && !props.changeScope)

/** What the person typed and has not sent: the innermost thing "ניקוי" clears. */
const draft = computed(() => Boolean(text.value.trim()) && text.value.trim() !== (props.asked ?? '').trim())

// --- The menu of the empty bar ------------------------------------------------

const focused = ref(false)
const menuClosed = ref(false)
const hasMenu = computed(() => props.recent.length > 0 || (props.compact && chips.value.length > 0))
// Not while a change is being written: the person is typing what to change, not what to ask.
const menuOpen = computed(() => focused.value && !menuClosed.value && !text.value.trim() && hasMenu.value && !props.disabled && !props.changeScope)

/** Focus the field without opening its menu: after "ניקוי", or a request put in the box. */
function focusQuietly() {
  input.value?.focus()
  menuClosed.value = true
}

const describedBy = computed(() => [
  props.changeScope?.count || props.scope?.count ? `${inputId}-scope` : null,
  menuOpen.value ? `${inputId}-menu-hint` : null,
].filter(Boolean).join(' ') || undefined)

function onFocus() {
  focused.value = true
  menuClosed.value = false
}

/** A click in the bar opens its menu again after Esc closed it. */
function onPointerDown() {
  menuClosed.value = false
}

function onFocusOut(event) {
  if (form.value?.contains(event.relatedTarget)) return
  focused.value = false
  showStart()
}

function menuItems() {
  return [...(form.value?.querySelectorAll('.request-menu-item') ?? [])]
}

function openMenuAndFocus(event) {
  if (text.value.trim() || !hasMenu.value) return
  event.preventDefault()
  menuClosed.value = false
  nextTick(() => menuItems()[0]?.focus())
}

function onMenuKeydown(event) {
  const items = menuItems()
  const at = items.indexOf(document.activeElement)
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = event.key === 'ArrowDown' ? at + 1 : at - 1
    if (next < 0) input.value?.focus()
    else items[Math.min(next, items.length - 1)]?.focus()
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    menuClosed.value = true
    input.value?.focus()
  }
}

function pickRecent(item) {
  menuClosed.value = true
  emit('recent', item)
}

// --- Asking and clearing ------------------------------------------------------

onMounted(() => {
  nextTick(grow)
  if (typeof ResizeObserver === 'undefined' || !input.value) return
  fieldObserver = new ResizeObserver(([entry]) => {
    const width = Math.round(entry?.contentRect.width ?? 0)
    if (width === fieldWidth) return
    fieldWidth = width
    grow()
  })
  fieldObserver.observe(input.value)
})

onBeforeUnmount(() => {
  fieldObserver?.disconnect()
})

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

/** The bar grows with its text up to four whole lines; a longer question scrolls inside it, never shown sliced. */
const MAX_LINES = 4
const clipped = ref(false)
function grow() {
  const el = input.value
  if (!el) return
  const style = getComputedStyle(el)
  const lineHeight = Number.parseFloat(style.lineHeight) || 28
  const padding = (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0)
  const max = Math.round(lineHeight * MAX_LINES + padding)
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, max)}px`
  clipped.value = el.scrollHeight > max + 1
}

/** Out of the field (or once sent), the question shows from its start, its end faded when it runs on. */
function showStart() {
  const el = input.value
  if (el) el.scrollTop = 0
}

// The field fits its own text: on mount, and when its width changes.
let fieldObserver = null
let fieldWidth = 0

function send(value) {
  const message = String(value ?? '').trim()
  if (!message || props.disabled || props.busy) return
  // The question stays in the bar, as in a search box.
  text.value = message
  menuClosed.value = true
  nextTick(showStart)
  emit('submit', message)
  nextTick(grow)
}

function submit() {
  if (unchanged.value) return
  send(text.value)
}

/**
 * "ניקוי": the whole view in one click. The text, the answer and its light,
 * the selection and the panel beside the map all go (the page does the rest);
 * a change already running goes on, and the page says where to find it.
 */
function reset() {
  text.value = ''
  emit('reset')
  nextTick(grow)
  // On a touch screen the keyboard would rise over the map it just cleared.
  if (!window.matchMedia?.('(hover: none)').matches) focusQuietly()
  else menuClosed.value = true
}

/**
 * Esc closes the topmost layer only: the menu, then a question being typed
 * (back to the one answered), then the page's own layers one at a time.
 */
function onEscape(event) {
  if (menuOpen.value) {
    event.preventDefault()
    menuClosed.value = true
    return
  }
  if (draft.value && !props.changeScope) {
    event.preventDefault()
    text.value = props.asked ?? ''
    nextTick(grow)
    return
  }
  if (!clearable.value) return
  event.preventDefault()
  emit('escape')
}

/** Puts a request in the box to finish ("שינוי בטפסים האלה…"). */
function prefill(value = '') {
  text.value = value
  nextTick(() => {
    grow()
    focusQuietly()
  })
}

defineExpose({ focus: () => input.value?.focus(), prefill, clear: () => { text.value = ''; nextTick(grow) } })
</script>

<style scoped>
.request-bar {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
}

.request-field {
  display: flex;
  align-items: flex-end;
  gap: 0.625rem;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-xl, 1rem);
  background: var(--color-white, #fff);
  padding: 0.5rem 0.5rem 0.5rem 0.5rem;
  padding-inline-start: 0.875rem;
  box-shadow: var(--shadow-sm);
  transition: border-color 150ms ease-out, box-shadow 150ms ease-out;
}

.request-field:focus-within {
  border-color: var(--color-brand-400);
  box-shadow: 0 0 0 3px var(--color-brand-100), var(--shadow-sm);
}

.request-glyph {
  margin-block-end: 0.625rem;
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  color: var(--color-brand-500);
}

.request-input {
  min-height: 2.75rem;
  flex: 1 1 auto;
  resize: none;
  border: 0;
  background: transparent;
  padding-block: 0.5rem;
  font-size: 1.25rem;
  line-height: 1.75rem;
  color: var(--color-ink-900);
  outline: none;
}

/* A question longer than the bar, out of the field: its start shown, its end faded */
.request-input.is-clipped {
  mask-image: linear-gradient(to bottom, #000 calc(100% - 1.75rem), transparent);
}

.request-input::placeholder {
  color: var(--color-ink-500);
}

/* 16px on a phone: smaller would make the browser zoom in on focus. */
@media (max-width: 639px) {
  .request-input {
    font-size: 1rem;
    line-height: 1.5rem;
  }
}

.request-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1rem;
}

.request-scope {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  color: var(--color-ink-600);
}

.request-scope-clear {
  border-radius: var(--ui-radius);
  font-weight: 500;
  color: var(--color-brand-700);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.request-examples-line {
  display: flex;
  min-width: 0;
  /* One example's height, kept while the workspace's examples load. */
  min-height: 1.75rem;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 1rem;
  /* From a laptop up every example shows whole, on two lines at most: one that does not fit
     goes, never half of one (an example cut inside «המוסד לביטוח לאומי» read as broken). */
  max-height: 4rem;
  overflow: hidden;
  /* Room for a focus ring, at no cost to the layout. */
  padding-block: 0.25rem;
  margin-block: -0.25rem;
}

/* On a phone the line scrolls sideways: its end fades (a mask, so only alpha counts),
   and a cut example reads as more to come. */
@media (max-width: 767.98px) {
  .request-examples-line {
    max-height: none;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    padding-inline-end: 1.5rem;
    mask-image: linear-gradient(to left, transparent, var(--color-white) 1.5rem);
  }

  .request-examples-line:dir(rtl) {
    mask-image: linear-gradient(to right, transparent, var(--color-white) 1.5rem);
  }
}

.request-examples-line > li {
  flex-shrink: 0;
}

.request-example {
  border-radius: 0.25rem;
  padding: 0.125rem 0;
  font-size: 0.8125rem;
  color: var(--color-ink-600);
  white-space: nowrap;
  text-decoration-line: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: color 150ms ease-out, text-decoration-color 150ms ease-out, transform 120ms ease-out;
}

.request-example:hover:not(:disabled) {
  color: var(--color-ink-900);
  text-decoration-color: var(--color-ink-300);
}

.request-example:active:not(:disabled) {
  transform: scale(0.97);
}

.request-example:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.request-example:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.is-disabled .request-field {
  background: var(--color-ink-50);
}

/* Nothing to ask yet (an empty library, or a reader only): the bar is seen, plainly at rest */
.request-bar.is-disabled {
  opacity: 0.6;
}

/* The field and its menu: the menu hangs under the field, over the map. */
.request-anchor {
  position: relative;
}

.request-clear {
  align-self: center;
  color: var(--color-ink-700);
}

/* The empty bar's menu. It opens on focus, often from the keyboard, so it
   is simply there: no entrance to wait for. */
.request-menu {
  position: absolute;
  inset-inline: 0;
  top: calc(100% + 0.375rem);
  z-index: 30;
  display: flex;
  max-height: min(24rem, 60vh);
  flex-direction: column;
  gap: 0.25rem;
  overflow-y: auto;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-xl, 1rem);
  background: var(--color-white, #fff);
  padding: 0.375rem;
  box-shadow: 0 12px 28px -12px rgb(15 23 42 / 0.22), 0 2px 6px rgb(15 23 42 / 0.06);
}

.request-menu-group + .request-menu-group {
  border-top: 1px solid var(--color-ink-100);
  padding-top: 0.25rem;
}

.request-menu-title {
  padding: 0.375rem 0.625rem 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.request-menu-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.625rem;
  border-radius: 0.625rem;
  padding: 0.5rem 0.625rem;
  text-align: start;
  font-size: 0.9375rem;
  color: var(--color-ink-900);
  transition: background-color 120ms ease-out;
}

.request-menu-item:hover,
.request-menu-item:focus-visible {
  background: var(--color-brand-50);
  outline: none;
}

.request-menu-item:focus-visible {
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
}

/* An example or an earlier request is read before it is picked: whole, wrapped */
.request-menu-text {
  min-width: 0;
  flex: 1 1 auto;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.request-menu-count {
  flex-shrink: 0;
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-600);
}

/* A change about an answer's forms: its scope said in words, with the way out. */
.request-scope.is-change {
  color: var(--color-ink-800);
}

.request-scope-x {
  display: inline-flex;
  border-radius: 9999px;
  padding: 0.125rem;
  color: var(--color-ink-600);
  transition: background-color 150ms ease-out, color 150ms ease-out;
}

.request-scope-x:hover {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

.request-scope-x:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .request-menu-item,
  .request-scope-x {
    transition: none;
  }
}
</style>
