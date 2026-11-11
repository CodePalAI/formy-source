<template>
  <section class="answer-quotes" :class="{ 'is-docked': docked }" :aria-labelledby="quotes.length ? titleId : undefined" data-testid="studio-answer-quotes">
    <template v-if="groups.length">
      <h2 v-if="docked" :id="titleId" class="quotes-title is-docked">
        <UIcon name="i-heroicons-document-magnifying-glass" class="h-4 w-4 text-brand-600" aria-hidden="true" />
        {{ compare ? t('studio.read.quotes_title_two') : t('studio.read.quotes_title_one') }}
      </h2>
      <h3 v-else :id="titleId" class="quotes-title">{{ compare ? t('studio.read.quotes_title_two') : t('studio.read.quotes_title_one') }}</h3>

      <!-- Said once for all of them: every quote was checked against its form -->
      <p class="quote-checked" data-testid="studio-answer-quotes-checked">
        <UIcon name="i-heroicons-check-badge" class="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
        {{ compare ? t('studio.read.all_checked_two') : t('studio.read.all_checked') }}
      </p>

      <!-- What the reading noticed (a form read only in part) comes first, in view. -->
      <ul v-if="noteLines.length" class="quote-notes">
        <li v-for="(note, index) in noteLines" :key="index" class="quote-note">
          <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
          <span dir="auto">{{ note }}</span>
        </li>
      </ul>

      <div v-for="group in groups" :key="group.document?.id ?? 'other'" class="quote-group">
        <h4 v-if="compare || (!group.document && groups.length > 1)" class="quote-form">
          {{ group.document ? formLabel(group.document) : t('studio.read.quotes_other') }}
        </h4>
        <ol class="quote-list">
          <li v-for="quote in group.quotes" :key="quote.n">
            <button
              type="button"
              class="quote-row"
              :data-testid="`studio-answer-quote-${quote.n}`"
              @click="emit('open', quote, $event.currentTarget)"
              @pointerenter="lightQuote(quote)"
              @pointerleave="emit('preview', null)"
              @focus="lightQuote(quote)"
              @blur="emit('preview', null)"
            >
              <span class="quote-mark" aria-hidden="true">{{ quote.n }}</span>
              <span class="quote-body">
                <span class="sr-only">{{ citeLabel(quote) }}:</span>
                <span class="quote-text" dir="auto">{{ quotePhrase(quote.text) }}</span>
                <span class="quote-meta">
                  <span>{{ quote.page ? t('studio.read.page', { page: quote.page }) : t('studio.read.no_page') }}</span>
                </span>
              </span>
            </button>
          </li>
        </ol>
      </div>
    </template>

    <!-- Notes alone, with no quotes to show. -->
    <ul v-else-if="noteLines.length" class="quote-notes">
      <li v-for="(note, index) in noteLines" :key="index" class="quote-note">
        <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
        <span dir="auto">{{ note }}</span>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * The quotes a document answer rests on, each checked against its form,
 * with its page, grouped by form for a comparison, and what the reading
 * noticed. Beside the map at full width it docks in the checks column's
 * place, as a change's מתווה does; on a narrower screen it follows the answer.
 * A quote opens on its page; pointing at it lights its form.
 */
import { quotePhrase } from '~/lib/studio/format'
import { computed, useId } from 'vue'
import { answerNoteLines, documentLabel, quoteGroups } from '~/lib/studio/citations'

const props = defineProps({
  /** A normalised `document` message (see `normalizeChatMessage`). */
  message: { type: Object, required: true },
  /** In the side column beside the map, under its own heading. */
  docked: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'preview'])

const { t } = useI18n()
const titleId = `studio-answer-quotes-${useId()}`

const documents = computed(() => props.message.documents ?? [])
const quotes = computed(() => props.message.quotes ?? [])
const compare = computed(() => documents.value.length > 1)
const docById = computed(() => new Map(documents.value.map(doc => [doc.id, doc])))
const groups = computed(() => quoteGroups(documents.value, quotes.value))
const noteLines = computed(() => answerNoteLines(props.message, t))

function formLabel(doc) {
  return documentLabel(doc, t)
}

function citeLabel(quote) {
  const form = formLabel(docById.value.get(quote.documentId))
  return quote.page
    ? t('studio.read.cite', { n: quote.n, form, page: quote.page })
    : t('studio.read.cite_no_page', { n: quote.n, form })
}

/** A quote lights its own form; one that names no form lights nothing new. */
function lightQuote(quote) {
  emit('preview', quote.documentId ? [quote.documentId] : null)
}
</script>

<style scoped>
.answer-quotes {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

.quotes-title {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-600);
}

.quotes-title.is-docked {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  color: var(--color-ink-900);
}

.quote-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.quote-form {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-ink-800);
}

.quote-list {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.quote-row {
  display: flex;
  width: 100%;
  align-items: flex-start;
  gap: 0.5rem;
  border-radius: var(--ui-radius);
  padding: 0.375rem;
  text-align: start;
  transition: background-color 150ms ease-out;
}

.quote-row:hover {
  background: var(--color-brand-50);
}

.quote-mark {
  display: inline-flex;
  min-width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  margin-block-start: 0.0625rem;
  border-radius: 9999px;
  background: var(--color-brand-50);
  padding-inline: 0.3rem;
  font-size: 0.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--color-brand-700);
  box-shadow: inset 0 0 0 1px var(--color-brand-200);
}

.quote-body {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.125rem;
}

.quote-text {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-900);
  overflow-wrap: anywhere;
}

.quote-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--color-ink-600);
}

.quote-checked {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  margin-bottom: 0.5rem;
  font-size: var(--text-xs);
  line-height: 1.25rem;
  color: var(--color-ink-700);
}

.quote-notes {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.answer-quotes.is-docked .quote-notes {
  border-block-end: 1px solid var(--color-ink-100);
  padding-block-end: 0.5rem;
}

.quote-note {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-ink-600);
}

@media (prefers-reduced-motion: reduce) {
  .quote-row {
    transition: none;
  }
}
</style>
