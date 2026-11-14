<template>
  <component
    :is="isMobile ? UDrawer : USlideover"
    :open="open"
    :title="title"
    :description="$t('batch_fill.preview.description')"
    v-bind="isMobile ? {} : { side: isRtl ? 'left' : 'right', modal: false, overlay: false }"
    :content="panelContent"
    :ui="isMobile
      ? { title: 'text-base font-semibold text-ink-900', body: 'px-3 pb-4' }
      : { content: 'w-full sm:max-w-2xl', body: 'p-4 sm:p-5', header: 'pe-14' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <div class="flex flex-col gap-3">
        <div
          v-if="rows.length > 1"
          class="flex items-center justify-between gap-2"
        >
          <UButton
            color="neutral"
            variant="outline"
            class="batch-fill-press min-h-11 min-w-11"
            :icon="isRtl ? 'i-heroicons-chevron-right' : 'i-heroicons-chevron-left'"
            :disabled="index === 0"
            :aria-label="$t('batch_fill.preview.previous')"
            @click="$emit('update:index', index - 1)"
          />
          <p
            class="text-sm text-ink-700"
            aria-live="polite"
          >
            {{ $t('batch_fill.preview.position', { current: index + 1, total: rows.length }) }}
          </p>
          <UButton
            color="neutral"
            variant="outline"
            class="batch-fill-press min-h-11 min-w-11"
            :icon="isRtl ? 'i-heroicons-chevron-left' : 'i-heroicons-chevron-right'"
            :disabled="index >= rows.length - 1"
            :aria-label="$t('batch_fill.preview.next')"
            @click="$emit('update:index', index + 1)"
          />
        </div>

        <p
          v-if="expected"
          class="text-xs text-ink-500"
        >
          {{ $t('batch_fill.preview.number_note', { number: expected }) }}
        </p>

        <div
          ref="stage"
          class="batch-fill-preview-stage overflow-hidden rounded-lg bg-surface-sunken p-3"
        >
          <div
            class="batch-fill-preview-sheet mx-auto"
            :style="{ zoom: scale }"
          >
            <PdfDocumentRenderer
              v-if="pdfDocument"
              :document="pdfDocument"
              class="shadow-sm"
            />
          </div>
        </div>
      </div>
    </template>
  </component>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { UDrawer, USlideover } from '#components'
import PdfDocumentRenderer from '~/components/open/forms/components/form-components/PdfDocumentRenderer.vue'
import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { useWorkspaceBrand } from '~/composables/forms/useWorkspaceBrand.js'

/**
 * The exact PDF a row will produce, before it is created: built from the
 * row's answers for this round by the same document model the server renders,
 * with the running number it is expected to get. Pages through the ticked
 * rows one at a time, the way a mail merge preview does. From 640px it sits
 * beside the grid without blocking it.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  form: { type: Object, required: true },
  rows: { type: Array, default: () => [] },
  index: { type: Number, default: 0 },
  answersFor: { type: Function, required: true },
  expectedFor: { type: Function, default: () => null },
  titleFor: { type: Function, default: () => '' },
  isMobile: { type: Boolean, default: false },
})

defineEmits(['update:open', 'update:index'])

const { t } = useI18n()
const { isRtl } = useAppDirection()

/**
 * From 640px the panel sits beside the grid without blocking it, as a
 * non-modal dialog. Left to itself, a non-modal dialog closes on any click or
 * focus outside it, so a dialog handing focus back as it closed, or the grid
 * taking focus, shut it before it was seen. Working beside it must leave it
 * open; Escape and its close button still close it.
 */
const panelContent = computed(() => ({
  'data-testid': 'batch-fill-preview-panel',
  ...(props.isMobile ? {} : { onInteractOutside: keepOpen }),
}))

function keepOpen(event) {
  event.preventDefault()
}

// The sheet each row will print: in the workspace brand and letterhead.
const { brandForm } = useWorkspaceBrand()

const row = computed(() => props.rows[props.index] ?? null)
const expected = computed(() => (row.value ? props.expectedFor(row.value) : null))
const title = computed(() => (row.value ? props.titleFor(row.value) : '') || t('batch_fill.preview.title'))

const pdfDocument = computed(() => {
  if (!props.open || !row.value) return null
  const data = { ...props.answersFor(row.value) }
  const numberField = (props.form?.properties ?? []).find(field => field.type === 'text' && field.generates_auto_increment_id)
  if (numberField && expected.value) data[numberField.id] = expected.value
  return buildPdfDocument(brandForm(props.form), {
    submission: { id: null, data, created_at: new Date().toISOString() },
    isRtl: props.form?.layout_rtl !== false,
  })
})

// The page is drawn at print size and scaled to the panel, so the preview
// shows the whole sheet as it will print rather than a reflowed copy.
const stage = ref(null)
const scale = ref(1)
let observer = null

function measure() {
  const element = stage.value
  const page = element?.querySelector('.pdf-page')
  if (!element || !page) return
  const available = element.clientWidth - 24
  const natural = page.offsetWidth || 794
  scale.value = Math.min(1, Math.max(0.3, available / natural))
}

watch(() => [props.open, pdfDocument.value], () => nextTick(() => {
  measure()
  if (!observer && stage.value && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(stage.value)
  }
}))

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
</script>
