<template>
  <!--
    LandingHero — V2.1 cinematic hero. Anchored to product reality:
    headline + animated form-field tokens that drift around a real product
    mock (form editor + live preview). No fake metrics, no fake logos.

    Motion is registered via useLandingMotion (GSAP). When reduced motion
    is on, the static composition is already premium and complete.

    `data-lh-armed` gates the FOUC-prevention CSS: while it is present, the
    animated targets stay invisible so the GSAP `.from()` timeline never has
    to snap them back from their final state on mount (which manifests as a
    visible flicker). The attribute is removed synchronously when motion is
    unavailable / reduced, and at the start of the timeline otherwise.
  -->
  <section
    ref="root"
    data-lh-armed
    class="lh relative overflow-hidden px-6 pt-16 pb-24 sm:pt-20 lg:px-10 lg:pt-28 lg:pb-32"
  >
    <div class="relative z-10 mx-auto max-w-7xl grid lg:grid-cols-12 gap-12 lg:gap-16 items-center">
      <div class="min-w-0 lg:col-span-7" data-lh-copy>
        <h1
          class="lh-headline font-bold text-ink-950"
          style="font-size: var(--lh-headline-size, var(--text-display)); line-height: var(--leading-tight); letter-spacing: 0;"
        >
          <span class="lh-line lh-line-1">הופכים כל טופס של העסק</span> <span class="lh-line lh-line-2">לטופס דיגיטלי עם <span class="lh-highlight">חתימה<span class="lh-highlight-line" aria-hidden="true" /></span></span>
        </h1>

        <p class="lh-sub mt-6 max-w-xl text-pretty text-lg text-ink-600 leading-relaxed">
          כותבים במילים איזה טופס צריך, או מעלים צילום של טופס נייר, ו-Formy בונה אותו בשבילכם. שולחים קישור, והלקוח ממלא וחותם מהנייד.
        </p>

        <div class="lh-ctas mt-9 flex flex-wrap items-center gap-3">
          <LandingSceneCta
            :to="ctaWithRef('home_hero_primary')"
            :label="heroCtaLabel || primaryCta.label"
          />
          <a
            href="#start"
            class="lh-secondary-cta inline-flex items-center justify-center gap-2 rounded-full border border-ink-200 bg-white px-7 py-3.5 text-base font-medium text-ink-800 t-fast hover:border-ink-300 hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            בחירת טופס מוכן
          </a>
        </div>

        <!-- Try before signing up: the guest editor opens at once, and the
             account is created only when the visitor publishes. -->
        <p v-if="showGuestTry" class="lh-guest-try">
          <NuxtLink
            :to="guestTryTo"
            class="lh-guest-try-link"
            data-testid="landing-hero-guest-try"
          >
            או נסו לבנות טופס בלי להירשם
          </NuxtLink>
        </p>

        <!--
          The brand line. Carries BOTH writing systems of the brand (Latin
          "Formy" + Hebrew "פורמי") so Google's site-name system and AI answer
          engines bind one entity to both brand queries. It used to sit above
          the headline as an eyebrow; below the CTAs it reads as the quiet
          "who and how much" line and the headline leads. The count is the
          live public catalog's, never a typed number.
        -->
        <p class="lh-brandline" data-testid="landing-hero-brandline">
          <span dir="ltr" class="lh-brandline-name">Formy</span>
          <span>(פורמי)</span>
          <template v-if="templateCountLabel">
            <span class="lh-brandline-sep" aria-hidden="true">·</span>
            <span data-testid="landing-hero-template-count"><span class="tabular-nums">{{ templateCountLabel }}</span> טפסים מוכנים</span>
          </template>
          <template v-if="showFreeNote">
            <span class="lh-brandline-sep" aria-hidden="true">·</span>
            <span>חינם, בלי כרטיס אשראי</span>
          </template>
        </p>

        <!-- Three everyday clusters, each a jump into its column of the
             "which form do you need" grid right below the fold. -->
        <ul
          v-if="clusters.length"
          class="lh-clusters"
          aria-label="טפסים מוכנים לפי תחום"
        >
          <li
            v-for="cluster in clusters"
            :key="cluster.key"
          >
            <a
              :href="`#${cluster.anchor}`"
              class="lh-cluster"
            >
              <span class="lh-cluster-icon" aria-hidden="true">
                <LandingIcon :name="cluster.icon" class="h-[18px] w-[18px]" />
              </span>
              <span class="min-w-0">
                <span class="lh-cluster-title">{{ cluster.title }}</span>
                <span class="lh-cluster-examples">{{ cluster.examples }}</span>
              </span>
            </a>
          </li>
        </ul>

        <!-- How a form reaches people and where answers land. Every item is a
             channel the product ships (see `heroChannels` in useLandingContent). -->
        <div
          v-if="channels"
          class="lh-channels-wrap"
        >
          <div
            v-for="group in channelGroups"
            :key="group.key"
            class="lh-channel-group"
          >
            <p
              :id="`lh-channels-${group.key}`"
              class="lh-channels-label"
            >
              {{ group.label }}
            </p>
            <ul
              class="lh-channels"
              :aria-labelledby="`lh-channels-${group.key}`"
            >
              <li
                v-for="item in group.items"
                :key="item.key"
                class="lh-channel"
              >
                <LandingIcon :name="item.icon" class="h-3.5 w-3.5 shrink-0 text-brand-600" />
                {{ item.label }}
              </li>
            </ul>
          </div>
        </div>
      </div>

      <!-- Hero visual: realistic product mockup -->
      <div class="min-w-0 lg:col-span-5" data-lh-mock>
        <div class="lh-mock relative">
          <div class="absolute -inset-4 -z-10 rounded-3xl bg-brand-gradient opacity-15 blur-2xl" />

          <!-- Editor card: live form-builder demo. A palette of field types
               sits at the top of the card; on each refresh a random subset
               flies down from the palette and assembles itself into a
               working form, closing with a digital signature already
               rendered. -->
          <div
            class="lh-mock-card relative overflow-hidden rounded-2xl border border-ink-100 bg-white p-6 shadow-lg"
          >
            <!-- Soft brand sheen behind the card content (decorative) -->
            <div
              aria-hidden="true"
              class="pointer-events-none absolute -top-20 -end-20 h-48 w-48 rounded-full bg-brand-gradient opacity-[0.07] blur-3xl"
            />

            <div class="relative flex items-center justify-between border-b border-ink-100 pb-4">
              <div class="flex items-center gap-2">
                <span class="h-2.5 w-2.5 rounded-full bg-rose-300/80" />
                <span class="h-2.5 w-2.5 rounded-full bg-amber-300/80" />
                <span class="h-2.5 w-2.5 rounded-full bg-emerald-300/80" />
              </div>
            </div>

            <p data-testid="landing-hero-illustration-label" class="relative mt-3 text-xs leading-5 text-ink-600">
              המחשת ממשק: הנתונים והחתימה בדויים — לא מסמך של לקוח ולא חתימה שהושלמה.
            </p>

            <!-- Field palette: every PDF-friendly input type, with the
                 ones rolled into this load highlighted. -->
            <div
              ref="paletteEl"
              class="lh-palette relative mt-4 flex flex-wrap gap-2 rounded-xl border border-dashed border-ink-200/90 bg-ink-50/45 p-2.5"
              data-lh-palette
            >
              <button
                v-for="chip in palette"
                :key="chip.key"
                :ref="(el) => bindChipRef(chip.key, el)"
                type="button"
                :data-lh-chip="chip.key"
                :disabled="chip.key === 'signature'"
                @click="onPaletteChipSelect(chip.key)"
                :class="[
                  'lh-chip inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-[11px] font-semibold select-none transition',
                  chosenSet.has(chip.key)
                    ? 'border-brand-200 bg-brand-50 text-brand-700 shadow-glow-brand'
                    : 'border-ink-200 bg-white text-ink-600',
                  manualChipKey === chip.key ? 'ring-2 ring-brand-300 ring-offset-1 ring-offset-white' : '',
                  chip.key === 'signature'
                    ? 'cursor-not-allowed opacity-55'
                    : 'cursor-pointer hover:-translate-y-[1px] hover:border-ink-300 active:translate-y-0',
                ]"
              >
                <svg viewBox="0 0 16 16" class="h-3 w-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path :d="iconPath(chip.key)" />
                </svg>
                {{ chip.label }}
              </button>
            </div>

            <!-- Form canvas: chosen fields fly down from the palette and
                 snap into place to assemble a working form. -->
            <div class="relative mt-3.5 space-y-2.5 pointer-events-none" data-lh-canvas aria-hidden="true" role="presentation">
              <div
                v-for="(field, i) in chosen"
                :key="i"
                :data-lh-row="field.key"
                :data-lh-row-index="i"
                class="lh-row"
              >
                <div class="mb-1 flex h-5 items-center justify-between gap-2">
                  <label class="block min-w-0 truncate text-[11px] font-semibold text-ink-700">{{ field.label }}</label>
                </div>

                <!-- Single-line text-style inputs -->
                <div
                  v-if="['text','email','phone','number','date','time'].includes(field.key)"
                  class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-3 text-sm text-ink-800"
                >
                  <div class="flex w-full items-center gap-2">
                    <svg viewBox="0 0 16 16" class="h-3.5 w-3.5 shrink-0 text-ink-400" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path :d="iconPath(field.key)" />
                    </svg>
                    <span class="truncate">{{ field.value }}</span>
                  </div>
                </div>

                <!-- Single-select chips -->
                <div v-else-if="field.key === 'select'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-2.5">
                  <div class="grid w-full grid-cols-3 gap-1.5">
                    <span
                      v-for="(opt, j) in field.options"
                      :key="opt"
                      :class="[
                        'truncate rounded-md border px-2 py-1 text-center text-[11px] leading-none font-medium whitespace-nowrap transition',
                        j === field.selected
                          ? 'border-brand-200 bg-brand-50 text-brand-700'
                          : 'border-ink-200 bg-white text-ink-600',
                      ]"
                    >{{ opt }}</span>
                  </div>
                </div>

                <!-- Radio group -->
                <div v-else-if="field.key === 'radio'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-2.5">
                  <div class="grid w-full grid-cols-3 gap-1.5">
                    <label
                      v-for="(opt, j) in field.options"
                      :key="opt"
                      class="inline-flex min-w-0 items-center gap-1.5 truncate rounded-md px-1.5 py-1 text-[11px] text-ink-700"
                    >
                      <span :class="[
                        'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border',
                        j === field.selected ? 'border-brand-500' : 'border-ink-300',
                      ]">
                        <span v-if="j === field.selected" class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                      </span>
                      <span class="truncate">{{ opt }}</span>
                    </label>
                  </div>
                </div>

                <!-- Multi-select checkbox chips -->
                <div v-else-if="field.key === 'checkbox'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-2.5">
                  <div class="grid w-full grid-cols-3 gap-1.5">
                    <label
                      v-for="(opt, j) in field.options"
                      :key="opt"
                      :class="[
                        'inline-flex min-w-0 items-center gap-1.5 truncate rounded-md border px-2 py-1 text-[11px] leading-none',
                        field.selected.includes(j)
                          ? 'border-brand-200 bg-brand-50 text-brand-700'
                          : 'border-ink-200 bg-white text-ink-600',
                      ]"
                    >
                      <span :class="[
                        'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border',
                        field.selected.includes(j)
                          ? 'border-brand-500 bg-brand-500 text-white'
                          : 'border-ink-300 bg-white',
                      ]">
                        <svg v-if="field.selected.includes(j)" viewBox="0 0 12 12" class="h-2.5 w-2.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M2.5 6.5l2.2 2 4.8-5" />
                        </svg>
                      </span>
                      <span class="truncate">{{ opt }}</span>
                    </label>
                  </div>
                </div>

                <!-- Star rating -->
                <div v-else-if="field.key === 'rating'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-3">
                  <div class="flex w-full items-center justify-between gap-3">
                    <div class="flex items-center gap-0.5">
                      <svg
                        v-for="n in 5"
                        :key="n"
                        viewBox="0 0 16 16"
                        class="h-4 w-4"
                        :class="n <= field.value ? 'text-amber-400' : 'text-ink-200'"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M8 1.7l1.85 4.05 4.4.45-3.3 3 1 4.45L8 11.4l-3.95 2.25 1-4.45-3.3-3 4.4-.45z" />
                      </svg>
                    </div>
                    <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">{{ field.value }}/5</span>
                  </div>
                </div>

                <!-- Toggle / consent -->
                <div v-else-if="field.key === 'toggle'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-3 text-sm text-ink-700">
                  <div class="flex w-full items-center justify-between gap-2">
                    <span class="truncate">אני מסכים/ה לתנאי השירות</span>
                    <span :class="[
                      'relative inline-block h-5 w-9 shrink-0 rounded-full transition-colors',
                      field.value ? 'bg-brand-500' : 'bg-ink-200',
                    ]">
                      <span :class="[
                        'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all',
                        field.value ? 'end-[2px]' : 'start-[2px]',
                      ]" />
                    </span>
                  </div>
                </div>

                <!-- Compact multiline preview -->
                <div v-else-if="field.key === 'textarea'" class="lh-row-body rounded-lg border border-ink-200/90 bg-white/90 px-3 text-sm text-ink-700">
                  <div class="flex w-full items-center gap-2">
                    <svg viewBox="0 0 16 16" class="h-3.5 w-3.5 shrink-0 text-ink-400" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path :d="iconPath(field.key)" />
                    </svg>
                    <span class="truncate">{{ field.value }} · {{ field.value2 }}</span>
                  </div>
                </div>

                <!-- Static digital signature, already drawn -->
                <div
                  v-else-if="field.key === 'signature'"
                  class="lh-row-body lh-sig rounded-lg border border-ink-200/80 bg-white/85 px-3"
                >
                  <!-- webp source first, png fallback for the (vanishingly small)
                       cohort of browsers that don’t support webp. The signature
                       is only ever rendered a few dozen CSS px wide, so we ship
                       responsive 420w/760w variants (~9 KB / ~20 KB webp) and let
                       the browser pick the smallest that covers its DPR instead
                       of downloading the full 1962px master (Lighthouse
                       "improve image delivery"). Explicit width/height are the
                       natural pixel dims of the master (1962×844) so the browser
                       reserves the correct aspect-ratio box before decode —
                       contributes to killing the CLS Lighthouse flagged on the
                       hero. -->
                  <picture>
                    <source
                      type="image/webp"
                      srcset="/img/landing/hero-signature-420.webp 420w, /img/landing/hero-signature-760.webp 760w, /img/landing/hero-signature.webp 1962w"
                      sizes="200px"
                    >
                    <img
                      class="lh-sig-image"
                      src="/img/landing/hero-signature-420.png"
                      srcset="/img/landing/hero-signature-420.png 420w, /img/landing/hero-signature-760.png 760w, /img/landing/hero-signature.png 1962w"
                      sizes="200px"
                      alt=""
                      aria-hidden="true"
                      decoding="async"
                      loading="eager"
                      draggable="false"
                      width="1962"
                      height="844"
                    >
                  </picture>
                </div>
              </div>

            </div>

            <!-- Live demo CTAs. The primary button packages the assembled
                 fields into a draft form structure (stashed in sessionStorage)
                 and routes to the form builder so visitors can pick up where
                 the demo left off; the secondary opens a blank canvas. -->
            <div
              ref="sigSubmit"
              data-lh-row="submit"
              class="lh-mock-submit-row mt-3 grid grid-cols-2 gap-2"
            >
              <NuxtLink
                :to="createFromDemoTo"
                class="lh-mock-submit lh-mock-submit-primary inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-gradient-strong py-2.5 text-sm font-semibold text-white shadow-glow-brand"
                @click="onCreateFromDemo"
              >
                <span class="lh-mock-submit-label">
                  יצירת הטופס הזה
                  <svg viewBox="0 0 16 16" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M13 8H3" />
                    <path d="M7 4l-4 4 4 4" />
                  </svg>
                </span>
              </NuxtLink>
              <NuxtLink
                :to="newBlankFormTo"
                class="lh-mock-submit-secondary inline-flex items-center justify-center rounded-xl border border-ink-200 bg-white py-2.5 text-sm font-semibold text-ink-700 t-fast hover:border-brand-200 hover:bg-brand-50/60 hover:text-ink-900"
              >
                מתחילים מטופס חדש
              </NuxtLink>
            </div>
          </div>

        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import LandingSceneCta from '~/components/landing/LandingSceneCta.vue'
import { useLandingMotion } from '~/composables/useLandingMotion'
import { useRenderDiagnostics } from '~/composables/useRenderDiagnostics'
import { useHomePerfDebugFlag } from '~/composables/useHomePerfDebugFlag'
import { generateUUID } from '~/lib/utils.js'
import { writeStorageItem } from '~/lib/browser/safe-storage'
import { templateCountPhrase } from '~/lib/templates/template-count.js'

const props = defineProps({
  primaryCta: { type: Object, required: true },
  ctaWithRef: { type: Function, required: true },
  /** `{ send, receive }` channel lists from `useLandingContent().heroChannels`. */
  channels: { type: Object, default: null },
  /** The three starter-grid clusters the hero jumps into. */
  clusters: { type: Array, default: () => [] },
  /** The live public template count, or null while it is unknown. */
  templateCount: { type: Number, default: null },
  /** "Free, no credit card": false where the instance has no public sign-up. */
  showFreeNote: { type: Boolean, default: true },
  /** The hero's own call to action, when it says more than the header's. */
  heroCtaLabel: { type: String, default: null },
  /** The "try without signing up" link: false where guests cannot build. */
  showGuestTry: { type: Boolean, default: true },
})

const templateCountLabel = computed(() => templateCountPhrase(props.templateCount))

const channelGroups = computed(() => (props.channels
  ? [
      { key: 'send', label: 'שולחים ללקוח', items: props.channels.send || [] },
      { key: 'receive', label: 'ומקבלים אצלכם', items: props.channels.receive || [] },
    ].filter(group => group.items.length)
  : []))

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const isAuthedActor = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

// Live-demo CTAs. The primary button needs to ferry the visitor's *current*
// composition into the form builder, so we stash a synthesized form structure
// in sessionStorage and let the builder rehydrate it when it sees
// `?from=hero`. Signed-out visitors open the guest editor with the demo right
// away and create the account when they publish; signed-in ones open the real
// builder. (`guest-create` also sends a signed-in visitor on to the real
// builder, query intact, for a cached page that rendered the guest link.)
const HERO_DEMO_STORAGE_KEY = 'formy:hero-demo-form'

const createFromDemoTo = computed(() => {
  if (isAuthedActor.value) {
    return { name: 'forms-create', query: { from: 'hero' } }
  }
  return { name: 'forms-create-guest', query: { from: 'hero', ref: 'home_hero_demo_create' } }
})

const newBlankFormTo = computed(() => {
  if (isAuthedActor.value) {
    return { name: 'forms-create' }
  }
  return { name: 'forms-create-guest', query: { base: 'blank', ref: 'home_hero_demo_blank' } }
})

const guestTryTo = computed(() => (isAuthedActor.value
  ? { name: 'forms-create' }
  : { name: 'forms-create-guest', query: { ref: 'home_hero_guest_try' } }))

const root = ref(null)
const paletteEl = ref(null)
// Plain object (not a ref) — we never need its content to drive Vue
// reactivity, only to look up DOM nodes from the GSAP timeline. Keeping
// it out of the reactivity graph means populating it during the v-for
// render does not trigger re-renders elsewhere.
const chipRefs = Object.create(null)
const bindChipRef = (key, el) => {
  if (el) chipRefs[key] = el
}
const sigSubmit = ref(null)

// ── Field-builder mini-demo. The palette below shows every PDF-friendly
//    input type Formy ships; on each page load we randomise which 3-4 of
//    them get assembled into the canvas, plus a static signature row at
//    the end. Server renders the deterministic head of the pool to keep
//    hydration stable; the client reshuffles inside onMounted while the
//    FOUC guard still hides the rows, so the swap is invisible.
const FIELD_POOL = [
  { key: 'text', label: 'שם מלא', value: 'רוני לוי' },
  { key: 'email', label: 'אימייל', value: 'roni@example.test' },
  { key: 'phone', label: 'טלפון נייד', value: 'מספר לדוגמה' },
  { key: 'date', label: 'תאריך מועדף', value: '15.06.2026' },
  { key: 'time', label: 'שעת פגישה', value: '14:30' },
  { key: 'number', label: 'מספר משתתפים', value: '12' },
  { key: 'select', label: 'סוג פניה', options: ['מכירות', 'תמיכה', 'אחר'], selected: 0 },
  { key: 'radio', label: 'אופן יצירת קשר', options: ['טלפון', 'אימייל', 'וואטסאפ'], selected: 1 },
  { key: 'checkbox', label: 'שירותים מבוקשים', options: ['ייעוץ', 'הקמה', 'תמיכה'], selected: [0, 2] },
  { key: 'rating', label: 'דירוג השירות', value: 5 },
  { key: 'toggle', label: 'הסכמה לתנאים', value: true },
  { key: 'textarea', label: 'הערות נוספות', value: 'נשמח שתחזרו אלינו לתאום פגישה.', value2: 'ניתן לפנות גם באימייל.' },
]
const SIGNATURE_FIELD = { key: 'signature', label: 'חתימה דיגיטלית' }

const ICON_PATHS = {
  text: 'M3 6h10M3 10h6',
  email: 'M2 4h12v8H2zm0 0l6 5 6-5',
  phone: 'M4.5 2h2l1 3-1.7 1.2a8 8 0 0 0 4 4L11 8.5l3 1V12a1.5 1.5 0 0 1-1.5 1.5A11 11 0 0 1 2.5 3.5 1.5 1.5 0 0 1 4 2z',
  date: 'M3 4h10v9H3zm0 3h10M3 4V2.5M13 4V2.5',
  time: 'M8 4.5V8l2.5 1.5M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0z',
  number: 'M5.5 3v10M10.5 3v10M2 6h12M2 10h12',
  select: 'M3 4h10v8H3zm2 2.5l3 2 3-2',
  radio: 'M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0zm-3.5 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  checkbox: 'M2.5 2.5h11v11h-11zM5 8l2 2 4-5',
  rating: 'M8 2.2l1.7 3.7 4 .4-3 2.7.9 4-3.6-2.05L4.4 13l.9-4-3-2.7 4-.4z',
  toggle: 'M2.5 5h11a3 3 0 1 1 0 6h-11a3 3 0 1 1 0-6zm9 1a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  textarea: 'M3 4h10M3 7.5h10M3 11h7',
  signature: 'M2 11.5c2-1.2 4-7 6-7s1.5 5 3.5 5 2.5-2 2.5-2M2 13.5h12',
}
const iconPath = (key) => ICON_PATHS[key] || ICON_PATHS.text

// Server-render head of the pool so hydration matches; client reshuffles in
// onMounted (see below) while the FOUC guard still hides rows.
const chosen = ref([...FIELD_POOL.slice(0, 3), SIGNATURE_FIELD])
const chosenSet = computed(() => new Set(chosen.value.map((f) => f.key)))
const palette = computed(() => [...FIELD_POOL, SIGNATURE_FIELD])

const NON_INTERACTIVE_CHIP_KEYS = new Set(['signature'])
const manualChipKey = ref(null)
const manualSwapCursor = ref(0)
let requestManualSwap = null

const isCompactHeroViewport = () => {
  if (typeof window === 'undefined') return false
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches || false
  const isShortLaptop = window.matchMedia?.('(min-width: 1024px) and (max-height: 960px)').matches || false
  return window.innerWidth < 768 || isShortLaptop || (isCoarsePointer && window.innerWidth < 1024)
}

const isVeryShortMobileHeroViewport = () => {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(max-width: 767px) and (max-height: 700px)').matches || false
}

const demoFieldCountForViewport = () => {
  if (isVeryShortMobileHeroViewport()) return 2
  return isCompactHeroViewport() ? 3 : 3 + Math.floor(Math.random() * 2)
}

const swappableIndexes = () => chosen.value
  .map((field, idx) => (field.key === 'signature' ? -1 : idx))
  .filter((idx) => idx >= 0)

const nextManualTargetIdx = (key) => {
  const swappable = swappableIndexes()
  if (!swappable.length) return -1
  const available = swappable.filter((idx) => chosen.value[idx]?.key !== key)
  const pool = available.length ? available : swappable
  const cursor = manualSwapCursor.value % pool.length
  const targetIdx = pool[cursor]
  manualSwapCursor.value = (manualSwapCursor.value + 1) % swappable.length
  return targetIdx
}

const onPaletteChipSelect = (chipKey) => {
  if (NON_INTERACTIVE_CHIP_KEYS.has(chipKey)) return
  manualChipKey.value = chipKey

  if (requestManualSwap) {
    requestManualSwap(chipKey)
    return
  }

  // Fallback for no-motion paths: keep behavior deterministic and
  // user-driven even without GSAP runtime.
  const existingIdx = chosen.value.findIndex((field) => field.key === chipKey)
  if (existingIdx >= 0) return
  const targetIdx = nextManualTargetIdx(chipKey)
  if (targetIdx < 0) return
  const next = FIELD_POOL.find((field) => field.key === chipKey)
  if (!next) return
  chosen.value.splice(targetIdx, 1, next)
}

// Build a real Formy form structure from whatever the demo currently shows so
// the form builder can pick up exactly the composition the visitor saw. Keep
// the mapping conservative — unsupported quirks (toggle, time-only) fall back
// to the closest concrete field type rather than inventing schema.
const buildHeroFormStructure = () => {
  const properties = chosen.value
    .map((field) => {
      const id = generateUUID()
      const base = { id, name: field.label, hidden: false }
      switch (field.key) {
        case 'text':
          return { ...base, type: 'text', placeholder: 'הזינו תשובה', required: true }
        case 'email':
          return { ...base, type: 'email', placeholder: 'roni@example.test', required: true }
        case 'phone':
          return { ...base, type: 'phone_number', required: true }
        case 'number':
          return { ...base, type: 'number' }
        case 'date':
          return { ...base, type: 'date' }
        case 'time':
          return { ...base, type: 'date', with_time: true }
        case 'select':
          return {
            ...base,
            type: 'select',
            select: { options: (field.options || []).map((label) => ({ name: label })) },
          }
        case 'radio':
          return {
            ...base,
            type: 'select',
            without_dropdown: true,
            select: { options: (field.options || []).map((label) => ({ name: label })) },
          }
        case 'checkbox':
          return {
            ...base,
            type: 'multi_select',
            multi_select: { options: (field.options || []).map((label) => ({ name: label })) },
          }
        case 'rating':
          return { ...base, type: 'rating', rating_max_value: 5 }
        case 'toggle':
          return { ...base, type: 'checkbox' }
        case 'textarea':
          return { ...base, type: 'text', multi_lines: true, placeholder: 'כתבו כאן' }
        case 'signature':
          return { ...base, type: 'signature' }
        default:
          return { ...base, type: 'text' }
      }
    })
    .filter(Boolean)

  return {
    title: 'הטופס שלי',
    language: 'he',
    layout_rtl: true,
    submit_button_text: 'שליחה',
    properties,
  }
}

const onCreateFromDemo = () => {
  // Best-effort: a visitor whose browser blocks storage still lands on a usable
  // builder, just without the prefilled structure. Nothing here may throw —
  // this runs on the hero's primary call to action.
  writeStorageItem(
    'session',
    HERO_DEMO_STORAGE_KEY,
    JSON.stringify({
      version: 1,
      ts: Date.now(),
      structure: buildHeroFormStructure(),
    }),
  )
}

const motion = useLandingMotion()
const homePerfDebug = useHomePerfDebugFlag()
useRenderDiagnostics('LandingHero', {
  enabled: () => homePerfDebug.value,
  maxLogs: 80,
})

// Disarm the FOUC guard immediately when motion is unavailable / disabled, so
// reduced-motion users (and the no-JS / failed-import fallbacks) never see a
// blank hero. When motion *is* enabled, the GSAP timeline is responsible for
// disarming it as part of its first tick (see register() below).
//
// Reliability fail-safe: even when motion *is* enabled, schedule a hard
// timeout to disarm the guard if GSAP hasn't finished loading yet. The static
// composition is the canonical fallback and must never stay hidden behind a
// slow third-party import.
onMounted(() => {
  // Reshuffle the form fields per page-load so the demo never feels canned.
  // We do this *before* GSAP's async import resolves so the new DOM is the
  // one the timeline targets, and while `data-lh-armed` still hides the
  // rows so the reorder is never visible to the user.
  const pool = [...FIELD_POOL]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const count = demoFieldCountForViewport()
  chosen.value = [...pool.slice(0, count), SIGNATURE_FIELD]

  if (!root.value) return
  if (!motion.isEnabled()) {
    root.value.removeAttribute('data-lh-armed')
    return
  }
  const failsafe = window.setTimeout(() => {
    if (root.value && root.value.hasAttribute('data-lh-armed')) {
      root.value.removeAttribute('data-lh-armed')
    }
  }, 280)
  motion.ready().finally(() => window.clearTimeout(failsafe))
})

motion.register((ctx) => {
  if (!root.value) return
  const scope = root.value
  const gsap = ctx.gsap
  const shouldAnimateEntrance = scope.hasAttribute('data-lh-armed')
  const isCompactHero = isCompactHeroViewport()
  const rowEntryOffset = isCompactHero ? 28 : 64

  // ── Phase 1: pin the in-card demo targets (field palette + rows) to their
  //    initial state before the assembly timeline plays, so the demo never
  //    flashes its finished state first.
  //
  //    The hero's headline, supporting copy, and card shell are intentionally
  //    NOT touched here: they reveal via the `lh-enter-*` CSS keyframes so the
  //    largest text — the LCP element — paints on first render instead of
  //    waiting for hydration and the lazy GSAP import (which, under mobile
  //    throttling, lands ~5 s after first paint and pushed LCP to ~9.6 s).
  //    The in-card assembly is a desktop-only enhancement, so there is nothing
  //    to pin on compact/touch hero viewports.
  if (gsap && shouldAnimateEntrance && !isCompactHero) {
    if (paletteEl.value) {
      gsap.set(paletteEl.value, { y: 8, opacity: 0 })
    }
    // Rows enter alternating from leading/trailing edges (right→left→right
    // in this RTL hero). The signature row is locked centre because its
    // verification badge already gives the eye an anchor.
    const rowSelector = '[data-lh-row]:not([data-lh-row="submit"]):not([data-lh-row="signature"])'
    scope.querySelectorAll(rowSelector).forEach((row, idx) => {
      const side = idx % 2 === 0 ? 1 : -1 // +1 = trailing (right in RTL), -1 = leading
      gsap.set(row, { x: side * rowEntryOffset, opacity: 0, scale: 0.96 })
    })
    gsap.set(scope.querySelectorAll('[data-lh-row="signature"], [data-lh-row="submit"]'), {
      y: 12,
      opacity: 0,
      scale: 0.96,
    })
  }
  scope.removeAttribute('data-lh-armed')

  // ── Phase 2: the entrance timeline now hosts only the in-card assembly demo
  //    (Phase 3). The headline, copy, and card shell reveal via CSS keyframes,
  //    so nothing above the fold waits on the GSAP runtime.
  const tl = shouldAnimateEntrance
    ? ctx.timeline({ defaults: { ease: 'power2.out' } })
    : null

  // ── Phase 3: form-builder demo. The palette settles in first, then each
  //    chosen field-row "drops" out of the palette and snaps into place
  //    on the canvas; the matching palette chip pulses at the moment of
  //    landing so the eye can connect chip → row. Closes with a single
  //    confident pulse on the submit button.
  if (gsap && paletteEl.value && tl && !isCompactHero) {
    const builder = ctx.timeline({ defaults: { ease: 'power2.out' } })
    builder.to(paletteEl.value, { y: 0, opacity: 1, duration: 0.45 }, 0)

    const rows = scope.querySelectorAll('[data-lh-row]:not([data-lh-row="submit"])')
    const ROW_STAGGER = isCompactHero ? 0.11 : 0.18
    const ROW_BASE_TIME = isCompactHero ? 0.42 : 0.55
    rows.forEach((row, idx) => {
      const at = ROW_BASE_TIME + idx * ROW_STAGGER
      const key = row.getAttribute('data-lh-row')
      builder.to(
        row,
        {
          x: 0,
          y: 0,
          opacity: 1,
          scale: 1,
          duration: isCompactHero ? 0.4 : 0.55,
          ease: 'power3.out',
        },
        at,
      )
      // Pulse the corresponding palette chip half a beat before the row
      // lands, so it reads as "drag → drop".
      const chip = chipRefs[key]
      if (chip) {
        builder.to(
          chip,
          { scale: 1.1, duration: 0.16, ease: 'power2.out', yoyo: true, repeat: 1, transformOrigin: '50% 50%' },
          at - 0.12,
        )
      }
    })

    if (sigSubmit.value) {
      const submitAt = ROW_BASE_TIME + rows.length * ROW_STAGGER + 0.05
      builder.to(
        sigSubmit.value,
        { y: 0, opacity: 1, scale: 1, rotation: 0, duration: 0.45, ease: 'back.out(1.6)' },
        submitAt,
      )
      builder.to(
        sigSubmit.value,
        { scale: 1.025, duration: 0.18, ease: 'power2.out', yoyo: true, repeat: 1, transformOrigin: '50% 50%' },
        submitAt + 0.4,
      )
    }

    tl.add(builder, 0.42)
  }

  // ── Phase 3.5: live demo. Every few seconds, swap one of the chosen
  //    field rows for a fresh field type from the pool. The replaced row
  //    slides out off the same edge it originally entered from, and the
  //    new field slides in from that same edge — so each "slot" feels
  //    like a single drawer being changed out, not a row teleporting in.
  //    Implementation notes:
  //      • We use `Array.prototype.splice` on the reactive `chosen` ref
  //        so Vue patches just the changed slot in-place. With our
  //        index-based v-for key the underlying DOM node is reused, so
  //        the GSAP transform survives the data change and there is no
  //        flicker / layout re-render of unaffected rows.
  //      • Per-slot entrance side is the same `idx % 2` rule used in
  //        Phase 1, so we don't have to track it in a separate map.
  //      • We don't re-querySelector the row after `nextTick`: the DOM
  //        node identity is stable across the splice, so we can keep
  //        animating the same element we faded out.
  if (gsap) {
    const SWAP_INTERVAL_MS = isCompactHero ? 5600 : 3600
    const SWAP_OFFSET = isCompactHero ? 28 : 56
    const SWAP_RETRY_MS = 320
    const FADE_OUT = 0.34
    const FADE_IN = 0.36
    let swapTimer = null
    let swapInFlight = false
    let autoSwapStoppedByUser = false
    let queuedManualKey = null

    const pulseChip = (chipKey) => {
      const chip = chipRefs[chipKey]
      if (!chip) return
      gsap.fromTo(
        chip,
        { scale: 1 },
        {
          scale: 1.1,
          duration: 0.16,
          ease: 'power2.out',
          yoyo: true,
          repeat: 1,
          transformOrigin: '50% 50%',
        },
      )
    }

    const scheduleSwap = (delay = SWAP_INTERVAL_MS) => {
      if (autoSwapStoppedByUser) return
      swapTimer = window.setTimeout(() => runSwap(), delay)
    }

    const finishSwap = (delay = SWAP_INTERVAL_MS) => {
      swapInFlight = false
      if (queuedManualKey) {
        const pendingKey = queuedManualKey
        queuedManualKey = null
        runSwap({ forcedKey: pendingKey, manual: true })
        return
      }
      if (!autoSwapStoppedByUser) scheduleSwap(delay)
    }

    const runSwap = ({ forcedKey = null, manual = false } = {}) => {
      if (swapInFlight) {
        if (manual && forcedKey) {
          queuedManualKey = forcedKey
          return
        }
        scheduleSwap(SWAP_RETRY_MS)
        return
      }

      if (!manual) {
        if (autoSwapStoppedByUser) return
        if (document.hidden) {
          // Don't churn animations while the tab is backgrounded.
          scheduleSwap()
          return
        }
      }

      const swappable = swappableIndexes()
      if (!swappable.length) {
        if (!manual) scheduleSwap()
        return
      }

      let targetIdx = -1
      let next = null

      if (manual && forcedKey) {
        const existingIdx = chosen.value.findIndex((field) => field.key === forcedKey)
        if (existingIdx >= 0) {
          const existingRow = scope.querySelector(`[data-lh-row-index="${existingIdx}"]`)
          if (existingRow) {
            gsap.fromTo(
              existingRow,
              { scale: 1 },
              {
                scale: 1.03,
                duration: 0.18,
                ease: 'power2.out',
                yoyo: true,
                repeat: 1,
                transformOrigin: '50% 50%',
              },
            )
          }
          pulseChip(forcedKey)
          return
        }

        next = FIELD_POOL.find((field) => field.key === forcedKey) || null
        if (!next) return
        targetIdx = nextManualTargetIdx(forcedKey)
        if (targetIdx < 0) return
      } else {
        targetIdx = swappable[Math.floor(Math.random() * swappable.length)]
        const usedKeys = new Set(chosen.value.map((field) => field.key))
        const candidates = FIELD_POOL.filter((field) => !usedKeys.has(field.key))
        if (!candidates.length) {
          scheduleSwap()
          return
        }
        next = candidates[Math.floor(Math.random() * candidates.length)]
      }

      const rowEl = scope.querySelector(`[data-lh-row-index="${targetIdx}"]`)
      if (!rowEl) {
        if (!manual) scheduleSwap()
        return
      }

      // Match the entrance side: even slots came from the trailing edge
      // (+x in RTL → from the right), odd from the leading edge.
      const side = targetIdx % 2 === 0 ? 1 : -1
      swapInFlight = true
      gsap.to(rowEl, {
        x: side * SWAP_OFFSET,
        opacity: 0,
        duration: FADE_OUT,
        ease: 'power2.in',
        onComplete: () => {
          chosen.value.splice(targetIdx, 1, next)
          nextTick(() => {
            window.requestAnimationFrame(() => {
              if (!rowEl.isConnected) {
                finishSwap()
                return
              }
              gsap.fromTo(
                rowEl,
                { x: side * SWAP_OFFSET, opacity: 0 },
                {
                  x: 0,
                  opacity: 1,
                  duration: FADE_IN,
                  ease: 'power3.out',
                  onComplete: () => finishSwap(),
                  onInterrupt: () => finishSwap(),
                },
              )
              pulseChip(next.key)
            })
          })
        },
        onInterrupt: () => finishSwap(SWAP_RETRY_MS),
      })
    }

    requestManualSwap = (chipKey) => {
      if (!chipKey || NON_INTERACTIVE_CHIP_KEYS.has(chipKey)) return
      autoSwapStoppedByUser = true
      queuedManualKey = null
      if (swapTimer != null) {
        window.clearTimeout(swapTimer)
        swapTimer = null
      }
      runSwap({ forcedKey: chipKey, manual: true })
    }

    // Kick the swap loop off after the entrance settles, so the first
    // refresh feels like a deliberate beat, not a mid-entrance jitter.
    if (!isCompactHero) {
      scheduleSwap(shouldAnimateEntrance ? 2200 + SWAP_INTERVAL_MS : SWAP_INTERVAL_MS)
    }
    ctx.addCleanup(() => {
      requestManualSwap = null
      queuedManualKey = null
      autoSwapStoppedByUser = false
      swapInFlight = false
      if (swapTimer != null) window.clearTimeout(swapTimer)
    })
  }

})

defineExpose({ root })
</script>

<style scoped>
.lh {
  --lh-headline-size: 2.15rem;
  padding-inline: 1rem;
  padding-top: 2.5rem;
  padding-bottom: 3.5rem;
}

.lh > div {
  gap: 1.75rem;
}

/* Brand line under the CTAs: both writing systems of the brand, the live
 * template count and the Free note, as one quiet line of ink-500 text. */
.lh-brandline {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 0.4rem;
  row-gap: 0.1rem;
  margin-top: 0.85rem;
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--color-ink-500);
}

.lh-brandline-name {
  font-weight: 700;
  letter-spacing: 0.01em;
  color: var(--color-brand-700);
}

.lh-brandline-sep {
  color: var(--color-ink-300);
}

/* Use-case clusters: three anchor rows into the starter grid. */
.lh-clusters {
  display: grid;
  gap: 0.5rem;
  margin-top: 1.1rem;
}

.lh-cluster {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  height: 100%;
  min-height: 3.25rem;
  padding: 0.55rem 0.8rem;
  border-radius: 0.875rem;
  border: 1px solid var(--color-ink-100);
  background: color-mix(in oklab, white 86%, transparent);
  color: inherit;
  text-decoration: none;
  transition:
    border-color var(--dur-fast) var(--ease-out),
    background-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}

.lh-cluster:hover {
  border-color: var(--color-brand-200);
  background: white;
  box-shadow: var(--shadow-sm);
}

.lh-cluster:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.lh-cluster-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 2.15rem;
  height: 2.15rem;
  border-radius: 0.65rem;
  background: var(--color-brand-50);
  color: var(--color-brand-600);
  box-shadow: inset 0 0 0 1px var(--color-brand-100);
}

.lh-cluster-title {
  display: block;
  font-size: 0.9375rem;
  font-weight: 600;
  line-height: 1.3;
  color: var(--color-ink-900);
  text-wrap: balance;
}

.lh-cluster-examples {
  display: block;
  margin-top: 0.1rem;
  font-size: 0.8125rem;
  line-height: 1.35;
  color: var(--color-ink-500);
  text-wrap: pretty;
}

/* Channels: how a form reaches people, and where the answers land. */
.lh-channels-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 1.25rem;
  row-gap: 0.5rem;
  margin-top: 1.25rem;
}

.lh-channel-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.5rem;
}

.lh-channels-label {
  font-size: 0.75rem;
  font-weight: 600;
  /* ink-500, not ink-400: tokens.css marks ink-400 as a non-text tone. */
  color: var(--color-ink-500);
}

.lh-channels {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.lh-channel {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  padding: 0.3rem 0.65rem;
  border-radius: 999px;
  border: 1px solid var(--color-ink-100);
  background: color-mix(in oklab, white 82%, transparent);
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.35;
  color: var(--color-ink-700);
}

.lh-line {
  display: block;
  text-wrap: balance;
}

.lh-highlight {
  position: relative;
  isolation: isolate;
  display: inline-block;
  margin-inline-start: 0.03em;
  padding-inline: 0.025em;
  font-weight: inherit;
  line-height: inherit;
  color: var(--color-brand-600);
}

.lh-highlight-line {
  position: absolute;
  z-index: -1;
  inset-inline: -0.035em;
  bottom: 0.02em;
  height: 0.08em;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(37, 99, 235, 0.2), rgba(6, 182, 212, 0.78));
  box-shadow: 0 0.05em 0.16em rgba(6, 182, 212, 0.2);
  transform: scaleX(1);
  transform-origin: 100% 50%;
  will-change: transform;
}

.lh-sub {
  margin-top: 0.75rem;
  font-size: 1rem;
  line-height: 1.55;
}

.lh-ctas {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  align-items: stretch;
  gap: 0.5rem;
  margin-top: 1rem;
}

.lh-ctas > * {
  min-width: 0;
  min-height: 2.75rem;
  width: auto;
  padding-inline: 0.75rem;
  font-size: 0.875rem;
}

.lh-secondary-cta {
  font-size: 0.875rem;
  padding-block: 0.65rem;
}

.lh-guest-try {
  margin-top: 0.5rem;
  font-size: 0.875rem;
  line-height: 1.4;
}

/* A full 44px row to tap, drawn as a quiet underlined link. */
.lh-guest-try-link {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  color: var(--color-brand-700);
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: color-mix(in oklab, var(--color-brand-700) 35%, transparent);
  text-underline-offset: 0.25em;
  transition: color var(--dur-fast) var(--ease-out), text-decoration-color var(--dur-fast) var(--ease-out);
}

.lh-guest-try-link:hover {
  color: var(--color-brand-800);
  text-decoration-color: currentColor;
}

.lh-guest-try-link:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
  border-radius: 0.25rem;
}

.lh-mock {
  max-width: 28rem;
  margin-inline: auto;
}

.lh-mock-card {
  border-radius: 1rem;
  padding: 0.85rem;
  box-shadow: var(--shadow-lg);
}

.lh-palette {
  flex-wrap: nowrap;
  gap: 0.35rem;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  margin-top: 0.6rem;
  padding: 0.4rem;
  scrollbar-width: none;
  scroll-padding-inline: 0.5rem;
  -webkit-overflow-scrolling: touch;
}

.lh-palette::-webkit-scrollbar {
  display: none;
}

.lh-mock-ping {
  inset-inline-start: -1.5rem;
}

/* Live-status indicator on the mock header — soft pulse, never demanding. */
.lh-mock-pulse {
  position: relative;
  animation: lh-pulse 2.4s ease-in-out infinite;
}
@keyframes lh-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.55; transform: scale(0.85); }
}
@media (prefers-reduced-motion: reduce) {
  .lh-mock-pulse { animation: none; }
}

/* Field palette chips. Chosen-state styling is applied via Tailwind class
 * bindings in the template; this rule only adds a hairline grow on the
 * choreographed pulse. */
.lh-chip {
  appearance: none;
  flex: 0 0 auto;
  min-height: 1.8rem;
  padding: 0.32rem 0.55rem;
  font-size: 0.65rem;
  touch-action: manipulation;
  transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease, background-color 180ms ease;
}

.lh-chip svg {
  pointer-events: none;
}

.lh-mock-submit {
  position: relative;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.42);
  box-shadow: 0 10px 24px rgba(16, 185, 129, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.35);
}

.lh-mock-submit::after {
  content: '';
  pointer-events: none;
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.2), rgba(255, 255, 255, 0));
}

.lh-mock-submit-label {
  position: relative;
  z-index: 1;
  display: inline-flex;
  width: 100%;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
}

/* Row-size contract for the live field swap demo: every swappable field
 * body uses the same fixed height so replacement never shifts the stack. */
.lh-row {
  --lh-row-body-h: 3.05rem;
  will-change: transform, opacity;
  transform-origin: 50% 50%;
}

.lh-row > div:first-child {
  height: 1.1rem;
  margin-bottom: 0.2rem;
}

.lh-row label {
  font-size: 0.65rem;
}

[data-lh-canvas] {
  margin-top: 0.75rem;
}

[data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
  margin-top: 0.45rem;
}

.lh-row-body {
  display: flex;
  width: 100%;
  height: var(--lh-row-body-h);
  align-items: center;
  overflow: hidden;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 1px 2px rgba(15, 23, 42, 0.04);
}

.lh-row-body .grid {
  gap: 0.35rem;
}

.lh-row-body .grid > * {
  min-width: 0;
}

.lh-row-body > * {
  min-width: 0;
}

.lh-sig {
  overflow: hidden;
  justify-content: center;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75), 0 1px 2px rgba(15, 23, 42, 0.03);
}

/* The signature is wrapped in <picture> for the webp/png swap. Make the
 * wrapper layout-transparent so .lh-sig (flex container) sees the <img>
 * directly and the existing centering/sizing keeps working unchanged. */
.lh-sig > picture {
  display: contents;
}

.lh-sig-image {
  display: block;
  width: auto;
  max-width: 100%;
  height: 2.2rem;
  margin-inline: auto;
  filter: brightness(0) contrast(1.08);
  object-fit: contain;
  opacity: 0.94;
}

.lh-mock-submit-row {
  grid-template-columns: minmax(0, 1fr);
  margin-top: 0.7rem;
}

.lh-mock-submit,
.lh-mock-submit-secondary {
  min-height: 2.75rem;
  padding-inline: 0.75rem;
}

@media (min-width: 390px) {
  .lh {
    --lh-headline-size: 2.6rem;
    padding-inline: 1.25rem;
  }

  .lh-mock-submit-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 640px) {
  .lh {
    --lh-headline-size: 2.45rem;
    padding-inline: 1.5rem;
    padding-top: 2.25rem;
    padding-bottom: 2.75rem;
  }

  .lh > div {
    gap: 1.25rem;
  }

  .lh-sub {
    margin-top: 0.75rem;
    font-size: 0.95rem;
    line-height: 1.45;
  }

  .lh-ctas {
    display: flex;
    align-items: center;
    margin-top: 1rem;
  }

  .lh-ctas > * {
    width: auto;
    padding-inline: 1.5rem;
    font-size: 1rem;
  }

  .lh-clusters {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .lh-mock-card {
    padding: 0.85rem;
  }
}

@media (max-width: 767px) {
  .lh {
    --lh-headline-size: 2.15rem;
    padding-top: 1.65rem;
    padding-bottom: 2.35rem;
  }

  .lh > div {
    gap: 0.95rem;
  }

  .lh-sub {
    max-width: 38rem;
    margin-top: 0.55rem;
    font-size: 0.9rem;
    line-height: 1.38;
  }

  .lh-ctas {
    margin-top: 0.8rem;
  }

  .lh-ctas > * {
    min-height: 2.75rem;
    font-size: 0.8125rem;
  }

  .lh-secondary-cta {
    padding-block: 0.5rem;
  }

  /* Channel pills are the least load-bearing element above the fold; on
   * phones the fold budget goes to the headline, CTAs and the clusters. The
   * subcopy already names WhatsApp, email and the PDF. */
  .lh-channels-wrap {
    display: none;
  }

  .lh-brandline {
    margin-top: 0.65rem;
    font-size: 0.75rem;
  }

  .lh-clusters {
    gap: 0.4rem;
    margin-top: 0.85rem;
  }

  .lh-cluster {
    min-height: 3rem;
    padding: 0.45rem 0.7rem;
  }

  .lh-cluster-icon {
    width: 2rem;
    height: 2rem;
  }

  .lh-cluster-title {
    font-size: 0.875rem;
  }

  .lh-cluster-examples {
    font-size: 0.75rem;
  }

  .lh-mock {
    max-width: 21.75rem;
  }

  .lh-mock-card {
    padding: 0.55rem;
  }

  .lh-mock-card > .relative.flex {
    padding-bottom: 0.42rem;
  }

  .lh-mock-card > .relative.flex span {
    width: 0.5rem;
    height: 0.5rem;
  }

  .lh-palette {
    margin-top: 0.35rem;
    padding: 0.25rem;
    overflow: hidden;
  }

  .lh-palette .lh-chip:nth-child(n + 5) {
    display: none;
  }

  .lh-chip {
    min-height: 1.35rem;
    border-radius: 0.45rem;
    padding: 0.18rem 0.4rem;
    font-size: 0.55rem;
  }

  [data-lh-canvas] {
    margin-top: 0.38rem;
  }

  [data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.2rem;
  }

  .lh-row {
    --lh-row-body-h: 2.18rem;
  }

  .lh-row > div:first-child {
    height: 0.72rem;
    margin-bottom: 0.1rem;
  }

  .lh-row label {
    font-size: 0.52rem;
  }

  .lh-row-body {
    border-radius: 0.48rem;
    padding-inline: 0.55rem;
    font-size: 0.75rem;
  }

  .lh-row-body .grid {
    gap: 0.25rem;
  }

  .lh-row-body .grid > span,
  .lh-row-body .grid > label {
    padding-block: 0.18rem;
    font-size: 0.56rem;
  }

  .lh-sig-image {
    height: 1.55rem;
  }

  .lh-mock-submit-row {
    margin-top: 0.32rem;
  }

  .lh-mock-submit,
  .lh-mock-submit-secondary {
    min-height: 2.75rem;
    border-radius: 0.6rem;
    padding-block: 0.35rem;
    font-size: 0.8125rem;
  }
}

@media (min-width: 640px) and (max-width: 767px) {
  .lh {
    --lh-headline-size: 2.35rem;
  }
}

@media (max-width: 767px) and (max-height: 700px) {
  .lh {
    --lh-headline-size: 1.95rem;
    padding-top: 1.1rem;
    padding-bottom: 1.6rem;
  }

  .lh > div {
    gap: 0.65rem;
  }

  .lh-sub {
    margin-top: 0.45rem;
    font-size: 0.84rem;
    line-height: 1.32;
  }

  .lh-ctas {
    gap: 0.4rem;
    margin-top: 0.65rem;
  }

  .lh-ctas > * {
    min-height: 2.75rem;
    padding-inline: 0.55rem;
    font-size: 0.76rem;
  }

  .lh-mock {
    max-width: 20.25rem;
  }

  .lh-mock-card {
    border-radius: 0.85rem;
    padding: 0.45rem;
  }

  .lh-mock-card > .relative.flex {
    padding-bottom: 0.32rem;
  }

  .lh-palette {
    margin-top: 0.3rem;
    padding: 0.2rem;
  }

  .lh-palette .lh-chip:nth-child(n + 4) {
    display: none;
  }

  .lh-chip {
    min-height: 1.22rem;
    padding: 0.14rem 0.34rem;
    font-size: 0.5rem;
  }

  [data-lh-canvas] {
    margin-top: 0.3rem;
  }

  [data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.15rem;
  }

  .lh-row {
    --lh-row-body-h: 1.95rem;
  }

  .lh-row > div:first-child {
    height: 0.62rem;
    margin-bottom: 0.06rem;
  }

  .lh-row label {
    font-size: 0.48rem;
  }

  .lh-row-body {
    border-radius: 0.42rem;
    padding-inline: 0.45rem;
    font-size: 0.68rem;
  }

  .lh-row-body .grid {
    gap: 0.18rem;
  }

  .lh-row-body .grid > span,
  .lh-row-body .grid > label {
    padding-block: 0.14rem;
    font-size: 0.5rem;
  }

  .lh-sig-image {
    height: 1.35rem;
  }

  .lh-mock-submit-row {
    margin-top: 0.25rem;
  }

  .lh-mock-submit,
  .lh-mock-submit-secondary {
    min-height: 1.75rem;
    border-radius: 0.5rem;
    padding-block: 0.28rem;
    font-size: 0.64rem;
  }
}

@media (min-width: 768px) {
  .lh {
    --lh-headline-size: 3.25rem;
    padding-top: 5rem;
    padding-bottom: 6rem;
  }

  .lh-palette {
    flex-wrap: wrap;
    overflow: visible;
  }

  .lh-row {
    --lh-row-body-h: 3.75rem;
  }

  .lh-row > div:first-child {
    height: 1.25rem;
    margin-bottom: 0.25rem;
  }

  .lh-row label {
    font-size: 0.6875rem;
  }

  [data-lh-canvas] {
    margin-top: 0.875rem;
  }

  [data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.625rem;
  }

  .lh-sig-image {
    height: 2.85rem;
  }
}

@media (min-width: 1024px) {
  .lh {
    --lh-headline-size: var(--text-display);
    padding-inline: 2.5rem;
    padding-top: 7rem;
    padding-bottom: 8rem;
  }

  .lh > div {
    gap: 4rem;
  }

  .lh-sub {
    margin-top: 1.5rem;
    font-size: 1.25rem;
    line-height: 1.75;
  }

  .lh-ctas {
    margin-top: 2.25rem;
  }

  .lh-brandline {
    margin-top: 1.1rem;
  }

  .lh-clusters {
    margin-top: 1.75rem;
  }

  .lh-channels-wrap {
    margin-top: 1.5rem;
  }

  .lh-mock-card {
    border-radius: 1rem;
    padding: 1.5rem;
    box-shadow: var(--shadow-lg);
  }

  .lh-palette {
    gap: 0.5rem;
    margin-top: 1rem;
    padding: 0.625rem;
  }

  .lh-chip {
    padding: 0.375rem 0.75rem;
    font-size: 0.6875rem;
  }

  .lh-row {
    --lh-row-body-h: 4rem;
  }

  .lh-row label {
    font-size: 0.6875rem;
  }

  .lh-sig-image {
    height: 3.15rem;
  }
}

@media (min-width: 1024px) and (max-height: 960px) {
  .lh {
    --lh-headline-size: 3.1rem;
    padding-top: 4rem;
    padding-bottom: 4.25rem;
  }

  .lh > div {
    gap: 2.25rem;
  }

  .lh-sub {
    max-width: 32rem;
    margin-top: 0.95rem;
    font-size: 1.05rem;
    line-height: 1.55;
  }

  .lh-ctas {
    margin-top: 1.35rem;
  }

  .lh-brandline {
    margin-top: 0.85rem;
  }

  .lh-clusters {
    margin-top: 1.25rem;
  }

  .lh-channels-wrap {
    margin-top: 1.1rem;
  }

  .lh-mock-card {
    padding: 1rem;
  }

  .lh-palette {
    flex-wrap: nowrap;
    gap: 0.35rem;
    overflow-x: auto;
    margin-top: 0.65rem;
    padding: 0.45rem;
  }

  .lh-chip {
    min-height: 1.6rem;
    padding: 0.25rem 0.5rem;
    font-size: 0.6rem;
  }

  [data-lh-canvas] {
    margin-top: 0.65rem;
  }

  [data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.4rem;
  }

  .lh-row {
    --lh-row-body-h: 3rem;
  }

  .lh-row > div:first-child {
    height: 1rem;
    margin-bottom: 0.18rem;
  }

  .lh-row label {
    font-size: 0.62rem;
  }

  .lh-row-body {
    border-radius: 0.75rem;
    font-size: 0.875rem;
  }

  .lh-sig-image {
    height: 2.35rem;
  }

  .lh-mock-submit-row {
    margin-top: 0.55rem;
  }

  .lh-mock-submit,
  .lh-mock-submit-secondary {
    min-height: 2.3rem;
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
    font-size: 0.8rem;
  }
}

/* ── Hero entrance (CSS-driven, hydration-independent) ─────────────────────
 * The above-the-fold hero reveals itself with pure-CSS keyframes that begin
 * at first paint, so content readability — and, critically, the Largest
 * Contentful Paint (the multi-line Hebrew headline) — never waits on Vue
 * hydration or the lazy GSAP import. Under mobile throttling that import lands
 * ~5 s after first paint; gating the headline behind it pushed LCP to ~9.6 s
 * even though the markup was already server-rendered.
 *
 * The headline uses a transform-only slide (opacity stays 1) so it is a valid
 * LCP candidate from the very first frame. Supporting elements fade + rise.
 * GSAP still owns the richer in-card assembly demo (see register()), layered
 * on top of an already-complete, readable static hero. */
@keyframes lh-enter-slide {
  from { transform: translateY(14px); }
  to { transform: none; }
}

@keyframes lh-enter-rise {
  from { opacity: 0; transform: translateY(12px); }
  to { opacity: 1; transform: none; }
}

@keyframes lh-enter-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes lh-enter-underline {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}

.lh-line {
  animation: lh-enter-slide 0.6s cubic-bezier(0.22, 1, 0.36, 1) both;
}

.lh-line-2 {
  animation-delay: 0.06s;
}

/* Below sm the two block lines each wrap on their own and strand single
 * words, so the headline flows as one balanced paragraph and slides in whole
 * (an inline line cannot take the transform). */
@media (max-width: 639px) {
  .lh-headline {
    text-wrap: balance;
    animation: lh-enter-slide 0.6s cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .lh-line {
    display: inline;
    animation: none;
  }
}

.lh-sub {
  animation: lh-enter-rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.12s both;
}

.lh-ctas {
  animation: lh-enter-rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.2s both;
}

.lh-brandline {
  animation: lh-enter-fade 0.4s ease-out 0.26s both;
}

.lh-clusters {
  animation: lh-enter-rise 0.5s cubic-bezier(0.22, 1, 0.36, 1) 0.28s both;
}

.lh-channels-wrap {
  animation: lh-enter-fade 0.4s ease-out 0.36s both;
}

.lh-mock-card {
  animation: lh-enter-rise 0.6s cubic-bezier(0.22, 1, 0.36, 1) 0.1s both;
}

/* The brand underline under the highlighted word draws itself in once from the
 * trailing (RTL right) edge, replacing the old GSAP scaleX tween. */
.lh-highlight-line {
  animation: lh-enter-underline 0.7s cubic-bezier(0.33, 1, 0.68, 1) 0.35s both;
}

@media (prefers-reduced-motion: reduce) {
  .lh-headline,
  .lh-line,
  .lh-line-2,
  .lh-sub,
  .lh-ctas,
  .lh-brandline,
  .lh-clusters,
  .lh-channels-wrap,
  .lh-mock-card,
  .lh-highlight-line {
    animation: none;
  }
}

/* FOUC guard for the in-card form-builder demo. While the hero is
 * `data-lh-armed`, keep the GSAP-assembled palette + field rows hidden so the
 * demo never flashes its finished state before the timeline pins it. The
 * assembly is a desktop-only enhancement, so the guard is scoped to ≥768px —
 * on compact/touch hero viewports the rows render immediately with the card.
 * The headline / copy / card shell are deliberately NOT guarded here; they own
 * their reveal via the `lh-enter-*` keyframes above so the LCP text paints on
 * first render. onMounted removes the attribute on every path, so
 * reduced-motion / no-JS users never see a hidden demo. */
@media (min-width: 768px) {
  .lh[data-lh-armed] [data-lh-palette],
  .lh[data-lh-armed] [data-lh-row] {
    opacity: 0;
  }
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lh {
    --lh-headline-size: 3rem;
    padding-top: 3.2rem;
    padding-bottom: 3.25rem;
  }

  .lh > div {
    gap: 1.4rem;
  }

  .lh-sub {
    max-width: 30rem;
    margin-top: 0.7rem;
    font-size: 0.95rem;
    line-height: 1.45;
  }

  .lh-ctas {
    margin-top: 1rem;
  }

  .lh-ctas > * {
    min-height: 2.45rem;
    padding-inline: 1.15rem;
    font-size: 0.9rem;
  }

  .lh-channels-wrap {
    display: none;
  }

  .lh-clusters {
    margin-top: 1rem;
  }

  .lh-mock-card {
    padding: 0.75rem;
    border-radius: 1rem;
  }

  .lh-mock-card > .relative.flex {
    padding-bottom: 0.6rem;
  }

  .lh-palette {
    gap: 0.3rem;
    margin-top: 0.5rem;
    padding: 0.35rem;
  }

  .lh-chip {
    min-height: 1.55rem;
    padding: 0.25rem 0.45rem;
    font-size: 0.58rem;
  }

  .lh-row {
    --lh-row-body-h: 2.65rem;
  }

  .lh-row > div:first-child {
    height: 0.95rem;
    margin-bottom: 0.15rem;
  }

  .lh-row label {
    font-size: 0.58rem;
  }

  .lh-row-body {
    border-radius: 0.65rem;
    font-size: 0.8rem;
  }

  [data-lh-canvas] {
    margin-top: 0.55rem;
  }

  [data-lh-canvas] > :not([hidden]) ~ :not([hidden]) {
    margin-top: 0.32rem;
  }

  .lh-sig-image {
    height: 1.95rem;
  }

  .lh-mock-submit-row {
    margin-top: 0.45rem;
  }

  .lh-mock-submit,
  .lh-mock-submit-secondary {
    border-radius: 0.8rem;
    min-height: 2.2rem;
    padding-top: 0.45rem;
    padding-bottom: 0.45rem;
    font-size: 0.75rem;
  }
}

@media (min-width: 1024px) and (max-height: 740px) {
  .lh {
    --lh-headline-size: 2.75rem;
    padding-top: 2.6rem;
    padding-bottom: 2.75rem;
  }

  .lh-row {
    --lh-row-body-h: 2.45rem;
  }

  .lh-palette .lh-chip:nth-child(n + 10) {
    display: none;
  }
}
</style>
