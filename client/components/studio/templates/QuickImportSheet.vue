<template>
  <UModal
    v-model:open="isOpen"
    :fullscreen="narrow"
    :title="t('studio.templates.import.title')"
    :description="t('studio.templates.import.description')"
    :dismissible="!applying"
    :close="!applying"
    :ui="{
      content: narrow ? 'bg-white' : 'sm:max-w-5xl bg-white',
      header: 'pb-3',
      title: 'text-lg font-semibold text-ink-900',
      description: 'text-sm text-ink-600 text-pretty',
      body: 'p-0 sm:p-0 flex min-h-0 flex-1 flex-col',
      footer: 'flex flex-wrap items-center justify-end gap-2',
    }"
    :content="{ dir: direction }"
    @after:leave="emit('closed')"
  >
    <template #body>
      <div class="sheet" :class="[`is-${step}`, { 'is-narrow': narrow }]" data-testid="studio-template-import">
        <!-- 1. Where the headers come from: a file, or a form already in the library -->
        <section v-if="step === 'choose'" class="choose">
          <div
            class="drop"
            :class="{ 'is-over': dragging }"
            data-testid="studio-template-import-drop"
            @dragenter.prevent.stop="dragging = true"
            @dragover.prevent.stop="dragging = true"
            @dragleave.prevent.stop="onDragLeave"
            @drop.prevent.stop="onDrop"
          >
            <span class="drop-icon" aria-hidden="true">
              <UIcon name="i-heroicons-document-arrow-up" class="h-6 w-6" />
            </span>
            <p class="drop-title">{{ t('studio.templates.import.drop') }}</p>
            <UButton
              color="primary"
              size="lg"
              icon="i-heroicons-document-plus"
              class="press mt-3"
              :label="t('studio.templates.import.choose')"
              data-testid="studio-template-import-choose"
              @click="fileInput?.click()"
            />
            <p class="drop-hint">{{ t('studio.templates.import.hint') }}</p>
            <input
              ref="fileInput"
              type="file"
              :accept="IMPORT_ACCEPT"
              class="sr-only"
              tabindex="-1"
              aria-hidden="true"
              data-testid="studio-template-import-input"
              @change="onPick"
            >
          </div>

          <p v-if="error" class="sheet-error" role="alert" data-testid="studio-template-import-error">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{{ error }}</span>
          </p>

          <div class="or" aria-hidden="true"><span>{{ t('studio.templates.import.or') }}</span></div>

          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-rectangle-stack"
            class="press self-center"
            :label="t('studio.templates.import.library')"
            data-testid="studio-template-import-library"
            @click="openLibrary"
          />
        </section>

        <!-- 1b. A form from the library: searched by its number or its name -->
        <section v-else-if="step === 'library'" class="library" data-testid="studio-template-import-library-panel">
          <div class="library-bar">
            <UButton
              color="neutral"
              variant="ghost"
              :icon="backIcon"
              class="press shrink-0"
              :label="t('studio.templates.import.back')"
              data-testid="studio-template-import-library-back"
              @click="step = 'choose'"
            />
            <UInput
              ref="searchInput"
              v-model="search"
              icon="i-heroicons-magnifying-glass"
              :placeholder="t('studio.templates.import.library_search')"
              :aria-label="t('studio.templates.import.library_search')"
              :dir="fieldDir(search)"
              class="min-w-0 flex-1"
              data-testid="studio-template-import-library-search"
            />
          </div>

          <div class="library-body">
            <p v-if="error" class="sheet-error mb-4" role="alert" data-testid="studio-template-import-library-read-error">
              <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{{ error }}</span>
            </p>
            <div v-if="libraryError" class="library-state" role="alert">
              <p>{{ t('studio.templates.import.library_error') }}</p>
              <UButton color="neutral" variant="outline" size="sm" class="press" :label="t('studio.templates.import.retry')" @click="loadLibrary" />
            </div>
            <div v-else-if="libraryLoading && !libraryItems.length" class="library-grid" aria-busy="true">
              <span v-for="index in 8" :key="index" class="library-card is-skeleton">
                <USkeleton class="aspect-[1/1.414] w-full rounded-lg" />
                <USkeleton class="mt-2 h-3.5 w-4/5 rounded" />
              </span>
            </div>
            <p v-else-if="!libraryItems.length" class="library-state" role="status" data-testid="studio-template-import-library-empty">
              {{ search.trim() ? t('studio.templates.import.library_none') : t('studio.templates.import.library_empty') }}
            </p>
            <template v-else>
              <ul class="library-grid" :aria-busy="libraryLoading ? 'true' : undefined">
                <li v-for="doc in libraryItems" :key="doc.id">
                  <button
                    type="button"
                    class="library-card press"
                    :aria-label="t('studio.templates.import.library_pick_aria', { title: doc.title })"
                    :data-testid="`studio-template-import-library-doc-${doc.id}`"
                    @click="analyzeDocument(doc)"
                  >
                    <span class="library-thumb">
                      <img v-if="doc.thumbnailUrl && !brokenThumbs.has(doc.id)" :src="doc.thumbnailUrl" alt="" loading="lazy" decoding="async" @error="brokenThumbs = new Set([...brokenThumbs, doc.id])">
                      <UIcon v-else name="i-heroicons-document-text" class="h-8 w-8 text-ink-300" aria-hidden="true" />
                    </span>
                    <span class="library-title" dir="auto">{{ keepDashWithWord(doc.title) }}</span>
                    <span v-if="doc.formCode" class="library-code" dir="auto">{{ doc.formCode }}</span>
                  </button>
                </li>
              </ul>
              <p v-if="libraryTotal > libraryItems.length" class="library-more">
                {{ t('studio.templates.import.library_more', { shown: libraryItems.length, total: libraryTotal }) }}
              </p>
            </template>
          </div>
        </section>

        <!-- 2. The engine reads the page: a page with a light passing down it -->
        <section v-else-if="step === 'working'" class="working" role="status" data-testid="studio-template-import-working">
          <span class="scan-page" aria-hidden="true"><span class="scan-light" /></span>
          <p class="working-title">{{ t('studio.templates.import.working') }}</p>
          <p v-if="workingName" class="working-name" dir="auto">{{ keepDashWithWord(workingName) }}</p>
        </section>

        <!-- 3. The page with its bands, and beside it what each band is -->
        <section v-else ref="resultPane" class="result" data-testid="studio-template-import-result">
          <div ref="pagePane" class="result-page">
            <div class="result-frame" :style="frameStyle">
              <QuickImportBands
                :url="analysis.pageUrl"
                :width="analysis.width"
                :height="analysis.height"
                :whole="wholeBand(analysis)"
                :bands="bands"
                :lit="lit"
                :labels-outside="labelsOutside"
                :alt="t('studio.templates.import.page_alt', { page: analysis.page, name: analysis.name })"
                @update:bands="bands = $event"
                @light="lit = $event"
              />
              <span v-if="pageLoading" class="page-loading" role="status">
                <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
                {{ t('studio.templates.import.working_page', { page: pageLoading }) }}
              </span>
            </div>
          </div>

          <div class="result-controls">
            <div class="source-row">
              <UIcon :name="analysis.kind === 'image' ? 'i-heroicons-photo' : 'i-heroicons-document-text'" class="mt-0.5 h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
              <span class="source-name" dir="auto" data-testid="studio-template-import-source">{{ keepDashWithWord(analysis.name) }}</span>
              <UButton
                color="neutral"
                variant="link"
                size="sm"
                class="press shrink-0 px-0"
                :label="t('studio.templates.import.other_file')"
                data-testid="studio-template-import-other"
                @click="chooseAgain"
              />
            </div>

            <div v-if="analysis.pageCount > 1" class="pager" role="group" :aria-label="t('studio.templates.import.pages')">
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                square
                :icon="backIcon"
                class="press"
                :disabled="analysis.page <= 1 || Boolean(pageLoading)"
                :aria-label="t('studio.templates.import.page_prev')"
                data-testid="studio-template-import-page-prev"
                @click="goToPage(analysis.page - 1)"
              />
              <span class="pager-value">{{ t('studio.templates.import.page_of', { page: analysis.page, count: analysis.pageCount }) }}</span>
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                square
                :icon="forwardIcon"
                trailing
                class="press"
                :disabled="analysis.page >= analysis.pageCount || Boolean(pageLoading)"
                :aria-label="t('studio.templates.import.page_next')"
                data-testid="studio-template-import-page-next"
                @click="goToPage(analysis.page + 1)"
              />
            </div>

            <!-- A strip is the header, or the footer when said so -->
            <div v-if="wholeBand(analysis)" class="band-row" @pointerenter="lit = bands.imageRole" @pointerleave="lit = null">
              <p class="band-title">{{ t(`studio.templates.builder.groups.${bands.imageRole}`) }}</p>
              <p class="band-status">{{ t(bands.imageRole === 'footer' ? 'studio.templates.import.image_as_footer' : 'studio.templates.import.image_as_header') }}</p>
              <USwitch
                :model-value="bands.imageRole === 'footer'"
                :label="t('studio.templates.import.image_footer')"
                data-testid="studio-template-import-image-footer"
                @update:model-value="bands = { ...bands, imageRole: $event ? 'footer' : 'header' }"
              />
            </div>

            <template v-else>
              <div
                v-for="which in BANDS"
                :key="which"
                class="band-row"
                :class="{ 'is-lit': lit === which }"
                :data-testid="`studio-template-import-row-${which}`"
                @pointerenter="lit = which"
                @pointerleave="lit = null"
              >
                <p class="band-title">{{ t(`studio.templates.builder.groups.${which}`) }}</p>
                <p class="band-status">{{ bandStatus(which) }}</p>
                <!-- Said before anything is cut: what the engine will take out of the band as it is marked now -->
                <p v-if="willRemove(which)" class="band-remove" :data-testid="`studio-template-import-will-remove-${which}`">{{ willRemove(which) }}</p>
                <USwitch
                  :model-value="bandInUse(bands, which)"
                  :disabled="!marked(which)"
                  :data-testid="`studio-template-import-use-${which}`"
                  @update:model-value="setUse(which, $event)"
                >
                  <template #label>
                    {{ t('studio.templates.import.use') }}<span class="sr-only"> – {{ t(`studio.templates.builder.groups.${which}`) }}</span>
                  </template>
                </USwitch>
              </div>
            </template>

            <!-- A picture has no text to read: its own numbers cannot be taken out, so the person is told how to leave them out -->
            <p v-if="analysis.kind === 'image'" class="picture-note" data-testid="studio-template-import-picture-note">
              <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
              <span>{{ wholeBand(analysis) ? t('studio.templates.import.picture_note_banner') : t('studio.templates.import.picture_note') }}</span>
            </p>

            <p class="sr-only" role="status">{{ announcement }}</p>
            <p v-if="applyError" class="sheet-error" role="alert" data-testid="studio-template-import-apply-error">
              <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{{ applyError }}</span>
            </p>
          </div>
        </section>
      </div>
    </template>

    <template v-if="step === 'result'" #footer>
      <p v-if="!anyChosen" class="me-auto text-sm text-ink-600" data-testid="studio-template-import-none">{{ t('studio.templates.import.none_chosen') }}</p>
      <UButton color="neutral" variant="ghost" class="press max-sm:min-h-11" :label="t('studio.templates.import.cancel')" :disabled="applying" @click="isOpen = false" />
      <UButton
        color="primary"
        icon="i-heroicons-check"
        class="press max-sm:min-h-11"
        :label="applying ? t('studio.templates.import.applying') : t('studio.templates.import.apply')"
        :loading="applying"
        :disabled="!anyChosen || Boolean(pageLoading)"
        data-testid="studio-template-import-apply"
        @click="apply"
      />
    </template>
  </UModal>
</template>

<script setup>
/**
 * Headers from an existing file: one sheet for both bands, since one file
 * usually has both. A file is dropped or chosen, or a form is picked from
 * the library; the engine finds the page's header and footer (2 to 6
 * seconds); the page is shown large with both bands lit, each one's inner
 * edge dragged or moved by keyboard and each one used or not; "שימוש
 * בכותרות" crops them and hands them to the builder. The sheet keeps the
 * last source while the builder is open, so "החלפה" returns to it.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import QuickImportBands from '~/components/studio/templates/QuickImportBands.vue'
import { studioApi } from '~/api/studio'
import { normalizeDocument, normalizePage } from '~/lib/studio/normalize'
import { fieldDir, keepDashWithWord } from '~/lib/studio/format'
import {
  IMPORT_ACCEPT,
  bandInUse,
  bandMarked,
  candidatesIn,
  cropBands,
  importFileProblem,
  initialBands,
  normalizeAnalysis,
  normalizeCrop,
  wholeBand,
} from '~/lib/studio/templateImport'
import { readableServerMessage } from '~/lib/server-message'

const BANDS = ['header', 'footer']
const LIBRARY_PAGE = 24
const SEARCH_DEBOUNCE_MS = 300

const props = defineProps({
  open: { type: Boolean, default: false },
  workspaceId: { type: [String, Number], default: null },
  /** A file handed over to read at once (from the paths page). */
  file: { type: Object, default: null },
})

const emit = defineEmits(['update:open', 'apply', 'file-taken', 'closed'])

const { t, locale } = useI18n()
const { direction, backIcon, forwardIcon } = useAppDirection()
const narrow = useMediaQuery('(max-width: 767px)')

const isOpen = computed({
  get: () => props.open,
  set: value => emit('update:open', value),
})

/** choose · library · working · result */
const step = ref('choose')
const error = ref('')
const analysis = ref(null)
const bands = ref(null)
const lit = ref(null)
const workingName = ref('')
const pageLoading = ref(0)
const applying = ref(false)
const applyError = ref('')
/** Where to go back to when a reading fails: the file choice or the library. */
let from = 'choose'
let controller = null

watch(isOpen, (open) => {
  if (!open) {
    controller?.abort()
    if (step.value === 'working') step.value = analysis.value ? 'result' : from
    pageLoading.value = 0
    return
  }
  applyError.value = ''
  if (props.file) {
    takeFile(props.file)
    emit('file-taken')
    return
  }
  step.value = analysis.value ? 'result' : 'choose'
})

// --- A file ---------------------------------------------------------------------

const fileInput = ref(null)
const dragging = ref(false)

function onDragLeave(event) {
  if (event.currentTarget?.contains?.(event.relatedTarget)) return
  dragging.value = false
}

function onDrop(event) {
  dragging.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) takeFile(file)
}

function onPick(event) {
  const file = event.target?.files?.[0]
  event.target.value = ''
  if (file) takeFile(file)
}

function takeFile(file) {
  const problem = importFileProblem(file)
  if (problem) {
    error.value = t(`studio.templates.import.${problem}`)
    step.value = 'choose'
    return
  }
  from = 'choose'
  read({ file }, file.name)
}

function chooseAgain() {
  // Another source replaces this one: a page still being read is left behind
  controller?.abort()
  pageLoading.value = 0
  error.value = ''
  step.value = 'choose'
}

// --- Reading a page -------------------------------------------------------------

function read(source, name) {
  controller?.abort()
  const own = new AbortController()
  controller = own
  error.value = ''
  applyError.value = ''
  pageLoading.value = 0
  workingName.value = name ?? ''
  step.value = 'working'
  studioApi.templates.importAnalyze(props.workspaceId, source, { signal: own.signal })
    .then((response) => {
      if (own.signal.aborted) return
      const read = normalizeAnalysis(response)
      if (!read.pageUrl || !read.sourceId) throw new Error('no page')
      analysis.value = read
      bands.value = initialBands(read)
      step.value = 'result'
    })
    .catch((cause) => {
      if (own.signal.aborted) return
      error.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.import.analyze_error')
      step.value = from === 'library' ? 'library' : 'choose'
    })
}

/** Another page of the same source: read where the person is, the page dimmed meanwhile. */
function goToPage(page) {
  if (!analysis.value || page < 1 || page > analysis.value.pageCount) return
  controller?.abort()
  const own = new AbortController()
  controller = own
  pageLoading.value = page
  applyError.value = ''
  studioApi.templates.importAnalyze(props.workspaceId, { sourceId: analysis.value.sourceId, page }, { signal: own.signal })
    .then((response) => {
      if (own.signal.aborted) return
      const read = normalizeAnalysis(response)
      if (!read.pageUrl) throw new Error('no page')
      analysis.value = { ...read, sourceId: read.sourceId ?? analysis.value.sourceId, name: read.name || analysis.value.name }
      bands.value = initialBands(read)
    })
    .catch((cause) => {
      if (own.signal.aborted) return
      applyError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.import.analyze_error')
    })
    .finally(() => {
      if (controller === own) pageLoading.value = 0
    })
}

// --- The library ----------------------------------------------------------------

const search = ref('')
const searchInput = ref(null)
const libraryItems = ref([])
const libraryTotal = ref(0)
const libraryLoading = ref(false)
const libraryError = ref(false)
/** Thumbnails that did not load: the card shows its document mark instead of a broken picture. */
const brokenThumbs = ref(new Set())
let libraryController = null
let searchTimer = null

function openLibrary() {
  error.value = ''
  step.value = 'library'
  if (!libraryItems.value.length) loadLibrary()
  nextTick(() => searchInput.value?.inputRef?.focus?.())
}

function loadLibrary() {
  if (!props.workspaceId) return
  libraryController?.abort()
  const own = new AbortController()
  libraryController = own
  libraryLoading.value = true
  libraryError.value = false
  studioApi.documents.list(props.workspaceId, { search: search.value.trim() || undefined, page: 1, per_page: LIBRARY_PAGE }, { signal: own.signal })
    .then((response) => {
      if (own.signal.aborted) return
      const page = normalizePage(response)
      libraryItems.value = page.items.map(normalizeDocument).filter(Boolean).map(doc => ({
        id: doc.id,
        title: doc.title ?? doc.original_filename ?? '',
        formCode: doc.form_code ?? null,
        thumbnailUrl: doc.thumbnail_url ?? null,
      }))
      libraryTotal.value = page.total ?? libraryItems.value.length
    })
    .catch(() => {
      if (!own.signal.aborted) libraryError.value = true
    })
    .finally(() => {
      if (libraryController === own) libraryLoading.value = false
    })
}

watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(loadLibrary, SEARCH_DEBOUNCE_MS)
})

function analyzeDocument(doc) {
  from = 'library'
  read({ documentId: doc.id }, doc.title)
}

// --- The bands ------------------------------------------------------------------

/** A band marked on the page: found, or dragged open. */
function marked(which) {
  return bandMarked(bands.value?.[which])
}

function setUse(which, use) {
  bands.value = { ...bands.value, [which]: { ...bands.value[which], use } }
}

function bandStatus(which) {
  const band = bands.value?.[which]
  if (!band) return ''
  if (!marked(which)) return t(`studio.templates.import.missing_${which}`)
  if (!band.found) return t('studio.templates.import.marked')
  return t(`studio.templates.import.found_${which}`)
}

/** «נסיר מהקובץ את …»: the source's own numbers or title inside the band as it is marked now. */
function willRemove(which) {
  const kinds = candidatesIn(analysis.value, bands.value, which)
  if (!kinds.length) return ''
  const list = new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(kinds.map(kind => t(`studio.templates.builder.removed.kinds.${kind}`)))
  return t('studio.templates.import.will_remove', { list })
}

const anyChosen = computed(() => {
  if (!analysis.value || !bands.value) return false
  const chosen = cropBands(analysis.value, bands.value)
  return Boolean(chosen.header || chosen.footer)
})

const announcement = computed(() => {
  if (step.value !== 'result' || !analysis.value || wholeBand(analysis.value)) return ''
  const found = BANDS.filter(which => bands.value?.[which]?.found)
  if (found.length === 2) return t('studio.templates.import.found_both')
  if (found.length === 1) return t(`studio.templates.import.found_only_${found[0]}`)
  return t('studio.templates.import.found_none')
})

// --- The page's size in its pane ------------------------------------------------

const pagePane = ref(null)
const fit = ref(0)
/** Room beside the page for the bands' names. */
const labelsOutside = ref(false)
let observer = null

function measure() {
  const pane = pagePane.value
  if (!pane || !analysis.value) return
  const style = getComputedStyle(pane)
  const width = pane.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  const height = pane.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  const ratio = analysis.value.width / analysis.value.height
  // On a phone the page takes the width and the sheet scrolls; beside the controls it fits the height
  fit.value = Math.max(200, Math.floor(narrow.value ? width : Math.min(width, height * ratio)))
  labelsOutside.value = !narrow.value && (width - fit.value) / 2 >= 120
}

const frameStyle = computed(() => (fit.value ? { width: `${fit.value}px` } : {}))

const resultPane = ref(null)

watch([step, analysis, narrow], ([now], [before]) => {
  if (step.value !== 'result') return
  nextTick(() => {
    // A new reading starts at the page's top
    if (now !== before && resultPane.value) resultPane.value.scrollTop = 0
    observer?.disconnect()
    if (typeof ResizeObserver !== 'undefined' && pagePane.value) {
      observer = new ResizeObserver(measure)
      observer.observe(pagePane.value)
    }
    measure()
  })
})

onMounted(() => {
  if (props.open && props.file) {
    takeFile(props.file)
    emit('file-taken')
  }
})

// --- Using them -----------------------------------------------------------------

function apply() {
  if (!anyChosen.value || applying.value) return
  const chosen = cropBands(analysis.value, bands.value)
  applying.value = true
  applyError.value = ''
  studioApi.templates.importCrop(props.workspaceId, {
    sourceId: analysis.value.sourceId,
    page: analysis.value.page,
    header: chosen.header,
    footer: chosen.footer,
  })
    .then((response) => {
      const crop = normalizeCrop(response)
      if (!crop.header && !crop.footer) throw new Error('nothing cropped')
      // The source's name as a person calls it: a file's without its extension
      const name = analysis.value.name.replace(/\.(pdf|docx?|png|jpe?g)$/i, '')
      // Each band keeps how it was cut, so what was removed from it can be put back
      const named = which => (chosen[which] && crop[which]
        ? { ...crop[which], name, cut: { sourceId: analysis.value.sourceId, page: analysis.value.page, box: chosen[which] } }
        : null)
      emit('apply', { header: named('header'), footer: named('footer') })
      isOpen.value = false
    })
    .catch((cause) => {
      applyError.value = readableServerMessage(cause, { locale: locale.value }) || t('studio.templates.import.apply_error')
    })
    .finally(() => {
      applying.value = false
    })
}

onBeforeUnmount(() => {
  controller?.abort()
  libraryController?.abort()
  clearTimeout(searchTimer)
  observer?.disconnect()
})
</script>

<style scoped>
.sheet {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
}

.sheet:not(.is-narrow) {
  height: min(40rem, calc(100dvh - 12rem));
}

.press {
  transition: transform 160ms var(--ease-out), background-color 150ms ease, color 150ms ease;
}

.press:active {
  transform: scale(0.97);
}

/* --- Choose ---------------------------------------------------------------- */

.choose {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  justify-content: center;
  gap: 1rem;
  margin-inline: auto;
  width: min(100%, 34rem);
  padding: 1.5rem 1rem 2rem;
}

.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  border-radius: var(--radius-2xl);
  border: 1px dashed var(--color-ink-300);
  background: color-mix(in oklab, var(--color-ink-50) 70%, white);
  padding: 2.5rem 1.5rem;
  text-align: center;
  transition: border-color 150ms ease, background-color 150ms ease;
}

.drop.is-over {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
}

.drop-icon {
  display: flex;
  height: 3rem;
  width: 3rem;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-2xl);
  background: #fff;
  color: var(--color-brand-600);
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-xs);
}

.drop-title {
  margin-top: 0.75rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-ink-900);
}

.drop-hint {
  margin-top: 0.75rem;
  font-size: var(--text-xs);
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.or {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.or::before,
.or::after {
  content: '';
  height: 1px;
  flex: 1 1 auto;
  background: var(--color-ink-200);
}

.sheet-error {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  border-radius: var(--radius-xl);
  background: var(--color-red-50);
  padding: 0.5rem 0.75rem;
  font-size: var(--text-sm);
  line-height: 1.5rem;
  color: var(--color-red-800);
  box-shadow: inset 0 0 0 1px var(--color-red-200);
  text-wrap: pretty;
}

/* --- The library ------------------------------------------------------------ */

.library {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
}

.library-bar {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  border-bottom: 1px solid var(--color-ink-100);
  padding: 0.75rem 1rem;
}

.library-body {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 1rem;
}

.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  align-items: start;
  gap: 0.75rem;
}

.library-card {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 0.25rem;
  border-radius: var(--radius-xl);
  background: #fff;
  padding: 0.5rem;
  text-align: start;
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  cursor: pointer;
}

.library-card.is-skeleton {
  cursor: default;
}

@media (hover: hover) and (pointer: fine) {
  .library-card:not(.is-skeleton):hover {
    box-shadow: inset 0 0 0 1px var(--color-brand-300);
  }
}

.library-card:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.library-thumb {
  display: flex;
  aspect-ratio: 1 / 1.414;
  width: 100%;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: var(--radius-lg);
  background: var(--color-ink-50);
  box-shadow: inset 0 0 0 1px var(--color-ink-100);
}

.library-thumb img {
  height: 100%;
  width: 100%;
  object-fit: cover;
  object-position: top;
}

.library-title {
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1.35;
  color: var(--color-ink-900);
  text-wrap: balance;
  overflow-wrap: anywhere;
}

.library-code {
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-600);
}

.library-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 3rem 1rem;
  text-align: center;
  font-size: var(--text-sm);
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.library-more {
  margin-top: 1rem;
  text-align: center;
  font-size: var(--text-xs);
  color: var(--color-ink-600);
}

/* --- Working: a page, and a light passing down it ------------------------------ */

.working {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 3rem 1rem;
  text-align: center;
}

.scan-page {
  position: relative;
  display: block;
  height: 9.5rem;
  width: 6.75rem;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background:
    linear-gradient(var(--color-ink-100), var(--color-ink-100)) 50% 14% / 70% 0.375rem no-repeat,
    linear-gradient(var(--color-ink-100), var(--color-ink-100)) 50% 32% / 80% 0.25rem no-repeat,
    linear-gradient(var(--color-ink-100), var(--color-ink-100)) 50% 42% / 80% 0.25rem no-repeat,
    linear-gradient(var(--color-ink-100), var(--color-ink-100)) 50% 52% / 60% 0.25rem no-repeat,
    linear-gradient(var(--color-ink-100), var(--color-ink-100)) 50% 90% / 70% 0.25rem no-repeat,
    #fff;
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
}

.scan-light {
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 22%;
  background: linear-gradient(to bottom, transparent, color-mix(in oklab, var(--color-brand-500) 18%, transparent) 70%, color-mix(in oklab, var(--color-brand-500) 30%, transparent));
  border-bottom: 1.5px solid var(--color-brand-500);
  animation: scan 1.8s linear infinite;
}

@keyframes scan {
  from {
    transform: translateY(-100%);
  }

  to {
    transform: translateY(460%);
  }
}

.working-title {
  margin-top: 1rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-ink-900);
}

.working-name {
  max-width: 28rem;
  font-size: var(--text-sm);
  color: var(--color-ink-600);
  text-wrap: balance;
  overflow-wrap: anywhere;
}

/* --- The result: the page large, the controls beside it ------------------------ */

.result {
  display: grid;
  min-height: 0;
  flex: 1 1 auto;
  grid-template-columns: minmax(16rem, 19rem) minmax(0, 1fr);
}

.result-page {
  display: flex;
  min-height: 0;
  min-width: 0;
  grid-column: 2;
  grid-row: 1;
  align-items: center;
  justify-content: center;
  background: var(--color-ink-50);
  padding: 1.25rem;
}

.result-frame {
  position: relative;
  width: min(100%, 26rem);
}

.page-loading {
  position: absolute;
  top: 50%;
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--radius-full);
  background: #fff;
  padding: 0.375rem 0.75rem;
  font-size: var(--text-xs);
  font-weight: 600;
  white-space: nowrap;
  color: var(--color-ink-800);
  box-shadow: 0 0 0 1px var(--color-ink-200), var(--shadow-sm);
  transform: translate(-50%, -50%);
}

.result-controls {
  display: flex;
  min-height: 0;
  grid-column: 1;
  grid-row: 1;
  flex-direction: column;
  gap: 1rem;
  overflow-y: auto;
  border-inline-end: 1px solid var(--color-ink-100);
  padding: 1rem;
}

.source-row {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}

.source-name {
  min-width: 0;
  flex: 1 1 auto;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.5;
  color: var(--color-ink-900);
  text-wrap: balance;
  overflow-wrap: anywhere;
}

.pager {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.pager-value {
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-700);
}

.band-row {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  border-radius: var(--radius-xl);
  padding: 0.75rem;
  box-shadow: inset 0 0 0 1px var(--color-ink-200);
  transition: box-shadow 150ms ease;
}

.band-row.is-lit {
  box-shadow: inset 0 0 0 1px var(--color-brand-300);
}

/* What will be taken out: said in ink, not in the links' blue, since it does nothing when clicked */
.band-remove {
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-ink-700);
  text-wrap: pretty;
}

.picture-note {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.band-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-ink-900);
}

.band-status {
  font-size: var(--text-xs);
  line-height: 1.5;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

/* A phone: the page on top at the screen's width, the controls under it */
.sheet.is-narrow .result {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
}

/* The page keeps its whole height here (a shrunk, centred pane would cut its top) */
.sheet.is-narrow .result-page {
  display: block;
  flex: none;
  min-height: auto;
  padding: 1rem;
}

.sheet.is-narrow .result-frame {
  width: 100%;
}

.sheet.is-narrow .result-controls {
  overflow: visible;
  border-inline-end: 0;
  border-top: 1px solid var(--color-ink-100);
  padding-top: 1.25rem;
}

@media (prefers-reduced-motion: reduce) {
  .press,
  .drop,
  .band-row {
    transition: none;
  }

  .scan-light {
    animation: none;
    transform: translateY(40%);
  }
}
</style>
