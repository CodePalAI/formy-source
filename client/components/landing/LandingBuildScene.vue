<template>
  <!--
    LandingBuildScene — Pinned Scene A: "Build in 60 Seconds".
    A scroll-pinned narrative that walks through four real editor states:
    drag a field → mark required → add conditional logic → submit.
    Left rail tracks copy per phase; right rail shows a real-looking editor.
    When motion is disabled the four phases are presented sequentially as
    a normal grid (no spacers, no jumps).
  -->
  <section
    ref="root"
    class="lbs relative border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-20 lg:px-10 lg:py-28"
    aria-labelledby="lbs-heading"
  >
    <div class="mx-auto max-w-7xl">
      <div class="max-w-2xl">
        <h2 id="lbs-heading" class="text-balance text-2xl md:text-4xl font-bold text-ink-900">
          נסו את עורך הטפסים שלנו
        </h2>
        <p class="mt-4 text-pretty text-base md:text-lg text-ink-600 leading-relaxed">
          רואים את הטופס מתעדכן בזמן שבונים, מוסיפים חתימה, מקבלים PDF מכל מילוי, ומציגים שאלות לפי מה שענו קודם.
        </p>
      </div>

      <div ref="runway" class="lbs-runway relative mt-10 sm:mt-16">
        <div ref="stage" class="lbs-stage lg:sticky lg:top-24 grid lg:grid-cols-12 gap-8 lg:gap-10">
          <!-- Left rail: phase narration -->
          <div class="lg:col-span-5 lbs-rail">
            <ol class="space-y-7">
              <li
                v-for="(phase, idx) in phases"
                :key="phase.key"
                :data-phase-idx="idx"
                class="lbs-phase relative ps-7"
                :class="{ 'is-active': activeIdx === idx }"
              >
                <span class="lbs-phase-dot" aria-hidden="true" />
                <h3 class="text-xl font-semibold text-ink-900">
                  <span class="tabular-nums text-brand-600" aria-hidden="true">{{ idx + 1 }}.</span>
                  {{ phase.title }}
                </h3>
                <p class="mt-2 text-base text-ink-600 leading-relaxed">
                  {{ phase.desc }}
                </p>
              </li>
            </ol>
          </div>

          <!-- Right rail: editor canvas -->
          <div class="lg:col-span-7 min-w-0">
          <div ref="canvas" class="lbs-canvas relative rounded-2xl border border-ink-100 bg-white shadow-lg overflow-hidden">
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3 sm:px-5">
              <div class="flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-ink-200" />
                <span class="h-2.5 w-2.5 rounded-full bg-ink-200" />
                <span class="h-2.5 w-2.5 rounded-full bg-ink-200" />
              </div>
              <span class="text-xs font-medium text-ink-500">עורך · טופס יצירת קשר</span>
              <span class="lbs-status text-[11px] font-medium text-brand-600">
                {{ phases[activeIdx]?.indicator }}
              </span>
            </div>

            <p data-testid="landing-build-illustration-label" class="px-4 py-3 text-xs leading-5 text-ink-600 sm:px-5">
              המחשת העורך עם נתונים בדויים. ההמחשה אינה שולחת תגובה; ליצירת טופס משתמשים בקישור שמתחתיה.
            </p>

            <div class="lbs-editor-grid grid grid-cols-1 md:grid-cols-12 md:min-h-[340px]">
              <!-- Field palette -->
              <div class="lbs-palette-panel border-b border-ink-100 bg-surface-muted p-3 md:col-span-3 md:border-b-0 md:border-e">
                <p id="lbs-palette-label" class="text-[10px] font-semibold text-ink-500 mb-2">שדות</p>
                <ul
                  class="lbs-palette-list flex gap-2 overflow-x-auto md:block md:space-y-1.5 md:overflow-visible"
                  tabindex="0"
                  aria-labelledby="lbs-palette-label"
                >
                  <li
                    v-for="palette in paletteFields"
                    :key="palette.key"
                    class="lbs-palette-item flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-ink-100 bg-white px-2.5 py-1.5 text-[12px] text-ink-700 md:whitespace-normal"
                    :class="{
                      'is-picked': palette.key === 'email' && activeIdx === 0,
                      'is-active': palette.key === 'email' && activeIdx >= 1,
                    }"
                  >
                    <LandingIcon :name="palette.icon" class="h-3.5 w-3.5 shrink-0 text-brand-600" />
                    {{ palette.label }}
                  </li>
                </ul>
              </div>

              <!-- Form canvas -->
              <div class="bg-white p-4 md:col-span-6 md:p-5">
                <div class="lbs-form-preview relative mx-auto max-w-xs space-y-2.5 rounded-xl border border-ink-100 bg-white p-3.5 shadow-sm">
                  <div class="border-b border-ink-100 pb-2.5">
                    <p class="text-[11px] font-semibold text-brand-600">טופס יצירת קשר</p>
                    <h4 class="mt-1 text-base font-bold text-ink-900">פרטי פניה</h4>
                  </div>

                  <div
                    class="lbs-form-row lbs-field-email rounded-lg border bg-white px-3 py-2 text-sm transition-all"
                    :class="activeIdx >= 1 ? 'is-required border-brand-500 ring-2 ring-brand-100 text-ink-800' : 'border-ink-200 text-ink-700'"
                  >
                    <label class="mb-1 flex items-center justify-between text-[11px] font-semibold text-ink-600">
                      <span>אימייל</span>
                      <span
                        v-if="activeIdx >= 1"
                        class="rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700"
                      >חובה</span>
                    </label>
                    <div class="rounded-md bg-ink-50 px-2.5 py-1.5 text-[13px] text-ink-800">roni@example.test</div>
                  </div>

                  <div class="lbs-form-row rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700">
                    <label class="mb-1 block text-[11px] font-semibold text-ink-600">סוג פניה</label>
                    <div class="flex items-center justify-between rounded-md bg-ink-50 px-2.5 py-1.5 text-[13px] text-ink-800">
                      <span>מכירות</span>
                      <LandingIcon name="chevron" class="h-3 w-3 text-ink-400" stroke-width="2.2" />
                    </div>
                  </div>

                  <div class="lbs-slot lbs-slot-budget" :class="{ 'is-open': activeIdx >= 2 }">
                    <div
                      class="lbs-slot-content rounded-lg border border-accent-200 bg-accent-50/60 px-3 py-2.5 text-sm text-accent-800"
                      :class="{ 'is-visible': activeIdx >= 2 }"
                    >
                      <label class="mb-1 flex items-center justify-between text-[11px] font-semibold text-accent-700">
                        <span>תקציב משוער</span>
                        <span class="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px]">תנאי</span>
                      </label>
                      <div class="rounded-md bg-white/80 px-2.5 py-1.5 text-[13px] text-ink-800">₪10,000-25,000</div>
                    </div>
                  </div>

                  <div class="lbs-submit-slot" :class="{ 'is-open': activeIdx >= 3 }">
                    <button
                      type="button"
                      class="lbs-submit-button inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-gradient-strong px-4 py-3 text-sm font-semibold text-white shadow-glow-brand"
                      :class="{ 'is-visible': activeIdx >= 3 }"
                    >
                      <span>שליחה</span>
                      <svg viewBox="0 0 16 16" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M13 8H3" />
                        <path d="M7 4l-4 4 4 4" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>

              <!-- Inspector -->
              <div class="lbs-inspector-panel border-t border-ink-100 bg-surface-muted p-3 md:col-span-3 md:border-s md:border-t-0">
                <p class="text-[10px] font-semibold text-ink-500 mb-2">הגדרות</p>
                <div class="lbs-inspector-list grid grid-cols-3 gap-2 text-[11px] text-ink-600 md:block md:space-y-2">
                  <div class="flex items-center justify-between rounded-md bg-white px-2 py-1.5 border border-ink-100">
                    <span>חובה</span>
                    <span
                      class="h-3 w-6 rounded-full transition-colors"
                      :class="activeIdx >= 1 ? 'bg-brand-500' : 'bg-ink-200'"
                    >
                      <span
                        class="block h-3 w-3 rounded-full bg-white shadow transition-transform"
                        :class="activeIdx >= 1 ? 'translate-x-3 rtl:-translate-x-3' : ''"
                      />
                    </span>
                  </div>
                  <div class="flex items-center justify-between rounded-md bg-white px-2 py-1.5 border border-ink-100">
                    <span>לוגיקה</span>
                    <span
                      class="h-3 w-6 rounded-full transition-colors"
                      :class="activeIdx >= 2 ? 'bg-accent-500' : 'bg-ink-200'"
                    >
                      <span
                        class="block h-3 w-3 rounded-full bg-white shadow transition-transform"
                        :class="activeIdx >= 2 ? 'translate-x-3 rtl:-translate-x-3' : ''"
                      />
                    </span>
                  </div>
                  <div class="flex items-center justify-between rounded-md bg-white px-2 py-1.5 border border-ink-100">
                    <span>שליחה</span>
                    <span
                      class="h-3 w-6 rounded-full transition-colors"
                      :class="activeIdx >= 3 ? 'bg-brand-500' : 'bg-ink-200'"
                    >
                      <span
                        class="block h-3 w-3 rounded-full bg-white shadow transition-transform"
                        :class="activeIdx >= 3 ? 'translate-x-3 rtl:-translate-x-3' : ''"
                      />
                    </span>
                  </div>
                </div>

                <div class="lbs-progress-card mt-4 rounded-md bg-white border border-ink-100 p-2.5 text-[11px] text-ink-600">
                  <p class="font-semibold text-ink-700">קצב</p>
                  <div class="mt-1.5 grid grid-cols-4 gap-1">
                    <span
                      v-for="i in 4"
                      :key="i"
                      class="h-1.5 rounded-full"
                      :class="activeIdx + 1 >= i ? 'bg-brand-gradient' : 'bg-ink-100'"
                    />
                  </div>
                </div>

                <div
                  class="lbs-complete mt-4 rounded-lg border border-brand-100 bg-white p-3"
                  :class="{ 'is-visible': activeIdx >= 3 }"
                >
                  <div class="flex items-center gap-2">
                    <span class="lbs-complete-check inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-gradient-strong text-white"><LandingIcon name="check" class="h-3.5 w-3.5" stroke-width="2.6" /></span>
                    <div class="min-w-0">
                      <p class="text-[12px] font-semibold text-ink-800">הטופס מוכן</p>
                      <p class="mt-0.5 text-[11px] text-ink-500">השלב הבא: שיתוף, PDF או QR</p>
                    </div>
                  </div>
                  <div class="mt-2.5 grid grid-cols-3 gap-1.5 text-center text-[10px] font-semibold text-brand-700">
                    <span class="lbs-next-step rounded-full bg-brand-50 px-1.5 py-1">קישור</span>
                    <span class="lbs-next-step rounded-full bg-brand-50 px-1.5 py-1">PDF</span>
                    <span class="lbs-next-step rounded-full bg-brand-50 px-1.5 py-1">QR</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </div>

          <div class="lg:col-span-12 flex justify-center lg:justify-end">
            <LandingSceneCta
              :to="ctaWithRef('home_build_cta')"
              :label="primaryCta.label"
            />
          </div>
        </div>
        <!-- Scroll spacers drive activeIdx while the stage stays pinned. -->
        <div
          v-for="(phase, idx) in phases"
          :key="`spacer-${phase.key}`"
          :ref="(el) => { if (el) phaseRefs[idx] = el }"
          class="lbs-spacer pointer-events-none hidden lg:block"
          aria-hidden="true"
        />
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import LandingSceneCta from '~/components/landing/LandingSceneCta.vue'
import { useLandingMotion } from '~/composables/useLandingMotion'
import { useRenderDiagnostics } from '~/composables/useRenderDiagnostics'
import { useHomePerfDebugFlag } from '~/composables/useHomePerfDebugFlag'

const props = defineProps({
  phases: { type: Array, required: true },
  primaryCta: { type: Object, required: true },
  ctaWithRef: { type: Function, required: true },
})

void props

const root = ref(null)
const stage = ref(null)
const canvas = ref(null)
const phaseRefs = ref([])
const activeIdx = ref(0)
const homePerfDebug = useHomePerfDebugFlag()
useRenderDiagnostics('LandingBuildScene', {
  enabled: () => homePerfDebug.value,
  maxLogs: 80,
})

const paletteFields = [
  { key: 'text', icon: 'text', label: 'טקסט' },
  { key: 'email', icon: 'at', label: 'אימייל' },
  { key: 'phone', icon: 'phone', label: 'טלפון' },
  { key: 'select', icon: 'select', label: 'בחירה' },
  { key: 'date', icon: 'clock', label: 'תאריך' },
  { key: 'sign', icon: 'pen', label: 'חתימה' },
]

const motion = useLandingMotion()
motion.register((ctx) => {
  if (!root.value || !ctx.ScrollTrigger) return

  // Sticky-canvas pattern: each rail item flips activeIdx as it crosses the
  // viewport mid-line. Avoids GSAP pin spacers (and the dead-gap they leave
  // behind), keeps the next section from bleeding through, and degrades to
  // a normal stacked scroll on small viewports.
  phaseRefs.value.forEach((el, idx) => {
    if (!el) return
    ctx.scrollTrigger({
      trigger: el,
      start: 'top 60%',
      end: 'bottom 40%',
      onEnter: () => { activeIdx.value = idx },
      onEnterBack: () => { activeIdx.value = idx },
    })
  })

  ctx.from(canvas.value, {
    y: 30,
    opacity: 0,
    duration: 0.8,
    ease: 'power3.out',
    scrollTrigger: {
      trigger: stage.value,
      start: 'top 70%',
    },
  })
})

defineExpose({ root })
</script>

<style scoped>
.lbs-spacer {
  /* One viewport per phase of scroll runway. The first phase is "free"
     because the stage enters at top:24, so we offset the first trigger
     accordingly via top: 25vh in the trigger config. */
  height: 85vh;
}

.lbs-phase {
  border-inline-start: 2px solid var(--color-ink-100);
  padding-inline-start: 1.5rem;
  position: relative;
  /* Do not lower: the inactive text still has to clear WCAG AA (4.5:1), and
     below ~0.8 the brand-600 step number and ink-600 body drop under it. The
     active step is signalled by the dot colour and ring, not by this dim. */
  opacity: 0.85;
  transition: opacity var(--dur) var(--ease-out);
}
.lbs-phase.is-active {
  opacity: 1;
}
.lbs-phase-dot {
  position: absolute;
  inset-inline-start: -7px;
  top: 0.45rem;
  width: 12px;
  height: 12px;
  border-radius: var(--radius-full);
  background: var(--color-ink-200);
  border: 2px solid #fff;
  box-shadow: 0 0 0 2px var(--color-ink-100);
  transition: background var(--dur) var(--ease-out), box-shadow var(--dur) var(--ease-out);
}
.lbs-phase.is-active .lbs-phase-dot {
  background: var(--color-brand-500);
  box-shadow: 0 0 0 4px var(--color-brand-100);
}

.lbs-palette-item {
  transition: transform var(--dur) var(--ease-out), border-color var(--dur) var(--ease-out), background var(--dur) var(--ease-out), color var(--dur) var(--ease-out), box-shadow var(--dur) var(--ease-out);
}

.lbs-palette-list {
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
}

.lbs-palette-list::-webkit-scrollbar {
  display: none;
}

.lbs-inspector-list > div {
  min-width: 0;
}

.lbs-palette-item.is-picked,
.lbs-palette-item.is-active {
  border-color: var(--color-brand-200);
  background: var(--color-brand-50);
  color: var(--color-brand-700);
  box-shadow: 0 8px 18px rgba(16, 185, 129, 0.1);
}

.lbs-palette-item.is-picked {
  box-shadow: 0 6px 14px rgba(16, 185, 129, 0.08);
}

.lbs-form-preview {
  min-height: 0;
  width: 100%;
}

.lbs-form-row {
  transition: transform var(--dur) var(--ease-out), border-color var(--dur) var(--ease-out), box-shadow var(--dur) var(--ease-out);
}

.lbs-field-email.is-required {
  animation: lbs-field-focus 0.72s var(--ease-out) both;
}

.lbs-slot {
  position: relative;
}

/* Both slots keep their final height from the first frame, so a phase
 * change fades content into reserved space instead of pushing the inspector
 * and the CTA below it down — on a phone the stage is not sticky, and that
 * push was the page's largest layout shift. Until it fills, a slot reads as
 * an editor drop zone: a dashed edge, which marks content not yet placed. */
.lbs-slot-budget,
.lbs-submit-slot {
  position: relative;
  overflow: hidden;
  border-radius: 0.5rem;
}

.lbs-slot-budget {
  height: 78px;
}

.lbs-submit-slot {
  height: 44px;
  border-radius: 0.75rem;
}

.lbs-slot-budget::before,
.lbs-submit-slot::before {
  content: '';
  position: absolute;
  inset: 0;
  border: 1px dashed var(--color-ink-200);
  border-radius: inherit;
  pointer-events: none;
  transition: opacity var(--dur) var(--ease-out);
}

.lbs-slot-budget.is-open::before,
.lbs-submit-slot.is-open::before {
  opacity: 0;
}

.lbs-slot-content {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out);
  will-change: opacity, transform;
}

.lbs-slot-content.is-visible {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
  animation: lbs-row-reveal 0.72s var(--ease-out) both;
}

.lbs-submit-button {
  position: relative;
  overflow: hidden;
  opacity: 0;
  transform: translateY(10px) scale(0.98);
  pointer-events: none;
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out), box-shadow var(--dur) var(--ease-out);
}

.lbs-submit-button::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(110deg, transparent 0%, rgba(255, 255, 255, 0.28) 44%, transparent 72%);
  transform: translateX(110%);
}

.lbs-submit-button.is-visible {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
  animation: lbs-submit-pop 0.72s var(--ease-out) both;
}

.lbs-submit-button.is-visible::after {
  animation: lbs-submit-sheen 1.3s 0.2s var(--ease-out) both;
}

.lbs-complete {
  opacity: 0;
  transform: translateY(10px);
  pointer-events: none;
  transition: opacity var(--dur) var(--ease-out), transform var(--dur) var(--ease-out), border-color var(--dur) var(--ease-out), box-shadow var(--dur) var(--ease-out);
}

.lbs-complete.is-visible {
  opacity: 1;
  transform: translateY(0);
  pointer-events: auto;
  border-color: var(--color-brand-200);
  box-shadow: 0 12px 30px rgba(16, 185, 129, 0.1);
}

.lbs-complete-check {
  opacity: 0;
  transform: scale(0.74);
}

.lbs-complete.is-visible .lbs-complete-check {
  animation: lbs-complete-check 1.1s var(--ease-out) both;
}

.lbs-next-step {
  opacity: 0;
  transform: translateY(6px);
}

.lbs-complete.is-visible .lbs-next-step {
  animation: lbs-next-step 0.46s var(--ease-out) both;
}

.lbs-complete.is-visible .lbs-next-step:nth-child(2) {
  animation-delay: 0.08s;
}

.lbs-complete.is-visible .lbs-next-step:nth-child(3) {
  animation-delay: 0.16s;
}

@keyframes lbs-field-focus {
  0% { transform: scale(1); }
  45% { transform: scale(1.018); }
  100% { transform: scale(1); }
}

@keyframes lbs-row-reveal {
  0% { opacity: 0; transform: translateY(12px) scale(0.98); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes lbs-submit-pop {
  0% { opacity: 0; transform: translateY(12px) scale(0.96); }
  65% { opacity: 1; transform: translateY(0) scale(1.025); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}

@keyframes lbs-submit-sheen {
  0% { transform: translateX(110%); }
  100% { transform: translateX(-110%); }
}

@keyframes lbs-complete-check {
  0% { transform: scale(0.74); opacity: 0; }
  55% { transform: scale(1.1); opacity: 1; }
  100% { transform: scale(1); opacity: 1; }
}

@keyframes lbs-next-step {
  0% { opacity: 0; transform: translateY(6px); }
  100% { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .lbs-palette-item.is-picked,
  .lbs-field-email.is-required,
  .lbs-slot-content.is-visible,
  .lbs-submit-button.is-visible,
  .lbs-submit-button.is-visible::after,
  .lbs-complete.is-visible .lbs-complete-check,
  .lbs-complete.is-visible .lbs-next-step {
    animation: none;
  }

  .lbs-slot-content {
    transition: none;
    transform: none;
  }

  .lbs-slot-budget,
  .lbs-submit-slot {
    transition: none;
  }

  .lbs-submit-button,
  .lbs-complete {
    transition: none;
  }
}

@media (max-width: 639px) {
  .lbs-form-preview {
    max-width: none;
  }

  .lbs-slot-budget {
    height: 72px;
  }

  .lbs-submit-slot {
    height: 42px;
  }

  .lbs-progress-card,
  .lbs-complete {
    display: none;
  }
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lbs {
    padding-top: 4.5rem;
    padding-bottom: 4.5rem;
  }

  .lbs h2 {
    font-size: 2rem;
  }

  .lbs h2 + p {
    margin-top: 0.75rem;
    font-size: 0.95rem;
    line-height: 1.55;
  }

  .lbs-runway {
    margin-top: 2.25rem;
  }

  .lbs-stage {
    top: 4.5rem;
    gap: 1.75rem;
    align-items: start;
  }

  .lbs-spacer {
    height: 58vh;
  }

  .lbs-rail ol > :not([hidden]) ~ :not([hidden]) {
    margin-top: 1rem;
  }

  /* On a short screen only the active step keeps its description. The
   * collapse runs on grid rows (0fr to 1fr) so it eases open, where the old
   * max-height: none could only snap; the description's top gap is padding,
   * clipped with the row, so a closed step leaves no stray margin. */
  .lbs-phase {
    display: grid;
    grid-template-rows: auto 1fr;
    padding-inline-start: 1rem;
    transition: opacity var(--dur) var(--ease-out), grid-template-rows var(--dur) var(--ease-out);
  }

  .lbs-phase:not(.is-active) {
    grid-template-rows: auto 0fr;
  }

  .lbs-phase h3 {
    margin-top: 0.35rem;
    font-size: 1.05rem;
  }

  .lbs-phase p:last-child {
    min-height: 0;
    margin-top: 0;
    padding-top: 0.35rem;
    overflow: hidden;
    font-size: 0.875rem;
    line-height: 1.45;
    transition: opacity var(--dur) var(--ease-out);
  }

  .lbs-phase:not(.is-active) p:last-child {
    opacity: 0;
  }

  .lbs-canvas {
    border-radius: 1rem;
  }

  .lbs-canvas > .flex {
    padding: 0.65rem 1rem;
  }

  .lbs-canvas > .grid {
    min-height: 275px;
  }

  .lbs-canvas .lbs-palette-panel,
  .lbs-canvas .lbs-inspector-panel {
    padding: 0.65rem;
  }

  .lbs-canvas .col-span-6 {
    padding: 1rem;
  }

  .lbs-form-preview {
    max-width: 18rem;
    padding: 0.75rem;
  }

  .lbs-form-row {
    padding: 0.45rem 0.65rem;
  }

  .lbs-slot-budget {
    height: 65px;
  }

  .lbs-submit-slot {
    height: 38px;
  }

  .lbs-submit-button {
    border-radius: 0.75rem;
    padding-top: 0.55rem;
    padding-bottom: 0.55rem;
  }

  .lbs-progress-card,
  .lbs-complete {
    display: none;
  }
}

@media (min-width: 1024px) and (max-height: 740px) {
  .lbs {
    padding-top: 3.5rem;
    padding-bottom: 3.75rem;
  }

  .lbs-spacer {
    height: 48vh;
  }

  .lbs-phase p:last-child {
    display: none;
  }

  .lbs-canvas > .grid {
    min-height: 245px;
  }

  .lbs-palette-item:nth-child(n + 5) {
    display: none;
  }
}
</style>
