<template>
  <p ref="root" class="answer-sentence" :aria-busy="busy ? 'true' : 'false'" data-testid="studio-answer-sentence">
    <strong class="sentence-count" data-testid="studio-answer-count">{{ formsText }}</strong>
    <!-- Found in both languages: how many in each, said beside the count -->
    <span v-if="splitText" class="sentence-split" data-testid="studio-answer-languages">({{ splitText }})</span>

    <template v-for="(token, position) in sentence.has" :key="token.key">
      <span class="sentence-word">{{ position === 0 ? mentionText : t('studio.sentence.and') }}</span>
      <UPopover :open="openKey === token.key" :content="{ align: 'start', side: 'bottom', sideOffset: 6 }" @update:open="setOpen(token.key, $event, token)">
        <button
          type="button"
          class="sentence-token"
          :disabled="busy"
          :aria-label="t('studio.sentence.edit', { phrase: token.phrase })"
          :data-testid="`studio-sentence-token-${position}`"
        >
          <span dir="auto">{{ quotePhrase(token.phrase) }}</span>
        </button>
        <template #content>
          <form class="sentence-editor" @submit.prevent="apply(token)">
            <label class="sentence-editor-label" :for="`${uid}-phrase`">{{ t('studio.answer.phrase_label') }}</label>
            <UInput :id="`${uid}-phrase`" v-model="draft.phrase" :dir="fieldDir(draft.phrase)" autofocus class="w-full" />
            <UCheckbox v-model="draft.negated" :label="t('studio.answer.negate')" />
            <div class="sentence-editor-actions">
              <UButton type="submit" color="primary" size="sm" :label="t('studio.answer.apply')" :disabled="!draft.phrase.trim()" />
              <UButton v-if="sentence.removable" color="neutral" variant="ghost" size="sm" icon="i-heroicons-trash" :label="t('studio.answer.remove')" @click="remove(token)" />
            </div>
          </form>
        </template>
      </UPopover>
      <template v-for="equivalent in token.equivalents" :key="`${token.key}:${equivalent.index}`">
        <span class="sentence-word">{{ t(`studio.sentence.and_in_${equivalent.language}`) }}</span>
        <UPopover :open="openKey === `${token.key}:eq${equivalent.index}`" :content="{ align: 'start', side: 'bottom', sideOffset: 6 }" @update:open="setOpenEquivalent(token, equivalent, $event)">
          <button
            type="button"
            class="sentence-token"
            :disabled="busy"
            :aria-label="t('studio.sentence.edit_equivalent', { phrase: equivalent.phrase, language: t(`studio.sentence.language_${equivalent.language}`) })"
            :data-testid="`studio-sentence-equivalent-has-${position}`"
          >
            <bdi :lang="equivalent.language" dir="rtl">{{ quotePhrase(equivalent.phrase) }}</bdi>
          </button>
          <template #content>
            <form class="sentence-editor" @submit.prevent="applyEquivalent(token, equivalent)">
              <label class="sentence-editor-label" :for="`${uid}-eq-has-${position}`">{{ t(`studio.sentence.equivalent_label_${equivalent.language}`) }}</label>
              <UInput :id="`${uid}-eq-has-${position}`" v-model="draft.phrase" dir="rtl" :lang="equivalent.language" autofocus class="w-full" />
              <p v-if="equivalent.count !== null" class="sentence-editor-note">{{ equivalent.count ? t('studio.sentence.equivalent_count', { count: formatNumberLocal(equivalent.count, locale) }, equivalent.count) : t('studio.sentence.equivalent_count_none') }}</p>
              <div class="sentence-editor-actions">
                <UButton type="submit" color="primary" size="sm" :label="t('studio.answer.apply')" :disabled="!draft.phrase.trim()" />
                <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-trash" :label="t(`studio.sentence.equivalent_remove_${equivalent.language}`)" data-testid="studio-sentence-equivalent-remove" @click="dropEquivalent(token, equivalent)" />
              </div>
            </form>
          </template>
        </UPopover>
      </template>
    </template>

    <template v-for="(token, position) in sentence.not" :key="token.key">
      <span class="sentence-word">{{ position === 0 && !sentence.has.length ? notMentionText : t('studio.sentence.and_not') }}</span>
      <UPopover :open="openKey === token.key" :content="{ align: 'start', side: 'bottom', sideOffset: 6 }" @update:open="setOpen(token.key, $event, token)">
        <button
          type="button"
          class="sentence-token"
          :disabled="busy"
          :aria-label="t('studio.sentence.edit', { phrase: token.phrase })"
          :data-testid="`studio-sentence-not-${position}`"
        >
          <span dir="auto">{{ quotePhrase(token.phrase) }}</span>
        </button>
        <template #content>
          <form class="sentence-editor" @submit.prevent="apply(token)">
            <label class="sentence-editor-label" :for="`${uid}-not`">{{ t('studio.answer.phrase_label') }}</label>
            <UInput :id="`${uid}-not`" v-model="draft.phrase" :dir="fieldDir(draft.phrase)" autofocus class="w-full" />
            <UCheckbox v-model="draft.negated" :label="t('studio.answer.negate')" />
            <div class="sentence-editor-actions">
              <UButton type="submit" color="primary" size="sm" :label="t('studio.answer.apply')" :disabled="!draft.phrase.trim()" />
              <UButton v-if="sentence.removable" color="neutral" variant="ghost" size="sm" icon="i-heroicons-trash" :label="t('studio.answer.remove')" @click="remove(token)" />
            </div>
          </form>
        </template>
      </UPopover>
      <template v-for="equivalent in token.equivalents" :key="`${token.key}:${equivalent.index}`">
        <span class="sentence-word">{{ t(`studio.sentence.and_in_${equivalent.language}`) }}</span>
        <UPopover :open="openKey === `${token.key}:eq${equivalent.index}`" :content="{ align: 'start', side: 'bottom', sideOffset: 6 }" @update:open="setOpenEquivalent(token, equivalent, $event)">
          <button
            type="button"
            class="sentence-token"
            :disabled="busy"
            :aria-label="t('studio.sentence.edit_equivalent', { phrase: equivalent.phrase, language: t(`studio.sentence.language_${equivalent.language}`) })"
            :data-testid="`studio-sentence-equivalent-not-${position}`"
          >
            <bdi :lang="equivalent.language" dir="rtl">{{ quotePhrase(equivalent.phrase) }}</bdi>
          </button>
          <template #content>
            <form class="sentence-editor" @submit.prevent="applyEquivalent(token, equivalent)">
              <label class="sentence-editor-label" :for="`${uid}-eq-not-${position}`">{{ t(`studio.sentence.equivalent_label_${equivalent.language}`) }}</label>
              <UInput :id="`${uid}-eq-not-${position}`" v-model="draft.phrase" dir="rtl" :lang="equivalent.language" autofocus class="w-full" />
              <p v-if="equivalent.count !== null" class="sentence-editor-note">{{ equivalent.count ? t('studio.sentence.equivalent_count', { count: formatNumberLocal(equivalent.count, locale) }, equivalent.count) : t('studio.sentence.equivalent_count_none') }}</p>
              <div class="sentence-editor-actions">
                <UButton type="submit" color="primary" size="sm" :label="t('studio.answer.apply')" :disabled="!draft.phrase.trim()" />
                <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-trash" :label="t(`studio.sentence.equivalent_remove_${equivalent.language}`)" data-testid="studio-sentence-equivalent-remove" @click="dropEquivalent(token, equivalent)" />
              </div>
            </form>
          </template>
        </UPopover>
      </template>
    </template>

    <template v-if="sentence.alternatives.length">
      <span class="sentence-word">{{ alternativesVerb }}</span>
      <span class="sentence-word" dir="auto">{{ t('studio.answer.any_of', { list: sentence.alternatives.map(phrase => quotePhrase(phrase)).join(` ${t('studio.sentence.or')} `) }) }}</span>
    </template>

    <!-- A folder or a language, only once one is set; ✕ takes it away -->
    <span v-if="sentence.folder" class="sentence-filter" data-testid="studio-sentence-folder">
      <span class="sentence-dot" aria-hidden="true">·</span>
      <UPopover :open="openKey === 'folder'" :content="{ align: 'start', side: 'bottom', sideOffset: 6 }" @update:open="setOpen('folder', $event)">
        <button type="button" class="sentence-token" :disabled="busy || !folders.length" :aria-label="t('studio.sentence.change_folder', { folder: sentence.folder })">
          <span dir="auto">{{ t('studio.sentence.in_folder', { folder: sentence.folder }) }}</span>
        </button>
        <template #content>
          <div class="sentence-list" role="group" :aria-label="t('studio.answer.folder_label')">
            <button v-for="folder in folders" :key="folder" type="button" class="sentence-list-item" :aria-pressed="sentence.folder === folder" dir="auto" @click="run(setFolder(query, folder))">
              {{ folder }}
            </button>
          </div>
        </template>
      </UPopover>
      <button type="button" class="sentence-clear" :disabled="busy" :aria-label="t('studio.sentence.remove_folder')" data-testid="studio-sentence-folder-clear" @click="clearFilter(setFolder(query, null))">
        <UIcon name="i-heroicons-x-mark" class="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>
    <span v-if="sentence.language" class="sentence-filter" data-testid="studio-sentence-language">
      <span class="sentence-dot" aria-hidden="true">·</span>
      <span>{{ languageText(sentence.language) }}</span>
      <button type="button" class="sentence-clear" :disabled="busy" :aria-label="t('studio.sentence.remove_language')" data-testid="studio-sentence-language-clear" @click="clearFilter(setLanguage(query, null))">
        <UIcon name="i-heroicons-x-mark" class="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </span>

    <!-- One more condition, a folder or a language: at the sentence's end, on hover or focus -->
    <UPopover :open="openKey === 'add'" :content="{ align: 'start', side: 'bottom', sideOffset: addOffset }" @update:open="setOpen('add', $event)">
      <button ref="addButton" type="button" class="sentence-add" :disabled="busy" :aria-label="t('studio.sentence.add_label')" data-testid="studio-sentence-add">
        <UIcon name="i-heroicons-plus" class="h-3.5 w-3.5" aria-hidden="true" />
        <span>{{ t('studio.sentence.add') }}</span>
      </button>
      <template #content>
        <form class="sentence-editor" @submit.prevent="add">
          <label class="sentence-editor-label" :for="`${uid}-add`">{{ t('studio.answer.phrase_label') }}</label>
          <UInput :id="`${uid}-add`" v-model="draft.phrase" :dir="fieldDir(draft.phrase)" autofocus class="w-full" />
          <UCheckbox v-model="draft.negated" :label="t('studio.answer.negate')" />
          <div class="sentence-editor-actions">
            <UButton type="submit" color="primary" size="sm" :label="t('studio.answer.apply')" :disabled="!draft.phrase.trim()" />
          </div>
          <div v-if="folders.length && !sentence.folder" class="sentence-editor-row">
            <label class="sentence-editor-label" :for="`${uid}-folder`">{{ t('studio.sentence.only_folder') }}</label>
            <select :id="`${uid}-folder`" class="sentence-select" data-testid="studio-sentence-add-folder" @change="event => event.target.value && run(setFolder(query, event.target.value))">
              <option value="">{{ t('studio.answer.all_folders') }}</option>
              <option v-for="folder in folders" :key="folder" :value="folder">{{ folder }}</option>
            </select>
          </div>
          <!-- Both languages unless narrowed: «רק בעברית», «רק בערבית» -->
          <div v-if="!sentence.language" class="sentence-editor-row" role="group" :aria-label="t('studio.sentence.only_language')">
            <span class="sentence-editor-label">{{ t('studio.sentence.only_language') }}</span>
            <div class="sentence-language-choices">
              <UButton color="neutral" variant="outline" size="sm" :label="t('studio.sentence.only_hebrew')" data-testid="studio-sentence-only-he" @click="run(setLanguage(query, 'he'))" />
              <UButton color="neutral" variant="outline" size="sm" :label="t('studio.sentence.only_arabic')" data-testid="studio-sentence-only-ar" @click="run(setLanguage(query, 'ar'))" />
            </div>
          </div>
        </form>
      </template>
    </UPopover>
  </p>
</template>

<script setup>
/**
 * How the studio read a question, said once: the count, then each phrase it
 * looked for as a token. A token can be changed, turned into "not", or
 * removed, and the answer is worked out again by code at once, with no model
 * in between: what the person sees is exactly what was counted.
 */
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { addCondition, removeConditions, removeEquivalent, samePhrase, setFolder, setLanguage, updateConditions, updateEquivalent } from '~/lib/studio/dsl'
import { sentenceOf } from '~/lib/studio/sentence'
import { count as formatNumberLocal, quotePhrase } from '~/lib/studio/format'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  query: { type: Object, required: true },
  count: { type: Number, default: 0 },
  folders: { type: Array, default: () => [] },
  busy: { type: Boolean, default: false },
  /** Found in Hebrew and in Arabic (`{ he, ar }`), when the question asks in both. */
  byLanguage: { type: Object, default: null },
  /** The API's own line for the split ("בעברית 520 · בערבית 106"). */
  languagesText: { type: String, default: '' },
})

const emit = defineEmits(['rerun'])

const { t, locale } = useI18n()
const uid = `studio-sentence-${useId()}`

const sentence = computed(() => sentenceOf(props.query))
// As the API says it: "אין טפסים שמזכירים…" for none, "טופס אחד מזכיר…" for one.
const none = computed(() => props.count === 0)
const formsText = computed(() => (none.value ? t('studio.sentence.none') : t('studio.sentence.forms', { count: formatNumberLocal(props.count, locale.value) }, props.count)))
const mentionText = computed(() => (none.value ? t('studio.sentence.mention_none') : t('studio.sentence.mention', props.count)))
const notMentionText = computed(() => (none.value ? t('studio.sentence.not_mention_none') : t('studio.sentence.not_mention', props.count)))
/**
 * The verb before «אחד מהבאים»: the sentence's own when it opens it, «וגם»
 * after what must be there, and the verb again after what must not be (so it
 * is not read as one more thing the forms lack).
 */
/**
 * The answer reaches Arabic: a wording of the other language beside a term, or
 * forms in Arabic among those found. Only then does a phrase whose Arabic the
 * forms did not give get its «…בעברית בלבד» line.
 */
const arabicInAnswer = computed(() => Boolean(props.byLanguage?.ar)
  || [...sentence.value.has, ...sentence.value.not].some(token => token.equivalents?.length))

const alternativesVerb = computed(() => {
  if (!sentence.value.has.length && !sentence.value.not.length) return mentionText.value
  if (!sentence.value.not.length) return t('studio.sentence.and')
  return none.value ? t('studio.sentence.and_mention_none') : t('studio.sentence.and_mention', props.count)
})

const openKey = ref(null)
const draft = reactive({ phrase: '', negated: false })

/**
 * «120 בעברית · 18 בערבית · 4 בשתי השפות» beside the count: each form once,
 * the last part only when some say it in both. Said here from the numbers,
 * since the count leads the sentence already (the API's line repeats it);
 * nothing when the question was narrowed to one language, which the sentence
 * says itself.
 */
const splitText = computed(() => {
  if (sentence.value.language) return ''
  const split = props.byLanguage
  if (!split) return String(props.languagesText ?? '').replace(/^[^:]*:\s*/, '')
  return [
    t('studio.sentence.split_he', { count: formatNumberLocal(split.he ?? 0, locale.value) }),
    t('studio.sentence.split_ar', { count: formatNumberLocal(split.ar ?? 0, locale.value) }),
    split.both ? t('studio.sentence.split_both', { count: formatNumberLocal(split.both, locale.value) }) : null,
  ].filter(Boolean).join(' · ')
})

function setOpenEquivalent(token, equivalent, open) {
  const key = `${token.key}:eq${equivalent.index}`
  if (open) {
    draft.phrase = equivalent.phrase
    openKey.value = key
  }
  else if (openKey.value === key) openKey.value = null
}

function applyEquivalent(token, equivalent) {
  if (!draft.phrase.trim()) return
  run(updateEquivalent(props.query, token.indices, equivalent.index, draft.phrase))
}

function dropEquivalent(token, equivalent) {
  run(removeEquivalent(props.query, token.indices, equivalent.index))
}

function languageText(language) {
  return { he: t('studio.sentence.in_hebrew'), ar: t('studio.sentence.in_arabic') }[language] ?? ''
}

function setOpen(key, open, token = null) {
  if (open) {
    draft.phrase = token?.phrase ?? ''
    draft.negated = token?.negated ?? false
    if (key === 'add') measureAddOffset()
    openKey.value = key
  }
  else if (openKey.value === key) openKey.value = null
}

/**
 * Below 1280 the answer's actions wrap under the sentence: «+ תנאי» then opens
 * below them, never over a sliver of their filled button.
 */
const addOffset = ref(6)
function measureAddOffset() {
  const trigger = addButton.value?.getBoundingClientRect?.()
  const actions = root.value?.parentElement?.querySelector('.answer-actions')?.getBoundingClientRect?.()
  addOffset.value = trigger && actions && actions.height && actions.top >= trigger.bottom - 2
    ? Math.round(actions.bottom - trigger.bottom + 8)
    : 6
}

function run(query, options) {
  openKey.value = null
  emit('rerun', query, options)
}

/**
 * A phrase changed or added here is sent for its Arabic, as a first answer's
 * terms are; the answer says it was searched in Hebrew alone only if none came
 * back, and only where Arabic matters (the answer reaches Arabic).
 */
function lookupArabic(phrase) {
  return { arabicFor: [phrase.trim()], notify: arabicInAnswer.value }
}

/**
 * A folder or a language taken away with its ✕: the ✕ goes with it, so the
 * keyboard lands on «+ תנאי» once the answer is read again (not on the page).
 * Only if the focus is still where the ✕ left it: someone who has moved on,
 * say to type the next question while the answer is read, keeps their place.
 */
const root = ref(null)
const addButton = ref(null)
let refocusAdd = false
function clearFilter(query) {
  run(query)
  refocusAdd = true
  nextTick(focusAddWhenReady)
}

function focusAddWhenReady() {
  if (!refocusAdd || props.busy || !addButton.value) return
  refocusAdd = false
  const active = typeof document === 'undefined' ? null : document.activeElement
  if (active && active !== document.body && !root.value?.contains(active)) return
  addButton.value.focus()
}

watch(() => props.busy, (busy) => {
  if (!busy) nextTick(focusAddWhenReady)
})

function apply(token) {
  if (!draft.phrase.trim()) return
  const changed = !samePhrase(draft.phrase, token.phrase)
  run(updateConditions(props.query, token.indices, { phrase: draft.phrase, negated: draft.negated }), changed ? lookupArabic(draft.phrase) : undefined)
}

function remove(token) {
  run(removeConditions(props.query, token.indices))
}

function add() {
  if (!draft.phrase.trim()) return
  run(addCondition(props.query, { phrase: draft.phrase, negated: draft.negated }), lookupArabic(draft.phrase))
}
</script>

<style scoped>
/* How many in each language: beside the count, quieter than it */
.sentence-split {
  font-size: 0.9375rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-600);
}

.sentence-editor-note {
  font-size: 0.75rem;
  color: var(--color-ink-600);
}

.sentence-language-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}

.answer-sentence {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.125rem 0.375rem;
  font-size: 1.25rem;
  line-height: 1.75rem;
  color: var(--color-ink-800);
  transition: opacity 150ms ease-out;
}

.answer-sentence[aria-busy='true'] {
  opacity: 0.6;
}

.sentence-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--color-ink-900);
}

/* A phrase the studio looked for: part of the sentence, and the way to change it. */
.sentence-token {
  border-radius: 0.375rem;
  background: var(--color-brand-50);
  padding: 0 0.3125rem;
  font-weight: 600;
  color: var(--color-brand-800, #1f3a85);
  text-decoration: underline;
  text-decoration-color: var(--color-brand-200);
  text-decoration-style: dotted;
  text-underline-offset: 4px;
  transition: background-color 150ms ease-out, text-decoration-color 150ms ease-out, transform 120ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  .sentence-token:hover:not(:disabled) {
    background: var(--color-brand-100);
    text-decoration-color: var(--color-brand-500);
  }
}

.sentence-token:active:not(:disabled) {
  transform: scale(0.97);
}

.sentence-token:focus-visible,
.sentence-clear:focus-visible,
.sentence-add:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.sentence-token:disabled {
  cursor: default;
}

.sentence-filter {
  display: inline-flex;
  align-items: baseline;
  gap: 0.25rem;
  font-size: 0.9375rem;
  color: var(--color-ink-700);
}

.sentence-dot {
  color: var(--color-ink-500);
}

.sentence-clear {
  display: inline-flex;
  align-self: center;
  border-radius: 9999px;
  padding: 0.125rem;
  color: var(--color-ink-600);
  transition: background-color 150ms ease-out, color 150ms ease-out;
}

.sentence-clear:hover:not(:disabled) {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

/* "+ תנאי": there for whoever reaches the sentence, quiet for everyone else. */
/* Always there, quietly: a way to narrow the answer is not something to discover by pointing */
.sentence-add {
  position: relative;
  display: inline-flex;
  align-self: center;
  align-items: center;
  gap: 0.25rem;
  border-radius: 0.375rem;
  padding: 0.125rem 0.375rem;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--color-ink-600);
  transition: background-color 150ms ease-out, color 150ms ease-out;
}

/* A finger's reach on a touch screen, without a larger look */
@media (pointer: coarse) {
  .sentence-add::after {
    content: '';
    position: absolute;
    inset: -0.625rem -0.25rem;
  }
}

.sentence-add:hover:not(:disabled) {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

.sentence-editor {
  display: flex;
  width: 17rem;
  flex-direction: column;
  gap: 0.625rem;
  padding: 0.75rem;
}

.sentence-editor-row {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  border-top: 1px solid var(--color-ink-100);
  padding-top: 0.625rem;
}

.sentence-editor-label {
  font-size: 0.75rem;
  font-weight: 500;
  color: var(--color-ink-600);
}

.sentence-editor-actions {
  display: flex;
  justify-content: space-between;
  gap: 0.5rem;
}

.sentence-select {
  border: 1px solid var(--color-ink-200);
  border-radius: var(--ui-radius);
  background: var(--color-white, #fff);
  padding: 0.25rem 0.5rem;
  font-size: 0.8125rem;
  color: var(--color-ink-900);
}

.sentence-list {
  display: flex;
  max-height: 18rem;
  min-width: 12rem;
  flex-direction: column;
  overflow-y: auto;
  padding: 0.25rem;
}

.sentence-list-item {
  border-radius: var(--ui-radius);
  padding: 0.375rem 0.625rem;
  text-align: start;
  font-size: 0.8125rem;
  color: var(--color-ink-800);
}

.sentence-list-item:hover,
.sentence-list-item[aria-pressed='true'] {
  background: var(--color-brand-50);
  color: var(--color-brand-800, #1f3a85);
}

@media (prefers-reduced-motion: reduce) {
  .answer-sentence,
  .sentence-token,
  .sentence-add {
    transition: none;
  }
}
</style>
