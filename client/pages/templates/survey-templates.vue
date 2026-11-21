<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-hero-heading"
    >
      <div class="pointer-events-none absolute inset-x-0 -top-24 h-64 bg-brand-gradient opacity-[0.06] blur-3xl" aria-hidden="true" />
      <div class="relative mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'templates' }" class="hover:text-brand-700">תבניות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">תבניות סקר ודוגמאות לסקרים</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            גלריית תבניות סקר · בעברית מלאה, RTL · מוכנות למילוי, בחינם
          </p>
          <h1
            id="survey-hero-heading"
            class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            תבניות סקר ודוגמאות לסקרים בעברית — מוכנות למילוי, בחינם
          </h1>
          <p class="mt-6 max-w-2xl text-pretty text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            ריכזנו במקום אחד {{ totalTemplates }} תבניות סקר מוכנות בעברית: שביעות רצון לקוחות, משוב עובדים, חוות דעת על מוצר, משוב אחרי אירוע, הערכת קורס ועוד. בכל תבנית השאלות כבר מנוסחות, והסקר מוצג מימין לשמאל ומותאם לנייד. בוחרים תבנית, רואים תצוגה מקדימה, מעתיקים ומתאימים לעסק.
          </p>
          <!-- TLDR answer-first block (GEO / AI Overviews lift these first lines) -->
          <div
            id="tldr"
            class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
            aria-label="תקציר מהיר"
          >
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">תקציר מהיר</p>
            <p class="mt-2">
              <strong class="font-semibold text-ink-900">תבניות סקר</strong> הן דוגמאות מוכנות לסקרים ושאלונים שאפשר להעתיק ולהתאים במקום לבנות מאפס. ב-{{ appName }} יש {{ totalTemplates }} תבניות סקר חינמיות בעברית מלאה ב-{{ surveyCategories.length }} קטגוריות: <strong class="font-semibold text-ink-900">שביעות רצון לקוחות</strong> (CSAT), <strong class="font-semibold text-ink-900">משוב עובדים</strong>, חוות דעת על מוצר, משוב לאירועים וקורסים, ובריאות וקהילה. בכל תבנית השאלות כבר מנוסחות, וברובן יש שאלת דירוג ושאלה פתוחה. צופים בתבניות בלי הרשמה, ומתחילים בחינם.
            </p>
          </div>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#catalog"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              לכל תבניות הסקר
              <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
            </a>
            <NuxtLink
              :to="primaryCta.to"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
            >
              {{ primaryCta.label }}
            </NuxtLink>
          </div>
          <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות התבניות">
            <li
              v-for="proof in heroProof"
              :key="proof"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ proof }}
            </li>
          </ul>
          <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
        </div>
        <div class="lg:col-span-5">
          <!-- Decorative featured-templates preview (no external image dependency) -->
          <div class="rounded-2xl border border-ink-100 bg-white p-5 shadow-pop sm:p-6">
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">התבניות הפופולריות</p>
            <ul class="mt-4 grid gap-3">
              <li
                v-for="item in featuredTemplates"
                :key="item.to"
              >
                <NuxtLink
                  :to="item.to"
                  class="group flex items-center gap-4 rounded-xl border border-ink-100 bg-surface-sunken/40 p-4 t-fast hover:border-brand-200 hover:bg-white hover:no-underline hover:shadow-pop"
                >
                  <span :class="['inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg', item.accentClass]">
                    <UIcon :name="item.icon" class="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span class="min-w-0">
                    <span class="block text-sm font-bold leading-snug text-ink-900">{{ item.name }}</span>
                    <span class="mt-0.5 block truncate text-xs text-ink-500">{{ item.tagline }}</span>
                  </span>
                  <UIcon name="i-lucide-arrow-left" class="ms-auto h-4 w-4 shrink-0 text-ink-300 t-fast group-hover:text-brand-600" aria-hidden="true" />
                </NuxtLink>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- In-page nav -->
    <nav
      aria-label="ניווט פנים-עמוד"
      class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 backdrop-blur px-5 py-3 sm:px-6 lg:px-10"
    >
      <ol class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-ink-600">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <!-- Catalog: the gallery of survey templates -->
    <section
      id="catalog"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-catalog-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">כל תבניות הסקר</p>
          <h2 id="survey-catalog-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            {{ totalTemplates }} דוגמאות לסקרים, מסודרות לפי מטרה
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            לכל תבנית: למה היא משמשת, אילו שאלות יש בה (תצוגה מקדימה), וקישור לעמוד שבו אפשר לראות את הסקר המלא ולהעתיק אותו בלחיצה. כל התבניות בעברית מלאה, מותאמות למובייל, וחינמיות להתחלה.
          </p>
        </div>

        <div class="mt-10 space-y-12">
          <div
            v-for="category in surveyCategories"
            :id="category.id"
            :key="category.id"
            class="scroll-mt-32"
          >
            <header class="flex items-start gap-4">
              <div :class="['inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', category.accentClass]">
                <UIcon :name="category.icon" class="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h3 class="text-xl font-bold text-ink-900 sm:text-2xl">{{ category.label }}</h3>
                <p class="mt-1 max-w-2xl text-sm leading-6 text-ink-600">{{ category.description }}</p>
              </div>
            </header>

            <ol class="mt-6 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
              <li
                v-for="template in category.templates"
                :key="template.to"
                class="group relative flex h-full flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs t-fast hover:border-brand-200 hover:shadow-pop has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-(--color-focus-ring)"
              >
                <div class="flex items-start justify-between gap-3">
                  <div :class="['inline-flex h-11 w-11 items-center justify-center rounded-lg', category.accentClass]">
                    <UIcon :name="category.icon" class="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span class="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                    חינם
                  </span>
                </div>
                <h4 class="mt-4 text-lg font-bold leading-snug text-ink-900">
                  <NuxtLink :to="template.to" class="t-fast hover:text-brand-700 hover:no-underline supports-[selector(:has(*))]:focus-visible:!outline-none supports-[selector(:has(*))]:focus-visible:!shadow-none">
                    {{ template.name }}
                    <span class="absolute inset-0 rounded-xl" aria-hidden="true" />
                  </NuxtLink>
                </h4>
                <p class="mt-2 text-sm leading-6 text-ink-600">
                  {{ template.description }}
                </p>
                <!-- Preview: what's inside the survey -->
                <div class="mt-4 rounded-lg border border-ink-100 bg-surface-sunken/40 p-3">
                  <p class="text-xs font-semibold text-ink-500">תצוגה מקדימה — שאלות בתבנית</p>
                  <ul class="mt-2 space-y-1.5">
                    <li
                      v-for="field in template.preview"
                      :key="field"
                      class="flex items-start gap-2 text-xs leading-5 text-ink-600"
                    >
                      <span class="flex h-5 w-3.5 shrink-0 items-center justify-center" aria-hidden="true">
                        <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                      </span>
                      <span>{{ field }}</span>
                    </li>
                  </ul>
                </div>
                <ul v-if="template.tags?.length" class="mt-4 flex flex-wrap gap-2">
                  <li
                    v-for="tag in template.tags"
                    :key="tag"
                    class="rounded-full border border-ink-100 bg-white px-2.5 py-1 text-xs font-medium text-ink-600"
                  >
                    {{ tag }}
                  </li>
                </ul>
                <span class="pointer-events-none mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700">
                  תצוגה מקדימה ושימוש בתבנית
                  <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast group-hover:-translate-x-0.5" aria-hidden="true" />
                </span>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>

    <!-- How to choose & use a template -->
    <section
      id="how"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-how-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איך עוברים מדוגמה לסקר חי</p>
          <h2 id="survey-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מתבנית לסקר שאוסף תגובות, בארבעה שלבים
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            תבנית היא נקודת פתיחה חכמה, לא טופס נעול. בוחרים את הדוגמה הקרובה למטרה, מתאימים את השאלות לעסק שלכם, ומפרסמים קישור אחד שאוסף תגובות מסודרות.
          </p>
        </div>
        <ol class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in howToSteps"
            :key="step.title"
            class="relative rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-inset ring-brand-200">
              {{ index + 1 }}
            </div>
            <h3 class="mt-4 text-base font-bold leading-tight text-ink-900">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Metrics explainer: CSAT / NPS / eNPS (AEO) -->
    <section
      id="metrics"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-metrics-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איזה מדד למדוד</p>
          <h2 id="survey-metrics-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            CSAT, NPS ו-eNPS — איזו שאלה מתאימה לסקר שלכם
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            שלושה מדדים מקובלים למדידת שביעות רצון ונאמנות. הנה ההבדל ביניהם, ואיך מוסיפים כל אחד לסקר לפני שאתם שולחים.
          </p>
        </div>
        <div class="mt-10 grid gap-6 lg:grid-cols-3">
          <article
            v-for="metric in metrics"
            :key="metric.abbr"
            class="flex h-full flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div class="flex items-center gap-3">
              <span :class="['inline-flex h-11 w-11 items-center justify-center rounded-lg text-sm font-bold', metric.accentClass]">
                {{ metric.abbr }}
              </span>
              <h3 class="text-lg font-bold text-ink-900">{{ metric.title }}</h3>
            </div>
            <p class="mt-3 text-sm leading-6 text-ink-600">{{ metric.description }}</p>
            <p class="mt-3 rounded-lg bg-surface-sunken/50 p-3 text-xs leading-5 text-ink-600">
              <strong class="font-semibold text-ink-800">השאלה המרכזית:</strong> {{ metric.question }}
            </p>
            <NuxtLink
              :to="metric.to"
              class="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 t-fast hover:text-brand-800 hover:no-underline"
            >
              {{ metric.linkLabel }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
          </article>
        </div>
      </div>
    </section>

    <!-- Why Formy -->
    <section
      id="why"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-why-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למה התבניות האלה</p>
          <h2 id="survey-why-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            עברית מלאה, מובייל וחינם
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-700">
            כל תבנית מוצגת מימין לשמאל, עם הודעות שגיאה בעברית, ונוחה למילוי מהנייד. התגובות נשמרות בטבלה אחת, ובלשונית הסיכום רואים אותן מרוכזות לפי שאלה.
          </p>
        </div>
        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="prop in valueProps"
            :key="prop.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-lg', prop.accentClass]">
              <UIcon :name="prop.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-900">{{ prop.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ prop.description }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Related hubs & guides -->
    <section
      id="related"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-related-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">להמשך</p>
          <h2 id="survey-related-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מדריכים וכלים שעוזרים לבנות סקר טוב יותר
          </h2>
        </div>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="hub in relatedHubs" :key="hub.to">
            <NuxtLink
              :to="hub.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <UIcon :name="hub.icon" class="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <span class="block font-semibold text-ink-900">{{ hub.title }}</span>
                <span class="mt-1 block text-sm leading-6 text-ink-500">{{ hub.text }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="survey-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="survey-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על תבניות ודוגמאות לסקרים
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- CTA -->
    <section class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="survey-cta-heading">
      <div class="mx-auto max-w-5xl rounded-2xl border border-brand-100 bg-brand-50/40 p-8 text-center sm:p-12">
        <h2 id="survey-cta-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          מצאתם תבנית מתאימה? התחילו את הסקר עכשיו
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-700">
          העתיקו תבנית סקר בעברית, התאימו את השאלות והמיתוג, ופרסמו קישור אחד שאוסף את כל התגובות לטבלה אחת. בחינם, בלי כרטיס אשראי.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/solutions/online-survey-builder"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-white hover:no-underline"
          >
            בניית סקר מאפס
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'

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
const canonicalUrl = computed(() => (seoOrigin.value
  ? `${seoOrigin.value}/templates/survey-templates`
  : '/templates/survey-templates'))
const ogImage = computed(() => (seoOrigin.value
  ? `${seoOrigin.value}/img/social-preview.jpg`
  : '/img/social-preview.jpg'))
const absoluteUrl = (path) => (seoOrigin.value ? `${seoOrigin.value}${path}` : path)

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false),
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'survey_templates' } }, label: 'יצירת סקר בחינם' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'survey_templates' } }, label: 'כניסה ליצירת סקר' }
  }
  return { to: { name: 'register', query: { ref: 'survey_templates' } }, label: 'התחלה בחינם' }
})

const datePublishedIso = '2026-06-28'
const sitemapDates = Object.values(import.meta.glob('../../data/seo/lastmod.generated.json', {
  eager: true,
  import: 'default',
}))[0]
const lastUpdatedIso = sitemapDates?.pages?.['/templates/survey-templates'] || '2026-06-28'

const heroProof = [
  'שאלות מנוסחות מראש',
  'מילוי מהנייד',
  'סיכום תגובות וייצוא',
]

const sectionNav = [
  { id: 'catalog', label: 'כל התבניות' },
  { id: 'how', label: 'איך מתחילים' },
  { id: 'metrics', label: 'CSAT / NPS / eNPS' },
  { id: 'why', label: 'למה Formy' },
  { id: 'related', label: 'מדריכים' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

// --- The gallery: curated survey-template categories -------------------------
// Every `to` points to a live, Hebrew-localized template page (verified in the
// catalog). Cards link to the template detail page, where the full survey can be
// previewed and copied in one click.
const surveyCategories = [
  {
    id: 'customer',
    label: 'שביעות רצון לקוחות, CSAT ו-NPS',
    description: 'מדדו עד כמה הלקוחות מרוצים אחרי רכישה, שירות או פנייה לתמיכה: שאלת שביעות רצון, שאלת המלצה בסולם 0 עד 10 (NPS), דירוג לפי היבטים ושאלות פתוחות.',
    icon: 'i-lucide:heart-handshake',
    accentClass: 'bg-rose-50 text-rose-700',
    templates: [
      {
        name: 'טופס משוב לקוחות וסקר שביעות רצון',
        to: '/templates/customer-feedback-and-survey-form-template',
        description: 'סקר שביעות רצון עם שאלה בחמש דרגות, מ״מרוצה מאוד״ עד ״לא מרוצה בכלל״, שאלת המלצה בסולם 0 עד 10, דירוג של זמינות, מקצועיות וזמן טיפול ושתי שאלות פתוחות. מתאים אחרי רכישה, שירות או פנייה לתמיכה, וגם לסקר תקופתי.',
        preview: ['עד כמה הייתם מרוצים? (חמש דרגות)', 'עד כמה סביר שתמליצו עלינו? (0 עד 10)', 'זמינות, מקצועיות וזמן טיפול (1 עד 5)', 'מה אהבתם ומה כדאי לשפר'],
        tags: ['CSAT', 'NPS', 'דוגמה מוכנה'],
      },
      {
        name: 'טופס משוב מלקוח (פרויקט ושירות)',
        to: '/templates/client-feedback-form-template',
        description: 'אספו משוב איכותי מלקוחות עסקיים אחרי פרויקט, שירות או תהליך עבודה — מצוין לסוכנויות, פרילנסרים ונותני שירות.',
        preview: ['שם הפרויקט', 'שביעות רצון כללית', 'האם תמליצו עלינו?', 'הערות והצעות'],
        tags: ['B2B', 'פרויקט'],
      },
    ],
  },
  {
    id: 'employee',
    label: 'משוב והערכת עובדים',
    description: 'הבינו איך העובדים חווים את העבודה: שביעות רצון, תקשורת עם המנהלים והזדמנויות צמיחה. לסקר אנונימי מוחקים מהתבנית את השדות המזהים.',
    icon: 'i-lucide:users',
    accentClass: 'bg-indigo-50 text-indigo-700',
    templates: [
      {
        name: 'סקר שביעות רצון ומשוב עובדים',
        to: '/templates/employee-feedback-and-satisfaction-survey-template',
        description: 'סקר עובדים עם דירוג 1 עד 5 לשביעות הרצון מהתפקיד, לאיזון בין עבודה לחיים, לתקשורת עם המנהלים, לצמיחה מקצועית, להדרכה ולתרבות הארגונית, ושדה פתוח להערות.',
        preview: ['שם, מספר עובד, מחלקה ותפקיד', 'שביעות רצון כללית מהתפקיד (1 עד 5)', 'איזון בין עבודה לחיים פרטיים', 'תקשורת עם המנהלים ותרבות ארגונית'],
        tags: ['דירוג 1 עד 5', 'HR'],
      },
      {
        name: 'שאלון הערכה עצמית לעובד',
        to: '/templates/performance-evaluation-form-template',
        description: 'שאלון שהעובד או העובדת ממלאים לפני שיחת ההערכה: הישגים ויעדים מהתקופה, דירוג עצמי 1 עד 4 באותם שבעה קריטריונים, ומה רוצים לשפר וללמוד בתקופה הבאה.',
        preview: ['ההישגים והיעדים מהתקופה', 'דירוג עצמי 1 עד 4 בשבעה קריטריונים', 'מה הייתי רוצה לשפר', 'יעדים לתקופה הבאה'],
        tags: ['הערכה עצמית', 'HR'],
      },
      {
        name: 'טופס הערכת עובדים והערכת ביצועים',
        to: '/templates/employee-performance-appraisal-form-template',
        description: 'טופס שהמנהל או המנהלת ממלאים בשיחת ההערכה: דירוג 1 עד 4 בשבעה קריטריונים, חוזקות ונקודות לשיפור עם דוגמאות, הערכה כוללת, תוכנית שיפור כשההערכה נמוכה ויעדים לתקופה הבאה.',
        preview: ['פרטי העובד או העובדת ותקופת ההערכה', 'דירוג 1 עד 4 בשבעה קריטריונים', 'חוזקות ונקודות לשיפור, עם דוגמאות', 'הערכה כוללת ויעדים לתקופה הבאה'],
        tags: ['הערכת ביצועים', 'HR'],
      },
      {
        name: 'שאלון DISC לסדנת צוות',
        to: '/templates/disc-survey-form-template',
        description: 'שאלון DISC בעברית לסדנת צוות: 18 צמדי משפטים על עבודה בצוות, ניקוד אוטומטי בארבעת הסגנונות ותוצאה שהמשתתפים רואים לפני השליחה, עם בחירה אם לשתף אותה בקבוצה.',
        preview: ['18 צמדי משפטים על עבודה בצוות', 'ניקוד אוטומטי בארבעת הסגנונות', 'תוצאה שרואים לפני השליחה', 'בחירה אם לשתף בקבוצה'],
        tags: ['פיתוח צוות', 'סדנאות', 'ניקוד אוטומטי'],
      },
    ],
  },
  {
    id: 'product',
    label: 'מוצר, מסחר וחוויית קנייה',
    description: 'אספו דירוגים, חוות דעת ומשוב על מוצרים ופיצ׳רים, כדי לדעת מה לשפר ומה לפתח.',
    icon: 'i-lucide:star',
    accentClass: 'bg-amber-50 text-amber-700',
    templates: [
      {
        name: 'טופס חוות דעת על מוצר',
        to: '/templates/product-review-template',
        description: 'אספו מלקוחות אחרי רכישה דירוג כוכבים וחוות דעת כתובה, ומ-Lite גם תמונה של המוצר.',
        preview: ['שם המוצר', 'דירוג כוכבים (1-5)', 'חוות דעת כתובה', 'תמונת מוצר (לא חובה, מ-Lite)'],
        tags: ['דירוג כוכבים', 'מסחר אלקטרוני'],
      },
      {
        name: 'סקר משוב והערכת פיצ׳רים למוצר',
        to: '/templates/product-feedback-feature-evaluation-survey-template',
        description: 'בדקו באילו פיצ׳רים משתמשים הכי הרבה ואיזה פיצ׳ר הכי זקוק לשיפור. את שמות הפיצ׳רים בתבנית מחליפים בשמות מהמוצר שלכם.',
        preview: ['שביעות רצון כללית מהמוצר', 'באילו פיצ׳רים אתם משתמשים הכי הרבה?', 'איזה פיצ׳ר הכי זקוק לשיפור?', 'עד כמה סביר שתמליצו?'],
        tags: ['מוצר', 'מחקר משתמשים'],
      },
    ],
  },
  {
    id: 'events',
    label: 'אירועים, כנסים, קורסים והדרכות',
    description: 'אספו משוב מהמשתתפים כשהחוויה עוד טרייה, אחרי כנס, סדנה, קורס או הדרכה, כדי לשפר את ההפקה הבאה.',
    icon: 'i-lucide:calendar-check',
    accentClass: 'bg-violet-50 text-violet-700',
    templates: [
      {
        name: 'סקר משוב ושביעות רצון מהקהל',
        to: '/templates/audience-feedback-and-satisfaction-survey-template',
        description: 'סקר משוב אחרי אירוע: עד כמה תמליצו עליו, מה אהבתם ומה כדאי לשפר. בתבנית יש גם גיל ומגדר כשדות חובה, ואפשר למחוק אותם.',
        preview: ['פרטי קשר, גיל ומגדר', 'עד כמה תמליצו על האירוע? (1 עד 5)', 'מה הכי אהבתם?', 'מה כדאי לשפר?'],
        tags: ['כנס', 'אירוע', 'משוב'],
      },
      {
        name: 'סקר הערכת קורס',
        to: '/templates/course-evaluation-survey-template',
        description: 'משוב על קורס או הכשרה: שם הקורס והמרצה, דירוג כללי מ-1 עד 5, טבלת דירוג לאיכות התוכן, לבהירות ההסבר, לידע של המנחה, למעורבות ולרלוונטיות לעבודה, רמת הקושי והאם תמליצו על הקורס. מתאים גם לצוותי הדרכה ולמשאבי אנוש אחרי כל מחזור.',
        preview: ['שם הקורס והמרצה', 'דירוג כללי (1 עד 5)', 'טבלת דירוג של מרכיבי הקורס', 'רמת הקושי והאם תמליצו'],
        tags: ['הדרכה', 'חינוך', 'ארגון'],
      },
    ],
  },
  {
    id: 'community',
    label: 'בריאות, מגזר שלישי וקהילה',
    description: 'מדדו שביעות רצון של מטופלים, תורמים ובוגרים, בעברית ובהתאמה לנייד.',
    icon: 'i-lucide:hand-heart',
    accentClass: 'bg-emerald-50 text-emerald-700',
    templates: [
      {
        name: 'סקר שביעות רצון מטופלים',
        to: '/templates/patient-satisfaction-survey-template',
        description: 'משוב מטופלים אחרי ביקור במרפאה או במכון, בלי שם ובלי פרטים רפואיים: דירוג כללי, נכונות להמליץ, המתנה, יחס והסברים.',
        preview: ['דירוג כללי (1 עד 5 כוכבים)', 'נכונות להמליץ (0 עד 10)', 'זמן ההמתנה, היחס, ההסברים והניקיון', 'פרטי קשר רק למי שמבקש שיחזרו אליו'],
        tags: ['בריאות', 'מרפאה'],
      },
      {
        name: 'טופס משוב על נותני שירותי בריאות',
        to: '/templates/healthcare-provider-feedback-form-template',
        description: 'משוב קצר אחרי ביקור: פרטי המטופל, תאריך הביקור, דירוג חוויית הטיפול מ-1 עד 5 והערות.',
        preview: ['שם המטופל ותאריך הביקור', 'דירוג חוויית הטיפול (1 עד 5)', 'הערות נוספות'],
        tags: ['בריאות'],
      },
      {
        name: 'סקר משוב ושביעות רצון תורמים',
        to: '/templates/donor-feedback-and-satisfaction-survey-template',
        description: 'הבינו מה הניע תורמים לתרום ואיך הם חוו את הקשר עם הארגון: דירוג החוויה, הסיבה לתרומה, והאם ימליצו לאחרים לתמוך.',
        preview: ['דירוג החוויה מול הארגון (1 עד 5)', 'מה הניע אתכם לתרום?', 'האם תמליצו לאחרים לתמוך?', 'הערות נוספות'],
        tags: ['עמותות', 'מגזר שלישי'],
      },
      {
        name: 'טופס משוב והצעות לבוגרים',
        to: '/templates/alumni-feedback-and-suggestions-form-template',
        description: 'משוב מבוגרים: שנת סיום, דירוג החוויה מול המוסד מ-1 עד 5 והצעות לשיפור.',
        preview: ['שם, אימייל ושנת סיום', 'דירוג החוויה מול המוסד (1 עד 5)', 'הצעות לשיפור', 'קבצים מצורפים (מ-Lite)'],
        tags: ['בוגרים', 'קהילה'],
      },
    ],
  },
]

const allTemplates = computed(() => surveyCategories.flatMap((category) => category.templates))
const totalTemplates = computed(() => allTemplates.value.length)

const featuredTemplates = [
  { name: 'סקר שביעות רצון לקוחות', tagline: 'CSAT ו-NPS בטופס אחד', to: '/templates/customer-feedback-and-survey-form-template', icon: 'i-lucide:heart-handshake', accentClass: 'bg-rose-50 text-rose-700' },
  { name: 'סקר שביעות רצון עובדים', tagline: 'דירוג 1 עד 5 בשישה תחומים', to: '/templates/employee-feedback-and-satisfaction-survey-template', icon: 'i-lucide:users', accentClass: 'bg-indigo-50 text-indigo-700' },
  { name: 'טופס חוות דעת על מוצר', tagline: 'דירוג כוכבים וחוות דעת', to: '/templates/product-review-template', icon: 'i-lucide:star', accentClass: 'bg-amber-50 text-amber-700' },
  { name: 'סקר משוב מהקהל לאירוע', tagline: 'משוב אחרי כנס או סדנה', to: '/templates/audience-feedback-and-satisfaction-survey-template', icon: 'i-lucide:calendar-check', accentClass: 'bg-violet-50 text-violet-700' },
]

const howToSteps = [
  { title: 'בוחרים תבנית קרובה למטרה', description: 'מעיינים בגלריה לפי קטגוריה — לקוחות, עובדים, מוצר, אירוע או קהילה — ופותחים את הדוגמה שהכי קרובה למה שאתם רוצים למדוד.' },
  { title: 'רואים תצוגה מקדימה ומעתיקים', description: 'בעמוד התבנית רואים את כל השאלות, ובלחיצה אחת מעתיקים את הסקר לחשבון שלכם כדי לערוך אותו.' },
  { title: 'מתאימים שאלות, מיתוג ו-RTL', description: 'מוסיפים או מורידים שאלות, מסמנים שדות חובה, מפעילים לוגיקה מותנית ומתאימים צבעים ולוגו — הכול בעברית.' },
  { title: 'משתפים ואוספים תגובות', description: 'מפרסמים קישור אחד או מטמיעים את הסקר באתר. התגובות נשמרות בטבלה עם חיפוש וסינון, ומקבלים התראה במייל וייצוא ל-CSV או ל-PDF.' },
]

const metrics = [
  {
    abbr: 'CSAT',
    title: 'שביעות רצון (CSAT)',
    description: 'מודד עד כמה לקוח מרוצה מאינטראקציה ספציפית — רכישה, שירות או תמיכה. מתאים למדידה נקודתית אחרי כל נקודת מגע.',
    question: '״עד כמה היית מרוצה מ...?״ בסולם 1 עד 5.',
    to: '/templates/customer-feedback-and-survey-form-template',
    linkLabel: 'לתבנית סקר שביעות רצון לקוחות',
    accentClass: 'bg-rose-50 text-rose-700',
  },
  {
    abbr: 'NPS',
    title: 'נאמנות (NPS)',
    description: 'מדד נאמנות שמחלק את העונים לממליצים, לניטרליים ולמבקרים לפי שאלה אחת. מתאים למעקב אחר נאמנות לאורך זמן. ב-Formy שואלים אותה בשדה סולם מ-0 עד 10.',
    question: '״עד כמה תמליצו עלינו לחבר?״ בסולם 0 עד 10.',
    to: '/solutions/online-survey-builder',
    linkLabel: 'בניית סקר NPS בבונה הסקרים',
    accentClass: 'bg-sky-50 text-sky-700',
  },
  {
    abbr: 'eNPS',
    title: 'נאמנות עובדים (eNPS)',
    description: 'הגרסה הארגונית של NPS: עד כמה עובדים ימליצו על מקום העבודה. את השאלה מוסיפים לתבנית סקר העובדים בשדה סולם מ-0 עד 10.',
    question: '״עד כמה תמליצו על מקום העבודה?״ בסולם 0 עד 10.',
    to: '/templates/employee-feedback-and-satisfaction-survey-template',
    linkLabel: 'לתבנית סקר שביעות רצון עובדים',
    accentClass: 'bg-indigo-50 text-indigo-700',
  },
]

const valueProps = [
  {
    icon: 'i-lucide:smartphone',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    title: 'נוח למילוי מהנייד',
    description: 'הסקר מותאם למסך הטלפון, והתבניות קצרות. סקר ארוך אפשר לחלק לכמה עמודים.',
  },
  {
    icon: 'i-lucide:gift',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    title: 'חינם, בלי הגבלה על מספר התגובות',
    description: 'במסלול החינמי בונים, מפרסמים ואוספים תגובות בלי הגבלה על מספר הטפסים והתגובות, עד 30 שדות בטופס. סקר עם יותר מ-30 שדות דורש מסלול בתשלום, מ-Lite.',
  },
  {
    icon: 'i-lucide:git-branch',
    accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
    title: 'לוגיקה מותנית ושאלות המשך',
    description: 'מציגים שאלה רק למי שרלוונטי, מדלגים על שאלות מיותרות ושומרים את הסקר קצר וחכם — גם בתוכנית החינמית.',
  },
  {
    icon: 'i-lucide:bar-chart-3',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
    title: 'טבלת תגובות, סיכום וייצוא',
    description: 'כל תגובה נשמרת בטבלה עם מועד השליחה, ואפשר לחפש ולסנן בה. בלשונית הסיכום התשובות מרוכזות לפי שאלה. מייצאים ל-CSV או ל-PDF, ומחברים ל-Google Sheets ול-Make בכל המסלולים, ול-Slack מ-Basic.',
  },
  {
    icon: 'i-lucide:eye-off',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
    title: 'סקר אנונימי לתשובות כנות',
    description: 'בונים סקר בלי שדות מזהים, מבהירים שהמענה אנונימי ומקבלים תשובות גלויות יותר — מצוין לסקרי עובדים ולשאלות רגישות.',
  },
]

const relatedHubs = [
  { title: 'בונה הסקרים — יצירת סקר מאפס', text: 'רוצים לבנות סקר משלכם בלי תבנית? כל סוגי השאלות, לוגיקה מותנית ו-RTL מלא.', to: '/solutions/online-survey-builder', icon: 'i-lucide:clipboard-list' },
  { title: 'סקר שביעות רצון לקוחות', text: 'איך בונים סקר שביעות רצון לקוחות עם שאלות CSAT ו-NPS.', to: '/solutions/customer-feedback-survey', icon: 'i-lucide:smile' },
  { title: 'מדריך: איך בונים סקר בעברית', text: 'כמה שאלות, איך מנסחים, ומתי להשתמש בשאלה פתוחה — צעד אחר צעד.', to: '/blog/how-to-build-a-survey', icon: 'i-lucide:book-open' },
  { title: 'מדריך: סקר שביעות רצון לקוחות', text: 'דוגמאות לשאלות CSAT ו-NPS ואיך הופכים משוב לפעולה.', to: '/blog/customer-satisfaction-survey-guide', icon: 'i-lucide:message-square-heart' },
  { title: 'מדריך: סקר אנונימי', text: 'איך בונים סקר אנונימי ומה כדאי להבהיר למשיבים.', to: '/blog/anonymous-survey-guide', icon: 'i-lucide:shield' },
  { title: 'כל תבניות הסקרים והמשוב', text: 'מאגר התבניות המלא — סקרים, שאלונים וטפסי משוב נוספים.', to: '/templates/types/survey_templates', icon: 'i-lucide:layout-grid' },
]

const faqItems = [
  {
    question: 'מה זו תבנית סקר ואיך משתמשים בה?',
    answer: 'תבנית סקר היא דוגמה מוכנה לסקר או שאלון, עם שאלות מנוסחות מראש וסולמות דירוג, שאפשר להעתיק במקום לבנות מאפס. בוחרים את התבנית הקרובה למטרה, רואים תצוגה מקדימה של כל השאלות בעמוד התבנית, מעתיקים אותה לחשבון בלחיצה, ומתאימים את השאלות, הניסוח והמיתוג לעסק שלכם.',
  },
  {
    question: 'התבניות בעברית מלאה ומימין לשמאל?',
    answer: 'כן. התבניות כתובות בעברית ומוצגות מימין לשמאל: יישור לימין, הודעות שגיאה בעברית וכפתורים בסדר הנכון, גם בנייד.',
  },
  {
    question: 'אפשר להשתמש בתבניות בחינם?',
    answer: 'כן. פותחים חשבון בלי כרטיס אשראי, מעתיקים תבנית, מפרסמים קישור ואוספים תגובות בחינם, בלי הגבלה על מספר התגובות. במסלול החינמי אפשר עד 30 שדות בטופס, וכלולים 5 מסמכים חתומים בחודש קלנדרי. מסלול בתשלום מוסיף, בין השאר, העלאת קבצים והסרת המיתוג מ-Lite, ונתוני צפיות והשלמה מ-Basic.',
  },
  {
    question: 'איזו תבנית מתאימה לסקר שביעות רצון לקוחות?',
    answer: 'לסקר שביעות רצון לקוחות מתאימה תבנית טופס משוב הלקוחות: שאלת שביעות רצון בחמש דרגות (CSAT), שאלת המלצה בסולם 0 עד 10 (NPS), דירוג של זמינות, מקצועיות וזמן טיפול, ושתי שאלות פתוחות. את ציון ה-NPS מחשבים מהתגובות המיוצאות, כי בסיכום התגובות שאלת סולם מקבלת ממוצע ולא ציון NPS.',
  },
  {
    question: 'יש דוגמאות לשאלות סקר בתוך התבניות?',
    answer: 'כן. בתבניות יש שאלות מנוסחות מכמה סוגים: דירוג בכוכבים, טבלת דירוג, בחירה יחידה ומרובה ושאלות פתוחות. אפשר להשתמש בהן כמו שהן או לערוך. בעמוד התבנית רואים תצוגה מקדימה מלאה של כל השאלות לפני שמעתיקים.',
  },
  {
    question: 'מה ההבדל בין CSAT, NPS ו-eNPS?',
    answer: 'CSAT מודד שביעות רצון מאינטראקציה ספציפית בשאלה ״עד כמה היית מרוצה?״ בסולם 1 עד 5. NPS מודד נאמנות בשאלה ״עד כמה תמליצו עלינו?״ בסולם 0 עד 10. eNPS הוא אותו רעיון מול עובדים — ״עד כמה תמליצו על מקום העבודה?״. אפשר לשלב יותר ממדד אחד באותו סקר.',
  },
  {
    question: 'אפשר ליצור סקר אנונימי מתבנית?',
    answer: 'כן. בונים את הסקר בלי שדות מזהים כמו שם או אימייל, מבהירים בפתיחה שהמענה אנונימי, ומשתפים קישור אחד. ככל שנאסף פחות מידע מזהה כך האנונימיות חזקה יותר והתשובות כנות יותר — מצוין לסקרי עובדים ולשאלות רגישות.',
  },
  {
    question: 'איך מנתחים את התגובות שמתקבלות?',
    answer: 'כל תגובה נשמרת בטבלה עם מועד השליחה, ואפשר לחפש ולסנן. בלשונית הסיכום, בכל המסלולים, התשובות מרוכזות לפי שאלה. מייצאים ל-CSV או ל-PDF, ומעבירים את הנתונים ל-Google Sheets או לכלי BI דרך Webhook, כדי לזהות מגמות לאורך זמן.',
  },
]

const seoTitle = computed(() => `תבניות סקר ודוגמאות לסקרים בעברית — מוכנות וחינם | ${appName.value}`)
const seoDescription = computed(() => `${totalTemplates.value} תבניות סקר ודוגמאות בעברית: שביעות רצון לקוחות (CSAT), משוב עובדים, חוות דעת על מוצר והערכת קורס — מוכנות למילוי מהנייד, בחינם.`)
const seoKeywords = 'תבניות סקר, דוגמאות לסקרים, דוגמה לסקר, תבנית סקר מוכנה, דוגמה לסקר שביעות רצון, סקר לדוגמה, דוגמאות לשאלות סקר, תבניות שאלונים, סקר שביעות רצון לקוחות דוגמה, דוגמה לסקר עובדים, תבנית סקר שביעות רצון, סקר NPS, סקר CSAT, סקר eNPS, תבנית סקר משוב, דוגמה לסקר משוב, תבנית שאלון בעברית, סקר משוב לאירוע, תבנית הערכת קורס, תבנית חוות דעת על מוצר, גלריית תבניות סקרים, מאגר תבניות סקר'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  keywords: seoKeywords,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageAlt: () => `${appName.value} — גלריית תבניות סקר ודוגמאות לסקרים בעברית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'תבניות', url: '/templates' },
    { name: 'תבניות סקר ודוגמאות לסקרים', url: '/templates/survey-templates' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'survey-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription.value,
        headline: 'תבניות סקר ודוגמאות לסקרים בעברית',
        inLanguage: 'he-IL',
        datePublished: datePublishedIso,
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        // No primaryImageOfPage: the page shows no image, and the share card is not on it.
        about: [
          { '@type': 'Thing', name: 'תבניות סקר' },
          { '@type': 'Thing', name: 'סקר שביעות רצון' },
          { '@type': 'Thing', name: 'משוב לקוחות' },
          { '@type': 'Thing', name: 'NPS' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#templates-list` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'survey-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#templates-list`,
        name: 'גלריית תבניות סקר בעברית',
        inLanguage: 'he-IL',
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        numberOfItems: allTemplates.value.length,
        itemListElement: allTemplates.value.map((template, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: template.name,
          description: template.description,
          url: absoluteUrl(template.to),
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'survey-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: `איך מתחילים סקר מתבנית מוכנה ב-${appName.value}`,
        description: 'ארבעה שלבים מבחירת תבנית סקר בעברית ועד סקר חי שאוסף תגובות, בלי קוד.',
        inLanguage: 'he-IL',
        totalTime: 'PT10M',
        tool: [{ '@type': 'HowToTool', name: appName.value }],
        step: howToSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.description,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'survey-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
  ],
})
</script>
