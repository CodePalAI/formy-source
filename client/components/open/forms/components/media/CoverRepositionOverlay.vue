<template>
  <div
    ref="root"
    data-testid="cover-reposition-overlay"
    class="absolute inset-0 group/cover touch-none pointer-events-auto"
    :class="isDragging ? 'cursor-grabbing' : 'cursor-grab'"
    role="application"
    tabindex="0"
    :aria-label="t('editor.media.reposition_aria', { x: Math.round(focal.x), y: Math.round(focal.y) })"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @lostpointercapture="onPointerUp"
    @keydown="onKeydown"
    @dragstart.prevent
  >
    <!--
      The affordance, revealed on hover or keyboard focus. It is drawn over the
      image rather than beside it because the thing being adjusted *is* the
      frame underneath: an author repositioning a cover is looking at the crop,
      not at a control.
    -->
    <div
      data-testid="cover-reposition-affordance"
      class="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100 group-focus/cover:opacity-100"
      :class="isDragging ? 'opacity-100' : ''"
      aria-hidden="true"
    >
      <div class="absolute inset-0 bg-black/25" />
      <div class="absolute inset-2 rounded-lg border-2 border-dashed border-white/70" />
      <p
        class="relative inline-flex items-center gap-1.5 rounded-full bg-black/70 px-3 py-1.5 text-xs font-medium text-white shadow-sm"
        dir="auto"
      >
        <UIcon name="i-heroicons-arrows-pointing-out" class="h-4 w-4 shrink-0" />
        <span>{{ isDragging ? positionLabel : t('editor.media.reposition_hint') }}</span>
      </p>
    </div>

    <!--
      Live position for assistive tech. Arrow keys move the image with no
      visual anchor a screen reader can follow, so the percentages are spoken.
    -->
    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>
  </div>
</template>

<script setup>
import { normalizeFocalPoint } from '~/lib/forms/branding.js'

const props = defineProps({
  // The `BlockMediaLayout` image descriptor currently being rendered beneath
  // this overlay — url, focal_point, zoom, brightness, overlay.
  image: { type: Object, required: true },
  // Provided by `FormEditorPreview.vue` as `formy:editor:brandingEdit`.
  // `patchCover(patch)` writes through to the working form, not to the preview
  // snapshot this component is rendered from.
  editor: { type: Object, required: true },
})

const { t } = useI18n()

const root = ref(null)
const isDragging = ref(false)
const announcement = ref('')

const focal = computed(() => normalizeFocalPoint(props.image?.focal_point))

const positionLabel = computed(() => t('editor.media.reposition_position', {
  x: Math.round(focal.value.x),
  y: Math.round(focal.value.y),
}))

const clamp = (value) => Math.max(0, Math.min(100, value))

// A cover focal point is a coarse framing choice, and the raw drag arithmetic
// produces values like 81.33333901829374. Two decimals is finer than a single
// device pixel on any realistic banner, and keeps the stored form payload — and
// the `object-position` string it becomes — readable.
const round = (value) => Math.round(clamp(value) * 100) / 100

/**
 * How far the image can actually travel on each axis, in CSS pixels.
 *
 * With `object-fit: cover` the image is scaled to cover the frame, so exactly
 * one axis normally overflows and the other is flush — `object-position` on a
 * flush axis does nothing at all. Measuring the overflow lets the drag track
 * the cursor 1:1 and lets a locked axis be recognised as locked instead of
 * silently swallowing the gesture.
 *
 * Returns `null` while the image has not reported its intrinsic size yet.
 */
function measureOverflow() {
  const frame = root.value
  const img = frame?.parentElement?.querySelector('img')
  if (!frame || !img || !img.naturalWidth || !img.naturalHeight) return null

  const rect = frame.getBoundingClientRect()
  if (!rect.width || !rect.height) return null

  const zoom = Math.max(1, (Number(props.image?.zoom) || 100) / 100)
  const scale = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight) * zoom
  return {
    x: Math.max(0, (img.naturalWidth * scale) - rect.width),
    y: Math.max(0, (img.naturalHeight * scale) - rect.height),
  }
}

let pointerId = null
let origin = null

function commit(next) {
  const value = { x: round(next.x), y: round(next.y) }
  props.editor.patchCover({ focal_point: value })
  announcement.value = t('editor.media.reposition_position', {
    x: Math.round(value.x),
    y: Math.round(value.y),
  })
}

function onPointerDown(event) {
  // Secondary buttons belong to the browser's own menu.
  if (event.button !== 0) return
  const overflow = measureOverflow()
  if (!overflow) return

  pointerId = event.pointerId
  origin = {
    clientX: event.clientX,
    clientY: event.clientY,
    focal: { ...focal.value },
    overflow,
  }
  isDragging.value = true
  root.value?.setPointerCapture?.(event.pointerId)
  root.value?.focus?.({ preventScroll: true })
  event.preventDefault()
}

function onPointerMove(event) {
  if (!isDragging.value || event.pointerId !== pointerId || !origin) return

  // A `pointerup` is not guaranteed to arrive: releasing the button outside the
  // window, over browser chrome, or while the page loses focus can swallow it,
  // and the capture is then released without a `lostpointercapture` we saw. The
  // drag would stay armed and the next idle hover would fling the cover across
  // the frame. A mouse that reports no button held is no longer dragging.
  if (event.pointerType === 'mouse' && event.buttons === 0) {
    onPointerUp(event)
    return
  }

  event.preventDefault()

  // Dragging right should carry the image right, which means revealing more of
  // its left edge — so the focal percentage moves *against* the pointer.
  const next = { ...origin.focal }
  if (origin.overflow.x > 0) {
    next.x = origin.focal.x - ((event.clientX - origin.clientX) / origin.overflow.x) * 100
  }
  if (origin.overflow.y > 0) {
    next.y = origin.focal.y - ((event.clientY - origin.clientY) / origin.overflow.y) * 100
  }
  commit(next)
}

function onPointerUp(event) {
  if (!isDragging.value) return
  if (event?.pointerId !== undefined && event.pointerId !== pointerId) return
  isDragging.value = false
  if (pointerId !== null) root.value?.releasePointerCapture?.(pointerId)
  pointerId = null
  origin = null
}

/**
 * Keyboard equivalent of the drag. A mouse-only editor control is not an
 * option in a surface that already carries live-region announcements.
 *
 * The arrows move the *image*, exactly as the drag does — pressing Right
 * carries the image right, which reveals more of its left edge and so lowers
 * the focal percentage. Matching the drag matters more than matching the
 * direction the stored number happens to travel: one control cannot answer the
 * same gesture two different ways depending on the input device.
 */
function onKeydown(event) {
  const step = event.shiftKey ? 5 : 1
  const moves = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  }
  const move = moves[event.key]
  if (!move) return
  event.preventDefault()

  // An axis with nothing to reveal cannot move, and announcing a new
  // percentage for it would tell a screen reader about a change that never
  // reached the screen.
  const overflow = measureOverflow()
  if (!overflow) return
  const current = { x: round(focal.value.x), y: round(focal.value.y) }
  const next = { ...current }
  if (move.x && overflow.x > 0) next.x = round(focal.value.x - move.x)
  if (move.y && overflow.y > 0) next.y = round(focal.value.y - move.y)
  if (next.x === current.x && next.y === current.y) return
  commit(next)
}

onBeforeUnmount(() => {
  if (pointerId !== null) root.value?.releasePointerCapture?.(pointerId)
})
</script>
