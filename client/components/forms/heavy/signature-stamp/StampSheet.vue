<template>
  <!--
    The paper the signer composes on: the stamp underneath, the signature on
    top. It is white in both themes because it is what the document shows,
    and it keeps one shape (5:2) on every screen, so what is arranged here is
    what the PDF prints.

    One layer is live at a time. With the stamp live, a press anywhere on the
    paper takes hold of it (a small stamp is hard to hit on a phone): it moves
    1:1 with the finger, keeps the point that was grabbed under it, two
    fingers resize and turn it, and past the edge it resists, then settles
    back on release. With the signature live, the pen draws.
  -->
  <div
    ref="root"
    class="stamp-sheet"
    :class="[`is-${activeLayer}`, { 'is-disabled': disabled, 'is-holding': holding, 'is-movable': Boolean(movableLayer) }]"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerEnd"
    @pointercancel="onPointerEnd"
    @lostpointercapture="onPointerEnd"
    @wheel="onWheel"
  >
    <template
      v-for="layer in imageLayers"
      :key="layer.name"
    >
      <Transition
        name="stamp-item"
        :duration="{ enter: 300, leave: 180 }"
      >
        <div
          v-if="layer.data && shown[layer.name]"
          :key="layer.data.url"
          class="stamp-sheet__item"
          :class="[`stamp-sheet__item--${layer.name}`, { 'is-live': movableLayer === layer.name }]"
          :style="itemStyle(layer.name)"
          :tabindex="movableLayer === layer.name ? 0 : undefined"
          :role="movableLayer === layer.name ? 'application' : undefined"
          :aria-roledescription="movableLayer === layer.name ? layerRole(layer.name) : undefined"
          :aria-label="movableLayer === layer.name ? describe(layer.name) : undefined"
          :aria-describedby="movableLayer === layer.name ? keysId : undefined"
          :aria-hidden="movableLayer === layer.name ? undefined : 'true'"
          @keydown="onItemKeydown(layer.name, $event)"
          @wheel="onItemWheel(layer.name, $event)"
        >
          <img
            :src="layer.data.url"
            alt=""
            draggable="false"
            class="stamp-sheet__image"
            :style="imageStyle(layer.name)"
          >
          <span
            v-if="movableLayer === layer.name"
            class="stamp-sheet__frame"
            aria-hidden="true"
          />
        </div>
      </Transition>
    </template>

    <canvas
      ref="padCanvas"
      class="stamp-sheet__pad"
      :class="{ 'is-drawing': padLive }"
      role="img"
      :aria-label="padLabel || undefined"
    />

    <!--
      The handles live on the sheet rather than on the layer, so they stay on
      the paper and within reach when the layer fills it or sits at an edge.
      Resizing and turning are measured from the layer's centre, so a handle
      pulled in from a corner works just the same.
    -->
    <Transition name="stamp-chrome">
      <div
        v-if="chrome"
        class="stamp-sheet__chrome"
        aria-hidden="true"
      >
        <svg
          v-if="chrome.stem"
          class="stamp-sheet__stem"
          width="100%"
          height="100%"
        >
          <line
            :x1="chrome.stem.x1"
            :y1="chrome.stem.y1"
            :x2="chrome.stem.x2"
            :y2="chrome.stem.y2"
          />
        </svg>
        <span
          v-for="handle in chrome.corners"
          :key="handle.corner"
          class="stamp-sheet__handle stamp-sheet__handle--corner"
          :class="`is-${handle.corner}`"
          :style="handleStyle(handle)"
          @pointerdown.stop="onHandleDown('resize', $event)"
        />
        <span
          class="stamp-sheet__handle stamp-sheet__handle--rotate"
          :style="handleStyle(chrome.rotate)"
          @pointerdown.stop="onHandleDown('rotate', $event)"
        />
      </div>
    </Transition>

    <div
      v-if="$slots.empty"
      class="stamp-sheet__empty"
    >
      <slot name="empty" />
    </div>

    <p
      :id="keysId"
      class="sr-only"
    >
      {{ $t('forms.signatureStamp.sheet.keys') }}
    </p>
  </div>
</template>

<script setup>
import SignaturePad from 'signature_pad'
import { computed, onBeforeUnmount, onMounted, reactive, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { createSpring, prefersReducedMotion } from '~/lib/motion/spring'
import {
  bandedPlacement,
  clampPlacement,
  handlePositions,
  handleRotation,
  keyboardStep,
  normalizeAngle,
  pinchPlacement,
  samePlacement,
  scaleAbout,
  SHEET_RATIO,
  snapRotation,
} from '~/lib/stamps/placement.js'
import { penFor, scaleStrokes } from '~/lib/stamps/stampComposite.js'

const props = defineProps({
  /** `{ url, aspect, placement }`, or null. */
  stamp: { type: Object, default: null },
  /** An uploaded signature, placed like the stamp: `{ url, aspect, placement }`, or null. */
  signatureImage: { type: Object, default: null },
  /** Drawn strokes, in pixels of a sheet `basis` wide. */
  strokes: { type: Array, default: () => [] },
  basis: { type: Number, default: 0 },
  /** 'stamp' or 'signature': which layer the hand acts on. */
  activeLayer: { type: String, default: 'signature' },
  disabled: { type: Boolean, default: false },
  padLabel: { type: String, default: '' },
})

const emit = defineEmits([
  // `{ w, h }`: the sheet's size in CSS pixels, whenever it changes.
  'size',
  // (layer, placement): a gesture, a key or a handle settled somewhere new.
  'placement',
  // (strokes, width): the signer lifted the pen. The strokes are in pixels of
  // a sheet `width` wide.
  'strokes',
  'stroke-begin',
  // (layer): the signer took hold of a layer.
  'press',
  // (layer): Enter on a layer, the signer is done placing it.
  'done',
  // (layer): Delete on a layer.
  'remove',
])

const { t } = useI18n()
const keysId = `stamp-keys-${useId()}`

const root = ref(null)
const padCanvas = ref(null)
const size = reactive({ w: 0, h: 0 })
const holding = ref(false)

/** Where things are this frame. The props are where they settle. */
const shown = reactive({ stamp: null, signature: null })
const lift = reactive({ stamp: 0, signature: 0 })

// The hand on a layer. Declared before the placement watchers below run
// (immediately, when the sheet mounts with a stamp already on it).
let gesture = null
const pointers = new Map()
let samples = []

const imageLayers = computed(() => [
  { name: 'stamp', data: props.stamp },
  { name: 'signature', data: props.signatureImage },
])

const movableLayer = computed(() => {
  if (props.disabled) return null
  if (props.activeLayer === 'stamp' && props.stamp) return 'stamp'
  if (props.activeLayer === 'signature' && props.signatureImage) return 'signature'
  return null
})

const padLive = computed(() => !props.disabled && props.activeLayer === 'signature' && !props.signatureImage)

function layerData(name) {
  return name === 'stamp' ? props.stamp : props.signatureImage
}

function sheet() {
  return { w: size.w || 1, h: size.h || 1 / SHEET_RATIO }
}

// ---------------------------------------------------------------------------
// Springs, one per axis per layer: a stamp caught mid-settle keeps its
// velocity, and a key press, a button or an undo glides rather than jumps.

const springs = { stamp: null, signature: null }
const liftSprings = {
  stamp: createSpring({ value: 0, stiffness: 900, precision: 0.002, onUpdate: v => (lift.stamp = v) }),
  signature: createSpring({ value: 0, stiffness: 900, precision: 0.002, onUpdate: v => (lift.signature = v) }),
}

function springsFor(name) {
  if (springs[name]) return springs[name]
  const make = (key, precision) => createSpring({
    value: shown[name]?.[key] ?? 0,
    stiffness: 420,
    precision,
    onUpdate: (value) => {
      if (shown[name]) shown[name][key] = value
    },
  })
  springs[name] = {
    x: make('x', 0.0004),
    y: make('y', 0.0004),
    w: make('w', 0.0004),
    rotation: make('rotation', 0.05),
  }
  return springs[name]
}

function stopSprings(name) {
  const s = springs[name]
  if (s) Object.values(s).forEach(spring => spring.stop())
}

function glideTo(name, placement, velocity = null) {
  const s = springsFor(name)
  s.x.to(placement.x)
  s.y.to(placement.y)
  s.w.to(placement.w)
  // The short way round: from 179 to -179 is two degrees, not 358.
  s.rotation.to(s.rotation.value + normalizeAngle(placement.rotation - s.rotation.value))
  if (velocity) {
    s.x.kick(velocity.x)
    s.y.kick(velocity.y)
  }
}

function syncLayer(name) {
  const data = layerData(name)
  if (!data?.placement) {
    stopSprings(name)
    springs[name] = null
    shown[name] = null
    return
  }
  if (gesture?.layer === name) return
  if (!shown[name]) {
    shown[name] = { ...data.placement }
    springsFor(name)
    return
  }
  glideTo(name, data.placement)
}

watch(() => props.stamp?.placement, () => syncLayer('stamp'), { immediate: true })
watch(() => props.signatureImage?.placement, () => syncLayer('signature'), { immediate: true })

// ---------------------------------------------------------------------------
// Rendering

let reducedMotion = false

function itemStyle(name) {
  const placement = shown[name]
  const data = layerData(name)
  if (!placement || !data || !size.w) return { visibility: 'hidden' }
  const width = placement.w * size.w
  const height = width / (data.aspect || 1)
  const x = placement.x * size.w - width / 2
  const y = placement.y * size.h - height / 2
  return {
    width: `${width}px`,
    height: `${height}px`,
    transform: `translate3d(${x}px, ${y}px, 0) rotate(${placement.rotation}deg)`,
  }
}

/** The handles of the layer the hand acts on, where they are this frame. */
const chrome = computed(() => {
  const name = movableLayer.value
  const placement = name ? shown[name] : null
  const data = name ? layerData(name) : null
  if (!placement || !data || !size.w) return null
  return handlePositions(placement, data.aspect, size)
})

function handleStyle(point) {
  return { transform: `translate3d(${point.x}px, ${point.y}px, 0) translate(-50%, -50%)` }
}

// Pressed, the layer lifts off the paper a little, so the hand knows it has
// hold of it before anything moves.
function imageStyle(name) {
  const amount = lift[name]
  if (amount < 0.002) return null
  const scale = reducedMotion ? 1 : 1 + 0.03 * amount
  return {
    transform: `scale(${scale})`,
    filter: `drop-shadow(0 ${2 + 6 * amount}px ${4 + 10 * amount}px rgba(15, 23, 42, ${0.22 * amount}))`,
  }
}

function layerRole(name) {
  return name === 'stamp' ? t('forms.signatureStamp.sheet.stampRole') : t('forms.signatureStamp.sheet.signatureRole')
}

function describe(name) {
  const placement = layerData(name)?.placement
  if (!placement) return ''
  return t('forms.signatureStamp.sheet.state', {
    width: Math.round(placement.w * 100),
    rotation: Math.round(normalizeAngle(placement.rotation)),
  })
}

// ---------------------------------------------------------------------------
// The pen

let pad = null
let lastStrokes = null

function cloneStrokes(strokes) {
  return (strokes || []).map(group => ({
    ...group,
    points: (group.points || []).map(point => ({ ...point })),
  }))
}

function setupCanvas() {
  const canvas = padCanvas.value
  if (!canvas || !size.w) return
  const ratio = Math.min(Math.max(window.devicePixelRatio || 1, 1), 3)
  canvas.width = Math.round(size.w * ratio)
  canvas.height = Math.round(size.h * ratio)
  canvas.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0)
}

function applyPen() {
  if (!pad || !size.w) return
  const pen = penFor(size.w)
  pad.minWidth = pen.minWidth
  pad.maxWidth = pen.maxWidth
  pad.penColor = pen.penColor
  pad.velocityFilterWeight = pen.velocityFilterWeight
  pad.throttle = pen.throttle
  pad.minDistance = pen.minDistance
}

function drawStrokes() {
  if (!pad || !size.w) return
  const strokes = props.strokes || []
  if (strokes.length) {
    pad.fromData(scaleStrokes(cloneStrokes(strokes), props.basis || size.w, size.w))
  } else {
    pad.clear()
  }
}

function syncPad() {
  if (!pad) return
  if (padLive.value) pad.on()
  else pad.off()
}

watch(padLive, syncPad)

watch(() => props.strokes, (next) => {
  // What the pen just reported comes back as the prop; it is already drawn.
  if (next === lastStrokes) return
  drawStrokes()
})

// ---------------------------------------------------------------------------
// Size

let observer = null

function measure() {
  const el = root.value
  if (!el) return
  const width = el.clientWidth
  if (!width || Math.abs(width - size.w) < 0.5) return
  size.w = width
  size.h = width / SHEET_RATIO
  emit('size', { w: size.w, h: size.h })
  setupCanvas()
  applyPen()
  // Setting a canvas's size wipes it; the strokes are drawn again for the new
  // width from what the composer holds.
  drawStrokes()
}

onMounted(() => {
  reducedMotion = prefersReducedMotion()
  measure()
  pad = new SignaturePad(padCanvas.value, { ...penFor(size.w || 600), backgroundColor: 'rgba(0,0,0,0)' })
  pad.onBegin = () => emit('stroke-begin')
  pad.onEnd = () => {
    lastStrokes = cloneStrokes(pad.toData())
    emit('strokes', lastStrokes, size.w)
  }
  applyPen()
  lastStrokes = props.strokes
  drawStrokes()
  syncPad()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(() => measure())
    observer.observe(root.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  pad?.off()
  for (const name of ['stamp', 'signature']) {
    stopSprings(name)
    liftSprings[name].stop()
  }
  clearTimeout(wheelTimer)
})

// ---------------------------------------------------------------------------
// Direct manipulation

function toSheet(event) {
  const rect = root.value.getBoundingClientRect()
  const scaleX = rect.width ? size.w / rect.width : 1
  const scaleY = rect.height ? size.h / rect.height : 1
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY }
}

function currentPlacement(name) {
  return shown[name] ? { ...shown[name] } : { ...layerData(name).placement }
}

function press(name) {
  reducedMotion = prefersReducedMotion()
  holding.value = true
  liftSprings[name].to(1)
  emit('press', name)
}

function beginDrag(name, pointer) {
  stopSprings(name)
  const start = currentPlacement(name)
  gesture = { kind: 'drag', layer: name, start, pointer, raw: start }
  samples = [{ t: performance.now(), x: start.x, y: start.y }]
}

function beginPinch(name) {
  stopSprings(name)
  const [a, b] = [...pointers.values()]
  const start = currentPlacement(name)
  gesture = { kind: 'pinch', layer: name, start, points: [a, b], raw: start }
  samples = []
}

function onPointerDown(event) {
  const name = movableLayer.value
  if (!name || event.button > 0) return
  event.preventDefault()
  root.value.setPointerCapture?.(event.pointerId)
  const point = toSheet(event)
  pointers.set(event.pointerId, point)
  if (pointers.size === 1) {
    press(name)
    beginDrag(name, point)
    root.value.querySelector('.stamp-sheet__item.is-live')?.focus({ preventScroll: true })
  } else if (pointers.size === 2) {
    beginPinch(name)
  }
}

function onHandleDown(kind, event) {
  const name = movableLayer.value
  if (!name || event.button > 0) return
  event.preventDefault()
  root.value.setPointerCapture?.(event.pointerId)
  pointers.clear()
  const pointer = toSheet(event)
  pointers.set(event.pointerId, pointer)
  stopSprings(name)
  press(name)
  const start = currentPlacement(name)
  const centre = { x: start.x * size.w, y: start.y * size.h }
  gesture = {
    kind,
    layer: name,
    start,
    pointer,
    distance: Math.max(8, Math.hypot(pointer.x - centre.x, pointer.y - centre.y)),
    raw: start,
  }
  samples = []
}

/** Show `placement` now, resisting past the limits. */
function show(name, placement) {
  const data = layerData(name)
  if (!data) return
  const banded = bandedPlacement(placement, data.aspect, sheet())
  const s = springsFor(name)
  s.x.set(banded.x)
  s.y.set(banded.y)
  s.w.set(banded.w)
  s.rotation.set(banded.rotation)
}

function onPointerMove(event) {
  if (!gesture || !pointers.has(event.pointerId)) return
  event.preventDefault()
  const point = toSheet(event)
  pointers.set(event.pointerId, point)
  const { layer, start } = gesture
  let next = null

  if (gesture.kind === 'drag') {
    next = {
      ...start,
      x: start.x + (point.x - gesture.pointer.x) / size.w,
      y: start.y + (point.y - gesture.pointer.y) / size.h,
    }
  } else if (gesture.kind === 'pinch') {
    if (pointers.size < 2) return
    const [a, b] = [...pointers.values()]
    next = pinchPlacement({ placement: start, points: gesture.points }, [a, b], sheet())
  } else if (gesture.kind === 'rotate') {
    next = { ...start, rotation: snapRotation(handleRotation(start, gesture.pointer, point, sheet()), 2) }
  } else if (gesture.kind === 'resize') {
    const centre = { x: start.x * size.w, y: start.y * size.h }
    next = { ...start, w: start.w * (Math.hypot(point.x - centre.x, point.y - centre.y) / gesture.distance) }
  }
  if (!next) return

  gesture.raw = next
  show(layer, next)
  const now = performance.now()
  samples.push({ t: now, x: shown[layer].x, y: shown[layer].y })
  while (samples.length > 2 && now - samples[0].t > 90) samples.shift()
}

function releaseVelocity() {
  if (samples.length < 2) return null
  const first = samples[0]
  const last = samples[samples.length - 1]
  const dt = (last.t - first.t) / 1000
  if (dt <= 0.008) return null
  return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt }
}

/** Bring a released layer inside the limits, carrying the hand's speed. */
function settle(name, raw, velocity = null) {
  const data = layerData(name)
  if (!data) return
  const target = clampPlacement({ ...raw, rotation: snapRotation(raw.rotation, 2) }, data.aspect, sheet())
  glideTo(name, target, samePlacement(target, raw) ? null : velocity)
  if (!samePlacement(target, data.placement)) emit('placement', name, target)
}

function onPointerEnd(event) {
  if (!pointers.has(event.pointerId)) return
  pointers.delete(event.pointerId)
  if (!gesture) return
  const { layer } = gesture

  if (pointers.size >= 1 && gesture.kind === 'pinch') {
    // One finger stays down: carry on as a drag from where things are now,
    // so lifting a finger never makes the stamp jump.
    const [remaining] = [...pointers.values()]
    beginDrag(layer, remaining)
    return
  }
  if (pointers.size > 0) return

  const raw = gesture.raw
  const velocity = gesture.kind === 'drag' ? releaseVelocity() : null
  gesture = null
  samples = []
  holding.value = false
  liftSprings[layer].to(0)
  settle(layer, raw, velocity)
}

// A wheel over the layer, or a trackpad pinch anywhere on the paper, resizes
// about the pointer. A plain wheel elsewhere still scrolls the page.
let wheelTimer = null
let wheelRaw = null

function wheelResize(name, event) {
  if (!layerData(name)) return
  event.preventDefault()
  stopSprings(name)
  const base = wheelRaw ?? currentPlacement(name)
  const speed = event.ctrlKey ? 0.01 : 0.0018
  const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
  wheelRaw = scaleAbout(base, Math.exp(-delta * speed), toSheet(event), sheet())
  show(name, wheelRaw)
  clearTimeout(wheelTimer)
  wheelTimer = setTimeout(() => {
    const raw = wheelRaw
    wheelRaw = null
    if (raw) settle(name, raw)
  }, 160)
}

function onItemWheel(name, event) {
  if (movableLayer.value !== name || gesture) return
  event.stopPropagation()
  wheelResize(name, event)
}

function onWheel(event) {
  const name = movableLayer.value
  if (!name || gesture || !event.ctrlKey) return
  wheelResize(name, event)
}

function onItemKeydown(name, event) {
  if (movableLayer.value !== name) return
  if (event.key === 'Enter') {
    event.preventDefault()
    emit('done', name)
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    emit('remove', name)
    return
  }
  const data = layerData(name)
  const step = keyboardStep(data.placement, event)
  if (!step) return
  event.preventDefault()
  const target = clampPlacement(step, data.aspect, sheet())
  if (!samePlacement(target, data.placement)) emit('placement', name, target)
}

defineExpose({
  size,
  focusLayer(name) {
    root.value?.querySelector(`.stamp-sheet__item--${name}.is-live`)?.focus({ preventScroll: true })
  },
})
</script>

<style scoped>
.stamp-sheet {
  position: relative;
  width: 100%;
  aspect-ratio: 5 / 2;
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
  color-scheme: light;
  /* A hairline and the small shadow: a sheet of paper resting on the form. */
  box-shadow: 0 0 0 1px var(--color-stroke-strong), var(--shadow-sm);
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}

.stamp-sheet.is-movable {
  touch-action: none;
  cursor: grab;
}

.stamp-sheet.is-holding {
  cursor: grabbing;
}

.stamp-sheet.is-disabled {
  opacity: 0.6;
}

.stamp-sheet__item {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 1;
  transform-origin: center;
  will-change: transform;
  outline: none;
}

.stamp-sheet__item--signature {
  z-index: 2;
}

.stamp-sheet__image {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  transform-origin: center;
}

/* The frame says "this is the part that moves". It is never printed. */
.stamp-sheet__frame {
  position: absolute;
  inset: -6px;
  border: 1.5px dashed color-mix(in oklab, var(--color-form, #2563eb) 75%, transparent);
  border-radius: 6px;
  pointer-events: none;
}

.stamp-sheet__item.is-live:focus-visible .stamp-sheet__frame {
  border-style: solid;
  border-width: 2px;
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--color-form, #2563eb) 30%, transparent);
}

.stamp-sheet__chrome {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
}

.stamp-sheet__handle {
  position: absolute;
  top: 0;
  left: 0;
  display: none;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: #fff;
  border: 2px solid var(--color-form, #2563eb);
  box-shadow: var(--shadow-sm);
  touch-action: none;
  pointer-events: auto;
}

/* A larger hit area around each small handle. */
.stamp-sheet__handle::after {
  content: '';
  position: absolute;
  inset: -10px;
  border-radius: 999px;
}

.stamp-sheet__handle.is-nw,
.stamp-sheet__handle.is-se { cursor: nwse-resize; }

.stamp-sheet__handle.is-ne,
.stamp-sheet__handle.is-sw { cursor: nesw-resize; }

/* Filled, so it reads as the one that turns when it sits among the corners. */
.stamp-sheet__handle--rotate {
  width: 14px;
  height: 14px;
  background: var(--color-form, #2563eb);
  border-color: #fff;
  cursor: grab;
}

.stamp-sheet__stem {
  position: absolute;
  inset: 0;
  display: none;
  overflow: visible;
  pointer-events: none;
}

.stamp-sheet__stem line {
  stroke: color-mix(in oklab, var(--color-form, #2563eb) 75%, transparent);
  stroke-width: 1.5;
}

/* Handles where there is a mouse to aim them; fingers pinch and twist. */
@media (hover: hover) and (pointer: fine) {
  .stamp-sheet__handle,
  .stamp-sheet__stem {
    display: block;
  }
}

.stamp-chrome-enter-active,
.stamp-chrome-leave-active {
  transition: opacity 140ms linear;
}

.stamp-chrome-enter-from,
.stamp-chrome-leave-to {
  opacity: 0;
}

.stamp-sheet__pad {
  position: absolute;
  inset: 0;
  z-index: 3;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.stamp-sheet__pad.is-drawing {
  pointer-events: auto;
  touch-action: none;
  cursor: crosshair;
}

.stamp-sheet__empty {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  pointer-events: none;
}

.stamp-sheet__empty > :deep(*) {
  pointer-events: auto;
}

/* A stamp arrives the way one is pressed onto paper, from a little above,
   and leaves faster than it came. */
.stamp-item-enter-active .stamp-sheet__image {
  transition:
    opacity 180ms cubic-bezier(0.2, 0, 0, 1),
    transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1);
}

.stamp-item-leave-active .stamp-sheet__image {
  transition:
    opacity 160ms cubic-bezier(0.4, 0, 1, 1),
    transform 180ms cubic-bezier(0.4, 0, 1, 1);
}

.stamp-item-enter-from .stamp-sheet__image {
  opacity: 0;
  transform: scale(1.1);
}

.stamp-item-leave-to .stamp-sheet__image {
  opacity: 0;
  transform: scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .stamp-item-enter-from .stamp-sheet__image,
  .stamp-item-leave-to .stamp-sheet__image {
    transform: none;
  }

  .stamp-item-enter-active .stamp-sheet__image,
  .stamp-item-leave-active .stamp-sheet__image {
    transition: opacity 160ms linear;
  }
}
</style>
