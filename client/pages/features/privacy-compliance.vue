<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">פרטיות וניהול מידע</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · פרטיות ואיסוף מידע אחראי
 </p>
 <h1
 id="pc-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 פרטיות בטפסים: מה Formy שומרת, איפה, ואיך מוחקים ומייצאים תגובות
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית. אתם קובעים מה הטופס אוסף, כמה זמן תגובות נשמרות לפני שהן נמחקות אוטומטית, ואיך מוצאים, מייצאים, מתקנים ומוחקים תגובה כשמישהו מבקש. איסוף כתובות IP ומצב <span class="font-semibold">שאלון מוגן</span> זמינים במסלול בייסיק ומעלה.
 </p>
 <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600">
 אלה כלים, לא אישור תאימות: את החובות לפי חוק הגנת הפרטיות נושא בעל השליטה במאגר, כלומר אתם. בדף מצוטטים סעיפי החוק שהכלים נוגעים בהם, עם קישור לנוסח ותאריך קריאה.
 </p>
 <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="pc-byline">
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
 מאת
 <NuxtLink :to="author.path" rel="author" class="font-semibold text-brand-700 underline underline-offset-4">{{ author.name }}</NuxtLink>, {{ author.role }}
 </span>
 </span>
 <span aria-hidden="true">·</span>
 <span>נבדק מול המוצר ומול לשון החוק: <time :datetime="lastUpdatedIso">{{ contentUpdatedLabel }}</time></span>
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
 to="/privacy-policy"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 מדיניות הפרטיות של Formy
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
 height="816"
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
 aria-labelledby="pc-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="pc-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 פרטיות מתחילה בהחלטות מוצר נכונות: מה אוספים, כמה זמן שומרים ולמי נותנים גישה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 רוב הסיכון מתחיל מטופס שאוסף יותר מדי ושומר לנצח. ב-Formy בונים טופס מצומצם, מפעילים קלט מוסתר (במסלול לייט ומעלה) כשצריך להסתיר תווים בזמן ההקלדה, בוחרים אם לשמור IP (במסלול בייסיק ומעלה), מגדירים מחיקה אוטומטית של תגובות ישנות ומייצאים תגובות בפורמטים נפוצים. אין כאן אישור תאימות או ייעוץ משפטי, יש כלים שאתם מפעילים לפי המדיניות שלכם.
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

 <!-- Regulatory landscape -->
 <section
 id="regulation"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-regulation-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מה החוק אומר</p>
 <h2 id="pc-regulation-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הסעיפים בחוק הגנת הפרטיות שהכלים ב-Formy נוגעים בהם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס שאוסף שם, טלפון, מייל או מסמכים יוצר מידע אישי, ולפעמים מאגר מידע. Formy לא קובעת אילו חובות חלות עליכם. היא נותנת שליטה בתוכן הטופס, בתקופת השמירה ובאינטגרציות שאליהן התשובות יוצאות, ובמסלול בייסיק ומעלה גם בהרשאות סביבת העבודה ובאיסוף IP.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 זהו מידע על המוצר ועל לשון החוק, לא ייעוץ משפטי. שאלות על החובות שלכם מפנים ל<a href="https://www.gov.il/he/departments/the_privacy_protection_authority/govil-landing-page" target="_blank" rel="noopener nofollow" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">רשות להגנת הפרטיות</a> או ליועץ פרטיות.
 </p>
 <ul class="mt-4 space-y-2 text-sm leading-6 text-ink-500" data-testid="pc-sources">
 <li v-for="source in legalSources" :key="source.href">
 <a
 :href="source.href"
 target="_blank"
 rel="noopener nofollow"
 class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
 >{{ source.label }}</a><span class="text-ink-500">: {{ source.note }}</span>
 </li>
 </ul>
 <p class="mt-4 text-xs leading-5 text-ink-500">
 אחריות לתוכן: <NuxtLink :to="author.path" rel="author" class="font-semibold text-ink-600 underline underline-offset-4 hover:text-brand-700">{{ author.name }}</NuxtLink>, {{ author.role }}. תיאור היכולות והמגבלות נבדק ב-{{ contentUpdatedLabel }} מול המוצר ומול לשון החוק במקורות שלמעלה.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="reg in regulationPoints"
 :key="reg.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ reg.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ reg.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Data subject rights -->
 <section
 id="rights"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-rights-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">בקשות של מי שמילא טופס</p>
 <h2 id="pc-rights-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 עיון, תיקון, מחיקה והסרה מדיוור: מה החוק נותן, ומה עושים במסך "הטפסים שלי"
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 חוק הגנת הפרטיות נותן לאדם זכות לעיין במידע האישי עליו שבמאגר (סעיף 13), ולבקש לתקן או למחוק מידע שאינו נכון, שלם, ברור או מעודכן (סעיף 14). אין בו זכות כללית לדרוש מחיקה של כל מידע. לכל בקשה, הכרטיס מראה מה עושים במסך "הטפסים שלי" ומה נשאר אצלכם.
 </p>
 </div>
 <div class="mt-10 grid gap-5 md:grid-cols-2">
 <article
 v-for="item in dataRights"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">ב-Formy</dt>
 <dd class="mt-1 text-ink-600">{{ item.action }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מסגרת חוקית</dt>
 <dd class="mt-1 text-ink-600">{{ item.legal }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות פרטיות וניהול מידע</p>
 <h2 id="pc-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 יכולות פרטיות אמיתיות ב-Formy, עם הגבולות שלהן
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
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד בפועל</p>
 <h2 id="pc-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים להפעלת טופס עם כלי פרטיות בעברית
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

 <!-- Templates -->
 <section
 id="templates"
 class="border-t border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pc-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות הסכמה ופרטיות</p>
 <h2 id="pc-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות מוכנות בעברית לטפסים של הסכמה, דיוור ופרטיות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מתחילים מתבנית, ומוסיפים או מתאימים את ההודעה למי שממלא ואת תיבת ההסכמה לעסק שלכם: מה אוספים, למה, ומי מקבל את המידע.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in privacyTemplates"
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

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="pc-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="pc-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="pc-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="pc-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על פרטיות וניהול מידע ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="pc-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="pc-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להפעיל טפסים שאוספים רק את מה שצריך?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, מוסיפים לטופס קיים הודעה ותיבת הסכמה, ומגדירים מחיקה אוטומטית של תגובות ישנות לפי המדיניות שלכם.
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
 :to="{ name: 'pricing', state: { ref: 'features_privacy_compliance_final' } }"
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
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/privacy-compliance` : '/features/privacy-compliance'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/privacy-compliance']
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
 return { to: { name: 'forms-create', query: { ref: 'features_privacy_compliance' } }, label: 'יצירת טופס פרטיות' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_privacy_compliance' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_privacy_compliance' } }, label: 'יצירת טופס פרטיות' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_privacy_compliance_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_privacy_compliance_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-06'
const contentUpdatedLabel = '6 בנובמבר 2026'
const author = TOMER_GAL

const legalSources = [
 {
 label: 'חוק הגנת הפרטיות, התשמ"א-1981',
 href: 'https://www.nevo.co.il/law_html/law00/71631.htm',
 note: 'נוסח משולב באתר נבו, עדכני ל-11.10.2026: סעיפים 11, 13, 14 ו-17ו; נקרא ב-6.11.2026',
 },
 {
 label: 'חוק הגנת הפרטיות (תיקון מס׳ 13), התשפ"ד-2024, ספר החוקים 3287',
 href: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
 note: 'הנוסח הרשמי, 14.8.2024; תחילתו שנה מיום פרסומו (סעיף 74), והעיצום על אי-דיווח על אירוע אבטחה חמור בפרט 21 לתוספת, עמ׳ 1481; נקרא ב-6.11.2026',
 },
 {
 label: 'תקנות הגנת הפרטיות (תנאים לעיון במידע וסדרי הדין בערעור על סירוב לבקשת עיון), התשמ"א-1981',
 href: 'https://www.nevo.co.il/law_html/law00/71632.htm',
 note: 'נוסח משולב באתר נבו, עדכני ל-18.9.2023: תקנות 2, 5 ו-7 (המועדים לעיון, לסירוב ולתיקון); נקרא ב-6.11.2026',
 },
 {
 label: 'תקנות הגנת הפרטיות (העברת מידע אל מאגרי מידע שמחוץ לגבולות המדינה), התשס"א-2001',
 href: 'https://www.nevo.co.il/law_html/law00/71639.htm',
 note: 'נוסח משולב באתר נבו, עדכני ל-18.9.2023: תקנות 1 עד 3; נקרא ב-6.11.2026',
 },
 {
 label: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 40), התשס"ח-2008, ספר החוקים 2153',
 href: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf',
 note: 'סעיף 30א כפי שנחקק, ספר החוקים 2153, 1.6.2008, עמ׳ 518-519 (נוסח החקיקה, לא נוסח משולב): הסכמה מראש לדבר פרסומת והודעת סירוב; נקרא ב-6.11.2026',
 },
]

const seoTitle = computed(() => `פרטיות בטפסים בעברית | שמירה, מחיקה והרשאות | ${appName.value}`)
const seoDescription = computed(() => `ניהול פרטיות בטפסי Formy: שמירה ומחיקה, הרשאות צוות ואיסוף IP לפי בחירה. היישום ומסד הנתונים פועלים ב-AWS בארצות הברית.`)
const seoKeywords = 'פרטיות בטפסים, חוק הגנת הפרטיות, תיקון 13 לחוק הגנת הפרטיות, מסך הסכמה בעברית, הסכמה דיגיטלית, מחיקת מידע אישי, זכות לעיון במידע, תיקון מידע אישי, ייצוא תגובות, יומן פעולות פנימי, צמצום מידע, Formy פרטיות'

const heroProof = [
 'היישום ומסד הנתונים ב-AWS בארה״ב',
 'איסוף IP כבוי כברירת מחדל',
 'שאלון מוגן מבייסיק',
 'מחיקה אוטומטית של תגובות',
 'חסימת מספרי כרטיס אשראי בכל טופס',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'regulation', label: 'מה החוק אומר' },
 { id: 'rights', label: 'בקשות עיון ומחיקה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'הודעה ותיבת הסכמה בעברית',
 description: 'בכל טופס כותבים בתיאור מה אוספים, למה ומי מקבל את המידע, ומוסיפים תיבת סימון חובה לפני "שליחה".',
 },
 {
 icon: 'i-lucide-eraser',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'מחיקה לפי בקשה',
 description: 'מחיקה של תגובה או כמה תגובות שנבחרו היא פעולה ידנית וסופית. בקשת מחיקה עדיין דורשת בדיקה שלכם לפני הביצוע.',
 },
 {
 icon: 'i-lucide-download',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'ייצוא תגובות לעותק מידע',
 description: 'חיפוש, סינון וייצוא ל-CSV, ל-Excel או ל-JSON עוזרים להכין עותק מידע. בדקו שהסינון באמת מכסה את האדם והטפסים הרלוונטיים.',
 },
 {
 icon: 'i-lucide-history',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'יומן פעולות פנימי',
 description: 'פעולות מהותיות נרשמות ביומן פנימי אצל Formy לצורך תחקור אירועים. אין כיום מסך יומן גישה או ייצוא עצמי ללקוחות.',
 },
 {
 icon: 'i-lucide-minimize-2',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'מינימום מידע כברירת מחדל',
 description: 'בונים טופס שמבקש רק את מה שצריך. איסוף IP כבוי עד שמפעילים אותו בטופס מסוים (במסלול בייסיק ומעלה), ומספר כרטיס אשראי נחסם בכל טופס.',
 },
 {
 icon: 'i-lucide-server',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'אחסון והצפנה',
 description: 'יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית, עם הצפנה במנוחה, והתעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה. אין בחירת אזור ליישום ולמסד הנתונים, ואין הצפנה ברמת השדה או מקצה לקצה.',
 },
]

const regulationPoints = [
 {
 title: 'הודעה למי שממלא (סעיף 11)',
 description: 'פנייה לאדם לקבלת מידע אישי לשם עיבודו במאגר מלווה בהודעה: אם חובה למסור את המידע או שזה תלוי בהסכמתו ומה קורה אם לא, לאיזו מטרה, שם בעל השליטה במאגר ודרכי הקשר איתו, למי יימסר המידע ולמה, ושיש לו זכות עיון ותיקון. ב-Formy כותבים אותה בתיאור הטופס או ליד תיבת ההסכמה.',
 },
 {
 title: 'עיון, תיקון ומחיקה (סעיפים 13 ו-14)',
 description: 'אדם רשאי לעיין במידע האישי עליו שבמאגר, ולבקש לתקן או למחוק מידע שאינו נכון, שלם, ברור או מעודכן. זו לא זכות כללית למחיקה. התקנות קובעות מועדים: עיון תוך 30 יום מקבלת הבקשה, והודעה על סירוב לעיון תוך 21 יום ועל סירוב לתיקון תוך 30 יום.',
 },
 {
 title: 'תיקון 13 לחוק',
 description: 'פורסם בספר החוקים 3287 ב-14 באוגוסט 2024, ותחילתו שנה מיום פרסומו. הוא מעדכן את המונחים (למשל "בעל שליטה במאגר" ו"מידע בעל רגישות מיוחדת") ומוסיף עיצומים כספיים שהרשות להגנת הפרטיות רשאית להטיל.',
 },
 {
 title: 'אירוע אבטחה חמור',
 description: 'החובה להודיע לרשות מיד על אירוע אבטחה חמור באה מתקנה 11(ד)(1) לתקנות הגנת הפרטיות (אבטחת מידע), התשע"ז-2017, ולא מתיקון 13. התיקון קובע עיצום על הפרתה: 80,000 ש"ח במאגר ברמת אבטחה בינונית ו-320,000 ש"ח ברמה גבוהה.',
 },
 {
 title: 'רישום מאגר מידע',
 description: 'Formy לא רושמת מאגרים ולא קובעת אם המאגר שלכם חייב ברישום. את השאלה מפנים לרשות להגנת הפרטיות או ליועץ.',
 },
 {
 title: 'דיני דיוור בישראל (חוק הספאם)',
 description: 'סעיף 30א לחוק התקשורת אוסר לשלוח דבר פרסומת במייל, ב-SMS, בפקס או בחיוג אוטומטי בלי הסכמה מפורשת מראש של הנמען, בכתב, למעט החריגים שבסעיף, ומאפשר לנמען לסרב בכל עת. ב-Formy מוסיפים תיבת סימון נפרדת להסכמה לדיוור, והסימון נשמר עם התגובה.',
 },
]

const dataRights = [
 {
 title: 'עיון במידע',
 description: 'אדם רשאי לעיין במידע האישי עליו שבמאגר, בעצמו, דרך בא כוח שהרשה בכתב או דרך אפוטרופוס. לפי התקנות, מאפשרים את העיון תוך 30 יום מקבלת הבקשה, ומי שמסרב מודיע על כך תוך 21 יום.',
 action: 'בלשונית "תגובות" של כל טופס מחפשים את המייל או הטלפון של האדם (החיפוש בודק את התשובות עצמן), ומייצאים את מה שנמצא ל-Excel, ל-CSV או ל-JSON. אין חיפוש אחד בכל הטפסים יחד, ולכן עוברים על כל טופס שאסף ממנו מידע.',
 legal: 'סעיף 13 לחוק הגנת הפרטיות; תקנות 2 ו-5 לתקנות התנאים לעיון במידע.',
 },
 {
 title: 'תיקון מידע',
 description: 'מי שעיין ומצא שהמידע עליו אינו נכון, שלם, ברור או מעודכן רשאי לבקש לתקן אותו. מי שמסרב לתקן מודיע על כך תוך 30 יום מקבלת הבקשה.',
 action: 'אתם מתקנים תגובה בכל המסלולים, ובמסלול בייסיק ומעלה גם חברי צוות שאינם בתפקיד "קריאה בלבד". לוחצים "עריכה" בשורה של התגובה ושומרים ב"שמירת שינויים בתגובה". אין יומן לקוח שמציג כל שינוי כייצוא משפטי.',
 legal: 'סעיף 14 לחוק הגנת הפרטיות; תקנה 7 לתקנות התנאים לעיון במידע.',
 },
 {
 title: 'מחיקת מידע',
 description: 'בחוק הגנת הפרטיות אין זכות כללית לדרוש מחיקה של כל מידע. אפשר לבקש למחוק מידע שאינו נכון, שלם, ברור או מעודכן, ולדרוש למחוק את המידע ממאגר שמשמש לדיוור ישיר.',
 action: 'מוחקים תגובה אחת או כמה תגובות שנבחרו. המחיקה סופית, אבל עותקים שכבר נשלחו לאינטגרציות, במיילים או בקבצים שייצאתם לא נמחקים מהם אוטומטית, ותגובה שנמחקה עשויה להישאר בגיבויים המוצפנים של Formy עד 7 ימים.',
 legal: 'סעיף 14 וסעיף 17ו(ב) לחוק הגנת הפרטיות.',
 },
 {
 title: 'הסרה מדיוור',
 description: 'מי שהסכים לקבל דבר פרסומת רשאי בכל עת להודיע שהוא מסרב לקבל עוד, בכתב או בדרך שבה נשלח אליו הפרסום, לבחירתו.',
 action: 'אין ב-Formy תגית הסרה ייעודית או סנכרון CRM מובנה. מנהלים את ההסרות במערכת הדיוור, או ביעד שמקבל את התגובות דרך Webhook או Make.',
 legal: 'סעיף 30א(ד) לחוק התקשורת (בזק ושידורים).',
 },
]

const capabilities = [
 {
 title: 'תיבת סימון חובה להסכמה',
 description: 'שדה הסכמה חובה בעברית, עם קישור למדיניות הפרטיות שלכם והסבר ברור על מה מסכימים.',
 bullets: [
 'תיבת סימון חובה בעברית, עם ניסוח שאתם כותבים',
 'קישור פנימי או חיצוני למדיניות הפרטיות',
 'כמה תיבות הסכמה לפי הצורך, למשל תיבה נפרדת לדיוור',
 ],
 },
 {
 title: 'מינימום מידע וקלט מוסתר',
 description: 'בונים טופס שמבקש רק את מה שנחוץ, ובוחרים במפורש אילו נתונים נאספים לצד התשובות. קלט מוסתר זמין במסלול לייט ומעלה.',
 bullets: [
 'קלט מוסתר (במסלול לייט ומעלה) מסתיר תווים בזמן ההקלדה בלבד; זו אינה הצפנה, והערך נקרא בתגובות ובייצוא',
 'איסוף כתובת ה-IP של הממלא כבוי כברירת מחדל ומופעל לכל טופס בנפרד (במסלול בייסיק ומעלה)',
 'הגשות חלקיות, מה שנשמר לפני "שליחה", נשמרות רק אם מפעילים אותן (במסלול בייסיק ומעלה)',
 ],
 },
 {
 title: 'חסימת מספרי כרטיס אשראי',
 description: 'בכל טופס ובכל מסלול, Formy בודקת תשובות בשדות טקסט ומספר ודוחה תשובה שנראית כמו מספר כרטיס תשלום: 13 עד 19 ספרות, קידומת של מנפיק מוכר וספרת ביקורת תקינה.',
 bullets: [
 'הממלא רואה הודעה שאין להזין מספר כרטיס אשראי בטופס',
 'גם קישור מילוי מראש לא יכול להכיל מספר כרטיס',
 'מספר זהות של 9 ספרות או מספר טלפון לא נחסמים בטעות',
 'קוד סודי (PIN) וקוד האבטחה שבגב הכרטיס (CVV) לא אוספים בטופס בכלל: טופס שומר כל תשובה בתגובות, בהתראות במייל ובקבצי הייצוא',
 ],
 },
 {
 title: 'מחיקה ידנית ואוטומטית של תגובות',
 description: 'מגדירים לכל טופס תקופת שמירה, בימים, בשבועות, בחודשים או בשנים, ותגובות ישנות ממנה נמחקות אוטומטית. אפשר גם למחוק ידנית לפי בקשה.',
 bullets: [
 'מחיקת תגובה בודדת או כמה תגובות שנבחרו יחד',
 'תגובות חתומות לא נמחקות במחיקה האוטומטית, כדי לא לפגוע בראיות החתימה',
 'אישור לפני מחיקה; המחיקה סופית ואין שחזור',
 ],
 },
 {
 title: 'ייצוא תגובות',
 description: 'מענה לבקשת עיון נעשה בחיפוש, בסינון ובייצוא של התגובות הרלוונטיות.',
 bullets: [
 'חיפוש חופשי בתשובות של טופס: מייל, טלפון או מספר זהות',
 'ייצוא ל-CSV, ל-Excel או ל-JSON, וקובץ ZIP של הקבצים המצורפים או של קובצי PDF של התגובות',
 'כלי עבודה להכנת עותק מידע; לא מסמך משפטי',
 ],
 },
 {
 title: 'יומן פעולות פנימי',
 description: 'Formy מתעדת פעולות מהותיות במערכת, כמו פתיחת מסך התגובות, מחיקות, שינויי טפסים ואינטגרציות, כבסיס לתחקור אירוע אבטחה.',
 bullets: [
 'יומן פנימי אצל Formy, לא מסך במסך "הטפסים שלי"',
 'תוכן התגובות עצמו לא מועתק ליומן, רק העובדה שהפעולה קרתה',
 'אין צפייה או ייצוא עצמי של היומן',
 ],
 },
 {
 title: 'הצפנה, גיבויים והרשאות',
 description: 'התגובות נשמרות בבסיס נתונים מוצפן ב-AWS, עם TLS בין הדפדפן ל-Formy, גיבויים אוטומטיים והרשאות לפי תפקיד (במסלול בייסיק ומעלה).',
 bullets: [
 'הצפנת התקשורת בין הדפדפן ל-Formy ב-TLS 1.2 ומעלה לכל הגשה',
 'הצפנת אחסון במנוחה, וגיבויים אוטומטיים מוצפנים שנשמרים 7 ימים',
 'תפקידי סביבת עבודה (במסלול בייסיק ומעלה): מנהל, חבר וקריאה בלבד',
 ],
 },
 {
 title: 'הגנה מבוטים',
 description: 'הגנה מבוטים מונעת שמירה של הגשות ספאם עם מידע אישי שלא צריך להיות אצלכם.',
 bullets: [
 'אימות "אני לא רובוט" (Google reCAPTCHA)',
 'הגשה בלי אימות תקף לא נשמרת',
 'סיסמה לטופס פנימי',
 ],
 },
 {
 title: 'הרשאות לפי תפקיד בסביבת העבודה',
 description: 'שליטה במי מהצוות רואה תגובות, עורך טפסים או רק צופה (במסלול בייסיק ומעלה), כדי שהמידע ייחשף רק למי שצריך.',
 bullets: [
 'שלושה תפקידים בסביבת עבודה: מנהל, חבר וקריאה בלבד',
 'הזמנת חברי צוות לסביבת עבודה מסוימת ולא לחשבון כולו (במסלול בייסיק ומעלה)',
 'הפרדת טפסים בין סביבות עבודה (במסלול פרו ומעלה) כדי לצמצם גישה מיותרת',
 ],
 },
 {
 title: 'שקיפות על מי מקבל את המידע',
 description: 'לכל טופס יש מסך אינטגרציות שמראה לאילו שירותים חיצוניים נשלחות התשובות, ומאפשר לנתק כל אחד מהם.',
 bullets: [
 'רשימת האינטגרציות המחוברות לטופס, עם אפשרות להשבית או למחוק',
 'ניתוק אינטגרציה מפסיק את זרימת התשובות אליה מרגע הניתוק',
 'מספר התגובות לכל טופס עוזר להעריך היקף, אבל לא סופר אנשים ייחודיים',
 ],
 },
]

const workflowSteps = [
 {
 title: 'בונים את הטופס לפי עקרון מינימום מידע',
 description: 'מתחילים מתבנית או מטופס ריק, ומשאירים רק את השדות שנחוצים לפעולה העסקית. קלט מוסתר (במסלול לייט ומעלה) מסתיר תווים בזמן ההקלדה בלבד.',
 },
 {
 title: 'מוסיפים הודעה ותיבת הסכמה',
 description: 'כותבים בתיאור הטופס מה אוספים, למה ולמי זה נמסר, מוסיפים תיבת סימון עם קישור למדיניות הפרטיות שלכם, ותיבה נפרדת להסכמה לדיוור אם צריך.',
 },
 {
 title: 'מגדירים שמירה ומחיקה',
 description: 'בוחרים תקופת שמירה לטופס ומחליטים אם לאסוף IP (במסלול בייסיק ומעלה). איסוף IP כבוי כברירת מחדל, ותגובות חתומות לא נמחקות במחיקה האוטומטית.',
 },
 {
 title: 'מטפלים בבקשות במסך "הטפסים שלי"',
 description: 'כשמגיעה בקשה לעיון, לתיקון או למחיקה, מחפשים את התגובות הרלוונטיות, מייצאים, מתקנים או מוחקים לפי הצורך, ומתעדים את ההחלטה אצלכם.',
 },
]

const privacyTemplates = [
 {
 label: 'טופס יצירת קשר',
 description: 'טופס יצירת קשר קצר בעברית, עם פסקה בסוף הטופס על השימוש בפרטים, שמשלימים בפרטי העסק. אין בו תיבה להסכמה לדיוור; אם צריך, מוסיפים תיבה נפרדת, שאינה חובה ואינה מסומנת מראש.',
 to: '/templates/simple-contact-form-template',
 },
 {
 label: 'בקשה לעיון, תיקון או מחיקה של מידע אישי',
 description: 'טופס שבו אדם מבקש לעיין במידע עליו, לתקן אותו, למחוק אותו או להפסיק לקבל דיוור, עם הסעיף בחוק לכל בקשה.',
 to: '/templates/personal-data-deletion-request-form-template',
 },
 {
 label: 'הצהרת בריאות',
 description: 'איסוף הצהרת בריאות עם הסכמה ושמירה לפי הגדרות הטופס. קלט מוסתר (במסלול לייט ומעלה) אינו הצפנה.',
 to: '/templates/types/medical_forms',
 },
 {
 label: 'הסכמה לצילום ילדים בגן ובמעון',
 description: 'החלטה נפרדת של ההורה לכל שימוש בתמונות של הילד, עם שם מלא ותאריך.',
 to: '/templates/childcare-photo-consent-form-template',
 },
]

const relatedLinks = [
 {
 label: 'כל היכולות של Formy',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'חתימה דיגיטלית בטופס',
 description: 'חתימה אלקטרונית רגילה עם תיעוד טכני והפקת PDF מההגשה; אינה חתימה מאושרת.',
 to: '/features/digital-signature',
 },
 {
 label: 'הגנה מספאם ו-CAPTCHA',
 description: 'אימות "אני לא רובוט" לפני השליחה, כדי שהגשות של בוטים לא יישמרו עם הנתונים שלכם.',
 to: '/features/anti-spam-captcha',
 },
 {
 label: 'בסיס נגישות לטפסים בעברית',
 description: 'RTL, תוויות לשדות, הודעות שגיאה בטקסט וניווט במקלדת ברכיבי הליבה. זה בסיס ולא אישור עמידה בתקן 5568: את הטופס הסופי בודקים לפני פרסום.',
 to: '/features/accessibility',
 },
 {
 label: 'מדיניות הפרטיות של Formy',
 description: 'איך Formy עצמה אוספת, אוחזת ומגנה על המידע שלכם ושל הלקוחות שלכם.',
 to: '/privacy-policy',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'המסלולים, מצב שאלון מוגן מבייסיק ומעלה, ומושבי צוות: 3 כלולים בבייסיק ו-10 בפרו.',
 to: { name: 'pricing', state: { ref: 'features_privacy_compliance_related' } },
 },
]

const faqItems = [
 {
 question: 'האם Formy עומדת בחוק הגנת הפרטיות הישראלי?',
 answer: 'החובות לפי החוק חלות על בעל השליטה במאגר, מי שקובע למה משמש המידע. לפי תנאי השימוש של Formy, זה אתם, ו-Formy פועלת עבורכם כמחזיק. היא נותנת כלים: תיבות הסכמה, מחיקה ידנית ואוטומטית של תגובות, ייצוא תגובות, חסימת מספרי כרטיס אשראי בכל טופס, מצב שאלון מוגן והרשאות לפי תפקיד (שניהם במסלול בייסיק ומעלה), TLS בין הדפדפן ל-Formy והצפנה במנוחה. פעולות מהותיות נרשמות ביומן פנימי אצל Formy, שאין לו צפייה או ייצוא עצמי. את המדיניות ואת הבסיס לאיסוף קובעים אתם.',
 },
 {
 question: 'יש לנו לקוחות באירופה. מה Formy נותנת מול ה-GDPR?',
 answer: 'לפי תנאי השימוש של Formy, אתם בעל השליטה במאגר ו-Formy פועלת עבורכם כמחזיק. לבקשתכם היא מספקת תוספת לעיבוד מידע (DPA) עם הוראות לפי חוק הגנת הפרטיות, וגם לפי ה-GDPR כשהוא רלוונטי. היישום ומסד הנתונים פועלים ב-AWS בארצות הברית, ואין אפשרות לבחור עבורם אחסון באיחוד האירופי. אם ה-GDPR חל עליכם ומה הוא דורש מכם, בודקים עם יועץ.',
 },
 {
 question: 'מה זה תיקון 13 לחוק הגנת הפרטיות?',
 answer: 'תיקון 13 פורסם בספר החוקים 3287 ב-14 באוגוסט 2024, ותחילתו שנה מיום פרסומו. הוא מחליף מונחים (למשל "בעל מאגר" ב"בעל שליטה במאגר"), מגדיר "מידע בעל רגישות מיוחדת" ומוסיף עיצומים כספיים שהרשות להגנת הפרטיות רשאית להטיל. החובה לדווח על אירוע אבטחה חמור לא נולדה בו: היא בתקנות אבטחת מידע, והתיקון קובע עיצום על הפרתה. מה התיקון דורש מכם, שואלים את הרשות או יועץ.',
 },
 {
 question: 'מישהו ביקש למחוק את המידע שלו. מה עושים?',
 answer: 'בודקים קודם על מה הבקשה: מידע שאינו נכון, שלם, ברור או מעודכן (סעיף 14), או מחיקה ממאגר שמשמש לדיוור ישיר (סעיף 17ו). בלשונית "תגובות" של כל טופס מחפשים את התגובות לפי פרט שמופיע בהן ומוחקים את מה שהחלטתם למחוק. המחיקה ב-Formy סופית, אבל עותקים שכבר נשלחו לאינטגרציות, במיילים או בקבצים חיצוניים לא נמחקים מהם אוטומטית. כדי לקבל בקשות מסודרות, אפשר להתחיל מהתבנית לבקשת עיון, תיקון או מחיקה.',
 },
 {
 question: 'איך מטפלים בבקשת עיון במידע?',
 answer: 'מחפשים ומסננים תגובות לפי פרטים שמופיעים בטפסים, ומייצאים את התגובות הרלוונטיות. בדקו ידנית שההיקף נכון, כולל קבצים מצורפים, ושלחו את המידע בערוץ מתאים. לפי התקנות, מאפשרים את העיון תוך 30 יום מקבלת הבקשה, ומי שמסרב מודיע על כך תוך 21 יום. אין ב-Formy דוח אוטומטי לבקשת עיון.',
 },
 {
 question: 'איפה הנתונים שלי מאוחסנים?',
 answer: 'יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית, עם הצפנה במנוחה, והתעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה. אין אפשרות לבחור אזור ליישום ולמסד הנתונים. מידע שמועבר לשירות מחובר מעובד ונשמר לפי התצורה והמדיניות של אותו שירות; מיקום היישום אינו מעיד על מיקום כל עותק. העברת מידע ממאגר בישראל אל מחוץ לגבולות המדינה מוסדרת בתקנות הגנת הפרטיות (העברת מידע אל מאגרי מידע שמחוץ לגבולות המדינה), התשס"א-2001, שקובעות מתי מותר להעביר ומה צריך לקבל מהמקבל. הפרטים על Formy במדיניות הפרטיות שלה.',
 },
 {
 question: 'האם צריך לרשום את המאגר?',
 answer: 'Formy לא רושמת מאגרים ולא קובעת אם המאגר שלכם חייב ברישום. אפשר להיעזר במבנה הטופס, בכמות התגובות ובייצוא כדי להכין מידע, אבל אין ספירת אנשים ייחודיים או מסמך רישום מובנה. את השאלה מפנים לרשות להגנת הפרטיות או ליועץ.',
 },
 {
 question: 'איך מוסיפים לטופס הודעה ותיבת הסכמה?',
 answer: 'כותבים בתיאור הטופס את ההודעה: מה אוספים, למה, מי בעל השליטה במאגר ואיך פונים אליו, למי המידע יימסר, ושיש זכות לעיין בו ולבקש לתקן אותו (סעיף 11). מוסיפים תיבת סימון חובה עם ניסוח ההסכמה וקישור למדיניות הפרטיות שלכם, ותיבה נפרדת להסכמה לדיוור אם צריך. אי אפשר לשלוח את הטופס בלי לסמן תיבת חובה, והסימון נשמר עם התגובה.',
 },
 {
 question: 'מה קורה באירוע אבטחה?',
 answer: 'לפי מדיניות הפרטיות של Formy, היא מודיעה ללקוחות שהושפעו, ובאירוע אבטחה חמור גם מדווחת לרשות להגנת הפרטיות. החובה שלכם נפרדת: תקנה 11(ד)(1) לתקנות אבטחת מידע מחייבת להודיע לרשות מיד על אירוע אבטחה חמור, ותיקון 13 קובע עיצום על הפרתה במאגר ברמת אבטחה בינונית או גבוהה. אם היא חלה עליכם, בדקו מול הרשות או יועץ.',
 },
 {
 question: 'איזה מידע לא כדאי לאסוף בטופס?',
 answer: 'כל מה שלא צריך לפעולה שלשמה הטופס קיים. מספרי כרטיס אשראי Formy חוסמת בכל טופס, ותנאי השימוש אוסרים לאסוף בטופס פרטי כרטיס מלאים, תוקף, קוד אבטחה או קוד סודי. הבדיקה לא מזהה כל מקרה, והאיסור חל גם בלעדיה. קלט מוסתר (במסלול לייט ומעלה) אינו הצפנה: הערך נשמר ונקרא בתגובות, בייצוא ובאינטגרציות.',
 },
 {
 question: 'מה קורה כשמגדירים מחיקה אוטומטית?',
 answer: 'בוחרים לטופס תקופת שמירה, בימים, בשבועות, בחודשים או בשנים, ותגובות ישנות ממנה נמחקות אוטומטית ולצמיתות. תגובות חתומות לא נמחקות כך, כדי לא לפגוע בראיות החתימה, ועותקים שכבר נשלחו לאינטגרציות לא נמחקים איתן. בדקו שהתקופה מתאימה לחובות השמירה של העסק שלכם.',
 },
 {
 question: 'איך מחברים את כל זה ל-CRM בלי לחשוף יותר מדי?',
 answer: 'אין ב-Formy מחבר CRM מובנה ל-HubSpot, Salesforce, Pipedrive או monday.com. Webhook ו-Make שולחים את מלוא ההגשה, כולל UTM ומזהי קליק ממודעות. בחירת השדות נעשית בכלי המקבל; אם שדה רגיש לא צריך לצאת, השאירו אותו מחוץ לטופס או נתבו את התהליך ליעד שמותר לו לקבל את המידע.',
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
 ogImageAlt: () => `פרטיות בטפסים ב-${appName.value}: שמירה, מחיקה וייצוא תגובות`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'פרטיות וניהול מידע', url: '/features/privacy-compliance' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'pc-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'פרטיות בטפסים: מה Formy שומרת, איפה, ואיך מוחקים ומייצאים תגובות',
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
 { '@type': 'Thing', name: 'חוק הגנת הפרטיות' },
 { '@type': 'Thing', name: 'תיקון 13 לחוק הגנת הפרטיות' },
 { '@type': 'Thing', name: 'הסכמה דיגיטלית' },
 { '@type': 'Thing', name: 'מחיקת תגובות לטפסים' },
 ],
 author: authorPersonJsonLd(TOMER_GAL, seoOrigin.value, { image: 'avatar' }),
 citation: legalSources.map((source) => ({ '@type': 'CreativeWork', name: source.label, url: source.href })),
 mentions: privacyTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-software-jsonld',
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
 featureList: capabilities.flatMap((capability) => [
 capability.title,
 ...capability.bullets,
 ]),
 
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'כלי פרטיות וניהול מידע לטפסים מקוונים בעברית',
 name: `פרטיות וניהול מידע בטפסים ב-${appName.value}`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים ועמותות בישראל שאוספים מידע אישי בטפסים' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'כלי פרטיות לטפסים',
 serviceOutput: [
 'תיבות הסכמה בעברית',
 'מצב שאלון מוגן לשאלונים רגישים (במסלול בייסיק ומעלה)',
 'ייצוא תגובות לפי הרשאות',
 'מחיקה אוטומטית של תגובות',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות פרטיות וניהול מידע',
 itemListElement: capabilities.map((cap) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: cap.title,
 description: cap.description,
 },
 })),
 },
 
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מפעילים ב-${appName.value} טופס שאוסף רק את מה שצריך`,
 description: 'ארבעה שלבים להפעלת טופס שאוסף מעט מידע, עם תיבת הסכמה, תקופת שמירה וטיפול בבקשות עיון ומחיקה במסך "הטפסים שלי".',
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
 key: 'pc-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות פרטיות וניהול מידע ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.length,
 itemListElement: capabilities.map((cap, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: cap.title,
 description: cap.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-rights-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#rights-list`,
 name: 'בקשות עיון, תיקון ומחיקה: מה עושים ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: dataRights.length,
 itemListElement: dataRights.map((right, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: right.title,
 description: `${right.description} ${right.action}`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#privacy-templates`,
 name: 'תבניות טפסים מומלצות לפרטיות והסכמה',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: privacyTemplates.length,
 itemListElement: privacyTemplates.map((template, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: template.label,
 description: template.description,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pc-faq-jsonld',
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
