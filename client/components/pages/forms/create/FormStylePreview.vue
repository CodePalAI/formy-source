<template>
  <!--
    An abstract demonstration of what filling the form actually feels like.

    Deliberately wordless. Real sample questions would invite the reader to
    judge the copy instead of the layout, and would need translating; grey bars
    read as "a form" in every language. What separates the two styles is not how
    a page looks frozen but what happens when you answer — so the difference is
    carried by the motion, not by the still frame:

      רציף        the page holds several questions and scrolls
      שאלה בכל פעם one question fills the frame, then it is replaced

    The demonstration runs once and stops. Two cards looping forever beside each
    other compete for attention and make the pair harder to compare, not easier,
    and a permanently moving panel is exhausting to sit next to while reading.
    It plays when it first scrolls into view, plays again when the option is
    chosen, and can be replayed on demand.
  -->
  <div
    ref="root"
    class="style-preview"
    :class="[`style-preview--${variant}`, active ? 'style-preview--active' : '', size === 'lg' ? 'style-preview--lg' : '']"
  >
    <div class="style-preview__frame" aria-hidden="true">
      <!--
        The sheet is the "screen" the demonstration plays on. At the large size
        it sits on a tinted tray, which is what tells a reader this is a picture
        of a form rather than a form — the job the "demo" caption does at the
        small size, done without adding a word.
      -->
      <div class="style-preview__sheet">
        <!--
          `runId` keys the moving layer so a replay tears the element down and
          rebuilds it. Restarting a CSS animation by toggling a class is famously
          unreliable — the browser coalesces the removal and the addition into no
          change at all — and the usual `void el.offsetWidth` reflow poke is a
          trick that reads as a bug to the next person. Remounting is honest.
        -->
        <div :key="runId" class="style-preview__runner" :class="playing ? 'style-preview__runner--playing' : ''">
          <template v-if="variant === 'classic'">
            <!-- One surface that scrolls: rows stay on screen together. -->
            <div class="style-preview__scroll">
              <div v-for="row in 5" :key="row" class="style-preview__row">
                <span class="style-preview__label" :style="labelWidth(row)" />
                <span class="style-preview__input" />
              </div>
            </div>
          </template>

          <template v-else>
            <!-- One question occupies the frame, then hands over to the next. -->
            <div class="style-preview__stage">
              <div
                v-for="step in FOCUSED_STEPS"
                :key="step"
                class="style-preview__card"
                :class="step === 1 ? 'style-preview__card--first' : ''"
                :style="{ '--step': step - 1 }"
              >
                <span class="style-preview__label style-preview__label--lead" />
                <span class="style-preview__input style-preview__input--lead" />
                <span class="style-preview__cta" />
              </div>
            </div>
            <div class="style-preview__progress">
              <span class="style-preview__progress-bar" />
            </div>
          </template>
        </div>
      </div>
    </div>

    <button
      v-if="size === 'lg' && canReplay"
      type="button"
      class="style-preview__replay-icon"
      :aria-label="t('forms.create.style.preview_replay_aria', { name: label })"
      :title="t('forms.create.style.preview_replay')"
      :data-testid="`style-preview-replay-${variant}`"
      @click.stop.prevent="play"
    >
      <UIcon name="i-heroicons-arrow-path" class="size-4 shrink-0" aria-hidden="true" />
    </button>

    <!--
      Says out loud that this is a picture of a form, not a form. Non-technical
      readers do try to click the grey boxes, and the honest fix is to label the
      thing rather than to make the boxes look less like inputs — looking like
      inputs is the entire point of the demonstration.
    -->
    <p v-if="size !== 'lg'" class="style-preview__caption">
      <span class="style-preview__tag">{{ t('forms.create.style.preview_demo') }}</span>

      <button
        v-if="canReplay"
        type="button"
        class="style-preview__replay"
        :aria-label="t('forms.create.style.preview_replay_aria', { name: label })"
        :data-testid="`style-preview-replay-${variant}`"
        @click.stop.prevent="play"
      >
        <UIcon name="i-heroicons-arrow-path" class="size-3.5 shrink-0" aria-hidden="true" />
        {{ t('forms.create.style.preview_replay') }}
      </button>
    </p>
  </div>
</template>

<script setup>
const props = defineProps({
  /** Which filling experience to depict: `classic` or `focused`. */
  variant: { type: String, required: true },
  /** Whether this option is the chosen one. Choosing replays the demonstration. */
  active: { type: Boolean, default: false },
  /** Human name of the option, used to tell the replay controls apart. */
  label: { type: String, default: '' },
  /**
   * `lg` is the full-width comparison on the blank path: a taller stage on a
   * tray, no caption, and an icon-only replay control.
   */
  size: { type: String, default: 'md' },
})

const { t } = useI18n()

const FOCUSED_STEPS = 3

// Kept in step with the CSS below. A timer rather than `animationend` because
// the classic demonstration is one animation and the focused one is five
// running in parallel, so "the animation finished" is not a single event.
const DEMO_DURATION = { classic: 3400, focused: 4400 }

const root = ref(null)
const runId = ref(0)
const playing = ref(false)
const motionAllowed = ref(true)

let stopTimer = null
let observer = null
let motionQuery = null

// Under reduced motion nothing moves, so a replay button would be a control
// that visibly does nothing. The still frame carries the explanation instead.
const canReplay = computed(() => motionAllowed.value)

function clearTimer() {
  if (stopTimer) {
    clearTimeout(stopTimer)
    stopTimer = null
  }
}

function play() {
  if (!motionAllowed.value) return
  clearTimer()
  runId.value += 1
  playing.value = true
  stopTimer = setTimeout(() => {
    playing.value = false
    stopTimer = null
  }, DEMO_DURATION[props.variant] ?? DEMO_DURATION.classic)
}

function readMotionPreference() {
  if (!import.meta.client || typeof window.matchMedia !== 'function') return true
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function handleMotionChange(event) {
  motionAllowed.value = !event.matches
  if (!motionAllowed.value) {
    clearTimer()
    playing.value = false
  }
}

// A demonstration playing below the fold is work the device does for nobody,
// and by the time it is scrolled to it has already finished. Wait for it to be
// looked at.
function observeVisibility() {
  if (!root.value) return
  if (typeof IntersectionObserver !== 'function') {
    play()
    return
  }
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      observer?.disconnect()
      observer = null
      play()
    }
  }, { threshold: 0.45 })
  observer.observe(root.value)
}

// Choosing an option replays it, so the click answers "what did I just pick?"
// without the reader having to hunt for the replay control.
watch(() => props.active, (isActive) => {
  if (isActive) play()
})

onMounted(() => {
  motionAllowed.value = readMotionPreference()
  if (import.meta.client && typeof window.matchMedia === 'function') {
    motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    motionQuery.addEventListener?.('change', handleMotionChange)
  }
  if (motionAllowed.value) observeVisibility()
})

onBeforeUnmount(() => {
  clearTimer()
  observer?.disconnect()
  observer = null
  motionQuery?.removeEventListener?.('change', handleMotionChange)
  motionQuery = null
})

// Ragged label widths so the stack reads as a form rather than a placeholder
// skeleton, without pulling randomness into a render (which would make the
// component non-deterministic across SSR and hydration).
const LABEL_WIDTHS = ['58%', '42%', '66%', '38%', '52%']
function labelWidth(row) {
  return { width: LABEL_WIDTHS[(row - 1) % LABEL_WIDTHS.length] }
}
</script>

<style scoped>
.style-preview {
  position: relative;
  --preview-line: var(--color-ink-300, #c4c4d0);
  --preview-accent: var(--color-brand-500, #2563eb);
  --scroll-distance: -2.15rem;
}

.style-preview__sheet {
  position: relative;
  height: 100%;
}

.style-preview__frame {
  position: relative;
  overflow: hidden;
  height: 5.25rem;
  border-radius: 0.5rem;
  border: 1px solid var(--color-ink-200, #dcdce4);
  background: #fff;
  padding: 0.5rem 0.625rem;
}

/* On a phone the two options stack, so every rem of preview is spent twice
   before the generate button. Shorter there, full size once they sit
   side by side. */
@media (min-width: 640px) {
  .style-preview__frame {
    height: 6.5rem;
  }
}

.style-preview--active .style-preview__frame {
  border-color: var(--color-brand-300, #82bbff);
}

.style-preview__runner {
  height: 100%;
}

.style-preview__caption {
  margin-top: 0.4375rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.style-preview__tag {
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1rem;
  letter-spacing: 0.01em;
  color: var(--color-ink-500, #68687c);
}

.style-preview__replay {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  border-radius: 999px;
  padding: 0.125rem 0.375rem;
  font-size: 0.6875rem;
  font-weight: 600;
  line-height: 1rem;
  color: var(--color-ink-500, #68687c);
  transition: color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.style-preview__replay:hover {
  background: var(--color-ink-50, #f6f6f9);
  color: var(--color-ink-700, #3d3d51);
}

.style-preview__replay:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 2px;
}

.style-preview__row,
.style-preview__card {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.style-preview__label,
.style-preview__input,
.style-preview__cta {
  display: block;
  border-radius: 0.1875rem;
  background: var(--preview-line);
}

.style-preview__label {
  height: 0.25rem;
}

.style-preview__input {
  height: 0.6875rem;
  border-radius: 0.25rem;
  background: var(--color-ink-100, #ededf2);
  border: 1px solid var(--color-ink-200, #dcdce4);
}

/* ---- רציף: a scrolling page of questions ---------------------------- */

.style-preview__scroll {
  display: flex;
  flex-direction: column;
  gap: 0.4375rem;
}

.style-preview__runner--playing .style-preview__scroll {
  animation: style-preview-scroll 3400ms cubic-bezier(0.65, 0, 0.35, 1) 1 both;
}

/* Travels just far enough to prove the page continues past the frame, then
   returns and rests where it started — so the still frame someone compares
   against is the same one they saw before pressing replay. */
@keyframes style-preview-scroll {
  0%, 16% { transform: translateY(0); }
  46%, 62% { transform: translateY(var(--scroll-distance, -2.15rem)); }
  90%, 100% { transform: translateY(0); }
}

/* ---- שאלה בכל פעם: one question, then the next ---------------------- */

.style-preview__stage {
  position: relative;
  height: 100%;

  /*
    Enter/exit offsets for the card advance below, inherited by the cards.

    `translateX` is physical, not logical — it does not flip with `dir` the way
    margins and insets do — so the offsets are named here and swapped under
    RTL, which is this product's default. Getting this wrong is not cosmetic:
    the cards would advance backwards for every Hebrew reader, which is the
    opposite of the thing the preview exists to explain.
  */
  --advance-enter: 18%;
  --advance-exit: -18%;
}

[dir='rtl'] .style-preview__stage {
  --advance-enter: -18%;
  --advance-exit: 18%;
}

.style-preview__card {
  position: absolute;
  inset: 0;
  justify-content: center;
  gap: 0.4375rem;
  /* Still frame: the first question is showing, the rest are off stage. */
  opacity: 0;
}

.style-preview__card--first {
  opacity: 1;
}

/*
  Each card owns one beat of the run. The last one has nothing to hand over to,
  so it holds the frame rather than sliding away into an empty stage.
*/
.style-preview__runner--playing .style-preview__card {
  opacity: 0;
  animation: style-preview-advance 1500ms ease-in-out 1 both;
  animation-delay: calc(var(--step) * 1400ms);
}

.style-preview__runner--playing .style-preview__card:last-child {
  animation-name: style-preview-arrive;
}

.style-preview__label--lead {
  width: 62%;
  height: 0.3125rem;
  margin-inline: auto;
}

.style-preview__input--lead {
  height: 1.125rem;
}

.style-preview__cta {
  width: 2.75rem;
  height: 0.5rem;
  margin-inline: auto;
  border-radius: 0.25rem;
  background: var(--preview-accent);
  opacity: 0.85;
}

/*
  Enters from the side the reader is coming *from* and leaves toward the side
  they are heading, so the motion reads as "forward" in both directions. The
  offsets are set on the stage above, which is where the RTL swap lives.
*/
@keyframes style-preview-advance {
  0% { opacity: 0; transform: translateX(var(--advance-enter, 18%)); }
  18%, 74% { opacity: 1; transform: translateX(0); }
  100% { opacity: 0; transform: translateX(var(--advance-exit, -18%)); }
}

@keyframes style-preview-arrive {
  0% { opacity: 0; transform: translateX(var(--advance-enter, 18%)); }
  18%, 100% { opacity: 1; transform: translateX(0); }
}

.style-preview__progress {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  height: 0.1875rem;
  border-radius: 999px;
  background: var(--color-ink-100, #ededf2);
  overflow: hidden;
}

.style-preview__progress-bar {
  display: block;
  height: 100%;
  width: 33%;
  border-radius: inherit;
  background: var(--preview-accent);
  opacity: 0.85;
}

.style-preview__runner--playing .style-preview__progress-bar {
  animation: style-preview-progress 4400ms ease-in-out 1 both;
}

@keyframes style-preview-progress {
  0%, 26% { width: 33%; }
  38%, 58% { width: 66%; }
  70%, 100% { width: 100%; }
}

/* ---- Large: the blank path's side-by-side comparison ---------------- */

/*
  A tinted tray with a white sheet rising out of it, cropped at the bottom like
  a screen seen over the edge of a desk. Everything inside is drawn larger than
  at the small size, so the two motions are the first thing the eye lands on.
*/
.style-preview--lg {
  --scroll-distance: -3.5rem;
}

/* Edge to edge on the card, whose own clipping rounds the top corners. */
.style-preview--lg .style-preview__frame {
  height: 7rem;
  border: 0;
  border-radius: 0;
  background: var(--color-brand-50, #ecf5ff);
  padding: 1.25rem 1.5rem 0;
}

@media (min-width: 640px) {
  .style-preview--lg .style-preview__frame {
    height: 11rem;
    padding: 1.5rem 2rem 0;
  }
}

.style-preview--lg .style-preview__sheet {
  margin-inline: auto;
  max-width: 15rem;
  overflow: hidden;
  border-radius: var(--radius-md, 8px) var(--radius-md, 8px) 0 0;
  background: #fff;
  padding: 1rem 1.125rem 0;
  box-shadow: 0 1px 2px rgb(30 79 208 / 0.08), 0 12px 28px -14px rgb(30 79 208 / 0.28);
}

.style-preview--lg.style-preview--active .style-preview__frame {
  background: var(--color-brand-100, #dbeafe);
}

.style-preview--lg .style-preview__label {
  height: 0.3125rem;
}

.style-preview--lg .style-preview__input {
  height: 1rem;
  border-radius: 0.3125rem;
  background: var(--color-ink-50, #f6f6f9);
}

.style-preview--lg .style-preview__row {
  gap: 0.375rem;
}

.style-preview--lg .style-preview__scroll {
  gap: 0.75rem;
}

.style-preview--lg .style-preview__card {
  gap: 0.625rem;
  padding-top: 1.25rem;
  padding-bottom: 0.5rem;
}

.style-preview--lg .style-preview__label--lead {
  height: 0.4375rem;
}

.style-preview--lg .style-preview__input--lead {
  height: 1.625rem;
}

/* The phone-height tray is short; keep the question card inside it. */
@media (max-width: 639px) {
  .style-preview--lg .style-preview__card {
    gap: 0.5rem;
    padding-top: 1rem;
    padding-bottom: 0.25rem;
  }

  .style-preview--lg .style-preview__input--lead {
    height: 1.25rem;
  }
}

.style-preview--lg .style-preview__cta {
  width: 4rem;
  height: 0.75rem;
  border-radius: 0.3125rem;
}

.style-preview--lg .style-preview__progress {
  top: 0;
  bottom: auto;
  inset-inline: 0;
  height: 0.25rem;
  background: var(--color-ink-200, #dcdce4);
}

.style-preview__replay-icon {
  position: absolute;
  top: 0.5rem;
  inset-inline-end: 0.5rem;
  display: inline-flex;
  width: 2rem;
  height: 2rem;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: rgb(255 255 255 / 0.85);
  color: var(--color-ink-500, #68687c);
  box-shadow: 0 1px 2px rgb(30 79 208 / 0.12);
  transition: color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    background-color 150ms var(--ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.style-preview__replay-icon:hover {
  background: #fff;
  color: var(--color-ink-800, #26263a);
}

@media (pointer: coarse) {
  .style-preview__replay-icon {
    width: 2.75rem;
    height: 2.75rem;
  }
}

.style-preview__replay-icon:focus-visible {
  outline: 2px solid var(--color-brand-500, #2563eb);
  outline-offset: 1px;
}

/*
  tokens.css collapses animation-duration globally under reduced motion, which
  would leave these runs flashing through their keyframes at ~0ms rather than
  stopping. `playing` is never set under reduced motion, so nothing should
  reach these rules — but the guard stays, because a global duration override
  turning a demonstration into a single frame of strobe is exactly the kind of
  thing that has to fail safe.
*/
@media (prefers-reduced-motion: reduce) {
  .style-preview__runner--playing .style-preview__scroll,
  .style-preview__runner--playing .style-preview__card,
  .style-preview__runner--playing .style-preview__progress-bar {
    animation: none;
  }

  .style-preview__runner--playing .style-preview__card--first {
    opacity: 1;
  }
}
</style>
