<template>
  <div ref="frame" class="crop-frame" data-testid="studio-template-insert-crop">
    <div v-if="frameWidth" class="crop-page" :style="pageStyle">
      <img :src="page.url" :alt="alt" class="block h-auto w-full" decoding="async">
      <span v-if="shape === 'line'" class="crop-gap" :style="gapStyle" aria-hidden="true">
        <span class="gap-caret ltr:-scale-x-100" />
        <span class="gap-bar" />
      </span>
      <span v-else class="crop-box" :style="boxStyle" aria-hidden="true" />
    </div>
  </div>
</template>

<script setup>
/**
 * The place a template writes its content, close up: the block above, the
 * place itself and the block below, large enough to read on a projector.
 * The page is scaled so that the content's width fills the frame, and moved
 * so that its place sits in the middle (never past the page's edges).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { insertionY, regionShape } from '~/lib/studio/templates'

const props = defineProps({
  page: { type: Object, required: true },
  region: { type: Object, required: true },
  /** The template's parts, to set the marker in the white space between them. */
  parts: { type: Array, default: () => [] },
  alt: { type: String, default: '' },
})

const frame = ref(null)
const frameWidth = ref(0)
const frameHeight = ref(0)
let observer = null

onMounted(() => {
  if (!frame.value || typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(([entry]) => {
    frameWidth.value = Math.round(entry.contentRect.width)
    frameHeight.value = Math.round(entry.contentRect.height)
  })
  observer.observe(frame.value)
})

onBeforeUnmount(() => observer?.disconnect())

const shape = computed(() => regionShape(props.region))
const ratio = computed(() => (props.page.width && props.page.height ? props.page.height / props.page.width : 1.414))

/** The content's width fills most of the frame: close enough to read, the whole line in view. */
const zoom = computed(() => Math.min(2.6, Math.max(1.2, 0.92 / Math.max(0.2, props.region.box.w))))

const pageStyle = computed(() => {
  const width = frameWidth.value * zoom.value
  const height = width * ratio.value
  const box = props.region.box
  const cx = box.x + box.w / 2
  const cy = markerY.value ?? (box.y + box.h / 2)
  const clamp = (value, min) => Math.min(0, Math.max(min, value))
  const x = clamp(frameWidth.value / 2 - cx * width, frameWidth.value - width)
  const y = clamp(frameHeight.value / 2 - cy * height, frameHeight.value - height)
  return { width: `${width}px`, transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` }
})

function percent(value) {
  return `${Math.max(0, Math.min(100, value * 100)).toFixed(3)}%`
}

const markerY = computed(() => (shape.value === 'line' ? insertionY(props.region, props.parts) : null))

const gapStyle = computed(() => {
  const box = props.region.box
  return { left: percent(box.x), top: percent(markerY.value ?? (box.y + box.h / 2)), width: percent(box.w) }
})

const boxStyle = computed(() => {
  const box = props.region.box
  return { left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }
})
</script>

<style scoped>
.crop-frame {
  position: relative;
  width: 100%;
  height: 15rem;
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-md);
  /* The page goes on above and below */
  mask-image: linear-gradient(to bottom, transparent 0, var(--color-ink-900) 14%, var(--color-ink-900) 86%, transparent 100%);
}

.crop-page {
  position: absolute;
  top: 0;
  left: 0;
}

.crop-gap {
  position: absolute;
  height: 16px;
  transform: translateY(-50%);
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 10%, #fff);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--color-brand-500) 40%, transparent);
}

/* A caret pointing along the line (a right-to-left page: leftward; mirrored for a left-to-right one) */
.gap-caret {
  position: absolute;
  inset-inline-start: 5px;
  top: 50%;
  width: 8px;
  height: 12px;
  transform: translateY(-50%);
  background: var(--color-brand-600);
  clip-path: polygon(100% 0, 0 50%, 100% 100%);
}

.gap-bar {
  position: absolute;
  inset-inline-start: 17px;
  top: 50%;
  width: 34%;
  height: 4px;
  transform: translateY(-50%);
  border-radius: var(--radius-full);
  background: var(--color-brand-500);
}

.crop-box {
  position: absolute;
  border-radius: var(--radius-sm);
  background: color-mix(in oklab, var(--color-brand-500) 10%, transparent);
  box-shadow: inset 0 0 0 2px var(--color-brand-500);
}
</style>
