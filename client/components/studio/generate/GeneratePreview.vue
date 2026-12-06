<template>
  <section class="flex min-h-[34rem] scroll-mt-20 flex-col rounded-2xl border border-ink-200 bg-white shadow-sm lg:min-h-0" data-testid="studio-generate-preview">
    <!-- One bar over the stage: the panel's name with the form's own under it, and beside them its actions -->
    <header class="flex flex-col gap-2.5 border-b border-ink-100 px-4 py-3 sm:px-5">
      <div class="flex flex-wrap items-start gap-x-4 gap-y-2.5">
        <div class="flex min-w-0 flex-1 basis-48 items-start gap-2">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-ink-50 text-ink-700 ring-1 ring-inset ring-ink-200" aria-hidden="true">
            <UIcon name="i-heroicons-document-text" class="h-4 w-4" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex min-h-8 min-w-0 items-center gap-2">
              <h2 class="shrink-0 text-base font-semibold text-ink-900">{{ t('studio.generate.preview_title') }}</h2>
              <UBadge v-if="pages.length" color="neutral" variant="soft" class="shrink-0 rounded-full">
                {{ t('studio.generate.page_count', { count: pages.length }, pages.length) }}
              </UBadge>
            </div>
            <!-- The title gives way when room is short; the code and version, checked before printing, never do -->
            <p v-if="caption" class="text-sm leading-5 text-ink-600" dir="auto" :title="caption" data-testid="studio-generate-caption">
              <template v-if="captionTitle || captionCode">
                <span v-if="captionTitle" class="line-clamp-2 break-words text-pretty">{{ captionTitle }}</span>
                <span v-if="captionCode" class="block whitespace-nowrap">{{ captionCode }}</span>
              </template>
              <template v-else>{{ caption }}</template>
            </p>
          </div>
        </div>

        <!-- The library first; Word and PDF in one menu; the pages large -->
        <div v-if="hasDraft" class="flex shrink-0 flex-wrap items-center gap-2">
          <UButton
            color="primary"
            variant="solid"
            icon="i-heroicons-rectangle-stack"
            :label="saveButtonLabel"
            :loading="saveState === 'saving'"
            :disabled="!generatedId || generating || Boolean(renderError) || saveState === 'saving' || saveState === 'saved'"
            class="max-sm:min-h-11"
            data-testid="studio-generate-save"
            @click="$emit('save')"
          />
          <UDropdownMenu :items="downloadItems" :content="{ align: 'start' }">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-down-tray"
              trailing-icon="i-heroicons-chevron-down"
              :label="t('studio.generate.download')"
              :disabled="!docxUrl && !pdfUrl"
              class="max-sm:min-h-11"
              data-testid="studio-generate-download"
            />
          </UDropdownMenu>
          <!-- The way to check the form, named at every width (below 1280 the page is small); a click on a page opens it too -->
          <UButton
            v-if="pages.length"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-arrows-pointing-out"
            :label="t('studio.generate.enlarge')"
            :aria-label="t('studio.generate.enlarge_aria')"
            class="max-sm:min-h-11"
            data-testid="studio-generate-enlarge"
            @click="openViewer(0, $event)"
          />
        </div>
      </div>

      <!-- What the last follow-up changed, named from the form itself: one sentence a line, wrapped, never scrolled.
           A long list shows its first lines and the rest on request, so the form's pages keep their room. -->
      <div v-if="changeLines.length && !generating" class="flex flex-wrap items-start gap-x-2 gap-y-1" data-testid="studio-generate-changes">
        <span id="studio-generate-changes-title" class="inline-flex shrink-0 items-center gap-1 py-0.5 text-xs font-semibold leading-5 text-ink-700">
          <UIcon name="i-heroicons-sparkles" class="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />
          {{ t('studio.generate.change_title') }}:
        </span>
        <div class="flex min-w-0 flex-1 basis-48 flex-col items-start gap-1">
          <!-- Open, the list scrolls in its own box: a stop for the keyboard too (Safari gives none to a scroller) -->
          <ul
            id="studio-generate-changes-list"
            class="changes-list flex w-full flex-col items-start gap-1"
            :class="{ 'max-h-[40vh] overflow-y-auto overscroll-contain': changesCapped && changesOpen }"
            :tabindex="changesCapped && changesOpen ? 0 : undefined"
            aria-labelledby="studio-generate-changes-title"
          >
            <li
              v-for="line in shownChangeLines"
              :key="line"
              class="max-w-full rounded-lg bg-brand-50 px-2.5 py-0.5 text-xs font-medium leading-5 text-brand-800 ring-1 ring-inset ring-brand-100 break-words text-pretty"
              dir="auto"
            >
              {{ line }}
            </li>
          </ul>
          <button
            v-if="changesCapped"
            type="button"
            class="changes-toggle rounded-md px-1 text-xs font-semibold leading-5 text-brand-700 underline-offset-2 hover:underline"
            :aria-expanded="changesOpen"
            aria-controls="studio-generate-changes-list"
            data-testid="studio-generate-changes-toggle"
            @click="changesOpen = !changesOpen"
          >
            {{ changesOpen ? t('studio.generate.change_less') : t('studio.generate.change_more', { count: changeLines.length }) }}
          </button>
        </div>
      </div>
    </header>

    <!-- What became of the last action: saved, not rendered, not saved; before the first form, what unlocks the actions -->
    <div v-if="statusLine" class="border-b border-ink-100 px-4 py-2.5 sm:px-5">
      <div v-if="statusLine === 'saved'" class="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-inset ring-emerald-200" role="status" data-testid="studio-generate-saved">
        <UIcon name="i-heroicons-check-circle" class="h-5 w-5 text-emerald-600" aria-hidden="true" />
        <span>{{ t('studio.generate.save_success') }}</span>
        <UButton
          color="neutral"
          variant="link"
          size="xs"
          class="text-emerald-800"
          :to="{ name: 'studio-documents-id', params: { id: savedDocument.id } }"
          :label="t('studio.generate.open_saved')"
        />
      </div>
      <div
        v-else-if="statusLine === 'render-error'"
        class="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900 ring-1 ring-inset ring-amber-200"
        role="status"
        data-testid="studio-generate-render-error"
      >
        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <p class="min-w-0 flex-1">{{ renderError }}</p>
        <UButton
          v-if="canRerender"
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-arrow-path"
          class="shrink-0"
          :label="t('studio.generate.render_retry')"
          :loading="generating"
          :disabled="generating"
          data-testid="studio-generate-rerender"
          @click="$emit('rerender')"
        />
      </div>
      <div v-else-if="statusLine === 'save-error'" class="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm leading-6 text-red-800 ring-1 ring-inset ring-red-200" role="alert" data-testid="studio-generate-save-error">
        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
        <p>{{ saveError || t('studio.generate.save_error') }}</p>
      </div>
    </div>

    <div ref="pane" class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-ink-50/80 p-3 sm:p-5" data-testid="studio-generate-pages">
      <!-- The form's pages: as wide as the panel allows, scrolled in here when taller; each one opens large -->
      <div v-if="pages.length" class="mx-auto flex max-w-3xl flex-col items-center gap-5">
        <button
          v-for="(page, index) in pages"
          :key="page.page"
          type="button"
          class="preview-page block w-full overflow-hidden rounded-sm bg-white text-start shadow-[0_18px_45px_rgba(37,37,47,0.14)] ring-1 ring-ink-200/80"
          :aria-label="t('studio.generate.page_enlarge', { page: page.page })"
          :data-testid="`studio-generate-page-${page.page}`"
          @click="openViewer(index, $event)"
        >
          <PageImage :src="page.url" alt="" :boxes="marksOn(page.page)" :show-boxes="marksOn(page.page).length > 0" tone="section" @load="pageLoaded(page.page)" />
        </button>
      </div>

      <!-- The first form being built: an honest wait, not a frozen page -->
      <div v-else-if="generating" class="mx-auto flex max-w-3xl flex-col items-center gap-5" data-testid="studio-generate-building">
        <div class="w-full max-w-xl rounded-xl bg-white px-4 py-3 ring-1 ring-ink-200">
          <p class="flex items-center gap-2 text-sm font-semibold text-ink-900" role="status">
            <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
            {{ t('studio.generate.building_title') }}
          </p>
          <p class="mt-1 text-sm leading-6 text-ink-600">{{ t('studio.generate.building_body') }}</p>
          <p v-if="elapsed > 0" class="mt-1 text-pretty text-xs tabular-nums text-ink-500" aria-hidden="true">
            {{ t('studio.generate.elapsed', { count: elapsed }, elapsed) }}<template v-if="slow"> · {{ t('studio.generate.slow') }}</template>
          </p>
          <p v-if="slow" class="sr-only" role="status">{{ t('studio.generate.slow') }}</p>
          <UButton v-if="slow" color="neutral" variant="ghost" size="xs" class="mt-1" :label="t('studio.generate.cancel')" data-testid="studio-generate-cancel" @click="$emit('cancel')" />
        </div>
        <div class="skeleton-page w-full max-w-xl rounded-sm bg-white shadow-[0_18px_45px_rgba(37,37,47,0.14)] ring-1 ring-ink-200/80" aria-hidden="true">
          <span class="skeleton-bar is-head" />
          <span class="skeleton-bar is-title" />
          <template v-for="block in 3" :key="block">
            <span class="skeleton-bar is-section" />
            <span class="skeleton-row"><span /><span /><span /></span>
            <span class="skeleton-row"><span /><span /></span>
          </template>
        </div>
      </div>

      <!-- Before the first form: the template close up where the form is written, legible on a projector; the whole page beside it -->
      <figure v-else-if="templatePage && templateRegion" class="mx-auto flex w-full max-w-[40rem] flex-col gap-4" data-testid="studio-generate-preview-template">
        <TemplateInsertCrop :page="templatePage" :region="templateRegion" :parts="templateParts" :alt="t('studio.generate.preview_template_alt')" />
        <figcaption class="flex items-start gap-4">
          <span class="template-thumb relative w-20 shrink-0" :aria-label="t('studio.generate.preview_template_page')" role="img">
            <img :src="templatePage.url" alt="" class="block h-auto w-full rounded-sm bg-white ring-1 ring-ink-200" decoding="async">
            <span class="template-thumb-mark" :style="thumbMarkStyle" aria-hidden="true" />
          </span>
          <span class="flex items-start gap-1.5 pt-1 text-sm leading-6 text-ink-700 text-pretty">
            <UIcon name="i-heroicons-sparkles" class="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            {{ t('studio.generate.preview_template_line') }}
          </span>
        </figcaption>
      </figure>

      <div v-else class="flex min-h-[24rem] items-center justify-center rounded-2xl border border-dashed border-ink-300 bg-white/75 px-6 text-center" data-testid="studio-generate-preview-empty">
        <div class="max-w-sm">
          <span class="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-50 text-ink-400 ring-1 ring-ink-200">
            <UIcon name="i-heroicons-document-magnifying-glass" class="h-7 w-7" aria-hidden="true" />
          </span>
          <p class="mt-4 text-sm leading-6 text-ink-600">{{ t('studio.generate.preview_empty_body') }}</p>
        </div>
      </div>

      <!-- A follow-up being applied: the last form stays, with the same honest wait over it -->
      <Transition
        enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
        enter-from-class="opacity-0"
        leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
        leave-to-class="opacity-0"
      >
        <div v-if="generating && pages.length" class="sticky inset-x-0 bottom-0 z-10 mx-auto mt-4 flex max-w-xl justify-center" data-testid="studio-generate-preview-updating">
          <div class="w-full rounded-2xl bg-white px-4 py-3 text-sm shadow-lg ring-1 ring-ink-200">
            <p class="flex items-center gap-2 font-semibold text-ink-900" role="status">
              <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
              {{ t('studio.generate.updating_title') }}
            </p>
            <p class="mt-1 leading-6 text-ink-600">{{ t('studio.generate.updating_body') }}</p>
            <p v-if="elapsed > 0" class="mt-1 text-pretty text-xs tabular-nums text-ink-500" aria-hidden="true">
              {{ t('studio.generate.elapsed', { count: elapsed }, elapsed) }}<template v-if="slow"> · {{ t('studio.generate.slow') }}</template>
            </p>
            <p v-if="slow" class="sr-only" role="status">{{ t('studio.generate.slow') }}</p>
            <UButton v-if="slow" color="neutral" variant="ghost" size="xs" class="mt-1" :label="t('studio.generate.cancel')" data-testid="studio-generate-cancel" @click="$emit('cancel')" />
          </div>
        </div>
      </Transition>
    </div>

    <!-- The pages large, for reading on a projector -->
    <UModal
      v-model:open="viewerOpen"
      fullscreen
      :title="caption"
      :content="{ dir: direction }"
      :ui="{ body: 'bg-ink-100 p-3 sm:p-6', title: 'text-base font-semibold text-ink-900' }"
      @after:leave="returnFocus"
    >
      <template #body>
        <div class="mx-auto flex max-w-5xl flex-col gap-6" data-testid="studio-generate-viewer">
          <div
            v-for="page in pages"
            :key="page.page"
            :ref="el => setViewerPage(page.page, el)"
            class="overflow-hidden rounded-sm bg-white shadow-[0_18px_45px_rgba(37,37,47,0.18)] ring-1 ring-ink-200/80"
          >
            <PageImage :src="page.url" :alt="t('studio.generate.page_alt', { page: page.page })" :boxes="marksOn(page.page)" :show-boxes="marksOn(page.page).length > 0" tone="section" />
          </div>
        </div>
      </template>
    </UModal>
  </section>
</template>

<script setup>
/**
 * The form as it is being written: its pages, the way to keep it (Word, PDF,
 * the library), and what is happening meanwhile. A turn takes 20 to 30
 * seconds and the API says nothing until it ends, so the wait says what is
 * being done, how long it usually takes and how long it has been, and owns
 * up when it runs long. After a follow-up, what changed is named from the
 * form itself, and framed on its pages where the engine says it drew those
 * sections. The pages open large for a projector.
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import PageImage from '~/components/studio/PageImage.vue'
import TemplateInsertCrop from '~/components/studio/templates/TemplateInsertCrop.vue'
import { hasChanges, quotedNames } from '~/lib/studio/generate'

const props = defineProps({
  pages: { type: Array, default: () => [] },
  spec: { type: Object, default: null },
  generatedId: { type: String, default: null },
  docxUrl: { type: String, default: null },
  pdfUrl: { type: String, default: null },
  generating: { type: Boolean, default: false },
  /** When the turn being waited for began (ms), for the elapsed time. */
  startedAt: { type: Number, default: null },
  saveState: { type: String, default: 'idle' },
  savedDocument: { type: Object, default: null },
  saveError: { type: String, default: '' },
  /** The latest turn was understood but could not be rendered. */
  renderError: { type: String, default: '' },
  /** Whether the layout can be tried again without applying a request twice. */
  canRerender: { type: Boolean, default: true },
  /** What the last follow-up changed (see `specChanges`). */
  changes: { type: Object, default: null },
  /** Where the sections it added or changed are on the pages, `[{ key, page, box }]` (see `changedSectionMarks`). */
  marks: { type: Array, default: () => [] },
  /** The chosen template's page, and where it writes the form, shown before the first form. */
  templatePage: { type: Object, default: null },
  templateRegion: { type: Object, default: null },
  templateParts: { type: Array, default: () => [] },
})

const emit = defineEmits(['download-docx', 'download-pdf', 'save', 'rerender', 'cancel'])

const { t } = useI18n()
const { direction } = useAppDirection()

// Past the usual 20 to 30 seconds, the wait says so and offers a way out.
const SLOW_AFTER_SECONDS = 32

/** Each part is isolated, so a code like «בל/9xx» keeps its digits beside its letters, not across a «·». */
function isolate(part) {
  return `\u2068${part}\u2069`
}

const caption = computed(() => {
  // While the first form is built, the wait below says so; the header stays plain.
  if (!props.spec) return ''
  const parts = [props.spec.title, props.spec.form_code, props.spec.version_label].filter(Boolean).map(isolate)
  // A no-break space keeps each «·» at the end of its line, never opening the next one
  return parts.length ? parts.join('\u00a0· ') : t('studio.generate.preview_subtitle_ready')
})

/** The form's title, which gives way when room is short. */
const captionTitle = computed(() => String(props.spec?.title ?? '').trim())

/** Its code and version, «בל/9xx · 10.2026», on a line of their own. */
const captionCode = computed(() => [props.spec?.form_code, props.spec?.version_label].filter(Boolean).map(isolate).join('\u00a0· '))

const hasDraft = computed(() => Boolean(props.generatedId || props.pages.length || props.spec))

/** «הורדה»: Word and PDF; after a turn not laid out, each says it is the previous version. */
const downloadItems = computed(() => {
  const previous = props.renderError ? ` · ${t('studio.generate.previous_version')}` : ''
  return [[
    { label: `${t('studio.generate.download_word')}${previous}`, icon: 'i-heroicons-document-text', disabled: !props.docxUrl, 'data-testid': 'studio-generate-download-docx', onSelect: () => emit('download-docx') },
    { label: `${t('studio.generate.download_pdf')}${previous}`, icon: 'i-heroicons-document', disabled: !props.pdfUrl, 'data-testid': 'studio-generate-download-pdf', onSelect: () => emit('download-pdf') },
  ]]
})

/** Where the form is written, on the small whole page: a line where it starts, or the marker's box. */
const thumbMarkStyle = computed(() => {
  const box = props.templateRegion?.box
  if (!box) return {}
  const thin = box.h < 0.012
  return {
    left: `${(box.x * 100).toFixed(2)}%`,
    width: `${(box.w * 100).toFixed(2)}%`,
    top: `${((thin ? box.y + box.h / 2 : box.y) * 100).toFixed(2)}%`,
    height: thin ? '2px' : `${(box.h * 100).toFixed(2)}%`,
  }
})

const saveButtonLabel = computed(() => {
  if (props.saveState === 'saving') return t('studio.generate.saving')
  if (props.saveState === 'saved') return t('studio.generate.saved')
  return t('studio.generate.save')
})

// A form not laid out outranks an earlier save: its retry has to stay in reach.
const statusLine = computed(() => {
  if (props.renderError) return 'render-error'
  if (props.saveState === 'saved' && props.savedDocument) return 'saved'
  if (props.saveState === 'error') return 'save-error'
  return null
})

// --- The wait --------------------------------------------------------------------

const now = ref(Date.now())
let ticker = null

watch(() => props.generating, (generating) => {
  clearInterval(ticker)
  ticker = null
  now.value = Date.now()
  if (generating) ticker = setInterval(() => { now.value = Date.now() }, 1000)
}, { immediate: true })

onBeforeUnmount(() => clearInterval(ticker))

const elapsed = computed(() => (props.startedAt ? Math.max(0, Math.floor((now.value - props.startedAt) / 1000)) : 0))
const slow = computed(() => elapsed.value >= SLOW_AFTER_SECONDS)

// --- What changed ------------------------------------------------------------------

const changeLines = computed(() => {
  const changes = props.changes
  if (!hasChanges(changes)) return []
  return [
    ...changes.added.map(section => t('studio.generate.change_section_added', { section: sectionName(section) })),
    ...changes.updated.flatMap(sectionChangeSentences),
    ...changes.removed.map(section => t('studio.generate.change_removed', { title: section.title })),
    ...(changes.signatures ? [t('studio.generate.change_signatures')] : []),
    ...(changes.renamed ? [t('studio.generate.change_renamed', { title: changes.renamed })] : []),
  ]
})

function sectionName(section) {
  if (section?.n && section?.title) return t('studio.generate.change_section_number_title', { n: section.n, title: section.title })
  if (section?.n) return t('studio.generate.change_section_number', { n: section.n })
  return t('studio.generate.change_section_title', { title: section?.title ?? '' })
}

// A long list: its first lines, and the rest on request (a toggle that would show only one more is not offered)
const CHANGE_LINES_SHOWN = 3
const changesOpen = ref(false)
const changesCapped = computed(() => changeLines.value.length > CHANGE_LINES_SHOWN + 1)
const shownChangeLines = computed(() => (changesCapped.value && !changesOpen.value ? changeLines.value.slice(0, CHANGE_LINES_SHOWN) : changeLines.value))
watch(() => props.changes, () => {
  changesOpen.value = false
})

/** «"בנק", "סניף" ועוד שדה אחד»: the fields quoted, and the tail says it counts fields. */
function fieldList(labels) {
  return quotedNames(labels, more => t('studio.generate.change_more_fields', { count: more }, more))
}

function sectionChangeSentences(section) {
  const name = sectionName(section)
  const sentences = []
  const added = section.addedFields ?? []
  const removed = section.removedFields ?? []
  const renamed = section.renamedFields ?? []

  if (section.renamedFrom) {
    sentences.push(section?.n
      ? t('studio.generate.change_section_renamed', { section: t('studio.generate.change_section_number', { n: section.n }), from: section.renamedFrom, title: section.title })
      : t('studio.generate.change_section_renamed_plain', { from: section.renamedFrom, title: section.title }))
  }
  if (added.length) {
    sentences.push(t('studio.generate.change_fields_added', { section: name, fields: fieldList(added), count: added.length }, added.length))
  }
  if (removed.length) {
    sentences.push(t('studio.generate.change_fields_removed', { section: name, fields: fieldList(removed), count: removed.length }, removed.length))
  }
  renamed.forEach((field) => {
    sentences.push(t('studio.generate.change_field_renamed', { section: name, from: field.from, to: field.to }))
  })
  if (section.signer !== null && section.signer !== undefined) {
    sentences.push(section.signer
      ? t('studio.generate.change_section_signer', { section: name, role: section.signer })
      : t('studio.generate.change_section_signer_removed', { section: name }))
  }
  return sentences.length ? sentences : [t('studio.generate.change_section_updated', { section: name })]
}

const pane = ref(null)

// --- Where the last follow-up changed the form ---------------------------------------

const NO_MARKS = []

/** The marks on each page, shown with «מה השתנה»: not while another request is being applied. */
const marksByPage = computed(() => {
  const byPage = new Map()
  if (props.generating) return byPage
  for (const mark of Array.isArray(props.marks) ? props.marks : []) {
    if (!byPage.has(mark.page)) byPage.set(mark.page, [])
    byPage.get(mark.page).push(mark.box)
  }
  return byPage
})

function marksOn(number) {
  return marksByPage.value.get(number) ?? NO_MARKS
}

// After a follow-up the first mark comes into view, only as far as it has to, once its page is drawn.
let markToShow = null
watch(() => props.marks, (marks) => {
  markToShow = Array.isArray(marks) && marks.length ? marks[0].page : null
})

function pageLoaded(number) {
  if (markToShow !== number || props.generating) return
  markToShow = null
  nextTick(() => {
    const mark = pane.value?.querySelector(`[data-testid="studio-generate-page-${number}"] .studio-box--section`)
    mark?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  })
}

function reducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

// --- The pages large ---------------------------------------------------------------

const viewerOpen = ref(false)
const viewerPages = new Map()
let opener = null

function setViewerPage(number, el) {
  if (el) viewerPages.set(number, el)
  else viewerPages.delete(number)
}

function openViewer(index, event) {
  opener = event?.currentTarget ?? null
  viewerOpen.value = true
  const number = props.pages[index]?.page
  // Opened from a page, the large view starts at that page.
  setTimeout(() => viewerPages.get(number)?.scrollIntoView({ block: 'start' }), 120)
}

function returnFocus() {
  if (opener?.isConnected) opener.focus()
  opener = null
}
</script>

<style scoped>
.preview-page {
  cursor: zoom-in;
  transition: box-shadow 160ms ease-out;
}

.preview-page:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 3px;
}

.changes-toggle:focus-visible,
.changes-list:focus-visible {
  outline: 2px solid var(--color-brand-600);
  outline-offset: 1px;
}

/* The whole template page, small, with where the form is written marked */
.template-thumb-mark {
  position: absolute;
  border-radius: var(--radius-full);
  background: color-mix(in oklab, var(--color-brand-500) 70%, transparent);
}

.skeleton-page {
  display: flex;
  aspect-ratio: 1 / 1.414;
  flex-direction: column;
  gap: 0.75rem;
  padding: 8% 9%;
}

.skeleton-bar,
.skeleton-row > span {
  display: block;
  border-radius: 9999px;
  background: var(--color-ink-100);
}

.skeleton-bar.is-head {
  height: 0.75rem;
  width: 45%;
  align-self: flex-start;
}

.skeleton-bar.is-title {
  height: 1rem;
  width: 55%;
  align-self: center;
  margin-block: 0.5rem 0.75rem;
}

.skeleton-bar.is-section {
  height: 0.875rem;
  width: 100%;
  border-radius: 0.25rem;
  background: var(--color-ink-200);
}

.skeleton-row {
  display: flex;
  gap: 0.75rem;
}

.skeleton-row > span {
  height: 1.75rem;
  flex: 1;
  border-radius: 0.25rem;
  background: none;
  box-shadow: inset 0 -1px 0 var(--color-ink-200);
}

@media (prefers-reduced-motion: no-preference) {
  .skeleton-page {
    animation: skeleton-breathe 1.8s ease-in-out infinite;
  }
}

@keyframes skeleton-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

@media (prefers-reduced-motion: reduce) {
  .preview-page {
    transition: none;
  }
}
</style>
