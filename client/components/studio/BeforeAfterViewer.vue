<template>
  <UModal
    v-model:open="isOpen"
    fullscreen
    :title="item ? t('studio.viewer.title', { title: itemTitle }) : t('studio.viewer.description')"
    :description="t('studio.viewer.description')"
    :ui="{ content: 'bg-ink-50', header: 'hidden', body: 'p-0 sm:p-0 flex flex-col min-h-0' }"
    :content="{ dir: direction }"
    @after:leave="returnFocusIsOpen"
  >
    <template #body>
      <div v-if="item" class="flex min-h-0 flex-1 flex-col" data-testid="studio-viewer" @keydown="onKeydown">
        <!-- Document bar -->
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-200 bg-white px-3 py-2.5 sm:px-5">
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <div class="min-w-0">
              <h2 class="truncate text-base font-semibold text-ink-900" dir="auto" :title="itemTitle">{{ itemTitle }}</h2>
              <p class="flex items-center gap-2 text-xs text-ink-500">
                <bdi v-if="item.document?.form_code" class="tabular-nums">{{ item.document.form_code }}</bdi>
                <span v-if="item.document?.form_code && items.length > 1" class="text-ink-300" aria-hidden="true">·</span>
                <span v-if="items.length > 1" class="tabular-nums">{{ t('studio.viewer.position', { index: currentIndex + 1, total: items.length }) }}</span>
              </p>
            </div>
            <GradeBadge :grade="item.grade" :decision="itemDecision(item)" />
          </div>

          <div class="flex items-center gap-1">
            <UButton
              color="neutral"
              variant="ghost"
              :icon="backIcon"
              :disabled="currentIndex <= 0"
              :aria-label="t('studio.viewer.prev_document')"
              @click="go(-1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              :icon="forwardIcon"
              trailing
              :disabled="currentIndex >= items.length - 1"
              :aria-label="t('studio.viewer.next_document')"
              @click="go(1)"
            />
            <span class="mx-1 h-5 w-px bg-ink-200" aria-hidden="true" />
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-x-mark"
              :aria-label="t('common.close')"
              data-testid="studio-viewer-close"
              @click="isOpen = false"
            />
          </div>
        </div>

        <!-- Toolbar -->
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ink-200 bg-white/70 px-3 py-2 sm:px-5">
          <div class="inline-flex rounded-lg bg-ink-100 p-0.5" role="radiogroup" :aria-label="t('studio.viewer.modes.aria')">
            <button
              v-for="option in modes"
              :key="option.value"
              type="button"
              role="radio"
              class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold t-fast"
              :class="mode === option.value ? 'bg-white text-ink-900 shadow-xs' : 'text-ink-600 hover:text-ink-900'"
              :aria-checked="mode === option.value"
              :data-testid="`studio-viewer-mode-${option.value}`"
              @click="mode = option.value"
            >
              <UIcon :name="option.icon" class="h-4 w-4" aria-hidden="true" />
              {{ option.label }}
            </button>
          </div>

          <USwitch v-model="showBoxes" size="sm" :label="t('studio.viewer.highlights')" />

          <div v-if="pages.length > 1" class="flex items-center gap-1">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              :icon="backIcon"
              :disabled="pageIndex <= 0"
              :aria-label="t('studio.viewer.prev_page')"
              @click="pageIndex--"
            />
            <span class="min-w-24 text-center text-xs font-medium tabular-nums text-ink-700" aria-live="polite">
              {{ t('studio.viewer.page', { page: currentPage?.page ?? pageIndex + 1, pages: pages.length }) }}
            </span>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              :icon="forwardIcon"
              trailing
              :disabled="pageIndex >= pages.length - 1"
              :aria-label="t('studio.viewer.next_page')"
              @click="pageIndex++"
            />
          </div>

          <div class="ms-auto flex items-center gap-1">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-minus"
              :disabled="zoom <= ZOOMS[0]"
              :aria-label="t('studio.viewer.zoom_out')"
              @click="stepZoom(-1)"
            />
            <button
              type="button"
              class="min-w-14 rounded-md px-1.5 py-1 text-center text-xs font-semibold tabular-nums text-ink-700 t-fast hover:bg-ink-100"
              :aria-label="t('studio.viewer.zoom_fit', { value: zoom })"
              :title="t('studio.viewer.zoom_fit', { value: zoom })"
              @click="zoom = 100"
            >
              {{ t('studio.viewer.zoom_value', { value: zoom }) }}
            </button>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-plus"
              :disabled="zoom >= ZOOMS[ZOOMS.length - 1]"
              :aria-label="t('studio.viewer.zoom_in')"
              @click="stepZoom(1)"
            />
          </div>
        </div>

        <!-- Stage -->
        <div class="flex min-h-0 flex-1 flex-col">
          <!-- Below 1280 the margin gives way to the pages: this page's changes, in words, in a strip over them -->
          <div v-if="mode === 'side'" class="change-strip flex xl:hidden" data-testid="studio-viewer-strip">
            <h3 class="margin-heading">{{ t('studio.viewer.margin_changes') }}</h3>
            <ol v-if="pageChanges.length" class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
              <li v-for="(change, changeIndex) in pageChanges" :key="changeIndex" class="min-w-0">
                <component
                  :is="changeBox(changeIndex) ? 'button' : 'p'"
                  :type="changeBox(changeIndex) ? 'button' : undefined"
                  class="margin-change"
                  :class="{ 'is-action': changeBox(changeIndex) }"
                  :data-testid="`studio-viewer-strip-change-${changeIndex}`"
                  @click="changeBox(changeIndex) && scrollToBox(changeBox(changeIndex))"
                >
                  <span class="sr-only">{{ changeSentence(change) }}</span>
                  <del v-if="change.before" class="margin-before" dir="auto" aria-hidden="true">{{ change.before }}</del>
                  <span v-else class="text-ink-400" aria-hidden="true">—</span>
                  <UIcon :name="forwardIcon" class="h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
                  <ins v-if="change.after" class="margin-after font-medium text-brand-800 no-underline" dir="auto" aria-hidden="true">{{ change.after }}</ins>
                  <span v-else class="text-ink-400" aria-hidden="true">—</span>
                  <span v-if="isLegalContext(change)" class="rounded-full bg-ink-100 px-1.5 text-xs text-ink-700">{{ t('studio.viewer.context_legal') }}</span>
                </component>
              </li>
            </ol>
            <p v-else class="text-xs text-ink-500">{{ t('studio.viewer.no_page_changes') }}</p>
          </div>

          <!-- Side by side: the twin pages, a rail of the page's changes between
               them, and the page's notes in the margin on a wide screen. -->
          <div v-if="mode === 'side'" class="grid min-h-0 flex-1 grid-cols-1 gap-px bg-ink-200 md:grid-cols-[minmax(0,1fr)_1.75rem_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_1.75rem_minmax(0,1fr)_16rem]">
            <template v-for="(side, sideIndex) in sides" :key="side.key">
            <section
              class="flex min-h-0 flex-col bg-ink-50"
              :aria-label="side.label"
            >
              <p class="flex items-center gap-1.5 border-b border-ink-200 bg-white px-4 py-1.5 text-xs font-semibold" :class="side.key === 'before' ? 'text-ink-700' : 'text-brand-700'">
                <span class="h-2 w-2 rounded-full" :class="side.key === 'before' ? 'bg-ink-400' : 'bg-brand-500'" aria-hidden="true" />
                {{ side.label }}
              </p>
              <div
                :ref="el => setPane(side.key, el)"
                class="studio-pane min-h-0 flex-1 overflow-auto p-3 sm:p-5"
                tabindex="0"
                @scroll="syncScroll(side.key)"
              >
                <div class="mx-auto shadow-[0_2px_10px_-4px_rgba(15,23,42,0.35)] ring-1 ring-ink-200" :style="{ width: `${zoom}%`, maxWidth: zoom > 100 ? 'none' : '56rem' }">
                  <PageImage
                    :src="side.key === 'before' ? currentPage?.before : currentPage?.after"
                    :boxes="currentPage?.boxes ?? []"
                    :show-boxes="showBoxes"
                    :tone="side.key"
                    :reveal-from="side.key === 'after' ? currentPage?.before : null"
                    :alt="`${side.label} — ${itemTitle}`"
                  />
                </div>
              </div>
            </section>

            <!-- The change rail: the whole page from top to bottom, a mark for
                 each change, and the part in view; a mark takes both pages to it. -->
            <div
              v-if="sideIndex === 0"
              class="change-rail hidden md:block"
              role="group"
              :aria-label="t('studio.viewer.rail_label')"
              data-testid="studio-viewer-rail"
            >
              <div class="change-rail-track">
                <span class="change-rail-line" aria-hidden="true" />
                <span
                  v-if="viewport"
                  class="change-rail-view"
                  :style="{ top: `${viewport.top}%`, height: `${viewport.height}%` }"
                  aria-hidden="true"
                />
                <button
                  v-for="(box, boxIndex) in railBoxes"
                  :key="boxIndex"
                  type="button"
                  class="change-rail-mark"
                  :style="{ top: `${(box.y + box.h / 2) * 100}%` }"
                  :aria-label="t('studio.viewer.rail_marker', { index: boxIndex + 1, total: railBoxes.length })"
                  :data-testid="`studio-viewer-rail-mark-${boxIndex}`"
                  @click="scrollToBox(box)"
                />
              </div>
            </div>
            </template>

            <!-- The margin: what the check found, and this page's changes. -->
            <aside class="margin-notes hidden xl:flex" :aria-label="t('studio.viewer.margin_title')" data-testid="studio-viewer-margin">
              <section v-if="item.reasons?.length || item.notes?.length" class="flex flex-col gap-1.5">
                <h3 class="margin-heading">{{ t('studio.results.reason_title') }}</h3>
                <p
                  v-for="reason in item.reasons"
                  :key="reason"
                  class="text-sm leading-6"
                  :class="item.grade === 'red' ? 'text-red-800' : 'text-amber-900'"
                  dir="auto"
                >
                  {{ reason }}
                </p>
                <p v-for="note in item.notes ?? []" :key="note" class="text-xs leading-5 text-ink-500" dir="auto">
                  <span class="sr-only">{{ t('studio.results.note') }}</span> {{ note }}
                </p>
              </section>

              <section class="flex flex-col gap-1.5">
                <h3 class="margin-heading">{{ t('studio.viewer.margin_changes') }}</h3>
                <ol v-if="pageChanges.length" class="flex flex-col gap-1.5">
                  <!-- A change is a button only when it can take the pages to its
                       mark; it is read as one sentence, before and after. -->
                  <li v-for="(change, changeIndex) in pageChanges" :key="changeIndex">
                    <component
                      :is="changeBox(changeIndex) ? 'button' : 'p'"
                      :type="changeBox(changeIndex) ? 'button' : undefined"
                      class="margin-change"
                      :class="{ 'is-action': changeBox(changeIndex) }"
                      :data-testid="`studio-viewer-change-${changeIndex}`"
                      @click="changeBox(changeIndex) && scrollToBox(changeBox(changeIndex))"
                    >
                      <span class="sr-only">{{ changeSentence(change) }}</span>
                      <del v-if="change.before" class="margin-before" dir="auto" aria-hidden="true">{{ change.before }}</del>
                      <span v-else class="text-ink-400" aria-hidden="true">—</span>
                      <UIcon :name="forwardIcon" class="h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
                      <ins v-if="change.after" class="margin-after font-medium text-brand-800 no-underline" dir="auto" aria-hidden="true">{{ change.after }}</ins>
                      <span v-else class="text-ink-400" aria-hidden="true">—</span>
                      <span v-if="isLegalContext(change)" class="rounded-full bg-ink-100 px-1.5 text-xs text-ink-700">{{ t('studio.viewer.context_legal') }}</span>
                    </component>
                  </li>
                </ol>
                <p v-else class="text-xs text-ink-500">{{ t('studio.viewer.no_page_changes') }}</p>
              </section>
            </aside>
          </div>

          <div v-else class="min-h-0 flex-1 overflow-auto bg-ink-50 p-3 sm:p-5">
            <div
              ref="swipeFrame"
              class="studio-swipe relative mx-auto select-none shadow-[0_2px_10px_-4px_rgba(15,23,42,0.35)] ring-1 ring-ink-200"
              :style="{ width: `${zoom}%`, maxWidth: zoom > 100 ? 'none' : '56rem' }"
              @pointerdown="startDrag"
            >
              <PageImage
                :src="currentPage?.after"
                :boxes="currentPage?.boxes ?? []"
                :show-boxes="showBoxes"
                tone="after"
                :alt="`${t('studio.plan.preview.after')} — ${itemTitle}`"
              />
              <div class="absolute inset-0" :style="{ clipPath: beforeClip }">
                <PageImage
                  :src="currentPage?.before"
                  :boxes="currentPage?.boxes ?? []"
                  :show-boxes="showBoxes"
                  tone="before"
                  :alt="`${t('studio.plan.preview.before')} — ${itemTitle}`"
                />
              </div>

              <span class="pointer-events-none absolute top-3 rounded-full bg-ink-100 px-2 py-0.5 text-xs font-semibold text-ink-800 shadow-xs" style="inset-inline-start: 0.75rem;">
                {{ t('studio.plan.preview.before') }}
              </span>
              <span class="pointer-events-none absolute top-3 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-800 shadow-xs" style="inset-inline-end: 0.75rem;">
                {{ t('studio.plan.preview.after') }}
              </span>

              <div
                class="absolute inset-y-0 z-10 w-0"
                :style="{ insetInlineStart: `${split}%` }"
              >
                <span class="absolute inset-y-0 -ms-px w-0.5 bg-ink-900/80" aria-hidden="true" />
                <button
                  type="button"
                  role="slider"
                  class="studio-swipe-handle sticky top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full bg-white text-ink-800 shadow-lg ring-1 ring-ink-300"
                  :aria-label="t('studio.viewer.swipe_handle')"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  :aria-valuenow="Math.round(split)"
                  :aria-valuetext="`${Math.round(split)}%`"
                  data-testid="studio-viewer-handle"
                  @keydown.stop="onHandleKey"
                >
                  <UIcon name="i-heroicons-arrows-right-left" class="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Decision bar -->
        <div
          class="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ink-200 bg-white px-3 py-3 sm:px-5"
        >
          <div class="min-w-0 flex-1">
            <!-- Beside the pages on a wide screen, the margin already says these. -->
            <p v-if="item.reasons?.length" class="flex items-start gap-1.5 text-sm text-ink-800" :class="{ 'xl:hidden': mode === 'side' }">
              <UIcon
                name="i-heroicons-information-circle"
                class="mt-0.5 h-4 w-4 shrink-0"
                :class="item.grade === 'red' ? 'text-red-600' : 'text-amber-600'"
                aria-hidden="true"
              />
              <span>{{ item.reasons.join(' · ') }}</span>
            </p>
            <p v-else-if="item.grade" class="text-sm text-ink-600">
              {{ t(`studio.grades.${item.grade}.description`) }}
            </p>
            <p v-if="item.notes?.length" class="mt-1 flex items-start gap-1.5 text-xs leading-5 text-ink-500" :class="{ 'xl:hidden': mode === 'side' }" data-testid="studio-viewer-notes">
              <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
              <span><span class="sr-only">{{ t('studio.results.note') }}</span> {{ item.notes.join(' · ') }}</span>
            </p>
            <p class="mt-1.5 hidden flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500 lg:flex" data-testid="studio-viewer-shortcuts">
              <span class="inline-flex items-center gap-1">
                <UKbd :value="isRtl ? '←' : '→'" />
                {{ t('studio.viewer.keys.next') }}
              </span>
              <span class="inline-flex items-center gap-1">
                <UKbd :value="isRtl ? '→' : '←'" />
                {{ t('studio.viewer.keys.previous') }}
              </span>
              <template v-if="decisions">
                <span class="inline-flex items-center gap-1">
                  <UKbd value="A" />
                  {{ t('studio.viewer.keys.approve') }}
                </span>
                <span class="inline-flex items-center gap-1">
                  <UKbd value="R" />
                  {{ t('studio.viewer.keys.reject') }}
                </span>
              </template>
              <span class="inline-flex items-center gap-1">
                <UKbd value="Esc" />
                {{ t('studio.viewer.keys.close') }}
              </span>
            </p>
          </div>

          <div v-if="decisions && canDecide" class="flex items-center gap-2">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-x-mark"
              :loading="deciding === item.id && decidingKind === 'reject'"
              :disabled="Boolean(deciding)"
              :label="t('studio.results.reject')"
              data-testid="studio-viewer-reject"
              @click="decide('reject')"
            />
            <UButton
              color="primary"
              icon="i-heroicons-check"
              :loading="deciding === item.id && decidingKind === 'approve'"
              :disabled="Boolean(deciding)"
              :label="t('studio.viewer.approve_this')"
              data-testid="studio-viewer-approve"
              @click="decide('approve')"
            />
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * The before/after viewer — the one place a person checks what the studio
 * did to a page.
 *
 * Two ways of looking: the pages side by side, scrolled together, for reading;
 * and a swipe, one page over the other, for spotting what moved. The changed
 * areas are outlined in both. "Before" always sits on the reading-start side,
 * so in Hebrew it is on the right in both modes.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import PageImage from '~/components/studio/PageImage.vue'
import { itemDecision, itemReviewable } from '~/lib/studio/run'
import { isolate } from '~/lib/studio/format'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

const ZOOMS = [50, 75, 100, 125, 150, 200, 300]

const props = defineProps({
  open: { type: Boolean, default: false },
  items: { type: Array, default: () => [] },
  index: { type: Number, default: 0 },
  decisions: { type: Boolean, default: false },
  deciding: { type: String, default: null },
  decidingKind: { type: String, default: null },
})

const emit = defineEmits(['update:open', 'update:index', 'decide'])

const { t } = useI18n()
const { direction, isRtl, backIcon, forwardIcon } = useAppDirection()

const isOpen = computed({
  get: () => props.open,
  set: value => emit('update:open', value),
})
const returnFocusIsOpen = useReturnFocus(() => isOpen.value)

const currentIndex = computed(() => Math.min(Math.max(0, props.index), Math.max(0, props.items.length - 1)))
const item = computed(() => props.items[currentIndex.value] ?? null)
const itemTitle = computed(() => item.value?.document?.title ?? item.value?.title ?? '')
const pages = computed(() => item.value?.pages ?? [])
const pageIndex = ref(0)
const currentPage = computed(() => pages.value[pageIndex.value] ?? null)

const mode = ref('side')
const showBoxes = ref(true)
const zoom = ref(100)
const split = ref(50)

const modes = computed(() => [
  { value: 'side', label: t('studio.viewer.modes.side'), icon: 'i-heroicons-view-columns' },
  { value: 'swipe', label: t('studio.viewer.modes.swipe'), icon: 'i-heroicons-arrows-right-left' },
])

const sides = computed(() => [
  { key: 'before', label: t('studio.plan.preview.before') },
  { key: 'after', label: t('studio.plan.preview.after') },
])

const canDecide = computed(() => itemReviewable(item.value))

const firstChangePageIndex = computed(() => {
  const index = pages.value.findIndex(page => (page?.boxes ?? []).length > 0)
  return index === -1 ? 0 : index
})

watch(() => item.value?.id, () => {
  pageIndex.value = firstChangePageIndex.value
  split.value = 50
  scheduleFirstChangeScroll()
})

function go(step) {
  const next = currentIndex.value + step
  if (next < 0 || next >= props.items.length) return
  emit('update:index', next)
}

function stepZoom(step) {
  const position = ZOOMS.findIndex(value => value >= zoom.value)
  const next = Math.min(ZOOMS.length - 1, Math.max(0, (position === -1 ? ZOOMS.length - 1 : position) + step))
  zoom.value = ZOOMS[next]
}

function decide(kind) {
  if (!canDecide.value || props.deciding) return
  emit('decide', item.value, kind)
}

// --- Side by side: the two panes scroll together -----------------------------

const panes = {}
let syncing = false

function setPane(key, el) {
  if (el) panes[key] = el
  else delete panes[key]
  if (key === 'before' && el) observePane(el)
}

function syncScroll(source) {
  measureViewport()
  if (syncing) return
  const from = panes[source]
  const to = panes[source === 'before' ? 'after' : 'before']
  if (!from || !to) return
  syncing = true
  to.scrollTop = from.scrollTop
  to.scrollLeft = from.scrollLeft
  requestAnimationFrame(() => { syncing = false })
}

// --- The change rail and the margin ---------------------------------------------

/** The page's changes from top to bottom, one mark each (boxes are merged per line). */
const railBoxes = computed(() => [...(currentPage.value?.boxes ?? [])].sort((a, b) => a.y - b.y))

/** The part of the page in view, as a share of the rail; none when it all fits. */
const viewport = ref(null)

function measureViewport() {
  const pane = panes.before
  let next = null
  if (pane?.scrollHeight) {
    const height = (pane.clientHeight / pane.scrollHeight) * 100
    if (height < 99) next = { top: (pane.scrollTop / pane.scrollHeight) * 100, height }
  }
  const current = viewport.value
  // Written only when it moves, so the observer below cannot feed itself.
  if (!next && !current) return
  if (next && current && Math.abs(next.top - current.top) < 0.1 && Math.abs(next.height - current.height) < 0.1) return
  viewport.value = next
}

// The band follows the page as its image loads, on zoom and when the window
// resizes, not only on scroll. The pane's function ref runs on every render,
// so the same pane is not observed again.
let paneObserver = null
let observedPane = null

function observePane(el) {
  if (el === observedPane || typeof ResizeObserver === 'undefined') return
  paneObserver?.disconnect()
  observedPane = el
  paneObserver = new ResizeObserver(() => {
    measureViewport()
    if (isOpen.value && railBoxes.value[0]) scheduleFirstChangeScroll()
  })
  paneObserver.observe(el)
  if (el.firstElementChild) paneObserver.observe(el.firstElementChild)
}

onBeforeUnmount(() => paneObserver?.disconnect())

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function scrollPaneToBox(pane, box, behavior) {
  const page = pane?.firstElementChild
  if (!box || !pane || !page) return
  // The page's top inside the pane's scrolled content (the pane is not an offset parent).
  const pageTop = page.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop
  const target = pageTop + box.y * page.getBoundingClientRect().height - pane.clientHeight / 3
  pane.scrollTo({ top: Math.max(0, target), behavior })
}

function scrollToBox(box) {
  if (!box) return
  const behavior = prefersReducedMotion() ? 'auto' : 'smooth'
  syncing = true
  scrollPaneToBox(panes.before, box, behavior)
  scrollPaneToBox(panes.after, box, behavior)
  requestAnimationFrame(() => { syncing = false })
  measureViewport()
}

function scheduleFirstChangeScroll() {
  nextTick(() => {
    const box = railBoxes.value[0]
    if (!box) {
      measureViewport()
      return
    }
    requestAnimationFrame(() => scrollToBox(box))
  })
}

/** This page's changes, in the order the document has them. */
const pageChanges = computed(() => {
  const page = currentPage.value?.page ?? pageIndex.value + 1
  return (item.value?.changes ?? []).filter(change => (change?.page ?? 1) === page)
})

/**
 * A change's mark, only when the page has one of each: changes carry no
 * position of their own, so with more than one the pairing would be a guess.
 */
function changeBox(changeIndex) {
  return changeIndex === 0 && pageChanges.value.length === 1 && railBoxes.value.length === 1 ? railBoxes.value[0] : null
}

function isLegalContext(change) {
  return ['legal_instrument', 'law_citation'].includes(change?.context_class)
}

/** A change, read aloud as one sentence: what it was, and what it became. */
function changeSentence(change) {
  const before = isolate(change?.before ?? '')
  const after = isolate(change?.after ?? '')
  if (change?.before && change?.after) return t('studio.viewer.change_replaced', { before, after })
  if (change?.after) return t('studio.viewer.change_added', { after })
  return t('studio.viewer.change_removed', { before })
}

watch([currentPage, zoom, mode], () => {
  scheduleFirstChangeScroll()
})

// --- Swipe --------------------------------------------------------------------

const swipeFrame = ref(null)

/** "Before" shows from the reading-start edge up to the divider. */
const beforeClip = computed(() => (isRtl.value
  ? `inset(0 0 0 ${100 - split.value}%)`
  : `inset(0 ${100 - split.value}% 0 0)`))

function splitFromPointer(clientX) {
  const rect = swipeFrame.value?.getBoundingClientRect()
  if (!rect?.width) return
  const fromStart = isRtl.value ? rect.right - clientX : clientX - rect.left
  split.value = Math.min(100, Math.max(0, (fromStart / rect.width) * 100))
}

function startDrag(event) {
  if (event.button !== undefined && event.button !== 0) return
  splitFromPointer(event.clientX)
  const move = moveEvent => splitFromPointer(moveEvent.clientX)
  const stop = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function onHandleKey(event) {
  const step = event.shiftKey ? 10 : 2
  const towardEnd = isRtl.value ? 'ArrowLeft' : 'ArrowRight'
  const towardStart = isRtl.value ? 'ArrowRight' : 'ArrowLeft'
  if (event.key === towardEnd) split.value = Math.min(100, split.value + step)
  else if (event.key === towardStart) split.value = Math.max(0, split.value - step)
  else if (event.key === 'Home') split.value = 0
  else if (event.key === 'End') split.value = 100
  else return
  event.preventDefault()
}

// --- Keyboard -----------------------------------------------------------------

function onKeydown(event) {
  const target = event.target
  if (target?.closest?.('input, textarea, [role="slider"], [contenteditable="true"]')) return

  const next = isRtl.value ? 'ArrowLeft' : 'ArrowRight'
  const previous = isRtl.value ? 'ArrowRight' : 'ArrowLeft'

  if (event.key === next) {
    event.preventDefault()
    go(1)
  } else if (event.key === previous) {
    event.preventDefault()
    go(-1)
  } else if (props.decisions && event.code === 'KeyA' && !event.metaKey && !event.ctrlKey) {
    event.preventDefault()
    decide('approve')
  } else if (props.decisions && event.code === 'KeyR' && !event.metaKey && !event.ctrlKey) {
    event.preventDefault()
    decide('reject')
  }
}

// Every opening starts the same way — side by side, changes outlined, page one
// at fit — so a walkthrough never inherits the last person's zoom or swipe.
watch(isOpen, (open) => {
  if (!open) return
  mode.value = 'side'
  showBoxes.value = true
  zoom.value = 100
  pageIndex.value = firstChangePageIndex.value
  scheduleFirstChangeScroll()
  nextTick(() => panes.before?.focus?.({ preventScroll: true }))
})
</script>

<style scoped>
.studio-swipe {
  touch-action: pan-y;
}

/* Sticky, so it stays halfway down the part of the page in view (at 100% the
   page is taller than the window, and the middle of the page is out of sight). */
.studio-swipe-handle {
  margin-inline-start: -1.375rem;
}

.change-rail {
  position: relative;
  background: var(--color-white, #fff);
}

/* Below the panes' label row, so the rail starts where the pages do. */
.change-rail-track {
  position: absolute;
  inset-block: 2.75rem 1rem;
  inset-inline: 0;
}

.change-rail-line {
  position: absolute;
  inset-block: 0;
  left: 50%;
  width: 1px;
  background: var(--color-ink-200);
}

.change-rail-view {
  position: absolute;
  left: 0.375rem;
  right: 0.375rem;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

.change-rail-mark {
  position: absolute;
  left: 50%;
  width: 0.75rem;
  height: 0.75rem;
  translate: -50% -50%;
  border-radius: 9999px;
  background: var(--color-brand-500);
  box-shadow: 0 0 0 2px var(--color-white, #fff);
  cursor: pointer;
  transition: scale 120ms ease-out;
}

.change-rail-mark:hover {
  scale: 1.25;
}

.change-rail-mark:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 2px;
}

.margin-notes {
  min-height: 0;
  flex-direction: column;
  gap: 1rem;
  overflow-y: auto;
  background: var(--color-white, #fff);
  padding: 1rem;
}

.margin-heading {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-500);
}

.margin-change {
  display: flex;
  width: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.375rem;
  border-radius: var(--ui-radius);
  padding: 0.375rem 0.5rem;
  text-align: start;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  transition: background-color 150ms ease-out;
}

.margin-change.is-action {
  cursor: pointer;
}

.margin-change.is-action:hover {
  background: var(--color-brand-50);
}

.margin-before,
.margin-after {
  overflow-wrap: anywhere;
}

/* "Before" in a neutral ink (its words here, its mark on the page): on this
   screen amber means «לבדיקה» only, the grade and what the check found. */
.margin-before {
  color: var(--color-ink-700);
  text-decoration-color: var(--color-ink-400);
}

.studio-pane :deep(.studio-box--before),
.studio-swipe :deep(.studio-box--before) {
  background: color-mix(in oklab, var(--color-ink-400) 25%, transparent);
  box-shadow: inset 0 -2px 0 var(--color-ink-500);
}

@media (forced-colors: active) {
  .studio-pane :deep(.studio-box--before),
  .studio-swipe :deep(.studio-box--before) {
    background: transparent;
    box-shadow: none;
  }
}

/* Below 1280: the page's changes in one strip over the two pages, wrapping when long. */
.change-strip {
  flex-wrap: wrap;
  align-items: center;
  gap: 0.125rem 0.75rem;
  border-bottom: 1px solid var(--color-ink-200);
  background: var(--color-white, #fff);
  padding: 0.25rem 0.75rem;
}

@media (min-width: 40rem) {
  .change-strip {
    padding-inline: 1.25rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .change-rail-mark,
  .margin-change {
    transition: none;
  }
}
</style>
