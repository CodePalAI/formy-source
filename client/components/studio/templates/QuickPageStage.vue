<template>
  <section ref="root" class="quick-stage" :class="{ 'is-previewing': Boolean(previewLabel) }" :aria-label="t('studio.templates.preview_title')" data-testid="studio-template-quick-stage">
    <!-- One quiet line, then the zoom: what to do, what is shown, or why the page did not change -->
    <header class="stage-bar">
      <p v-if="error" class="stage-line is-error" role="status" data-testid="studio-template-quick-render-error">
        <UIcon name="i-heroicons-exclamation-triangle" class="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span class="min-w-0 text-pretty">{{ t(renderErrorKey(Boolean(baseUrl))) }}</span>
        <button type="button" class="stage-retry" data-testid="studio-template-quick-render-retry" @click="emit('retry')">{{ t('studio.templates.builder.render_retry') }}</button>
      </p>
      <p v-else-if="previewLabel" class="stage-line is-preview" role="status" data-testid="studio-template-quick-preview-label">
        <UIcon name="i-heroicons-eye" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        {{ previewLabel }}
      </p>
      <p v-else class="stage-line">{{ hint }}</p>
      <span class="stage-updating" :class="{ 'is-on': pending && !previewLabel }" :aria-hidden="pending ? undefined : 'true'" data-testid="studio-template-quick-updating">
        <UIcon name="i-heroicons-arrow-path" class="h-3.5 w-3.5 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
        <span class="max-sm:sr-only">{{ t('studio.templates.preview_updating') }}</span>
      </span>
      <div class="zoom" role="group" :aria-label="t('studio.templates.builder.zoom')">
        <button type="button" class="zoom-button" :disabled="zoomIndex === 0" :aria-label="t('studio.templates.builder.zoom_out')" data-testid="studio-template-quick-zoom-out" @click="zoomIndex -= 1">
          <UIcon name="i-heroicons-minus" class="h-4 w-4" aria-hidden="true" />
        </button>
        <button type="button" class="zoom-value" :aria-label="t('studio.templates.builder.zoom_fit', { value: Math.round(ZOOMS[zoomIndex] * 100) })" :title="t('studio.templates.builder.zoom_fit', { value: Math.round(ZOOMS[zoomIndex] * 100) })" data-testid="studio-template-quick-zoom-fit" @click="zoomIndex = 0">
          {{ `${Math.round(ZOOMS[zoomIndex] * 100)}%` }}
        </button>
        <button type="button" class="zoom-button" :disabled="zoomIndex === ZOOMS.length - 1" :aria-label="t('studio.templates.builder.zoom_in')" data-testid="studio-template-quick-zoom-in" @click="zoomIndex += 1">
          <UIcon name="i-heroicons-plus" class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </header>

    <div ref="viewport" class="stage-viewport" :class="{ 'is-zoomed': zoomIndex > 0 }">
      <div class="page-frame" :style="frameStyle">
        <!-- More than one page: the next sheet's edge shows behind the first, as the page count says -->
        <span v-if="pageCount > 1 && baseUrl" class="sheet-behind" aria-hidden="true" data-testid="studio-template-quick-more-pages" />
        <div v-if="baseUrl" class="page" :class="{ 'is-pending': blurred, 'is-swapping': swapping }">
          <img :src="baseUrl" :alt="alt" class="page-image is-base" draggable="false" data-testid="studio-template-quick-preview">
          <!-- The next page settles over the last one, once, when it has loaded -->
          <img
            v-if="incomingUrl"
            :src="incomingUrl"
            alt=""
            aria-hidden="true"
            class="page-image is-incoming"
            :class="{ 'is-in': incomingShown, 'is-fast': fastSwap }"
            draggable="false"
            @transitionend="settle"
          >
          <!-- Each group's place on the page: pointing lights it, a click opens its group. A group
               drawn in several places (the approvals after the signatures are the body's again)
               lights them all, and its first is its one control for the keyboard. -->
          <template v-if="interactive">
            <button
              v-for="region in regions"
              :key="region.key ?? region.group"
              type="button"
              class="region"
              :class="{ 'is-lit': lit === region.group, 'is-top': region.box.y < 0.035 }"
              :style="regionStyle(region)"
              :tabindex="region.first === false ? -1 : undefined"
              :aria-hidden="region.first === false ? 'true' : undefined"
              :aria-label="t('studio.templates.builder.open_group', { group: t(`studio.templates.builder.groups.${region.group}`) })"
              :aria-expanded="openGroups.includes(region.group)"
              :data-testid="`studio-template-quick-region-${region.key ?? region.group}`"
              @pointerenter="emit('light', region.group)"
              @pointerleave="emit('light', null)"
              @focus="emit('light', region.group)"
              @blur="emit('light', null)"
              @click="emit('open', region.group)"
            >
              <span class="region-label" aria-hidden="true">{{ t(`studio.templates.builder.groups.${region.group}`) }}</span>
            </button>
          </template>
        </div>
        <div v-else class="page page-skeleton" aria-hidden="true">
          <USkeleton class="m-[6%] h-[9%] w-[45%] rounded-lg" />
          <USkeleton class="mx-[6%] mt-[8%] h-3 w-[88%] rounded" />
          <USkeleton class="mx-[6%] mt-3 h-3 w-[70%] rounded" />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * The quick builder's stage: the template's page as the engine draws it,
 * the whole A4 in view at the window's height, larger with the zoom. A new
 * drawing does not replace the page abruptly: the last one softens until
 * the next has loaded, then the new one settles over it once (200 ms, strong
 * ease-out); a typed change, a style previewed on hover, or reduced motion
 * swaps without the blur. Each group of the panel has its place on the page,
 * lit when the group or the place is pointed at; a click opens the group.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { renderErrorKey } from '~/lib/studio/quickTemplate'

const ZOOMS = [1, 1.25, 1.5, 2]
const A4 = 1.414

const props = defineProps({
  /** The page drawn (its URL); the stage keeps the last one until the next has loaded. */
  url: { type: String, default: null },
  /** How many pages the template's sample runs to. */
  pageCount: { type: Number, default: 1 },
  /** `{ group, key, first, box }` per place a group is drawn, fractions of the page from its top-left. */
  regions: { type: Array, default: () => [] },
  pending: { type: Boolean, default: false },
  error: { type: Boolean, default: false },
  /** The group lit from the panel or the page. */
  lit: { type: String, default: null },
  openGroups: { type: Array, default: () => [] },
  /** Swap without the blur: a typed change, or a style previewed on hover. */
  instant: { type: Boolean, default: false },
  /** A style shown on hover: said in the bar, and the page is not editable meanwhile. */
  previewLabel: { type: String, default: '' },
  hint: { type: String, default: '' },
  alt: { type: String, default: '' },
})

const emit = defineEmits(['light', 'open', 'retry'])

const { t } = useI18n()

const root = ref(null)
const viewport = ref(null)
const zoomIndex = ref(0)
const interactive = computed(() => !props.previewLabel)

// --- The fit: the whole page at the stage's height ------------------------------

const fit = ref(0)
let observer = null

function measure() {
  const element = viewport.value
  if (!element || typeof window === 'undefined') return
  const wide = window.matchMedia?.('(min-width: 1024px)').matches
  // Beside the panel, the stage runs from where it starts to the window's foot.
  // Where it starts is read from the builder: the stage itself is sticky, and
  // measured while scrolled it would give where it is stuck, not where it starts.
  if (wide && root.value) {
    const anchor = root.value.parentElement ?? root.value
    const top = Math.max(16, Math.round(anchor.getBoundingClientRect().top + window.scrollY))
    root.value.style.setProperty('--stage-top', `${top}px`)
  }
  const style = getComputedStyle(element)
  const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  fit.value = Math.max(240, Math.floor(wide ? Math.min(width, height / A4) : Math.min(width, 480)))
}

const frameStyle = computed(() => (fit.value ? { width: `${Math.round(fit.value * ZOOMS[zoomIndex.value])}px` } : {}))

onMounted(() => {
  measure()
  observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure())
  if (observer && viewport.value) observer.observe(viewport.value)
  window.addEventListener('resize', measure)
})

// --- One crossfade per new page -------------------------------------------------

const baseUrl = ref(props.url)
const incomingUrl = ref(null)
const incomingShown = ref(false)
/** From a new page's arrival until it has settled: the last page stays softened. */
const loading = ref(false)
/** The frame the settled page becomes the base: it is already sharp, so the base must not ease out of the softening. */
const swapping = ref(false)
const fastSwap = ref(false)
let preload = null
let swapFrame = 0

const blurred = computed(() => (props.pending || loading.value) && !props.instant && !props.previewLabel)

watch(() => props.url, (url) => {
  if (!url || url === baseUrl.value) {
    incomingUrl.value = null
    loading.value = false
    return
  }
  loading.value = true
  preload = new Image()
  const own = preload
  own.onload = () => {
    if (own !== preload) return
    if (!baseUrl.value || reducedMotion()) {
      baseUrl.value = url
      incomingUrl.value = null
      loading.value = false
      return
    }
    // A preview on hover or a typed change: a quick fade, no blur
    fastSwap.value = props.instant || Boolean(props.previewLabel)
    incomingShown.value = false
    incomingUrl.value = url
    requestAnimationFrame(() => requestAnimationFrame(() => {
      incomingShown.value = true
    }))
  }
  own.onerror = own.onload
  own.src = url
})

function settle(event) {
  if (event?.propertyName && event.propertyName !== 'opacity') return
  if (!incomingUrl.value) return
  swapping.value = true
  baseUrl.value = incomingUrl.value
  incomingUrl.value = null
  incomingShown.value = false
  loading.value = false
  // Two frames: the first still runs before this change is styled, the second after it
  cancelAnimationFrame(swapFrame)
  swapFrame = requestAnimationFrame(() => {
    swapFrame = requestAnimationFrame(() => {
      swapping.value = false
    })
  })
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

function percent(value) {
  return `${Math.max(0, Math.min(100, Number(value) * 100)).toFixed(3)}%`
}

function regionStyle(region) {
  // Fractions of the drawn page from its top-left, whatever the reading direction
  return {
    left: percent(region.box.x),
    top: percent(region.box.y),
    width: percent(region.box.w),
    height: percent(region.box.h),
  }
}

onBeforeUnmount(() => {
  preload = null
  cancelAnimationFrame(swapFrame)
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})

defineExpose({ measure })
</script>

<style scoped>
.quick-stage {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-radius: var(--radius-2xl);
  border: 1px solid var(--color-ink-200);
  background: var(--color-ink-50);
}

@media (min-width: 1024px) {
  .quick-stage {
    height: calc(100dvh - var(--stage-top, 8rem) - 1rem);
    min-height: 26rem;
  }
}

/* A narrow stage (1024, beside the builder) puts the line on a row of its own: squeezed beside
   the zoom it read a word a line */
.stage-bar {
  display: flex;
  flex-wrap: wrap;
  min-height: 3rem;
  align-items: center;
  gap: 0.375rem 0.75rem;
  border-bottom: 1px solid var(--color-ink-100);
  background: #fff;
  border-start-start-radius: var(--radius-2xl);
  border-start-end-radius: var(--radius-2xl);
  padding: 0.5rem 0.75rem 0.5rem 0.5rem;
}

.stage-line {
  display: flex;
  min-width: 0;
  flex: 1 1 10rem;
  align-items: center;
  gap: 0.375rem;
  font-size: var(--text-xs);
  color: var(--color-ink-600);
  /* Wrapped (1024), the line splits evenly rather than leaving its last word alone */
  text-wrap: balance;
}

.stage-line.is-preview {
  font-weight: 600;
  color: var(--color-brand-800);
}

.stage-line.is-error {
  color: var(--color-amber-900);
}

.stage-retry {
  flex-shrink: 0;
  border-radius: var(--radius-md);
  font-weight: 600;
  color: var(--color-amber-900);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.stage-retry:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.stage-updating {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.375rem;
  font-size: var(--text-xs);
  color: var(--color-ink-600);
  opacity: 0;
  transition: opacity 150ms var(--ease-out);
}

.stage-updating.is-on {
  opacity: 1;
}

.zoom {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  border-radius: var(--radius-lg);
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  background: #fff;
}

.zoom-button,
.zoom-value {
  display: inline-flex;
  height: 2rem;
  min-width: 2rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  padding-inline: 0.375rem;
  font-size: var(--text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
  transition: transform 160ms var(--ease-out), background-color 150ms ease;
}

.zoom-value {
  min-width: 3.5rem;
}

.zoom-button:disabled {
  color: var(--color-ink-300);
}

/* A finger's size on a phone */
@media (max-width: 639px) {
  .zoom-button {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
  }
}

@media (hover: hover) and (pointer: fine) {
  .zoom-button:not(:disabled):hover,
  .zoom-value:hover {
    background: var(--color-ink-50);
  }
}

.zoom-button:not(:disabled):active,
.zoom-value:active {
  transform: scale(0.97);
}

.zoom-button:focus-visible,
.zoom-value:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.stage-viewport {
  display: flex;
  flex: 1 1 auto;
  justify-content: center;
  overflow: auto;
  padding: 1.25rem 1.5rem 1.5rem;
  min-height: 0;
}

.stage-viewport.is-zoomed {
  justify-content: flex-start;
}

.page-frame {
  position: relative;
  width: min(100%, 30rem);
  margin-inline: auto;
  flex: none;
}

.page {
  position: relative;
  z-index: 1;
  aspect-ratio: 1 / 1.414;
  width: 100%;
  overflow: hidden;
  border-radius: var(--radius-xs);
  background: #fff;
  /* The page is a drawn object: the custom small shadow over a hairline, as the guide's sheets */
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
}

/* The next sheet, peeking from behind toward the reading's end */
.sheet-behind {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: var(--radius-xs);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
  transform: translate(-0.5rem, 0.5rem);
}

.page-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  user-select: none;
}

/* Until the next page has loaded the last one softens: "in progress", not gone */
.page-image.is-base {
  transition: filter 180ms var(--ease-out), opacity 180ms var(--ease-out);
}

.page.is-pending .page-image.is-base {
  filter: blur(1.5px);
  opacity: 0.85;
}

.page.is-swapping .page-image.is-base {
  transition: none;
}

.page-image.is-incoming {
  opacity: 0;
  filter: blur(2px);
  transition: opacity 200ms var(--ease-out), filter 200ms var(--ease-out);
}

.page-image.is-incoming.is-fast {
  filter: none;
  transition: opacity 120ms var(--ease-out);
}

.page-image.is-incoming.is-in {
  opacity: 1;
  filter: blur(0);
}

.region {
  position: absolute;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 150ms ease, box-shadow 150ms ease;
}

/* The group's name straddles the region's top edge, at its far side, clear of what it names */
.region-label {
  position: absolute;
  top: 0;
  inset-inline-end: 0.375rem;
  border-radius: var(--radius-full);
  background: var(--color-brand-600);
  padding: 0.0625rem 0.5rem;
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  color: #fff;
  opacity: 0;
  transform: translateY(calc(-50% - 2px));
  transition: opacity 150ms var(--ease-out);
  pointer-events: none;
}

.region.is-lit,
.region:focus-visible {
  background: color-mix(in oklab, var(--color-brand-500) 7%, transparent);
  box-shadow: inset 0 0 0 1.5px var(--color-brand-500);
  outline: none;
}

.region:active {
  background: color-mix(in oklab, var(--color-brand-500) 13%, transparent);
}

.region.is-lit .region-label,
.region:focus-visible .region-label {
  opacity: 1;
}

/* A region at the page's very top (a header taken from a file) keeps its name inside the page */
.region.is-top .region-label {
  top: 0.25rem;
  transform: none;
}

.page-skeleton {
  display: block;
}

@media (max-width: 1023px) {
  .stage-viewport {
    padding: 1rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .page-image.is-base,
  .page-image.is-incoming,
  .region,
  .region-label,
  .stage-updating,
  .zoom-button,
  .zoom-value {
    transition: none;
  }

  .page.is-pending .page-image.is-base {
    filter: none;
  }
}
</style>
