<template>
  <section class="doc-answer" :aria-label="t('studio.read.region')" data-testid="studio-answer-document">
    <!-- The forms it read, on one line; their other copies a click away -->
    <div class="doc-head">
      <ul class="doc-forms">
        <li v-for="doc in documents" :key="doc.id" class="doc-form">
          <NuxtLink
            :to="{ name: 'studio-documents-id', params: { id: doc.id } }"
            class="doc-form-link"
            :data-testid="`studio-answer-document-form-${doc.id}`"
            @pointerenter="light([doc.id])"
            @pointerleave="light(null)"
            @focus="light([doc.id])"
            @blur="light(null)"
          >
            <UIcon name="i-heroicons-document-text" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
            <span class="doc-form-code">{{ formLabel(doc) }}</span>
            <span v-if="doc.formCode && doc.title" class="doc-form-title" dir="auto" :title="doc.title">{{ doc.title }}</span>
          </NuxtLink>
          <UDropdownMenu v-if="doc.otherVersions.length" :items="versionItems(doc)" :content="{ align: 'start' }">
            <button type="button" class="doc-versions-toggle" :data-testid="`studio-answer-versions-${doc.id}`">
              {{ t('studio.read.more_versions', { count: doc.otherVersions.length }, doc.otherVersions.length) }}<span class="sr-only"> {{ t('studio.read.versions_of', { form: formLabel(doc) }) }}</span>
              <UIcon name="i-heroicons-chevron-down" class="h-3 w-3 shrink-0" aria-hidden="true" />
            </button>
          </UDropdownMenu>
        </li>
      </ul>
      <button
        v-if="overflowing || expanded"
        type="button"
        class="doc-more"
        :aria-expanded="expanded"
        :aria-controls="textId"
        data-testid="studio-answer-document-more"
        @click="expanded = !expanded"
      >
        {{ expanded ? t('studio.read.less') : t('studio.read.more') }}
      </button>
      <!-- The quotes it rests on, on demand: beside the map, or under the answer on a narrow screen -->
      <UButton
        v-if="quotes.length"
        color="neutral"
        variant="ghost"
        size="xs"
        class="shrink-0"
        :aria-expanded="detailsOpen ? 'true' : 'false'"
        trailing-icon="i-heroicons-chevron-down"
        :ui="{ trailingIcon: `transition-transform duration-150 ease-out motion-reduce:transition-none${detailsOpen ? ' rotate-180' : ''}` }"
        :label="t('studio.read.details')"
        data-testid="studio-answer-details"
        @click="emit('toggle-details')"
      />
    </div>

    <!-- The answer, its quotes marked where it rests on them; three lines until asked for more -->
    <div
      :id="textId"
      ref="textEl"
      class="doc-text text-sm leading-[1.375rem]"
      :class="{ 'is-clamped': !expanded, 'has-more': overflowing && !expanded }"
      @focusin="overflowing && (expanded = true)"
    >
      <p v-for="(pieces, index) in paragraphs" :key="index" dir="rtl">
        <template v-for="(piece, pieceIndex) in pieces" :key="pieceIndex">
          <span v-if="piece.quotes" class="cite-run">{{ piece.before }}<template v-for="quote in piece.quotes" :key="quote.n"><UTooltip :content="{ side: 'top' }" :delay-duration="150" :ui="{ content: 'h-auto max-w-80 flex-col items-start gap-0.5 py-1.5' }">
            <button
              type="button"
              class="cite-mark"
              :aria-label="citeLabel(quote)"
              :data-testid="`studio-answer-cite-${quote.n}`"
              @click="emit('open-quote', quote, $event.currentTarget)"
              @pointerenter="lightQuote(quote)"
              @pointerleave="light(null)"
              @focus="lightQuote(quote)"
              @blur="light(null)"
            >
              {{ quote.n }}
            </button>
            <template #content>
              <span class="line-clamp-4 block text-start" dir="auto">{{ quotePhrase(quote.text) }}</span>
              <span class="block text-xs opacity-80">{{ quoteWhere(quote) }}</span>
            </template>
          </UTooltip></template>{{ piece.after }}</span>
          <template v-else>{{ piece.text }}</template>
        </template>
      </p>
    </div>

    <!-- Narrower than the map's side column: the quotes follow the answer -->
    <AnswerQuotes
      v-if="!docked && detailsOpen"
      :message="message"
      @open="(quote, el) => emit('open-quote', quote, el)"
      @preview="ids => emit('preview', ids)"
    />
  </section>
</template>

<script setup>
/**
 * What one or two forms say, from their own text. The answer marks the
 * quotes it rests on, [1], [2]…; each was checked against its form, shows on
 * hover and focus, and opens on its page with the words marked (the page
 * owns the preview). The forms it read light up on the map, and pointing at
 * a quote lights its form.
 *
 * Beside the map it keeps to a few lines, so the whole library stays in view:
 * the forms on one line and the answer to three until asked for more; the
 * quotes dock in the side column (see AnswerQuotes). Anything the API adds
 * and this does not know is left out, never fatal.
 */
import { quotePhrase } from '~/lib/studio/format'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import AnswerQuotes from '~/components/studio/map/AnswerQuotes.vue'
import { answerParagraphs, documentLabel, versionKind } from '~/lib/studio/citations'

const props = defineProps({
  /** A normalised `document` message (see `normalizeChatMessage`). */
  message: { type: Object, required: true },
  /** Its quotes are shown in the side column beside the map. */
  docked: { type: Boolean, default: false },
  /** "פירוט": the quotes shown (beside the map when docked). */
  detailsOpen: { type: Boolean, default: false },
})

const emit = defineEmits(['preview', 'open-quote', 'toggle-details'])

const { t } = useI18n()
const textId = `studio-answer-text-${useId()}`

const documents = computed(() => props.message.documents ?? [])
const quotes = computed(() => props.message.quotes ?? [])
const compare = computed(() => documents.value.length > 1)
const docById = computed(() => new Map(documents.value.map(doc => [doc.id, doc])))
const paragraphs = computed(() => answerParagraphs(props.message.answer || props.message.text, quotes.value))

function formLabel(doc) {
  return documentLabel(doc, t)
}

/** A copy by what sets it apart; two of a kind are told apart by their folder. */
function versionLabel(doc, version) {
  const kind = versionKind(version)
  const label = t(`studio.read.version_kinds.${kind}`)
  const sameKind = doc.otherVersions.filter(other => versionKind(other) === kind).length
  const folder = String(version.folder ?? '').split('/').filter(Boolean).pop()
  return sameKind > 1 && folder ? `${label} · ${folder}` : label
}

function versionItems(doc) {
  return [doc.otherVersions.map(version => ({
    label: versionLabel(doc, version),
    icon: 'i-heroicons-document-duplicate',
    to: { name: 'studio-documents-id', params: { id: version.id } },
  }))]
}

/** "ציטוט 1 מתוך טופס 972, עמוד 2": a mark's name, its numbers kept in order. */
function citeLabel(quote) {
  const form = formLabel(docById.value.get(quote.documentId))
  return quote.page
    ? t('studio.read.cite', { n: quote.n, form, page: quote.page })
    : t('studio.read.cite_no_page', { n: quote.n, form })
}

function quoteWhere(quote) {
  const page = quote.page ? t('studio.read.page', { page: quote.page }) : t('studio.read.no_page')
  return compare.value ? `${formLabel(docById.value.get(quote.documentId))} · ${page}` : page
}

function light(ids) {
  emit('preview', ids?.length ? ids : null)
}

/** A quote lights its own form; one that names no form lights nothing new. */
function lightQuote(quote) {
  light(quote.documentId ? [quote.documentId] : null)
}

// --- Three lines until asked for more ------------------------------------------

const textEl = ref(null)
const expanded = ref(false)
const overflowing = ref(false)
let textObserver = null

function measureText() {
  const el = textEl.value
  if (!el || expanded.value) return
  overflowing.value = el.scrollHeight > el.clientHeight + 1
}

onMounted(() => {
  measureText()
  if (typeof ResizeObserver !== 'undefined' && textEl.value) {
    textObserver = new ResizeObserver(() => measureText())
    textObserver.observe(textEl.value)
  }
})

onBeforeUnmount(() => textObserver?.disconnect())

// Another answer starts folded again.
watch(paragraphs, () => {
  expanded.value = false
  nextTick(measureText)
})
</script>

<style scoped>
.doc-answer {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.25rem;
}

.doc-head {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 1rem;
}

.doc-forms {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
}

@media (min-width: 1280px) {
  .doc-head,
  .doc-forms {
    flex-wrap: nowrap;
  }
}

.doc-form {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
}

.doc-form-link {
  display: inline-flex;
  min-width: 0;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--ui-radius);
  font-size: 0.8125rem;
  color: var(--color-ink-900);
}

.doc-form-link:hover .doc-form-title {
  text-decoration: underline;
}

.doc-form-code {
  flex-shrink: 0;
  font-weight: 600;
}

.doc-form-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-ink-700);
}

.doc-versions-toggle,
.doc-more {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.125rem;
  border-radius: var(--ui-radius);
  font-size: 0.75rem;
  font-weight: 500;
  white-space: nowrap;
  color: var(--color-brand-700);
}

.doc-versions-toggle:hover,
.doc-more:hover {
  text-decoration: underline;
}

.doc-more {
  margin-inline-start: auto;
}

.doc-text {
  display: flex;
  max-width: 80ch;
  flex-direction: column;
  gap: 0.25rem;
  color: var(--color-ink-900);
}

/* Three lines of text, not counting the space between paragraphs. */
.doc-text.is-clamped {
  max-height: calc(3 * 1.375rem + 2px);
  gap: 0;
  overflow: hidden;
}

.doc-text.has-more {
  mask-image: linear-gradient(to bottom, currentColor 55%, transparent);
}

.cite-run {
  white-space: nowrap;
}

.cite-mark {
  display: inline-flex;
  min-width: 1.25rem;
  height: 1.25rem;
  align-items: center;
  justify-content: center;
  /* Close to the word before it, and to the punctuation after it. */
  margin-inline: 0.125rem 0;
  border-radius: 9999px;
  background: var(--color-brand-50);
  padding-inline: 0.3rem;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--color-brand-700);
  vertical-align: 0.15em;
  box-shadow: inset 0 0 0 1px var(--color-brand-200);
  transition: background-color 120ms ease-out;
}

.cite-mark:hover {
  background: var(--color-brand-100);
}

@media (prefers-reduced-motion: reduce) {
  .cite-mark {
    transition: none;
  }
}
</style>
