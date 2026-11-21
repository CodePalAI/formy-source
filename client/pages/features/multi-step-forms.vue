<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">טפסים מרובי עמודים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · טפסים מרובי שלבים בעברית
 </p>
 <h1
 id="msf-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 טפסים מרובי עמודים בעברית &mdash; פס התקדמות, ניווט קדימה ואחורה ושמירה אוטומטית של התשובות
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עם Formy מפצלים טופס ארוך לכמה עמודים קצרים, או מציגים שאלה אחת בכל מסך. פס התקדמות מראה למשיב כמה כבר מילא, כפתור "הקודם" מחזיר אותו לתקן, ואם סגר את הדף באמצע, התשובות מחכות לו באותו דפדפן. כך גם טופס גיוס, קליטת עובד או בקשה ארוכה נשאר ברור עד הסוף.
 </p>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCta.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'templates', state: { ref: 'features_multi_step_forms' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות מרובות שלבים
 </NuxtLink>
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
 height="767"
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
 aria-labelledby="msf-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="msf-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 למה לפצל טופס ארוך לכמה עמודים קצרים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מסך אחד עם עשרים וחמישה שדות נראה כמו הרבה עבודה. כשמחלקים אותו לעמודים לפי נושא &mdash; פרטים, פירוט הבקשה, מסמכים, אישור &mdash; בכל מסך יש רק מה שצריך עכשיו, ושגיאה מתגלה בעמוד שבו היא קרתה ולא בסוף. ב-Formy זה לא תוסף: מעבר עמוד הוא בלוק רגיל בבנאי הטופס.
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

 <!-- When to use multi-step -->
 <section
 id="fit"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-fit-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מתי לפצל לעמודים?</p>
 <h2 id="msf-fit-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס אחד ארוך, או טופס רב-שלבי קצר &mdash; איך לבחור נכון
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לא כל טופס צריך להיות רב-עמודי. טופס "צור קשר" קצר עדיף בעמוד אחד. אבל כשהטופס ארוך, כשאוספים גם פרטים אישיים וגם מסמכים, או כשמסלולים שונים צריכים שאלות שונות, עמודים לפי נושא עושים אותו ברור יותר.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 כלל אצבע: נושא אחד לכל עמוד (פרטים אישיים, פרטי בקשה, מסמכים, אישור), כפתור "הבא" עם טקסט ברור, ופס התקדמות בראש הטופס.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="fitPoint in fitPoints"
 :key="fitPoint.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ fitPoint.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ fitPoint.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות הטופס הרב-שלבי</p>
 <h2 id="msf-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה יש בטופס מרובה עמודים, בעברית ובטלפון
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

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="msf-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה שלבים מהבנייה ועד התגובות הראשונות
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

 <!-- Conversion / Best practices -->
 <section
 id="conversion"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-conversion-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">כללי אצבע</p>
 <h2 id="msf-conversion-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כמה כללים לטופס רב-שלבי שקל למלא
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 פיצול לעמודים הוא רק חצי מהעבודה. גם הסדר, הניסוח והשדות שבעמוד הראשון משפיעים על החוויה. אלה כללי אצבע, לא חוקים: בדקו אותם בטופס שלכם.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="practice in bestPractices"
 :key="practice.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ practice.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ practice.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="msf-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישים שבהם טופס מרובה עמודים פשוט עובד טוב יותר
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

 <!-- Templates -->
 <section
 id="templates"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="msf-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות שמתחילים מהן במקום לבנות מאפס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 תבניות בעברית לגיוס עובדים, לקליטת עובד חדש ולהצטרפות לקוח. פותחים תבנית, מוסיפים מעברי עמוד במקומות שמתאימים לכם, ומשנים כל שדה.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in stepTemplates"
 :key="template.label"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <NuxtLink :to="template.to" class="text-base font-bold text-brand-700 hover:text-brand-800">
 {{ template.label }}
 </NuxtLink>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ template.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Gallery templates whose form is already split into pages (SEO + GEO plan item #10) -->
 <CapabilityTemplates
 capability="form-styles-and-pages"
 :exclude="stepTemplates.map((item) => String(item.to).replace(/^\/templates\//, ''))"
 />

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="msf-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="msf-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 עמוד אחד או כמה עמודים: מה משתנה בטופס
 </h2>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
				<table class="min-w-full text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50 text-ink-700">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold">נושא</th>
 <th scope="col" class="px-4 py-3 font-bold">טופס בעמוד אחד</th>
 <th scope="col" class="px-4 py-3 font-bold">טופס מרובה עמודים</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr
 v-for="row in comparisonRows"
 :key="row.feature"
 >
					  <th scope="row" class="bg-ink-50/50 px-4 py-3 text-end font-semibold text-ink-900">{{ row.feature }}</th>
 <td class="px-4 py-3 leading-6">{{ row.single }}</td>
 <td class="px-4 py-3 leading-6">{{ row.multi }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="msf-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="msf-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="msf-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="msf-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על טפסים מרובי עמודים ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="msf-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="msf-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים לבנות טופס רב-שלבי שלקוחות מסיימים?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, מתחילים מתבנית מוכנה בעברית או מהאפס, ומפצלים את הטופס לעמודים בלחיצה. הקישור הראשון יוצא לוואטסאפ או למייל בעוד דקות בודדות.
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
 :to="{ name: 'pricing', state: { ref: 'features_multi_step_forms_final' } }"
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
definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/multi-step-forms` : '/features/multi-step-forms'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/multi-step-forms']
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
 return { to: { name: 'forms-create', query: { ref: 'features_multi_step_forms' } }, label: 'יצירת טופס רב-שלבי' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_multi_step_forms' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_multi_step_forms' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_multi_step_forms_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_multi_step_forms_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `טפסים מרובי עמודים בעברית | פס התקדמות וניווט | ${appName.value}`)
const seoDescription = computed(() => `בונים טופס רב-שלבי בעברית עם Formy: מעברי עמוד, פס התקדמות, ניווט קדימה ואחורה, שמירה אוטומטית של התשובות ולוגיקה מותנית בין עמודים. חינם להתחלה.`)
const seoKeywords = 'טפסים מרובי עמודים, טופס רב שלבי, טופס רב-שלבי, multi step form, multi page form, פס התקדמות בטופס, ניווט בטופס, שמירה בין שלבים בטופס, טופס ארוך בעברית, טפסי גיוס עובדים, טופס רישום למכרז, טופס חיתום ביטוח, אונבורדינג לקוח, שיעור השלמה של טפסים, נטישת טפסים, טופס מתקדם בעברית, Formy טופס רב שלבי'

const heroProof = [
 'פס התקדמות אוטומטי',
 'ניווט קדימה ואחורה',
 'שמירה אוטומטית בדפדפן',
 'מובייל, אייפד ומחשב',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'fit', label: 'מתי לפצל' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'conversion', label: 'כללי אצבע' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-layout-list',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'פיצול לעמודים בבנאי הטופס',
 description: 'מוסיפים בלוק "מעבר עמוד" בין השדות, וכל מה שאחריו עובר לעמוד הבא. את השדות ואת מעברי העמוד מזיזים בגרירה.',
 },
 {
 icon: 'i-lucide-trending-up',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'פס התקדמות בראש הטופס',
 description: 'פס דק מתמלא ככל שהמשיב מתקדם: בטופס קלאסי לפי שאלות החובה שכבר ענה עליהן, ובסגנון הממוקד לפי השאלה שבה הוא נמצא. הוא פועל כברירת מחדל, ואפשר לכבות אותו.',
 },
 {
 icon: 'i-lucide-arrow-right-left',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'ניווט קדימה ואחורה בלי איבוד נתונים',
 description: 'כפתור "הקודם" מחזיר את המשיב לעמוד שממנו הגיע, גם כשהלוגיקה דילגה על עמודים. מה שכבר מילא נשאר במקומו.',
 },
 {
 icon: 'i-lucide-save',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'שמירה אוטומטית בין שלבים',
 description: 'Formy שומרת את התשובות של המשיב בדפדפן שלו בזמן המילוי. אם הוא סוגר את הדף וחוזר לאותו קישור באותו דפדפן, התשובות מכל השלבים מחכות לו.',
 },
 {
 icon: 'i-lucide-git-branch',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'לוגיקה מותנית בין עמודים',
 description: 'כלל על מעבר העמוד שולח את המשיב לעמוד אחר לפי התשובות שלו, וכללי הצגה והסתרה קובעים אילו שדות יופיעו. עמוד שכל השדות בו מוסתרים לא מוצג. כך טופס אחד משרת כמה מסלולים.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'בדיקת שדות בכל עמוד, לא רק בסוף',
 description: 'לחיצה על "הבא" בודקת את השדות בעמוד הנוכחי, והודעת השגיאה מופיעה בעברית ליד השדה. המשיב לא מגלה רק בשליחה שעליו לחזור לעמוד הראשון.',
 },
]

const fitPoints = [
 {
 title: 'טפסים עם הרבה שדות',
 description: 'כשהטופס כבר לא נכנס במסך טלפון אחד, עמודים לפי נושא קלים יותר לקריאה מגלילה ארוכה.',
 },
 {
 title: 'טפסים שמשלבים שדות ומסמכים',
 description: 'כשיש פרטים אישיים, פירוט עסקי וגם העלאת קובץ, הפרדה לעמודים מבהירה מה צריך בכל שלב, וההעלאה מקבלת עמוד משלה.',
 },
 {
 title: 'טפסים עם מסלולי לקוח שונים',
 description: 'יחיד מול חברה, עוסק פטור מול עוסק מורשה, מועמד פנימי מול חיצוני — לוגיקה מותנית בין עמודים פותרת את זה בלי להעמיס.',
 },
 {
 title: 'טפסים שמסתיימים בחתימה',
 description: 'כשהחתימה הדיגיטלית בעמוד אחרון נפרד, הלקוח מגיע אליה רק אחרי שמילא את כל הפרטים.',
 },
 {
 title: 'טפסים שממלאים בכמה ישיבות',
 description: 'כשהמשיב צריך לחפש מסמך או לבדוק פרט, השמירה האוטומטית שומרת את מה שכבר מילא, והוא חוזר לאותו קישור באותו דפדפן.',
 },
 {
 title: 'טפסים שרוצים לדעת מי לא סיים',
 description: 'מ-Basic, תגובות חלקיות שומרות את מה שמולא גם כשהמשיב לא שלח, ובלשונית האנליטיקה רואים צפיות, תגובות ואחוז השלמה.',
 },
]

const capabilities = computed(() => [
 {
 title: 'פיצול לעמודים בבנאי הטופס',
 description: 'מוסיפים בלוק "מעבר עמוד" ומסדרים את השדות בקבוצות לפי נושא: פרטים אישיים, פרטי הבקשה, מסמכים, אישור.',
 bullets: [
 'מעברי עמוד שמזיזים בגרירה, כמו כל שדה',
 'בלוק טקסט בראש כל עמוד לכותרת ולהסבר',
 'תצוגה מקדימה של הטופס לפני הפרסום',
 ],
 },
 {
 title: 'פס התקדמות',
 description: 'פס דק בראש הטופס שמתמלא מימין לשמאל. בטופס קלאסי הוא מתקדם לפי שאלות החובה שנענו, ובסגנון הממוקד לפי השאלה הנוכחית.',
 bullets: [
 'פועל כברירת מחדל, ואפשר לכבות אותו בהגדרות',
 'בטופס מוטמע באתר הוא מופיע מתחת לכותרת',
 'קורא מסך מקריא את ההתקדמות בעברית',
 ],
 },
 {
 title: 'ניווט קדימה ואחורה',
 description: 'כפתורי "הבא" ו"הקודם" בעברית, והתשובות נשארות במקומן כשחוזרים לעמוד קודם.',
 bullets: [
 'טקסט משלכם לכפתורים בכל מעבר עמוד',
 '"הקודם" חוזר במסלול שהמשיב עבר בפועל, גם אחרי דילוג',
 'אין איבוד תשובות במעבר בין עמודים',
 ],
 },
 {
 title: 'שמירה אוטומטית והמשך מאוחר',
 description: 'המשיב עוזב באמצע? התשובות מכל העמודים נשמרות בדפדפן שלו, ומחכות לו כשהוא פותח שוב את אותו קישור באותו דפדפן.',
 bullets: [
 'פועלת כברירת מחדל בטופס חדש, בכל המסלולים',
 'הטופס נפתח מהעמוד הראשון, עם כל מה שכבר מולא',
 'מבייסיק: תגובות חלקיות, כדי לראות גם מי שלא סיים',
 ],
 },
 {
 title: 'לוגיקה מותנית בין שלבים',
 description: 'כללים שקובעים לאן "הבא" מוביל ואילו שדות מוצגים, לפי התשובות בעמודים הקודמים.',
 bullets: [
 'דילוג קדימה לעמוד מסוים לפי תשובה',
 'הצגה והסתרה של שדות לפי בחירה',
 'מסך סיום אחר לפי התשובות',
 ],
 },
 {
 title: 'בדיקת שדות ושגיאות בעברית',
 description: 'השדות נבדקים לפני המעבר לעמוד הבא, עם הודעות שגיאה בעברית ברורה.',
 bullets: [
 'בדיקה בכל לחיצה על "הבא", לא רק בשליחה',
 'הודעת שגיאה בעברית ליד השדה',
 'אי אפשר להתקדם לפני ששדות החובה בעמוד מולאו',
 ],
 },
 {
 title: 'תגובות חלקיות ואנליטיקה',
 description: 'מ-Basic אפשר לשמור גם את התשובות של מי שלא סיים, ולראות לכל טופס צפיות, תגובות ואחוז השלמה.',
 bullets: [
 'מ-Basic: תגובות חלקיות מסומנות בטבלת התגובות',
 'מ-Basic: צפיות, תגובות ואחוז השלמה בלשונית האנליטיקה',
 'סיכום תשובות לפי שאלה בכל המסלולים',
 ],
 },
 paymentsEnabled.value
 ? {
 title: 'תשלום וחתימה בעמוד אחרון',
 description: 'משלבים תשלום בכרטיס אשראי דרך Stripe, או חתימה דיגיטלית, בעמוד נפרד בסוף — לחוויה נקייה.',
 bullets: [
 'תשלום בכרטיס אשראי בתוך הטופס, בחשבון Stripe זכאי',
 'חתימה דיגיטלית עם תיעוד IP, מכשיר ומועד השליחה לפי שעון השרת',
 'PDF מסודר עם כל ההגשה אחרי השלמה',
 ],
 }
 : {
 title: 'חתימה בעמוד אחרון',
 description: 'מציבים את החתימה הדיגיטלית בעמוד נפרד בסוף, אחרי שהלקוח מילא את כל הפרטים — לחוויה נקייה.',
 bullets: [
 'חתימה דיגיטלית עם תיעוד IP, מכשיר ומועד השליחה לפי שעון השרת',
 'PDF מסודר עם כל ההגשה אחרי השלמה',
 'אחרי השליחה: קישור לעמוד התשלום שלכם בהודעת התודה, או הפניה אוטומטית מ-Lite',
 ],
 },
 {
 title: 'אוטומציות אחרי השליחה',
 description: 'האינטגרציות פועלות כשהמשיב שולח את הטופס, עם התשובות מכל העמודים. תגובה חלקית לא מפעילה אותן.',
 bullets: [
 'שורה ב-Google Sheets על כל תגובה',
 'התראת Slack, מ-Basic',
 'Webhook או Make למערכות CRM ללא מחבר מובנה',
 ],
 },
])

const workflowSteps = [
 {
 title: 'בוחרים תבנית או טופס קיים',
 description: 'מתחילים מתבנית בעברית או מטופס קיים, ומפצלים אותו לעמודים.',
 },
 {
 title: 'מקבצים שדות לעמודים',
 description: 'מסדרים את השדות לפי נושא — פרטים אישיים, פרטי בקשה, מסמכים, אישור — ומוסיפים מעברי עמוד.',
 },
 {
 title: 'מגדירים לוגיקה ושדות חובה',
 description: 'מוסיפים כללים מותנים בין עמודים ומסמנים אילו שדות חובה.',
 },
 {
 title: 'שולחים את הקישור ללקוח',
 description: 'מעתיקים את הקישור לוואטסאפ, שולחים במייל, מטמיעים באתר WordPress / Wix / Shopify או מדפיסים QR.',
 },
 {
 title: 'בודקים מי סיים',
 description: 'עוברים על התגובות ועל סיכום התשובות. מ-Basic רואים גם צפיות, אחוז השלמה ותגובות חלקיות, ומחליטים איזה עמוד לפשט.',
 },
]

const bestPractices = [
 {
 title: 'שאלה הכי קלה ראשונה',
 description: 'פתחו בשאלה שהמשיב עונה עליה מיד, כמו שם או אימייל, ולא בשאלה שדורשת לחפש מסמך.',
 },
 {
 title: 'עמודים קצרים',
 description: 'עמוד ארוך מדי מרגיש שוב כמו טופס אחד ארוך, ועמוד עם שדה אחד מאריך את הדרך. בדקו כמה שדות נוח למלא במסך טלפון אחד.',
 },
 {
 title: 'קבצו לפי נושא, לא לפי גודל',
 description: 'עמוד "פרטים אישיים", עמוד "פרטי בקשה", עמוד "מסמכים" — קבוצות נושאיות מרגישות הגיוניות יותר מחלוקה אקראית של 5 שדות לעמוד.',
 },
 {
 title: 'שמרו שדות רגישים לאחרון',
 description: 'מספר ת"ז, פרטי תשלום וחתימה מתאימים לעמודים האחרונים, אחרי שהמשיב כבר מבין מה הוא ממלא ולמה.',
 },
 {
 title: 'השאירו את השמירה האוטומטית פועלת',
 description: 'בטופס ארוך היא מאפשרת למשיב שנקטע לחזור לאותו קישור באותו דפדפן ולהמשיך. מבייסיק אפשר להפעיל גם תגובות חלקיות, כדי לראות מי התחיל ולא סיים.',
 },
 {
 title: 'בדקו את הנתונים',
 description: 'מ-Basic, תגובות חלקיות מראות עד איפה הגיעו משיבים שלא סיימו, ולשונית האנליטיקה מראה את אחוז ההשלמה. שם רואים איזה עמוד כדאי לפשט.',
 },
]

const useCases = [
 {
 label: 'גיוס עובדים וקליטה',
 description: 'טופס הגשת מועמדות מרובה עמודים: פרטים, ניסיון, קבצים, שאלות נושאיות, אישור הסכמה לתנאי שימוש.',
 },
 {
 label: 'קליטת עובד חדש',
 description: 'פרטי קשר, תפקיד ותאריך התחלה בעמודים קצרים. טופס 101 נשאר בטופס הרשמי או במערכת מאושרת שהמעסיק בחר.',
 },
 {
 label: 'רישום למכרז ספקים',
 description: 'הגשת הצעה למכרז: פרטי חברה, מסמכי רישום, פרטי הצעה, מסמכי תמיכה וחתימת אישור. צירוף המסמכים מ-Lite.',
 },
 {
 label: 'חיתום וביטוח',
 description: 'טופס חיתום למוצרי ביטוח עם שאלון בריאות, פרטי מבוטח, תכניות בחירה ואישור הצהרה.',
 },
 {
 label: 'אונבורדינג לקוח עסקי',
 description: 'הצטרפות לקוח חדש: פרטי חברה, איש קשר, צרכים, מסמכים (מ-Lite) והסכם שירות עם חתימה.',
 },
 {
 label: 'טפסי בקשה ממוסדות',
 description: 'בקשת מלגה, רישום ללימודים, בקשת סיוע, או בקשת רישיון — טופס ארוך שצריך פיצול ברור לעמודים.',
 },
 {
 label: 'אבחון רפואי או יעוץ',
 description: 'שאלון אבחון, היסטוריית רקע, סימפטומים והסכמה מודעת — טופס שמרגיש מקצועי וברור.',
 },
 {
 label: 'הזמנת שירות מותאם',
 description: 'הזמנה של שירות מורכב: הגדרת צרכים, בחירת חבילה ופרטי לקוח, כל שלב בעמוד משלו.',
 },
 {
 label: 'בקשת הלוואה או אשראי',
 description: 'איסוף פרטים פיננסיים, מסמכי רקע (מ-Lite), פירוט מטרת ההלוואה והסכמה לבדיקת אשראי — טופס ארוך עם פיצול הכרחי.',
 },
]

const stepTemplates = [
 {
 label: 'קליטת עובד חדש',
 description: 'פרטי עובד חדש, ללא חתימה כברירת מחדל. אפשר לחלק אותו לעמודים לפי נושא. הסכם עבודה ואישור נהלים הם טפסים נפרדים.',
 to: '/templates/employee-onboarding-form-template',
 },
 {
 label: 'טופס הגשת מועמדות',
 description: 'גיוס מועמדים עם פרטים, ניסיון, מסמכים (מ-Lite) ושאלות תפקיד. אפשר לחלק אותו לעמודים לפי נושא.',
 to: '/templates/job-application-form-template',
 },
 {
 label: 'אונבורדינג לקוח עסקי',
 description: 'איסוף פרטי לקוח חדש: עסק, איש קשר, צרכים ומסמכים (מ-Lite).',
 to: '/templates/types/enrollment_forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'מאגר תבניות לעוסקים, חברות, עמותות ומוסדות חינוך בישראל. כל תבנית אפשר לפצל לעמודים.',
 to: { name: 'templates', state: { ref: 'features_multi_step_forms' } },
 },
]

const comparisonRows = [
 {
 feature: 'מתי מתאים',
 single: 'טופס קצר, כמו "צור קשר" או הרשמה מהירה',
 multi: 'טופס ארוך, או טופס שיש בו כמה נושאים',
 },
 {
 feature: 'בדיקת שדות',
 single: 'בלחיצה על "שליחה"',
 multi: 'בכל לחיצה על "הבא", לשדות של העמוד הנוכחי',
 },
 {
 feature: 'חזרה לתיקון',
 single: 'כל השדות באותו מסך',
 multi: 'כפתור "הקודם", במסלול שהמשיב עבר בפועל',
 },
 {
 feature: 'מסלולים שונים',
 single: 'הצגה והסתרה של שדות לפי התשובות',
 multi: 'גם דילוג לעמוד אחר לפי התשובות',
 },
 {
 feature: 'חתימה',
 single: 'בסוף הטופס',
 multi: 'בעמוד אחרון נפרד, אחרי כל הפרטים',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'לוגיקה מותנית בטפסים',
 description: 'איך לבנות טופס אחד שמשרת כמה מסלולי לקוח, בלי כפילויות.',
 to: '/features/conditional-logic',
 },
 {
 label: 'שמירה והמשך מילוי מאוחר',
 description: 'התשובות נשמרות בדפדפן של המשיב, והוא ממשיך מאותו קישור. מבייסיק גם קישור להמשך במייל מכל מכשיר, תגובות חלקיות ועריכה אחרי שליחה.',
 to: '/features/save-and-resume',
 },
 {
 label: 'טפסי קביעת תורים אונליין',
 description: 'בקשות לתור עם שדה תאריך ושעה. את התור מאשרים מול היומן שלכם.',
 to: '/features/appointment-booking',
 },
 {
 label: 'מדריך: טופס הרשמה מקוון',
 description: 'איך בונים טופס רישום לקורס, סדנה או חוג, שלב אחר שלב.',
 to: '/blog/online-registration-form-guide',
 },
 {
 label: 'סיסמה, תאריך סגירה ומגבלת נרשמים',
 description: 'טופס הרשמה ארוך שנסגר במועד שקבעתם או כשהמקומות נגמרים, או נפתח רק למי שמקליד סיסמה.',
 to: '/features/form-access-controls',
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'שדה חתימה דיגיטלית בעמוד אחרון של הטופס, עם PDF חתום ותיעוד.',
 to: '/features/digital-signature',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'תבניות מוכנות לעוסקים, חברות, עמותות ומוסדות חינוך בישראל.',
 to: { name: 'templates', state: { ref: 'features_multi_step_forms_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלול חינמי להתחלה, ומסלולי PRO עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_multi_step_forms_related' } },
 },
]

const faqItems = computed(() => [
 {
 question: 'מה זה בעצם טופס מרובה עמודים (Multi-step form)?',
 answer: 'טופס שמחולק לכמה עמודים במקום מסך אחד ארוך. המשיב רואה בכל עמוד רק חלק מהשדות, מתקדם בכפתור "הבא" ויכול לחזור ב"הקודם" לתקן. ב-Formy יש גם סגנון ממוקד, שמציג שאלה אחת בכל מסך.',
 },
 {
 question: 'למה לפצל טופס ארוך לעמודים?',
 answer: 'כי בכל מסך יש פחות שדות, השאלות מסודרות לפי נושא, ושגיאה מתגלה כבר בעמוד שבו היא קרתה. Formy לא מבטיחה אחוז שיפור מסוים. מ-Basic אפשר לראות בלשונית האנליטיקה את אחוז ההשלמה של הטופס, ולהשוות בין התקופה שלפני הפיצול לזו שאחריו.',
 },
 {
 question: 'איך מוסיפים עמוד חדש לטופס ב-Formy?',
 answer: 'בבנאי הטופס מוסיפים בלוק "מעבר עמוד" במקום שבו העמוד צריך להסתיים, וכל השדות שאחריו עוברים לעמוד הבא. אפשר להוסיף כמה מעברים שצריך ולהזיז אותם בגרירה. בכל מעבר קובעים את הטקסט של "הבא" ו"הקודם", ובלוק טקסט בראש העמוד משמש לכותרת ולהסבר.',
 },
 {
 question: 'האם הלקוח יכול לחזור אחורה לתקן בלי לאבד נתונים?',
 answer: 'כן. כפתור "הקודם" מופיע בכל עמוד חוץ מהראשון, והנתונים שמילא הלקוח נשמרים גם אם חוזרים אחורה ואז קדימה שוב. ואם הלקוח סגר את הדף באמצע, התשובות שלו נשמרות בדפדפן, והוא ממשיך מאותו קישור באותו דפדפן.',
 },
 {
 question: 'יש פס התקדמות?',
 answer: 'כן, והוא פועל כברירת מחדל. זה פס דק בראש הטופס, בלי טקסט, שמתמלא מימין לשמאל: בטופס קלאסי לפי שאלות החובה שנענו, ובסגנון הממוקד לפי השאלה הנוכחית. קורא מסך מקריא את ההתקדמות בעברית. אפשר לכבות אותו בהגדרות הטופס.',
 },
 {
 question: 'אפשר להציג עמודים שונים לפי תשובות הלקוח?',
 answer: 'כן. על מעבר עמוד מגדירים כלל שקובע לאיזה עמוד "הבא" מוביל לפי התשובות. לדוגמה, מי שענה שאינו עוסק מורשה מדלג על עמוד פרטי העוסק. אפשר גם להציג או להסתיר שדות בתוך עמוד, ולהציג מסך סיום אחר לפי התשובות.',
 },
 {
 question: 'מה קורה אם הלקוח עוזב באמצע?',
 answer: 'כשהשמירה האוטומטית פועלת, וזו ברירת המחדל בטופס חדש, התשובות מכל העמודים נשמרות בדפדפן של המשיב. כשהוא פותח שוב את אותו קישור באותו דפדפן, הטופס נפתח מהעמוד הראשון עם כל מה שכבר מילא, והוא ממשיך ב"הבא" עד המקום שבו עצר. מבייסיק המשיב יכול גם ללחוץ על "שמירה והמשך אחר כך" ולקבל במייל קישור שפותח את הטופס מכל מכשיר, עם מה שמילא ובעמוד שבו עצר, למשך 30 יום מהשמירה האחרונה. אפשר להפעיל גם תגובות חלקיות, ולראות את מי שהתחיל ולא סיים.',
 },
 {
 question: 'איך יודעים באיזה עמוד משיבים עוצרים?',
 answer: 'אין דוח נטישה לפי עמוד. מ-Basic אפשר להפעיל תגובות חלקיות: התשובות של מי שלא סיים נשמרות ומסומנות בטבלת התגובות, ומהן רואים עד איפה הגיע. בלשונית האנליטיקה רואים לכל טופס צפיות, תגובות ואחוז השלמה.',
 },
 {
 question: 'מתי עדיף טופס בעמוד אחד ולא רב-שלבי?',
 answer: 'כשיש מעט שדות, כשהמטרה היא פנייה מהירה כמו "צור קשר", או כשכל השאלות עוסקות באותו נושא. אז פיצול לעמודים רק מוסיף לחיצות. כשהטופס ארוך או שיש בו כמה נושאים, עמודים לפי נושא בדרך כלל ברורים יותר.',
 },
 {
 question: 'אפשר לשלב תשלום או חתימה בטופס רב-שלבי?',
 answer: paymentsEnabled.value
 ? 'כן. דרך מומלצת: בעמוד האחרון מציבים שדה תשלום (כרטיס אשראי דרך Stripe, בחשבון זכאי) ו/או שדה חתימה דיגיטלית. כך הלקוח מתקדם דרך כל הטופס ורק בסוף מגיע לחתימה ולתשלום. החתימה נשמרת עם תיעוד IP, מכשיר ומועד השליחה לפי שעון השרת.'
 : 'אפשר לשלב חתימה: מציבים שדה חתימה דיגיטלית בעמוד האחרון, כך שהלקוח מגיע אליה רק אחרי שמילא את כל הטופס. החתימה נשמרת עם תיעוד IP, מכשיר ומועד השליחה לפי שעון השרת. גבייה בתוך הטופס אינה זמינה כעת באתר; אחרי השליחה אפשר להעביר את הלקוח לעמוד התשלום שלכם, בקישור בהודעת התודה או בהפניה אוטומטית מ-Lite.',
 },
 {
 question: 'מה כולל טופס מרובה עמודים ב-Formy?',
 answer: 'מעברי עמוד בכל מקום שתבחרו, פס התקדמות, כפתורי "הבא" ו"הקודם" עם טקסט שאתם קובעים, ושמירה אוטומטית של התשובות בדפדפן המשיב. מבייסיק המשיב יכול גם לשמור ולקבל במייל קישור להמשך, ואפשר להוסיף תגובות חלקיות. הממשק בעברית ומיושר לימין, והחיוב בשקלים.',
 },
 {
 question: 'יש מסלול חינמי לטפסים רב-שלביים?',
 answer: 'כן. במסלול החינמי של Formy אפשר לבנות טפסים מרובי עמודים, להוסיף פס התקדמות וניווט בין שלבים, בלי כרטיס אשראי. Free כולל עד 30 שדות לטופס; Lite מוסיף שדות ללא הגבלה. שמירת תגובות חלקיות, אנליטיקה והזמנת חברי צוות מתחילות ב-Basic, וסביבות עבודה מרובות ב-Pro.',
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
 ogImageAlt: () => `${appName.value} — טפסים מרובי עמודים בעברית, פס התקדמות וניווט בין שלבים`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'טפסים מרובי עמודים', url: '/features/multi-step-forms' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'msf-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'טפסים מרובי עמודים בעברית בתוך טופס מקוון',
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
 { '@type': 'Thing', name: 'טפסים מרובי עמודים' },
 { '@type': 'Thing', name: 'פס התקדמות בטפסים' },
 { '@type': 'Thing', name: 'שיעור השלמה של טפסים' },
 ],
 mentions: stepTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: (() => {
 if (typeof template.to === 'string') {
 return seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to
 }
 const base = seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'
 return base
 })(),
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'msf-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: appName.value,
 applicationCategory: 'BusinessApplication',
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
 key: 'msf-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'בנייה והפעלה של טפסים מרובי עמודים בעברית',
 name: `${appName.value} — טפסים מרובי עמודים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Online Form Builder',
 serviceOutput: [
 'טופס רב-שלבי בעברית',
 'פס התקדמות',
 'ניווט קדימה ואחורה',
 'שמירה אוטומטית של התשובות',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות טפסים מרובי עמודים',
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
 key: 'msf-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך לבנות טופס מרובה עמודים בעברית עם ${appName.value}`,
 description: 'חמישה שלבים לבניית טופס רב-שלבי בעברית: בחירת תבנית, חלוקה לעמודים, לוגיקה ושדות חובה, שליחת הקישור ובדיקת התגובות.',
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
 key: 'msf-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות טפסים מרובי עמודים ב-Formy',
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
 key: 'msf-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#step-templates`,
 name: 'תבניות טפסים מומלצות לבנייה רב-שלבית',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: stepTemplates.length,
 itemListElement: stepTemplates.map((template, index) => {
 const url = (() => {
 if (typeof template.to === 'string') {
 return seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to
 }
 return seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'
 })()
 return {
 '@type': 'ListItem',
 position: index + 1,
 name: template.label,
 description: template.description,
 url,
 }
 }),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'msf-faq-jsonld',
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
