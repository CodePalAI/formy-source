<template>
  <section
    class="min-w-0 max-w-full space-y-3 ph-no-capture ph-sensitive sentry-block rr-block"
    data-clarity-mask="true"
    data-journey-private
    :aria-label="$t('document_template.original_document')"
    :aria-busy="loading"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="min-w-0 break-words text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ $t('document_template.original_document') }}
      </h3>
      <a
        v-if="downloadUrl && !error"
        :href="downloadUrl"
        :download="template.file_name || 'document.pdf'"
        class="inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium text-brand-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-500 dark:text-brand-300"
      >{{ $t('document_template.download_source') }}</a>
    </div>
    <slot name="before-pages" />
    <p v-if="loading" role="status" class="text-sm text-neutral-600 dark:text-neutral-300">
      {{ $t('document_template.loading') }}
    </p>
    <div v-if="error" role="alert" class="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
      <p>{{ error === 'hash_mismatch' ? $t('document_template.hash_mismatch') : $t('document_template.load_failed') }}</p>
      <UButton type="button" color="neutral" variant="outline" class="min-h-11" @click="loadSource">
        {{ $t('common.retry') }}
      </UButton>
    </div>
    <div ref="container" class="min-w-0 w-full overflow-hidden rounded-md border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-700">
      <div
        v-show="!error"
        ref="pageSurface"
        class="relative mx-auto w-full bg-white"
        :class="editable ? 'cursor-crosshair' : ''"
        :style="{ aspectRatio: `${pageSize.width} / ${pageSize.height}` }"
        @click="place"
      >
        <canvas
          v-show="rendered"
          ref="canvas"
          class="block w-full max-w-full"
          role="img"
          :aria-label="$t('document_template.page_count', { page, total: template.pages?.length || 0 })"
        />
        <slot v-if="rendered" :page="page" :page-width="pageWidth" :page-height="pageHeight" />
      </div>
    </div>
    <nav
      v-if="template.pages?.length > 1"
      class="flex flex-wrap items-center justify-between gap-2"
      :aria-label="$t('document_template.page_navigation')"
    >
      <UButton type="button" color="neutral" variant="outline" class="min-h-11" :disabled="page <= 1 || loading || !!error" @click="changePage(page - 1)">
        {{ $t('forms.buttons.previous') }}
      </UButton>
      <span class="text-sm text-neutral-600 dark:text-neutral-300" role="status">
        {{ $t('document_template.page_count', { page, total: template.pages.length }) }}
      </span>
      <UButton type="button" color="neutral" variant="outline" class="min-h-11" :disabled="page >= template.pages.length || loading || !!error" @click="changePage(page + 1)">
        {{ $t('forms.buttons.next') }}
      </UButton>
    </nav>
    <details v-if="rendered && !error" class="text-sm text-neutral-700 dark:text-neutral-200">
      <summary class="min-h-11 cursor-pointer rounded-md py-3 font-medium focus-visible:outline-2 focus-visible:outline-brand-500">
        {{ $t('document_template.accessible_text') }}
      </summary>
      <p class="whitespace-pre-wrap break-words" dir="auto">{{ extractedText || $t('document_template.no_text') }}</p>
    </details>
  </section>
</template>

<script setup>
import { loadDocumentPdfJs } from '~/lib/forms/document-template'
import { loadPrivateDocumentSource } from '~/lib/forms/document-source'

const props = defineProps({
  template: { type: Object, required: true },
  page: { type: Number, default: 1 },
  editable: { type: Boolean, default: false },
})
const emit = defineEmits(['ready', 'error', 'loading', 'update:page', 'place'])
const container = ref(null)
const pageSurface = ref(null)
const canvas = ref(null)
const loading = ref(true)
const error = ref(null)
const rendered = ref(false)
const extractedText = ref('')
const downloadUrl = ref(null)
const pageWidth = ref(0)
const pageHeight = ref(0)
const pageSize = computed(() => props.template.pages?.[props.page - 1] || { width: 1, height: 1 })
let pdf = null
let loadingTask = null
let renderTask = null
let abortController = null
let resizeObserver = null
let loadVersion = 0
let renderVersion = 0
let mounted = false
let lastWidth = 0

function releaseSource() {
  renderVersion++
  renderTask?.cancel()
  renderTask = null
  abortController?.abort()
  abortController = null
  const task = loadingTask
  loadingTask = null
  pdf = null
  if (task) Promise.resolve().then(() => task.destroy()).catch(() => {})
  if (downloadUrl.value) URL.revokeObjectURL(downloadUrl.value)
  downloadUrl.value = null
  if (canvas.value) {
    canvas.value.width = 0
    canvas.value.height = 0
  }
}

function fail(reason, version) {
  if (!mounted || version !== loadVersion) return
  error.value = reason?.code === 'hash_mismatch' ? 'hash_mismatch' : 'load_failed'
  loading.value = false
  rendered.value = false
  releaseSource()
  emit('error', error.value)
}

function renderPage() {
  if (!pdf || !mounted) return Promise.resolve()
  const sourceVersion = loadVersion
  const version = ++renderVersion
  const number = props.page
  const previous = renderTask
  previous?.cancel()
  loading.value = true
  rendered.value = false
  const current = () => mounted && sourceVersion === loadVersion && version === renderVersion
  return Promise.resolve(previous?.promise).catch(() => {}).then(() => {
    if (!current()) return null
    return pdf.getPage(number)
  }).then(page => {
    if (!page || !current()) return
    const viewport = page.getViewport({ scale: 1 })
    const expected = props.template.pages[number - 1]
    if (!expected || Math.abs(viewport.width - expected.width) > 1 || Math.abs(viewport.height - expected.height) > 1) {
      throw new Error('Unexpected page dimensions')
    }
    const width = Math.max(1, (container.value?.clientWidth || 640) - 10)
    const displayScale = width / viewport.width
    // One current-page canvas, at most 4M pixels or 4096px per edge.
    const pixelScale = Math.min(displayScale * Math.min(window.devicePixelRatio || 1, 2),
      Math.sqrt(4_000_000 / (viewport.width * viewport.height)),
      4096 / Math.max(viewport.width, viewport.height))
    const raster = page.getViewport({ scale: pixelScale })
    pageWidth.value = width
    pageHeight.value = viewport.height * displayScale
    canvas.value.width = Math.max(1, Math.floor(raster.width))
    canvas.value.height = Math.max(1, Math.floor(raster.height))
    renderTask = page.render({ canvasContext: canvas.value.getContext('2d'), viewport: raster, annotationMode: 0 })
    return Promise.all([
      renderTask.promise,
      page.getTextContent().then(content => content.items.map(item => `${item.str || ''}${item.hasEOL ? '\n' : ' '}`).join('')).catch(() => ''),
    ]).then(([, text]) => {
      if (!current()) return
      extractedText.value = text
      rendered.value = true
      loading.value = false
      error.value = null
      emit('ready', { revisionHash: props.template.revision_hash, sha256: props.template.sha256, page: number })
      page.cleanup()
    })
  }).catch(reason => {
    if (current()) fail(reason, sourceVersion)
  })
}

function loadSource() {
  const version = ++loadVersion
  releaseSource()
  loading.value = true
  rendered.value = false
  error.value = null
  extractedText.value = ''
  emit('loading')
  abortController = new AbortController()
  return loadPrivateDocumentSource(props.template, { signal: abortController.signal })
    .then(bytes => {
      if (!mounted || version !== loadVersion) return null
      downloadUrl.value = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      return loadDocumentPdfJs().then(pdfjs => {
        if (!mounted || version !== loadVersion) return null
        loadingTask = pdfjs.getDocument({
          data: bytes.slice(),
          isEvalSupported: false,
          useSystemFonts: true,
          stopAtErrors: true,
          disableAutoFetch: true,
          disableStream: true,
        })
        return loadingTask.promise
      })
    }).then(document => {
      if (!document || !mounted || version !== loadVersion) return
      if (document.numPages !== props.template.pages.length) throw new Error('Unexpected page count')
      pdf = document
      return nextTick().then(renderPage)
    }).catch(reason => fail(reason, version))
}

function changePage(page) {
  if (page < 1 || page > props.template.pages.length) return
  emit('update:page', page)
}

function place(event) {
  if (!props.editable || !rendered.value || loading.value || error.value) return
  const bounds = pageSurface.value.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  emit('place', { page: props.page, x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height })
}

watch([
  () => props.template.source_id,
  () => props.template.source_url,
  () => props.template.sha256,
  () => props.template.revision_hash,
], () => {
  if (mounted) loadSource()
})
watch(() => props.page, () => renderPage())

onMounted(() => {
  mounted = true
  loadSource()
  if (typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(entries => {
    const width = Math.round(entries[0]?.contentRect.width || 0)
    if (width > 0 && width !== lastWidth) {
      lastWidth = width
      if (pdf && !loading.value && !error.value) renderPage()
    }
  })
  resizeObserver.observe(container.value)
})
onBeforeUnmount(() => {
  mounted = false
  loadVersion++
  resizeObserver?.disconnect()
  releaseSource()
})
</script>
