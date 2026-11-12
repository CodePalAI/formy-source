<template>
  <div ref="root" class="light-table" data-testid="review-table">
    <!-- Before the engine has drawn anything: one blank sheet being laid down, never a spinner in a void -->
    <div v-if="!pages.length" class="flex flex-col items-center gap-3 py-16">
      <figure class="sheet-figure m-0" style="--sheet-w: 240px">
        <div class="placeholder-sheet">
          <span class="scan" aria-hidden="true" />
        </div>
      </figure>
      <p class="text-sm text-ink-500">{{ t('review.table.preparing') }}</p>
    </div>

    <div v-else class="sheets" :class="{ 'sheets--strip': strip }">
      <template v-for="(item, n) in items" :key="item.type === 'page' ? `p${item.index}` : `f${item.from}`">
        <ReviewSheet
          v-if="item.type === 'page'"
          :ref="(el) => register(item.index, el)"
          class="sheet-in"
          :style="{ '--i': n }"
          :page="pageOf(item.index)"
          :thumb="thumbFor(item.index)"
          :marks="marksOn(shown, item.index)"
          :counts="marks[item.index] || undefined"
          :leads="leadsOn(item.index)"
          :reading="readingPage(item.index)"
          :active-id="activeId"
          :enter="enterMarks"
          :lifted="liftedPage === item.index"
          :pdf-ready="pdfReady"
          :render="render"
          @open="emit('open', $event)"
          @hover="emit('hover', $event)"
        />

        <figure v-else class="sheet-figure fold-figure sheet-in m-0" :style="{ '--i': n }">
          <button
            type="button"
            class="fold"
            :aria-label="t('review.table.unfold', { from: item.from, to: item.to })"
            :data-testid="`review-fold-${item.from}`"
            @click="unfold(item)"
          >
            <span
              v-for="(index, k) in foldPreview(item)"
              :key="index"
              class="fold-sheet"
              :style="{ '--k': k, aspectRatio: `${pageOf(index).width} / ${pageOf(index).height}` }"
            >
              <img v-if="thumbFor(index)" :src="thumbFor(index)" alt="" draggable="false">
            </span>
          </button>
          <figcaption class="mt-2 text-center text-xs leading-5 text-ink-500">
            <span class="block">{{ item.from === item.to ? t('review.table.page', { page: item.from }) : t('review.table.pages', { from: item.from, to: item.to }) }}</span>
            <span class="inline-flex items-center gap-1 text-emerald-700">
              <UIcon name="i-heroicons-check" class="h-3.5 w-3.5" aria-hidden="true" />
              {{ item.from === item.to ? t('review.table.clean_one') : t('review.table.clean_many') }}
            </span>
          </figcaption>
        </figure>

        <div v-if="item.type === 'page' && foldBack(item.index)" class="flex items-center self-center">
          <UButton
            size="sm"
            class="min-h-11"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-arrows-pointing-in"
            :label="t('review.table.fold')"
            @click="refold(foldBack(item.index))"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
/**
 * The light table: the proposal's pages as white sheets on `surface-sunken`,
 * each finding a reticle on its exact spot. Pages carrying findings lie at
 * reading-thumbnail size; runs of clean pages fold into a slim stack
 * (`עמ' 5–6 · תקינים ✓`) that unfolds on click. While the check runs nothing
 * folds — a page not read yet is not known clean — and the pages being read
 * carry a scan line.
 */
import { computed, reactive, ref } from 'vue'
import ReviewSheet from '~/components/review/ReviewSheet.vue'
import { isNote, isProcessing, marksByPage, marksOn, openFindings, tableLayout } from '~/lib/review/format'

const props = defineProps({
  document: { type: Object, required: true },
  activeId: { type: String, default: null },
  liftedPage: { type: Number, default: null },
  enterMarks: { type: Boolean, default: false },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
  thumbFor: { type: Function, required: true },
  strip: { type: Boolean, default: false },
  showNotes: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'hover'])
const { t } = useI18n()

const root = ref(null)
const sheets = new Map()
const unfolded = reactive(new Map())

const processing = computed(() => isProcessing(props.document))
const pages = computed(() => props.document.pages || [])
// Every open finding with a page counts for that page (a page with findings never folds as clean);
// only those with a box draw a reticle (ReviewSheet).
const findings = computed(() => openFindings(props.document.findings || []).filter((f) => f.page != null))
const marks = computed(() => marksByPage(findings.value))
// Notes are marked only while their list is open.
const shown = computed(() => findings.value.filter((finding) => props.showNotes || !isNote(finding)))
const pagesRead = computed(() => new Set(props.document.progress?.pages_read || []))

const items = computed(() => {
  const layout = tableLayout(pages.value.length, marks.value, { done: !processing.value && !props.strip })
  return layout.flatMap((item) => {
    if (item.type !== 'fold' || !unfolded.has(item.from)) return [item]
    const run = []
    for (let index = item.from; index <= item.to; index++) run.push({ type: 'page', index, run: item })
    return run
  })
})

function pageOf(index) {
  return pages.value.find((page) => page.index === index) || { index, width: 595, height: 842 }
}

function leadsOn(index) {
  if (!processing.value) return []
  return (props.document.progress?.leads || [])
    .filter((lead) => lead.page === index && Array.isArray(lead.bbox))
    .map((lead) => ({ ...lead, key: `${lead.page}-${lead.bbox.join('-')}` }))
}

/** A page carries the scan line only while it is actually being read. */
function readingPage(index) {
  return processing.value && props.document.stage === 'checking' && !pagesRead.value.has(index)
}

function foldPreview(item) {
  const list = []
  for (let index = item.from; index <= Math.min(item.to, item.from + 2); index++) list.push(index)
  return list
}

function unfold(item) {
  unfolded.set(item.from, item)
}

function foldBack(index) {
  for (const run of unfolded.values()) if (run.to === index) return run
  return null
}

function refold(run) {
  unfolded.delete(run.from)
}

function register(index, component) {
  if (component) sheets.set(index, component)
  else sheets.delete(index)
}

/** The on-table sheet element of a page (for the lift), unfolding its run if needed. */
function sheetEl(index) {
  return sheets.get(index)?.el ?? null
}

function reveal(index) {
  const layout = tableLayout(pages.value.length, marks.value, { done: !processing.value })
  const run = layout.find((item) => item.type === 'fold' && item.from <= index && index <= item.to)
  if (run) unfold(run)
  return new Promise((resolve) => requestAnimationFrame(() => {
    const el = root.value?.querySelector(`[data-page="${index}"]`)
    el?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    resolve(el)
  }))
}

defineExpose({ sheetEl, reveal, root })
</script>

<style scoped>
.light-table {
  container-type: inline-size;
  min-height: 100%;
  padding: 32px clamp(16px, 3cqi, 40px) 56px;
}

.sheets {
  --sheet-w: clamp(220px, calc((100cqi - 120px) / 2), 400px);
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: center;
  gap: 36px 32px;
}

@container (min-width: 1180px) {
  .sheets {
    --sheet-w: clamp(260px, calc((100cqi - 160px) / 3), 400px);
  }
}

@container (max-width: 560px) {
  .sheets {
    --sheet-w: calc(100cqi - 48px);
  }
}

/* Phone: every page in one horizontal strip. */
.sheets.sheets--strip {
  --sheet-w: 200px;
  flex-wrap: nowrap;
  justify-content: flex-start;
  overflow-x: auto;
  padding: 4px 4px 12px;
  scroll-snap-type: x mandatory;
  scrollbar-width: thin;
}

.sheets--strip > * {
  scroll-snap-align: center;
}

.fold-figure {
  width: calc(var(--sheet-w) * 0.42);
  min-width: 112px;
}

.fold {
  position: relative;
  display: block;
  width: 100%;
  padding-top: calc(141% + 12px);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.fold:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 4px;
}

.fold-sheet {
  position: absolute;
  top: calc(var(--k) * 6px);
  inset-inline-start: calc(var(--k) * 6px);
  width: calc(100% - 12px);
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9), var(--shadow-sm);
  transition: transform 160ms cubic-bezier(0.23, 1, 0.32, 1);
}

.fold-sheet:nth-child(1) { z-index: 3; }
.fold-sheet:nth-child(2) { z-index: 2; }
.fold-sheet:nth-child(3) { z-index: 1; }

.fold-sheet img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0.9;
}

@media (hover: hover) and (pointer: fine) {
  .fold:hover .fold-sheet {
    transform: translateY(calc(var(--k) * 3px - 3px));
  }
}

.placeholder-sheet {
  position: relative;
  aspect-ratio: 595 / 842;
  border-radius: var(--radius-sm);
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.9), var(--shadow-md);
}

.placeholder-sheet .scan {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: inherit;
}

.placeholder-sheet .scan::before {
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

.sheet-in {
  animation: sheet-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both;
  animation-delay: calc(min(var(--i, 0), 12) * 40ms);
}

@keyframes sheet-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sheet-in {
    animation: sheet-fade 150ms ease-out both;
  }

  @keyframes sheet-fade {
    from { opacity: 0; }
  }

  .placeholder-sheet .scan::before {
    display: none;
  }
}
</style>
