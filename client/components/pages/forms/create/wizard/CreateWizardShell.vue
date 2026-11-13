<template>
  <div class="wizard">
    <header class="wizard__bar">
      <div class="wizard__bar-inner">
        <div class="wizard__brand">
          <img
            src="/img/logo-96.png"
            alt=""
            aria-hidden="true"
            width="24"
            height="24"
            class="h-6 w-6 object-contain"
          >
          <span class="truncate" translate="no">Formy</span>
        </div>

        <!--
          Named stages rather than "step 1 of 2". The AI path may add a review
          of the questions the generator wants to ask, so a counted progress bar
          would be a promise this flow cannot keep — and being told "step 2 of 2"
          and then shown a third screen is worse than never being counted.
        -->
        <ol v-if="stages.length > 1" class="wizard__stages" :aria-label="t('forms.create.wizard.stages_label')">
          <li
            v-for="(item, index) in stages"
            :key="item.id"
            class="wizard__stage"
            :class="{
              'wizard__stage--on': item.id === stage,
              'wizard__stage--done': index < activeStageIndex,
            }"
            :aria-current="item.id === stage ? 'step' : undefined"
          >
            <span class="wizard__stage-dot" aria-hidden="true" />
            <span>{{ item.label }}</span>
          </li>
        </ol>

        <button type="button" class="wizard__leave" data-testid="wizard-exit" @click="emit('exit')">
          <UIcon :name="leaveIcon" class="h-4 w-4" aria-hidden="true" />
          <span class="hidden sm:inline">{{ t('forms.create.start.back') }}</span>
          <span class="sm:hidden">{{ t('common.back') }}</span>
        </button>
      </div>
    </header>

    <div class="wizard__body">
      <div class="wizard__column">
        <div :key="stage" class="wizard__content">
          <slot />
        </div>
      </div>
    </div>

    <!--
      Back only. Every step's choices now act on their own click, so there is no
      primary action left to park down here — but there is still somewhere to
      return to from the second step, and the browser's own back button is not
      an answer for someone on a phone who never sees one.
    -->
    <div v-if="canGoBack" class="wizard__footer">
      <div class="wizard__footer-inner">
        <button
          type="button"
          class="wizard__back"
          data-testid="wizard-back"
          @click="emit('back')"
        >
          <UIcon :name="leaveIcon" class="h-4 w-4" aria-hidden="true" />
          {{ t('forms.create.wizard.back') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
/**
 * The frame every creation step is drawn in.
 *
 * One column, one question. The dashboard sidebar, the marketing hero and the
 * second preview column are all deliberately absent: this screen is for someone
 * who has just signed up and has not yet decided whether this is going to be
 * difficult, and every extra region is one more thing to rule out before they
 * can answer the question in front of them.
 *
 * The chrome is identical on every step, so moving between them reads as
 * progress through one thing rather than arrival at another. Only the content
 * region changes, and it says so: it is keyed by stage, so a step enters rather
 * than swapping in place.
 */
const props = defineProps({
  /** Which stage is showing; matches one of `stages[].id`. */
  stage: { type: String, required: true },
  /** Ordered stages for this branch, `{ id, label }`. A single stage hides the rail. */
  stages: { type: Array, default: () => [] },
  /** Whether this step has somewhere to go back to inside the wizard. */
  canGoBack: { type: Boolean, default: false },
})

const emit = defineEmits(['back', 'exit'])

const { t } = useI18n()
const { isRtl } = useAppDirection()

// Both the exit and the step-back point against reading order, so under RTL —
// this product's default — they are the mirror of the Latin-script arrow.
const leaveIcon = computed(() => (isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left'))

const activeStageIndex = computed(() => props.stages.findIndex(item => item.id === props.stage))
</script>

<style scoped>
.wizard {
  display: flex;
  min-height: 100dvh;
  flex-direction: column;
  /* A single wash of brand light behind the heading, fading out before it
     reaches the choices. Enough to stop the page reading as a blank document,
     far too little to compete with the one thing being asked. */
  background:
    radial-gradient(58rem 30rem at 50% -13rem, var(--color-brand-50, #ecf5ff) 0%, transparent 70%),
    #fff;
  color: var(--color-ink-800, #25252f);
}

/* ---- bar ------------------------------------------------------------ */

.wizard__bar {
  position: sticky;
  top: 0;
  z-index: 20;
  border-bottom: 1px solid var(--color-ink-100, #ededf2);
  background: var(--color-surface-glass, rgba(255, 255, 255, 0.78));
  backdrop-filter: blur(12px);
  padding-top: env(safe-area-inset-top);
}

.wizard__bar-inner {
  margin-inline: auto;
  display: flex;
  height: 3.5rem;
  width: 100%;
  max-width: 46rem;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-inline: 1.25rem;
}

.wizard__brand {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--color-ink-800, #25252f);
}

/* ---- stage rail ----------------------------------------------------- */

.wizard__stages {
  display: none;
  align-items: center;
  gap: 1rem;
}

/* The rail is orientation, not navigation. On a phone it would compete with
   the question for the only column there is, so it is desktop-only and the
   heading carries the whole burden on small screens. */
@media (min-width: 640px) {
  .wizard__stages {
    display: flex;
  }

  .wizard__bar-inner,
  .wizard__column,
  .wizard__footer-inner {
    padding-inline: 1.5rem;
  }
}

.wizard__stage {
  display: flex;
  align-items: center;
  gap: 0.4375rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  /* ink-500, not ink-400: these rail labels are text someone reads to learn
     what is coming next, and ink-400 is a non-text tone (2.67:1). The
     completed stage shares this tone — with two stages, "done" and "upcoming"
     never appear at the same time, so nothing is lost by it. */
  color: var(--color-ink-500, #68687c);
  transition: color 240ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.wizard__stage--on {
  font-weight: 600;
  color: var(--color-ink-900, #15151c);
}

.wizard__stage-dot {
  height: 0.375rem;
  width: 0.375rem;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.45;
  transition:
    width 320ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    opacity 240ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.wizard__stage--on .wizard__stage-dot {
  width: 1.125rem;
  opacity: 1;
  background: var(--color-brand-500, #2563eb);
}

.wizard__stage--done .wizard__stage-dot {
  opacity: 0.8;
}

/* ---- exit ------------------------------------------------------------ */

.wizard__leave,
.wizard__back {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  border-radius: var(--radius-md, 8px);
  font-weight: 500;
  transition:
    color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.wizard__leave {
  padding: 0.375rem 0.5rem;
  font-size: 0.8125rem;
  color: var(--color-ink-500, #68687c);
}

.wizard__leave:hover {
  color: var(--color-ink-800, #25252f);
  background: var(--color-ink-50, #f7f7f9);
}

.wizard__leave:focus-visible,
.wizard__back:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

/* ---- body ------------------------------------------------------------ */

.wizard__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
}

.wizard__column {
  margin-inline: auto;
  display: flex;
  width: 100%;
  max-width: 46rem;
  flex: 1 1 auto;
  flex-direction: column;
  padding-inline: 1.25rem;
  padding-top: 1.75rem;
  padding-bottom: 2.5rem;
}

@media (min-width: 640px) {
  .wizard__column {
    padding-top: 2.75rem;
  }
}

/* Keyed by stage, so a step arrives rather than replacing the previous one in
   place. Short and small: this fires on every transition, and a long or large
   movement here would make a two-click flow feel slow. */
.wizard__content {
  animation: wizard-enter 380ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)) both;
}

@keyframes wizard-enter {
  from {
    opacity: 0;
    transform: translateY(0.5rem);
  }
}

/* ---- footer ---------------------------------------------------------- */

.wizard__footer {
  position: sticky;
  bottom: 0;
  z-index: 10;
  border-top: 1px solid var(--color-ink-100, #ededf2);
  background: var(--color-surface-glass, rgba(255, 255, 255, 0.78));
  backdrop-filter: blur(12px);
  padding-bottom: env(safe-area-inset-bottom);
}

.wizard__footer-inner {
  margin-inline: auto;
  display: flex;
  width: 100%;
  max-width: 46rem;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1.25rem;
}

.wizard__back {
  padding: 0.5rem 0.625rem;
  font-size: 0.875rem;
  color: var(--color-ink-600, #52526a);
}

.wizard__back:hover {
  color: var(--color-ink-900, #15151c);
  background: var(--color-ink-50, #f7f7f9);
}

@media (prefers-reduced-motion: reduce) {
  .wizard__content {
    animation: none;
  }

  .wizard__stage-dot,
  .wizard__stage {
    transition: none;
  }
}
</style>
