<template>
  <section v-if="phase !== 'idle'" class="answer-line" :class="{ 'is-quiet': quiet }" :aria-label="t('studio.answer.aria')" data-testid="studio-answer-line" :data-phase="phase" :data-docked="docked ? 'true' : null">
    <!-- Nothing asked yet: no line at all, the request bar is the one thing to do -->
    <p class="sr-only" role="status" aria-live="polite">{{ liveText }}</p>

    <!-- Working: the steps as the studio reports them -->
    <div v-if="phase === 'sending' || phase === 'thinking'" class="answer-row" data-testid="studio-answer-thinking">
      <ol class="answer-steps">
        <li
          v-for="step in steps"
          :key="step.key"
          class="answer-step"
          :data-status="step.status"
          @pointerenter="step.documentIds?.length && emit('preview', step.documentIds)"
          @pointerleave="step.documentIds?.length && emit('preview', null)"
        >
          <UIcon
            :name="step.status === 'done' ? 'i-heroicons-check-circle-solid' : (step.status === 'active' ? 'i-heroicons-arrow-path' : 'i-heroicons-ellipsis-horizontal-circle')"
            class="h-4 w-4 shrink-0"
            :class="{ 'motion-safe:animate-spin': step.status === 'active' }"
            aria-hidden="true"
          />
          <span dir="auto">{{ step.label }}</span>
        </li>
      </ol>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-stop-circle"
        :label="t('studio.answer.cancel')"
        data-testid="studio-answer-cancel"
        @click="emit('cancel')"
      />
      <!-- A step that holds for a while: one quiet line that it is still going, gone with the next step -->
      <p v-if="slowStep" class="answer-slow" role="status" data-testid="studio-answer-slow">{{ t('studio.answer.step_slow') }}</p>
    </div>

    <!-- A question, answered: said once, the count first, its phrases the way to change it -->
    <div v-else-if="phase === 'answered'" class="flex flex-col gap-2.5" data-testid="studio-answer-question">
      <div class="answer-head">
        <AnswerSentence
          v-if="editableReading"
          :query="message.query"
          :count="message.count"
          :by-language="message.byLanguage"
          :languages-text="message.languagesText"
          :folders="folders"
          :busy="rerunning"
          @rerun="(query, options) => emit('rerun', query, options)"
        />
        <!-- A wordings answer reads like the sentence: regular weight, its numbers bold -->
        <p v-else-if="message.variants?.length" class="answer-headline is-reading" dir="auto"><template v-for="(part, index) in headlineParts" :key="index"><strong v-if="part.number">{{ part.text }}</strong><template v-else>{{ part.text }}</template></template></p>
        <p v-else class="answer-headline" dir="auto">{{ headline }}</p>
        <div v-if="!statsOnly" class="answer-actions">
          <!-- The answer's one filled action; pressed while its change is being written -->
          <!-- Nothing found, nothing to change: the request bar is the way on -->
          <UButton
            v-if="message.documentIds.length"
            color="primary"
            variant="solid"
            size="sm"
            class="answer-change text-white max-sm:min-h-11"
            :class="{ 'is-pressed': changing }"
            icon="i-heroicons-arrows-right-left"
            :aria-pressed="changing ? 'true' : 'false'"
            :disabled="!canWrite"
            :label="t('studio.answer.change_these', message.documentIds?.length === 1 ? 1 : 2)"
            data-testid="studio-answer-change"
            @click="emit('change-these')"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            :icon="pinned ? 'i-heroicons-check-badge' : 'i-heroicons-bookmark'"
            class="max-sm:min-h-11"
            :disabled="!message.check || pinned || pinning"
            :loading="pinning"
            :label="pinned ? t('studio.answer.pinned') : t('studio.answer.pin')"
            data-testid="studio-answer-pin"
            @click="emit('pin')"
          />
          <!-- A sheet being written: said beside the menu it came from, until it downloads -->
          <span v-if="exportingList" class="answer-exporting" role="status" data-testid="studio-answer-exporting">{{ t('studio.answer.export_list_preparing') }}</span>
          <UDropdownMenu :items="moreItems" :content="{ align: 'end' }">
            <UButton
              color="neutral"
              variant="ghost"
              size="sm"
              icon="i-heroicons-ellipsis-horizontal"
              class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
              :loading="exportingList"
              :disabled="!message.documentIds.length"
              :aria-label="t('studio.answer.more')"
              :title="t('studio.answer.more')"
              data-testid="studio-answer-more"
            />
          </UDropdownMenu>
        </div>
      </div>

      <!-- A phrase changed or added in the sentence whose Arabic the forms did not give: searched in Hebrew alone -->
      <p v-for="phrase in (editableReading ? message.hebrewOnly ?? [] : [])" :key="phrase" class="answer-hebrew-only" role="status" data-testid="studio-answer-hebrew-only">
        {{ t('studio.sentence.hebrew_only_found', { phrase }) }}
      </p>

      <!-- An answer by folder; beside the map its folders take the checks' place -->
      <AnswerGroups v-if="groups.length && !groupsDocked" :message="message" @preview="ids => emit('preview', ids)" @pin="ids => emit('pin-group', ids)" />

      <!-- The same as the column beside the map at every width: pointed at lights, pressed keeps lit, nothing pressed for the person -->
      <ul v-if="message.variants?.length && !variantsDocked" class="answer-variants" :aria-label="t('studio.answer.variants_title')">
        <!-- The forms that mix wordings first, the answer's point, as in the column beside the map -->
        <li v-if="message.mixed?.count && message.mixed.documentIds?.length">
          <button
            type="button"
            class="answer-variant is-mixed"
            :aria-pressed="pressedVariant === 'mixed'"
            data-testid="studio-answer-variant-chip-mixed"
            @pointerenter="emit('preview', message.mixed.documentIds)"
            @pointerleave="leaveVariant"
            @focus="emit('preview', message.mixed.documentIds)"
            @blur="leaveVariant"
            @click="pressVariant('mixed', message.mixed.documentIds)"
          >
            <span class="font-semibold">{{ t('studio.answer.mixed', { count: formatCount(message.mixed.count) }, message.mixed.count) }}</span>
          </button>
        </li>
        <li v-for="(variant, index) in message.variants" :key="variant.text">
          <button
            type="button"
            class="answer-variant"
            :aria-pressed="pressedVariant === index"
            :disabled="!variant.documentIds?.length"
            :data-testid="`studio-answer-variant-chip-${index}`"
            @pointerenter="emit('preview', variant.documentIds)"
            @pointerleave="leaveVariant"
            @focus="emit('preview', variant.documentIds)"
            @blur="leaveVariant"
            @click="pressVariant(index, variant.documentIds)"
          >
            <span class="font-semibold text-ink-900" dir="auto">{{ variant.text }}</span>
            <span class="tabular-nums text-ink-600">{{ t('studio.answer.variant_count', { count: formatCount(variant.count) }, variant.count) }}</span>
            <span class="tabular-nums text-ink-600">{{ t('studio.answer.variant_documents', { count: formatCount(variant.documents) }, variant.documents) }}</span>
          </button>
        </li>
      </ul>

    </div>

    <!-- One question back, with grounded options -->
    <div v-else-if="phase === 'clarify'" class="flex flex-col gap-2.5" data-testid="studio-answer-clarify">
      <p class="answer-headline" dir="auto">
        <UIcon name="i-heroicons-question-mark-circle" class="me-1.5 inline-block h-5 w-5 align-[-3px] text-brand-600" aria-hidden="true" />{{ message.question }}
      </p>
      <ul class="flex flex-wrap gap-2">
        <li v-for="option in message.suggestions" :key="option.label">
          <!-- An option is a message to send (every option today), or a narrower
               reading to run without the model (`patch.query`), if the API sends one. -->
          <button
            type="button"
            class="answer-option"
            :data-testid="`studio-answer-option-${option.label}`"
            @click="option.patch?.query ? emit('rerun', option.patch.query) : emit('send', option.message)"
            @pointerenter="emit('preview', option.documentIds.length ? option.documentIds : null)"
            @pointerleave="emit('preview', null)"
            @focus="emit('preview', option.documentIds.length ? option.documentIds : null)"
            @blur="emit('preview', null)"
          >
            <span dir="auto">{{ option.label }}</span>
            <span v-if="option.count !== null" class="answer-option-count">{{ t('studio.answer.option_count', { count: formatCount(option.count) }, option.count) }}</span>
          </button>
        </li>
      </ul>
    </div>

    <!-- What cannot be done, plainly -->
    <div v-else-if="phase === 'unsupported'" class="flex flex-col gap-2.5" data-testid="studio-answer-unsupported">
      <p class="answer-headline" dir="auto">
        <UIcon :name="isImport ? 'i-heroicons-document-arrow-up' : 'i-heroicons-hand-raised'" class="me-1.5 inline-block h-5 w-5 align-[-3px]" :class="isImport ? 'text-brand-600' : 'text-ink-500'" aria-hidden="true" />{{ joinPrefix(unsupportedHeadline) }}
      </p>
      <ul v-if="message.parts.length" class="flex flex-col gap-1">
        <li v-for="part in message.parts" :key="part.text" class="text-sm text-ink-700" dir="auto">
          <span class="font-medium text-ink-900">{{ part.text }}</span><template v-if="part.reason"> · {{ part.reason }}</template>
        </li>
      </ul>
      <!-- A form as an online form: imported here, as a draft to open in the editor -->
      <AnswerImport
        v-if="importAlternatives.length && !importDocked"
        :workspace-id="workspaceId"
        :answer-id="message.id"
        :alternatives="importAlternatives"
        :document-label="documentLabel"
        :can-write="canWrite"
      />
      <div v-if="alternatives.length" class="answer-actions is-under">
        <UButton
          v-for="alternative in alternatives"
          :key="alternative.label"
          color="neutral"
          variant="outline"
          size="sm"
          :icon="alternativeIcon(alternative.kind)"
          :label="alternative.label"
          @click="emit('alternative', alternative)"
        />
      </div>
    </div>

    <!-- What a form says, every quote checked against it -->
    <AnswerDocument
      v-else-if="phase === 'document'"
      :message="message"
      :docked="quotesDocked"
      :details-open="detailsOpen"
      @preview="ids => emit('preview', ids)"
      @open-quote="(quote, el) => emit('open-quote', quote, el)"
      @toggle-details="emit('toggle-details')"
    />

    <!-- A change: its מתווה -->
    <div v-else-if="phase === 'plan' && runId" class="flex flex-col gap-1.5">
      <AnswerPlan ref="answerPlan" :workspace-id="workspaceId" :run-id="runId" :docked="docked" :inline="inlineRun" @open-dock="emit('open-dock')" />
      <!-- The request running: its counts, the legend for the colours on the map -->
      <slot name="run" />
      <!-- Beside the open dock the line says only where the change stands -->
      <ul v-if="message?.assumptions?.length && !runStarted && !docked" class="flex flex-col gap-0.5" :aria-label="t('studio.answer.assumptions')">
        <li v-for="assumption in message.assumptions" :key="assumption" class="flex items-start gap-1.5 text-xs leading-5 text-ink-600" dir="auto">
          <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
          {{ assumption }}
        </li>
      </ul>
      <!-- Another request's run, while this מתווה is docked: after what this one says -->
      <slot name="other-run" />
    </div>

    <!-- Failed, with a way on -->
    <div v-else-if="phase === 'error'" class="flex flex-col gap-2.5" data-testid="studio-answer-error">
      <p class="flex items-start gap-2 text-sm text-red-800" role="alert">
        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{{ errorText }}</span>
      </p>
      <div class="answer-actions is-under">
        <UButton
          v-if="canRetry"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :label="t('studio.answer.retry')"
          data-testid="studio-answer-retry"
          @click="emit('retry')"
        />
        <form class="flex items-center gap-2" @submit.prevent="literalSearch">
          <label :for="`answer-literal-${uid}`" class="text-xs font-medium text-ink-600">{{ t('studio.answer.literal_label') }}</label>
          <UInput :id="`answer-literal-${uid}`" v-model="literal" size="sm" :dir="fieldDir(literal)" class="w-48" data-testid="studio-answer-literal-input" />
          <UButton type="submit" color="neutral" variant="ghost" size="sm" icon="i-heroicons-magnifying-glass" :disabled="!literal.trim()" :label="t('studio.answer.literal_go')" />
        </form>
      </div>
    </div>

    <!-- Stopped by the person: said, with no way to send it again here (a second click on «ביטול» must never re-send it) -->
    <div v-else-if="phase === 'cancelled'" class="answer-row" data-testid="studio-answer-cancelled">
      <p class="text-sm text-ink-700">{{ t('studio.answer.cancelled') }}</p>
    </div>

    <!-- Anything else the studio said -->
    <p v-else-if="message?.text" class="text-sm text-ink-800" dir="auto">{{ message.text }}</p>

    <!-- A request reopened from before its forms were kept: what follows from it reaches the whole library, said before it does -->
    <p v-if="scopeUnknownNote" class="flex items-start gap-1.5 text-xs leading-5 text-ink-600" data-testid="studio-answer-scope-unknown">
      <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
      <span>{{ t('studio.answer.scope_unknown') }}</span>
    </p>
  </section>
</template>

<script setup>
/**
 * The line under the request bar: what the studio is doing, or what it found.
 * It is also the map's legend: whatever it shows is what the forms light up
 * for. Drawn from the turn's phase alone (see `~/lib/studio/chat`).
 */
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import AnswerSentence from '~/components/studio/map/AnswerSentence.vue'
import AnswerPlan from '~/components/studio/map/AnswerPlan.vue'
import AnswerDocument from '~/components/studio/map/AnswerDocument.vue'
import AnswerGroups from '~/components/studio/map/AnswerGroups.vue'
import AnswerImport from '~/components/studio/map/AnswerImport.vue'
import { isEditable, literalQuery, quotedPhrase } from '~/lib/studio/dsl'
import { turnRunId, wordingsHeadline } from '~/lib/studio/chat'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { fieldDir } from '~/lib/bidi.js'
import { joinPrefix } from '~/lib/studio/online-form'
import { readableServerMessage } from '~/lib/server-message'

const props = defineProps({
  turn: { type: Object, default: null },
  workspaceId: { type: [String, Number], default: null },
  folders: { type: Array, default: () => [] },
  pinned: { type: Boolean, default: false },
  pinning: { type: Boolean, default: false },
  rerunning: { type: Boolean, default: false },
  /** A change's מתווה is open beside the map. */
  docked: { type: Boolean, default: false },
  /** A statistic of the whole library: no change or saving offered, the map at rest. */
  statsOnly: { type: Boolean, default: false },
  /** The change's dock is open and says everything: the line keeps only what screen readers hear, and no room. */
  quiet: { type: Boolean, default: false },
  /** A change about this answer's forms is being written under the bar. */
  changing: { type: Boolean, default: false },
  /** The one-panel change flow: a running change stays in the dock. */
  inlineRun: { type: Boolean, default: false },
  /** The change this line shows has started: what it assumed was said before it ran. */
  runStarted: { type: Boolean, default: false },
  /** A document answer's quotes are shown in the side column beside the map. */
  quotesDocked: { type: Boolean, default: false },
  /** "פירוט": an answer's details are asked for. */
  detailsOpen: { type: Boolean, default: false },
  /** An answer by folder lists its folders in the side column beside the map. */
  groupsDocked: { type: Boolean, default: false },
  /** An answer about wordings lists them in the side column beside the map. */
  variantsDocked: { type: Boolean, default: false },
  /** An offer to import forms lists them in the side column beside the map. */
  importDocked: { type: Boolean, default: false },
  /** A library form's name by id, for the forms an answer imports. */
  documentLabel: { type: Function, default: null },
  canWrite: { type: Boolean, default: true },
  /** «ייצוא רשימה ל-Excel» is being written. */
  exportingList: { type: Boolean, default: false },
})

const emit = defineEmits(['cancel', 'retry', 'rerun', 'select', 'change-these', 'pin', 'pin-group', 'send', 'preview', 'alternative', 'open-dock', 'open-quote', 'export-list', 'download', 'open-list', 'toggle-details'])

const { t, locale } = useI18n()
const uid = useId()
const answerPlan = ref(null)

/** Focus the change's way on, when the line shows one; says whether it did. */
function focusPlan() {
  return answerPlan.value?.focusButton?.() ?? false
}

defineExpose({ focusPlan })

const phase = computed(() => props.turn?.phase ?? 'idle')
const message = computed(() => props.turn?.message ?? null)
const runId = computed(() => turnRunId(props.turn))
const editableReading = computed(() => Boolean(message.value?.query) && isEditable(message.value.query))

/**
 * The wording chip pressed under the answer ('mixed' or a wording's index): its
 * forms are kept lit and taken by the answer's actions; pressed again, let go.
 * A new answer starts with none pressed.
 */
const pressedVariant = ref(null)
const pressedIds = ref(null)
function pressVariant(key, ids) {
  // A wording with no forms holds nothing to act on: never pressed (an empty pin would read as no scope)
  if (!ids?.length) return
  const pressing = pressedVariant.value !== key
  pressedVariant.value = pressing ? key : null
  pressedIds.value = pressing ? (ids ?? []) : null
  emit('pin-group', pressedIds.value)
  emit('preview', pressedIds.value)
}

/** Pointer or focus gone: the map keeps the pressed chip's forms lit, or the whole answer. */
function leaveVariant() {
  emit('preview', pressedIds.value)
}
watch(() => message.value?.id, () => {
  pressedVariant.value = null
  pressedIds.value = null
})

// Crossing 1280 hands the wordings to the column beside the map (and back), each unpressed:
// what was pressed here lets go, so the chips, the column and the actions agree
watch(() => props.variantsDocked, () => {
  if (pressedVariant.value === null) return
  pressedVariant.value = null
  pressedIds.value = null
  emit('pin-group', null)
  emit('preview', null)
})

const steps = computed(() => {
  if (props.turn?.steps?.length) return props.turn.steps
  return [{ key: 'understand', label: t('studio.answer.step_understand'), status: 'active' }]
})

// The same step active for SLOW_STEP_MS earns one quiet line; the next step (or the answer) clears it.
const SLOW_STEP_MS = 10000
const activeStep = computed(() => {
  if (phase.value !== 'sending' && phase.value !== 'thinking') return null
  const key = steps.value.find(step => step.status === 'active')?.key
  return key ? `${props.turn?.id ?? ''}:${key}` : null
})
const slowStep = ref(false)
let slowTimer = null
watch(activeStep, (step) => {
  clearTimeout(slowTimer)
  slowStep.value = false
  if (step && import.meta.client) slowTimer = setTimeout(() => { slowStep.value = true }, SLOW_STEP_MS)
}, { immediate: true })
onBeforeUnmount(() => clearTimeout(slowTimer))

const errorText = computed(() => {
  const error = props.turn?.error
  return (error?.cause && readableServerMessage(error.cause, { locale: locale.value })) || error?.message || t('studio.answer.error')
})

const literal = ref('')
watch(() => props.turn?.id, () => {
  literal.value = quotedPhrase(props.turn?.text ?? '')
}, { immediate: true })

function literalSearch() {
  const phrase = literal.value.trim()
  if (phrase) emit('rerun', literalQuery(phrase))
}

/** What else an answer's forms can be: a sheet, files, a list to open them from, or a selection. */
const moreItems = computed(() => [[
  { label: props.exportingList ? t('studio.answer.export_list_preparing') : t('studio.answer.export_list'), icon: 'i-heroicons-table-cells', disabled: props.exportingList, onSelect: () => emit('export-list') },
  { label: t('studio.answer.download_zip'), icon: 'i-heroicons-arrow-down-tray', onSelect: () => emit('download') },
  { label: t('studio.answer.open_list'), icon: 'i-heroicons-list-bullet', onSelect: () => emit('open-list') },
  { label: t('studio.answer.select_on_map'), icon: 'i-heroicons-cursor-arrow-rays', onSelect: () => emit('select') },
]])

// --- An answer by folder ----------------------------------------------------------

const groups = computed(() => message.value?.groups ?? [])

/** Said in our words from the counts; the folders themselves are the chips below. */
/**
 * The wordings answer said with its own count first, as every answer is, its
 * numbers marked (two private-use characters, \uE000…\uE001) to be set bold;
 * null for any other answer.
 */
const wordingsLine = computed(() => (message.value?.variants?.length
  ? wordingsHeadline(message.value, { t, count: value => `\uE000${formatCount(value)}\uE001` })
  : null))

const headline = computed(() => {
  if (wordingsLine.value) return wordingsLine.value.replace(/[\uE000\uE001]/g, '')
  if (!groups.value.length) return message.value?.answer || message.value?.text || ''
  const forms = message.value.count || groups.value.reduce((sum, group) => sum + group.count, 0)
  const folders = groups.value.length
  return `${t('studio.answer.group_forms', { count: formatCount(forms) }, forms)} ${t('studio.answer.group_folders', { count: formatCount(folders) }, folders)}`
})

/** The headline cut into its numbers (bold) and words, for the wordings answer. */
const headlineParts = computed(() => {
  if (wordingsLine.value) {
    return wordingsLine.value.split(/\uE000([^\uE001]*)\uE001/).map((text, index) => ({ text, number: index % 2 === 1 })).filter(part => part.text)
  }
  return String(headline.value ?? '').split(/(\d[\d,.]*\d|\d)/).filter(Boolean).map(text => ({ text, number: /^\d/.test(text) }))
})

/** A form (or the selection) to import as an online form. */
const importAlternatives = computed(() => (message.value?.alternatives ?? []).filter(alternative => alternative.kind === 'import_form' && alternative.documentIds?.length))
const isImport = computed(() => message.value?.reason === 'create_form')

/** Beside the map the import's column carries the API's words; the line says in one line what can be done. */
const unsupportedHeadline = computed(() => {
  const said = message.value?.message || t('studio.unsupported.title')
  if (!props.importDocked || !importAlternatives.value.length) return said
  const ids = [...new Set(importAlternatives.value.flatMap(alternative => alternative.documentIds))]
  const form = ids.length === 1 ? props.documentLabel?.(ids[0]) : null
  return form ? t('studio.online_form.headline_one', { form }) : t('studio.online_form.headline_many', { count: formatCount(ids.length) }, ids.length)
})

/** Only what can be acted on from here: a follow-up request, or the Word download. */
const alternatives = computed(() => (message.value?.alternatives ?? []).filter(alternative => alternative.message || alternative.kind === 'download_docx'))

/** «ניסיון נוסף» on a failed turn asks its own words again: a reply with none of its own has nothing to ask. */
const canRetry = computed(() => Boolean(String(props.turn?.text ?? '').trim()))

/**
 * A request reopened from before its forms were kept (`scopeUnknown`): its
 * ways on (an option, an alternative, the sentence edited, «ניסיון נוסף»)
 * reach the whole library, and the line says so before any is taken.
 */
const scopeUnknownNote = computed(() => {
  if (!props.turn?.scopeUnknown) return false
  if (['clarify', 'error'].includes(phase.value)) return true
  if (phase.value === 'answered') return editableReading.value
  if (phase.value === 'unsupported') return alternatives.value.some(alternative => alternative.message)
  return false
})

const liveText = computed(() => {
  if (phase.value === 'thinking' || phase.value === 'sending') return steps.value.find(step => step.status === 'active')?.label ?? ''
  if (phase.value === 'answered') return headline.value
  // What a form says, read without its quote marks.
  if (phase.value === 'document') return (message.value?.answer || message.value?.text || '').replace(/\s*\[\d{1,3}\]/g, '')
  if (phase.value === 'clarify') return message.value?.question ?? ''
  if (phase.value === 'unsupported') return unsupportedHeadline.value
  if (phase.value === 'error') return errorText.value
  return ''
})

function alternativeIcon(kind) {
  return { download_docx: 'i-heroicons-arrow-down-tray', mark_manual: 'i-heroicons-flag' }[kind] ?? 'i-heroicons-chat-bubble-left-ellipsis'
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>

<style scoped>
.answer-line {
  min-height: 2.75rem;
  border-block-end: 1px solid var(--color-ink-100);
  padding-block: 0.5rem 0.75rem;
}

/* Beside the open dock, which says it all: no room taken, only what is read out */
.answer-line.is-quiet,
.answer-line.is-quiet:not([data-phase='idle']) {
  min-height: 0;
  padding-block: 0;
  border-block-end: 0;
}

/* On a wide screen, once there is a conversation, the line keeps the height
   of a one-row answer while it works (the steps and the sentence are one row
   each), so the map below does not reflow per request. */
@media (min-width: 1024px) {
  .answer-line:not([data-phase='idle']) {
    min-height: 3.5rem;
  }

  /* With its מתווה docked, the map re-fits beside the dock anyway: the line
     keeps only what it says, and the map the height it needs. */
  .answer-line[data-docked='true']:not([data-phase='idle']) {
    min-height: 0;
  }
}


.answer-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
}

.answer-steps {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem 1.25rem;
}

.answer-step {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.9375rem;
  color: var(--color-ink-500);
  transition: color 200ms ease-out;
}

.answer-step[data-status='active'] {
  font-weight: 500;
  color: var(--color-ink-900);
}

.answer-step[data-status='active'] .iconify {
  color: var(--color-brand-600);
}

.answer-step[data-status='done'] {
  color: var(--color-ink-700);
}

.answer-step[data-status='done'] .iconify {
  color: var(--color-emerald-600);
}

.answer-exporting {
  font-size: 0.8125rem;
  color: var(--color-ink-600);
}

/* Under the steps, on a line of its own; it fades in, or simply appears with reduced motion. */
.answer-slow {
  flex-basis: 100%;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-600);
  animation: answer-slow-in 200ms ease-out;
}

@keyframes answer-slow-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@media (prefers-reduced-motion: reduce) {
  .answer-slow { animation: none; }
}

.answer-hebrew-only {
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.answer-headline {
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.75rem;
  color: var(--color-ink-900);
  text-wrap: pretty;
}

.answer-headline.is-reading {
  font-weight: 400;
}

.answer-headline.is-reading strong {
  font-weight: 700;
}

.answer-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  /* At the line's end whether or not the sentence beside it wraps. */
  margin-inline-start: auto;
}

/* Under its message, where the eye already is: from the line's start */
.answer-actions.is-under {
  margin-inline-start: 0;
}

/* Pressed while the change it opened is being written. */
.answer-change.is-pressed {
  background: var(--color-brand-800, #1f3a85);
  box-shadow: inset 0 2px 4px rgb(15 23 42 / 0.28);
}

/* The answer and what to do with it share a line while there is room. */
.answer-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1.5rem;
}

.answer-variants {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.answer-variant {
  display: inline-flex;
  align-items: baseline;
  gap: 0.625rem;
  border: 1px solid var(--color-ink-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-white, #fff);
  padding: 0.375rem 0.75rem;
  font-size: 0.8125rem;
  transition: border-color 150ms ease-out, background-color 150ms ease-out;
}

/* Blue only when pressed: then the answer's actions take its forms */
.answer-variant[aria-pressed='true'] {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
  color: var(--color-brand-800, #1f3a85);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.answer-variant:hover,
.answer-variant:focus-visible {
  border-color: var(--color-brand-300);
  background: var(--color-brand-50);
}


.answer-option {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  border: 1px solid var(--color-brand-200);
  border-radius: var(--radius-lg, 12px);
  background: var(--color-white, #fff);
  padding: 0.5rem 0.875rem;
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--color-ink-900);
  transition: border-color 150ms ease-out, background-color 150ms ease-out;
}

.answer-option:hover,
.answer-option:focus-visible {
  border-color: var(--color-brand-400);
  background: var(--color-brand-50);
}

.answer-option-count {
  border-radius: 9999px;
  background: var(--color-brand-50);
  padding: 0.0625rem 0.5rem;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-brand-800, #1f3a85);
}
</style>
