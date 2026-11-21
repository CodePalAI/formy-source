<template>
  <!--
    The form lands. The loading scene said "building"; this screen is the
    build arriving, so the form itself is the hero — drawn on a phone, the way
    a customer will meet it — and the decisions the generator made sit beside
    it as a few light settings that are already set.

    Deliberately not a wizard. One question per step with progress dots is the
    shape the clarification literature identifies as the point where people
    stop answering and start leaving. So: everything visible at once,
    everything already answered, and the button that leaves enabled from the
    first paint. The author is reviewing, not filling anything in.
  -->
  <div class="review relative flex min-h-[100dvh] flex-col bg-white text-ink-900">
    <header class="relative z-20 border-b border-ink-100/80 bg-white/85 backdrop-blur-md">
      <div class="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-5 text-sm font-semibold text-ink-800 sm:px-8">
        <img src="/img/logo-96.png" alt="" width="24" height="24" class="h-6 w-6">
        <span>Formy</span>
      </div>
    </header>

    <div class="review__layout relative z-10 mx-auto w-full max-w-6xl flex-1 px-5 pb-32 pt-6 sm:px-8 sm:pt-12 lg:pb-16">
      <section class="review__head">
        <span class="review__seal" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M6.5 12.5l3.5 3.5 7.5-8" />
          </svg>
        </span>
        <h1 class="review__title">
          {{ t('forms.create.ai.review.title') }}
        </h1>
        <p class="review__lede">
          {{ t('forms.create.ai.review.subtitle', { count: fieldCount }, fieldCount) }}
        </p>
      </section>

      <!--
        The form as it stands. Not interactive and not the editor — it is here
        so the decisions have something to be about, which is the difference
        between "should the client sign?" as a hypothetical and as a thing the
        author can see the shape of.
      -->
      <div class="review__stage">
        <svg class="review__watermark" viewBox="-8 -4 136 136" aria-hidden="true">
          <path :d="MARK_PATH" />
        </svg>
        <AiReviewFormPreview
          :structure="structure"
          :cover-url="pickedCover"
          :busy="isApplying"
          :pending="changedCount > 0"
        />
        <p class="review__caption">
          <UIcon
            :name="changedCount > 0 ? 'i-heroicons-arrow-path' : 'i-heroicons-device-phone-mobile'"
            class="h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          {{ changedCount > 0 ? t('forms.create.ai.review.preview_pending') : t('forms.create.ai.review.preview_label') }}
        </p>
      </div>

      <section class="review__decisions" aria-labelledby="ai-review-decisions-title">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="ai-review-decisions-title" class="text-lg font-semibold text-ink-900">
            {{ t('forms.create.ai.review.decisions_title') }}
          </h2>
          <p class="text-sm text-ink-500">
            {{ t('forms.create.ai.review.decisions_hint') }}
          </p>
        </div>

        <div class="review__list">
          <AiClarificationCard
            v-for="(clarification, index) in clarifications"
            :key="index"
            class="review__item"
            :clarification="clarification"
            :index="index"
            :model-value="answers[index]"
            :disabled="isApplying"
            @update:model-value="value => setAnswer(index, value)"
          />
        </div>

        <p
          v-if="applyError"
          class="mt-5 flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm leading-6 text-red-700"
          role="alert"
          data-testid="ai-review-error"
        >
          <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{{ applyError }}</span>
        </p>

        <!--
          One way forward. When the author has changed something, the second
          button appears — leaving unchanged is then a real, different choice
          rather than a duplicate of the first. After a failure it stays, so a
          refinement that did not land is never a dead end.
        -->
        <div class="review__actions">
          <p class="review__actions-hint" :class="{ 'review__actions-hint--quiet': changedCount === 0 }">
            {{ changedCount > 0
              ? t('forms.create.ai.review.changed_hint', { count: changedCount }, changedCount)
              : t('forms.create.ai.review.unchanged_hint') }}
          </p>
          <div class="review__actions-buttons">
            <UButton
              v-if="changedCount > 0 || applyError"
              color="neutral"
              variant="ghost"
              size="xl"
              :label="t('forms.create.ai.review.skip')"
              :disabled="isApplying"
              class="h-12 justify-center rounded-xl px-5 text-base"
              data-testid="ai-review-skip"
              @click="skip"
            />
            <UButton
              color="primary"
              size="xl"
              trailing-icon="i-heroicons-arrow-left"
              :label="changedCount > 0 ? t('forms.create.ai.review.apply') : t('forms.create.ai.review.continue')"
              :loading="isApplying"
              class="review__primary h-12 justify-center rounded-xl px-6 text-base"
              data-testid="ai-review-continue"
              @click="submit"
            />
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import AiClarificationCard from '~/components/pages/forms/create/AiClarificationCard.vue'
import AiReviewFormPreview from '~/components/pages/forms/create/AiReviewFormPreview.vue'
import { useAiClarifications } from '~/composables/forms/useAiClarifications'

const props = defineProps({
  /** The generated blueprint, including its `clarifications`. */
  structure: { type: Object, required: true },
  presentationStyle: { type: String, default: 'classic' },
})

const emit = defineEmits(['done'])

const { t } = useI18n()
const clarify = useAiClarifications()

/** The Formy asterisk, the same path the loading scene lights. */
const MARK_PATH = 'M60 0 C68 0 75 6 76 14 L78 42 L100 26 C107 21 117 23 121 30 C125 38 123 47 116 51 L94 64 L116 77 C123 82 125 91 121 98 C117 105 107 107 100 102 L78 86 L76 114 C75 122 68 128 60 128 C52 128 45 122 44 114 L42 86 L20 102 C13 107 3 105 -1 98 C-5 91 -3 82 4 77 L26 64 L4 51 C-3 47 -5 38 -1 30 C3 23 13 21 20 26 L42 42 L44 14 C45 6 52 0 60 0 Z'

const clarifications = computed(() => props.structure?.clarifications ?? [])
const answers = ref(clarify.defaultAnswers(clarifications.value))
const applyError = ref('')
const isApplying = computed(() => clarify.isRunning.value)

const changedCount = computed(() => clarifications.value.reduce(
  (total, clarification, index) => total + (clarify.isUnchanged(clarification, answers.value[index]) ? 0 : 1),
  0,
))

const fieldCount = computed(() => (props.structure?.properties ?? [])
  .filter(block => !String(block?.type || '').startsWith('nf-')).length)

/** A picture picked here shows on the phone before anything is applied. */
const pickedCover = computed(() => {
  const picked = answers.value.find(answer => answer?.mediaUrl)?.mediaUrl
  return picked || props.structure?.cover_picture || ''
})

function setAnswer(index, value) {
  answers.value = answers.value.map((existing, position) => (position === index ? value : existing))
  applyError.value = ''
}

/** Leave with the form exactly as generated, whatever is selected above. */
function skip() {
  emit('done', { structure: props.structure })
}

function submit() {
  applyError.value = ''

  clarify.apply({
    clarifications: clarifications.value,
    answers: answers.value,
    formStructure: {
      title: props.structure?.title,
      properties: props.structure?.properties ?? [],
    },
    presentationStyle: props.presentationStyle,
  })
    .then(({ properties, coverImage, formSettings }) => {
      // A picked photo is a form attribute, applied here rather than sent
      // through the model, so it lands whether or not anything else changed.
      // Form settings — today only bot protection — work the same way, and
      // have to: the editing endpoint can only add, change and move blocks.
      const structure = { ...props.structure, ...(formSettings ?? {}) }
      if (properties) structure.properties = properties
      if (coverImage) structure.cover_picture = coverImage

      emit('done', { structure })
    })
    .catch((error) => {
      if (error?.message === 'chat_cancelled') return

      // The form is already built and already paid for, so a failed refinement
      // is never a dead end: say what happened and leave both ways out open.
      applyError.value = t('forms.create.ai.review.apply_error')
    })
}

onBeforeUnmount(() => clarify.cancel())
</script>

<style scoped>
.review {
  background:
    radial-gradient(70rem 32rem at 85% -10%, rgb(37 99 235 / 0.06), transparent 70%),
    var(--color-surface);
}

.review__layout {
  display: grid;
  grid-template-areas:
    'head'
    'stage'
    'decisions';
  gap: 2rem;
  align-content: start;
}

.review__head { grid-area: head; }
.review__stage { grid-area: stage; }
.review__decisions { grid-area: decisions; }

@media (min-width: 1024px) {
  .review__layout {
    grid-template-columns: minmax(0, 1fr) minmax(0, 30rem);
    grid-template-rows: auto 1fr;
    grid-template-areas:
      'head stage'
      'decisions stage';
    column-gap: 4rem;
    row-gap: 2.5rem;
  }

  .review__stage {
    position: sticky;
    inset-block-start: 1.5rem;
    align-self: start;
  }
}

.review__seal {
  display: grid;
  place-items: center;
  inline-size: 2.5rem;
  block-size: 2.5rem;
  border-radius: 999px;
  background: var(--color-emerald-500, #10b981);
  box-shadow: 0 10px 24px -10px rgb(16 185 129 / 0.7);
  animation: review-seal-in 560ms var(--ease-out) both;
}

.review__seal svg {
  inline-size: 1.375rem;
  block-size: 1.375rem;
  stroke: var(--color-surface);
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.review__seal path {
  stroke-dasharray: 20;
  stroke-dashoffset: 0;
  animation: review-check-draw 420ms var(--ease-out) 240ms both;
}

.review__title {
  margin-block-start: 1.25rem;
  font-size: var(--text-3xl);
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.02em;
  color: var(--color-ink-900);
  text-wrap: balance;
}

.review__lede {
  margin-block-start: 0.75rem;
  max-inline-size: 34rem;
  font-size: var(--text-md);
  line-height: 1.6;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

@media (min-width: 640px) {
  .review__title {
    font-size: var(--text-4xl);
  }
}

.review__stage {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1rem;
  overflow: hidden;
  padding: 2.5rem 1.25rem 1.5rem;
  border-radius: 1rem;
  background:
    radial-gradient(60% 50% at 50% 38%, rgb(255 255 255 / 0.9), transparent 70%),
    radial-gradient(80% 60% at 0% 100%, var(--color-accent-100), transparent 70%),
    linear-gradient(160deg, var(--color-brand-100), var(--color-brand-50) 55%, var(--color-accent-50));
}

@media (min-width: 1024px) {
  .review__stage {
    padding-block: 3rem 1.75rem;
  }
}

/* Below the two-column layout the phone peeks up out of the stage rather
   than filling a whole screen, so the decisions start within reach. */
@media (max-width: 1023px) {
  .review__stage {
    max-block-size: 15rem;
    padding-block: 1.25rem 0;
  }

  .review__caption {
    order: -1;
  }
}

.review__watermark {
  position: absolute;
  z-index: -1;
  inset-block-end: -18%;
  inset-inline-end: -12%;
  inline-size: 95%;
  fill: rgb(255 255 255 / 0.55);
  rotate: 12deg;
}

.review__caption {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: var(--text-sm);
  font-weight: 500;
  color: var(--color-brand-800);
}

.review__list {
  margin-block-start: 1rem;
  border-block-start: 1px solid var(--color-ink-100);
}

.review__item {
  padding-block: 1.5rem;
  border-block-end: 1px solid var(--color-ink-100);
}

.review__actions {
  margin-block-start: 1.75rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.review__actions-hint {
  font-size: var(--text-sm);
  line-height: 1.5;
  color: var(--color-ink-500);
}

.review__actions-buttons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
}

.review__primary {
  min-inline-size: 13rem;
  box-shadow: var(--shadow-glow-brand);
}

/* On a phone the way forward stays under the thumb however far down the
   decisions run. */
@media (max-width: 1023px) {
  .review__actions {
    position: fixed;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 30;
    margin: 0;
    gap: 0.5rem;
    padding: 0.75rem 1.25rem calc(0.75rem + env(safe-area-inset-bottom));
    border-block-start: 1px solid var(--color-ink-100);
    background: rgb(255 255 255 / 0.94);
    backdrop-filter: blur(10px);
  }

  .review__actions-hint {
    font-size: var(--text-xs);
    text-align: center;
  }

  .review__actions-hint--quiet {
    display: none;
  }

  .review__actions-buttons {
    flex-wrap: nowrap;
  }

  .review__actions-buttons > * {
    flex: 1 1 0;
    min-inline-size: 0;
  }
}

[dir='ltr'] .review__primary :deep(.iconify[class*='arrow-left']) {
  rotate: 180deg;
}

@keyframes review-seal-in {
  from {
    opacity: 0;
    transform: scale(0.6);
  }
}

@keyframes review-check-draw {
  from {
    stroke-dashoffset: 20;
  }
}

@media (prefers-reduced-motion: reduce) {
  .review__seal,
  .review__seal path {
    animation: none;
  }
}
</style>
