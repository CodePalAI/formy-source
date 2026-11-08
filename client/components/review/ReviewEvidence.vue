<template>
  <span
    ref="root"
    class="evidence"
    :class="{ 'evidence--compact': compact }"
    :style="{ aspectRatio: `${clip.ratioW} / ${clip.ratioH}` }"
  >
    <canvas ref="canvas" class="evidence-canvas" :class="{ 'is-drawn': drawn }" aria-hidden="true" />
    <span v-if="!drawn" class="evidence-wait" aria-hidden="true" />
    <span class="marks" aria-hidden="true">
      <ReviewReticle :bbox="clip.box" :severity="severity" :seen="false" />
    </span>
  </span>
</template>

<script setup>
/**
 * The evidence: the finding's spot drawn again by pdf.js at about three
 * times the page's reading size, with a margin of context around it and the
 * same reticle, so staff see exactly what the checker saw without opening
 * the page.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReviewReticle from '~/components/review/ReviewReticle.vue'
import { evidenceClip } from '~/lib/review/format'

const props = defineProps({
  page: { type: Number, required: true },
  bbox: { type: Array, required: true },
  pageMeta: { type: Object, default: () => ({ width: 595, height: 842 }) },
  severity: { type: String, default: 'review' },
  compact: { type: Boolean, default: false },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
})

const root = ref(null)
const canvas = ref(null)
const drawn = ref(false)
const visible = ref(false)
let observer = null
let drawnKey = null

const clip = computed(() => evidenceClip(props.bbox, props.pageMeta?.width, props.pageMeta?.height, { compact: props.compact }))

function draw() {
  if (!props.pdfReady || !props.render || !visible.value || !canvas.value || !root.value) return
  const width = root.value.clientWidth
  const key = `${props.page}:${clip.value.region.join(',')}:${width}`
  if (!width || key === drawnKey) return
  drawnKey = key
  props.render(canvas.value, props.page, { cssWidth: width, clip: clip.value.region })
    .then((ok) => { if (ok) drawn.value = true })
    .catch(() => {})
}

watch(() => [props.pdfReady, props.page, props.bbox?.join(',')], () => {
  drawn.value = false
  drawnKey = null
  draw()
})

onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    visible.value = entries.some((entry) => entry.isIntersecting)
    draw()
  }, { rootMargin: '200px' })
  observer.observe(root.value)
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.evidence {
  position: relative;
  display: block;
  width: 100%;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9);
}

.evidence--compact {
  border-radius: var(--radius-sm);
}

.evidence-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  transition: opacity 180ms ease-out;
}

.evidence-canvas.is-drawn {
  opacity: 1;
}

.evidence-wait {
  position: absolute;
  inset: 0;
  background: var(--color-surface-sunken);
}

.marks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.marks :deep(.reticle) {
  --tick: 12px;
}

.evidence--compact .marks :deep(.reticle) {
  --tick: 6px;
  --stroke: 1.25px;
}
</style>
