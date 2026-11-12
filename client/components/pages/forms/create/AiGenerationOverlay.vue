<template>
  <Teleport to="body">
    <Transition name="ai-overlay">
      <div
        v-if="open"
        ref="overlayEl"
        class="ai-scene fixed inset-0 z-[120] flex flex-col outline-none"
        :class="{ 'is-complete': completed }"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="titleId"
        :aria-describedby="descriptionId"
        tabindex="-1"
        data-testid="ai-generation-overlay"
        @keydown.stop="blockKeys"
      >
        <!--
          Formy's own field, not a generic scrim: the gradient stops, the cyan
          glow and the white bloom are lifted from the brand's shipped artwork
          (`public/img/social-preview.svg`). The blooms drift far slower than
          the eye tracks, so a five-minute wait never reads as a screenshot.

          The scrim above the weather is load-bearing, not atmosphere: it holds
          the field dark under the text column so every tone in the narration
          clears 4.5:1 wherever the bright end of the gradient falls.
        -->
        <div class="ai-field" aria-hidden="true">
          <span class="ai-field__bloom ai-field__bloom--one" />
          <span class="ai-field__bloom ai-field__bloom--two" />
          <span class="ai-field__scrim" />
          <span class="ai-field__grain" />
        </div>

        <div class="ai-scene__body">
          <div class="ai-stage">
            <!--
              The Formy asterisk, working. A lit 3D object once three.js has
              loaded behind it; until then, and wherever WebGL is unavailable,
              the 2D mark with its sweeping light is the whole visual.
            -->
            <div class="ai-visual">
              <AiGenerationMark
                :active-index="activeIndex"
                :step-count="steps.length"
                :progress="progress"
                :completed="completed"
              />
            </div>

            <div class="ai-copy">
              <h2 :id="titleId" class="ai-title">
                {{ completed ? t('forms.create.ai.overlay_done_title') : t('forms.create.ai.overlay_title') }}
              </h2>
              <p :id="descriptionId" class="ai-subtitle">
                {{ completed ? t('forms.create.ai.overlay_done_subtitle') : t('forms.create.ai.overlay_subtitle') }}
              </p>

              <!--
                The narration, and the only place progress is described in
                words. Each row is a phase the job really runs, and the last one
                keeps working until the result lands, so no row ever reports
                itself finished before it is. Read out through the live region
                below rather than by the list, which would re-announce five
                items every time one of them changed.
              -->
              <ol ref="stepsEl" class="ai-steps" aria-hidden="true">
                <li
                  v-for="(step, index) in steps"
                  :key="step"
                  class="ai-step"
                  :data-state="stateFor(index)"
                  :style="{ '--step-index': index }"
                >
                  <span class="ai-step__marker">
                    <UIcon
                      v-if="stateFor(index) === 'done'"
                      name="i-heroicons-check-16-solid"
                      class="ai-step__check size-3.5"
                    />
                  </span>
                  <span class="ai-step__label">{{ t(`forms.create.ai.${step}`) }}</span>
                </li>
              </ol>

              <p
                class="ai-hint"
                :class="{ invisible: completed }"
                :aria-hidden="completed || undefined"
              >
                {{ hint }}
              </p>
            </div>
          </div>
        </div>

        <div class="ai-footer">
          <!--
            Status on one line: how long it has been running, how far it has
            travelled, and the way out. The server reports completion, not
            percentage, so the rail never claims a figure it does not have: it
            eases toward the end and only lands on it when a real result
            arrives, and `aria-valuenow` stays absent until then so assistive
            tech is told the same truth.
          -->
          <div class="ai-footer__row">
            <span class="ai-elapsed">
              <span class="ai-elapsed__pulse" aria-hidden="true" />{{ t('forms.create.ai.overlay_elapsed', { seconds: elapsed }) }}
            </span>
            <div
              class="ai-rail"
              role="progressbar"
              :aria-label="t('forms.create.ai.overlay_progress_label')"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuenow="completed ? 100 : undefined"
            >
              <span class="ai-rail__fill" :style="{ inlineSize: `${progress}%` }" />
            </div>
            <UButton
              v-if="cancellable && !completed"
              color="neutral"
              variant="outline"
              size="md"
              icon="i-heroicons-x-mark-16-solid"
              :label="t('forms.create.ai.composer.cancel')"
              class="ai-cancel"
              data-testid="ai-generation-overlay-cancel"
              @click="emit('cancel')"
            />
          </div>
        </div>

        <!--
          The narration, spoken. Deliberately not inside anything marked
          `aria-busy`: assistive tech is allowed to hold changes under a busy
          container and flush them as one update when it clears, which would
          swallow every step and speak only the last — silence for the whole
          wait, which is the one stretch this line exists to cover. The
          unfinished progressbar above already reports that work is running.
        -->
        <p class="sr-only" aria-live="polite" aria-atomic="true">
          {{ announcement }}
        </p>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import AiGenerationMark from '~/components/pages/forms/create/AiGenerationMark.vue'
import { lockBodyScroll } from '~/lib/browser/scroll-lock'

const props = defineProps({
  open: { type: Boolean, default: false },
  completed: { type: Boolean, default: false },
  // A run the caller can abandon shows a way out, and lets Escape take it.
  // Without one the overlay stays a hard block, as it was designed.
  cancellable: { type: Boolean, default: false },
  // How many files the request carries. Reading them is real work that happens
  // before anything is built, and a narration that opens with "planning the
  // structure" while the model is still turning three scans into text is
  // describing a different wait than the one being had.
  attachmentCount: { type: Number, default: 0 },
  // A run started before the page was reloaded or the tab was discarded, and
  // picked back up. The first thing someone coming back needs to know is that
  // nothing was lost and nothing was sent twice.
  resumed: { type: Boolean, default: false },
  // Seconds the run had been going before this overlay opened, so the clock,
  // the phases and the rail continue rather than restart from zero.
  elapsedOffset: { type: Number, default: 0 },
})

const emit = defineEmits(['cancel'])

/**
 * The phases the job really works through, and the second each is expected to
 * begin. Generation is two model calls behind a single job that reports
 * nothing until it is done, so the schedule is an estimate — which is why the
 * final phase has no successor and stays lit until a real result arrives. A
 * run that finishes early moves every row to done at once.
 */
const BASE_STEPS = [
  { key: 'overlay_step_understanding', at: 0 },
  { key: 'overlay_step_structure', at: 4 },
  { key: 'overlay_step_fields', at: 11 },
  { key: 'overlay_step_logic', at: 22 },
  { key: 'overlay_step_polish', at: 36 },
]

/**
 * The same phases, behind a read.
 *
 * Every later phase is pushed back because it genuinely starts later: the
 * model reads the pages before it plans anything. Roughly eight seconds a
 * file, which is what the document reader's own typical-read figure works out
 * to, and it is an estimate either way - the last phase stays lit until a real
 * result lands, so a slow read never shows a row claiming to be finished.
 */
function stepsFor(attachmentCount) {
  if (!attachmentCount) return BASE_STEPS

  const readSeconds = Math.min(8 * attachmentCount, 40)
  return [
    { key: 'overlay_step_reading', at: 0 },
    ...BASE_STEPS.map(step => ({ ...step, at: step.at + readSeconds })),
  ]
}

// Past this the wait no longer matches what the composer promised, so the hint
// stops explaining what happens next and says the run is still alive. Files
// push it back for the same reason they push the phases back.
const SLOW_BASE_SECONDS = 45

const { t } = useI18n()
const titleId = useId()
const descriptionId = useId()
const overlayEl = ref(null)
const stepsEl = ref(null)
const elapsed = ref(0)

let timerId = null
let startedAt = 0
let releaseScrollLock = null

const schedule = computed(() => stepsFor(props.attachmentCount))
const steps = computed(() => schedule.value.map(step => step.key))
const slowAfterSeconds = computed(() => SLOW_BASE_SECONDS + Math.min(8 * props.attachmentCount, 40))

const activeIndex = computed(() => {
  if (props.completed) return schedule.value.length
  let index = 0
  for (let i = 0; i < schedule.value.length; i += 1) {
    if (elapsed.value >= schedule.value[i].at) index = i
  }
  return index
})

const isSlow = computed(() => !props.completed && elapsed.value >= slowAfterSeconds.value)

const hint = computed(() => {
  if (props.resumed) return t('forms.create.ai.overlay_resumed_hint')
  return isSlow.value ? t('forms.create.ai.overlay_slow_hint') : t('forms.create.ai.overlay_hint')
})

/**
 * How far the rail has travelled toward a finish it cannot predict.
 *
 * An exponential approach always moves, slows the longer the wait runs, and
 * stops short of the end — so arrival stays something only a real result can
 * announce, and a long run never looks stalled.
 */
const progress = computed(() => {
  if (props.completed) return 100
  // Stretched by the read ahead of it, so a request carrying scans does not
  // spend its first half-minute racing to a figure it then sits on.
  const eased = 1 - Math.exp(-elapsed.value / (26 + Math.min(8 * props.attachmentCount, 40)))
  return Math.round((6 + eased * 86) * 10) / 10
})

const announcement = computed(() => (
  props.completed
    ? t('forms.create.ai.overlay_done_title')
    : t(`forms.create.ai.${schedule.value[Math.min(activeIndex.value, schedule.value.length - 1)].key}`)
))

function stateFor(index) {
  if (index < activeIndex.value) return 'done'
  if (index === activeIndex.value) return 'active'
  return 'pending'
}

function blockKeys(event) {
  if (event.key !== 'Tab' && event.key !== 'Escape') return
  event.preventDefault()

  if (event.key === 'Tab') {
    const cancel = overlayEl.value?.querySelector('[data-testid="ai-generation-overlay-cancel"]')
    const target = cancel || overlayEl.value
    target?.focus({ preventScroll: true })
  } else if (props.cancellable && !props.completed) {
    emit('cancel')
  }
}

function updateElapsed() {
  elapsed.value = Math.floor((performance.now() - startedAt) / 1000)
}

function lockScroll() {
  if (!import.meta.client || releaseScrollLock) return
  releaseScrollLock = lockBodyScroll()
}

function unlockScroll() {
  if (!releaseScrollLock) return
  releaseScrollLock()
  releaseScrollLock = null
}

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId)
    timerId = null
  }
}

watch(() => props.open, (isOpen) => {
  if (!import.meta.client) return

  if (isOpen) {
    const offset = Number.isFinite(props.elapsedOffset) ? Math.max(0, props.elapsedOffset) : 0
    elapsed.value = Math.floor(offset)
    startedAt = performance.now() - offset * 1000
    lockScroll()
    stopTimer()
    if (!props.completed) timerId = setInterval(updateElapsed, 1000)
    nextTick(() => overlayEl.value?.focus({ preventScroll: true }))
    return
  }

  stopTimer()
  unlockScroll()
}, { immediate: true })

watch(() => props.completed, (completed) => {
  if (!props.open || !completed) return
  updateElapsed()
  stopTimer()
  nextTick(() => overlayEl.value?.focus({ preventScroll: true }))
})

/*
 * Keep the row that is currently working in view.
 *
 * On a phone held sideways the narration is taller than the space above the
 * footer, and the step that says what is happening right now is exactly the
 * one that drifts under the fold as the job progresses — leaving a screen
 * that looks stalled while it is in fact advancing off-screen.
 *
 * `block: 'nearest'` makes this a no-op at every viewport where the list
 * already fits, so nothing moves on a normal screen, and it never scrolls
 * past what is needed.
 */
watch(activeIndex, (index) => {
  if (!import.meta.client || !props.open || props.completed) return

  nextTick(() => {
    const row = stepsEl.value?.children?.[index]
    if (typeof row?.scrollIntoView !== 'function') return
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    row.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' })
  })
})

onBeforeUnmount(() => {
  stopTimer()
  unlockScroll()
})
</script>

<style scoped>
/*
  ─────────────────────────────────────────────────────────────────────────
  The wait, in Formy's own colours.

  This screen holds a person for anywhere between fifteen seconds and five
  minutes, and it is the only moment in the product where there is nothing to
  read, click, or fix — so it is the one screen that can afford to simply be
  the brand. The gradient, the cyan glow and the asterisk are the composition
  Formy already ships on its own social card, reassembled at viewport scale
  with the mark itself as a lit object.

  Three rules hold the whole thing together:

  1. Nothing ever stops, and nothing pulses in lockstep. The mark, the active
     row, the rail's sheen, the elapsed pulse and the field each keep their
     own tempo, so a person glancing back after two minutes can see within one
     frame that the machine is still working.
  2. Nothing sits on the bright end of the gradient. The brand's lightest
     stop cannot carry 4.5:1 text, so the bright stops are pushed into the
     corners and a scrim holds the field dark under the content column.
  3. Everything animated is transform or opacity on its own layer, and the 3D
     mark renders into one small canvas that stops when the tab is hidden.
  ───────────────────────────────────────────────────────────────────────── */

.ai-scene {
    /*
      A dark surface declared as one, so scrollbars and any native UI the
      browser draws inside it come back dark to match.
    */
    color-scheme: dark;

    /*
      One accent drives the entire screen, and swapping it is the whole
      completion moment: the 3D mark, the active marker, the connectors, the
      rail and the seal all turn from cyan to emerald off this single pair.
    */
    --ai-accent: var(--color-accent-400);
    --ai-accent-bright: var(--color-accent-300);
    /*
      Dark-on-accent, never white-on-accent: white glyphs sit near 1.9:1 on
      both accents; the brand's own cyan button makes the same call.
    */
    --ai-on-accent: var(--color-accent-900);
    --ai-ink-strong: #ffffff;
    --ai-ink-soft: var(--color-brand-100);
    --ai-ink-quiet: var(--color-brand-200);
    --ai-hairline: rgb(255 255 255 / 0.14);
    --ai-deep: var(--color-brand-950);
    --ai-gutter: 1.25rem;
}

.ai-scene.is-complete {
    /*
      Emerald is the app's settled success accent (see the document dropzone).
      Written out rather than read from a Tailwind theme variable, which is
      only emitted when a utility somewhere else happens to reference it.
    */
    --ai-accent: #34d399;
    --ai-accent-bright: #6ee7b7;
}

@media (min-width: 640px) {
    .ai-scene {
        --ai-gutter: 2rem;
    }
}

/* ── The field ──────────────────────────────────────────────────────── */

/*
  Composed in physical directions on purpose: this layer carries no content
  and no reading order, and pinning it keeps the bright regions in the
  corners that were measured clear of the type.
*/
.ai-field {
    position: absolute;
    inset: 0;
    overflow: hidden;
    /*
      Sized against the short axis, not the box: as percentages the glows
      stretch across a 390px-tall landscape phone and sit under the narration.
      Viewport units, because Chrome rejects a percentage inside `min()` as a
      radial size. The solid colour keeps the page hidden if a layer fails.
    */
    background-color: var(--color-brand-950);
    background-image:
        radial-gradient(min(52vw, 38vmin) min(44vh, 38vmin) at 82% 8%, rgb(255 255 255 / 0.14) 0%, transparent 70%),
        radial-gradient(
            min(46vw, 34vmin) min(52vh, 34vmin) at 12% 92%,
            color-mix(in srgb, var(--color-accent-400) 26%, transparent) 0%,
            transparent 72%
        ),
        linear-gradient(152deg, var(--color-brand-600) 0%, var(--color-brand-800) 42%, var(--color-brand-950) 100%);
}

/*
  Two very slow blooms. A backdrop that never changes over five minutes reads
  as a screenshot; these drift far slower than anything the eye tracks.
*/
.ai-field__bloom {
    position: absolute;
    border-radius: 50%;
    filter: blur(80px);
    opacity: 0.5;
    will-change: transform;
    transition: background-color var(--dur-slow, 320ms) var(--ease-out, ease-out);
}

.ai-field__bloom--one {
    top: -18%;
    left: -12%;
    inline-size: min(46rem, 90vmin);
    aspect-ratio: 1;
    background-color: color-mix(in srgb, var(--ai-accent) 30%, transparent);
    animation: ai-bloom-one 46s var(--ease-in-out, ease-in-out) infinite;
}

.ai-field__bloom--two {
    bottom: -26%;
    right: -16%;
    inline-size: min(40rem, 80vmin);
    aspect-ratio: 1;
    background-color: color-mix(in srgb, var(--color-brand-400) 36%, transparent);
    animation: ai-bloom-two 58s var(--ease-in-out, ease-in-out) infinite;
}

/*
  Load-bearing, not atmosphere: the field is darkened under the content so
  every tone in the narration clears 4.5:1, rather than lightening the type
  and flattening the hierarchy into one bright grey.
*/
.ai-field__scrim {
    position: absolute;
    inset: 0;
    background:
        radial-gradient(
            128% 96% at 50% 46%,
            color-mix(in srgb, var(--ai-deep) 74%, transparent) 0%,
            color-mix(in srgb, var(--ai-deep) 44%, transparent) 46%,
            transparent 82%
        ),
        radial-gradient(74% 62% at 50% 50%, transparent 38%, color-mix(in srgb, var(--ai-deep) 40%, transparent) 100%);
}

/*
  A fine grain over the whole field. Deep gradients band visibly on 8-bit
  panels, worst across exactly these navy stops; a little noise dissolves the
  steps and gives the dark a material rather than a fill.
*/
.ai-field__grain {
    position: absolute;
    inset: 0;
    opacity: 0.08;
    mix-blend-mode: soft-light;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
    background-size: 160px 160px;
}

/* ── Layout ─────────────────────────────────────────────────────────── */

.ai-scene__body {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-block-size: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: rgb(255 255 255 / 0.24) transparent;
    padding-block: max(1.75rem, env(safe-area-inset-top)) 1.5rem;
    padding-left: max(var(--ai-gutter), env(safe-area-inset-left));
    padding-right: max(var(--ai-gutter), env(safe-area-inset-right));
    /*
      A soft fold. Where the narration is taller than the space above the
      footer it is cut here, and a hard edge against the footer reads as a
      rendering fault rather than as more content below.
    */
    mask-image: linear-gradient(to bottom, #ffffff calc(100% - 1.5rem), transparent 100%);
    -webkit-mask-image: linear-gradient(to bottom, #ffffff calc(100% - 1.5rem), transparent 100%);
}

.ai-stage {
    /*
      `margin: auto` rather than `align-items: center`: a scroll container
      cannot reach above a flex-centred child, which would clip the head of
      the stage off the top of a short screen.
    */
    margin: auto;
    display: grid;
    justify-items: center;
    inline-size: 100%;
    max-inline-size: 34rem;
    text-align: center;
}

/*
  The visual is square, but the mark and its orbit fill only the middle of
  it; the negative block margins hand the empty top and bottom bands back to
  the layout instead of pushing the narration below the fold.
*/
.ai-visual {
    inline-size: clamp(9rem, min(60vw, 36vh), 24rem);
    margin-block: -9% -6%;
}

.ai-copy {
    display: grid;
    justify-items: center;
    inline-size: 100%;
}

/*
  Wide enough and on its side, the scene splits: the narration on the side
  the reader starts from, the mark across from it at a size that can carry
  the 3D. Landscape phones get the same split, which is what fits them —
  a stacked scene on a 390px-tall screen buries the steps under the mark.
*/
@media (orientation: landscape) and (min-width: 640px) {
    .ai-stage {
        max-inline-size: 70rem;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        grid-template-areas: 'copy visual';
        align-items: center;
        column-gap: clamp(1.5rem, 5vw, 5.5rem);
        text-align: start;
    }

    .ai-copy {
        grid-area: copy;
        justify-items: start;
        max-inline-size: 32rem;
        justify-self: end;
    }

    .ai-visual {
        grid-area: visual;
        justify-self: center;
        inline-size: min(100%, 34rem, 76vh);
        margin-block: -4%;
    }

    .ai-steps,
    .ai-subtitle,
    .ai-hint {
        margin-inline: 0;
    }
}

/* ── Narration ──────────────────────────────────────────────────────── */

.ai-title {
    margin-block-start: 0.75rem;
    font-size: clamp(var(--text-xl), 1.1rem + 1.8vw, var(--text-3xl));
    font-weight: 600;
    line-height: 1.12;
    letter-spacing: -0.015em;
    color: var(--ai-ink-strong);
    text-wrap: balance;
}

.ai-subtitle {
    margin-block-start: 0.75rem;
    margin-inline: auto;
    max-inline-size: 27rem;
    font-size: var(--text-base);
    line-height: 1.55;
    color: var(--ai-ink-quiet);
    text-wrap: pretty;
}

@media (min-width: 640px) {
    .ai-subtitle {
        font-size: var(--text-md);
    }
}

@media (orientation: landscape) and (min-width: 640px) {
    .ai-title {
        margin-block-start: 0;
        font-size: clamp(var(--text-xl), 0.9rem + 2.3vw, var(--text-4xl));
        line-height: 1.08;
        letter-spacing: -0.02em;
    }
}

/*
  The list is centred as a block but reads from the start edge, so the row
  markers stack into one clean vertical line joined by a connector that
  fills as each phase completes — the list is a track, not a set of bullets.
*/
.ai-steps {
    --ai-row-gap: 0.25rem;
    --ai-marker: 1.5rem;
    --ai-row-pad: 0.625rem;

    position: relative;
    margin-block-start: 1.75rem;
    margin-inline: auto;
    display: grid;
    gap: var(--ai-row-gap);
    inline-size: fit-content;
    max-inline-size: 100%;
    text-align: start;
}

.ai-step {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-block-size: 2.75rem;
    padding-block: 0.4375rem;
    padding-inline: var(--ai-row-pad) 1.125rem;
    border-radius: 0.875rem;
    transition:
        background-color 420ms var(--ease-out, ease-out),
        box-shadow 420ms var(--ease-out, ease-out);
    /*
      Rows rise on a stagger keyed to their index, so the list assembles
      itself on entry instead of arriving as a block. It runs once.
    */
    animation: ai-step-in 520ms var(--ease-out, ease-out) both;
    animation-delay: calc(var(--step-index, 0) * 70ms + 180ms);
}

/*
  The row that is working right now is lifted out of the list: a faint pane
  with a hairline edge and a soft accent-tinted drop beneath it. It moves
  from row to row as a cross-fade, never a jump.
*/
.ai-step[data-state='active'] {
    background-color: rgb(255 255 255 / 0.07);
    box-shadow:
        inset 0 0 0 1px rgb(255 255 255 / 0.1),
        0 12px 28px -14px color-mix(in srgb, var(--ai-accent) 55%, transparent);
}

/* The connector: a hairline track, and over it the fill for a finished phase. */
.ai-step:not(:last-child)::before,
.ai-step:not(:last-child)::after {
    content: '';
    position: absolute;
    inset-inline-start: calc(var(--ai-row-pad) + var(--ai-marker) / 2 - 1px);
    inset-block-start: calc(50% + var(--ai-marker) / 2 + 4px);
    inline-size: 2px;
    block-size: calc(100% + var(--ai-row-gap) - var(--ai-marker) - 8px);
    border-radius: 9999px;
}

.ai-step:not(:last-child)::before {
    background-color: var(--ai-hairline);
}

.ai-step:not(:last-child)::after {
    background-color: var(--ai-accent);
    transform: scaleY(0);
    transform-origin: top;
    transition:
        transform 620ms var(--ease-out, ease-out) 120ms,
        background-color 420ms var(--ease-out, ease-out);
}

.ai-step[data-state='done']::after {
    transform: none;
}

.ai-step__marker {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    inline-size: var(--ai-marker);
    block-size: var(--ai-marker);
    border-radius: 50%;
    border: 1.5px solid rgb(255 255 255 / 0.3);
    color: var(--ai-on-accent);
    transition:
        background-color 300ms var(--ease-out, ease-out),
        border-color 300ms var(--ease-out, ease-out),
        transform 300ms var(--ease-out, ease-out);
}

/*
  The active marker is the spinner — the fastest motion on screen sits on
  the line that says what is happening right now — with a breathing core, so
  "where has it got to" and "is it alive" are answered in one place.
*/
.ai-step[data-state='active'] .ai-step__marker {
    border-color: color-mix(in srgb, var(--ai-accent) 40%, transparent);
    background-color: color-mix(in srgb, var(--ai-accent) 14%, transparent);
}

.ai-step[data-state='active'] .ai-step__marker::before {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: 50%;
    background: conic-gradient(from 0turn, transparent 0turn, transparent 0.55turn, var(--ai-accent-bright) 1turn);
    mask-image: radial-gradient(closest-side, transparent calc(100% - 2px), #ffffff calc(100% - 2px));
    -webkit-mask-image: radial-gradient(closest-side, transparent calc(100% - 2px), #ffffff calc(100% - 2px));
    animation:
        ai-fade-in 320ms var(--ease-out, ease-out) both,
        ai-sweep 1.05s linear infinite;
    will-change: transform;
}

.ai-step[data-state='active'] .ai-step__marker::after {
    content: '';
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background-color: var(--ai-accent-bright);
    animation: ai-core 1.6s var(--ease-in-out, ease-in-out) infinite;
}

.ai-step[data-state='done'] .ai-step__marker {
    border-color: transparent;
    background-color: var(--ai-accent);
}

.ai-step__check {
    animation: ai-check-in 280ms var(--ease-out, ease-out) both;
}

.ai-step__label {
    font-size: var(--text-base);
    line-height: 1.45;
    color: var(--ai-ink-soft);
    transition: color 320ms var(--ease-out, ease-out);
}

.ai-step[data-state='pending'] .ai-step__label {
    color: var(--ai-ink-quiet);
    opacity: 0.74;
}

.ai-step[data-state='active'] .ai-step__label {
    font-weight: 500;
    color: var(--ai-ink-strong);
}

@media (min-width: 640px) {
    .ai-step__label {
        font-size: var(--text-md);
    }
}

/*
  A desktop with room to spare: the narration steps up a size so it holds
  its own beside a mark that is now half the stage, instead of reading as a
  caption to it.
*/
@media (orientation: landscape) and (min-width: 1024px) and (min-height: 741px) {
    .ai-subtitle {
        max-inline-size: 32rem;
        font-size: var(--text-lg);
    }

    .ai-steps {
        --ai-marker: 1.625rem;

        margin-block-start: 2rem;
    }

    .ai-step {
        min-block-size: 3rem;
    }

    .ai-step__label {
        font-size: var(--text-lg);
    }

    .ai-hint {
        font-size: var(--text-base);
    }
}

.ai-hint {
    margin-block-start: 1.5rem;
    margin-inline: auto;
    /*
      Reserved height. The hint swaps to a longer line once the job is running
      slow, and without a floor for both the footer would jump under the
      cursor at the exact moment the person is deciding whether to cancel.
    */
    min-block-size: 2.625rem;
    max-inline-size: 28rem;
    font-size: var(--text-sm);
    line-height: 1.6;
    color: var(--ai-ink-quiet);
    text-wrap: pretty;
}

/* ── Footer ─────────────────────────────────────────────────────────── */

.ai-footer {
    position: relative;
    flex: none;
    border-block-start: 1px solid var(--ai-hairline);
    background-color: color-mix(in srgb, var(--ai-deep) 58%, transparent);
}

/*
  Status on one line from tablet up — elapsed, rail, the way out — and on two
  on a phone, where the rail takes the full width above the other two rather
  than shrinking to a stub between them.
*/
.ai-footer__row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
        'rail rail'
        'elapsed cancel';
    align-items: center;
    gap: 0.75rem 1rem;
    max-inline-size: 70rem;
    min-block-size: 4rem;
    margin-inline: auto;
    padding-block: 0.875rem;
    padding-block-end: max(0.875rem, env(safe-area-inset-bottom));
    padding-left: max(var(--ai-gutter), env(safe-area-inset-left));
    padding-right: max(var(--ai-gutter), env(safe-area-inset-right));
}

@media (min-width: 640px) {
    .ai-footer__row {
        grid-template-columns: auto minmax(0, 1fr) auto;
        grid-template-areas: 'elapsed rail cancel';
        gap: 1.5rem;
    }
}

.ai-elapsed {
    grid-area: elapsed;
    display: inline-flex;
    align-items: center;
    gap: 0.625rem;
    min-inline-size: 4.5rem;
    font-size: var(--text-sm);
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--ai-ink-soft);
}

/* A heartbeat beside the clock: the run is alive even between its ticks. */
.ai-elapsed__pulse {
    position: relative;
    flex: none;
    inline-size: 0.5rem;
    block-size: 0.5rem;
    border-radius: 50%;
    background-color: var(--ai-accent);
}

.ai-elapsed__pulse::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background-color: var(--ai-accent);
    animation: ai-ping 2.4s var(--ease-out, ease-out) infinite;
}

.is-complete .ai-elapsed__pulse::after {
    animation: none;
    opacity: 0;
}

.ai-rail {
    grid-area: rail;
    position: relative;
    block-size: 6px;
    inline-size: 100%;
    border-radius: 9999px;
    background-color: rgb(255 255 255 / 0.12);
    box-shadow: inset 0 1px 1px rgb(0 0 0 / 0.25);
}

.ai-rail__fill {
    position: relative;
    display: block;
    block-size: 100%;
    overflow: hidden;
    border-radius: inherit;
    background-image: linear-gradient(90deg, color-mix(in srgb, var(--ai-accent) 55%, transparent), var(--ai-accent-bright));
    box-shadow: 0 0 14px -2px color-mix(in srgb, var(--ai-accent) 70%, transparent);
    /*
      Long enough that each once-a-second recalculation arrives as continuous
      travel rather than a tick.
    */
    transition:
        inline-size 900ms var(--ease-out, ease-out),
        background-image 420ms var(--ease-out, ease-out);
}

/* The bright end leads, whichever way the line reads. */
.ai-rail__fill:dir(rtl) {
    background-image: linear-gradient(270deg, color-mix(in srgb, var(--ai-accent) 55%, transparent), var(--ai-accent-bright));
}

/*
  A highlight runs the length of the filled portion, so late in a long wait
  the rail — whose whole job is to look like progress — is never the
  stillest thing on screen.
*/
.ai-rail__fill::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent 0%, rgb(255 255 255 / 0.7) 50%, transparent 100%);
    transform: translateX(-100%);
    animation: ai-sheen 2.1s var(--ease-in-out, ease-in-out) infinite;
    will-change: transform;
}

.ai-rail__fill:dir(rtl)::after {
    animation-name: ai-sheen-rtl;
}

.is-complete .ai-rail__fill::after {
    animation: none;
    opacity: 0;
}

/*
  Secondary, never hidden. Nuxt UI's neutral outline is drawn for light
  surfaces; restated for the scene as a quiet pill with a real edge, a 44px
  target and text that clears AA, so the way out is findable at a glance
  without competing with the wait itself.
*/
.ai-cancel {
    grid-area: cancel;
    justify-self: end;
    min-block-size: 2.75rem;
    padding-inline: 1rem 1.125rem;
    gap: 0.375rem;
    border-radius: 9999px;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--ai-ink-soft);
    background-color: rgb(255 255 255 / 0.05);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.28);
    transition:
        color 160ms var(--ease-out, ease-out),
        background-color 160ms var(--ease-out, ease-out),
        box-shadow 160ms var(--ease-out, ease-out);
}

.ai-cancel:hover {
    color: var(--ai-ink-strong);
    background-color: rgb(255 255 255 / 0.12);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.46);
}

.ai-cancel:active {
    background-color: rgb(255 255 255 / 0.16);
}

/*
  The app's focus ring is a white band inside a brand-blue halo — invisible
  against a brand-blue field. Same construction, inverted for the scene:
  dark separation band, bright accent ring.
*/
.ai-scene :focus-visible {
    outline: 2px solid transparent;
    outline-offset: 1px;
    box-shadow:
        0 0 0 2px var(--ai-deep),
        0 0 0 4px var(--ai-accent-bright);
}

.ai-scene ::selection {
    background-color: color-mix(in srgb, var(--ai-accent-bright) 44%, transparent);
    color: #ffffff;
}

/* ── Entrance ───────────────────────────────────────────────────────── */

.ai-overlay-enter-active {
    transition: opacity 280ms var(--ease-out, ease-out);
}

.ai-overlay-enter-active .ai-stage,
.ai-overlay-enter-active .ai-footer {
    transition:
        transform 560ms var(--ease-out, ease-out),
        opacity 560ms var(--ease-out, ease-out);
}

.ai-overlay-enter-from {
    opacity: 0;
}

.ai-overlay-enter-from .ai-stage {
    opacity: 0;
    transform: translateY(14px) scale(0.985);
}

.ai-overlay-enter-from .ai-footer {
    opacity: 0;
    transform: translateY(10px);
}

.ai-overlay-leave-active {
    transition: opacity 240ms var(--ease-out, ease-out);
    pointer-events: none;
}

.ai-overlay-leave-to {
    opacity: 0;
}

/*
  Short viewports — a laptop with its browser chrome open, or a phone on its
  side. The scene keeps its proportions and gives back its air: the wait
  should read at a glance rather than be something to scroll through.
*/
@media (max-height: 740px) {
    .ai-scene__body {
        padding-block: max(1rem, env(safe-area-inset-top)) 1rem;
    }

    .ai-steps {
        --ai-row-gap: 0.125rem;

        margin-block-start: 1.25rem;
    }

    .ai-step {
        min-block-size: 2.5rem;
        padding-block: 0.3125rem;
    }

    .ai-hint {
        margin-block-start: 1rem;
        min-block-size: 2.25rem;
    }
}

@media (max-height: 740px) and (orientation: portrait) {
    .ai-visual {
        inline-size: clamp(8rem, min(48vw, 28vh), 15rem);
    }
}

/*
  The smallest phones (an SE at 568px tall): the mark gives up the most, so
  that the whole list and its hint still sit above the footer unscrolled.
*/
@media (max-height: 600px) and (orientation: portrait) {
    .ai-visual {
        inline-size: clamp(6.5rem, 20vh, 9rem);
    }

    .ai-title {
        margin-block-start: 0.5rem;
    }

    .ai-subtitle {
        margin-block-start: 0.5rem;
        font-size: var(--text-sm);
    }

    .ai-steps {
        margin-block-start: 1rem;
    }
}

@media (max-height: 480px) {
    .ai-subtitle {
        margin-block-start: 0.375rem;
        font-size: var(--text-sm);
    }

    .ai-steps {
        --ai-marker: 1.25rem;

        margin-block-start: 0.75rem;
    }

    .ai-step {
        min-block-size: 2.125rem;
        padding-block: 0.1875rem;
    }

    .ai-step__label {
        font-size: var(--text-sm);
    }

    .ai-hint {
        margin-block-start: 0.625rem;
        font-size: var(--text-xs);
    }

    .ai-footer__row {
        min-block-size: 3.25rem;
        padding-block: 0.5rem;
        padding-block-end: max(0.5rem, env(safe-area-inset-bottom));
    }
}

/* ── Motion ─────────────────────────────────────────────────────────── */

@keyframes ai-sweep {
    to {
        transform: rotate(1turn);
    }
}

@keyframes ai-fade-in {
    from {
        opacity: 0;
    }
}

@keyframes ai-core {
    0%,
    100% {
        transform: scale(0.8);
        opacity: 0.75;
    }

    50% {
        transform: scale(1.05);
        opacity: 1;
    }
}

@keyframes ai-ping {
    0% {
        transform: scale(1);
        opacity: 0.6;
    }

    70%,
    100% {
        transform: scale(2.6);
        opacity: 0;
    }
}

@keyframes ai-sheen {
    0% {
        transform: translateX(-100%);
    }

    /* Held off-screen for most of the cycle: a pulse that passes, not a strobe. */
    60%,
    100% {
        transform: translateX(100%);
    }
}

@keyframes ai-sheen-rtl {
    0% {
        transform: translateX(100%);
    }

    60%,
    100% {
        transform: translateX(-100%);
    }
}

@keyframes ai-bloom-one {
    0%,
    100% {
        transform: translate3d(0, 0, 0) scale(1);
    }

    50% {
        transform: translate3d(7%, 5%, 0) scale(1.12);
    }
}

@keyframes ai-bloom-two {
    0%,
    100% {
        transform: translate3d(0, 0, 0) scale(1.08);
    }

    50% {
        transform: translate3d(-6%, -7%, 0) scale(1);
    }
}

@keyframes ai-step-in {
    from {
        opacity: 0;
        transform: translateY(8px);
    }

    to {
        opacity: 1;
        transform: none;
    }
}

@keyframes ai-check-in {
    from {
        opacity: 0;
        transform: scale(0.4) rotate(-12deg);
    }

    to {
        opacity: 1;
        transform: none;
    }
}

/* ── Reduced motion ─────────────────────────────────────────────────── */

/*
  The ambient layers are switched off outright rather than sped up: the
  project's global reduced-motion rule collapses every duration to 0.001ms,
  which would turn a 46s drift into a single jump — worse than stillness.

  What survives is what carries meaning: the rail still travels, the
  connectors still fill, and the accent still turns emerald on completion.
  The 3D mark renders as a still, re-drawn only when the phase changes.
*/
@media (prefers-reduced-motion: reduce) {
    .ai-field__bloom,
    .ai-rail__fill::after,
    .ai-elapsed__pulse::after,
    .ai-step[data-state='active'] .ai-step__marker::before,
    .ai-step[data-state='active'] .ai-step__marker::after {
        animation: none;
        transform: none;
    }

    .ai-rail__fill::after,
    .ai-elapsed__pulse::after {
        opacity: 0;
    }

    .ai-step,
    .ai-step__check,
    .ai-overlay-enter-active,
    .ai-overlay-enter-active .ai-stage,
    .ai-overlay-enter-active .ai-footer,
    .ai-overlay-leave-active {
        animation: none;
        transition: none;
        opacity: 1;
        transform: none;
    }

    .ai-step:not(:last-child)::after {
        transition: none;
    }

    /* Without the turning sweep, the active ring is drawn whole. */
    .ai-step[data-state='active'] .ai-step__marker {
        border-color: var(--ai-accent-bright);
    }
}

/*
  Asked for more contrast, the atmosphere is what goes: the field flattens to
  the darkest brand stop and every tone on it goes white.
*/
@media (prefers-contrast: more) {
    .ai-field {
        background: var(--color-brand-950);
    }

    .ai-field__bloom,
    .ai-field__scrim,
    .ai-field__grain {
        display: none;
    }

    .ai-scene {
        --ai-ink-soft: #ffffff;
        --ai-ink-quiet: #ffffff;
        --ai-hairline: rgb(255 255 255 / 0.4);
    }

    .ai-step[data-state='pending'] .ai-step__label {
        opacity: 1;
    }

    .ai-step__marker {
        border-color: rgb(255 255 255 / 0.6);
    }

    .ai-cancel {
        box-shadow: inset 0 0 0 1px #ffffff;
    }
}
</style>
