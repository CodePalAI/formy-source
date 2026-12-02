<template>
  <!--
    Hebrew, right to left, on every page, including the English developer
    docs, whose document is lang="en" dir="ltr". `formy-light-sheet` keeps
    the white sheet's ink light-themed inside the dark admin console.
  -->
  <section
    v-if="shouldShow"
    ref="bannerElement"
    lang="he"
    dir="rtl"
    class="formy-light-sheet fixed inset-x-0 bottom-0 z-[70] border-t border-ink-200 bg-white shadow-[0_-12px_32px_-24px_rgb(22_32_68/0.45)]"
    role="dialog"
    aria-labelledby="cookie-consent-title"
    aria-describedby="cookie-consent-description"
    :data-compact="compact && !customizing ? '' : undefined"
    :data-customizing="customizing ? '' : undefined"
  >
      <div
        class="consent-frame mx-auto max-w-7xl px-4 sm:px-6 lg:px-10"
        :class="customizing ? 'py-5' : 'pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:py-3'"
      >
        <!--
          The first-visit sheet is compact: it must leave a phone's sign-up
          form and its action in view, so the title runs into the text and the
          three choices share one row. Same words, same three choices.
          With little room (large text, a short screen) it would still fill
          more than about 40% of the screen: the explanation then waits behind
          "פרטים", and the title and the three choices stay in view.
        -->
        <div
          v-if="!customizing"
          class="consent-summary flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between lg:gap-8"
        >
          <div class="consent-intro max-w-3xl text-xs leading-[1.125rem] text-ink-600 sm:text-sm sm:leading-5">
            <h2 id="cookie-consent-title" class="inline text-xs leading-[1.125rem] font-semibold text-ink-950 sm:text-sm sm:leading-5">
              הבחירה שלכם לגבי מדידה ופרסום
            </h2>
            <button
              v-if="compact"
              type="button"
              class="consent-details-toggle items-center justify-center gap-1 rounded-lg text-xs font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:text-sm"
              :aria-expanded="detailsOpen ? 'true' : 'false'"
              aria-controls="cookie-consent-description"
              data-testid="cookie-consent-details-toggle"
              @click="detailsOpen = !detailsOpen"
            >
              פרטים
              <UIcon name="i-lucide-chevron-down" class="consent-details-chevron size-4 shrink-0" aria-hidden="true" />
            </button>
            <p
              id="cookie-consent-description"
              ref="descriptionElement"
              class="consent-description inline"
              :class="{ 'is-open': compact && detailsOpen }"
              :style="compact && detailsOpen && detailsMax ? { '--consent-details-max': detailsMax } : undefined"
              :tabindex="compact && detailsOpen && detailsScrollable ? 0 : undefined"
            >
              עוגיות הכרחיות מפעילות את Formy. עוגיות נוספות עוזרות לנו להבין שימוש ולמדוד קמפיינים.
              <!-- One line: a line break between "ב" and the link rendered "ב מדיניות הפרטיות ." -->
              אפשר לבחור עכשיו ולשנות את הבחירה בכל עת ב<NuxtLink :to="{ name: 'privacy-policy', hash: '#cookies' }" :prefetch="false" class="font-medium text-brand-700 underline underline-offset-2">מדיניות הפרטיות</NuxtLink>.
            </p>
          </div>

          <div class="consent-choices grid shrink-0 grid-cols-[1fr_1fr_auto] gap-2 sm:flex sm:flex-wrap lg:justify-end">
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:px-5"
              @click="acceptAll"
            >
              אישור הכול
            </button>
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg border border-ink-300 bg-white px-3 py-2 text-sm font-semibold text-ink-800 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:px-5"
              @click="acceptNecessaryOnly"
            >
              הכרחיות בלבד
            </button>
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-lg px-2.5 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:px-4"
              @click="openCustomize"
            >
              התאמה אישית
            </button>
          </div>
        </div>

        <div v-else class="space-y-5">
          <div class="flex items-start justify-between gap-4">
            <div>
              <h2 id="cookie-consent-title" class="text-base font-semibold text-ink-950">
                הגדרות פרטיות
              </h2>
              <p id="cookie-consent-description" class="mt-1 text-sm leading-6 text-ink-600">
                עוגיות הכרחיות פעילות תמיד. שאר הקטגוריות נתונות לבחירתכם.
              </p>
            </div>
            <button
              v-if="hasDecision"
              type="button"
              class="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-50 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              aria-label="סגירת הגדרות פרטיות"
              @click="closePreferences"
            >
              <UIcon name="i-lucide-x" class="size-5" aria-hidden="true" />
            </button>
          </div>

          <div class="grid gap-3 md:grid-cols-3">
            <div class="rounded-lg border border-ink-200 bg-ink-50 p-4">
              <div class="flex items-center justify-between gap-4">
                <span class="text-sm font-semibold text-ink-900">הכרחיות</span>
                <span class="text-xs font-semibold text-ink-500">פעילות תמיד</span>
              </div>
              <p class="mt-2 text-sm leading-6 text-ink-600">
                התחברות, אבטחה, סליקה, שמירת העדפות, וזיהוי חד-פעמי של הדף שממנו הגעתם — נתון פנימי
                שנשמר אצלנו בלבד, אינו מועבר לצד שלישי ואינו משמש לפרסום.
              </p>
            </div>

            <label class="cursor-pointer rounded-lg border border-ink-200 p-4 hover:border-brand-300">
              <span class="flex items-center justify-between gap-4">
                <span class="text-sm font-semibold text-ink-900">אנליטיקה</span>
                <input v-model="draftAnalytics" type="checkbox" class="size-5 accent-brand-600">
              </span>
              <span class="mt-2 block text-sm leading-6 text-ink-600">מדידת שימוש, שיפור המוצר וכלי משוב באמצעות GTM, PostHog, Clarity, Amplitude ו-FeatureBase.</span>
            </label>

            <label class="cursor-pointer rounded-lg border border-ink-200 p-4 hover:border-brand-300">
              <span class="flex items-center justify-between gap-4">
                <span class="text-sm font-semibold text-ink-900">פרסום ומדידת קמפיינים</span>
                <input v-model="draftMarketing" type="checkbox" class="size-5 accent-brand-600">
              </span>
              <span class="mt-2 block text-sm leading-6 text-ink-600">מדידת ביקורים וייחוס לקמפיינים באמצעות Google Ads ו-Meta.</span>
            </label>
          </div>

          <div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center rounded-lg border border-ink-300 bg-white px-5 py-2.5 text-sm font-semibold text-ink-800 hover:bg-ink-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              @click="acceptNecessaryOnly"
            >
              הכרחיות בלבד
            </button>
            <button
              type="button"
              class="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              @click="saveCustom"
            >
              שמירת הבחירה
            </button>
          </div>
        </div>
      </div>
  </section>
</template>

<script setup>
import { useElementSize, useWindowSize } from '@vueuse/core'
import {
  COOKIE_PREFERENCES_EVENT,
  cookieConsentChanged,
} from '~/lib/privacy/cookie-consent.js'

const isIframe = useIsIframe()
const {
  preferences,
  preferencesOpen,
  hasDecision,
  save,
  closePreferences,
} = useCookieConsent()

const customizing = ref(false)
const dismissed = ref(hasDecision.value)
const draftAnalytics = ref(false)
const draftMarketing = ref(false)
const shouldShow = computed(() => !isIframe && (!dismissed.value || preferencesOpen.value))
const bannerElement = ref(null)
// The border box: the sheet's top border is part of what covers the page.
const { height: bannerHeight } = useElementSize(bannerElement, undefined, { box: 'border-box' })
const consentHeight = useState('cookie-consent-height', () => 0)
watch([bannerHeight, shouldShow], ([height, visible]) => {
  consentHeight.value = visible ? height : 0
}, { immediate: true, flush: 'post' })

// While the sheet shows, `html[data-cookie-sheet]` (css/app.css) leaves room
// for it at the end of the page, so the last links can scroll clear of it,
// and keeps a focused control above it rather than under it. Not on a public
// form (/forms/...), where the extra room showed as a blank band below a
// full-page form.
const route = useRoute()
const onPublicForm = computed(() => /^\/forms\//.test(route.path || ''))
function setPageClearance(height) {
  if (!import.meta.client) return
  const root = document.documentElement
  if (height > 0) {
    root.style.setProperty('--cookie-sheet-height', `${Math.ceil(height)}px`)
    root.setAttribute('data-cookie-sheet', '')
  } else {
    root.removeAttribute('data-cookie-sheet')
    root.style.removeProperty('--cookie-sheet-height')
  }
}
watch([consentHeight, onPublicForm], ([height, publicForm]) => {
  setPageClearance(publicForm ? 0 : height)
}, { immediate: true, flush: 'post' })
onBeforeUnmount(() => {
  consentHeight.value = 0
  setPageClearance(0)
})

// --- Little room: the compact sheet ---------------------------------------------------
//
// Laid out as usual, the first-visit sheet can fill most of a phone with large
// text, or a short screen (75% of a 360×640 phone at 200% text). Then it is
// compact: the title, "פרטים" and the three choices, the explanation behind
// "פרטים", the sheet within about 40% of the screen. Only then: whether it
// needs to be is measured on the sheet as usually laid out (the compact layout
// lifted and restored before the next frame), so it never flickers between the
// two and changes nothing where the sheet fits. Consent itself is untouched.
// A phone always gets the compact bar: even where the usual sheet fits, it
// covered about a fifth of the first screen a new visitor sees.
const SHEET_MAX_SHARE = 0.4
const PHONE_MAX_WIDTH = 640
const compact = ref(false)
const detailsOpen = ref(false)
const detailsMax = ref(null)
const detailsScrollable = ref(false)
const descriptionElement = ref(null)
const { width: viewportWidth, height: viewportHeight } = useWindowSize()

function measureSheet() {
  const sheet = bannerElement.value
  if (!import.meta.client || !sheet || customizing.value) return
  const lifted = sheet.hasAttribute('data-compact')
  if (lifted) sheet.removeAttribute('data-compact')
  const usual = sheet.getBoundingClientRect().height
  if (lifted) sheet.setAttribute('data-compact', '')
  compact.value = window.innerWidth < PHONE_MAX_WIDTH || usual > window.innerHeight * SHEET_MAX_SHARE
  if (!compact.value) detailsOpen.value = false
}

// Open, the explanation takes what is left of the 40% and scrolls in itself, never the choices
function measureDetails() {
  const sheet = bannerElement.value
  const details = descriptionElement.value
  if (!import.meta.client || !sheet || !details || !compact.value || !detailsOpen.value) {
    detailsMax.value = null
    detailsScrollable.value = false
    return
  }
  const rest = sheet.getBoundingClientRect().height - details.getBoundingClientRect().height
  detailsMax.value = `${Math.max(Math.floor(window.innerHeight * SHEET_MAX_SHARE - rest), 0)}px`
  nextTick(() => {
    detailsScrollable.value = details.scrollHeight > details.clientHeight + 1
  })
}

onMounted(() => nextTick(measureSheet))
watch([bannerHeight, viewportWidth, viewportHeight, shouldShow, customizing], () => nextTick(measureSheet), { flush: 'post' })
watch([compact, detailsOpen, bannerHeight, viewportWidth, viewportHeight], () => nextTick(measureDetails), { flush: 'post' })

function syncDraft() {
  draftAnalytics.value = preferences.value?.analytics === true
  draftMarketing.value = preferences.value?.marketing === true
}

function openCustomize() {
  syncDraft()
  customizing.value = true
}

function commitChoice(choice) {
  const previous = preferences.value
  const shouldReload = cookieConsentChanged(previous, choice)
  save(choice)
  dismissed.value = true
  customizing.value = false
  if (shouldReload && import.meta.client) {
    window.location.reload()
  }
}

function acceptAll() {
  commitChoice({ analytics: true, marketing: true })
}

function acceptNecessaryOnly() {
  commitChoice({ analytics: false, marketing: false })
}

function saveCustom() {
  commitChoice({ analytics: draftAnalytics.value, marketing: draftMarketing.value })
}

watch(shouldShow, (visible) => {
  if (!visible) customizing.value = false
  else syncDraft()
}, { immediate: true })

watch(preferencesOpen, (open) => {
  if (open) {
    syncDraft()
    customizing.value = true
  }
})

function handleOpenPreferences() {
  preferencesOpen.value = true
  syncDraft()
  customizing.value = true
}

onMounted(() => window.addEventListener(COOKIE_PREFERENCES_EVENT, handleOpenPreferences))
onBeforeUnmount(() => window.removeEventListener(COOKIE_PREFERENCES_EVENT, handleOpenPreferences))
</script>

<style scoped>
/*
 * The compact first-visit sheet (`data-compact`, set when the sheet as usually
 * laid out would fill more than about 40% of the screen). Its sizes that are
 * not text are in pixels, so large text does not double them: the targets stay
 * at least 44px, the text as large as the visitor asked.
 */
.consent-summary .consent-details-toggle {
  display: none;
}

[data-compact] .consent-frame {
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px));
}

[data-compact] .consent-summary {
  gap: 8px;
}

/* The title and "פרטים" on one row, the explanation (when open) under them */
[data-compact] .consent-intro {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 8px;
  row-gap: 4px;
  max-width: none;
  line-height: 1.35;
}

[data-compact] .consent-intro h2 {
  display: block;
  line-height: 1.35;
}

[data-compact] .consent-details-toggle {
  display: inline-flex;
  min-width: 44px;
  min-height: 44px;
  padding: 4px 8px;
}

[data-compact] .consent-description {
  display: none;
  grid-column: 1 / -1;
}

[data-compact] .consent-description.is-open {
  display: block;
  max-height: max(var(--consent-details-max, 30vh), 4.5em);
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* The house focus token, which forced colors make Highlight */
[data-compact] .consent-description.is-open:focus-visible {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.consent-details-chevron {
  transition: transform 160ms var(--ease-out);
}

[aria-expanded='true'] > .consent-details-chevron {
  transform: rotate(180deg);
}

/* The three choices in a row while they fit, each wrapping onto its own row when not */
[data-compact] .consent-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

[data-compact] .consent-choices > button {
  flex: 1 1 auto;
  min-height: 44px;
  padding: 6px 12px;
  line-height: 1.25;
}

/*
 * The customize view ("התאמה אישית", or the settings reopened from the footer
 * or the policy) is fixed to the screen's bottom edge. With large text or a
 * short screen it grew taller than the screen, and its upper part (the title,
 * the checkboxes) went past the top, out of reach. It is held within the
 * screen, below the top safe area, and scrolls in itself; where it fits it
 * looks as before.
 */
section[data-customizing] {
  max-height: calc(100vh - env(safe-area-inset-top, 0px));
  max-height: calc(100dvh - env(safe-area-inset-top, 0px));
  overflow-y: auto;
  overscroll-behavior: contain;
}

@media (prefers-reduced-motion: reduce) {
  .consent-details-chevron {
    transition: none;
  }
}
</style>
