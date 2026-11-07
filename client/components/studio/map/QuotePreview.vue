<template>
  <UModal
    v-model:open="isOpen"
    :title="title"
    :content="{ dir: direction }"
    :ui="{ content: 'sm:max-w-3xl', body: 'p-0 sm:p-0', title: 'text-base font-semibold text-ink-900' }"
    @after:leave="emit('closed')"
  >
    <template #body>
      <div v-if="quote" class="flex flex-col" data-testid="studio-quote-preview">
        <!-- The quote, as the form says it -->
        <figure class="border-b border-ink-200 px-4 py-3 sm:px-5">
          <blockquote class="text-sm leading-6 text-ink-900" dir="auto">{{ quotePhrase(quote.text) }}</blockquote>
          <figcaption class="mt-1 flex items-center gap-1.5 text-xs font-medium text-ink-700">
            <UIcon name="i-heroicons-check" class="h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            {{ t('studio.read.checked') }}
          </figcaption>
        </figure>

        <!-- Its page, with the quote marked -->
        <p v-if="!quote.page" class="px-4 py-6 text-sm text-ink-600 sm:px-5">{{ t('studio.read.preview_no_page') }}</p>
        <div v-else-if="loading" class="px-4 py-5 sm:px-5" aria-busy="true">
          <p class="sr-only" role="status">{{ t('studio.read.preview_loading') }}</p>
          <USkeleton class="mx-auto aspect-[1/1.414] w-full max-w-md rounded-sm" />
        </div>
        <p v-else-if="!pageImage" class="px-4 py-6 text-sm text-ink-600 sm:px-5" role="status">{{ t('studio.read.preview_unavailable') }}</p>
        <div v-else ref="scroller" class="max-h-[68vh] overflow-auto bg-ink-50 p-3 sm:p-5" tabindex="0" :aria-label="title">
          <div ref="sheet" class="mx-auto max-w-2xl shadow-[0_2px_10px_-4px_rgba(15,23,42,0.35)] ring-1 ring-ink-200">
            <PageImage
              :src="pageImage.url"
              :boxes="quote.boxes"
              tone="quote"
              :alt="title"
              @load="showQuote"
            />
          </div>
          <p v-if="!quote.boxes.length" class="mt-3 text-center text-xs text-ink-600">{{ t('studio.read.preview_no_place') }}</p>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <UButton
          v-if="document?.id"
          :to="{ name: 'studio-documents-id', params: { id: document.id } }"
          color="neutral"
          variant="ghost"
          trailing-icon="i-heroicons-arrow-left"
          :ui="{ trailingIcon: 'ltr:-scale-x-100' }"
          :label="t('studio.read.open_form')"
        />
        <UButton color="neutral" variant="outline" :label="t('studio.read.close')" @click="isOpen = false" />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * One quote of a document answer on its page: the words as the form has
 * them, checked against it, and the page they are on with them marked like a
 * marker pen. A quote placed on no page shows its words only; a page without
 * the quote's place opens at the top.
 */
import { computed, nextTick, ref } from 'vue'
import PageImage from '~/components/studio/PageImage.vue'
import { useStudioDocument, useStudioVersionPages } from '~/composables/studio/useStudioDocuments'
import { isolate, quotePhrase } from '~/lib/studio/format'

const props = defineProps({
  open: { type: Boolean, default: false },
  workspaceId: { type: [String, Number], default: null },
  /** A normalised quote: `{ n, documentId, text, page, boxes }`. */
  quote: { type: Object, default: null },
  /** The answer's form the quote comes from: `{ id, versionId, title, formCode }`. */
  document: { type: Object, default: null },
})

const emit = defineEmits(['update:open', 'closed'])

const { t } = useI18n()
const { direction } = useAppDirection()

const isOpen = computed({
  get: () => props.open,
  set: value => emit('update:open', value),
})

const formLabel = computed(() => {
  if (!props.document) return ''
  return props.document.formCode ? t('studio.read.form', { code: isolate(String(props.document.formCode)) }) : props.document.title
})

const title = computed(() => (props.quote?.page
  ? t('studio.read.preview_title', { form: formLabel.value, page: props.quote.page })
  : formLabel.value))

// The answer names the version it read; an older answer may not, and then
// the form's current version is the one to show.
const needsVersion = computed(() => Boolean(props.open && props.quote?.page && props.document?.id && !props.document.versionId))
const { document: storedDocument, query: documentQuery } = useStudioDocument(() => props.workspaceId, () => (needsVersion.value ? props.document.id : null))

const versionId = computed(() => {
  if (props.document?.versionId) return props.document.versionId
  const doc = storedDocument.value
  return doc?.current_version?.id ?? doc?.versions?.find(version => version.is_current)?.id ?? doc?.versions?.[0]?.id ?? null
})

const pagesFor = computed(() => (props.open && props.quote?.page ? props.document?.id ?? null : null))
const { query: pagesQuery, pages } = useStudioVersionPages(() => props.workspaceId, pagesFor, versionId)

const loading = computed(() => (needsVersion.value && documentQuery.isLoading.value) || pagesQuery.isLoading.value)
const pageImage = computed(() => pages.value.find(page => page.page === props.quote?.page) ?? null)

// --- Bringing the quote into view -----------------------------------------------

const scroller = ref(null)
const sheet = ref(null)

function showQuote() {
  nextTick(() => {
    const box = props.quote?.boxes?.[0]
    const pane = scroller.value
    const page = sheet.value
    if (!box || !pane || !page) return
    const top = page.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop
    const centre = top + (box.y + box.h / 2) * page.getBoundingClientRect().height
    pane.scrollTop = Math.max(0, centre - pane.clientHeight / 2)
  })
}
</script>
