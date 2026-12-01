<template>
  <footer
    class="site-footer border-t border-ink-100 bg-surface-muted text-ink-600"
    :aria-labelledby="headingId"
  >
    <h2
      :id="headingId"
      class="sr-only"
    >
      {{ appName }} — ניווט ומידע כללי
    </h2>

    <div class="mx-auto w-full max-w-7xl px-5 py-12 sm:px-6 lg:px-10 lg:py-14">
      <div
        class="grid gap-10"
        :class="compact ? '' : 'lg:grid-cols-[minmax(230px,1fr)_minmax(0,3fr)] lg:gap-14'"
      >
        <!-- Brand -->
        <div class="max-w-sm">
          <NuxtLink
            :to="brandHomeTo"
            class="inline-flex items-center gap-2 hover:no-underline"
          >
            <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-white ring-1 ring-ink-100 shadow-sm">
              <img
                src="/img/logo-96.png"
                alt=""
                aria-hidden="true"
                class="h-5 w-5 object-contain"
                width="20"
                height="20"
                loading="lazy"
                decoding="async"
              >
            </span>
            <span class="text-base font-semibold tracking-tight text-ink-900">{{ appName }}</span>
          </NuxtLink>

          <p class="mt-4 text-sm leading-6 text-ink-500">
            {{ formyDescription }}
          </p>

          <ul
            class="mt-5 flex items-center gap-2"
            aria-label="הפרופילים החברתיים של Formy"
          >
            <li
              v-for="profile in socialProfiles"
              :key="profile.key"
            >
              <a
                :href="profile.url"
                :aria-label="`${appName} ${profile.linkText} (נפתח בכרטיסייה חדשה)`"
                :title="`${appName} ${profile.linkText}`"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-ink-200/70 bg-white text-ink-500 transition-colors duration-200 hover:border-brand-300 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
              >
                <svg
                  viewBox="0 0 24 24"
                  class="h-[18px] w-[18px]"
                  fill="currentColor"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path :d="socialIconPaths[profile.key]" />
                </svg>
              </a>
            </li>
            <li>
              <a
                :href="supportEmailUrl"
                :aria-label="`שליחת מייל לתמיכה של ${appName}`"
                :title="`שליחת מייל לתמיכה של ${appName}`"
                class="inline-flex h-9 w-9 items-center justify-center rounded-full border border-ink-200/70 bg-white text-ink-500 transition-colors duration-200 hover:border-brand-300 hover:text-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
              >
                <svg
                  viewBox="0 0 24 24"
                  class="h-[18px] w-[18px]"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                  focusable="false"
                >
                  <rect
                    x="2.75"
                    y="4.75"
                    width="18.5"
                    height="14.5"
                    rx="2.5"
                  />
                  <path d="m3.5 7.5 8.5 5.5 8.5-5.5" />
                </svg>
              </a>
            </li>
          </ul>
        </div>

        <!-- Sitewide navigation -->
        <nav
          v-if="!compact"
          class="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3"
          aria-label="ניווט בתחתית האתר"
        >
          <div
            v-for="group in linkGroups"
            :key="group.title"
          >
            <p
              :id="`${headingId}-${group.id}`"
              class="text-sm font-semibold text-ink-900"
            >
              {{ group.title }}
            </p>
            <ul
              class="mt-3 space-y-1"
              :aria-labelledby="`${headingId}-${group.id}`"
            >
              <li
                v-for="link in group.links"
                :key="link.to"
              >
                <NuxtLink
                  :to="link.to"
                  :lang="link.lang"
                  :dir="link.lang ? 'ltr' : undefined"
                  class="inline-flex min-h-8 items-center text-sm leading-6 text-ink-500 transition-colors duration-200 hover:text-brand-600 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded-sm"
                >
                  {{ link.label }}
                </NuxtLink>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <!-- Legal / meta bar -->
      <div class="mt-10 border-t border-ink-200/60 pt-6">
        <div class="flex flex-col gap-4 text-xs text-ink-500 lg:flex-row lg:items-center lg:justify-between">
          <div class="leading-6">
            <p>
              © {{ year }} {{ appName }} מבית CodePal · כל הזכויות שמורות.
            </p>
            <!--
              The operator, in English, on every page (the compact footer
              too): Meta approves the WhatsApp display name "Formy by CodePal"
              only when the site states the relationship and links the
              business it verified, CodePal at codepal.ai (data/formy-entity.js).
              The link is there for readers and for that check, not to pass
              ranking from every page to another property of the same owner,
              so it is nofollow (Google's link-spam policy). /about keeps the
              one followed link to the operator.
            -->
            <p>
              <span
                lang="en"
                dir="ltr"
              >
                {{ FORMY_BY_OPERATOR_EN }} — {{ FORMY_NAME }} is a product of
                <a
                  :href="FORMY_OPERATOR_URL"
                  rel="nofollow noopener"
                  class="text-ink-500 underline underline-offset-2 hover:text-ink-800"
                >{{ FORMY_OPERATOR_NAME }}</a>.
              </span>
            </p>
          </div>

          <ul class="flex flex-wrap items-center gap-x-5 gap-y-1">
            <li v-if="!isSupportExcludedRoute(route)">
              <button
                type="button"
                class="inline-flex min-h-11 items-center text-brand-700 hover:underline focus-visible:outline-2 focus-visible:outline-brand-600"
                @click="support.open()"
              >
                {{ $t('support.launcher') }}
              </button>
            </li>
            <li
              v-for="item in legalLinks"
              :key="item.to"
            >
              <NuxtLink
                :to="item.to"
                class="inline-flex min-h-8 items-center text-ink-500 transition-colors duration-200 hover:text-ink-800 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded-sm"
              >
                {{ item.label }}
              </NuxtLink>
            </li>
            <li>
              <button
                type="button"
                class="inline-flex min-h-8 items-center transition-colors duration-200 hover:text-ink-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded-sm"
                @click="openPreferences"
              >
                הגדרות פרטיות
              </button>
            </li>
            <li v-if="showVersion && version">
              <span class="font-mono text-ink-500">גרסה {{ shortVersion }}</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </footer>
</template>

<script setup>
import { computed, useId } from 'vue'
import {
  FORMY_BY_OPERATOR_EN,
  FORMY_DESCRIPTION_HE,
  FORMY_NAME,
  FORMY_OPERATOR_NAME,
  FORMY_OPERATOR_URL,
} from '~/data/formy-entity.js'
import { SOCIAL_PROFILES } from '~/data/social-profiles.js'
import opnformConfig from '~/opnform.config.js'
import { isSupportExcludedRoute } from '~/lib/support.js'

defineProps({
  // `compact` drops the six-group link block and keeps brand + legal only.
  // Used on non-indexable surfaces (auth, post-checkout, form 404) where the
  // sitewide link farm is noise rather than a crawl signal.
  compact: { type: Boolean, default: false },
  // Build hash — only meaningful inside the app shell, never on marketing pages.
  showVersion: { type: Boolean, default: false },
})

const runtimeConfig = useRuntimeConfig()
const route = useRoute()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const supportEmailUrl = opnformConfig.links.support_email
const socialProfiles = SOCIAL_PROFILES
// The entity's one-line description, the same sentence as the Organization
// JSON-LD (data/formy-entity.js), so every page shows what the markup says.
const formyDescription = FORMY_DESCRIPTION_HE
const { openPreferences } = useCookieConsent()
const support = useSupport()

// Unique per instance so the ids stay valid if a page ever renders two footers.
const headingId = `site-footer-${useId()}`

const { data: user } = useAuth().user()
const brandHomeTo = computed(() => (user.value ? { name: 'home' } : { name: 'index' }))

const version = useFeatureFlagRef('version')
// The flag carries a full 40-char git SHA; a 7-char prefix is the readable form
// and still unambiguous for a support conversation.
const shortVersion = computed(() => String(version.value || '').slice(0, 7))

// Resolved once on the server and replayed from the payload on the client, so
// the first client render is byte-identical to the SSR output.
const year = useState('site-footer-year', () => new Date().getFullYear())

// Brand-mark paths, inlined so the footer costs no extra request and the icons
// inherit `currentColor` for the hover state.
const socialIconPaths = {
  youtube: 'M23.5 6.19a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.5A3.02 3.02 0 0 0 .5 6.19C0 8.07 0 12 0 12s0 3.93.5 5.81a3.02 3.02 0 0 0 2.12 2.14c1.88.5 9.38.5 9.38.5s7.5 0 9.38-.5a3.02 3.02 0 0 0 2.12-2.14C24 15.93 24 12 24 12s0-3.93-.5-5.81M9.55 15.57V8.43L15.82 12z',
  facebook: 'M14.05 21.5v-8.2h2.77l.42-3.21h-3.19V8.03c0-.93.26-1.56 1.59-1.56h1.7V3.6a22.9 22.9 0 0 0-2.48-.13c-2.45 0-4.13 1.5-4.13 4.25v2.37H8.75v3.21h2.98v8.2z',
  linkedin: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z',
  instagram: 'M12 2.75c-2.51 0-2.82.01-3.8.06-.99.04-1.66.2-2.25.43a4.5 4.5 0 0 0-1.63 1.06 4.5 4.5 0 0 0-1.06 1.63c-.23.59-.39 1.26-.43 2.25-.05.98-.06 1.29-.06 3.8s.01 2.82.06 3.8c.04.99.2 1.66.43 2.25a4.5 4.5 0 0 0 1.06 1.63 4.5 4.5 0 0 0 1.63 1.06c.59.23 1.26.39 2.25.43.98.05 1.29.06 3.8.06s2.82-.01 3.8-.06c.99-.04 1.66-.2 2.25-.43a4.68 4.68 0 0 0 2.69-2.69c.23-.59.39-1.26.43-2.25.05-.98.06-1.29.06-3.8s-.01-2.82-.06-3.8c-.04-.99-.2-1.66-.43-2.25a4.5 4.5 0 0 0-1.06-1.63 4.5 4.5 0 0 0-1.63-1.06c-.59-.23-1.26-.39-2.25-.43-.98-.05-1.29-.06-3.8-.06m0 1.67c2.47 0 2.76.01 3.73.05.9.04 1.39.19 1.71.32.43.17.74.37 1.06.69.32.32.52.63.69 1.06.13.32.28.81.32 1.71.04.97.05 1.26.05 3.73s-.01 2.76-.05 3.73c-.04.9-.19 1.39-.32 1.71-.17.43-.37.74-.69 1.06-.32.32-.63.52-1.06.69-.32.13-.81.28-1.71.32-.97.04-1.26.05-3.73.05s-2.76-.01-3.73-.05c-.9-.04-1.39-.19-1.71-.32a2.85 2.85 0 0 1-1.06-.69 2.85 2.85 0 0 1-.69-1.06c-.13-.32-.28-.81-.32-1.71-.04-.97-.05-1.26-.05-3.73s.01-2.76.05-3.73c.04-.9.19-1.39.32-1.71.17-.43.37-.74.69-1.06.32-.32.63-.52 1.06-.69.32-.13.81-.28 1.71-.32.97-.04 1.26-.05 3.73-.05m0 2.83a4.75 4.75 0 1 0 0 9.5 4.75 4.75 0 0 0 0-9.5m0 7.83a3.08 3.08 0 1 1 0-6.16 3.08 3.08 0 0 1 0 6.16m6.05-8.02a1.11 1.11 0 1 1-2.22 0 1.11 1.11 0 0 1 2.22 0',
}

// The legal and policy pages, in the meta bar at the very bottom, where users
// look for them. `compact` keeps this bar when it drops the groups, so the
// policies stay one Tab away on auth and checkout screens too, and none of
// them repeats in the groups above.
// Declared before the sitemap columns on purpose: site-footer-navigation.test.ts
// reads every `to:` target from the column declaration to the end of the file
// and asserts the set is duplicate-free.
const legalLinks = [
  { to: '/privacy-policy', label: 'מדיניות פרטיות' },
  { to: '/terms-conditions', label: 'תנאים והגבלות' },
  { to: '/refund-policy', label: 'מדיניות החזר כספי' },
  { to: '/security-policy', label: 'מדיניות אבטחה' },
  { to: '/accessibility-statement', label: 'הצהרת נגישות' },
]

// Six groups, each one job (SEO + GEO plan item #11, 2026-10-17): the product
// and its hubs; the two flagship jobs, signing and government forms; who
// Formy is for; where to learn and get help; and the company. The header menu
// (data/site-navigation.js) carries the same hubs, and the HTML sitemap
// (/sitemap) every page. Every target is a live, indexable URL in the
// sitemap except the licence notice, which is noindexed on purpose. Pages
// the digital-signature consolidation audit queued for a 301 merge —
// /solutions/digital-signature and /solutions/digital-signature-for-business,
// both answering 301 to /features/digital-signature now — are deliberately
// absent, see
// docs/seo/audits/2026-07-30/seo-master-board-2026-07-30-row-1/url-mapping.csv.
const linkGroups = [
  {
    id: 'product',
    title: 'המוצר',
    links: [
      { to: '/features', label: 'יכולות המערכת' },
      { to: '/templates', label: 'תבניות טפסים' },
      { to: '/integrations', label: 'אינטגרציות' },
      { to: '/pricing', label: 'מחירים' },
      { to: '/compare', label: 'השוואת מערכות טפסים' },
      { to: '/changelog', label: 'מה חדש ב-Formy' },
    ],
  },
  {
    id: 'signature',
    title: 'חתימה דיגיטלית',
    links: [
      { to: '/features/digital-signature', label: 'חתימה דיגיטלית לטפסים' },
      { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה' },
      { to: '/tools/signature-maker', label: 'יצירת חתימה דיגיטלית' },
      { to: '/tools/signature-verification', label: 'בדיקת חתימה דיגיטלית' },
      { to: '/blog/free-digital-signature', label: 'חתימה דיגיטלית חינם' },
    ],
  },
  {
    id: 'gov',
    title: 'טפסים ממשלתיים',
    links: [
      { to: '/templates/israeli-government-forms', label: 'טפסים ממשלתיים' },
      { to: '/templates/form-101', label: 'טופס 101' },
      { to: '/templates/form-116', label: 'טופס 116' },
      { to: '/blog/digital-stamp-guide', label: 'יצירת חותמת דיגיטלית' },
      { to: '/tools', label: 'כלים ומחשבונים' },
    ],
  },
  {
    id: 'solutions',
    title: 'פתרונות',
    links: [
      { to: '/solutions', label: 'פתרונות לפי תחום ומשימה' },
      { to: '/solutions/digital-forms', label: 'טפסים דיגיטליים' },
      { to: '/compare/google-forms', label: 'חלופה לגוגל פורמס' },
      { to: '/templates/industries/human_resources_forms', label: 'טפסי HR וגיוס' },
    ],
  },
  {
    id: 'learn',
    title: 'מדריכים ועזרה',
    links: [
      { to: '/help', label: 'מרכז העזרה' },
      { to: '/guides', label: 'מדריכי תהליך מקצה לקצה' },
      { to: '/videos', label: 'סרטוני הדרכה' },
      { to: '/blog', label: 'בלוג ומדריכים' },
      { to: '/developers', label: 'תיעוד למפתחים: API ו-Webhooks' },
    ],
  },
  {
    id: 'company',
    title: 'Formy',
    links: [
      { to: '/about', label: 'אודות ועובדות' },
      // The one English page: its label is English, and says so.
      { to: '/hebrew-form-builder', label: 'Formy in English', lang: 'en' },
      { to: '/authors/tomer-gal', label: 'תומר גל, כותב התוכן' },
      { to: '/editorial-policy', label: 'מדיניות תוכן' },
      { to: '/partners', label: 'תוכנית השותפים' },
      { to: '/partners/terms', label: 'תנאי תוכנית השותפים' },
      { to: '/sitemap', label: 'מפת האתר' },
      { to: '/open-source', label: 'רישיון וקוד פתוח' },
    ],
  },
]
</script>
