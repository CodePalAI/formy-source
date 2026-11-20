<template>
  <!--
    One decision the generator made, put back to the author.

    Framed as a decision already taken rather than a question outstanding: the
    recommended option arrives selected, the form already reflects it, and an
    author who reads the question and moves on loses nothing. So it is drawn as
    small, light pills rather than a stack of radio cards — a stack of boxed
    choices reads as a questionnaire to fill in, pills read as a setting that is
    already set. Only the chosen answer's consequence is spelled out; the others
    carry theirs as a description on their own control.
  -->
  <!--
    Labelled by a paragraph rather than a <legend>: browsers lay a legend out
    outside the fieldset's flow, and a question that wraps drifts away from its
    own answers.
  -->
  <fieldset
    class="decision"
    :aria-labelledby="`clarification-${index}-q`"
    :data-testid="`ai-clarification-${index}`"
  >
    <p :id="`clarification-${index}-q`" class="decision__question">
      {{ clarification.question }}
    </p>

    <div class="decision__options">
      <label
        v-for="(option, optionIndex) in clarification.options"
        :key="optionIndex"
        class="decision__pill"
        :class="isChosen(optionIndex) ? 'decision__pill--on' : ''"
        :data-testid="`ai-clarification-${index}-option-${optionIndex}`"
      >
        <input
          :type="clarification.multi_select ? 'checkbox' : 'radio'"
          :name="`clarification-${index}`"
          :checked="isChosen(optionIndex)"
          :disabled="disabled"
          class="sr-only"
          :aria-describedby="option.description ? `clarification-${index}-desc-${optionIndex}` : undefined"
          :data-testid="`ai-clarification-${index}-input-${optionIndex}`"
          @change="choose(optionIndex)"
        >
        <UIcon
          v-if="isChosen(optionIndex)"
          name="i-heroicons-check-20-solid"
          class="decision__check"
          aria-hidden="true"
        />
        <span>{{ option.label }}</span>
        <!--
          Named on the option itself, never in the question above it, so the
          recommendation cannot drift from the answer it describes or from the
          one the automatic mode actually applies.
        -->
        <span
          v-if="option.recommended"
          class="decision__recommended"
          :data-testid="`ai-clarification-${index}-recommended-${optionIndex}`"
        >{{ t('forms.create.ai.review.recommended') }}</span>
        <span
          v-if="option.description"
          :id="`clarification-${index}-desc-${optionIndex}`"
          class="sr-only"
        >{{ option.description }}</span>
      </label>

    </div>

    <Transition name="decision-hint" mode="out-in">
      <p v-if="chosenDescription" :key="chosenDescription" class="decision__hint" aria-hidden="true">
        {{ chosenDescription }}
      </p>
    </Transition>

    <!--
      The escape hatch is added here, by the interface, and never by the model.
      A model asked to write its own escape sometimes writes a fourth real
      option instead, and then there is no way out of the question at all.
    -->
    <button
      v-if="!showFreeText"
      type="button"
      class="decision__other"
      :disabled="disabled"
      :data-testid="`ai-clarification-${index}-other-toggle`"
      @click="openFreeText"
    >
      <UIcon name="i-heroicons-pencil" class="h-3.5 w-3.5" aria-hidden="true" />
      {{ t('forms.create.ai.review.other') }}
    </button>

    <div v-if="showFreeText" class="mt-3">
      <label :for="`clarification-${index}-other`" class="sr-only">
        {{ t('forms.create.ai.review.other') }}
      </label>
      <textarea
        :id="`clarification-${index}-other`"
        ref="freeTextField"
        v-model="freeText"
        :dir="fieldDir(freeText)"
        rows="2"
        :disabled="disabled"
        :placeholder="t('forms.create.ai.review.other_placeholder')"
        class="decision__free"
        :data-testid="`ai-clarification-${index}-other-input`"
        @input="onFreeTextInput"
      />
    </div>

    <!--
      A cover image is answered with a picture, not a sentence. The picker
      appears under the "yes" answer — the recommended one, whose instruction is
      null because it is what the form already assumes — and the alternative
      answer carries the instruction that removes it. Seeded with the phrase the
      generator chose for this business.
    -->
    <div v-if="showImagePicker" class="decision__picker">
      <UnsplashImages
        :initial-term="clarification.media_query || clarification.media_query_en || ''"
        @selectImage="selectImage"
      />
      <p v-if="modelValue?.mediaUrl" class="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
        <UIcon name="i-heroicons-check-circle-solid" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {{ t('forms.create.ai.review.image_chosen') }}
      </p>
    </div>
  </fieldset>
</template>

<script setup>
import UnsplashImages from '~/components/forms/heavy/components/UnsplashImages.vue'
import { fieldDir } from '~/lib/bidi.js'

/**
 * A single clarification, and the answer to it.
 *
 * The component owns no decision of its own: it renders what the generator
 * asked and reports what the author chose. Applying an answer is the review
 * screen's job, because answers are batched — three changed answers cost one
 * model call, not three.
 */
const props = defineProps({
  clarification: { type: Object, required: true },
  index: { type: Number, required: true },
  /** `{ optionIndexes: number[], freeText: string }` */
  modelValue: { type: Object, required: true },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()

const freeTextField = ref(null)
const showFreeText = ref(Boolean(props.modelValue?.freeText))
const freeText = ref(props.modelValue?.freeText || '')

const chosen = computed(() => props.modelValue?.optionIndexes ?? [])

/**
 * The picker belongs to the answer that keeps the image, which is the one whose
 * instruction is null — it describes what the form already does, so there is
 * nothing to change beyond choosing the picture itself. The alternative answer
 * carries the instruction that removes it, and needs no picker.
 */
const showImagePicker = computed(() => {
  if (props.clarification.kind !== 'image') return false

  return chosen.value.some(index => props.clarification.options?.[index]?.instruction === null)
})

/** The consequence of what is selected now, in the business's own words. */
const chosenDescription = computed(() => (props.clarification.options ?? [])
  .filter((_, optionIndex) => isChosen(optionIndex))
  .map(option => option?.description)
  .filter(Boolean)
  .join(' '))

function isChosen(optionIndex) {
  return chosen.value.includes(optionIndex)
}

function choose(optionIndex) {
  const next = props.clarification.multi_select
    ? (isChosen(optionIndex)
        ? chosen.value.filter(i => i !== optionIndex)
        : [...chosen.value, optionIndex].sort((a, b) => a - b))
    : [optionIndex]

  emit('update:modelValue', {
    optionIndexes: next,
    freeText: freeText.value,
    mediaUrl: props.modelValue?.mediaUrl,
  })
}

/**
 * A chosen picture is applied directly rather than described to a model: it is
 * a URL, and asking a language model to copy one would spend a request to move
 * a string.
 */
function selectImage(url) {
  emit('update:modelValue', {
    optionIndexes: chosen.value,
    freeText: freeText.value,
    mediaUrl: url,
  })
}

function openFreeText() {
  showFreeText.value = true
  nextTick(() => freeTextField.value?.focus())
}

function onFreeTextInput() {
  emit('update:modelValue', {
    optionIndexes: chosen.value,
    freeText: freeText.value,
    mediaUrl: props.modelValue?.mediaUrl,
  })
}
</script>

<style scoped>
.decision {
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.decision__question {
  padding: 0;
  font-size: var(--text-md);
  font-weight: 600;
  line-height: 1.45;
  color: var(--color-ink-900);
  text-wrap: pretty;
}

.decision__options {
  margin-block-start: 0.75rem;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.decision__pill {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-block-size: 2.75rem;
  padding: 0.5rem 1rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 999px;
  background: var(--color-surface);
  font-size: var(--text-base);
  font-weight: 500;
  line-height: 1.3;
  color: var(--color-ink-700);
  cursor: pointer;
  transition:
    border-color 160ms var(--ease-out),
    background-color 160ms var(--ease-out),
    color 160ms var(--ease-out),
    box-shadow 160ms var(--ease-out);
}

.decision__pill:hover {
  border-color: var(--color-ink-300);
  background: var(--color-ink-50);
}

.decision__pill--on,
.decision__pill--on:hover {
  border-color: var(--color-brand-600);
  background: var(--color-brand-50);
  color: var(--color-brand-800);
  box-shadow: inset 0 0 0 0.5px var(--color-brand-600);
}

.decision__check {
  inline-size: 1rem;
  block-size: 1rem;
  margin-inline-start: -0.25rem;
  color: var(--color-brand-600);
}

.decision__recommended {
  padding: 0.125rem 0.5rem;
  border-radius: 999px;
  background: var(--color-brand-50);
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-brand-700);
}

.decision__pill--on .decision__recommended {
  background: var(--color-surface);
}

.decision__other {
  margin-block-start: 0.5rem;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-block-size: 2rem;
  padding-inline: 0.125rem;
  border-radius: 0.375rem;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-ink-500);
  text-underline-offset: 3px;
  transition: color 160ms var(--ease-out);
}

.decision__other:hover {
  color: var(--color-ink-800);
  text-decoration: underline;
}

.decision__other:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.decision__other:disabled {
  cursor: default;
  opacity: 0.55;
}

/* The input is `sr-only`, so the ring is drawn by the pill around it or
   keyboard focus would land somewhere invisible. */
.decision__pill:has(:focus-visible) {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.decision__pill:has(:disabled) {
  cursor: default;
  opacity: 0.55;
}

.decision__hint {
  margin-block-start: 0.625rem;
  margin-block-end: 0;
  font-size: var(--text-sm);
  line-height: 1.55;
  color: var(--color-ink-500);
  text-wrap: pretty;
}

.decision__free {
  inline-size: 100%;
  resize: vertical;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.75rem;
  background: var(--color-surface);
  font-size: var(--text-base);
  line-height: 1.55;
  color: var(--color-ink-900);
}

.decision__free::placeholder {
  color: var(--color-ink-400);
}

.decision__free:focus {
  outline: none;
  border-color: var(--color-brand-500);
  box-shadow: 0 0 0 3px rgb(37 99 235 / 0.16);
}

.decision__picker {
  margin-block-start: 0.875rem;
  padding: 0.75rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 1rem;
  background: var(--color-surface-muted);
}

.decision-hint-enter-active,
.decision-hint-leave-active {
  transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out);
}

.decision-hint-enter-from {
  opacity: 0;
  transform: translateY(-3px);
}

.decision-hint-leave-to {
  opacity: 0;
}
</style>
