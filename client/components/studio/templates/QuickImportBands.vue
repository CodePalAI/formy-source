<template>
  <!-- The source page, large, with its header and footer lit; each band's inner edge is dragged, or moved with the arrow keys -->
  <div
    ref="page"
    class="bands-page"
    :class="{ 'is-dragging': dragging, 'is-outside': labelsOutside }"
    :style="{ aspectRatio: `${width} / ${height}` }"
    dir="ltr"
    data-testid="studio-template-import-page"
  >
    <img :src="url" :alt="alt" class="bands-image" draggable="false" data-testid="studio-template-import-page-image">

    <!-- A strip is one band, whole: the header, or the footer when said so -->
    <div v-if="whole" class="band is-whole" :class="{ 'is-lit': lit === bands.imageRole }" aria-hidden="true">
      <span class="band-label">{{ t(`studio.templates.builder.groups.${bands.imageRole}`) }}</span>
    </div>

    <template v-else>
      <div
        v-for="which in BANDS"
        :key="which"
        class="band"
        :class="[`is-${which}`, { 'is-off': !inUse(which), 'is-lit': lit === which, 'is-folded': folded(which) }]"
        :style="bandStyle(which)"
        aria-hidden="true"
        :data-testid="`studio-template-import-band-${which}`"
      >
        <!-- Named beside the page where there is room; on a narrow page the rows under it name the bands -->
        <span v-if="!folded(which) && labelsOutside" class="band-label">{{ t(`studio.templates.builder.groups.${which}`) }}</span>
      </div>

      <!-- Each band's two edges: the inner one, where the body begins, and the outer one, at the page's own edge -->
      <div
        v-for="edge in visibleEdges"
        :key="edge.key"
        class="edge"
        :class="[`is-${edge.band}`, `is-${edge.side}`, { 'is-off': !inUse(edge.band), 'is-folded': folded(edge.band), 'is-moved': edge.side === 'outer' && moved(edge.band), 'is-active': active === edge.key }]"
        :style="{ top: edgeTop(edge) }"
        role="slider"
        tabindex="0"
        aria-orientation="vertical"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(edgeAt(edge) * 100)"
        :aria-valuetext="t('studio.templates.import.edge_value', { value: Math.round(edgeAt(edge) * 100) })"
        :aria-label="t(`studio.templates.import.edge_${edge.band}_${edge.side}`)"
        :data-testid="`studio-template-import-edge-${edge.band}${edge.side === 'outer' ? '-outer' : ''}`"
        @pointerdown="startDrag(edge, $event)"
        @keydown="onKey(edge, $event)"
        @focus="emit('light', edge.band)"
        @blur="emit('light', null)"
        @pointerenter="emit('light', edge.band)"
        @pointerleave="dragging ? null : emit('light', null)"
      >
        <span class="edge-line" aria-hidden="true" />
        <span class="edge-grip" aria-hidden="true">
          <UIcon name="i-heroicons-chevron-up-down-20-solid" class="edge-icon" />
        </span>
        <!-- A band not found is folded against its edge of the page, waiting to be dragged open -->
        <span v-if="edge.side === 'inner' && folded(edge.band)" class="edge-hint" aria-hidden="true">
          {{ t(edge.band === 'header' ? 'studio.templates.import.drag_hint_down' : 'studio.templates.import.drag_hint_up') }}
        </span>
      </div>
    </template>
  </div>
</template>

<script setup>
/**
 * The import sheet's page: the source's page with its two bands lit. Each
 * band's inner edge (the header's foot, the footer's top) is a vertical
 * slider: dragged with a pointer or a finger, or moved with the arrow keys
 * (Shift and Page Up/Down for larger steps). The page is laid out left to
 * right whatever the reading direction: the bands are fractions of it.
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import { EDGE_STEP, EDGE_STEP_LARGE, FOOTER_MIN, HEADER_MAX, bandInUse, bandMarked, innerEdge, moveEdge, moveOuterEdge, outerEdge } from '~/lib/studio/templateImport'

const BANDS = ['header', 'footer']
const EDGES = [
  { key: 'header-outer', band: 'header', side: 'outer' },
  { key: 'header-inner', band: 'header', side: 'inner' },
  { key: 'footer-inner', band: 'footer', side: 'inner' },
  { key: 'footer-outer', band: 'footer', side: 'outer' },
]

const props = defineProps({
  url: { type: String, required: true },
  width: { type: Number, default: 595 },
  height: { type: Number, default: 842 },
  /** The source is one band, whole (a strip): no edges to move. */
  whole: { type: Boolean, default: false },
  bands: { type: Object, required: true },
  /** The band lit from the controls beside the page. */
  lit: { type: String, default: null },
  /** The bands' names beside the page, in its margin, so nothing covers what the person is checking. */
  labelsOutside: { type: Boolean, default: false },
  alt: { type: String, default: '' },
})

const emit = defineEmits(['update:bands', 'light'])

const { t } = useI18n()

const page = ref(null)
const dragging = ref(false)
const active = ref(null)

function percent(value) {
  return `${(Math.max(0, Math.min(1, Number(value))) * 100).toFixed(3)}%`
}

function inUse(which) {
  return bandInUse(props.bands, which)
}

function folded(which) {
  return !bandMarked(props.bands[which])
}

/** A folded band has no outer edge to move: only its inner one, to drag it open. */
const visibleEdges = computed(() => EDGES.filter(edge => edge.side === 'inner' || !folded(edge.band)))

function edgeAt(edge) {
  return edge.side === 'outer' ? outerEdge(props.bands, edge.band) : innerEdge(props.bands, edge.band)
}

/** An outer edge moved in from the page's own edge. */
function moved(which) {
  return which === 'header' ? props.bands.header.y0 > 0.002 : props.bands.footer.y1 < 0.998
}

/**
 * The edge's place on the page. An inner edge's grip is kept inside the page
 * at the page's own edges; an outer edge stays on the band's outer edge, its
 * grip outside the band, clear of what the band holds (a page number at the
 * page's foot).
 */
function edgeTop(edge) {
  const at = percent(edgeAt(edge))
  if (edge.side === 'outer') return at
  return edge.band === 'header' ? `max(0.875rem, ${at})` : `min(calc(100% - 0.875rem), ${at})`
}

function bandStyle(which) {
  const band = props.bands[which]
  return { top: percent(band.y0), height: percent(band.y1 - band.y0) }
}

function move(edge, at) {
  emit('update:bands', edge.side === 'outer' ? moveOuterEdge(props.bands, edge.band, at) : moveEdge(props.bands, edge.band, at))
}

// --- A pointer or a finger ------------------------------------------------------

let pointerId = null
let target = null

function pointerAt(event) {
  const rect = page.value?.getBoundingClientRect()
  if (!rect || !rect.height) return null
  return (event.clientY - rect.top) / rect.height
}

let dragged = null

function startDrag(edge, event) {
  if (event.button !== undefined && event.button !== 0) return
  // One finger at a time: a second one does not take over the edge
  if (dragging.value) return
  event.preventDefault()
  event.currentTarget?.focus?.({ preventScroll: true })
  dragging.value = true
  active.value = edge.key
  dragged = edge
  pointerId = event.pointerId
  target = event.currentTarget
  target?.setPointerCapture?.(pointerId)
  // On the window: the edge may leave the page while it is dragged, and the drag must still end
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', endDrag)
  window.addEventListener('pointercancel', endDrag)
}

function onMove(event) {
  if (event.pointerId !== pointerId || !dragged) return
  const at = pointerAt(event)
  if (at !== null) move(dragged, at)
}

function endDrag(event) {
  if (event && event.pointerId !== pointerId) return
  if (target?.isConnected && target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId)
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', endDrag)
    window.removeEventListener('pointercancel', endDrag)
  }
  dragging.value = false
  active.value = null
  dragged = null
  pointerId = null
  target = null
}

onBeforeUnmount(() => endDrag())

// --- The keyboard ---------------------------------------------------------------

function onKey(edge, event) {
  const at = edgeAt(edge)
  const step = event.shiftKey ? EDGE_STEP_LARGE : EDGE_STEP
  const ends = edge.side === 'outer'
    ? (edge.band === 'header' ? [0, props.bands.header.y1] : [props.bands.footer.y0, 1])
    : (edge.band === 'header' ? [0, HEADER_MAX] : [FOOTER_MIN, 1])
  const steps = {
    ArrowDown: at + step,
    ArrowUp: at - step,
    PageDown: at + EDGE_STEP_LARGE,
    PageUp: at - EDGE_STEP_LARGE,
    Home: ends[0],
    End: ends[1],
  }
  if (!(event.key in steps)) return
  event.preventDefault()
  move(edge, steps[event.key])
}
</script>

<style scoped>
.bands-page {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  position: relative;
  width: 100%;
  border-radius: var(--radius-xs);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
  user-select: none;
}

.bands-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: inherit;
}

/* A band in use: the brand's quiet tint and a hairline; one left out: only its outline, dashed */
.band {
  position: absolute;
  inset-inline: 0;
  background: color-mix(in oklab, var(--color-brand-500) 10%, transparent);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
  transition: background-color 150ms ease, box-shadow 150ms ease;
  pointer-events: none;
}

.band.is-off {
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--color-ink-300);
  outline: 1px dashed var(--color-ink-300);
  outline-offset: -1px;
}

.band.is-lit:not(.is-off) {
  background: color-mix(in oklab, var(--color-brand-500) 16%, transparent);
}

.band.is-folded {
  box-shadow: none;
  outline: none;
}

.band.is-whole {
  inset: 0;
}

/* The band's name sits inside it at the reading's start, clear of the edge it names */
.band-label {
  position: absolute;
  right: 0.5rem;
  border-radius: var(--radius-full);
  background: var(--color-brand-600);
  padding: 0.0625rem 0.5rem;
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  color: #fff;
}

.band.is-header .band-label {
  bottom: 0.375rem;
}

/* A strip is all band: its name sits just above it, clear of the letterhead it names */
.band.is-whole .band-label {
  bottom: calc(100% + 0.375rem);
  right: 0;
}

.band.is-footer .band-label {
  top: 0.375rem;
}

.band.is-off .band-label {
  background: var(--color-ink-500);
}

/* Beside the page, at the reading's start, level with its band */
.bands-page.is-outside .band-label {
  top: 50%;
  bottom: auto;
  right: auto;
  left: calc(100% + 0.75rem);
  transform: translateY(-50%);
}

/* The edge: a line across the page and a grip, with a tall hit area for a finger */
.edge {
  position: absolute;
  inset-inline: 0;
  z-index: 2;
  height: 2.75rem;
  transform: translateY(-50%);
  cursor: ns-resize;
  touch-action: none;
  outline: none;
}

.edge-line {
  position: absolute;
  inset-inline: 0;
  top: 50%;
  height: 2px;
  transform: translateY(-50%);
  background: var(--color-brand-600);
  transition: background-color 150ms ease;
}

.edge.is-off .edge-line {
  background: var(--color-ink-400);
}

.edge.is-folded .edge-line {
  background: transparent;
}

/* An outer edge at the page's own edge shows only its grip; moved in, its line too */
.edge.is-outer .edge-line {
  height: 1.5px;
  background: transparent;
}

.edge.is-outer.is-moved .edge-line {
  background: var(--color-brand-600);
}

.edge.is-outer.is-off.is-moved .edge-line {
  background: var(--color-ink-400);
}

.edge-icon {
  height: 0.875rem;
  width: 0.875rem;
}

.edge-grip {
  --grip-y: -50%;
  position: absolute;
  top: 50%;
  left: 50%;
  display: inline-flex;
  height: 1.375rem;
  width: 2.75rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-full);
  background: #fff;
  color: var(--color-brand-700);
  box-shadow: 0 0 0 1.5px var(--color-brand-600), var(--shadow-sm);
  transform: translate(-50%, var(--grip-y));
  transition: transform 160ms var(--ease-out), box-shadow 150ms ease, color 150ms ease;
}

.edge.is-off .edge-grip {
  color: var(--color-ink-600);
  box-shadow: 0 0 0 1px var(--color-ink-300), var(--shadow-sm);
}

/* The outer edge's grip: smaller, toward the page's left, clear of the inner one and of the names */
.edge.is-outer {
  height: 2.25rem;
}

.edge.is-outer .edge-grip {
  left: 18%;
  height: 1.125rem;
  width: 2rem;
  box-shadow: 0 0 0 1px var(--color-brand-400), var(--shadow-sm);
}

/* ...and outside its band, touching the band's outer edge: above the header, below the footer */
.edge.is-header.is-outer .edge-grip {
  --grip-y: calc(-100% + 0.1875rem);
}

.edge.is-footer.is-outer .edge-grip {
  --grip-y: -0.1875rem;
}

.edge.is-outer .edge-icon {
  height: 0.75rem;
  width: 0.75rem;
}

.edge:active .edge-grip,
.edge.is-active .edge-grip {
  transform: translate(-50%, var(--grip-y)) scale(0.97);
}

.edge:focus-visible .edge-grip {
  box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--color-brand-500), var(--shadow-sm);
}

@media (hover: hover) and (pointer: fine) {
  .edge:hover .edge-grip {
    box-shadow: 0 0 0 2px var(--color-brand-600), var(--shadow-sm);
  }
}

/* A folded band's hint points the way to drag */
.edge-hint {
  position: absolute;
  left: calc(50% + 1.75rem);
  top: 50%;
  transform: translateY(-50%);
  border-radius: var(--radius-full);
  background: var(--color-ink-800);
  padding: 0.0625rem 0.5rem;
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  color: #fff;
  pointer-events: none;
}

.is-dragging,
.is-dragging .edge {
  cursor: ns-resize;
}

.is-dragging .band {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .band,
  .edge-line,
  .edge-grip {
    transition: none;
  }
}
</style>
