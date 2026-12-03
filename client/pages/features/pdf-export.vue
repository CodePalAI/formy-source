<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">ייצוא PDF</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · ייצוא טפסים ל-PDF בעברית
 </p>
 <h1
 id="pdf-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 ייצוא טפסים ל-PDF בעברית: כל הגשה הופכת למסמך מסודר, חתום ומוכן לשליחה
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 Formy מפיקה מכל תגובת טופס PDF בעברית מלאה, שדות מיושרים לימין, קבצים, חתימה דיגיטלית ותיעוד הגשה. במקום להעתיק תשובות ל-Word או לסדר PDF ידנית, מקבלים מסמך מקצועי לתיק הלקוח, להדפסה, לחתימה, לארכיון ולשליחה אוטומטית במייל.
 </p>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="ctaWithRef('features_pdf_export_hero')"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'templates', state: { ref: 'features_pdf_export_templates' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 תבניות שמייצרות PDF
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות מרכזיים">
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
 height="785"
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

 <nav
 aria-label="ניווט פנים-עמוד"
 class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 px-5 py-3 backdrop-blur sm:px-6 lg:px-10"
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

 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה PDF ב-Formy</p>
 <h2 id="pdf-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מסמך PDF הוא רגע האמת של הטופס: מה שנשמר, נשלח, מודפס ומגיע לתיק הלקוח
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 עסקים בישראל עדיין סוגרים תהליכים עם PDF: חוזה חתום, אישור הורים, קליטת עובד, הצהרת בריאות, בקשת שירות או סיכום הזמנה. Formy שומרת את חוויית המילוי דיגיטלית ומהירה, ואז מייצרת PDF נקי בעברית שמכבד את המותג ואת הלקוח.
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

 <section
 id="rtl"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-rtl-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">עברית מלאה אמיתיים</p>
 <h2 id="pdf-rtl-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 PDF בעברית שלא מתפרק כשיש מספרים, אנגלית, חתימות וקבצים מצורפים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ייצוא PDF מטופס בעברית נשמע פשוט עד שרואים שדות שקופצים שמאלה, מספרי טלפון שמתהפכים, חתימה שלא מיושרת או עמוד שנשבר באמצע תשובה. לכן Formy מתייחסת ל-PDF כחלק מהחוויה העברית, לא כנספח טכני בסוף התהליך.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in rtlPoints"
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

 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות PDF</p>
 <h2 id="pdf-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כל מה שצריך כדי להפוך תגובות טופס למסמכי PDF עסקיים, בלי עבודה ידנית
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

 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="pdf-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מטופס מקוון למסמך PDF שמוכן לתיק, למייל או להדפסה
 </h2>
 </div>
 <ol class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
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

 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">PDF סטטי מול PDF מטופס חי</p>
 <h2 id="pdf-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 למה לא מספיק לשלוח קובץ PDF ריק למילוי ידני?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 PDF ריק הוא קובץ. טופס דיגיטלי שמייצר PDF הוא תהליך: הוא בודק שדות חובה, אוסף חתימות (ומ-Lite גם קבצים), מפעיל אוטומציות ושומר תיעוד שאפשר למצוא גם חודשים אחרי ההגשה.
 </p>
 </div>

 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50 text-ink-950">
 <tr>
 <th scope="col" class="px-5 py-4 font-bold">צורך עסקי</th>
 <th scope="col" class="px-5 py-4 font-bold">PDF ריק להורדה</th>
 <th scope="col" class="px-5 py-4 font-bold">Formy עם ייצוא PDF</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.need">
 <th scope="row" class="px-5 py-4 align-top font-bold text-ink-950">{{ row.need }}</th>
 <td class="px-5 py-4 align-top leading-6 text-ink-600">{{ row.staticPdf }}</td>
 <td class="px-5 py-4 align-top leading-6 text-ink-700">{{ row.formyPdf }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="pdf-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כל תהליך שמסתיים במסמך ללקוח, לעובד או לתיק פנימי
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

 <section
 id="automations"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-automations-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">אחרי יצירת ה-PDF</p>
 <h2 id="pdf-automations-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 PDF טוב לא אמור להישאר בהורדות של הדפדפן
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשהטופס מוגש, המסמך צריך להגיע למקום הנכון: מייל אישור ללקוח והתראה לצוות (מ-Lite), שורה בגיליון, Webhook למערכת פנימית או CRM דרך מתווך. כך ייצוא PDF הופך לחלק מתהליך עבודה אמיתי.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 צריכים את המסמכים של הרבה תגובות בבת אחת? בלשונית התגובות בוחרים ייצוא של קובץ ZIP עם PDF נפרד לכל תגובה, לצד גיליון Excel או CSV של כל התשובות:
 <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ייצוא תגובות לאקסל, CSV ו-ZIP</NuxtLink>.
 </p>
 </div>
 <div class="lg:col-span-7">
 <ul class="grid gap-4 sm:grid-cols-2">
 <li
 v-for="automation in automationPaths"
 :key="automation.title"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md', automation.accentClass]" aria-hidden="true">
 <UIcon :name="automation.icon" class="h-5 w-5" />
 </span>
 <div>
 <h3 class="text-base font-bold text-ink-950">{{ automation.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ automation.description }}</p>
 </div>
 </div>
 </li>
 </ul>
 </div>
 </div>
 </section>

 <!-- Gallery templates that come with PDF delivery switched on (SEO + GEO plan item #10) -->
 <CapabilityTemplates
 capability="response-pdf"
 :exclude="relatedLinks.filter((item) => typeof item.to === 'string').map((item) => String(item.to).replace(/^\/templates\//, ''))"
 />

 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="pdf-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="pdf-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה ותבניות שמתחברות ל-PDF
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

 <section
 id="faq"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pdf-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="pdf-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על ייצוא טפסים ל-PDF ב-Formy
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

 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="pdf-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="pdf-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להפוך כל תגובה למסמך PDF מקצועי בעברית?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בונים טופס בעברית, מוסיפים חתימה לפי הצורך (ומ-Lite גם קבצים), ומקבלים PDF מסודר לכל הגשה בלי להקים תהליך ידני סביב כל לקוח.
 </p>
 </div>
 <div class="flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="ctaWithRef('features_pdf_export_final')"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'pricing', state: { ref: 'features_pdf_export_final' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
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

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/pdf-export` : '/features/pdf-export'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/pdf-export']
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
 return { to: { name: 'forms-create', query: { ref: 'features_pdf_export' } }, label: 'יצירת טופס עם PDF' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_pdf_export' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_pdf_export' } }, label: 'התחלה בחינם' }
})

const ctaWithRef = (refName) => {
 const base = primaryCta.value.to
 if (typeof base === 'string') return { path: base, query: { ref: refName } }
 return { ...base, query: { ...(base.query || {}), ref: refName } }
}

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `ייצוא טפסים ל-PDF בעברית — הפקת PDF מסודר מכל הגשה | ${appName.value}`)
const seoDescription = computed(() => `${appName.value} מפיקה PDF בעברית מלאה מכל הגשת טופס: שדות מסודרים, חתימה דיגיטלית, קבצים, תיעוד הגשה ושליחה אוטומטית במייל. מתאים לקליטת עובד, חוזים, אישורים ותיקי לקוח.`)
const seoKeywords = 'ייצוא טפסים ל-PDF, הפקת PDF מטופס, PDF בעברית, PDF בעברית, טופס PDF, טופס מקוון ל-PDF, תגובות טופס ל-PDF, PDF אוטומטי, יצירת PDF מטופס, PDF לכל הגשה, PDF חתום, חתימה דיגיטלית PDF, שליחת PDF במייל, טפסים דיגיטליים PDF, Formy PDF'

const heroProof = [
 'הפקה אוטומטית לכל הגשה',
 'חתימה, קבצים ותיעוד במסמך אחד',
 'שליחה במייל והורדה מהדשבורד',
 'מותאם למובייל, הדפסה וארכיון',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'rtl', label: 'עברית מלאה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide:file-text',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'PDF שנוצר אוטומטית מהתגובה',
 description: 'כל הגשה נשמרת כתגובה מסודרת ויכולה להפוך למסמך PDF עם השדות, הערכים, החתימה והפרטים החשובים לתיעוד.',
 },
 {
 icon: 'i-lucide:pen-line',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'חתימה דיגיטלית בתוך ה-PDF',
 description: 'כאשר הטופס כולל שדה חתימה, המסמך המופק כולל את החתימה ואת פרטי ההגשה הנלווים במקום אחד.',
 },
 {
 icon: 'i-lucide:mail-check',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מייל אישור עם מסמך מוכן',
 description: 'מ-Lite, הלקוח והצוות יכולים לקבל את ה-PDF כחלק מתהליך האישור, בלי לבקש ממישהו לייצא ולשלוח ידנית.',
 },
 {
 icon: 'i-lucide:folder-check',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'ארכיון תגובות נוח לחיפוש',
 description: 'התגובה והמסמך נשארים מחוברים בדשבורד, כך שקל לחזור להגשה לפי שם, תאריך, סטטוס או תהליך עסקי.',
 },
 {
 icon: 'i-lucide:workflow',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'חלק מאוטומציה עסקית',
 description: 'ייצוא PDF משתלב עם מיילים, Google Sheets, Slack (מ-Basic), Webhooks ו-Make; CRM דורש חיבור חיצוני מתאים.',
 },
]

const rtlPoints = [
 {
 title: 'יישור שדות לימין',
 description: 'תוויות, תשובות וכותרות נשארות בכיוון עברי טבעי, גם כאשר יש מספרים, כתובות URL או מילים באנגלית בתוך התשובה.',
 },
 {
 title: 'עמודים קריאים להדפסה',
 description: 'ה-PDF בנוי למסמך שאפשר לשמור, להדפיס או לצרף לתיק לקוח בלי לשבור את הרצף של הטופס או לפגוע בקריאות.',
 },
 {
 title: 'חתימות וקבצים בהקשר הנכון',
 description: 'חתימה דיגיטלית, קבצים מצורפים ופרטי תיעוד מופיעים לצד ערכי הטופס כדי שלא תצטרכו לחבר מידע ממקורות שונים.',
 },
 {
 title: 'מותג ועיצוב עקביים',
 description: 'הטופס המקוון והמסמך המופק שומרים על אותה שפה חזותית: לוגו, צבעים, כותרות ושדות שמרגישים חלק מהעסק.',
 },
]

const capabilities = [
 {
 title: 'ייצוא PDF לכל תגובת טופס',
 description: 'הופכים הגשה למסמך מסודר שמרכז את ערכי השדות, פרטי הממלא, זמן ההגשה והמידע שהעסק צריך לשמור.',
 bullets: [
 'מתאים לטפסי לקוח, HR, חינוך, שירות, מכירות ותפעול',
 'מסמך אחד שקל לשמור, להוריד, לצרף או להעביר הלאה',
 'תיעוד עקבי גם כאשר הטופס משתנה בעתיד',
 ],
 },
 {
 title: 'PDF חתום כאשר יש שדה חתימה',
 description: 'טפסים עם חתימה דיגיטלית מקבלים מסמך שמרכז את פרטי החותם ואת החתימה יחד עם שאר הנתונים.',
 bullets: [
 'חתימה באצבע, בעט טאבלט או בעכבר לפי המכשיר',
 'תיעוד זמן, מכשיר ופרטי הגשה לצד המסמך',
 'מתאים לאישורים, הסכמות, חוזים ותהליכי קליטה',
 ],
 },
 {
 title: 'שליחה אוטומטית במייל',
 description: 'במקום להוריד PDF ולצרף ידנית, מ-Lite מחברים את המסמך לאימייל אישור ללקוח או להתראה פנימית לצוות.',
 bullets: [
 'מייל ללקוח עם סיכום ההגשה',
 'מייל לעסק עם הנתונים והמסמך לתיק',
 'ניתוב לפי סוג הטופס, מחלקה או תשובה בטופס',
 ],
 },
 {
 title: 'הורדה ידנית מהדשבורד',
 description: 'כאשר צריך לשלוח מחדש, להדפיס או לצרף למסמך אחר, צוות התפעול יכול לחזור להגשה ולהוריד את ה-PDF.',
 bullets: [
 'חיפוש וסינון תגובות בעברית',
 'גישה לפי הרשאות (מ-Basic) וסביבות עבודה (מ-Pro)',
 'שמירה על קשר בין התגובה המקורית למסמך',
 ],
 },
 {
 title: 'קבצים, תמונות ומסמכים מצורפים',
 description: 'כאשר הטופס כולל העלאת קבצים (מ-Lite), המסמך המופק משמש נקודת תיעוד מרכזית שמצביעה על כל החומרים שנאספו.',
 bullets: [
 'תעודת זהות, אישורים, תמונות או PDF נוסף',
 'הגבלת סוג ומשקל קובץ כבר בטופס',
 'תהליך אחד במקום תיקיות, מיילים וקבצים מפוזרים',
 ],
 },
 {
 title: 'חיבור ל-CRM ולאוטומציות',
 description: 'ה-PDF יכול להיות חלק מהמשך הטיפול: יצירת רשומה, התראה לצוות (מ-Lite), שורה בגיליון או Webhook למערכת פנימית.',
 bullets: [
 'Google Sheets, Slack (מ-Basic), אימייל ו-Webhooks',
 'Make או Webhook לתהליכים מורכבים',
 'מתאים ללידים, לקוחות, מועמדים, תלמידים וספקים',
 ],
 },
]

const workflowSteps = [
 {
 title: 'בונים טופס בעברית',
 description: 'מתחילים מתבנית מוכנה או מטופס ריק, מוסיפים שדות, שדות חובה, ולידציה וחתימה, ומ-Lite גם קבצים, לפי התהליך העסקי.',
 },
 {
 title: 'מגדירים את חוויית המסמך',
 description: 'מנסחים כותרות ברורות, מסדרים שדות לפי סדר העבודה ומוודאים שהמסמך שיתקבל יהיה קריא בעברית גם להדפסה.',
 },
 {
 title: 'מפרסמים את הקישור',
 description: 'שולחים בוואטסאפ או במייל, מטמיעים באתר, מוסיפים QR לסניף או מחברים את הטופס לתהליך שירות קיים.',
 },
 {
 title: 'מקבלים PDF לכל הגשה',
 description: 'התגובה נשמרת בדשבורד, המסמך מוכן להורדה או לשליחה, ואפשר להמשיך את הטיפול במייל, גיליון, CRM או Webhook.',
 },
]

const comparisonRows = [
 {
 need: 'מילוי מהנייד',
 staticPdf: 'הלקוח מוריד קובץ, ממלא ידנית או מחפש אפליקציית עריכת PDF.',
 formyPdf: 'הלקוח ממלא טופס מקוון מותאם מובייל, וה-PDF נוצר אחרי השליחה.',
 },
 {
 need: 'שדות חובה וולידציה',
 staticPdf: 'קל לדלג על שדות, לכתוב בפורמט שגוי או לשלוח מסמך חסר.',
 formyPdf: 'הטופס בודק חובה, אימייל, טלפון, בחירות ולוגיקה לפני יצירת המסמך.',
 },
 {
 need: 'חתימה ותיעוד',
 staticPdf: 'חתימה נסרקת או תמונה נפרדת, לרוב בלי נתוני זמן ומכשיר מסודרים.',
 formyPdf: 'חתימה דיגיטלית, זמן הגשה ופרטי תיעוד נשמרים יחד עם התגובה.',
 },
 {
 need: 'שליחה לצוות וללקוח',
 staticPdf: 'מישהו צריך להוריד, לשנות שם קובץ, לצרף למייל ולתייק.',
 formyPdf: 'אפשר לחבר את ההגשה למיילים ולהתראות (מ-Lite), לגיליונות או ל-Webhook כחלק מהתהליך.',
 },
 {
 need: 'חיפוש וארכיון',
 staticPdf: 'קבצים מתפזרים בתיקיות, מיילים ומחשבים אישיים.',
 formyPdf: 'התגובה וה-PDF נשמרים סביב אותו טופס, עם חיפוש וסינון בדשבורד.',
 },
]

const useCases = [
 {
 label: 'קליטת עובד ומסמכי העסקה',
 description: 'פרטי עובד, הסכם עבודה או אישור נהלים הופכים ל-PDF מסודר לכל הגשה. טופס 101 נשאר בטופס הרשמי או במערכת מאושרת.',
 },
 {
 label: 'חוזי שירות והצעות מחיר',
 description: 'לקוח מאשר תנאים, ממלא פרטים וחותם, והעסק מקבל מסמך PDF לתיעוד ההתקשרות.',
 },
 {
 label: 'אישורי הורים ומוסדות חינוך',
 description: 'טפסי הסכמה, אישור יציאה לפעילות, הצהרות בריאות וצילום מסמכים (מ-Lite) נשמרים כ-PDF לכל תלמיד או משתתף.',
 },
 {
 label: 'קליטת לקוח ומסמכי KYC',
 description: 'אוספים פרטי לקוח, הצהרות וקבצים מצורפים (מ-Lite), ומייצרים מסמך נקי לתיק הלקוח או למערכת התפעול.',
 },
 {
 label: 'פניות שירות, החזרים ותלונות',
 description: 'כל פנייה מקבלת תיעוד מסודר עם תאריך, פרטי לקוח, תיאור, קבצים (מ-Lite) והמשך טיפול לצוות.',
 },
 {
 label: 'עמותות, אירועים והרשמות',
 description: 'הרשמות, הצהרות ואישורי השתתפות נשמרים כמסמכים שאפשר להדפיס, לשלוח או להעביר להנהלת חשבונות.',
 },
]

const automationPaths = [
 {
 icon: 'i-lucide:mail',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'מייל ללקוח ולעסק',
 description: 'מ-Lite שולחים אישור מסודר אחרי הגשה ומוודאים שלשני הצדדים יש עותק ברור של הפרטים.',
 },
 {
 icon: 'i-lucide:table-2',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'Google Sheets וייצוא נתונים',
 description: 'שומרים את הנתונים בטבלה לתפעול, ואת ה-PDF כמסמך רשמי לתיעוד או העברה הלאה.',
 },
 {
 icon: 'i-lucide:bell-ring',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'התראות צוות בזמן אמת',
 description: 'מפעילים Slack, Discord או Telegram (מ-Basic), או מייל פנימי (מ-Lite), כדי שאף הגשה עם PDF לא תלך לאיבוד.',
 },
 {
 icon: 'i-lucide:plug-zap',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'Webhook למערכות פנימיות ול-CRM דרך מתווך',
 description: 'מחברים את נתוני ההגשה למערכת ניהול לקוחות, תפעול, גיוס או שירות בלי להעתיק ידנית.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, כולל PDF, חתימה, אוטומציות ותבניות.',
 to: { name: 'features' },
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'איך מוסיפים חתימה דיגיטלית לטופס ומקבלים PDF חתום עם תיעוד מלא.',
 to: '/features/digital-signature',
 },
 {
 label: 'קליטת עובד חדש ו-PDF',
 description: 'תבנית קליטת עובד בעברית עם PDF נפרד לכל הגשה, ללא חתימה כברירת מחדל.',
 to: '/templates/employee-onboarding-form-template',
 },
 {
 label: 'יומן עבודה דיגיטלי עם ייצוא PDF',
 description: 'תבנית יומן עבודה לאנשי שטח, קבלנים וטכנאים - מילוי מהנייד וייצוא PDF לכל יום עבודה.',
 to: '/templates/work-log-form-template',
 },
 {
 label: 'חוזה והסכם עבודה עם PDF חתום',
 description: 'תבנית הסכם עבודה אישי בעברית - חתימה דיגיטלית של העובד והמעסיק ו-PDF מסודר לתיק העובד.',
 to: '/templates/employment-agreement-form-template',
 },
 {
 label: 'טפסים דיגיטליים לעסקים',
 description: 'פתרון רחב להחלפת Word, PDF סרוק ומיילים בתהליך מקוון בעברית.',
 to: '/solutions/digital-forms',
 },
 {
 label: 'סטודיו מסמכים לטפסים להדפסה',
 description: 'לארגונים שמחזיקים מאות טפסי PDF ו-Word להדפסה ורוצים לשנות בכולם שם, טלפון או שורת פקס, עם בדיקה לכל קובץ. פיילוט בתיאום מראש.',
 to: '/features/document-studio',
 },
 {
 label: 'מדריך: טופס 119 — נקודות זיכוי על תואר',
 description: 'איך ממלאים טופס 119 לנקודות זיכוי על תואר אקדמי ולימודי מקצוע, ומפיקים PDF מסודר.',
 to: '/blog/form-119-explained',
 },
 {
 label: 'טופס 250: הפניה לטיפול רפואי לנפגע עבודה',
 description: 'מה יש בטופס הרשמי של הביטוח הלאומי, ותבנית לדוח אירוע פנימי שנשמר כ-PDF.',
 to: '/templates/form-250',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'חיבור טפסים ו-PDF למייל, Slack (מ-Basic), Google Sheets, Webhooks ו-Make.',
 to: { name: 'integrations' },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלול חינמי להתחלה ומסלולים עסקיים עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_pdf_export_related' } },
 },
]

const faqItems = [
 {
 question: 'איך מייצאים טופס ל-PDF ב-Formy?',
 answer: 'בונים טופס בעברית, מפרסמים אותו, וכל הגשה נשמרת כתגובה שאפשר להפיק ממנה PDF מסודר. אם הטופס כולל חתימה, קבצים או שדות זיהוי, הפרטים האלו נשמרים יחד עם התגובה ומופיעים בתיעוד של ההגשה.',
 },
 {
 question: 'האם ה-PDF עובד טוב בעברית מלאה?',
 answer: 'כן. ה-PDF מותאם לעברית כמו הטופס: כיוון מימין לשמאל, שדות מיושרים לימין, תאריכים ומספרים קריאים, ותמיכה בטקסט שמשלב עברית ואנגלית.',
 },
 {
 question: 'אפשר לשלוח את ה-PDF אוטומטית במייל?',
 answer: 'כן. אפשר לחבר מיילים אוטומטיים לעסק, ומ-Lite גם ללקוח, כך שההגשה תשלח סיכום מסודר או מסמך PDF כחלק מתהליך האישור. מ-Lite אפשר גם לנתב התראות לפי שדות בטופס או לפי סוג התהליך.',
 },
 {
 question: 'האם אפשר לייצר PDF חתום?',
 answer: 'כן. כאשר מוסיפים לטופס שדה חתימה דיגיטלית, ההגשה נשמרת עם החתימה ופרטי התיעוד. כך אפשר לקבל מסמך PDF שמתאים לחוזים, אישורים, הצהרות, טופסי HR והסכמות לקוח.',
 },
 {
 question: 'מה ההבדל בין טופס PDF רגיל לבין טופס דיגיטלי שמייצר PDF?',
 answer: 'טופס PDF רגיל הוא קובץ סטטי שהלקוח צריך להוריד, למלא ולשלוח בחזרה. טופס דיגיטלי ב-Formy נפתח בדפדפן, עובד מצוין במובייל, בודק שדות חובה, אוסף קבצים (מ-Lite) וחתימה, ואז מייצר PDF מסודר אחרי ההגשה.',
 },
 {
 question: 'אפשר להוריד PDF ידנית מהדשבורד?',
 answer: 'כן. תגובות נשמרות בדשבורד Formy, כך שאפשר לחזור להגשה, לחפש לפי פרטים רלוונטיים ולהוריד או לשלוח את המסמך שוב כאשר צריך טיפול חוזר, הדפסה או תיעוד פנימי.',
 },
 {
 question: 'האם זה מתאים לחוזה עבודה, קליטת עובד או אישור הורים?',
 answer: 'כן. אלה תהליכים שבהם צריך מילוי דיגיטלי מצד אחד ומסמך לשמירה מצד שני: קליטת עובד, חוזה עבודה, NDA, אישור הורים, הצהרת בריאות, בקשת שירות או טופס החזר. טופס 101 אינו ביניהם: ממלאים אותו בטופס הרשמי או במערכת מאושרת, ו-Formy אינה מערכת כזו.',
 },
 {
 question: 'אפשר לחבר את ה-PDF ל-Google Sheets, CRM או Webhook?',
 answer: 'אפשר לחבר את נתוני ההגשה לאינטגרציות כמו Google Sheets, Slack (מ-Basic), אימייל ו-Webhooks, וכן להשתמש ב-Make או במקבל Webhook להמשך תהליך. כך ה-PDF והנתונים לא נשארים פעולה ידנית אלא חלק מאוטומציה עסקית.',
 },
]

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
 ogImageAlt: () => `${appName.value} — ייצוא טפסים ל-PDF בעברית מלאה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'ייצוא PDF', url: '/features/pdf-export' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'pdf-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(heroImage),
 width: heroShot.width,
 height: heroShot.height,
 caption: heroShot.caption,
 },
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pdf-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'ייצוא טפסים ל-PDF בעברית',
 name: `${appName.value} — ייצוא טפסים ל-PDF בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות, מוסדות חינוך וצוותי תפעול בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'PDF generation for online forms',
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות ייצוא PDF בטפסים',
 itemListElement: capabilities.map((capability) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: capability.title,
 description: capability.description,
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
 key: 'pdf-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מייצאים טופס ל-PDF בעברית עם ${appName.value}`,
 description: 'תהליך 4 שלבים ליצירת טופס מקוון בעברית שמפיק PDF מסודר לכל הגשה: בונים טופס, מסדרים את חוויית המסמך, מפרסמים ומקבלים PDF מוכן.',
 inLanguage: 'he-IL',
 totalTime: 'PT10M',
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
 key: 'pdf-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות ייצוא PDF ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.length,
 itemListElement: capabilities.map((capability, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: capability.title,
 description: capability.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pdf-faq-jsonld',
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

<style scoped>
details > summary::-webkit-details-marker {
 display: none;
}
</style>