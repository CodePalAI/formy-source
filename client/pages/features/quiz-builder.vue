<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">בנאי בוחן וטריוויה</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · בנאי בוחן וטריוויה בעברית
 </p>
 <h1
 id="qb-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 בנאי בוחן וטריוויה בעברית &mdash; שאלות, ניקוד אוטומטי ותוצאה מותאמת לכל ממלא
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 ב-Formy בונים בוחן מקוון או טריוויה בעברית מהשדות של כל טופס: שאלות בחירה ונכון/לא נכון עם ניקוד לכל תשובה, שדה מחושב שמסכם את הנקודות, ופסקת תוצאה לכל טווח ציון. מתאים למורים, למרצים, לקורסים דיגיטליים, להדרכות עובדים ולמועדוני לקוחות.
 </p>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCta.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <a
 href="#scoring"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 איך עובד הניקוד
 </a>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="הוכחות אמינות">
 <li
 v-for="proof in heroProof"
 :key="proof"
 class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
 >
 {{ proof }}
 </li>
 </ul>
 <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
 <PageUpdatedNote :date="lastUpdatedIso" class="mt-4 text-sm leading-6 text-ink-500" />
 </div>
 <div class="lg:col-span-5">
 <figure>
 <picture>
 <CaptureSources
 :jpg="heroShot.jpg"
 :webp="heroShot.webp"
 sizes="(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(heroShot.jpg)"
 :alt="heroShot.alt"
 width="1200"
 height="900"
 class="h-auto w-full rounded-lg border border-ink-100 bg-white shadow-pop"
 loading="eager"
 decoding="async"
 fetchpriority="high"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ heroShot.caption }}</figcaption>
 </figure>
 </div>
 </div>
 </section>

 <!-- In-page nav -->
 <nav
 aria-label="ניווט פנים-עמוד"
 class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 backdrop-blur px-5 py-3 sm:px-6 lg:px-10"
 >
 <ol class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-ink-600">
 <li
 v-for="item in sectionNav"
 :key="item.id"
 >
 <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
 </li>
 </ol>
 </nav>

 <!-- Overview / value -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="qb-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בוחן מקוון בעברית, עם ניקוד ותוצאה לכל ממלא
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בוחן ב-Formy הוא טופס עם ניקוד. כל תשובה בשאלת בחירה שווה מספר נקודות שאתם קובעים, שדה מחושב מסכם אותן, והציון נשמר עם כל תשובה. את הבוחן שולחים בקישור, ב-QR או בהטמעה באתר, ואת הציונים מייצאים ל-Excel או ל-Google Sheets.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="value in valueProps"
 :key="value.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', value.accentClass]" aria-hidden="true">
 <UIcon :name="value.icon" class="h-5 w-5" />
 </div>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ value.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ value.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Question types -->
 <section
 id="question-types"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-question-types-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סוגי שאלות</p>
 <h2 id="qb-question-types-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות שמתאימות לבוחן רציני, למבחן בכיתה ולמשחק טריוויה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ניקוד אוטומטי ניתן בשאלות בחירה ובחירה מרובה: מפעילים בשאלה "ניקוד לכל אפשרות" וקובעים כמה נקודות שווה כל תשובה. מספר, דירוג, סולם ומחוון נכנסים לחישוב כמספר. לכל שאלה אפשר להוסיף טקסט עזרה, ובאותו בוחן אפשר לשלב גם שאלות בלי ניקוד.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="qtype in questionTypes"
 :key="qtype.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ qtype.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ qtype.description }}</p>
 <p class="mt-3 text-xs font-semibold text-ink-500">דוגמה</p>
 <p class="mt-1 text-sm leading-6 text-ink-700">{{ qtype.example }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות הבנאי</p>
 <h2 id="qb-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות, ניקוד, גישה ותוצאות, בלי לכתוב קוד
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in capabilities"
 :key="capability.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ capability.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ capability.description }}</p>
 <ul class="mt-4 space-y-2 text-sm text-ink-700">
 <li
 v-for="bullet in capability.bullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 </li>
 </ul>
 </div>
 </section>

 <!-- Scoring & results -->
 <section
 id="scoring"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-scoring-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">ניקוד ותוצאה</p>
 <h2 id="qb-scoring-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ניקוד אוטומטי בעברית ותוצאה מותאמת אישית לכל ממלא
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בכל שאלת בחירה קובעים כמה נקודות שווה כל תשובה. <NuxtLink to="/features/calculated-fields" class="font-semibold text-brand-700 underline underline-offset-4">שדה מחושב</NuxtLink> מסכם את הנקודות, ואם הוא מוצג בטופס, הממלא רואה את הציון מתעדכן תוך כדי מילוי. לכל טווח ציון כותבים פסקת תוצאה משלו, כך שמורה יכול להבדיל בין "מעולה" ל"כדאי לחזור על החומר", ומותג יכול להבדיל בין "מומחה" ל"מתחיל" בטריוויה.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in scoringPoints"
 :key="point.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ point.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="qb-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה שלבים מהשאלה הראשונה ועד קובץ ציונים ב-Excel
 </h2>
 </div>
 <ol class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-5">
 <li
 v-for="(step, index) in workflowSteps"
 :key="step.title"
 class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 {{ index + 1 }}
 </span>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
 </li>
 </ol>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="qb-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בחנים שאפשר לבנות ב-Formy
 </h2>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="useCase in useCases"
 :key="useCase.label"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ useCase.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מתי זה מתאים</p>
 <h2 id="qb-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתי Formy מתאימה לבוחן, ומתי עדיף כלי אחר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy בונה את הבוחן כטופס. זה עובד טוב כשכל ממלא עונה בזמן שלו, ופחות טוב למשחק חי מול קהל או למבחן מפוקח.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="item in comparison"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתאים ל</dt>
 <dd class="mt-1 text-ink-600">{{ item.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">למה זה משנה</dt>
 <dd class="mt-1 text-ink-600">{{ item.note }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Gallery templates with a score on every option (SEO + GEO plan item #10) -->
 <CapabilityTemplates capability="option-scores" />

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="qb-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="qb-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה ביכולות Formy
 </h2>
 <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="related in relatedLinks"
 :key="related.label"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <NuxtLink :to="related.to" class="text-base font-bold text-brand-700 hover:text-brand-800">
 {{ related.label }}
 </NuxtLink>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ related.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- FAQ -->
 <section
 id="faq"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qb-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="qb-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על בנאי הבוחן והטריוויה של Formy
 </h2>
 </div>
 <div class="mt-8 space-y-3">
 <details
 v-for="(item, index) in faqItems"
 :key="item.question"
 class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 :open="index === 0"
 >
 <summary class="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-bold text-ink-950">
 <span>{{ item.question }}</span>
 <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
 </summary>
 <p class="mt-3 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
 </details>
 </div>
 </div>
 </section>

 <!-- Final CTA -->
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="qb-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="qb-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים לבנות בוחן או טריוויה בעברית, עם ניקוד וייצוא ציונים?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, מתחילים מטופס ריק או מטיוטה של ה-AI, ומשתפים את הקישור בכיתה, במייל או בקבוצת הוואטסאפ של מועדון הלקוחות.
 </p>
 </div>
 <div class="flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCtaFinal.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50"
 >
 {{ primaryCtaFinal.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'pricing', state: { ref: 'features_quiz_builder_final' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
 >
 צפייה במחירים
 </NuxtLink>
 </div>
 </div>
 </section>
 </div>
</template>

<script setup>
import { FEATURE_HERO_SCREENSHOTS } from '~/data/seo/feature-hero-screenshots.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'
import { ltr } from '~/lib/bidi'

definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const customDomainsEntitlement = computed(() => (customDomainsEnabled.value ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור.' : ''))
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/quiz-builder` : '/features/quiz-builder'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/quiz-builder']
const heroImage = heroShot.jpg
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
 const url = publicAssetUrl(assetPath)
 return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_quiz_builder' } }, label: 'בניית בוחן עכשיו' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_quiz_builder' } }, label: 'כניסה לבניית בוחן' }
 }
 return { to: { name: 'register', query: { ref: 'features_quiz_builder' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_quiz_builder_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_quiz_builder_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-05-24'

const seoTitle = computed(() => `בניית בוחן וטריוויה בעברית | מבחן מקוון עם ניקוד | ${appName.value}`)
const seoDescription = computed(() => `בנאי בוחן וטריוויה בעברית של Formy: שאלות בחירה ונכון/לא נכון, ניקוד אוטומטי, תוצאה לפי טווח ציון וייצוא ציונים ל-Excel, לכיתות, לקורסים ולמועדוני לקוחות.`)
const seoKeywords = 'בנאי בוחן, בוחן מקוון, בוחן בעברית, מבחן מקוון, מבחן בעברית, טריוויה בעברית, בנאי טריוויה, חידון מקוון, חידון בעברית, שאלון ידע, בוחן רב-ברירה, בוחן נכון לא נכון, בחני ידע, בחני הדרכה, בוחן לכיתה, בוחן לקורס דיגיטלי, בוחן למועדון לקוחות, בנאי בוחן בחינם, חלופה ל-Google Forms quiz, eLearning בעברית, ניקוד אוטומטי, מערכת מבחנים מקוונת, Formy בוחן'

const heroProof = [
 'ניקוד אוטומטי',
 'תוצאה מותאמת לכל ממלא',
 'ייצוא ל-Excel ו-Google Sheets',
 'מותאם למובייל',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'question-types', label: 'סוגי שאלות' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'scoring', label: 'ניקוד ותוצאה' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'comparison', label: 'מתי זה מתאים' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-list-checks',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'בוחן מקוון בעברית מקצה לקצה',
 description: 'בונים את הבוחן בעברית, מימין לשמאל, והממלאים עונים עליו בעברית, גם מהטלפון. הציונים נשמרים ומיוצאים כמו כל תשובה אחרת.',
 },
 {
 icon: 'i-lucide-target',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'ניקוד אוטומטי',
 description: 'בשאלות בחירה ובחירה מרובה כל תשובה שווה מספר נקודות שאתם קובעים. שדה מחושב מסכם אותן, בלי גיליון Excel נפרד לבדיקה.',
 },
 {
 icon: 'i-lucide-medal',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'תוצאה מותאמת לכל ממלא',
 description: 'לכל טווח ציון כותבים פסקת תוצאה משלו, למשל "כדאי לחזור על החומר" או "מצוין". כל ממלא רואה את הפסקה שמתאימה לציון שלו.',
 },
 {
 icon: 'i-lucide-image',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'תמונה, סרטון ושמע',
 description: 'מוסיפים לבוחן תמונה, סרטון מ-YouTube או מ-Vimeo, או נגן שמע, ואפשר להציג את התשובות בשאלת בחירה כתמונות.',
 },
 {
 icon: 'i-lucide-lock',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'סיסמה ותאריך סגירה',
 description: 'דורשים סיסמה כדי להיכנס לבוחן, קובעים תאריך ושעה שבהם הוא נסגר, ומגבילים את מספר התשובות הכולל.',
 },
 {
 icon: 'i-lucide-bar-chart-3',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'ציונים, ייצוא וסיכום',
 description: 'כל הציונים מופיעים בטבלת התשובות, ובלשונית הסיכום רואים לכל שאלה כמה בחרו בכל תשובה. מייצאים ל-CSV או ל-Excel, או שולחים כל תשובה ל-Google Sheets.',
 },
]

const questionTypes = [
 {
 title: 'בחירה',
 description: 'שאלה עם תשובה אחת מתוך רשימה. מפעילים ניקוד לכל אפשרות ונותנים נקודות לתשובה הנכונה. את התשובות אפשר להציג כטקסט או כתמונות.',
 example: `באיזו שנה הוקמה מדינת ישראל? ${ltr('1947 / 1948 / 1949 / 1950')}`,
 },
 {
 title: 'נכון / לא נכון',
 description: 'שאלת בחירה עם שתי תשובות. מהירה לבנייה ולמענה, ונוחה במיוחד בטלפון.',
 example: 'נכון או לא נכון: ים המלח הוא הנקודה הנמוכה ביותר ביבשה בעולם.',
 },
 {
 title: 'בחירה מרובה',
 description: 'כמה תשובות נכונות מתוך רשימה. כל אפשרות שסומנה מוסיפה את הנקודות שלה, כך שתשובה חלקית מקבלת חלק מהניקוד.',
 example: 'אילו מהערים הבאות שוכנות לחוף הים התיכון? חיפה / טבריה / אשדוד / ערד',
 },
 {
 title: 'דירוג, סולם ומחוון',
 description: 'כוכבים, סולם מספרי או מחוון, לשאלות הערכה עצמית. התשובה היא מספר, ושדה מחושב יכול לצרף אותה לסכום.',
 example: 'דרגו את רמת הביטחון שלכם בנושא: 1 (נמוכה) עד 5 (גבוהה).',
 },
 {
 title: 'הזנת טקסט',
 description: 'תשובה חופשית, קצרה או ארוכה. היא לא מקבלת ניקוד אוטומטי, ואת התשובות קוראים בטבלת התשובות.',
 example: 'הסבירו במילים שלכם מהי משמעות העצמאות עבורכם.',
 },
 {
 title: 'קובץ (מ-Lite)',
 description: 'הממלא מעלה תמונה, מסמך או PDF כתשובה. מתאים לעבודות ולפרויקטים, שנבדקים ידנית.',
 example: 'העלו תמונה של העבודה שבניתם בעקבות החומר שנלמד.',
 },
]

const capabilities = computed(() => [
 {
 title: 'בנייה ויזואלית בגרירה ושחרור',
 description: 'מוסיפים שאלות, גוררים סדר ועורכים תשובות בעברית בלי לכתוב שורת קוד — תצוגה מקדימה חיה בכל שינוי.',
 bullets: [
 'תצוגה מקדימה חיה למובייל ולדסקטופ',
 'שמירה אוטומטית, וחזרה לגרסה קודמת מבייסיק',
 'טיוטת שאלות מתיאור בעברית, עם בנאי הטפסים מבוסס AI',
 ],
 },
 {
 title: 'ניקוד וטווחי תוצאה',
 description: 'ניקוד לכל אפשרות בשאלות בחירה, שדה מחושב שמסכם את הנקודות, ופסקת תוצאה לכל טווח ציון.',
 bullets: [
 'ניקוד לכל אפשרות בשאלות בחירה ובחירה מרובה',
 'שדה מחושב שמסכם את הנקודות, או מחשב ממוצע',
 'פסקת תוצאה לכל טווח ציון',
 ],
 },
 {
 title: 'גישה וסגירה',
 description: 'קובעים מי נכנס לבוחן ועד מתי אפשר לענות. אין מגבלת זמן למילוי ואין הגבלת ניסיונות לכל ממלא.',
 bullets: [
 'סיסמה לכניסה לבוחן',
 'תאריך ושעת סגירה, עם הודעה משלכם למי שמגיע אחרי',
 'הגבלת מספר התשובות הכולל, ו-CAPTCHA נגד שליחה אוטומטית',
 ],
 },
 {
 title: 'לוגיקה מותנית בין שאלות',
 description: 'מציגים שאלות שונות בהתאם לתשובות קודמות — מתאים למבחני התאמה, מסלולי למידה ולחידונים אישיים.',
 bullets: [
 'הצגה והסתרה של שאלות לפי תשובה',
 'דילוג לעמוד אחר בבוחנים מרובי עמודים',
 'סיום אחר לפי התשובות או לפי הציון',
 ],
 },
 {
 title: 'התאמה למותג ולחוויית מובייל',
 description: 'הבוחן צריך להרגיש חלק מהאתר של בית הספר, של החברה או של המותג — לא כמו טופס חיצוני.',
 bullets: [
 'צבע, פונט, לוגו ותמונת כותרת',
 'מותאם לטלפון, לטאבלט ולמחשב',
 customDomainsEnabled.value
 ? 'הסרת מיתוג Formy מ-Lite; זכאות לדומיין משלכם מ-Basic, בכפוף לזמינות בפריסה'
 : 'הסרת מיתוג Formy מ-Lite',
 ],
 },
 {
 title: 'ייצוא ואינטגרציות',
 description: 'כל ציון נשמר עם התשובה, ואפשר לייצא אותו או להעביר אותו למערכת אחרת.',
 bullets: [
 'ייצוא ל-CSV או ל-Excel',
 'שורה ב-Google Sheets לכל תשובה',
 'התראה במייל ו-Webhook בכל תשובה, ו-Slack מ-Basic',
 ],
 },
])

const scoringPoints = [
 {
 title: 'נקודות לכל תשובה',
 description: 'נותנים לתשובה הנכונה נקודה אחת, או חמש בשאלה קשה. אפשרות בלי ניקוד שווה אפס.',
 },
 {
 title: 'כמה תשובות נכונות',
 description: 'בשאלת בחירה מרובה כל אפשרות שסומנה מוסיפה את הנקודות שלה, כך שתשובה חלקית מקבלת חלק מהניקוד.',
 },
 {
 title: 'פסקת תוצאה לכל טווח',
 description: 'מתחילים משלושה טווחים, ואפשר להוסיף, למחוק ולשנות. לדוגמה: "צריך עוד תרגול", "טוב מאוד", "מצוין".',
 },
 {
 title: 'סיום לפי הציון',
 description: 'בסיומים מותנים בוחרים הודעת סיום אחרת לכל טווח ציון, ומ-Lite גם הפניה לכתובת אחרת.',
 },
 {
 title: 'כפתור המשך בעמוד התודה',
 description: 'מוסיפים לעמוד התודה כפתור כמו "לשיעור הבא" או "להצטרפות למועדון".',
 },
 {
 title: 'התראה במייל',
 description: 'על כל תשובה מגיעה אליכם התראה במייל, עם התשובות ושדה הציון. מ-Lite אפשר לשלוח גם לממלא עותק של התשובות.',
 },
]

const workflowSteps = [
 {
 title: 'פותחים טופס חדש',
 description: 'מתחילים מטופס ריק, או מתארים את הבוחן בעברית ומקבלים מה-AI טיוטת שאלות לעריכה.',
 },
 {
 title: 'מוסיפים שאלות',
 description: 'שאלות בחירה, בחירה מרובה, נכון/לא נכון וטקסט חופשי, עם תמונה, סרטון או טקסט עזרה לפי הצורך.',
 },
 {
 title: 'קובעים ניקוד ותוצאה',
 description: 'מפעילים ניקוד לכל אפשרות, מוסיפים שדה מחושב שמסכם את הנקודות, וכותבים פסקת תוצאה לכל טווח ציון.',
 },
 {
 title: 'משתפים את הבוחן',
 description: 'שולחים קישור בוואטסאפ ובמייל, מטמיעים באתר WordPress / Wix / Webflow, או מדפיסים QR לסריקה בכיתה ובסניף.',
 },
 {
 title: 'קוראים את הציונים',
 description: 'כל ציון נשמר עם התשובה בטבלת התשובות. מייצאים ל-CSV או ל-Excel, או מקבלים כל תשובה כשורה ב-Google Sheets.',
 },
]

const useCases = [
 {
 label: 'בחני ידע למורים ולמרצים',
 description: 'מבחני אמצע ומבחני סיום יחידה בעברית עם ניקוד אוטומטי, מתאימים לתיכון, לאוניברסיטה ולחוגים פרטיים.',
 },
 {
 label: 'מבחני סיום הדרכת עובדים',
 description: 'מבחן ידע אחרי הדרכת עובדים חדשים, הדרכת בטיחות בעבודה או הדרכת מערכת חדשה — עם קובץ ציונים למנהל ההדרכה.',
 },
 {
 label: 'חידוני מותג למועדון לקוחות',
 description: 'משחק "כמה אתם מכירים את המותג?" עם תוצאה מותאמת אישית והנעה להזמנה הבאה או להצטרפות למועדון.',
 },
 {
 label: 'טריוויה לאירוע חברה',
 description: 'משחק טריוויה למסיבת חברה, יום גיבוש או מפגש Zoom של צוות מבוזר — מהמובייל של כל משתתף.',
 },
 {
 label: 'מבחני התאמה ומסע לקוח',
 description: 'שאלון "איזה מסלול מתאים לך?" שמסתיים בהמלצה לפי התשובות. מתאים לפיננסים, לביטוח, לאימון אישי ולקוסמטיקה.',
 },
 {
 label: 'בחני סיום קורס דיגיטלי',
 description: 'בוחן אחרון בקורס מקוון, עם פסקת תוצאה לפי הציון וכפתור שמפנה את הלומד למודול הבא.',
 },
 {
 label: 'מבחני התאמה לתפקיד',
 description: 'מבחן ידע מקצועי למועמדים בתהליך גיוס, עם ציון לכל מועמד בטבלת התשובות.',
 },
 {
 label: 'מבחני בית ספר ומועדוני נוער',
 description: 'בחני סיום שנה, חידוני יהדות, חידוני ידע כללי וטריוויה במחנה קיץ — חוויה במובייל בעברית מלאה.',
 },
 {
 label: 'סקרי הערכה וחזרה על חומר',
 description: 'בוחן חזרה לפני המבחן הגדול, סקר הערכה עצמית או בדיקת רמה לפני קורס — עם תוצאה אישית והמלצה.',
 },
]

const comparison = [
 {
 title: 'בוחן שכל אחד ממלא בזמן שלו',
 description: 'שולחים את הבוחן בקישור, ב-QR או בהטמעה באתר. כל ממלא עונה מתי שנוח לו, והציון נשמר עם התשובה.',
 bestFor: 'מורים, מרצים, מנהלי הדרכה ומועדוני לקוחות שצריכים לאסוף ציונים בעברית ולשמור אותם במקום אחד.',
 note: 'הבוחן יושב באותה מערכת עם שאר הטפסים של העסק, עם ייצוא ל-Excel, Google Sheets ו-Webhook.',
 },
 {
 title: 'משחק חי מול קהל',
 description: 'ב-Formy אין מצב משחק חי: אין מסך מנחה, אין טיימר לשאלה ואין לוח מובילים.',
 bestFor: 'טריוויה שכל משתתף משחק לבד מהטלפון, למשל בקמפיין, בדף של המותג או בקבוצת וואטסאפ.',
 note: 'לטריוויה חיה, שבה מנחה מקרין שאלה והקהל עונה בזמן אמת, עדיף כלי ייעודי למשחק חי.',
 },
 {
 title: 'מבחן מפוקח',
 description: 'ב-Formy אין מגבלת זמן למילוי, אין ערבוב שאלות ואין הגבלה לניסיון אחד לכל ממלא.',
 bestFor: 'בחני תרגול, חזרה על חומר, סיום הדרכה ושאלוני התאמה, שבהם אין צורך בהשגחה.',
 note: 'למבחן רשמי שדורש השגחה ומניעת העתקות, עדיף כלי מבחנים ייעודי.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'בנאי טפסים מבוסס AI בעברית',
 description: 'מתארים את הבוחן בעברית ומקבלים טיוטת שאלות לעריכה.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'טפסים מרובי עמודים',
 description: 'בוחן ארוך נוח יותר כשמחלקים אותו לעמודים עם פס התקדמות — בלי לאבד את הממלא באמצע.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'לוגיקה מותנית בטפסים',
 description: 'מציגים שאלות שונות לפי תשובות קודמות — בסיס לבוחני התאמה ולחידוני מסע לקוח.',
 to: '/features/conditional-logic',
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'מטמיעים את הבוחן באתר WordPress, Wix, Shopify או Webflow.',
 to: '/features/embed-forms',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלול חינמי להתחלה, ומסלולים בתשלום עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_quiz_builder_related' } },
 },
 {
 label: 'בונה סקרים בעברית',
 description: 'מדריך לבניית סקר מקוון בעברית — סוגי שאלות, סולמות דירוג ולוגיקה מותנית שמתאימה את עצמה.',
 to: '/solutions/online-survey-builder',
 },
]

const faqItems = computed(() => [
 {
 question: 'איך בונים בוחן מקוון בעברית ב-Formy?',
 answer: 'יוצרים טופס חדש, או מתארים את הבוחן ל-AI ומקבלים טיוטת שאלות. מוסיפים שאלות בחירה ובחירה מרובה, ובכל אחת מפעילים "ניקוד לכל אפשרות" ונותנים נקודות לתשובות הנכונות. מוסיפים שדה מחושב שמסכם את הנקודות, ובו מגדירים פסקת תוצאה לכל טווח ציון. את הבוחן משתפים בקישור, ב-QR או בהטמעה באתר.',
 },
 {
 question: 'אילו סוגי שאלות נתמכים בבנאי הבוחן?',
 answer: 'כל שדות הטופס: בחירה, בחירה מרובה, הזנת טקסט, מספר, דירוג, סולם, מחוון, מטריצה, תאריך ושעה, ומ-Lite גם קובץ. ניקוד לכל אפשרות זמין בבחירה ובבחירה מרובה, ומספר, דירוג, סולם ומחוון נכנסים לחישוב כמספר. שאלת נכון/לא נכון בונים כשאלת בחירה עם שתי תשובות. תשובה בטקסט חופשי לא מקבלת ניקוד אוטומטי.',
 },
 {
 question: 'איך הניקוד האוטומטי עובד?',
 answer: 'בכל שאלת בחירה קובעים כמה נקודות שווה כל תשובה, ושדה מחושב מסכם את הנקודות של השאלות שבחרתם. אם השדה מוצג בטופס, הממלא רואה את הציון מתעדכן תוך כדי מילוי. בשליחה Formy מחשבת את הציון מחדש ושומרת אותו עם התשובה. תשובות פתוחות לא נבדקות ולא נכנסות לציון.',
 },
 {
 question: 'אפשר להציג תוצאה שונה לפי הציון?',
 answer: 'כן. בשדה המחושב בוחרים "הוספת מסקנה לכל טווח ניקוד": הציון מתחלק לשלושה טווחים, ולכל טווח יש פסקת תוצאה משלו. אפשר להוסיף טווחים, למחוק ולשנות אותם. הפסקה מופיעה בטופס כשהציון נכנס לטווח שלה. עם סיומים מותנים אפשר להציג גם הודעת סיום אחרת לכל טווח ציון אחרי השליחה.',
 },
 {
 question: 'אפשר להגביל זמן או מספר ניסיונות לבוחן?',
 answer: 'לא. ב-Formy אין מגבלת זמן למילוי ואין הגבלה למספר הניסיונות של כל ממלא. אפשר לקבוע תאריך ושעה שבהם הבוחן נסגר, להגביל את מספר התשובות הכולל ולדרוש סיסמה לכניסה.',
 },
 {
 question: 'מתי כדאי לבנות את הבוחן ב-Formy?',
 answer: 'כשהבוחן צריך לעבוד בעברית מימין לשמאל, לתת ציון ותוצאה לכל ממלא ולשבת באותה מערכת עם שאר הטפסים של העסק: ייצוא ל-Excel, חיבור ל-Google Sheets, Webhook ו-Make, ומנוי בשקלים. אם הבוחן שלכם כבר עובד טוב בכלי אחר, אין סיבה לעבור רק בשבילו.',
 },
 {
 question: 'אפשר להחליף את Kahoot ב-Formy לטריוויה?',
 answer: 'תלוי בסוג הטריוויה. ב-Formy אין משחק חי: אין מסך מנחה, אין טיימר לשאלה ואין לוח מובילים. Formy מתאימה לטריוויה שכל משתתף משחק לבד מהטלפון, בזמן שנוח לו, למשל בקמפיין שיווקי, בדף של המותג או בקבוצת וואטסאפ של מועדון לקוחות.',
 },
 {
 question: 'איך מייצאים את הציונים לכיתה או למועדון לקוחות?',
 answer: 'בטבלת התשובות של הבוחן אפשר לחפש ולייצא ל-CSV או ל-Excel. אפשר גם לחבר את הבוחן ל-Google Sheets, כך שכל תשובה תיכתב כשורה חדשה בגיליון, או לשלוח כל תשובה למערכת אחרת ב-Webhook או ב-Make.',
 },
 {
 question: 'אפשר להוסיף תמונות, סרטונים או הקלטות שמע לשאלות?',
 answer: 'כן. מוסיפים לבוחן בלוק תמונה, סרטון מקישור של YouTube או Vimeo, או נגן שמע מקובץ או מקישור ישיר. בשאלת בחירה אפשר להציג את התשובות כתמונות. זה מתאים לבחני זיהוי, למבחני שפה ולחידוני מותג.',
 },
 {
 question: 'יש מסלול חינמי לבנאי הבוחן?',
 answer: `כן. אפשר לבנות ולפרסם בוחן בעברית במסלול החינמי, בלי כרטיס אשראי ובלי הגבלה על מספר הטפסים והתשובות, עד 30 שדות בטופס. לייט מסיר את מגבלת השדות ואת המיתוג, בייסיק מוסיף אנליטיקה, אינטגרציות מתקדמות והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${customDomainsEntitlement.value}`,
 },
 {
 question: 'הבוחן עובד טוב גם במובייל ובאייפד?',
 answer: 'כן. הבוחן מותאם רספונסיבית למובייל, לאייפד ולמחשב, עם יישור עברי, גודל כפתורים נוח לאצבע ותצוגה ברורה של תשובות רב-ברירה. תלמידים יכולים לעשות את הבוחן בכיתה מהטלפון, ומשתתפים במשחק טריוויה יכולים להצטרף מהמובייל בלי להתקין אפליקציה.',
 },
 {
 question: 'אפשר לשמור על הוגנות הבוחן ולמנוע העתקות?',
 answer: 'רק חלקית. אפשר לדרוש סיסמה, לקבוע מתי הבוחן נסגר, להגביל את מספר התשובות הכולל ולהפעיל CAPTCHA. אין ערבוב שאלות, אין מגבלת זמן ואין חסימה של מילוי חוזר, ולכן למבחן מפוקח עדיף כלי מבחנים ייעודי.',
 },
])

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
 ogImageAlt: () => `${appName.value} — בנאי בוחן וטריוויה בעברית עם ניקוד אוטומטי`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'בנאי בוחן וטריוויה', url: '/features/quiz-builder' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'qb-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'בנאי בוחן וטריוויה בעברית עם ניקוד אוטומטי',
 inLanguage: 'he-IL',
 datePublished: '2026-05-24',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(heroImage),
 width: heroShot.width,
 height: heroShot.height,
 caption: heroShot.caption,
 },
 about: [
 { '@type': 'Thing', name: 'בנאי בוחן בעברית' },
 { '@type': 'Thing', name: 'בנאי טריוויה' },
 { '@type': 'Thing', name: 'מבחן מקוון בעברית' },
 { '@type': 'Thing', name: 'ניקוד אוטומטי לבוחן' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: `${appName.value} — בנאי בוחן וטריוויה`,
 applicationCategory: 'EducationalApplication',
 applicationSubCategory: 'Quiz Builder',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: capabilities.value.flatMap((capability) => [
 capability.title,
 ...capability.bullets,
 ]),
 offers: {
 '@type': 'Offer',
 price: '0',
 priceCurrency: 'ILS',
 availability: 'https://schema.org/InStock',
 url: canonicalUrl.value,
 },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'בנאי בוחן וטריוויה מקוון בעברית עם ניקוד אוטומטי',
 name: `${appName.value} — בנאי בוחן בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'EducationalAudience', audienceType: 'מורים, מרצים, מנהלי הדרכה ועסקים בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Online Quiz Builder',
 serviceOutput: [
 'בוחן מקוון בעברית',
 'ניקוד אוטומטי לכל שאלה',
 'תוצאה מותאמת לכל ממלא',
 'ציונים מיוצאים ל-Excel',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות בנאי בוחן',
 itemListElement: capabilities.value.map((cap) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: cap.title,
 description: cap.description,
 },
 })),
 },
 offers: {
 '@type': 'Offer',
 price: '0',
 priceCurrency: 'ILS',
 availability: 'https://schema.org/InStock',
 url: canonicalUrl.value,
 },
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך לבנות בוחן או טריוויה בעברית עם ${appName.value}`,
 description: 'תהליך 5 שלבים לבניית בוחן מקוון בעברית: פותחים טופס, מוסיפים שאלות, קובעים ניקוד ותוצאה, משתפים את הקישור וקוראים את הציונים.',
 inLanguage: 'he-IL',
 totalTime: 'PT15M',
 tool: [{ '@type': 'HowToTool', name: appName.value }],
 step: workflowSteps.map((step, index) => ({
 '@type': 'HowToStep',
 position: index + 1,
 name: step.title,
 text: step.description,
 url: `${canonicalUrl.value}#workflow`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-capabilities-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות בנאי הבוחן והטריוויה ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.value.length,
 itemListElement: capabilities.value.map((cap, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: cap.title,
 description: cap.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-questiontypes-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#question-types-list`,
 name: 'סוגי שאלות נתמכים בבנאי הבוחן',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: questionTypes.length,
 itemListElement: questionTypes.map((qt, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: qt.title,
 description: qt.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qb-faq-jsonld',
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
details > summary::-webkit-details-marker {
 display: none;
}
</style>
