<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fb-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">מיתוג טפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · מיתוג והתאמת עיצוב לטופס
 </p>
 <h1
 id="fb-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 טופס בצבעי המותג שלכם &mdash; פונט עברי, לוגו, רקע ומסך תודה שמרגישים חלק טבעי מהאתר
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 ב-Formy מעצבים כל טופס: <span class="font-semibold">צבע ראשי, אחד מעשרה גופנים בעברית, לוגו, תמונת כותרת ורקע לעמוד</span>. מלייט מגדירים גם מיתוג ארגוני אחד לכל הטפסים ונייר מכתבים ל-PDF, ומסירים את הקרדיט השיווקי; קישורי פרטיות ודיווח נשארים. מיילים ודומיין נבדקים בנפרד; {{ heroDomainSentence }}.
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
 :to="{ name: 'templates', state: { ref: 'features_form_branding' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות ממותגות בעברית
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
 height="930"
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
 aria-labelledby="fb-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="fb-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתאימים את הטופס למותג, בלי להניח שכל המערכת משתנה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 פותחים טופס או עותק של תבנית ומגדירים בו את העיצוב הרצוי. אם הגדרתם מיתוג ארגוני (מלייט), טופס חדש כבר מתחיל עם הלוגו, הצבע, הגופן, הרקע ונייר המכתבים של הארגון. בדקו את הטופס ששמרתם בקישור הציבורי ובהטמעה שבה תשתמשו.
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

 <!-- Why branding matters -->
 <section
 id="why"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fb-why-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">עיצוב שמתאים לתוכן</p>
 <h2 id="fb-why-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 זהות חזותית ברורה, ללא הבטחת שיפור בהמרה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לוגו וצבעים יכולים לעזור להציג מי מבקש את המידע. הם אינם תחליף להסבר ברור, לשדות נחוצים ולהרשאות מתאימות. אין הבטחת יותר הגשות, הרשמות או תשלומים בעקבות שינוי מיתוג.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 השתמשו באפשרויות העורך ובתצוגה המקדימה כדי לבדוק את העיצוב. אפשרויות מתקדמות זמינות מלייט (CSS מותאם מפרו) ותלויות בהגדרות, ותצוגה מקדימה אינה הוכחה למייל שנמסר או ל-PDF שהופק.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in whyPoints"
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

 <!-- Design tokens / what you can customize -->
 <section
 id="design-tokens"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fb-tokens-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מה אפשר לעצב</p>
 <h2 id="fb-tokens-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 אפשרויות עיצוב בטופס ובמשטחים הנלווים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בחרו מהאפשרויות הזמינות בעורך ובדקו את התוצאה. אין הבטחה לשליטה בכל רכיב או לזהות עיצובית מלאה בין טופס, מייל ו-PDF.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="token in designTokens"
 :key="token.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ token.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ token.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מה זה כולל</dt>
 <dd class="mt-1 text-ink-600">{{ token.includes }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">למה זה חשוב</dt>
 <dd class="mt-1 text-ink-600">{{ token.why }}</dd>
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
 aria-labelledby="fb-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות מיתוג</p>
 <h2 id="fb-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 התאמות לפי טופס, עם גבולות ברורים להסרת קרדיט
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
 aria-labelledby="fb-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="fb-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים לטופס ממותג שמרגיש חלק טבעי מהאתר שלכם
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
 <HelpArticleCallout to="/help/set-up-brand-and-letterhead" class="max-w-3xl" />
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fb-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="fb-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 עסקים ישראלים שבונים אמון דרך מיתוג עקבי בכל נקודת מגע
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
 aria-labelledby="fb-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="fb-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 התחילו מתבנית מקצועית ופשוט החליפו את הצבע, הפונט והלוגו
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 התבניות הן נקודת התחלה. פתחו עותק ובדקו את השדות, הצבעים והלוגו שלו לפני פרסום; עם מיתוג ארגוני (מלייט), העותק מתחיל במיתוג של הארגון.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in brandedTemplates"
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
 aria-labelledby="fb-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="fb-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="fb-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="fb-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על מיתוג והתאמת טופס ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="fb-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="fb-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להתאים את הטפסים שלכם לצבעי המותג?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 מתחילים מטופס בחינם, בוחרים את העיצוב ובודקים את התוצאה. טפסים והגשות ללא חתימה הם ללא הגבלה; אין צורך להוסיף חתימה כדי להשתמש בטופס ממותג.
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
 :to="{ name: 'pricing', state: { ref: 'features_form_branding_final' } }"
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
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/form-branding` : '/features/form-branding'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/form-branding']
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
 return { to: { name: 'forms-create', query: { ref: 'features_form_branding' } }, label: 'יצירת טופס ממותג' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_form_branding' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_form_branding' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_form_branding_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_form_branding_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const heroDomainSentence = computed(() => (customDomainsEnabled.value
 ? 'חיבור דומיין לקוח מבייסיק דורש הרשאת מנהל ובדיקת DNS ו-HTTPS לפני שיתוף'
 : 'חיבור דומיין לקוח אינו זמין כעת בשירות המתארח'))

const seoTitle = computed(() => `מיתוג טפסים בעברית | התאמת צבע, פונט ולוגו לטופס — ${appName.value}`)
const seoDescription = computed(() => (customDomainsEnabled.value
 ? 'מיתוג טפסים בעברית: עיצוב לכל טופס, ומלייט מיתוג אחד לכל הטפסים, נייר מכתבים ל-PDF והסרת קרדיט. מיילים ודומיין לקוח מבייסיק נבדקים בנפרד.'
 : 'מיתוג טפסים בעברית: עיצוב לכל טופס, ומלייט מיתוג אחד לכל הטפסים, נייר מכתבים ל-PDF והסרת קרדיט. דומיין לקוח אינו זמין כעת בשירות המתארח.'))
const seoKeywords = 'מיתוג טפסים, התאמת מותג לטופס, טופס בצבעי המותג, עיצוב טופס בעברית, לוגו בטופס, פונט בטופס, מסך תודה מותאם, טופס לבן, white label form, רקע לטופס, צבע ראשי לטופס, עיצוב טפסים מקצועי, טופס שמרגיש כמו האתר, התאמה אישית לטופס, custom form design, ממשק טופס מותאם, ברנדינג לטופס, טפסים ממותגים, Formy מיתוג, התאמת עיצוב טופס'

const heroProof = [
 'צבעי המותג שלכם',
 'עשרה גופנים, גם ב-PDF',
 'לוגו, רקע ונייר מכתבים',
 'מיתוג אחד לכל הטפסים',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'why', label: 'למה זה משפיע' },
 { id: 'design-tokens', label: 'מה אפשר לעצב' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-palette',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'צבעי המותג בכל טופס',
 description: 'בוחרים צבע והגדרות עיצוב בעורך של הטופס. מלייט קובעים מיתוג ארגוני אחד בהגדרות סביבת העבודה, וכל טופס משתמש בו כל עוד לא שיניתם בו את אותה הגדרה.',
 },
 {
 icon: 'i-lucide-type',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'פונט עברי שעובד באמת',
 description: 'עשרה גופנים עם עברית מלאה, עם תגים ובלי, והגופן עובר גם ל-PDF. בדקו קריאות בעברית ובטקסט מעורב, בנייד ובמחשב.',
 },
 {
 icon: 'i-lucide-image',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'לוגו, רקע ותמונת כותרת',
 description: 'מגדירים לוגו ותמונת כותרת, ובוחרים לעמוד רקע: צבע, מעבר צבעים או תמונה, והשאלות נשארות על משטח אחיד. בדקו את הטופס שפורסם, ולא רק את התצוגה המקדימה.',
 },
 {
 icon: 'i-lucide-square-mouse-pointer',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'סגנון כפתורים ושדות',
 description: 'משתמשים בהגדרות הגודל והסגנון שהעורך מציע. בדקו קריאות, ניגודיות ושימוש במקלדת לפני פרסום.',
 },
 {
 icon: 'i-lucide-message-square-heart',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'מסך תודה ממותג',
 description: 'מתאימים את הודעת הסיום בטופס. הפניה אוטומטית היא זכאות נפרדת מלייט, ואינה מגדירה מייל ללקוח או יצירת מסמך.',
 },
 {
 icon: 'i-lucide-shield',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'הסרת מיתוג Formy',
 description: 'מלייט אפשר להסיר את הקרדיט השיווקי בטופס. קישורי פרטיות ודיווח נשארים; זו אינה הבטחת הסרת כל אזכור Formy מכל מסך, מייל או PDF.',
 },
]

const whyPoints = [
 {
 title: 'אמון מתחיל בעקביות חזותית',
 description: 'צבע, פונט ולוגו מציגים את זהות העסק לצד הסבר ברור על מטרת איסוף המידע. אין בכך הבטחת אמון מצד כל לקוח.',
 },
 {
 title: 'קריאות לפני קישוט',
 description: 'בדקו שהצבעים והפונט אינם מקשים על מילוי. שינוי עיצוב אינו הוכחה לעלייה בשיעור ההשלמה.',
 },
 {
 title: 'מקצועיות מול לקוחות B2B',
 description: 'הציגו מי מבקש את המידע ומה השלב הבא. מיתוג אינו בדיקת זהות, סמכות חתימה או תוקף של מסמך.',
 },
 {
 title: 'התאמה לקמפיינים שיווקיים',
 description: 'כל קמפיין יכול לקבל גרסת טופס משלו עם רקע, צבע ומיתוג ייחודיים — בלי לבנות הכל מחדש, כך שטופס נחיתה לפייסבוק שונה מטופס לוואטסאפ.',
 },
]

const designTokens = [
 {
 title: 'צבעי מותג',
 description: 'בוחרים בקלות את כל הצבעים המרכזיים של הטופס, עם תצוגה מקדימה חיה.',
 includes: 'צבע הטופס והאפשרויות הנוספות המוצגות בעורך, בהתאם לסגנון שנבחר.',
 why: 'התאימו את הצבעים במפורש; אין ייבוא אוטומטי של העיצוב מהאתר. מלייט קובעים צבע אחד לכל הטפסים במיתוג הארגון.',
 },
 {
 title: 'טיפוגרפיה בעברית',
 description: 'בוחרים פונט מתוך הרשימה בעורך ובודקים את הטקסט בפועל.',
 includes: 'עשרה גופנים עם עברית מלאה. בלי תגים: Rubik (ברירת המחדל), Heebo, Assistant, Noto Sans Hebrew, IBM Plex Sans Hebrew ו-Miriam Libre. עם תגים: Frank Ruhl Libre, David Libre ו-Noto Serif Hebrew. מעוגל: Fredoka. ארבעה גדלי טקסט: קטן, רגיל, גדול וגדול מאוד. הגופן עובר גם ל-PDF של הטופס; אין העלאת פונט פרטי.',
 why: 'עברית, מספרים וטקסט מעורב דורשים בדיקת קריאות, לא רק בחירת שם פונט.',
 },
 {
 title: 'לוגו, רקע ותמונות',
 description: 'מעלים לוגו ותמונות בלי לפתוח Photoshop ובלי להזמין מעצב.',
 includes: 'לוגו, תמונת כותרת ורקע לעמוד: צבע, מעבר צבעים או תמונה עם נקודת מיקוד. ב-PDF אפשר גוון תואם לרקע, ומלייט גם נייר מכתבים בכל עמוד, בהגדרה משלו ולא דרך הסרת הקרדיט.',
 why: 'תזכורת חזותית מתמשכת לזהות שלכם, גם ברגע שהלקוח מילא שני שדות ועדיין מתלבט אם להמשיך.',
 },
 {
 title: 'סגנון כפתורים ושדות',
 description: 'התאמה של הצורה והגודל של כל אלמנט אינטראקטיבי בטופס.',
 includes: 'הגדלים והסגנונות הזמינים בעורך לטופס שבחרתם; לא שליטה חופשית בכל רכיב במערכת.',
 why: 'סגנון כפתורים הוא חלק מהזהות החזותית של מותגים מודרניים — Formy לא כופה עליכם סגנון אחד.',
 },
 {
 title: 'מסך תודה ועמודי מצב',
 description: 'הודעת הסיום של הטופס נפרדת ממיילי המערכת וממסכי החתימה.',
 includes: 'הודעת סיום והאפשרויות שהעורך מציע. הפניה מלייט; PDF תלוי בהגדרות ובקובץ שהופק בפועל.',
 why: 'מסך התודה הוא ההזדמנות האחרונה למכירה משלימה, להפניה לוואטסאפ או לחזרה לאתר — לא לבזבז אותו על הודעה גנרית באנגלית.',
 },
 {
 title: 'מייל אישור ממותג',
 description: 'גם המייל שמגיע ללקוח אחרי הגשה הוא חלק מהמיתוג.',
 includes: 'עיצוב התראות הגשה מלייט; SMTP מותאם מפרו דורש הגדרה נפרדת. הזמנות חתימה ומיילי סיום אינם משתמשים באותן הגדרות.',
 why: 'בדקו מייל שנוצר בפועל, כולל שולח, קישורים וכותרת תחתונה. אין הבטחת מסירה או הגעה לתיבת הדואר הנכנס.',
 },
]

const capabilities = computed(() => [
 {
 title: 'מיתוג לכל טופס, או אחד לכולם',
 description: 'מעצבים כל טופס בעורך שלו. מלייט מגדירים בהגדרות סביבת העבודה מיתוג ארגוני: לוגו, צבע, גופן, רקע ונייר מכתבים, וטפסים חדשים מתחילים בו.',
 bullets: [
 'בחירת צבע, גופן ורקע בטופס',
 'מיתוג ארגוני אחד לכל הטפסים, מלייט',
 'חזרה למיתוג הארגון בלחיצה',
 ],
 },
 {
 title: 'תצוגה מקדימה חיה',
 description: 'התצוגה המקדימה עוזרת לערוך. לאחר שמירה בדקו את הטופס הציבורי בנפרד ממיילים ומקבצים.',
 bullets: [
 'תצוגה מקדימה לדסקטופ ולמובייל',
 'בדיקה של מצב פוקוס, שגיאה ולחיצה',
 'בדיקת הקישור הציבורי לאחר שמירה',
 ],
 },
 {
 title: 'דומיין מותאם לקישור הציבורי',
 description: customDomainsEnabled.value
 ? 'השירות מדווח שחיבור דומיין לקוח מופעל, מבייסיק. זכאות במסלול אינה חיבור פעיל עד שה-DNS וה-HTTPS נבדקו בפועל.'
 : 'חיבור דומיין לקוח אינו זמין כעת בשירות המתארח של Formy. זכאות בקטלוג מבייסיק אינה חיבור פעיל.',
 bullets: customDomainsEnabled.value
 ? [
 'Basic ו-Pro: דומיין אחד לסביבת עבודה',
 'Unlimited: דומיינים ללא תקרה',
 'בדיקת DNS ו-HTTPS לפני שיתוף הקישור',
 ]
 : [
 'Basic ו-Pro: דומיין אחד לסביבת עבודה בקטלוג',
 'Unlimited: דומיינים ללא הגבלה בקטלוג',
 'חיבור דומיין לקוח אינו זמין כעת בשירות המתארח',
 ],
 },
 {
 title: 'הסרת קרדיט שיווקי מלייט',
 description: 'הסרת הקרדיט בטופס אינה הסרת כל עקבות הספק. קישורי פרטיות ודיווח נשארים גם כשהקרדיט מוסר.',
 bullets: [
 'הגדרת הסרת הקרדיט בטופס',
 'בדיקת התראות הגשה בנפרד',
 'נייר מכתבים בכל עמוד של ה-PDF, באותו מסלול',
 ],
 },
 {
 title: 'התאמה לעמוד הטופס הציבורי',
 description: 'כותרות ושיתוף דורשים הגדרות משלהם, והסרת הקרדיט אינה מבטיחה החלפה של כל מטא-תג.',
 bullets: [
 'הגדרות SEO הן זכאות מלייט',
 'בדיקת כותרת ותיאור בפועל',
 'בדיקת תצוגת השיתוף אחרי שמירה',
 ],
 },
 {
 title: 'CSS מתקדם למקצוענים',
 description: 'CSS מותאם הוא זכאות מפרו, לפי האפשרויות בסביבת העבודה. יש לבדוק את השפעתו על קריאות ותפעול.',
 bullets: [
 'אזור CSS מותאם פר-טופס, מפרו',
 'ללא הבטחת שליטה בכל רכיב',
 'בדיקה גם בתוך ההטמעה',
 ],
 },
])

const workflowSteps = computed(() => [
 {
 title: 'בוחרים טופס לעבודה',
 description: 'פותחים טופס חדש או עותק תבנית ובודקים את התוכן. עם מיתוג ארגוני (מלייט) הם מתחילים בעיצוב של הארגון.',
 },
 {
 title: 'מגדירים את העיצוב בטופס',
 description: 'בוחרים צבע, פונט ולוגו לפי האפשרויות בעורך ובודקים קריאות בתצוגה המקדימה.',
 },
 {
 title: 'בודקים כל משטח בנפרד',
 description: 'בודקים מסך סיום, התראות ומסמך אם הם חלק מהתהליך. הסרת קרדיט אינה מסירה קישורי פרטיות ודיווח.',
 },
 {
 title: 'שומרים ובודקים בקישור הרגיל',
 description: customDomainsEnabled.value
 ? 'בודקים את הטופס שפורסם ובהטמעה הנדרשת. דומיין לקוח, אם חיברתם, נבדק בנפרד ואינו תנאי לשימוש בטופס.'
 : 'בודקים את הטופס שפורסם ובהטמעה הנדרשת. חיבור דומיין לקוח אינו זמין כעת בשירות המתארח ואינו תנאי לשימוש בטופס.',
 },
])

const useCases = computed(() => [
 {
 label: 'עוסקים פטורים, פרילנסרים וקליניקות',
 description: 'טופס יצירת קשר וטופס בקשת הצעת מחיר שמרגישים מקצועיים — חשוב במיוחד כשהמותג האישי הוא הנכס הכי חזק.',
 },
 {
 label: 'סטארטאפים B2B ישראלים',
 description: customDomainsEnabled.value
 ? 'טופסי פנייה ורשימת המתנה בעיצוב שתגדירו. הסרת קרדיט מלייט; דומיין לקוח מבייסיק.'
 : 'טופסי פנייה ורשימת המתנה בעיצוב שתגדירו. הסרת קרדיט מלייט; דומיין לקוח אינו זמין כעת בשירות המתארח.',
 },
 {
 label: 'משרדי עורכי דין ורואי חשבון',
 description: 'טפסי קליטת לקוח, NDA ושאלוני ידע-לקוח (KYC) בעיצוב שמשדר רצינות מוסדית.',
 },
 {
 label: 'סוכנויות שיווק ודיגיטל',
 description: 'מגדירים עיצוב בכל טופס בנפרד. חברות בסביבת עבודה מאפשרת צפייה בטפסים ובהגשות שלה; אין פורטל פרטי לכל לקוח או דומיין פעיל אוטומטית.',
 },
 {
 label: 'בתי ספר, מוסדות חינוך ועמותות',
 description: 'מתאימים את הטופס לזהות המוסד, ובודקים בנפרד את הלוגו ואת התוכן בקובץ PDF אם נדרש.',
 },
 {
 label: 'אי-קומרס וחנויות אונליין',
 description: 'טפסי החזרים, בקשות מיוחדות וסקרי שביעות רצון שנראים כמו חלק מהחנות, לא ככלי תמיכה חיצוני.',
 },
 {
 label: 'אירועים, כנסים ויח"צ',
 description: 'דף הרשמה לכנס עם לוגו האירוע, צבעי הקמפיין ורקע ממותג — בלי לבנות מיקרו-סייט שלם.',
 },
 {
 label: 'נדל"ן ויזמות',
 description: 'טופסי התעניינות בפרויקט עם המותג של היזם, הלוגו של הפרויקט ותמונת רקע אדריכלית.',
 },
 {
 label: 'מסעדות, בתי קפה ושירותי אירוח',
 description: 'טופס הזמנת מקום או משוב לקוחות עם מיתוג המסעדה — שולחים בקישור או דרך QR בתפריט.',
 },
])

const brandedTemplates = [
 {
 label: 'תבנית יצירת קשר ממותגת',
 description: 'נקודת התחלה לפנייה מהאתר; התאימו את השדות ואת העיצוב בעותק שלכם.',
 to: '/templates/client-inquiry-service-request-form-template',
 },
 {
 label: 'הרשמה לאירוע',
 description: 'נקודת התחלה להרשמה לאירוע; בדקו את התוכן, הלוגו והעיצוב לפני פרסום.',
 to: '/templates/types/event_registration_forms',
 },
 {
 label: 'הצעת מחיר וטופס לידים',
 description: 'טופסי לידים B2B עם שדות מותאמים, מוכנים לקבל את צבעי המותג של הסטארטאפ או הסוכנות.',
 to: '/templates/sales-lead-capture-form-template',
 },
 {
 label: 'משוב לקוחות ו-NPS',
 description: 'סקרי שביעות רצון בעברית עם הלוגו של העסק — חוויית מותג עקבית גם אחרי השירות.',
 to: '/templates/customer-feedback-and-survey-form-template',
 },
]

const relatedLinks = computed(() => [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'טפסים בעברית מלאה ו-RTL',
 description: 'איך Formy מותאמת לעברית ולכתיבה מימין לשמאל, מעבר למיתוג החזותי.',
 to: '/features/hebrew-rtl-forms',
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'מטמיעים את הטופס הממותג ב-WordPress, Wix, Shopify, Webflow ועוד.',
 to: '/features/embed-forms',
 },
 {
 label: 'דומיין מותאם אישית',
 description: customDomainsEnabled.value
 ? 'הבדל בין זכאות בקטלוג להפעלה, ומה בודקים לפני שמשתפים קישור בדומיין משלכם.'
 : 'הבדל בין זכאות בקטלוג להפעלה; חיבור דומיין לקוח אינו זמין כעת בשירות המתארח.',
 to: '/features/custom-domain',
 },
 {
 label: 'הסרת מיתוג ו-White Label',
 description: 'הסרת קרדיט שיווקי אינה הסרת קישורי פרטיות ודיווח או מיתוג של כל מייל ומסמך.',
 to: '/features/white-label',
 },
 {
 label: 'ייצוא PDF בעברית',
 description: 'בדקו את העיצוב ואת התוכן בקובץ שהופק בפועל; הגדרות הסרת הקרדיט אינן מתג למיתוג PDF. נייר מכתבים מגדירים בקבוצה משלו, מלייט.',
 to: '/features/pdf-export',
 },
 {
 label: 'מה חדש בעיצוב הטפסים',
 description: 'גודל טקסט וגופן לכל טופס נוספו ב-12 באוקטובר 2026, וצבע הטופס בקובץ ה-PDF ב-7 בספטמבר. כל שינוי במוצר מתועד ביומן השינויים, לפי היום שבו עלה לאוויר.',
 to: '/changelog',
 },
 {
 label: 'מדריך: החלפת לוגו, שם וטלפון בטפסים להדפסה',
 description: 'המיתוג בעמוד הזה הוא של טפסים מקוונים. ספרייה של טפסי PDF ו-Word להדפסה מעדכנים אחרת: ממפים את הקבצים, מחליטים מה לא משנים ובודקים לפני פרסום.',
 to: '/blog/bulk-update-pdf-word-forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'תבניות להתחלה; התאימו את העיצוב בכל עותק לפני שימוש.',
 to: { name: 'templates', state: { ref: 'features_form_branding_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'הסרת קרדיט מלייט, צוות מבייסיק, סביבות עבודה ו-SMTP מפרו. זכאות לדומיין אינה זמינות שירות.',
 to: { name: 'pricing', state: { ref: 'features_form_branding_related' } },
 },
])

const faqItems = computed(() => [
 {
 question: 'האם המיתוג זמין גם במסלול החינמי של Formy?',
 answer: customDomainsEnabled.value
 ? 'בחינם אפשר להתאים את עיצוב הטופס באמצעות האפשרויות בעורך, כגון צבע, פונט ולוגו. הסרת קרדיט שיווקי ועיצוב התראות הם זכאות מלייט; חיבור דומיין לקוח מבייסיק; SMTP ו-CSS מותאמים מפרו.'
 : 'בחינם אפשר להתאים את עיצוב הטופס באמצעות האפשרויות בעורך, כגון צבע, פונט ולוגו. הסרת קרדיט שיווקי ועיצוב התראות הם זכאות מלייט; SMTP ו-CSS מותאמים מפרו. חיבור דומיין לקוח אינו זמין כעת בשירות המתארח, גם אם הקטלוג כולל זכאות מבייסיק.',
 },
 {
 question: 'האם אפשר להגדיר מיתוג אחד לכל הטפסים?',
 answer: 'כן, מלייט, לכל סביבת עבודה. ב"הגדרות סביבת עבודה", בלשונית "מיתוג", מנהלים קובעים לוגו, צבע מודגש, גופן, רקע לעמוד ונייר מכתבים ל-PDF. כל טופס בסביבת העבודה משתמש בהם כל עוד לא שיניתם בו את אותה הגדרה, וטופס חדש, גם מתבנית, מתחיל בהם. בלשונית "עיצוב" של הטופס מסומן מה מגיע מהמיתוג, ואפשר לחזור אליו בלחיצה. אחרי שכפול טופס, בדקו שלא נשאר בעותק תוכן של לקוח קודם.',
 },
 {
 question: 'איזה פונטים עבריים נתמכים?',
 answer: 'בעורך עוברים ללשונית "עיצוב", ובקבוצה "טקסט" בוחרים "גופן". יש עשרה גופנים עם עברית מלאה, וכל אחד מוצג בבורר בעברית. בלי תגים: Rubik (ברירת המחדל), Heebo, Assistant, Noto Sans Hebrew, IBM Plex Sans Hebrew ו-Miriam Libre. עם תגים: Frank Ruhl Libre, David Libre ו-Noto Serif Hebrew. מעוגל: Fredoka. ב"גודל הטקסט" בוחרים קטן, רגיל (ברירת המחדל), גדול או גדול מאוד: קטן הוא 90% מהרגיל, גדול 115% וגדול מאוד 130%. כותרות, שאלות והסברים גדלים או קטנים יחד, והרווחים נשארים כמו שהם. הגופן שבחרתם משמש גם בקובץ ה-PDF של הטופס, וגודל הטקסט משנה את הטופס שעל המסך. שתי ההגדרות זמינות בכל המסלולים, ואפשר גם לבקש מעוזר ה-AI בעורך להגדיל את הטקסט או להחליף גופן. אין העלאת פונט פרטי או בחירה חופשית מכל Google Fonts.',
 },
 {
 question: 'אפשר להחליף את הקישור הציבורי לדומיין שלי?',
 answer: customDomainsEnabled.value
 ? 'השירות מדווח שחיבור דומיין לקוח מופעל. Basic ו-Pro כוללים דומיין אחד לסביבת עבודה ו-Unlimited ללא תקרה. החיבור דורש הרשאת מנהל והוראות חיבור, ובודקים DNS ו-HTTPS בפועל לפני שמשתפים את הכתובת. הקישור הרגיל ממשיך לעבוד.'
 : 'חיבור דומיין לקוח אינו זמין כעת בשירות המתארח של Formy. Basic ו-Pro כוללים בקטלוג דומיין אחד לסביבת עבודה ו-Unlimited ללא הגבלה, אך הזכאות אינה הפעלה. אפשר להשתמש בקישור הרגיל ולהסיר את הקרדיט השיווקי מלייט.',
 },
 {
 question: 'מה זה "White Label" ב-Formy?',
 answer: 'כאן מדובר בהסרת הקרדיט השיווקי בטופס, מלייט. קישורי פרטיות ודיווח נשארים. באותו מסלול אפשר גם להדפיס את ה-PDF על נייר המכתבים של הארגון ולקבוע מיתוג אחד לכל הטפסים. עיצוב התראות הגשה ו-SMTP הם הגדרות נפרדות; הזמנות חתימה ומיילי סיום אינם משתמשים באותן הגדרות. אין הבטחת הסרת כל אזכור Formy.',
 },
 {
 question: 'איך עורכים מסך תודה מותאם?',
 answer: 'משנים את הודעת הסיום ואת האפשרויות הזמינות בעורך הטופס. הפניה אוטומטית היא זכאות מלייט. אם מוסיפים מסמך להורדה, בדקו את הקובץ ואת התיעוד בפועל; עיצוב המסך אינו הוכחת השלמת לקוח.',
 },
 {
 question: 'האם הטופס הממותג עובד גם בהטמעה ב-WordPress או Wix?',
 answer: 'אפשר להשתמש בהטמעת הטופס ולבדוק אותה באתר המארח. בדקו את הגודל, הקריאות, התפעול וקישורי הפרטיות והדיווח במצב ההטמעה שבחרתם; אין הבטחה שכל הגדרה תיראה זהה בכל אתר.',
 },
 {
 question: 'אפשר לשנות צבעים ופונט אחרי שכבר פרסמתי את הטופס?',
 answer: 'אפשר לערוך ולשמור את הגדרות הטופס. אחרי השינוי טענו מחדש את הקישור הציבורי ואת ההטמעה ובדקו את התוצאה. אין להסיק מכך שקובץ שכבר הורד או מייל שכבר נשלח משתנים גם הם.',
 },
 {
 question: 'מה להשוות בין פתרונות מיתוג טפסים?',
 answer: 'השוו בנפרד עיצוב הטופס, הסרת קרדיט, קישורי מערכת, מיילים, PDF, כתובת והגישה של חברי צוות. בדקו את המסלול והזמינות הנוכחיים אצל כל ספק; שם התכונה White Label אינו מבטיח אותן יכולות בכל מערכת.',
 },
 {
 question: 'אפשר להוסיף CSS מותאם לטופס?',
 answer: 'CSS מותאם הוא זכאות מפרו. בדקו את האפשרויות הזמינות ואת השפעת השינוי בטופס ובהטמעה; אין הבטחה לשינוי כל רכיב או להיעדר התנגשויות.',
 },
 {
 question: 'מה לגבי המייל שמגיע ללקוח אחרי הגשה — גם הוא ממותג?',
 answer: 'עיצוב התראות הגשה הוא זכאות מלייט, ומוגדר בנפרד מעיצוב הטופס. SMTP מותאם מפרו דורש הגדרות מלאות ותקינות; הוא אינו מחליף אוטומטית את השולח בהזמנות חתימה ובמיילי סיום. בדקו את המייל בפועל, כולל קישורים ופרטי השולח. אין הבטחת מסירה, אמון של ספק דואר או הימנעות מספאם.',
 },
 {
 question: 'יש דוגמאות לטפסים ממותגים שאפשר לראות לפני שמתחילים?',
 answer: 'אפשר לעיין בתבניות כנקודת התחלה. לאחר פתיחת עותק, התאימו ובדקו את העיצוב שלו; עם מיתוג ארגוני (מלייט), העותק מתחיל בצבעים של הארגון. התמונה הכללית בעמוד אינה הוכחה לתהליך לקוח ממותג שהושלם.',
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
 ogImageAlt: () => `${appName.value} — תצוגה כללית, לא תהליך לקוח ממותג שהושלם`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'מיתוג טפסים', url: '/features/form-branding' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'fb-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'טופס בצבעי המותג שלכם — פונט עברי, לוגו, רקע ומסך תודה שמרגישים חלק טבעי מהאתר',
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
 { '@type': 'Thing', name: 'מיתוג טפסים' },
 { '@type': 'Thing', name: 'עיצוב טופס' },
 { '@type': 'Thing', name: 'White Label' },
 { '@type': 'Thing', name: 'התאמת מותג לטופס דיגיטלי' },
 ],
 mentions: brandedTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fb-software-jsonld',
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
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fb-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'מיתוג והתאמת עיצוב לטפסים דיגיטליים בעברית',
 name: `${appName.value} — מיתוג טפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, סוכנויות, עמותות ומוסדות בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Form branding',
 serviceOutput: [
 'טופס בצבעי המותג',
 'פונט עברי מותאם',
 'לוגו ורקע ממותגים',
 'מסך תודה מותאם',
 'הסרת קרדיט שיווקי מלייט, עם קישורי פרטיות ודיווח',
 ],
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fb-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך לעצב טופס עם המיתוג של העסק ב-${appName.value}`,
 description: 'בוחרים טופס, מגדירים עיצוב בעורך או מתחילים ממיתוג הארגון, ובודקים את המשטחים הנלווים ואת הקישור הרגיל. חיבור דומיין לקוח נבדק בנפרד.',
 inLanguage: 'he-IL',
 tool: [{ '@type': 'HowToTool', name: appName.value }],
 step: workflowSteps.value.map((step, index) => ({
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
 key: 'fb-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות מיתוג טפסים ב-Formy',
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
 key: 'fb-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#branded-templates`,
 name: 'תבניות טפסים מומלצות למיתוג',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: brandedTemplates.length,
 itemListElement: brandedTemplates.map((template, index) => ({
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
 key: 'fb-faq-jsonld',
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
