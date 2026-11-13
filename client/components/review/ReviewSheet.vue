<template>
  <figure class="sheet-figure" :data-page="page.index">
    <button
      ref="sheet"
      type="button"
      class="sheet group"
      :class="{ 'sheet--reading': reading, 'sheet--lifted': lifted }"
      :style="{ aspectRatio: ratio }"
      :aria-label="ariaLabel"
      :data-testid="`review-sheet-${page.index}`"
      @click="onClick"
      @mouseover="onHover"
      @mouseleave="emit('hover', null)"
    >
      <img v-if="thumb" :src="thumb" alt="" class="sheet-layer" draggable="false" decoding="async">
      <canvas ref="canvas" class="sheet-layer sheet-canvas" :class="{ 'is-drawn': drawn }" aria-hidden="true" />
      <span v-if="reading" class="scan" aria-hidden="true" />
      <span class="marks" aria-hidden="true">
        <ReviewReticle
          v-for="lead in leads"
          :key="`lead-${lead.key}`"
          :bbox="lead.bbox"
          :severity="lead.severity"
          lead
          enter
        />
        <ReviewReticle
          v-for="(mark, i) in marks"
          :key="mark.key"
          :bbox="mark.bbox"
          :severity="mark.severity"
          :number="mark.number"
          :finding-id="mark.id"
          :seen="mark.seen"
          :active="mark.id === activeId"
          :enter="enter"
          :delay="enter ? 160 + i * 40 : 0"
        />
      </span>
    </button>
    <figcaption class="mt-2 flex items-center justify-center gap-2 text-xs text-ink-500">
      <span>{{ t('review.table.page', { page: page.index }) }}</span>
      <span v-if="reading" class="text-brand-700">{{ t('review.table.reading') }}</span>
      <template v-else>
        <span v-if="counts.blocking" class="inline-flex items-center gap-1 text-red-700">
          <span class="h-1.5 w-1.5 rounded-full bg-red-600" aria-hidden="true" />{{ counts.blocking }}
        </span>
        <span v-if="counts.review" class="inline-flex items-center gap-1 text-amber-800">
          <span class="h-1.5 w-1.5 rounded-full bg-amber-600" aria-hidden="true" />{{ counts.review }}
        </span>
      </template>
    </figcaption>
  </figure>
</template>

<script setup>
/**
 * One page of the proposal lying on the light table: the engine's thumbnail
 * at once, then pdf.js redraws it crisp at the size it is shown. Its marks
 * ride above it in one overlay layer. While the page is being read a hairline
 * scan line passes over it; leads the reading raised drop on as they arrive.
 * Click lifts the page (on a mark: framed on that finding).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ReviewReticle from '~/components/review/ReviewReticle.vue'

const props = defineProps({
  page: { type: Object, required: true },
  thumb: { type: String, default: null },
  marks: { type: Array, default: () => [] },
  counts: { type: Object, default: () => ({ blocking: 0, review: 0 }) },
  leads: { type: Array, default: () => [] },
  reading: { type: Boolean, default: false },
  activeId: { type: String, default: null },
  enter: { type: Boolean, default: false },
  lifted: { type: Boolean, default: false },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
})

const emit = defineEmits(['open', 'hover'])
const { t } = useI18n()

const sheet = ref(null)
const canvas = ref(null)
const drawn = ref(false)
const visible = ref(false)
let drawnWidth = 0
let observer = null
let resizer = null
let resizeTimer = null

const ratio = computed(() => `${props.page.width || 595} / ${props.page.height || 842}`)
const ariaLabel = computed(() => {
  const total = (props.counts.blocking || 0) + (props.counts.review || 0)
  return total
    ? t('review.table.open_page_findings', { page: props.page.index, count: total }, total)
    : t('review.table.open_page', { page: props.page.index })
})

function draw() {
  if (!props.pdfReady || !props.render || !visible.value || !canvas.value || !sheet.value) return
  const width = sheet.value.clientWidth
  if (!width || (drawn.value && Math.abs(width - drawnWidth) / width < 0.08)) return
  drawnWidth = width
  props.render(canvas.value, props.page.index, { cssWidth: width })
    .then((ok) => { if (ok) drawn.value = true })
    .catch(() => {})
}

function onClick(event) {
  const mark = event.target.closest?.('[data-finding-id]')
  const id = mark?.dataset.findingId || props.marks.find((m) => m.severity !== 'note')?.id || props.marks[0]?.id || null
  emit('open', { page: props.page.index, findingId: id, el: sheet.value })
}

function onHover(event) {
  const mark = event.target.closest?.('[data-finding-id]')
  emit('hover', mark?.dataset.findingId || null)
}

watch(() => props.pdfReady, draw)

onMounted(() => {
  observer = new IntersectionObserver((entries) => {
    visible.value = entries.some((entry) => entry.isIntersecting)
    draw()
  }, { rootMargin: '600px' })
  observer.observe(sheet.value)
  resizer = new ResizeObserver(() => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(draw, 160)
  })
  resizer.observe(sheet.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  resizer?.disconnect()
  clearTimeout(resizeTimer)
})

defineExpose({ el: sheet, canvas })
</script>

<style scoped>
.sheet-figure {
  margin: 0;
  width: var(--sheet-w, 320px);
  flex: none;
}

.sheet {
  position: relative;
  display: block;
  width: 100%;
  overflow: visible;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(var(--sheet-edge, 198 212 229) / 0.9), var(--shadow-md);
  cursor: zoom-in;
  transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1), box-shadow 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

@media (hover: hover) and (pointer: fine) {
  .sheet:hover {
    transform: translateY(-2px);
    box-shadow: 0 0 0 1px rgb(var(--sheet-edge, 198 212 229) / 0.9), var(--shadow-lg);
  }
}

.sheet:active {
  transform: scale(0.985);
}

.sheet:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 3px;
}

/* While a page is lifted, its place on the table stays as a quiet outline. */
.sheet--lifted {
  visibility: hidden;
}

.sheet-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  user-select: none;
}

.sheet-canvas {
  opacity: 0;
  transition: opacity 200ms ease-out;
}

.sheet-canvas.is-drawn {
  opacity: 1;
}

.marks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.marks :deep(.reticle) {
  --tag-size: 16px;
}

.scan {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
}

.scan::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 16%;
  border-bottom: 1px solid color-mix(in srgb, var(--color-brand-500) 60%, transparent);
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--color-brand-500) 9%, transparent));
  transform: translateY(-100%);
  animation: scan 2.4s cubic-bezier(0.45, 0, 0.55, 1) infinite;
}

@keyframes scan {
  to {
    transform: translateY(625%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .scan {
    background: color-mix(in srgb, var(--color-brand-500) 6%, transparent);
  }

  .scan::before {
    display: none;
  }
}
</style>
