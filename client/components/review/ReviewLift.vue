<template>
  <Teleport to="body" :disabled="!mobile">
  <div
    ref="root"
    class="lift"
    :class="{ 'lift--mobile': mobile, 'lift--leaving': leaving, 'lift--reduced': reduced }"
    role="dialog"
    aria-modal="true"
    :aria-label="t('review.lift.aria', { page })"
    tabindex="-1"
    data-testid="review-lift"
  >
    <div class="veil" :class="{ 'is-on': veilOn }" aria-hidden="true" @click="close()" />

    <div
      ref="stage"
      class="stage"
      :class="{ 'is-grabbing': dragging }"
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @dblclick="onDoubleClick"
    >
      <div ref="pageEl" class="lift-page" :style="pageStyle" @transitionend.self="onSettled">
        <img v-if="thumb" :src="thumb" alt="" class="layer" draggable="false">
        <canvas ref="canvas" class="layer lift-canvas" :class="{ 'is-drawn': drawn }" aria-hidden="true" />
        <div class="marks" aria-hidden="true" @click="onMarkClick">
          <ReviewReticle
            v-for="place in relatedHere"
            :key="`rel-${place.key}`"
            :bbox="place.bbox"
            :severity="selected?.severity || 'review'"
            lead
          />
          <ReviewReticle
            v-for="mark in pageMarks"
            :key="mark.key"
            :bbox="mark.bbox"
            :severity="mark.severity"
            :number="mark.number"
            :finding-id="mark.id"
            :seen="mark.seen"
            :active="mark.id === selectedId"
            :dim="Boolean(selectedId) && mark.id !== selectedId"
          />
        </div>
      </div>

      <div class="controls" @pointerdown.stop>
        <UButton
          v-if="!mobile"
          color="neutral"
          variant="ghost"
          size="sm"
          class="control"
          icon="i-heroicons-minus"
          :aria-label="t('review.lift.zoom_out')"
          @click="zoomBy(1 / 1.4)"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          class="control"
          :icon="mobile ? 'i-heroicons-arrows-pointing-out' : undefined"
          :label="mobile ? undefined : t('review.lift.fit')"
          :aria-label="t('review.lift.fit')"
          @click="fit(true)"
        />
        <UButton
          v-if="!mobile"
          color="neutral"
          variant="ghost"
          size="sm"
          class="control"
          icon="i-heroicons-plus"
          :aria-label="t('review.lift.zoom_in')"
          @click="zoomBy(1.4)"
        />
        <span v-if="!mobile" class="mx-1 h-4 w-px bg-ink-200" aria-hidden="true" />
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          class="control"
          icon="i-heroicons-chevron-right"
          :disabled="page <= 1"
          :aria-label="t('review.lift.prev_page')"
          @click="emit('page', page - 1)"
        />
        <span class="min-w-16 whitespace-nowrap text-center text-xs tabular-nums text-ink-700">{{ t('review.lift.page_of', { page, total: pageCount }) }}</span>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          class="control"
          icon="i-heroicons-chevron-left"
          :disabled="page >= pageCount"
          :aria-label="t('review.lift.next_page')"
          @click="emit('page', page + 1)"
        />
      </div>
    </div>

    <aside class="card" :class="{ 'is-on': veilOn }" @pointerdown.stop>
      <slot />
    </aside>
  </div>
  </Teleport>
</template>

<script setup>
/**
 * "Lift": a page lifts off the light table into a reading view framed on one
 * finding at about twice its size, with the finding's card docked beside it.
 *
 * The move is a shared-element transition from the sheet's own rectangle
 * (transform and scale only, 420ms ease-in-out); the table dims under a 40%
 * veil. Moving between findings with the keyboard is instant — no animation
 * for keyboard. Esc drops the page back in 200ms. Once a move settles the
 * canvas is drawn again at its final scale, so text stays crisp. With reduced
 * motion the view crossfades instead.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import ReviewReticle from '~/components/review/ReviewReticle.vue'
import { marksOn, placesOf } from '~/lib/review/format'

const props = defineProps({
  page: { type: Number, required: true },
  pageMeta: { type: Object, required: true },
  pageCount: { type: Number, required: true },
  findings: { type: Array, default: () => [] },
  selectedId: { type: String, default: null },
  focus: { type: Object, default: null },
  thumb: { type: String, default: null },
  source: { type: Object, default: null },
  sourceFor: { type: Function, default: null },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
  mobile: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'closed', 'step', 'select', 'page', 'seen'])
const { t } = useI18n()

const LIFT = 'transform 420ms cubic-bezier(0.77, 0, 0.175, 1)'
const DROP = 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1)'
const EASE = 'transform 220ms cubic-bezier(0.23, 1, 0.32, 1)'

const root = ref(null)
const stage = ref(null)
const pageEl = ref(null)
const canvas = ref(null)
const drawn = ref(false)
const veilOn = ref(false)
const leaving = ref(false)
const dragging = ref(false)
const reduced = ref(false)
const size = reactive({ w: 0, h: 0 })
const cam = reactive({ tx: 0, ty: 0, zoom: 1 })
const renderZoom = ref(1)
const transition = ref('none')
const fading = ref(false)
// The help launcher steps aside while a page is lifted (the shared state the pricing cards use too).
const supportSuppressed = useState('support-launcher-suppressed', () => false)
let resizer = null
let settleTimer = null
let returnFocus = null
let drag = null
let drawnFor = null

const pageW = computed(() => Number(props.pageMeta?.width) || 595)
const pageH = computed(() => Number(props.pageMeta?.height) || 842)
const pageMarks = computed(() => marksOn(props.findings, props.page))
const selected = computed(() => props.findings.find((f) => f.id === props.selectedId) || null)
const relatedHere = computed(() => (selected.value?.related || [])
  .filter((place) => place.page === props.page && Array.isArray(place.bbox))
  .map((place) => ({ ...place, key: place.bbox.join('-') })))

const pageStyle = computed(() => ({
  width: `${pageW.value * renderZoom.value}px`,
  height: `${pageH.value * renderZoom.value}px`,
  transform: `translate3d(${cam.tx}px, ${cam.ty}px, 0) scale(${cam.zoom / renderZoom.value})`,
  transition: transition.value,
  opacity: fading.value ? 0 : 1,
}))

function fitZoom() {
  const pad = props.mobile ? 16 : 48
  return Math.max(0.1, Math.min((size.w - pad) / pageW.value, (size.h - pad) / pageH.value))
}

/** Where the camera should be to frame a box (0..1000) — or the whole page. */
function cameraFor(bbox) {
  const fit = fitZoom()
  if (!Array.isArray(bbox)) {
    return { zoom: fit, tx: (size.w - pageW.value * fit) / 2, ty: Math.max(16, (size.h - pageH.value * fit) / 2) }
  }
  const [x0, y0, x1, y1] = bbox
  const bw = Math.max(12, ((x1 - x0) / 1000) * pageW.value)
  const bh = Math.max(8, ((y1 - y0) / 1000) * pageH.value)
  const zoom = Math.min(Math.max(Math.min((size.w * 0.55) / bw, (size.h * 0.4) / bh), fit * 1.6), fit * 3.2)
  const cx = ((x0 + x1) / 2000) * pageW.value
  const cy = ((y0 + y1) / 2000) * pageH.value
  return clampCamera({ zoom, tx: size.w / 2 - cx * zoom, ty: size.h * 0.44 - cy * zoom })
}

function clampCamera(camera) {
  const w = pageW.value * camera.zoom
  const h = pageH.value * camera.zoom
  const margin = 24
  const tx = w <= size.w - margin * 2 ? (size.w - w) / 2 : Math.min(margin, Math.max(size.w - w - margin, camera.tx))
  const ty = h <= size.h - margin * 2 ? (size.h - h) / 2 : Math.min(margin, Math.max(size.h - h - margin, camera.ty))
  return { zoom: camera.zoom, tx, ty }
}

function move(camera, how = 'none', { settle = true } = {}) {
  transition.value = reduced.value && how !== 'none' ? 'none' : how
  cam.zoom = camera.zoom
  cam.tx = camera.tx
  cam.ty = camera.ty
  clearTimeout(settleTimer)
  if (settle) settleTimer = setTimeout(onSettled, how === 'none' ? 60 : 480)
}

/** After a move: draw the canvas again at the final scale if it changed. */
function onSettled() {
  clearTimeout(settleTimer)
  if (leaving.value) return
  transition.value = 'none'
  const key = `${props.page}@${cam.zoom.toFixed(3)}`
  if (Math.abs(cam.zoom / renderZoom.value - 1) > 0.04) renderZoom.value = cam.zoom
  if (drawnFor !== key) draw()
}

function draw() {
  if (!props.pdfReady || !props.render || !canvas.value) return
  const index = props.page
  const target = renderZoom.value
  drawnFor = `${index}@${cam.zoom.toFixed(3)}`
  props.render(canvas.value, index, { cssWidth: pageW.value * target }).then((ok) => {
    if (ok && index === props.page) drawn.value = true
  }).catch(() => {})
}

/** Show the sheet's own pixels at once, so the lift never starts blank. */
function borrowSheet(el) {
  const source = el?.querySelector?.('canvas')
  if (!canvas.value || !source?.width) return
  canvas.value.width = source.width
  canvas.value.height = source.height
  canvas.value.getContext('2d').drawImage(source, 0, 0)
  drawn.value = true
}

function rectOf(el) {
  if (!el || !stage.value) return null
  const r = el.getBoundingClientRect()
  const s = stage.value.getBoundingClientRect()
  if (!r.width || r.bottom < s.top || r.top > s.bottom) return null
  return { x: r.left - s.left, y: r.top - s.top, w: r.width }
}

function measure() {
  const r = stage.value?.getBoundingClientRect()
  size.w = r?.width || 800
  size.h = r?.height || 600
}

function target() {
  // The selected finding's mark on this page (a finding may have several places).
  const here = placesOf(selected.value).find((place) => place.page === props.page)
  return cameraFor(props.focus?.bbox ?? here?.bbox ?? (selected.value?.page === props.page ? selected.value?.bbox : null) ?? null)
}

function open() {
  measure()
  const final = target()
  renderZoom.value = final.zoom
  const from = rectOf(props.source)
  if (from && !reduced.value) {
    borrowSheet(props.source)
    move({ zoom: from.w / pageW.value, tx: from.x, ty: from.y }, 'none', { settle: false })
    nextTick(() => {
      pageEl.value?.getBoundingClientRect()
      requestAnimationFrame(() => {
        veilOn.value = true
        move(final, LIFT)
      })
    })
  } else {
    move(final, 'none')
    requestAnimationFrame(() => { veilOn.value = true })
  }
}

function close() {
  if (leaving.value) return
  leaving.value = true
  veilOn.value = false
  const sourceEl = props.sourceFor?.(props.page) ?? null
  const to = rectOf(sourceEl)
  if (to && !reduced.value) {
    transition.value = DROP
    cam.zoom = to.w / pageW.value
    cam.tx = to.x
    cam.ty = to.y
  } else {
    // Nowhere to drop back to (a folded page, reduced motion): it fades where it is.
    transition.value = 'opacity 150ms ease-out'
    fading.value = true
  }
  emit('close')
  setTimeout(() => emit('closed', returnFocus), reduced.value || !to ? 150 : 200)
}

function zoomAround(factor, px, py, how = EASE) {
  const fit = fitZoom()
  const zoom = Math.min(Math.max(cam.zoom * factor, fit * 0.6), fit * 6)
  const k = zoom / cam.zoom
  move(clampCamera({ zoom, tx: px - (px - cam.tx) * k, ty: py - (py - cam.ty) * k }), how)
}

function zoomBy(factor) {
  zoomAround(factor, size.w / 2, size.h / 2)
}

function fit(animated = false) {
  move(cameraFor(null), animated ? EASE : 'none')
}

function onWheel(event) {
  if (event.ctrlKey || event.metaKey) {
    const s = stage.value.getBoundingClientRect()
    zoomAround(Math.exp(-event.deltaY * 0.0022), event.clientX - s.left, event.clientY - s.top, 'none')
    return
  }
  move(clampCamera({ zoom: cam.zoom, tx: cam.tx - event.deltaX, ty: cam.ty - event.deltaY }), 'none')
}

const pointers = new Map()
let pinch = null

function onPointerDown(event) {
  if (event.button !== 0 || event.target.closest?.('[data-finding-id]')) return
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  stage.value.setPointerCapture?.(event.pointerId)
  if (pointers.size === 1) {
    drag = { x: event.clientX, y: event.clientY, tx: cam.tx, ty: cam.ty, moved: false }
    stage.value.addEventListener('pointermove', onPointerMove)
    stage.value.addEventListener('pointerup', onPointerUp)
    stage.value.addEventListener('pointercancel', onPointerUp)
  } else if (pointers.size === 2) {
    // Two fingers: pinch to zoom around the point between them.
    const [a, b] = [...pointers.values()]
    pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
    drag = null
  }
}

function onPointerMove(event) {
  if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()]
    const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1
    const s = stage.value.getBoundingClientRect()
    zoomAround(distance / pinch.distance, (a.x + b.x) / 2 - s.left, (a.y + b.y) / 2 - s.top, 'none')
    pinch.distance = distance
    return
  }
  if (!drag) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 4) return
  drag.moved = true
  dragging.value = true
  transition.value = 'none'
  const next = clampCamera({ zoom: cam.zoom, tx: drag.tx + dx, ty: drag.ty + dy })
  cam.tx = next.tx
  cam.ty = next.ty
}

function onPointerUp(event) {
  pointers.delete(event?.pointerId)
  if (pointers.size < 2) pinch = null
  if (pointers.size > 0) return
  stage.value?.removeEventListener('pointermove', onPointerMove)
  stage.value?.removeEventListener('pointerup', onPointerUp)
  stage.value?.removeEventListener('pointercancel', onPointerUp)
  dragging.value = false
  drag = null
}

function onDoubleClick(event) {
  const s = stage.value.getBoundingClientRect()
  if (cam.zoom > fitZoom() * 1.25) fit(true)
  else zoomAround(2.2, event.clientX - s.left, event.clientY - s.top)
}

function onMarkClick(event) {
  const id = event.target.closest?.('[data-finding-id]')?.dataset.findingId
  if (id) emit('select', id)
}

function onKey(event) {
  if (leaving.value || event.defaultPrevented) return
  if (event.target.closest?.('[role="radiogroup"]')) return
  if (event.target.closest?.('textarea, input, select, [contenteditable="true"]')) {
    if (event.key === 'Escape') event.target.blur()
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return
  switch (event.key) {
    case 'Escape':
      event.preventDefault()
      close()
      break
    case 'ArrowDown':
    case 'j':
      event.preventDefault()
      emit('step', 1)
      break
    case 'ArrowUp':
    case 'k':
      event.preventDefault()
      emit('step', -1)
      break
    case 'x':
      if (selected.value) emit('seen', selected.value)
      break
    case '+':
    case '=':
      zoomBy(1.4)
      break
    case '-':
      zoomBy(1 / 1.4)
      break
    case '0':
      fit(true)
      break
  }
}

// A different finding or page: the camera jumps there at once (no animation for keyboard).
watch(() => [props.selectedId, props.page, props.focus], ([, pageNow], [, pageBefore]) => {
  if (leaving.value) return
  if (pageNow !== pageBefore) {
    drawn.value = false
    drawnFor = null
  }
  measure()
  const final = target()
  renderZoom.value = final.zoom
  move(final, 'none')
})

watch(() => props.pdfReady, (ready) => { if (ready) draw() })

onMounted(() => {
  // While a page is lifted, the app's floating helpers (support, admin plan
  // switcher) stay out of the reading view.
  document.body.classList.add('review-lift-open')
  supportSuppressed.value = true
  // The lift is modal: its keys work wherever focus is (a removed button
  // drops focus to the body; the table behind is inert).
  window.addEventListener('keydown', onKey)
  reduced.value = matchMedia('(prefers-reduced-motion: reduce)').matches
  returnFocus = document.activeElement
  root.value?.focus({ preventScroll: true })
  open()
  resizer = new ResizeObserver(() => {
    if (leaving.value) return
    const before = { ...size }
    measure()
    if (Math.abs(before.w - size.w) > 2 || Math.abs(before.h - size.h) > 2) move(clampCamera({ ...cam }), 'none')
  })
  resizer.observe(stage.value)
})

onBeforeUnmount(() => {
  document.body.classList.remove('review-lift-open')
  supportSuppressed.value = false
  window.removeEventListener('keydown', onKey)
  resizer?.disconnect()
  clearTimeout(settleTimer)
  stage.value?.removeEventListener('pointermove', onPointerMove)
  stage.value?.removeEventListener('pointerup', onPointerUp)
  stage.value?.removeEventListener('pointercancel', onPointerUp)
})

defineExpose({ close })
</script>

<style scoped>
.lift {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  outline: none;
}

.veil {
  position: absolute;
  inset: 0;
  background: rgb(21 21 28 / 0.4);
  opacity: 0;
  transition: opacity 320ms cubic-bezier(0.77, 0, 0.175, 1);
}

.veil.is-on {
  opacity: 1;
}

.lift--leaving .veil {
  transition-duration: 200ms;
  transition-timing-function: cubic-bezier(0.23, 1, 0.32, 1);
}

/* The page and its controls take the table's side; the card docks where the course card was. */
.stage {
  position: relative;
  order: 2;
  flex: 1;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
}

.stage.is-grabbing {
  cursor: grabbing;
}

.lift-page {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9), var(--shadow-pop);
  will-change: transform;
}

.layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  user-select: none;
  pointer-events: none;
}

.lift-canvas {
  opacity: 0;
}

.lift-canvas.is-drawn {
  opacity: 1;
}

.marks {
  position: absolute;
  inset: 0;
}

.marks :deep(.reticle) {
  --tag-size: 20px;
  cursor: pointer;
}

.controls {
  position: absolute;
  bottom: 16px;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  border-radius: var(--radius-full);
  background: rgb(255 255 255 / 0.96);
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9), var(--shadow-md);
  transform: translateX(-50%);
  cursor: default;
}

.controls :deep(.control) {
  min-width: 44px;
  min-height: 44px;
  justify-content: center;
}

.card {
  position: relative;
  order: 1;
  z-index: 1;
  width: 380px;
  flex: none;
  overflow-y: auto;
  border-inline-end: 1px solid rgb(198 212 229 / 0.7);
  background: #fff;
  opacity: 0;
  transform: translateX(12px);
  transition: opacity 240ms cubic-bezier(0.23, 1, 0.32, 1) 120ms, transform 240ms cubic-bezier(0.23, 1, 0.32, 1) 120ms;
}

[dir='ltr'] .card {
  transform: translateX(-12px);
}

.card.is-on {
  opacity: 1;
  transform: none;
}

.lift--leaving .card {
  transition-delay: 0ms;
  transition-duration: 150ms;
}

.lift--reduced .card,
.lift--reduced .veil {
  transform: none;
  transition: opacity 150ms ease-out;
}

/* Reduced motion: the page does not fly; it fades in where it lands. */
.lift--reduced .lift-page {
  animation: lift-fade 150ms ease-out both;
}

@keyframes lift-fade {
  from {
    opacity: 0;
  }
}

/* Phone: the page full screen, the card a bottom sheet. */
.lift--mobile {
  position: fixed;
  z-index: 60;
  flex-direction: column;
}

.lift--mobile .veil {
  background: rgb(21 21 28 / 0.55);
}

.lift--mobile .stage {
  order: 1;
  flex: 1 1 52%;
}

.lift--mobile .card {
  order: 2;
  width: 100%;
  flex: 0 1 48%;
  max-height: 48dvh;
  border-inline-end: 0;
  border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  box-shadow: var(--shadow-pop);
  transform: translateY(24px);
}

.lift--mobile .card.is-on {
  transform: none;
}

.lift--mobile .controls {
  bottom: 10px;
}
</style>

<style>
body.review-lift-open #admin-actions {
  display: none;
}
</style>
