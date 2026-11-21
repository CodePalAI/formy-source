<template>
  <div class="space-y-3" data-testid="employees-spot-mapper">
    <!-- Field chips: choose one, then click the place on the page. -->
    <div class="emp-mapper-bar sticky top-28 z-10 sm:top-12 -mx-1 rounded-xl px-1 py-2">
      <div role="toolbar" :aria-label="t('employees.settings.spot_fields_label')" class="flex flex-wrap gap-1.5" @keydown="onToolbarKey">
        <button
          v-for="(field, i) in fields"
          :key="field.key"
          :ref="(el) => (chipEls[i] = el)"
          type="button"
          :tabindex="i === chipFocus ? 0 : -1"
          :aria-pressed="armed === field.key"
          class="emp-chip inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          :class="armed === field.key
            ? 'bg-primary-600 text-white'
            : 'bg-white text-ink-700 ring-1 ring-inset ring-ink-200 hover:bg-ink-50'"
          @click="arm(field.key, i)"
        >
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="countFor(field.key) ? (armed === field.key ? 'bg-white' : 'bg-primary-500') : 'bg-ink-300'"
            aria-hidden="true"
          />
          {{ field.label }}
          <span v-if="countFor(field.key) > 1" class="tabular-nums opacity-80">×{{ countFor(field.key) }}</span>
        </button>
      </div>
      <p class="mt-2 min-h-5 text-xs text-ink-600" aria-live="polite">
        {{ armed ? t('employees.settings.spot_place_hint', { field: labelFor(armed) }) : t('employees.settings.spot_hint') }}
      </p>
    </div>

    <div v-if="loading" class="space-y-4" aria-hidden="true">
      <span v-for="n in 2" :key="n" class="block aspect-[1/1.414] w-full animate-pulse rounded-lg bg-ink-50" />
    </div>

    <div v-else-if="!pages.length" class="rounded-xl bg-ink-50/70 px-4 py-6 text-center text-sm text-ink-600">
      {{ t('employees.settings.spot_no_pages') }}
    </div>

    <ol v-else class="space-y-5" :aria-label="t('employees.settings.spot_pages_label')">
      <li v-for="page in pages" :key="page.number" class="space-y-1.5">
        <p class="text-xs font-medium tabular-nums text-ink-500">{{ t('employees.settings.spot_page', { n: page.number }) }}</p>
        <!-- Page geometry is physical (origin top-left), whatever the reading direction. -->
        <div
          :ref="(el) => (pageEls[page.number] = el)"
          dir="ltr"
          class="emp-page relative w-full select-none overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-ink-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          :class="armed ? 'cursor-crosshair touch-none' : ''"
          :style="{ aspectRatio: `${page.width || 1} / ${page.height || 1.414}` }"
          :role="armed ? 'button' : undefined"
          :tabindex="armed ? 0 : undefined"
          :aria-label="armed ? t('employees.settings.spot_place_on_page', { field: labelFor(armed), n: page.number }) : undefined"
          @pointerdown="onPagePointer($event, page.number)"
          @keydown.enter.prevent="armed && place(page.number, 0.5, 0.5)"
          @keydown.space.prevent="armed && place(page.number, 0.5, 0.5)"
        >
          <img
            :src="page.image_url"
            :alt="t('employees.settings.spot_page', { n: page.number })"
            class="absolute inset-0 h-full w-full object-contain"
            :class="loadedPages[page.number] ? '' : 'opacity-0'"
            draggable="false"
            loading="lazy"
            @load="loadedPages[page.number] = true"
          >
          <span v-if="!loadedPages[page.number]" class="absolute inset-0 animate-pulse bg-ink-50" aria-hidden="true" />

          <TransitionGroup name="emp-spot">
            <div
              v-for="spot in spotsOn(page.number)"
              :key="spot.uid"
              :ref="(el) => (spotEls[spot.uid] = el)"
              role="button"
              tabindex="0"
              :aria-label="t('employees.settings.spot_box_aria', { field: spot.label, n: page.number })"
              :aria-describedby="keysHintId"
              class="emp-spot absolute flex items-start rounded-[3px] focus-visible:outline-none"
              :class="[
                activeUid === spot.uid ? 'is-active' : '',
                dragUid === spot.uid ? 'is-dragging' : '',
              ]"
              :style="boxStyle(spot)"
              @pointerdown.stop="startDrag($event, spot, 'move')"
              @keydown="onSpotKey($event, spot)"
              @focus="activeUid = spot.uid"
            >
              <span dir="rtl" class="emp-spot-label pointer-events-none truncate px-1 text-xs font-medium leading-4">{{ spot.label }}</span>
              <button
                type="button"
                class="emp-spot-remove absolute -top-2.5 -end-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink-900 text-white"
                :aria-label="t('employees.settings.spot_remove', { field: spot.label })"
                @pointerdown.stop
                @click.stop="remove(spot)"
              >
                <UIcon name="i-heroicons-x-mark" class="h-3 w-3" aria-hidden="true" />
              </button>
              <span
                class="emp-spot-handle absolute -bottom-1.5 -end-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-primary-600"
                aria-hidden="true"
                @pointerdown.stop="startDrag($event, spot, 'resize')"
              />
            </div>
          </TransitionGroup>
        </div>
      </li>
    </ol>
    <p :id="keysHintId" class="sr-only">{{ t('employees.settings.spot_keys_hint') }}</p>
  </div>
</template>

<script setup>
/**
 * Where on the contract each of the hire's details goes. HR arms a field
 * chip and clicks the place on the page; a box appears there, to be dragged,
 * resized from its corner, nudged with the arrows (Shift for bigger steps,
 * Alt to resize) and removed with Delete. Spots are fractions of the page.
 */
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'

const DEFAULT_W = 0.22
const DEFAULT_H = 0.026
const MIN = 0.01
const STEP = 0.0025
const BIG_STEP = 0.02

const props = defineProps({
  pages: { type: Array, default: () => [] },
  modelValue: { type: Array, default: () => [] },
  /** `[{key, label}]` the chips offer. */
  fields: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const keysHintId = `emp-spot-keys-${useId()}`

let uidSeq = 0
const spots = ref([])
const armed = ref(null)
const chipFocus = ref(0)
const activeUid = ref(null)
const dragUid = ref(null)
const loadedPages = reactive({})
const chipEls = []
const pageEls = {}
const spotEls = {}
let lastEmitted = null

function round(value) {
  return Math.round(value * 10_000) / 10_000
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

watch(() => props.modelValue, (value) => {
  if (value === lastEmitted) return
  spots.value = (value ?? []).map((spot) => ({ ...spot, uid: ++uidSeq }))
}, { immediate: true })

function commit() {
  lastEmitted = spots.value.map(({ uid: _uid, ...spot }) => ({
    ...spot,
    x: round(spot.x),
    y: round(spot.y),
    w: round(spot.w),
    h: round(spot.h),
  }))
  emit('update:modelValue', lastEmitted)
}

const labels = computed(() => new Map(props.fields.map((field) => [field.key, field.label])))

function labelFor(key) {
  return labels.value.get(key) ?? key
}

function countFor(key) {
  return spots.value.filter((spot) => spot.key === key).length
}

function spotsOn(number) {
  return spots.value.filter((spot) => Number(spot.page) === Number(number))
}

function boxStyle(spot) {
  return {
    left: `${spot.x * 100}%`,
    top: `${spot.y * 100}%`,
    width: `${spot.w * 100}%`,
    height: `${spot.h * 100}%`,
  }
}

function arm(key, index) {
  chipFocus.value = index
  armed.value = armed.value === key ? null : key
}

function onToolbarKey(event) {
  const count = props.fields.length
  if (!count) return
  const isRtl = getComputedStyle(event.currentTarget).direction === 'rtl'
  const forward = isRtl ? 'ArrowLeft' : 'ArrowRight'
  const back = isRtl ? 'ArrowRight' : 'ArrowLeft'
  let next = null
  if (event.key === forward) next = (chipFocus.value + 1) % count
  else if (event.key === back) next = (chipFocus.value - 1 + count) % count
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = count - 1
  else if (event.key === 'Escape' && armed.value) {
    armed.value = null
    return
  }
  if (next === null) return
  event.preventDefault()
  chipFocus.value = next
  chipEls[next]?.focus()
}

function place(pageNumber, cx, cy) {
  const key = armed.value
  if (!key) return
  const spot = {
    key,
    label: labelFor(key),
    page: Number(pageNumber),
    x: clamp(cx - DEFAULT_W / 2, 0, 1 - DEFAULT_W),
    y: clamp(cy - DEFAULT_H / 2, 0, 1 - DEFAULT_H),
    w: DEFAULT_W,
    h: DEFAULT_H,
    uid: ++uidSeq,
  }
  spots.value = [...spots.value, spot]
  armed.value = null
  activeUid.value = spot.uid
  commit()
  nextTick(() => spotEls[spot.uid]?.focus({ preventScroll: true }))
}

function onPagePointer(event, pageNumber) {
  if (!armed.value || event.button > 0) return
  const rect = pageEls[pageNumber]?.getBoundingClientRect()
  if (!rect?.width) return
  place(pageNumber, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height)
}

function remove(spot) {
  const index = spots.value.findIndex((entry) => entry.uid === spot.uid)
  spots.value = spots.value.filter((entry) => entry.uid !== spot.uid)
  commit()
  const next = spots.value[Math.min(index, spots.value.length - 1)]
  if (next) nextTick(() => spotEls[next.uid]?.focus({ preventScroll: true }))
}

/* Dragging and resizing follow the pointer directly: no easing in the loop. */
let drag = null

function startDrag(event, spot, mode) {
  if (event.button > 0) return
  const rect = pageEls[spot.page]?.getBoundingClientRect()
  if (!rect?.width) return
  event.preventDefault()
  activeUid.value = spot.uid
  dragUid.value = spot.uid
  spotEls[spot.uid]?.focus({ preventScroll: true })
  drag = { spot, mode, rect, startX: event.clientX, startY: event.clientY, origin: { x: spot.x, y: spot.y, w: spot.w, h: spot.h }, moved: false }
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
}

function onDragMove(event) {
  if (!drag) return
  const dx = (event.clientX - drag.startX) / drag.rect.width
  const dy = (event.clientY - drag.startY) / drag.rect.height
  const { spot, origin } = drag
  drag.moved = true
  if (drag.mode === 'move') {
    spot.x = clamp(origin.x + dx, 0, 1 - spot.w)
    spot.y = clamp(origin.y + dy, 0, 1 - spot.h)
  } else {
    spot.w = clamp(origin.w + dx, MIN, 1 - spot.x)
    spot.h = clamp(origin.h + dy, MIN, 1 - spot.y)
  }
}

function endDrag() {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', endDrag)
  window.removeEventListener('pointercancel', endDrag)
  if (drag?.moved) commit()
  drag = null
  dragUid.value = null
}

function onSpotKey(event, spot) {
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    remove(spot)
    return
  }
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  const move = moves[event.key]
  if (!move) return
  event.preventDefault()
  const step = event.shiftKey ? BIG_STEP : STEP
  if (event.altKey || event.ctrlKey) {
    spot.w = clamp(spot.w + move[0] * step, MIN, 1 - spot.x)
    spot.h = clamp(spot.h + move[1] * step, MIN, 1 - spot.y)
  } else {
    spot.x = clamp(spot.x + move[0] * step, 0, 1 - spot.w)
    spot.y = clamp(spot.y + move[1] * step, 0, 1 - spot.h)
  }
  commit()
}

onBeforeUnmount(endDrag)
</script>

<style scoped>
.emp-mapper-bar {
  background: var(--color-surface-glass);
  backdrop-filter: saturate(1.6) blur(14px);
  -webkit-backdrop-filter: saturate(1.6) blur(14px);
}

@media (prefers-reduced-transparency: reduce) {
  .emp-mapper-bar {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

.emp-chip {
  transition: transform 90ms var(--ease-out), background-color var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out);
}

.emp-chip:active {
  transform: scale(0.97);
}

.emp-spot {
  background: color-mix(in oklab, var(--color-primary-500) 14%, transparent);
  box-shadow: inset 0 0 0 1px var(--color-primary-600);
  color: var(--color-primary-800);
  cursor: grab;
  touch-action: none;
  transition: box-shadow var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out);
}

.emp-spot.is-active,
.emp-spot:focus-visible {
  background: color-mix(in oklab, var(--color-primary-500) 22%, transparent);
  box-shadow: inset 0 0 0 2px var(--color-primary-600), 0 0 0 3px color-mix(in oklab, var(--color-primary-500) 28%, transparent);
}

.emp-spot.is-dragging {
  cursor: grabbing;
  box-shadow: inset 0 0 0 2px var(--color-primary-700), 0 6px 16px -6px color-mix(in oklab, var(--color-ink-900) 40%, transparent);
}

.emp-spot-label {
  max-width: 100%;
}

.emp-spot-remove,
.emp-spot-handle {
  opacity: 0;
  transition: opacity var(--dur-fast) var(--ease-out);
}

.emp-spot.is-active .emp-spot-remove,
.emp-spot.is-active .emp-spot-handle,
.emp-spot:hover .emp-spot-remove,
.emp-spot:hover .emp-spot-handle,
.emp-spot:focus-within .emp-spot-remove,
.emp-spot:focus-within .emp-spot-handle {
  opacity: 1;
}

@media (hover: none) {
  .emp-spot-remove,
  .emp-spot-handle {
    opacity: 1;
  }
}

.emp-spot-enter-active {
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-spot-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}

.emp-spot-enter-from {
  opacity: 0;
  transform: scale(0.94);
}

.emp-spot-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .emp-chip:active {
    transform: none;
  }

  .emp-spot-enter-from {
    transform: none;
  }
}

@media (prefers-contrast: more) {
  .emp-spot {
    background: color-mix(in oklab, var(--color-primary-500) 24%, white);
    box-shadow: inset 0 0 0 2px var(--color-primary-800);
    color: var(--color-ink-900);
  }
}
</style>
