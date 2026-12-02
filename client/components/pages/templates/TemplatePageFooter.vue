<template>
  <div class="template-page-footer-wrapper">
    <!--
      LandingContact is mounted above the footer on every /templates/* page
      so prospects can request a custom build from any template surface
      without scrolling away from the relevant context.
    -->
    <LandingContact
      :app-name="appName"
      :primary-cta="primaryCta"
      :cta-with-ref="ctaWithRef"
    />

    <section
      class="relative overflow-hidden border-t border-ink-100/80 bg-gradient-to-b from-white to-surface-sunken/70 text-ink-700"
      aria-label="המשך העבודה עם תבניות Formy"
    >
    <div
      class="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(37,99,235,0.07),transparent_28%),radial-gradient(circle_at_left,rgba(251,191,36,0.06),transparent_32%)]"
      aria-hidden="true"
    />

    <div class="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <section class="surface-glass rounded-[2rem] border border-ink-100/80 p-6 shadow-[0_18px_60px_-30px_rgba(15,23,42,0.18)] sm:p-8 lg:p-10">
        <div class="grid gap-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.7fr)] lg:items-end">
          <div>
            <div class="inline-flex items-center gap-3 rounded-full border border-ink-100 bg-white px-4 py-2 text-sm font-semibold text-ink-700 shadow-sm">
              <span class="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.55)]" />
              תבניות {{ appName }}
            </div>

            <h2 class="mt-5 max-w-3xl text-3xl font-semibold leading-tight tracking-tight text-ink-900 sm:text-4xl">
              {{ ctaTitle }}
            </h2>

            <p class="mt-4 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
              {{ ctaDescription }}
            </p>

            <p v-if="hasEmployerContext" class="mt-4 max-w-2xl text-sm leading-7 text-ink-600">
              מנהלים תהליך חוזר עבור עובדים?
              <NuxtLink
                to="/templates/industries/human_resources_forms"
                class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >
                התחילו מטופס קליטה ללא חתימה, והוסיפו מסמכים נפרדים רק לפי הצורך.
              </NuxtLink>
            </p>

            <div class="mt-7 flex flex-wrap items-center gap-3">
              <NuxtLink
                :to="primaryCta.to"
                class="inline-flex items-center justify-center rounded-full bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-transform duration-200 hover:-translate-y-0.5 hover:bg-brand-700"
              >
                {{ primaryCta.label }}
              </NuxtLink>

              <NuxtLink
                to="/templates"
                class="inline-flex items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 transition-colors duration-200 hover:border-brand-300 hover:text-brand-700"
              >
                לעוד תבניות מקצועיות
              </NuxtLink>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <article
              v-for="pillar in pillars"
              :key="pillar.title"
              class="rounded-2xl border border-ink-100 bg-white p-4 shadow-sm"
            >
              <p class="text-xs font-semibold uppercase tracking-[0.22em] text-brand-700">
                {{ pillar.eyebrow }}
              </p>
              <h3 class="mt-3 text-base font-semibold text-ink-900">
                {{ pillar.title }}
              </h3>
              <p class="mt-2 text-sm leading-6 text-ink-600">
                {{ pillar.body }}
              </p>
            </article>
          </div>
        </div>
      </section>

      <nav
        class="mt-10 grid gap-8 border-t border-ink-100 pt-10 sm:grid-cols-2 lg:grid-cols-3"
        aria-label="ניווט מהיר באזור התבניות"
      >
        <div
          v-for="section in sections"
          :key="section.title"
        >
          <p
            :id="`template-footer-${section.id}`"
            class="text-xs font-semibold uppercase tracking-wide text-ink-900"
          >
            {{ section.title }}
          </p>

          <ul
            class="mt-4 space-y-2 text-sm text-ink-600"
            :aria-labelledby="`template-footer-${section.id}`"
          >
            <li
              v-for="link in section.links"
              :key="link.label"
            >
              <NuxtLink
                :to="link.to"
                class="group inline-flex min-h-8 items-center gap-2 text-ink-600 transition-colors duration-200 hover:text-brand-700 hover:no-underline"
              >
                <span>{{ link.label }}</span>
                <LandingIcon
                  name="arrowLeft"
                  class="h-3.5 w-3.5 text-ink-300 transition-transform duration-200 group-hover:-translate-x-0.5"
                />
              </NuxtLink>
            </li>
          </ul>
        </div>
      </nav>
    </div>
    </section>

    <!--
      One footer per page: the sitewide chrome (brand, socials, sitemap columns,
      legal bar) lives in <SiteFooter>. `ROUTE_NAMES_WITH_OWN_FOOTER` keeps
      layouts/default.vue from mounting a second copy on these routes.
    -->
    <SiteFooter />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import LandingContact from '~/components/landing/LandingContact.vue'
import { TEMPLATE_DETAIL_REF, normalizeTemplateRef } from '~/lib/auth/template-intent'

const props = defineProps({
  templateSlug: {
    type: String,
    default: '',
  },
  templateName: {
    type: String,
    default: '',
  },
  // The slug this footer's per-template copy below is selected by, when it
  // differs from templateSlug: empty for a Formy-owned template, which
  // renders from its own files alone (lib/templates/legacy-template-package.js).
  legacySlug: {
    type: String,
    default: null,
  },
})

const packageSlug = computed(() => props.legacySlug ?? props.templateSlug)

const runtimeConfig = useRuntimeConfig()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')

const hasEmployerContext = computed(() => [
  'employee-onboarding-form-template',
  'employment-agreement-form-template',
  'employment-confirmation-letter-template',
  'work-log-form-template',
].includes(packageSlug.value))

const ctaTitle = computed(() => (
  packageSlug.value === 'form-101'
    ? 'צריכים גם איסוף פרטי קליטה רגילים?'
    : packageSlug.value === 'medical-history-questionnaire-template'
      ? 'שאלון היסטוריה רפואית לדוגמה — לא אישור לשימוש קליני.'
      : props.templateSlug
        ? 'התחילו מהתבנית שבחרתם, וסיימו עם חוויית מילוי שנראית כמו מוצר אמיתי.'
        : 'תנו למאגר התבניות שלכם סיום שמרגיש כמו מוצר, לא כמו עוד עמוד שיווקי.'
))

const ctaDescription = computed(() => (
  packageSlug.value === 'form-101'
    ? 'ה-PDF הרשמי נשאר חינמי. טופס הקליטה ב-Formy אוסף פרטי קליטה רגילים, ללא חתימה, בלי מסמכי מס ובלי תיק עובד אוטומטי.'
    : packageSlug.value === 'medical-history-questionnaire-template'
      ? 'התבנית כוללת שדות רפואיים. עיון או שכפול לצורך בדיקה נעשים בנתונים פיקטיביים בלבד; אין לאסוף מידע של מטופלים ללא בדיקת התאמת השירות ואישור מקצועיים מראש.'
      : props.templateName
        ? `"${props.templateName}" היא רק נקודת ההתחלה. שכפלו, עדכנו שדות, מיתוג והזרימה העסקית, ופרסמו טופס שמרגיש מדויק למותג שלכם.`
        : 'בחרו תבנית, התאימו עברית, לוגיקה וחיבורים, ועלו לאוויר מהר עם עיצוב שנותן ביטחון כבר מהמסך הראשון.'
))

const { data: user } = useAuth().user()
const { isLocalActorMode } = useCurrentActor()
const showAuthenticatedCtas = useMarketingCtaAuth({
  isAuthenticated: computed(() => Boolean(user.value)),
  isLocalActorMode,
})
const ctaUser = computed(() => showAuthenticatedCtas.value ? user.value : null)
const internalNavigationRef = useInternalNavigationRef()
const navigationTemplateRef = computed(() => normalizeTemplateRef(internalNavigationRef.value))
// Signed out with a template, it opens in the guest editor straight away (the
// account comes at publish), the same as the page's own CTAs.
const primaryTarget = ref => (packageSlug.value === 'form-101' ? '/templates/industries/human_resources_forms' : {
  name: ctaUser.value ? 'forms-create' : (props.templateSlug ? 'forms-create-guest' : 'register'),
  query: {
    ...(props.templateSlug ? { template: props.templateSlug } : {}),
    ...(ref ? { ref } : {}),
  },
})
const primaryCta = computed(() => ({
  label: packageSlug.value === 'form-101'
    ? 'למעסיקים: קליטה בנפרד מטופס 101'
    : packageSlug.value === 'medical-history-questionnaire-template'
      ? 'המשך לשכפול התבנית לצורך בדיקה'
      : props.templateSlug ? 'שכפול התבנית והתחלה' : 'פתיחת חשבון והתחלה',
  // On a template's own page a visitor with no internal ref (e.g. from
  // search) is attributed to the template page itself.
  to: primaryTarget(navigationTemplateRef.value || (props.templateSlug ? TEMPLATE_DETAIL_REF : null)),
}))

// Keep public editorial URLs clean; private signup links retain their bounded ref.
// The contact CTA names itself unless an internal ref led here.
const ctaWithRef = (refName) => {
  const base = primaryTarget(navigationTemplateRef.value)
  if (typeof base === 'string') {
    const [path, search = ''] = base.split('?')
    return { path, query: Object.fromEntries(new URLSearchParams(search)), state: { ref: refName } }
  }
  return { ...base, query: { ...(base.query || {}), ref: base.query?.ref || refName } }
}

const pillars = [
  {
    eyebrow: 'עברית',
    title: 'עברית שמרגישה טבעית',
    body: 'טקסט, יישור וזרימה שמתחילים נכון למותגים מקומיים ולצוותים בישראל.',
  },
  {
    eyebrow: 'מותג',
    title: 'מותג ולא רק טופס',
    body: 'צבעים, ניסוח, היררכיה וקריאות שמרגישים כמו חלק מהחברה שלכם.',
  },
  {
    eyebrow: 'תהליך',
    title: 'מוכנים לאוטומציה',
    body: 'תבניות שמספקות בסיס טוב לחיבורים, התראות ותהליכי המשך מסודרים.',
  },
]

// Contextual, template-specific links. The sitewide sitemap columns live in
// <SiteFooter> below, so this block stays short and stays on-topic for the
// /templates/* surfaces it renders on.
const sections = [
  {
    id: 'quick-nav',
    title: 'ניווט מהיר',
    links: [
      { label: 'מאגר התבניות', to: '/templates' },
      { label: 'טופס 101 PDF להורדה', to: '/templates/form-101' },
      { label: 'טפסים ממשלתיים', to: '/templates/israeli-government-forms' },
      { label: 'מחירים', to: '/pricing' },
    ],
  },
  {
    id: 'solutions',
    title: 'פתרונות',
    links: [
      { label: 'טפסי HR וגיוס', to: '/templates/industries/human_resources_forms' },
      { label: 'טפסים דיגיטליים', to: '/solutions/digital-forms' },
      { label: 'חלופה לגוגל פורמס', to: '/compare/google-forms' },
    ],
  },
  {
    id: 'resources',
    title: 'משאבים',
    links: [
      { label: 'יכולות המערכת', to: '/features' },
      { label: 'חתימה דיגיטלית לטפסים', to: '/features/digital-signature' },
      { label: 'בלוג ומדריכים', to: '/blog' },
      { label: 'כלים ומחשבונים', to: '/tools' },
    ],
  },
]

</script>