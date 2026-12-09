<template>
  <!--
    The letterhead as it will print: the real PDF renderer, the same one the
    editor's PDF preview and the server use, drawn at print size and scaled
    to the panel. Page one shows the letterhead beside the form's own cover,
    logo and title; a continuation page shows it alone with the content.
  -->
  <div
    ref="root"
    class="space-y-2"
    data-testid="letterhead-preview"
  >
    <div
      v-if="caption || pageCount > 1"
      class="flex min-h-8 items-center justify-between gap-2"
    >
      <span
        :id="headingId"
        :class="caption ? 'text-xs font-medium text-ink-600' : 'sr-only'"
      >{{ t('brand.letterhead.preview_title') }}</span>
      <div
        v-if="pageCount > 1"
        class="inline-flex rounded-lg bg-surface-sunken p-0.5 ring-1 ring-inset ring-ink-200/80"
        role="group"
        :aria-labelledby="headingId"
      >
        <button
          v-for="option in pageOptions"
          :key="option.index"
          type="button"
          class="min-h-7 rounded-md px-2.5 text-xs font-medium outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-brand-300 motion-reduce:transition-none"
          :class="pageIndex === option.index ? 'bg-white text-ink-900 shadow-sm ring-1 ring-ink-200/80' : 'text-ink-600 hover:text-ink-900'"
          :aria-pressed="pageIndex === option.index ? 'true' : 'false'"
          :data-testid="`letterhead-preview-page-${option.index}`"
          @click="pageIndex = option.index"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <div
      ref="stage"
      class="relative overflow-hidden rounded-lg bg-surface-sunken p-2.5 ring-1 ring-inset ring-ink-200/70"
      :aria-label="t('brand.letterhead.preview_aria', { page: pageIndex + 1 })"
      role="img"
    >
      <div
        v-if="!pdfDocument"
        class="mx-auto aspect-[210/297] w-full animate-pulse rounded bg-white motion-reduce:animate-none"
      />
      <div
        v-else
        class="letterhead-preview-sheet mx-auto w-fit"
        :style="{ zoom: scale }"
        aria-hidden="true"
        inert
      >
        <PdfDocumentRenderer
          :document="pdfDocument"
          :page-index="pageIndex"
          class="shadow-sm"
          @update:pages="onPages"
        />
      </div>
    </div>

    <p
      v-if="pdfDocument && pageCount === 1 && note"
      class="text-xs leading-relaxed text-ink-500"
    >
      {{ note }}
    </p>

    <UButton
      v-if="canOpenLarge"
      size="sm"
      color="neutral"
      variant="outline"
      icon="i-heroicons-document-text"
      :label="t('brand.letterhead.preview_open_large')"
      @click="emit('open-large')"
    />
  </div>
</template>

<script setup>
import { useDebounceFn, useElementVisibility } from '@vueuse/core'
import PdfDocumentRenderer from '~/components/open/forms/components/form-components/PdfDocumentRenderer.vue'
import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'

const props = defineProps({
  /** The form as it will print: brand applied, the letterhead being edited set. */
  form: { type: Object, default: null },
  canOpenLarge: { type: Boolean, default: false },
  /** Off where a control or a dialog title around the preview already names it. */
  caption: { type: Boolean, default: true },
  /** Said under a one-page document, where the continuation page cannot show. */
  note: { type: String, default: '' },
})

const emit = defineEmits(['open-large'])
const { t } = useI18n()
const headingId = useId()

// Rebuilt after typing settles: the renderer measures its pages, and doing
// that on every keystroke of an organisation's name would be wasted work.
// Nor is it built while the panel is folded away (settings groups hide with
// `v-show`), so a closed group costs nothing; it catches up when it opens.
//
// The renderer gets a plain snapshot rather than the live draft: reading the
// draft would make it re-render on every edit, debounce or not.
const root = ref(null)
const visible = useElementVisibility(root)
const snapshot = shallowRef(null)

function takeSnapshot() {
  if (!visible.value) return
  try {
    snapshot.value = props.form ? JSON.parse(JSON.stringify(props.form)) : null
  } catch {
    snapshot.value = null
  }
}

const scheduleSnapshot = useDebounceFn(takeSnapshot, 180)
watch(() => props.form, scheduleSnapshot, { deep: true })
watch(visible, (isVisible) => {
  if (isVisible) takeSnapshot()
}, { immediate: true })

const pdfDocument = computed(() => {
  const form = snapshot.value
  if (!form) return null
  try {
    return buildPdfDocument(form, { isRtl: form.layout_rtl !== false, translate: t })
  } catch (error) {
    console.error('Failed to build the letterhead preview:', error)
    return null
  }
})

const pageCount = ref(0)
const pageIndex = ref(0)
const onPages = (pages) => {
  pageCount.value = Array.isArray(pages) ? pages.length : 0
  if (pageIndex.value > Math.max(0, pageCount.value - 1)) pageIndex.value = 0
  nextTick(measure)
}

const pageOptions = computed(() => [
  { index: 0, label: t('brand.letterhead.preview_page_first') },
  { index: 1, label: t('brand.letterhead.preview_page_next') },
])

// Print size (794 px wide) scaled to the panel, never up.
const stage = ref(null)
const scale = ref(0.35)
let observer = null

function measure() {
  const element = stage.value
  if (!element) return
  const page = element.querySelector('.pdf-page:not(.pdf-page--offstage)') || element.querySelector('.pdf-page')
  const natural = page?.offsetWidth || 794
  const available = element.clientWidth - 20
  if (available > 0) scale.value = Math.min(1, Math.max(0.2, available / natural))
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && stage.value) {
    observer = new ResizeObserver(measure)
    observer.observe(stage.value)
  }
})

watch(pdfDocument, () => nextTick(measure))

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>
