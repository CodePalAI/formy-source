<template>
  <div
    ref="root"
    class="auth-stage"
    :data-play="playing ? '' : null"
    :data-paused="paused ? '' : null"
    :data-final="final ? '' : null"
    aria-hidden="true"
  >
    <div class="stage-scene">
      <div class="stage-glow" />

      <div class="stage-notice">
        <span class="stage-notice-mark">
          <img src="/img/logo-96.png" alt="" width="20" height="20" decoding="async" loading="lazy">
        </span>
        <span class="stage-notice-text">
          <span class="stage-notice-top">
            <span class="stage-notice-app" translate="no">Formy</span>
            <span class="stage-notice-time">{{ t('auth.stage.now') }}</span>
          </span>
          <span class="stage-notice-title">{{ t('auth.stage.new_response') }}</span>
          <span class="stage-notice-body">
            <bdi>{{ scene.title }}</bdi> · {{ scene.signature ? t('auth.stage.signed') : t('auth.stage.sent') }}
          </span>
        </span>
      </div>

      <div class="stage-pdf">
        <div class="stage-pdf-head">
          <span class="stage-pdf-badge" translate="no">PDF</span>
          <span class="stage-pdf-title">{{ scene.title }}</span>
        </div>
        <dl class="stage-pdf-rows">
          <div v-for="field in scene.fields" :key="field.label" class="stage-pdf-row">
            <dt>{{ field.label }}</dt>
            <dd :dir="field.ltr ? 'ltr' : null">{{ field.value }}</dd>
          </div>
        </dl>
        <div v-if="scene.signature" class="stage-pdf-sign">
          <svg viewBox="0 0 220 80" class="stage-pdf-ink">
            <path :d="SIGNATURE_PATH" />
          </svg>
          <span>{{ scene.signature }}</span>
        </div>
        <span class="stage-pdf-foot">
          <span class="stage-pdf-seal">
            <img src="/img/logo-96.png" alt="" width="16" height="16" decoding="async" loading="lazy">
          </span>
          <span class="stage-pdf-seal-label">
            {{ scene.signature ? t('auth.stage.signed_pdf') : t('auth.stage.response_pdf') }}
          </span>
        </span>
      </div>

      <div class="stage-phone">
        <div class="stage-phone-screen">
          <span class="stage-phone-island" />
          <div class="pf">
            <p class="pf-title">{{ scene.title }}</p>

            <div
              v-for="(field, index) in scene.fields"
              :key="field.label"
              class="pf-field"
              :style="{ '--i': index, '--chars': Math.max(field.value.length, 1) }"
            >
              <span class="pf-label">{{ field.label }}<span class="pf-required">*</span></span>
              <span class="pf-input">
                <span class="pf-value" :dir="field.ltr ? 'ltr' : 'rtl'" :data-ltr="field.ltr ? '' : null">{{ field.value }}</span>
              </span>
            </div>

            <div v-if="scene.signature" class="pf-field pf-field--sign">
              <span class="pf-label">{{ scene.signature }}<span class="pf-required">*</span></span>
              <span class="pf-pad">
                <span class="pf-pad-hint">{{ t('auth.stage.sign_here') }}</span>
                <svg viewBox="0 0 220 80" class="pf-ink">
                  <path :d="SIGNATURE_PATH" pathLength="1" />
                </svg>
              </span>
            </div>

            <span class="pf-submit">
              <span class="pf-submit-idle">{{ scene.submitLabel }}</span>
              <span class="pf-submit-done">
                <UIcon name="i-heroicons-check" class="size-4" />
                {{ scene.signature ? t('auth.stage.signed') : t('auth.stage.sent') }}
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>

    <p class="stage-caption">{{ t('auth.stage.caption') }}</p>
  </div>
</template>

<script setup>
/**
 * The register page's signature moment, desktop only: a real Formy form on a
 * phone fills in Hebrew, signs itself, turns into "נחתם", and lands as a
 * signed PDF and a new response beside it.
 *
 * Built from CSS keyframes on one attribute rather than a tween library: the
 * server renders the opening frame, hydration (only when the stage is visible,
 * so never on a phone) waits for an idle main thread, then `data-play` starts
 * a single timeline of under six seconds that ends on the final frame and
 * stays there. Reduced motion, and a stage told not to play (the login page),
 * render the final frame directly. Offscreen or in a background tab the
 * timeline pauses. Purely presentational: aria-hidden, no focusable content.
 */
import { STAGE_FALLBACK } from '~/lib/auth/stage-demo'

const props = defineProps({
  // { title, fields: [{ label, value, ltr }], signature, submitLabel } or null
  scene: { type: Object, default: null },
  play: { type: Boolean, default: true },
})

// One continuous stroke, drawn the way a finger signs on a phone.
const SIGNATURE_PATH = 'M14 58C17 44 21 27 24 17c1-3 3-3 4 0l8 37c1 4 3 4 4 0l9-37M50 46c1-8 9-11 12-4 2 6-4 11-8 7-3-4 2-10 8-7M66 44c3-6 10-8 12-3 2 6-4 10-7 7-2-3 3-8 8-5l3 9M96 58l13-42c1-3 3-3 4 0l12 42M102 42l18-2M128 56c3-12 6-14 8-6 2 7 5-10 8-6 3 4 3 11 7 5 4-7 6 3 10 1 5-3 7-11 12-10 6 1 4 8 10 6 5-2 9-8 15-9M20 70c50-6 120-9 186-12'

const { t } = useI18n()
const scene = computed(() => props.scene || STAGE_FALLBACK)

const root = ref(null)
const playing = ref(false)
const paused = ref(false)
const final = ref(!props.play)

let observer = null
let idleCancel = null
let visibilityListener = null

const prefersReducedMotion = () => (
  typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
)

const start = () => {
  if (document.visibilityState === 'visible') {
    playing.value = true
    return
  }
  // Opened in a background tab: play when the visitor actually looks.
  visibilityListener = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', visibilityListener)
    visibilityListener = null
    playing.value = true
  }
  document.addEventListener('visibilitychange', visibilityListener)
}

onMounted(() => {
  if (!props.play || prefersReducedMotion()) {
    final.value = true
    return
  }

  observer = new IntersectionObserver(([entry]) => {
    paused.value = !entry?.isIntersecting
  }, { threshold: 0.15 })
  if (root.value) observer.observe(root.value)

  // Only after the page is idle and interactive.
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(start, { timeout: 2500 })
    idleCancel = () => window.cancelIdleCallback(handle)
  } else {
    const handle = window.setTimeout(start, 900)
    idleCancel = () => window.clearTimeout(handle)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  idleCancel?.()
  if (visibilityListener) document.removeEventListener('visibilitychange', visibilityListener)
})
</script>

<style scoped>
/* ── Scene ─────────────────────────────────────────────────────────────── */
.auth-stage {
  --stage-ease: cubic-bezier(0.22, 1, 0.36, 1);
  --stage-brand: var(--color-brand-500);
  --stage-done: var(--color-green-700);
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  user-select: none;
}

.stage-glow {
  position: absolute;
  z-index: 0;
  top: 50%;
  left: 50%;
  width: 32rem;
  height: 32rem;
  border-radius: 9999px;
  /* The page's one light: an indigo core behind the phone falling off to
     cyan toward the landed PDF. */
  background:
    radial-gradient(closest-side, color-mix(in srgb, var(--color-brand-500) 58%, transparent) 0%, color-mix(in srgb, var(--color-brand-400) 30%, transparent) 52%, transparent 100%),
    radial-gradient(closest-side at 26% 74%, color-mix(in srgb, var(--color-accent-400) 55%, transparent), transparent 70%);
  filter: blur(36px);
  opacity: 0.9;
  transform: translate(-56%, -50%);
  pointer-events: none;
}

.stage-scene {
  /* The landed PDF and notification sit on the phone's outer side, so the
     phone itself is pushed toward the form to centre the whole group. */
  --stage-x: 7rem;
  --stage-scale: 1;
  position: relative;
  width: 18rem;
  height: 35rem;
  transform: translateX(var(--stage-x)) scale(var(--stage-scale));
}

/* ── Phone ─────────────────────────────────────────────────────────────── */
.stage-phone {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  padding: 0.625rem;
  border-radius: 2.75rem;
  background: var(--color-ink-950);
  box-shadow:
    0 0 0 1px rgb(255 255 255 / 0.06) inset,
    0 50px 80px -40px rgb(22 32 68 / 0.55),
    0 22px 40px -24px rgb(22 32 68 / 0.4);
}

.stage-phone-screen {
  position: relative;
  height: 100%;
  overflow: hidden;
  border-radius: 2.125rem;
  background: #ffffff;
}

.stage-phone-island {
  position: absolute;
  top: 0.625rem;
  left: 50%;
  width: 5.25rem;
  height: 1.375rem;
  border-radius: 9999px;
  background: var(--color-ink-950);
  transform: translateX(-50%);
}

/* A Formy public form, at phone scale. */
.pf {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 3.25rem 1.125rem 1.25rem;
}

.pf-title {
  padding-bottom: 0.25rem;
  font-size: var(--text-md);
  font-weight: 700;
  line-height: 1.3;
  color: var(--color-ink-950);
}

.pf-field {
  display: flex;
  flex-direction: column;
  gap: 0.3125rem;
}

.pf-label {
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1rem;
  color: var(--color-ink-800);
}

.pf-required {
  margin-inline-start: 0.125rem;
  color: var(--color-red-600);
}

.pf-input {
  display: flex;
  height: 2.25rem;
  align-items: center;
  padding-inline: 0.625rem;
  border: 1px solid var(--color-ink-200);
  border-radius: 0.5rem;
  background: #ffffff;
}

.pf-value {
  display: block;
  width: 100%;
  overflow: hidden;
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-900);
  text-overflow: clip;
  white-space: nowrap;
}

.pf-value[data-ltr] {
  text-align: right;
}

.pf-pad {
  position: relative;
  display: flex;
  height: 5.5rem;
  align-items: center;
  justify-content: center;
  border: 1px dashed var(--color-ink-300);
  border-radius: 0.5rem;
  background: var(--color-ink-50);
}

.pf-pad-hint {
  position: absolute;
  font-size: var(--text-xs);
  color: var(--color-ink-500);
  opacity: 0;
}

.pf-ink {
  width: 86%;
  height: 80%;
  overflow: visible;
}

.pf-ink path,
.stage-pdf-ink path {
  fill: none;
  stroke: var(--color-ink-900);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.pf-ink path {
  stroke-dasharray: 1;
  stroke-dashoffset: 0;
}

.pf-submit {
  position: relative;
  display: flex;
  height: 2.5rem;
  align-items: center;
  justify-content: center;
  margin-top: 0.25rem;
  overflow: hidden;
  border-radius: 0.5rem;
  background: var(--stage-done);
  color: #ffffff;
  font-size: var(--text-sm);
  font-weight: 600;
}

.pf-submit-idle,
.pf-submit-done {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  white-space: nowrap;
}

.pf-submit-idle {
  opacity: 0;
}

/* ── Signed PDF ────────────────────────────────────────────────────────── */
.stage-pdf {
  position: absolute;
  z-index: 1;
  top: 16.5rem;
  right: calc(100% + 0.75rem);
  display: flex;
  width: 13.5rem;
  flex-direction: column;
  gap: 0.625rem;
  padding: 1rem 1rem 0.875rem;
  border: 1px solid var(--color-ink-100);
  border-radius: 0.875rem;
  background: #ffffff;
  box-shadow: 0 30px 50px -28px rgb(22 32 68 / 0.45), 0 8px 18px -10px rgb(22 32 68 / 0.18);
  transform: rotate(-4deg);
  transform-origin: 50% 50%;
}

.stage-pdf-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.stage-pdf-badge {
  padding: 0.0625rem 0.375rem;
  border-radius: 0.25rem;
  background: var(--color-ink-950);
  color: #ffffff;
  font-size: var(--text-xs);
  font-weight: 700;
  line-height: 1rem;
}

.stage-pdf-title {
  overflow: hidden;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-ink-950);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stage-pdf-rows {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin: 0;
}

.stage-pdf-row dt {
  font-size: var(--text-xs);
  line-height: 1rem;
  color: var(--color-ink-500);
}

.stage-pdf-row dd {
  margin: 0;
  overflow: hidden;
  font-size: var(--text-sm);
  font-weight: 500;
  line-height: 1.125rem;
  color: var(--color-ink-900);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stage-pdf-row dd[dir="ltr"] {
  text-align: right;
}

.stage-pdf-sign {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.125rem;
  padding-top: 0.25rem;
  border-top: 1px dashed var(--color-ink-200);
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.stage-pdf-ink {
  width: 7.5rem;
  height: 2.75rem;
}

.stage-pdf-ink path {
  stroke-width: 3;
}

.stage-pdf-foot {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

/* Formy's own asterisk, struck as a round seal. */
.stage-pdf-seal {
  display: flex;
  width: 2.25rem;
  height: 2.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border: 1.5px solid var(--color-brand-500);
  border-radius: 9999px;
  background: var(--color-brand-50);
  box-shadow: 0 0 0 3px var(--color-brand-50), 0 0 0 4px var(--color-brand-200);
  transform: rotate(-12deg);
}

.stage-pdf-seal-label {
  font-size: var(--text-xs);
  font-weight: 600;
  line-height: 1rem;
  color: var(--color-brand-700);
}

.stage-caption {
  position: absolute;
  inset-inline: 0;
  bottom: 1.5rem;
  text-align: center;
  font-size: var(--text-xs);
  line-height: 1rem;
  color: var(--color-ink-600);
}

/* ── Notification ──────────────────────────────────────────────────────── */
.stage-notice {
  position: absolute;
  z-index: 3;
  top: 3.25rem;
  right: calc(100% - 1rem);
  display: flex;
  width: 16rem;
  align-items: flex-start;
  gap: 0.625rem;
  padding: 0.75rem 0.875rem;
  border: 1px solid rgb(255 255 255 / 0.7);
  border-radius: 1rem;
  background: rgb(255 255 255 / 0.94);
  box-shadow: 0 24px 40px -24px rgb(22 32 68 / 0.5), 0 6px 14px -8px rgb(22 32 68 / 0.16);
  backdrop-filter: blur(12px) saturate(1.4);
}

.stage-notice-mark {
  display: flex;
  width: 2.25rem;
  height: 2.25rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: 0.75rem;
  background: #ffffff;
  box-shadow: 0 0 0 1px var(--color-ink-100) inset;
}

.stage-notice-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.0625rem;
}

.stage-notice-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: var(--text-xs);
  color: var(--color-ink-500);
}

.stage-notice-app {
  font-weight: 600;
  color: var(--color-ink-700);
}

.stage-notice-title {
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.25rem;
  color: var(--color-ink-950);
}

.stage-notice-body {
  overflow: hidden;
  font-size: var(--text-xs);
  line-height: 1.125rem;
  color: var(--color-ink-600);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── Opening frame, then the timeline ──────────────────────────────────── */
/*
 * Everything above is the final frame: what reduced motion, a stage told not
 * to play, and the end of the timeline all show. With motion allowed the
 * opening frame (an empty form waiting to be filled) replaces it until
 * `data-play` runs the timeline back to it, once.
 */
@media (prefers-reduced-motion: no-preference) {
  .auth-stage:not([data-final]) .pf-value[dir="rtl"] { clip-path: inset(0 0 0 100%); }
  .auth-stage:not([data-final]) .pf-value[dir="ltr"] { clip-path: inset(0 100% 0 0); }
  .auth-stage:not([data-final]) .pf-ink path { stroke-dashoffset: 1; }
  .auth-stage:not([data-final]) .pf-pad-hint { opacity: 1; }
  .auth-stage:not([data-final]) .pf-submit { background: var(--stage-brand); }
  .auth-stage:not([data-final]) .pf-submit-idle { opacity: 1; }
  .auth-stage:not([data-final]) .pf-submit-done { opacity: 0; transform: translateY(0.5rem); }
  .auth-stage:not([data-final]) .stage-pdf { opacity: 0; transform: translate(9rem, 1.5rem) rotate(0deg) scale(0.94); }
  .auth-stage:not([data-final]) .stage-notice { opacity: 0; transform: translateY(-1rem) scale(0.97); }

  /* 0 to 2.4s: three fields, each focused while it is typed. */
  .auth-stage[data-play] .pf-field:not(.pf-field--sign) .pf-input {
    animation: stage-focus 820ms ease-in-out calc(var(--i) * 800ms) both;
  }
  .auth-stage[data-play] .pf-value[dir="rtl"] {
    animation: stage-type-rtl 620ms steps(var(--chars), end) calc(var(--i) * 800ms + 140ms) both;
  }
  .auth-stage[data-play] .pf-value[dir="ltr"] {
    animation: stage-type-ltr 620ms steps(var(--chars), end) calc(var(--i) * 800ms + 140ms) both;
  }

  /* 2.5 to 3.6s: the signature draws itself. */
  .auth-stage[data-play] .pf-pad { animation: stage-pad 1200ms ease-in-out 2450ms both; }
  .auth-stage[data-play] .pf-pad-hint { animation: stage-hint-out 180ms ease-out 2500ms both; }
  .auth-stage[data-play] .pf-ink path { animation: stage-sign 1050ms cubic-bezier(0.45, 0.05, 0.4, 1) 2560ms both; }

  /* 3.8 to 4.2s: submit, and the button becomes the receipt. */
  .auth-stage[data-play] .pf-submit {
    animation:
      stage-press 260ms ease-out 3780ms both,
      stage-done 260ms ease-out 3960ms both;
  }
  .auth-stage[data-play] .pf-submit-idle { animation: stage-swap-out 200ms ease-in 3960ms both; }
  .auth-stage[data-play] .pf-submit-done { animation: stage-swap-in 320ms var(--stage-ease) 4060ms both; }

  /* 4.2 to 5.4s: the signed PDF slides out, the response lands. */
  .auth-stage[data-play] .stage-pdf { animation: stage-pdf-in 760ms var(--stage-ease) 4200ms both; }
  .auth-stage[data-play] .stage-notice { animation: stage-notice-in 620ms var(--stage-ease) 4760ms both; }

  .auth-stage[data-paused] *,
  .auth-stage[data-paused] *::before,
  .auth-stage[data-paused] *::after {
    animation-play-state: paused !important;
  }
}

@keyframes stage-focus {
  0%, 100% { border-color: var(--color-ink-200); box-shadow: none; }
  10%, 88% { border-color: var(--stage-brand); box-shadow: 0 0 0 3px color-mix(in srgb, var(--stage-brand) 18%, transparent); }
}

@keyframes stage-type-rtl {
  from { clip-path: inset(0 0 0 100%); }
  to { clip-path: inset(0 0 0 0); }
}

@keyframes stage-type-ltr {
  from { clip-path: inset(0 100% 0 0); }
  to { clip-path: inset(0 0 0 0); }
}

@keyframes stage-pad {
  0%, 100% { border-color: var(--color-ink-300); }
  12%, 85% { border-color: var(--stage-brand); }
}

@keyframes stage-hint-out {
  to { opacity: 0; }
}

@keyframes stage-sign {
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
}

@keyframes stage-press {
  0%, 100% { transform: scale(1); }
  45% { transform: scale(0.96); }
}

@keyframes stage-done {
  from { background-color: var(--stage-brand); }
  to { background-color: var(--stage-done); }
}

@keyframes stage-swap-out {
  to { opacity: 0; transform: translateY(-0.5rem); }
}

@keyframes stage-swap-in {
  from { opacity: 0; transform: translateY(0.5rem); }
  to { opacity: 1; transform: none; }
}

@keyframes stage-pdf-in {
  from { opacity: 0; transform: translate(9rem, 1.5rem) rotate(0deg) scale(0.94); }
  to { opacity: 1; transform: rotate(-4deg); }
}

@keyframes stage-notice-in {
  from { opacity: 0; transform: translateY(-1rem) scale(0.97); }
  to { opacity: 1; transform: none; }
}

/* Narrow and short desktop windows keep the whole scene in view. */
@media (max-width: 1279px) {
  .stage-scene { --stage-x: 6.25rem; --stage-scale: 0.88; }
}

@media (max-height: 760px) {
  .stage-scene { --stage-scale: 0.84; }
}

@media (max-height: 640px) {
  .stage-scene { --stage-scale: 0.72; }
}

@media (prefers-reduced-transparency: reduce) {
  .stage-notice {
    background: #ffffff;
    backdrop-filter: none;
  }
}
</style>
