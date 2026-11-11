<template>
  <UModal
    v-model:open="isModalOpen"
    :ui="{
      content: 'w-[calc(100vw-1rem)] sm:max-w-2xl max-h-[calc(100dvh-1rem)] sm:max-h-[calc(100dvh-3rem)]',
      header: 'p-4 sm:px-6',
      body: 'overflow-y-auto p-4 sm:p-6',
      footer: 'p-4 sm:px-6',
    }"
  >
    <template #header>
      <div class="flex items-center gap-2 w-full min-w-0">
        <UIcon
          :name="isSignature ? 'i-heroicons-pencil-square' : 'i-heroicons-paper-clip'"
          class="w-5 h-5 shrink-0 text-neutral-500"
        />
        <h2 class="text-base sm:text-lg font-semibold truncate">
          {{ title }}
        </h2>
      </div>
    </template>

    <template #body>
      <div class="space-y-3 sm:space-y-4">
        <!-- Preview -->
        <div
          class="flex items-center justify-center rounded-xl border border-default bg-neutral-50 p-2 sm:p-4 min-h-[160px] sm:min-h-[220px]"
        >
          <div
            v-if="loading"
            class="flex flex-col items-center gap-2 text-sm text-neutral-500"
          >
            <UIcon
              name="i-heroicons-arrow-path"
              class="w-5 h-5 animate-spin"
            />
            {{ $t('forms.submissions.file_preview.loading') }}
          </div>

          <img
            v-else-if="isImage && previewUrl && !previewFailed"
            :src="previewUrl"
            :alt="currentFile?.file_name"
            class="max-h-[42dvh] sm:max-h-[360px] max-w-full object-contain bg-white rounded-lg"
            @error="previewFailed = true"
          >

          <!-- PDFs render page-by-page onto canvases via pdf.js. `dir="ltr"` is
               deliberate: the pages are raster output whose internal reading
               order is baked in, so the surrounding RTL flow must not mirror
               the page sequence. -->
          <div
            v-else-if="isPdf && !previewFailed && pdfPages.length > 0"
            dir="ltr"
            class="w-full max-h-[42dvh] sm:max-h-[360px] overflow-y-auto flex flex-col items-center gap-3"
          >
            <canvas
              v-for="pageNumber in pdfPages"
              :key="pageNumber"
              :ref="element => registerPdfCanvas(pageNumber, element)"
              class="max-w-full h-auto rounded-lg border border-default bg-white"
            />
            <p
              v-if="pdfTotalPages > pdfPages.length"
              dir="rtl"
              class="text-xs text-neutral-500"
            >
              {{ $t('forms.submissions.file_preview.pdf_truncated', { shown: pdfPages.length, total: pdfTotalPages }) }}
            </p>
          </div>

          <div
            v-else
            class="flex flex-col items-center gap-2 text-center text-sm text-neutral-500"
          >
            <UIcon
              :name="previewFailed ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-document'"
              class="w-8 h-8"
            />
            <span>{{ previewFailed ? $t('forms.submissions.file_preview.preview_failed') : $t('forms.submissions.file_preview.no_preview') }}</span>
          </div>
        </div>

        <!-- Multiple files in the same cell -->
        <div
          v-if="files.length > 1"
          class="flex gap-2 overflow-x-auto pb-1"
        >
          <UButton
            v-for="(file, index) in files"
            :key="file.file_name"
            size="xs"
            :color="index === currentIndex ? 'primary' : 'neutral'"
            :variant="index === currentIndex ? 'solid' : 'outline'"
            :label="file.file_name"
            class="max-w-[220px] shrink-0 truncate"
            @click="selectFile(index)"
          />
        </div>

        <dl
          v-if="submittedAt"
          class="flex items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2.5"
        >
          <UIcon
            name="i-heroicons-calendar-days"
            class="w-5 h-5 shrink-0 text-neutral-500"
          />
          <div class="min-w-0">
            <dt class="text-xs text-neutral-500">
              {{ $t('forms.submissions.file_preview.submitted_at') }}
            </dt>
            <!-- The isolate goes on an inline span, not the `dd`: `dir` on a
                 block would also flip its `text-align: start` to the left and
                 break the RTL alignment it shares with the `dt` above. -->
            <dd class="text-sm font-semibold text-neutral-900">
              <span dir="ltr">{{ submittedAt }}</span>
            </dd>
          </div>
        </dl>

        <!-- "חתימה וחותמת": the signer signed over their company stamp. -->
        <dl
          v-if="stamp"
          class="flex items-center gap-3 rounded-lg bg-neutral-50 px-3 py-2.5"
          data-testid="submission-signature-stamp"
        >
          <UIcon
            name="i-lucide-stamp"
            class="w-5 h-5 shrink-0 text-neutral-500"
          />
          <div class="min-w-0">
            <dt class="text-xs text-neutral-500">
              {{ $t('forms.submissions.file_preview.stamp_title') }}
            </dt>
            <dd class="text-sm font-semibold text-neutral-900">
              {{ stamp.text }}<template v-if="stamp.at">
                · <span dir="ltr">{{ stamp.at }}</span>
              </template>
            </dd>
          </div>
        </dl>

        <!-- Signature evidence -->
        <UCollapsible
          v-if="isSignature"
          v-model:open="isEvidenceOpen"
          class="overflow-hidden rounded-xl border border-default"
        >
          <UButton
            class="group w-full rounded-none px-4 py-3"
            color="neutral"
            variant="ghost"
            icon="i-heroicons-shield-check"
            trailing-icon="i-heroicons-chevron-down"
            :label="$t('forms.submissions.file_preview.evidence_title')"
            :ui="{
              base: 'justify-between',
              leadingIcon: 'text-neutral-500',
              trailingIcon: 'group-data-[state=open]:rotate-180 transition-transform duration-200',
            }"
            block
          />

          <template #content>
            <div class="border-t border-default px-4 py-4">
              <div
                v-if="evidenceLoading"
                class="space-y-3"
                aria-live="polite"
              >
                <span class="sr-only">
                  {{ $t('forms.submissions.file_preview.evidence_loading') }}
                </span>
                <USkeleton class="h-5 w-48 max-w-full" />
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <USkeleton class="h-10 w-full" />
                  <USkeleton class="h-10 w-full" />
                </div>
              </div>

              <p
                v-else-if="!evidence"
                class="text-sm text-neutral-500"
              >
                {{ $t('forms.submissions.file_preview.evidence_unavailable') }}
              </p>

              <template v-else>
                <UBadge
                  :color="evidence.valid ? 'success' : 'warning'"
                  variant="subtle"
                  size="sm"
                  :label="evidence.valid
                    ? $t('forms.submissions.file_preview.evidence_valid')
                    : $t('forms.submissions.file_preview.evidence_invalid')"
                />
                <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm pt-3">
                  <div
                    v-for="detail in evidenceDetails"
                    :key="detail.label"
                    class="min-w-0"
                  >
                    <dt class="text-xs text-neutral-500">
                      {{ detail.label }}
                    </dt>
                    <!-- `dir` goes on an inline span, never the `dd`: on a
                         block it would also re-resolve `text-align: start` and
                         drag the value to the left of this RTL panel, away
                         from the `dt` above it. -->
                    <dd class="font-medium text-neutral-900 break-all">
                      <span :dir="detail.ltr ? 'ltr' : undefined">{{ detail.value }}</span>
                    </dd>
                  </div>
                </dl>
              </template>
            </div>
          </template>
        </UCollapsible>
      </div>
    </template>

    <template #footer>
      <div class="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 w-full">
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('common.close')"
          class="w-full sm:w-auto justify-center"
          @click="isModalOpen = false"
        />
        <UButton
          icon="i-heroicons-arrow-down-tray"
          :loading="downloading"
          :label="$t('forms.submissions.file_preview.download')"
          class="w-full sm:w-auto justify-center"
          @click="downloadFile"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { formsApi } from '~/api/forms'
import { formatHeDateTimeSlash } from '~/lib/formatDate'

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, default: null },
  property: { type: Object, default: null },
  files: { type: Array, default: () => [] },
  submission: { type: Object, default: null },
  initialIndex: { type: Number, default: 0 },
})

const emit = defineEmits(["close"])

const { t } = useI18n()
const alert = useAlert()

const currentIndex = ref(props.initialIndex)
const previewUrl = ref(null)
const previewFailed = ref(false)
const loading = ref(false)
const downloading = ref(false)
const evidence = ref(null)
const evidenceLoading = ref(false)
const evidenceLoaded = ref(false)
const isEvidenceOpen = ref(false)

// PDF preview state. Rendering is capped so a 200-page attachment cannot lock
// up the tab; `pdfLoadId` invalidates renders for a file the user navigated
// away from before its pages finished rasterising.
const PDF_MAX_PREVIEW_PAGES = 5
const pdfPages = ref([])
const pdfTotalPages = ref(0)
const pdfCanvasRefs = {}
let pdfDocument = null
let pdfLoadId = 0

const isModalOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) emit("close")
  },
})

const currentFile = computed(() => props.files[currentIndex.value] ?? null)
const isSignature = computed(() => props.property?.type === 'signature')

const title = computed(() => {
  if (props.property?.name) return props.property.name
  return isSignature.value
    ? t('forms.submissions.file_preview.signature_title')
    : t('forms.submissions.file_preview.file_title')
})

const isImage = computed(() => {
  const name = currentFile.value?.file_name ?? ''
  return ["png", "gif", "jpg", "jpeg", "webp", "tif"].some((suffix) =>
    name.toLowerCase().endsWith(suffix),
  )
})

const isPdf = computed(() => (currentFile.value?.file_name ?? '').toLowerCase().endsWith('.pdf'))

const formatDate = (value) => formatHeDateTimeSlash(value) || null

const submittedAt = computed(() => formatDate(props.submission?.created_at))

// How the signer got the stamp they signed over, and when they applied it.
// Literal keys, so the locale test can see every one of them.
const STAMP_SOURCE_KEYS = {
  photo: 'forms.submissions.file_preview.stamp_source_photo',
  upload: 'forms.submissions.file_preview.stamp_source_upload',
  maker: 'forms.submissions.file_preview.stamp_source_maker',
  remembered: 'forms.submissions.file_preview.stamp_source_remembered',
}
const stamp = computed(() => {
  if (!isSignature.value) return null
  const id = props.property?.id
  const record = id ? props.submission?.meta?.signature_stamps?.[id] : null
  if (!record || typeof record !== 'object') return null
  const source = STAMP_SOURCE_KEYS[record.source]
  return {
    text: [t('forms.submissions.file_preview.stamp_applied'), source ? t(source) : null].filter(Boolean).join(' · '),
    at: formatDate(record.applied_at),
  }
})

const evidenceDetails = computed(() => {
  if (!evidence.value) return []

  const rows = []
  const signedAt = formatDate(evidence.value.signed_at)
  if (signedAt) {
    rows.push({ label: t('forms.submissions.file_preview.signed_at'), value: signedAt, ltr: true })
  }
  rows.push({
    label: t('forms.submissions.file_preview.document_integrity'),
    value: t(`forms.submissions.file_preview.check_${evidence.value.checks?.document_integrity ?? 'unavailable'}`),
  })
  rows.push({
    label: t('forms.submissions.file_preview.audit_trail'),
    value: t(`forms.submissions.file_preview.check_${evidence.value.checks?.audit_trail ?? 'absent'}`),
  })
  if (evidence.value.checks?.stamp_integrity) {
    rows.push({
      label: t('forms.submissions.file_preview.stamp_integrity'),
      value: t(`forms.submissions.file_preview.check_${evidence.value.checks.stamp_integrity}`),
    })
  }
  if (evidence.value.identity?.present) {
    rows.push({
      label: t('forms.submissions.file_preview.verified_identity'),
      value: evidence.value.identity.email,
      ltr: true,
    })
  }
  if (evidence.value.document_hash) {
    rows.push({
      label: t('forms.submissions.file_preview.document_hash'),
      value: evidence.value.document_hash,
      ltr: true,
    })
  }
  return rows
})

/**
 * Ask the API for a freshly signed URL. The links embedded in the submissions
 * listing expire within minutes, so a table left open long enough would
 * otherwise hand the browser a dead link.
 */
const refreshUrl = () => {
  const file = currentFile.value
  if (!file || !props.form?.id) return Promise.resolve(null)

  return formsApi.submissions
    .fileLink(props.form.id, file.file_name)
    .then((response) => response?.url ?? null)
    .catch(() => file.file_url ?? null)
}

const registerPdfCanvas = (pageNumber, element) => {
  if (element) {
    pdfCanvasRefs[pageNumber] = element
  } else {
    delete pdfCanvasRefs[pageNumber]
  }
}

const resetPdfState = () => {
  pdfLoadId += 1
  pdfPages.value = []
  pdfTotalPages.value = 0
  Object.keys(pdfCanvasRefs).forEach((key) => delete pdfCanvasRefs[key])
  if (pdfDocument) {
    pdfDocument.destroy?.()
    pdfDocument = null
  }
}

// Mirrors the loader in `components/tools/PdfSigner.vue` so both surfaces share
// one worker registration.
const loadPdfJs = async () => {
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs')
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import('pdfjs-dist/build/pdf.worker.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  }
  return pdfjs
}

const renderPdf = async (url) => {
  if (import.meta.server) return

  resetPdfState()
  const loadId = pdfLoadId

  try {
    const pdfjs = await loadPdfJs()
    const document_ = await pdfjs.getDocument({ url, withCredentials: false }).promise
    if (loadId !== pdfLoadId) {
      document_.destroy?.()
      return
    }

    pdfDocument = document_
    pdfTotalPages.value = document_.numPages
    pdfPages.value = Array.from(
      { length: Math.min(document_.numPages, PDF_MAX_PREVIEW_PAGES) },
      (_, index) => index + 1,
    )

    await nextTick()

    for (const pageNumber of pdfPages.value) {
      if (loadId !== pdfLoadId) return
      const canvas = pdfCanvasRefs[pageNumber]
      if (!canvas) continue

      const page = await document_.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1.5 })
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    }
  } catch {
    if (loadId === pdfLoadId) {
      resetPdfState()
      previewFailed.value = true
    }
  }
}

const loadPreview = () => {
  previewFailed.value = false
  previewUrl.value = null
  resetPdfState()
  loading.value = true

  return refreshUrl()
    .then((url) => {
      previewUrl.value = url
      previewFailed.value = !url
      if (url && isPdf.value) return renderPdf(url)
      return null
    })
    .finally(() => {
      loading.value = false
    })
}

const loadEvidence = () => {
  if (evidenceLoaded.value || evidenceLoading.value) return

  evidenceLoaded.value = true
  const reference = props.submission?.submission_id
  if (!isSignature.value || !reference) {
    evidence.value = null
    return
  }

  evidenceLoading.value = true
  formsApi.signature
    .verify(reference)
    .then((response) => {
      evidence.value = response?.verification?.is_signed ? response.verification : null
    })
    .catch(() => {
      evidence.value = null
    })
    .finally(() => {
      evidenceLoading.value = false
    })
}

const selectFile = (index) => {
  currentIndex.value = index
  loadPreview()
}

const downloadFile = () => {
  if (import.meta.server || !currentFile.value) return

  downloading.value = true
  refreshUrl()
    .then((url) => {
      if (!url) {
        alert.error(t('forms.submissions.file_preview.download_failed'))
        return
      }
      const link = document.createElement('a')
      link.href = url
      link.download = currentFile.value.file_name
      link.rel = 'nofollow'
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    })
    .finally(() => {
      downloading.value = false
    })
}

watch(isEvidenceOpen, (isOpen) => {
  if (isOpen) loadEvidence()
})

watch(
  () => props.show,
  (isOpen) => {
    if (!isOpen) {
      isEvidenceOpen.value = false
      resetPdfState()
      return
    }
    currentIndex.value = props.initialIndex
    isEvidenceOpen.value = false
    evidence.value = null
    evidenceLoaded.value = false
    loadPreview()
  },
  { immediate: true },
)

onBeforeUnmount(resetPdfState)
</script>
