<template>
  <div dir="rtl" class="features-page bg-surface text-ink-800">
    <section class="features-hero relative isolate overflow-hidden border-b border-ink-100 bg-white" aria-labelledby="features-heading">
      <div class="features-hero-backdrop absolute inset-0 -z-10" aria-hidden="true" />
      <div class="mx-auto max-w-7xl px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
        <div class="max-w-4xl">
          <p class="text-sm font-semibold text-brand-700">
            Formy (פורמי) · מדריך היכולות
          </p>
          <h1 id="features-heading" class="mt-3 text-3xl font-bold tracking-tight text-ink-950 sm:text-5xl lg:leading-tight">
            כל היכולות של Formy (פורמי), לפי מסלול
          </h1>
          <p class="mt-5 max-w-3xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            Formy (פורמי) היא מערכת ישראלית לבניית טפסים דיגיטליים בעברית, עם חתימה אלקטרונית וסבבי אישור. בעמוד הזה {{ capabilityCount }} יכולות שקיימות במוצר היום, בשבעה תחומים. ליד כל יכולת כתוב מה היא עושה, באיזה מסלול היא זמינה ואיפה יש הסבר מלא. מה שעדיין לא זמין מסומן ככזה, ומה ש-Formy לא עושה מופיע בסוף העמוד.
          </p>
          <p class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
            <span>נבדק מול המוצר ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time></span>
            <span aria-hidden="true">·</span>
            <span class="inline-flex items-center gap-2">
              <picture class="flex shrink-0">
                <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
                <img
                  :src="publicAssetUrl(author.photo.avatarJpg)"
                  alt=""
                  width="24"
                  height="24"
                  class="h-6 w-6 rounded-full object-cover"
                  decoding="async"
                  fetchpriority="low"
                >
              </picture>
              <span>
                נכתב על ידי
                <NuxtLink
                  v-if="authorPath"
                  :to="authorPath"
                  class="font-semibold text-brand-700 underline-offset-2 hover:underline"
                >{{ author.name }}</NuxtLink>
                <span v-else class="font-semibold text-ink-800">{{ author.name }}</span>,
                {{ author.role }}
              </span>
            </span>
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="ctaWithRef('features_hero_primary')"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-600 px-6 py-3 text-base font-semibold text-white shadow-[0_14px_32px_-14px_rgba(37,99,235,0.75)] t-fast hover:bg-brand-700 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_hero_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-ink-300 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              מחירים ומכסות
            </NuxtLink>
          </div>
        </div>

        <h2 id="summary-heading" class="mt-12 text-xl font-bold text-ink-950">
          בקצרה: מה אפשר לעשות ב-Formy
        </h2>
        <ul class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-labelledby="summary-heading">
          <li v-for="job in directory.jobs" :key="job.id">
            <a
              :href="`#job-${job.id}`"
              class="group flex h-full flex-col rounded-lg border border-ink-100 bg-white/90 p-4 t-fast hover:border-brand-200 hover:no-underline hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <span class="flex items-center gap-2 text-base font-bold text-ink-950 group-hover:text-brand-700">
                <LandingIcon :name="jobIcons[job.id]" class="h-5 w-5 shrink-0 text-brand-600" />
                {{ job.title }}
              </span>
              <span class="mt-1 text-sm leading-6 text-ink-600">{{ job.summary }}</span>
              <span class="mt-2 text-xs font-semibold text-ink-500">{{ job.rows.length }} יכולות</span>
            </a>
          </li>
        </ul>
      </div>
    </section>

    <nav class="sticky top-[var(--site-navbar-height)] z-30 border-b border-ink-100 bg-white/90 backdrop-blur-xl" aria-label="ניווט בעמוד היכולות">
      <div class="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-5 py-3 sm:px-6 lg:px-10">
        <a
          v-for="section in sectionNav"
          :key="section.id"
          :href="`#${section.id}`"
          class="inline-flex min-h-9 shrink-0 items-center rounded-lg px-3 text-sm font-semibold text-ink-600 t-fast hover:bg-ink-50 hover:text-ink-950 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          {{ section.label }}
        </a>
      </div>
    </nav>

    <section
      v-for="(job, jobIndex) in directory.jobs"
      :id="`job-${job.id}`"
      :key="job.id"
      :class="['features-job scroll-mt-32 px-5 py-14 sm:px-6 sm:py-16 lg:px-10', jobIndex % 2 ? 'bg-surface-muted' : 'bg-white']"
      :aria-labelledby="`job-${job.id}-heading`"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 :id="`job-${job.id}-heading`" class="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            <LandingIcon :name="jobIcons[job.id]" class="h-7 w-7 shrink-0 text-brand-600" />
            {{ job.title }}
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-600">{{ job.intro }}</p>
          <NuxtLink
            v-if="job.hub"
            :to="job.hub.path"
            class="mt-3 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
          >
            {{ job.hub.label }}
            <LandingIcon name="arrowLeft" class="h-4 w-4" />
          </NuxtLink>
        </div>

        <ul class="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" :aria-labelledby="`job-${job.id}-heading`">
          <li
            v-for="row in job.rows"
            :id="`cap-${row.id}`"
            :key="row.id"
            class="features-row flex flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ row.name }}</h3>
            <p class="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
              <span :class="['inline-flex items-center rounded-md px-2 py-1', availabilityClass(row.availability)]">{{ row.availability.label }}</span>
              <span
                v-if="row.availability.trialWithheld"
                class="inline-flex items-center rounded-md bg-ink-50 px-2 py-1 text-ink-600"
              >{{ trialLabel }}</span>
            </p>
            <p class="mt-3 text-sm leading-6 text-ink-700">{{ row.line }}</p>
            <ul v-if="row.details.length" class="mt-3 space-y-1.5 text-xs leading-5 text-ink-600">
              <li v-for="detail in row.details" :key="detail.text" class="flex gap-2">
                <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-300 forced-colors:bg-[CanvasText]" aria-hidden="true" />
                <span>{{ detail.text }}</span>
              </li>
            </ul>
            <NuxtLink
              v-if="row.owner"
              :to="row.owner.path"
              class="mt-auto inline-flex min-h-10 items-center gap-1 self-start pt-4 text-sm font-semibold text-brand-700 hover:underline"
            >
              {{ row.owner.label }}
              <LandingIcon name="arrowLeft" class="h-4 w-4" />
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section id="limits" class="scroll-mt-32 border-y border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="limits-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="limits-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            מה Formy לא עושה, נכון ל-{{ verifiedLabel }}
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-600">
            עוזרי AI ואתרי השוואה מייחסים ל-Formy לפעמים יכולות שאין לה. אלה הנפוצות, ומה עושים במקומן.
          </p>
        </div>
        <ul class="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <li
            v-for="limit in limits"
            :id="`limit-${limit.id}`"
            :key="limit.id"
            class="flex flex-col rounded-lg border border-ink-100 bg-surface-muted p-5"
          >
            <h3 class="text-base font-bold text-ink-950">{{ limit.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ limit.text }}</p>
            <NuxtLink
              v-if="limit.owner"
              :to="limit.owner.path"
              class="mt-auto inline-flex min-h-10 items-center gap-1 self-start pt-3 text-sm font-semibold text-brand-700 hover:underline"
            >
              {{ limit.owner.label }}
              <LandingIcon name="arrowLeft" class="h-4 w-4" />
            </NuxtLink>
          </li>
        </ul>
        <p class="mt-6 max-w-4xl text-sm leading-6 text-ink-600">
          מקורות לחלק המשפטי:
          <a href="https://fs.knesset.gov.il/15/law/15_lsr_300353.pdf" class="font-semibold text-brand-700 underline" rel="noopener">חוק חתימה אלקטרונית, התשס״א-2001</a>
          ו<a href="https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf" class="font-semibold text-brand-700 underline" rel="noopener">תיקון מס׳ 3 לחוק (2018)</a>
          באתר הכנסת, ו<a href="https://www.gov.il/he/pages/approving_authorities" class="font-semibold text-brand-700 underline" rel="noopener">מרשם הגורמים המאשרים</a>
          באתר gov.il. נבדקו ב-<time :datetime="legalSourcesReadAt">{{ legalSourcesReadLabel }}</time>. זה מידע כללי ולא ייעוץ משפטי.
        </p>
      </div>
    </section>

    <section id="plans" class="scroll-mt-32 bg-surface-muted px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="plans-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="plans-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          מה כל מסלול מוסיף
        </h2>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          {{ allPlansCount }} מתוך {{ capabilityCount }} היכולות בעמוד זמינות בכל המסלולים, כולל החינמי. אלה היכולות שנפתחות רק במסלול גבוה יותר. כל מסלול כולל גם את מה שמעליו בטבלה.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full min-w-[560px] border-collapse text-start text-sm">
            <caption class="sr-only">יכולות שנפתחות בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-100 bg-surface-muted">
                <th scope="col" class="w-32 p-4 text-start font-bold text-ink-950">מסלול</th>
                <th scope="col" class="p-4 text-start font-bold text-ink-950">מה נוסף</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="entry in unlocks" :key="entry.tier" class="border-b border-ink-100 last:border-b-0 align-top">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ entry.label }}</th>
                <td class="p-4 leading-7 text-ink-700">{{ entry.items.join(' · ') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm text-ink-600">
          המחירים, מסלול שנתי ומושבים נוספים מפורטים ב<NuxtLink to="/pricing" class="font-semibold text-brand-700 underline">עמוד המחירים</NuxtLink>, והנתונים על החברה וההפעלה ב<NuxtLink to="/about" class="font-semibold text-brand-700 underline">עמוד אודות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="business" class="scroll-mt-32 bg-white px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="business-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="business-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            איך עסקים משלבים את היכולות
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-600">
            מדריכים לפי סוג עבודה, עם תבניות מוכנות ומה כדאי לבדוק לפני שמתחילים.
          </p>
        </div>
        <ul class="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="useCase in useCases" :key="useCase.to">
            <NuxtLink
              :to="useCase.to"
              class="group block h-full rounded-lg border border-ink-100 bg-surface-muted p-4 t-fast hover:border-brand-200 hover:bg-white hover:no-underline hover:shadow-sm"
            >
              <span class="block text-base font-bold text-ink-950 group-hover:text-brand-700">{{ useCase.label }}</span>
              <span class="mt-1 block text-sm leading-6 text-ink-600">{{ useCase.description }}</span>
            </NuxtLink>
          </li>
        </ul>
        <p class="mt-6 text-sm leading-6 text-ink-600">
          משווים לכלי אחר?
          <template v-for="(link, index) in comparisonLinks" :key="link.to">
            <NuxtLink :to="link.to" class="font-semibold text-brand-700 underline">{{ link.label }}</NuxtLink><span v-if="index < comparisonLinks.length - 1"> · </span>
          </template>
        </p>
        <p class="mt-3 text-sm leading-6 text-ink-600">
          כבר בחרתם יכולת ורוצים להגדיר אותה? ב<NuxtLink to="/help" class="font-semibold text-brand-700 underline">מרכז העזרה</NuxtLink> יש מדריכים שלב אחר שלב, בשמות שמופיעים במסך, עם פתרון לבעיות נפוצות.
        </p>
      </div>
    </section>

    <section id="faq" class="scroll-mt-32 border-t border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-16 lg:px-10" aria-labelledby="faq-heading">
      <div class="mx-auto max-w-4xl">
        <h2 id="faq-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          שאלות נפוצות על היכולות של Formy
        </h2>
        <div class="features-faq mt-8 divide-y divide-ink-100 rounded-lg border border-ink-100 bg-white">
          <details
            v-for="item in faqItems"
            :key="item.question"
            class="group p-5 open:bg-surface-muted/60"
          >
            <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-start text-base font-bold text-ink-950">
              <span>{{ item.question }}</span>
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 text-ink-500 t-fast group-open:rotate-45 group-open:border-brand-200 group-open:text-brand-700" aria-hidden="true">+</span>
            </summary>
            <p class="mt-3 max-w-3xl text-sm leading-7 text-ink-700">{{ item.answer }}</p>
          </details>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-32 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="about-page-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="about-page-heading" class="text-lg font-bold text-ink-950">
          מי כתב את העמוד ואיך הוא נבדק
        </h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. הרשימה בנויה ממפת היכולות של המוצר, אותה רשימה שממנה עונה עוזר ה-AI בתוך Formy, ומהגדרות המסלולים והשירות בייצור. כל יכולת נבדקה מול הקוד ומול formy.co.il ב-{{ verifiedLabel }}, והמסלול שליד כל יכולת נקרא מאותה טבלת מסלולים שעמוד המחירים מציג. העמוד נכתב בסיוע כלי AI ואושר לפרסום על ידי {{ author.name }}.
        </p>
        <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          איך אנחנו כותבים ובודקים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline">מדיניות התוכן</NuxtLink>.
          יכולת חדשה נכנסת לרשימה כשהיא עולה לאוויר, ומה השתנה ומתי מתועד ב<NuxtLink to="/changelog" class="font-semibold text-brand-700 underline">יומן השינויים</NuxtLink>.
          מצאתם יכולת שחסרה כאן, או משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="features-final-heading">
      <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div class="max-w-2xl">
          <h2 id="features-final-heading" class="text-3xl font-bold text-white tracking-tight sm:text-4xl">
            לבנות את הטופס הראשון
          </h2>
          <p class="mt-3 text-base leading-7 text-white/75">
            מתחילים מתבנית, מתיאור קצר בעברית או מטופס ריק. בחינמי אפשר לפרסם טפסים בלי מכסת תגובות ולאסוף עד {{ freeSignedLimit }} מסמכים חתומים בחודש.
          </p>
        </div>
        <div class="flex flex-wrap gap-3">
          <NuxtLink
            :to="ctaWithRef('features_final_primary')"
            class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
          >
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'templates', state: { ref: 'features_final_templates' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
          >
            עיון בתבניות
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  CAPABILITY_DIRECTORY_AUTHOR,
  CAPABILITY_DIRECTORY_VERIFIED_AT,
} from '~/data/seo/capability-directory.js'
import { authorPersonJsonLd } from '~/data/authors.js'
import {
  authorPagePath,
  AVAILABILITY_LABELS,
  buildCapabilityItemList,
  deploymentEnabled,
  formatLimitLadder,
  minimumTierForGate,
  planUnlocks,
  resolveDirectory,
  resolveLimits,
  resolveOwner,
  tierAvailabilityLabel,
} from '~/lib/seo/capability-directory.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features` : '/features'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create' }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'features' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'features' } }, label: 'פתיחת חשבון' }
})

const ctaWithRef = (refName) => {
  const base = primaryCta.value.to
  if (typeof base === 'string') return { path: base, query: { ref: refName } }
  return { ...base, query: { ...(base.query || {}), ref: refName } }
}

// The directory is resolved against the same feature flags and plan matrix
// the rest of the site reads. Both are loaded during SSR and carried in the
// payload, so the server and the browser render the same badges.
const featureFlags = useState('featureFlags', () => ({}))
const { matrix } = usePlanMatrix()
const directoryOptions = computed(() => ({ matrix: matrix.value, flags: featureFlags.value || {} }))
const directory = computed(() => resolveDirectory(directoryOptions.value))
const limits = computed(() => resolveLimits(directoryOptions.value))
const unlocks = computed(() => planUnlocks(directory.value.rows, directoryOptions.value))
const capabilityCount = computed(() => directory.value.rows.length)
const allPlansCount = computed(() => directory.value.rows.filter(
  (row) => row.availability.status === 'available' && row.availability.tier === 'free',
).length)
const author = CAPABILITY_DIRECTORY_AUTHOR
const authorPath = authorPagePath()
const publicAssetUrl = usePublicAssetUrl()
const trialLabel = AVAILABILITY_LABELS.trial

const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']
const verifiedAt = CAPABILITY_DIRECTORY_VERIFIED_AT
const verifiedLabel = (() => {
  const [year, month, day] = verifiedAt.split('-').map(Number)
  return `${day} ב${HEBREW_MONTHS[month - 1]} ${year}`
})()
// The law and the registry were read when this section was written. Later checks of the rows did not read them again.
const legalSourcesReadAt = '2026-10-16'
const legalSourcesReadLabel = '16 באוקטובר 2026'

const jobIcons = {
  build: 'puzzle',
  sign: 'pen',
  send: 'link',
  collect: 'table',
  connect: 'webhook',
  manage: 'shield',
  ai: 'sparkles',
}

const availabilityClass = (availability) => {
  if (availability.status === 'unavailable') return 'bg-ink-100 text-ink-700'
  if (availability.status === 'pilot') return 'bg-violet-50 text-violet-800'
  if (availability.status === 'on-request') return 'bg-amber-50 text-amber-800'
  if (availability.tier === 'free') return 'bg-emerald-50 text-emerald-800'
  return 'bg-brand-50 text-brand-800'
}

const sectionNav = computed(() => [
  ...directory.value.jobs.map((job) => ({ id: `job-${job.id}`, label: job.title })),
  { id: 'limits', label: 'מה לא קיים' },
  { id: 'plans', label: 'לפי מסלול' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

// This use case's solution page merged into the feature page's use cases.
// Like every feature link on this hub, the link goes through the directory,
// so the card drops out if that page is ever put on hold.
const signatureFeature = resolveOwner(['/features/digital-signature'])

const useCases = [
  {
    label: 'טפסי לידים ופניות מהאתר',
    description: 'טופס "השאירו פרטים" שמגיע לצוות במייל (מ-Lite) או ב-Slack (מ-Basic), עם פרמטרי הקמפיין שהביאו את הפנייה.',
    to: '/solutions/lead-generation-forms',
  },
  ...(signatureFeature
    ? [{
        label: 'חוזים ואישורים עם חתימה',
        description: 'הסכם שירות, אישור הורים או הצהרת בריאות, עם חתימה בטופס ו-PDF לכל תגובה.',
        to: `${signatureFeature.path}#use-cases`,
      }]
    : []),
  {
    label: 'שירות לקוחות ופניות',
    description: 'טפסי פנייה, תלונה והעלאת מסמכים (מ-Lite) שמגיעים מסודרים לצוות התפעול.',
    to: '/solutions/customer-service-forms',
  },
  {
    label: 'סקרים ומשוב לקוחות',
    description: 'שביעות רצון ומשוב עובדים, עם סיכום לכל שאלה: התפלגות, סכומים לשדות מספריים ומחושבים ופילוח לפי חודש או שדה.',
    to: '/solutions/online-survey-builder',
  },
  {
    label: 'הרשמה לאירועים וקורסים',
    description: 'הרשמה עם מגבלת משתתפים, סגירה בתאריך ומייל אישור למי שנרשם (מ-Lite).',
    to: '/solutions/registration-form-builder',
  },
  {
    label: 'גיוס עובדים וקליטה',
    description: 'קליטת מועמדים ועובדים חדשים, טופס 101 והסכמי עבודה, ומ-Lite גם מסמכים סרוקים.',
    to: '/solutions/hr-forms-and-recruitment',
  },
  {
    label: 'בעלי מקצוע ועבודה בשטח',
    description: 'דוח שירות עם תמונות (מ-Lite), אישור לקוח בחתימה על המסך ו-PDF שנשלח בסיום.',
    to: '/solutions/field-service-forms',
  },
  {
    label: 'רואי חשבון ומשרדי הנהלת חשבונות',
    description: 'קליטת לקוח וייפוי כוח, ומ-Lite גם העברת מסמכים ושליחה מרוכזת לכל הלקוחות.',
    to: '/solutions/forms-for-accountants',
  },
  {
    label: 'טפסים דיגיטליים עם חתימה לעסק',
    description: 'מעבר מטפסי נייר ו-Word לטופס אחד שהלקוח ממלא וחותם בנייד, עם PDF לכל תגובה.',
    to: '/solutions/digital-forms',
  },
]

const comparisonLinks = [
  { label: 'כל ההשוואות', to: '/compare' },
  { label: 'Formy מול Google Forms', to: '/compare/google-forms' },
  { label: 'Formy מול Jotform', to: '/compare/jotform' },
  { label: 'מעבר מ-Google Forms', to: '/solutions/google-forms-alternative' },
]

const paymentsOn = computed(() => deploymentEnabled('payments', featureFlags.value || {}))
const smsOn = computed(() => deploymentEnabled('sms', featureFlags.value || {}))
const whatsappOn = computed(() => deploymentEnabled('whatsapp', featureFlags.value || {}))
const mcpOn = computed(() => deploymentEnabled('mcp', featureFlags.value || {}))
const customDomainsOn = computed(() => deploymentEnabled('custom_domains', featureFlags.value || {}))
const phoneTier = computed(() => minimumTierForGate({ feature: 'phone_delivery' }, matrix.value))
const freeSignedLimit = computed(() => matrix.value?.tiers?.free?.limits?.signed_submissions_limit ?? 5)
const freeFieldLimit = computed(() => matrix.value?.tiers?.free?.limits?.fields_per_form)

const faqItems = computed(() => {
  const items = [
    {
      question: 'מה Formy (פורמי) יודעת לעשות?',
      answer: `Formy (פורמי) בונה טפסים דיגיטליים בעברית בעורך גרירה, מתבנית או מתיאור קצר עם AI, ואוספת עליהם חתימה אלקטרונית. היא מעבירה מסמך לחתימה או לאישור של אנשים נוספים לפי סדר, שולחת טפסים בקישור, בקוד QR, בהטמעה באתר או בשליחה מרוכזת (מ-Lite), שומרת את התגובות עם PDF לכל תגובה ומחברת אותן למייל, ל-Slack (מ-Basic), ל-Google Sheets, ל-Drive (מ-Lite), ל-Make ול-Webhook. בעמוד הזה ${capabilityCount.value} יכולות, ו-${allPlansCount.value} מהן זמינות בכל המסלולים, כולל החינמי.`,
    },
  ]

  if (!paymentsOn.value) {
    items.push({
      question: 'אפשר לגבות תשלום בטופס של Formy?',
      answer: `לא, נכון ל-${verifiedLabel}. רכיב התשלום בטופס כבוי ב-formy.co.il, ולכן הוא לא מופיע בעורך. אפשר לאסוף בטופס את פרטי ההרשמה ולגבות בנפרד, למשל בהפניה לעמוד התשלום שלכם מיד אחרי השליחה (מ-Lite).`,
    })
  }

  const smsAnswer = smsOn.value && phoneTier.value
    ? `SMS כן: ב${tierAvailabilityLabel(phoneTier.value)}, לא בתקופת ניסיון, אפשר לשלוח SMS אחרי כל תגובה, למספרים קבועים שבעליהם הסכימו לקבל הודעות או לממלא שסימן הסכמה בטופס, ולהוסיף SMS לבקשת חתימה כשלמספר יש הרשאה כזו. ההודעות נספרות ממכסה חודשית: ${formatLimitLadder('messaging_credits_per_month', { matrix: matrix.value, fromTier: phoneTier.value })}.`
    : 'SMS לא, נכון לעכשיו: שליחת SMS כבויה בשירות, ובקשות החתימה נשלחות במייל בלבד.'
  const whatsappAnswer = whatsappOn.value
    ? ''
    : ' וואטסאפ לא: Formy לא שולחת הודעות וואטסאפ. כפתור הוואטסאפ פותח את האפליקציה שלכם עם הקישור לטופס, ואתם שולחים.'
  items.push({
    question: 'האם Formy שולחת הודעות SMS או וואטסאפ?',
    answer: `${smsAnswer}${whatsappAnswer}`,
  })

  items.push({
    question: 'האם חתימה ב-Formy תקפה בישראל?',
    answer: 'Formy לא קובעת אם חתימה מתאימה למסמך מסוים; את זה כדאי לבדוק עם עורך דין. Formy מספקת חתימה אלקטרונית רגילה: היא אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת. עם כל תגובה חתומה נשמרים מועד החתימה לפי שעון השרת, כתובת ה-IP, פרטי הדפדפן וטביעת SHA-256 של התשובות, וה-PDF החתום כולל כברירת מחדל תעודת השלמה עם יומן הראיות.',
  })

  const unlockSentence = unlocks.value
    .map((entry) => `${entry.label}: ${entry.items.join(', ')}`)
    .join('. ')
  // The same ladder in one sentence, for readers who want the gist before the
  // detail. seo-entitlement-claims pins it against the plan matrix.
  const domainSentence = customDomainsOn.value
    ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור לבדה.'
    : ''
  items.push({
    question: 'איזה מסלול צריך?',
    answer: `${allPlansCount.value} מתוך ${capabilityCount.value} היכולות בעמוד זמינות בכל המסלולים, כולל החינמי. בקצרה: לייט מגדיל את מכסות החתימה וה-AI ומסיר את המיתוג של Formy, בייסיק מוסיף אנליטיקה, חיבורים מתקדמים והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${domainSentence} ובפירוט: ${unlockSentence}. המחירים מפורטים בעמוד המחירים.`,
  })

  if (mcpOn.value) {
    items.push({
      question: 'יש ל-Formy ממשק API או חיבור ל-ChatGPT ול-Claude?',
      answer: 'כן. טוקן API נוצר בהגדרות החשבון, ובקשת חתימה אפשר לשלוח בקריאת API אחת. דרך MCP מחברים את Claude (ב-claude.ai) או את ChatGPT לכתובת formy.co.il/mcp, בכניסה לחשבון Formy (OAuth) ובלי מפתח API, ובוחרים במסך ההסכמה של Formy למה הם ניגשים. ב-ChatGPT החיבור זמין במסלולי Business,‏ Enterprise ו-Edu, וב-Pro לקריאה ולשליפה בלבד. הם יכולים לקרוא סביבות עבודה, טפסים ושדות, תגובות בהיקף שאישרתם ואת מצב החיבורים של הטופס, ועם הרשאה גם ליצור טיוטות ולערוך אותן, אבל לא לערוך טופס שכבר פורסם. פרסום והעברה לאשפה מחכים לאישורכם ב-Formy. העוזר יכול לבקש קובץ ייצוא של תגובות: הבקשה מחכה לאישור שלכם ב-Formy, והקובץ נגיש רק לחיבור שביקש אותו ולא נמסר לכם בצ׳אט.',
    })
  }

  const fieldLimitSentence = typeof freeFieldLimit.value === 'number'
    ? ` במסלול החינמי טופס מפורסם מוגבל ל-${freeFieldLimit.value} שאלות.`
    : ''
  items.push({
    question: 'יש מגבלה על מספר התגובות או הטפסים?',
    answer: `לא. אין מכסת תגובות ואין מכסת טפסים באף מסלול. נספרים מסמכים חתומים (${formatLimitLadder('signed_submissions_limit', { matrix: matrix.value })}), אחסון קבצים, בקשות AI והודעות SMS.${fieldLimitSentence}`,
  })

  items.push({
    question: 'מאיפה המידע בעמוד הזה?',
    answer: `ממפת היכולות של המוצר, אותה רשימה שממנה עונה עוזר ה-AI בתוך Formy, ומהגדרות המסלולים והשירות בייצור. כל יכולת נבדקה מול הקוד ומול formy.co.il ב-${verifiedLabel}. העמוד נכתב בסיוע כלי AI ואושר לפרסום על ידי ${author.name}, ${author.role}.`,
  })

  return items
})

const seoTitle = computed(() => `כל היכולות של פורמי, לפי מסלול — ומה עוד לא קיים | ${appName.value}`)
const seoDescription = computed(() => `${capabilityCount.value} יכולות של Formy (פורמי) בשבעה תחומים: בנייה, חתימה, שליחה, תגובות, חיבורים, ניהול ו-AI. לכל יכולת המסלול שלה, ובסוף מה שעוד לא קיים.`)

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value} - יכולות מערכת הטפסים`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
  ],
})

// The same Person node every guide's byline emits (client/data/authors.js), so
// /features joins the site's graph for its author instead of describing him
// again. It names the author page, so it is used only while that page is live;
// its `image` is the avatar the hero byline shows.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'features-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription.value,
        inLanguage: 'he-IL',
        dateModified: verifiedAt,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        about: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        author: authorJsonLd.value,
        mainEntity: { '@id': `${canonicalUrl.value}#capabilities` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'features-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify(buildCapabilityItemList(directory.value.rows, {
        origin: seoOrigin.value,
        id: `${canonicalUrl.value}#capabilities`,
        name: `יכולות ${appName.value} (פורמי)`,
      }))),
    },
    {
      type: 'application/ld+json',
      key: 'features-software-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': `${canonicalUrl.value}#software`,
        name: appName.value,
        alternateName: 'פורמי',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'he-IL',
        url: seoOrigin.value || canonicalUrl.value,
        // Only what a reader can use today: a switched-off or pilot capability stays in the ItemList with its label.
        featureList: directory.value.rows
          .filter((row) => !['unavailable', 'pilot'].includes(row.availability.status))
          .map((row) => row.name),
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
        },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'features-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.value.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>

<style scoped>
.features-hero-backdrop {
  background:
    radial-gradient(60% 70% at 18% 18%, rgba(37, 99, 235, 0.1) 0%, rgba(37, 99, 235, 0) 70%),
    linear-gradient(180deg, #f8fbff 0%, #ffffff 70%);
}

.features-row {
  contain: paint;
}

.features-faq summary::-webkit-details-marker {
  display: none;
}
</style>
