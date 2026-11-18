<template>
  <div class="relative overflow-hidden bg-white" :style="frameStyle">
    <img
      v-if="src"
      :src="src"
      :alt="alt"
      class="block h-auto w-full select-none"
      draggable="false"
      loading="lazy"
      decoding="async"
      @load="onLoad"
      @error="endReveal"
    >
    <div v-else class="flex h-full min-h-40 w-full items-center justify-center bg-ink-50 text-xs text-ink-500">
      {{ t('studio.viewer.no_image') }}
    </div>

    <!-- The old wording, over each changed area, fading into the new one once. -->
    <template v-if="src && revealing">
      <span
        v-for="(box, index) in revealBoxes"
        :key="`reveal-${index}`"
        class="studio-reveal pointer-events-none absolute overflow-hidden bg-white"
        :class="{ 'is-fading': revealFading }"
        :style="boxStyle(box)"
        aria-hidden="true"
      >
        <img
          :src="revealFrom"
          alt=""
          class="block h-auto max-w-none select-none"
          :style="revealImageStyle(box)"
          draggable="false"
          decoding="async"
          @load="onRevealLoad"
          @error="endReveal"
        >
      </span>
    </template>

    <template v-if="src && showBoxes">
      <span
        v-for="(box, index) in boxes"
        :key="index"
        class="studio-box pointer-events-none absolute rounded-[2px]"
        :class="BOX_TONES[tone] ?? BOX_TONES.before"
        :style="boxStyle(box)"
        aria-hidden="true"
      />
    </template>
  </div>
</template>

<script setup>
/**
 * One page image with the changed areas outlined. Boxes are fractions of the
 * page, so they stay on target at any zoom. "Before" boxes mark what will be
 * replaced, "after" boxes what replaced it, in two distinct treatments.
 *
 * Given the page before the change (`revealFrom`), each changed area first
 * shows its old wording and then cross-fades, once, into the new one, so the
 * change is seen happening. Not under reduced motion.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { LINE_PAD, outlineRegion, regionStyles } from '~/lib/studio/crop'

const props = defineProps({
  src: { type: String, default: null },
  alt: { type: String, default: '' },
  boxes: { type: Array, default: () => [] },
  showBoxes: { type: Boolean, default: true },
  tone: { type: String, default: 'after' },
  /** Page aspect (height / width), used until the image has loaded. */
  aspect: { type: Number, default: 1.414 },
  /** The same page before the change, to cross-fade its changed areas from. */
  revealFrom: { type: String, default: null },
})

const emit = defineEmits(['load'])

const { t } = useI18n()

/** "Before" marks what goes, "after" what came; a quote is marked like a marker pen; a section the last request added or changed is framed. */
const BOX_TONES = { before: 'studio-box--before', after: 'studio-box--after', quote: 'studio-box--quote', section: 'studio-box--section' }

const naturalAspect = ref(null)

// The reveal's state, ahead of the handlers that move it on.
const revealing = ref(false)
const revealFading = ref(false)
let pageReady = false
let revealReady = false
let revealTimer = null
let giveUpTimer = null

function onLoad(event) {
  const image = event.target
  if (image?.naturalWidth) naturalAspect.value = image.naturalHeight / image.naturalWidth
  pageReady = true
  startReveal()
  emit('load', event)
}

const frameStyle = computed(() => (props.src ? {} : { aspectRatio: `1 / ${naturalAspect.value ?? props.aspect}` }))

/** A change's mark sits on its own line (the engine's padding trimmed); a quote's covers its words, a section's frames it whole. */
function boxStyle(box) {
  const region = outlineRegion(box, undefined, { inset: props.tone === 'quote' || props.tone === 'section' ? 0 : LINE_PAD })
  return {
    left: `${region.x * 100}%`,
    top: `${region.y * 100}%`,
    width: `${region.w * 100}%`,
    height: `${region.h * 100}%`,
  }
}

// --- The reveal -----------------------------------------------------------------

const REVEAL_HOLD_MS = 300
const REVEAL_FADE_MS = 450
const REVEAL_GIVE_UP_MS = 5000

const revealBoxes = computed(() => props.boxes.filter((box) => {
  if (!box) return false
  const region = outlineRegion(box)
  return region.w > 0 && region.h > 0
}))

function revealImageStyle(box) {
  return regionStyles(outlineRegion(box)).image
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function clearRevealTimers() {
  clearTimeout(revealTimer)
  clearTimeout(giveUpTimer)
  revealTimer = null
  giveUpTimer = null
}

function endReveal() {
  clearRevealTimers()
  revealing.value = false
  revealFading.value = false
}

function armReveal() {
  clearRevealTimers()
  pageReady = false
  revealReady = false
  revealFading.value = false
  revealing.value = Boolean(props.src && props.revealFrom && revealBoxes.value.length && !prefersReducedMotion())
  // A page that never loads must not leave the old wording standing.
  if (revealing.value) giveUpTimer = setTimeout(endReveal, REVEAL_GIVE_UP_MS)
}

function startReveal() {
  if (!revealing.value || !pageReady || !revealReady || revealTimer) return
  revealTimer = setTimeout(() => {
    revealFading.value = true
    revealTimer = setTimeout(endReveal, REVEAL_FADE_MS)
  }, REVEAL_HOLD_MS)
}

function onRevealLoad() {
  revealReady = true
  startReveal()
}

watch([() => props.src, () => props.revealFrom], armReveal, { immediate: true })

onBeforeUnmount(clearRevealTimers)
</script>

<style scoped>
.studio-reveal {
  opacity: 1;
  transition: opacity 450ms cubic-bezier(0.22, 1, 0.36, 1);
}

.studio-reveal.is-fading {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .studio-reveal {
    display: none;
  }
}

/* A changed area is marked like a highlighter: a tint over the words and one
   line under them. No edge above or to the side, so on a tightly set page
   nothing crosses the line above and reads as it struck through. */
.studio-box--after {
  background: color-mix(in oklab, var(--color-brand-500) 18%, transparent);
  box-shadow: inset 0 -2px 0 var(--color-brand-600);
  mix-blend-mode: multiply;
}

.studio-box--quote {
  border-radius: 2px;
  background: color-mix(in oklab, var(--color-brand-300) 55%, transparent);
  mix-blend-mode: multiply;
}

.studio-box--before {
  background: color-mix(in oklab, var(--color-amber-400) 30%, transparent);
  box-shadow: inset 0 -2px 0 var(--color-amber-600);
  mix-blend-mode: multiply;
}

/* A section the last request added or changed: a calm frame round it, its
   inside barely tinted, so its words read as before. It comes in once. */
.studio-box--section {
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 7%, transparent);
  box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--color-brand-600) 85%, transparent);
  mix-blend-mode: multiply;
  /* Brought into view clear of its pane's edge */
  scroll-margin-block: 0.75rem;
}

/* Below a laptop's width the window scrolls the page, under the sticky top bar: clear of it, as the preview is (scroll-mt-20) */
@media (max-width: 63.98rem) {
  .studio-box--section {
    scroll-margin-top: 5rem;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .studio-box--section {
    animation: studio-section-in 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }
}

@keyframes studio-section-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (forced-colors: active) {
  .studio-box--section {
    background: transparent;
    box-shadow: none;
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}

@media (forced-colors: active) {
  .studio-box--after,
  .studio-box--before,
  .studio-box--quote {
    background: transparent;
    border-bottom: 2px solid Highlight;
    box-shadow: none;
  }
}
</style>
