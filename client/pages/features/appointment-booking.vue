<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">קביעת תור אונליין</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · טופס קביעת תור בעברית
 </p>
 <h1
 id="ab-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 טופס קביעת תור אונליין בעברית &mdash; עם בחירת מועד ואפשרות לחיבורים חיצוניים
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עם Formy אפשר לבנות טופס קביעת תור בעברית: הלקוח בוחר מועד מתוך האפשרויות שהגדרתם, ממלא פרטים, ומ-Lite יכול לקבל מייל אישור וגם SMS אחרי ההגשה, בכפוף להסכמת הנמען ולמכסת הודעות. סנכרון ליומן נעשה דרך Webhook או Make. תזכורות מועד מתוזמנות ו-WhatsApp אינם נשלחים על ידי Formy.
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
 :to="{ name: 'templates-types-slug', params: { slug: 'appointment_forms' }, state: { ref: 'features_appointment_booking' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות תור בעברית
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
 height="889"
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

 <!-- Overview -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="ab-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 קביעת תור אונליין שמשתחררת מהטלפון, מהוואטסאפ ומ-Google Forms
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 רוב העסקים בישראל מנהלים תורים בין יומן מודפס, ספריה של הודעות וואטסאפ ושיחות יוצאות. ב-Formy בונים טופס קביעת תור בעברית ואוספים את הפרטים במקום מסודר. אם צריך יומן דינמי, שינוי מועד או אוטומציות נוספות, מתכננים אותן דרך Webhook, Make או כלי תורים ייעודי.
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

 <!-- Fit -->
 <section
 id="fit"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-fit-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="ab-fit-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתי לבחור טופס Formy, מתי Google Calendar &mdash; ומתי באמת צריך מערכת תורים יעודית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לפני שמשלמים על מערכת תורים יקרה, כדאי לראות מתי טופס קביעת תור פשוט בעברית פותר את הצורך &mdash; ומתי צריך לוח זמנים מורכב עם מספר מטפלים, סניפים וניהול מלאי.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="item in bookingFit"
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
 <dt class="font-semibold text-ink-950">מה מקבלים</dt>
 <dd class="mt-1 text-ink-600">{{ item.output }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות טופס התור</p>
 <h2 id="ab-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה אפשר להגדיר בטופס, ומה דורש חיבור חיצוני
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
 aria-labelledby="ab-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="ab-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מטופס תור ועד בדיקת החיבורים סביבו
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

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תרחישי שימוש</p>
 <h2 id="ab-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מי בישראל כבר עובד עם טופס קביעת תור Formy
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

 <!-- Reminders -->
 <section
 id="reminders"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-reminders-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">תזכורות וביטולים</p>
 <h2 id="ab-reminders-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 אישור ברור אחרי ההרשמה ותהליך המשך מסודר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy שומרת את ההגשה, ומ-Lite יכולה לשלוח מייל אישור. SMS אחרי הגשה זמין מ-Lite לפי הסכמה ומכסה; אם צריך WhatsApp, תזכורת מועד, יומן חיצוני או רשימת המתנה, מחברים Webhook או Make לכלי מתאים.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="reminder in reminderPoints"
 :key="reminder.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ reminder.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ reminder.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Templates -->
 <section
 id="templates"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ab-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="ab-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 להתחיל מתבנית בעברית במקום לבנות טופס תור מאפס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בחרו תבנית קרובה לתחום שלכם &mdash; קליניקה, סלון, מאמן או יועץ &mdash; ערכו את השדות לעברית של העסק והעלו לאוויר תוך דקות.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in bookingTemplates"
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

 <!-- Related -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="ab-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="ab-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="ab-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ab-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על טופס קביעת תור ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ab-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ab-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים שהלקוחות יקבעו תור בעצמם &mdash; בעברית, מהמובייל, בלי להתקשר?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בוחרים תבנית קביעת תור, מגדירים את שדות המועד ושולחים את הקישור בוואטסאפ או במייל. חיבור יומן נבדק בנפרד דרך Webhook או Make.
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
 :to="{ name: 'pricing', state: { ref: 'features_appointment_booking_final' } }"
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
definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const customDomainsSentence = computed(() => (customDomainsEnabled.value ? ' דומיין מותאם זמין מ-Basic כשהיכולת זמינה בשירות.' : ''))
const customDomainsEntitlement = computed(() => (customDomainsEnabled.value ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור לבדה.' : ''))

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/appointment-booking` : '/features/appointment-booking'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/appointment-booking']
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
 return { to: { name: 'forms-create', query: { ref: 'features_appointment_booking' } }, label: 'יצירת טופס קביעת תור' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_appointment_booking' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_appointment_booking' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_appointment_booking_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_appointment_booking_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-21'

const seoTitle = computed(() => `טופס קביעת תור אונליין בעברית | מועד, מייל וחיבורים — ${appName.value}`)
const seoDescription = computed(() => `טופס קביעת תור אונליין בעברית: בחירת מועד, איסוף פרטים ומייל אישור ללקוח (מ-Lite). סנכרון יומן דרך Webhook או Make. הודעת SMS אחרי הגשה זמינה מ-Lite.`)
const seoKeywords = 'קביעת תור אונליין, טופס קביעת תור, תור אונליין בעברית, מערכת תורים אונליין, מערכת תורים בעברית, מערכת זימון תורים, יומן תורים, ניהול תורים לעסק, קביעת פגישה אונליין, טופס פגישת ייעוץ, טופס פגישת היכרות, הזמנת פגישה, מייל אישור לתור, מערכת תורים לקליניקה, מערכת תורים לעסק קטן, Formy תורים'

const heroProof = [
 'יומנים חיצוניים דרך Webhook או Make',
 'מייל אישור ו-SMS אחרי הגשה (מ-Lite)',
 'ביטול או שינוי דרך תהליך חיצוני',
 'מובייל, אייפד ומחשב',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'fit', label: 'איזה פתרון לבחור' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'reminders', label: 'תזכורות וביטולים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = computed(() => [
 {
 icon: 'i-lucide-calendar-clock',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'בחירת מועד ישר מהאתר',
 description: 'הלקוח בוחר בעברית מתוך האפשרויות שהגדרתם בטופס — בלי שיחת תיאום ראשונית.',
 },
 {
 icon: 'i-lucide-calendar-check',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'יומן חיצוני דרך Webhook או Make',
 description: 'אם צריך אירוע ביומן, שולחים את ההגשה ל-Webhook או ל-Make ומגדירים שם יצירה או עדכון מול Google Calendar או Outlook.',
 },
 {
 icon: 'i-lucide-bell-ring',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'אישורי מייל ו-SMS אחרי הגשה',
 description: 'מ-Lite אפשר לשלוח ללקוח מייל אישור בעברית וגם הודעת SMS אחרי ההגשה, בכפוף להסכמה ולמכסת ההודעות. לתזכורות מתוזמנות או WhatsApp משתמשים בתהליך חיצוני או בכלי תורים.',
 },
 {
 icon: 'i-lucide-x-circle',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'עדכון תור דרך מענה או טופס המשך',
 description: 'הלקוח יכול להשיב למייל האישור (מ-Lite), או שתבנו טופס עדכון נפרד. עדכון יומן נעשה דרך Webhook, Make או כלי תורים ייעודי.',
 },
 paymentsEnabled.value
 ? {
 icon: 'i-lucide-credit-card',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'גביית מקדמה או תשלום מלא לתור',
 description: 'אפשר להוסיף לטופס תשלום בכרטיס אשראי דרך חשבון Stripe זכאי, ולגבות סכום קבוע או סכום שמגיע משדה בטופס.',
 }
 : {
 icon: 'i-lucide-credit-card',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'מקדמה בעמוד התשלום שלכם',
 description: 'אחרי שליחת הטופס הלקוח עובר לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite.',
 },
 {
 icon: 'i-lucide-message-square-text',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'קישור אחד לוואטסאפ ולמודעות',
 description: 'לכל טופס יש קישור אחד, ומשתפים אותו בוואטסאפ העסקי, בביו של אינסטגרם, בחתימת המייל או במודעה. UTM שהוספתם לקישור נשמר עם כל בקשה.',
 },
])

const bookingFit = [
 {
 title: 'טופס קביעת תור עם Formy',
 description: 'מתאים כשצריך לאסוף בקשות לתור בעברית, עם פרטי לקוח ושאלות לפני הפגישה, ולאשר את המועד בעצמכם.',
 bestFor: 'קליניקה פרטית, סלון, מאמן אישי, יועץ עסקי, מעצב, מורה פרטי, שמאי, בודק נכסים, פגישת ייעוץ למכירות.',
 output: 'הגשה מסודרת, מייל אישור ללקוח (מ-Lite) לפי ההגדרות, ואפשרות להעביר נתונים ל-Google Sheets, Webhook או Make.',
 },
 {
 title: 'Google Calendar בלבד',
 description: 'מתאים כשמספיק לחסום זמן ביומן, ולא צריך שאלון, מסמכים או הסכמה לתנאים.',
 bestFor: 'פגישות פנים-ארגוניות, חברי צוות, או שיתופי פעולה שבהם שני הצדדים כבר משתמשים ב-Google Calendar.',
 output: 'אירוע ביומן עם המשתתפים.',
 },
 {
 title: 'מערכת תורים יעודית',
 description: 'מתאימה כשצריך לוח תורים מורכב עם הרבה נותני שירות במקביל, ניהול מלאי שירותים, סניפים, מחיר משתנה וקופה.',
 bestFor: 'מרפאות גדולות עם הרבה מטפלים בו-זמנית, מספרות עם כמה ספרים וכיסאות, מכוני יופי עם מלאי מוצרים.',
 output: 'יומן מטפלים, זמינות בזמן אמת, ניהול שירותים ומחירים ודוחות הכנסה.',
 },
]

const capabilities = computed(() => [
 {
 title: 'בחירת תאריך ושעה בעברית',
 description: 'שדה תאריך עם לוח שנה בעברית. אפשר להוסיף לו שעה, לבקש טווח תאריכים או להציג שעה בלבד, ולחסום בחירה של תאריך שעבר.',
 bullets: [
 'לוח שנה בעברית עם ימי שבוע מימין לשמאל',
 'תאריך, תאריך ושעה, טווח תאריכים או שעה בלבד',
 'חסימת בחירה של תאריך שעבר',
 ],
 },
 {
 title: 'שירותים וסוגי תור',
 description: 'הלקוח בוחר את סוג התור (היכרות, מעקב, טיפול, ייעוץ) ולוגיקה מותנית מציגה לו את השאלות והשדות הרלוונטיים בלבד.',
 bullets: [
 'רשימת שירותים לבחירה, למשל "טיפול פנים, 60 דקות"',
 'לוגיקה מותנית להצגת שדות לפי סוג השירות',
 'הפרדה בין פגישה ראשונה לפגישת מעקב',
 ],
 },
 {
 title: 'חיבור ליומן ולמערכות שלכם',
 description: 'ההגשה נשמרת ב-Formy ויכולה לעבור ל-Google Sheets, Webhook או Make. יומן ו-CRM ממפים בכלי שמקבל את הנתונים.',
 bullets: [
 'Google Calendar ו-Outlook דרך Webhook או Make',
 'Google Sheets: שורה חדשה לכל תור עם כל פרטי הלקוח',
 'CRM כמו monday, HubSpot או Salesforce דרך Webhook או Make',
 ],
 },
 {
 title: 'מייל אישור ו-SMS אחרי הגשה (מ-Lite)',
 description: 'מייל מותאם בעברית יכול לכלול פרטי תור וכתובת. SMS אחרי הגשה זמין מ-Lite לפי הסכמה ומכסה; ביטול, הזזה, תזכורות מתוזמנות ו-WhatsApp דורשים תהליך נפרד או מערכת מתווכת.',
 bullets: [
 'מייל אישור ללקוח (מ-Lite), לפי הגדרות התראת אימייל; שליחת מיילים משרת משלכם מ-Pro',
 'SMS אחרי הגשה (מ-Lite) לפי הסכמה ומכסה; WhatsApp אינו נשלח על ידי Formy',
 'PDF סיכום של פרטי התור להורדה',
 ],
 },
 paymentsEnabled.value
 ? {
 title: 'גביית מקדמה או תשלום מלא',
 description: 'אפשר להוסיף לטופס תשלום בכרטיס אשראי דרך חשבון Stripe זכאי. הסכום יכול להיות קבוע או להגיע משדה בטופס.',
 bullets: [
 'תשלום בכרטיס אשראי בתוך הטופס',
 'חשבונית מס, הצעת מחיר או חשבון עסקה דרך חשבונית ירוקה (Morning) מ-Basic (באישור מייל מ-Morning)',
 'מקדמה משתנה לפי סוג השירות',
 ],
 }
 : {
 title: 'מקדמה דרך עמוד התשלום שלכם',
 description: 'הטופס אוסף את פרטי התור, ואחרי השליחה הלקוח עובר לעמוד התשלום של העסק. גבייה בתוך הטופס אינה זמינה כעת באתר.',
 bullets: [
 'קישור לתשלום בהודעת התודה, בכל המסלולים',
 'הפניה אוטומטית לעמוד התשלום אחרי השליחה, מ-Lite',
 'חשבונית מס, הצעת מחיר או חשבון עסקה דרך חשבונית ירוקה (Morning) מ-Basic (באישור מייל מ-Morning)',
 ],
 },
 {
 title: customDomainsEnabled.value ? 'התאמת מותג, דומיין ושפה' : 'התאמת מותג ושפה',
 description: customDomainsEnabled.value
 ? 'הטופס מרגיש כמו חלק טבעי מהאתר שלכם: לוגו, צבעים, פונט בעברית, דומיין מותאם ומסך תודה משלכם.'
 : 'הטופס מרגיש כמו חלק טבעי מהאתר שלכם: לוגו, צבעים, פונט בעברית ומסך תודה משלכם.',
 bullets: [
 'התאמת צבעים, לוגו ופונט בעברית',
 customDomainsEnabled.value
 ? 'זכאות לדומיין משלכם (booking.your-brand.co.il) מ-Basic, בכפוף לזמינות בפריסה'
 : 'הסרת המיתוג של Formy מ-Lite',
 'מסך תודה עם הוראות הגעה, מסלול בגוגל מפות וקישור לוואטסאפ',
 ],
 },
])

const workflowSteps = [
 {
 title: 'בוחרים תבנית קביעת תור',
 description: 'מתחילים מתבנית קביעת תור בעברית: פגישת היכרות, פגישת ייעוץ, תור לסלון, תור לקליניקה או תור לטיפול.',
 },
 {
 title: 'מגדירים את שדות המועד',
 description: 'מוסיפים שדה תאריך ושעה או רשימה של מועדים לבחירה, וחוסמים תאריכים שעברו. Formy לא מנהלת יומן ולא סוגרת מועד שכבר נבחר, ולכן מאשרים כל תור מול היומן שלכם.',
 },
 {
 title: 'מחברים יומן או הודעות כשצריך',
 description: 'אם צריך יומן חיצוני, בונים תהליך דרך Webhook או Make. הודעת SMS אחרי הגשה זמינה מ-Lite ודורשת אישור נמען ומכסת הודעות; ב-Free משתמשים באימייל בלבד, ובתקופת הניסיון הודעות SMS לא נשלחות. WhatsApp ותזכורות מועד מתוזמנות אינם נשלחים על ידי Formy.',
 },
 {
 title: 'משתפים את הקישור עם הלקוחות',
 description: 'מעתיקים את קישור הטופס לוואטסאפ העסקי, לאינסטגרם, לחתימת המייל ולמודעות, ומתחילים לקבל בקשות לתור.',
 },
]

const useCases = [
 {
 label: 'קליניקות פרטיות ומטפלים',
 description: 'רופא, פסיכולוג, פיזיותרפיסט, מטפל ברפואה משלימה — טופס תור בעברית עם הצהרת בריאות וחתימה לפני הפגישה.',
 },
 {
 label: 'מאמנים, יועצים ומנטורים',
 description: 'מאמן עסקי, מאמן כושר, יועץ נדל"ן או יועץ משכנתאות — עם פגישת היכרות חינם ופגישות בתשלום אחר כך.',
 },
 {
 label: 'סלונים ומכוני יופי',
 description: 'סלון יופי, מספרה, מעצבת גבות, קוסמטיקאית או מכון ציפורניים — עם בחירת שירות ומחיר, ומעבר לתשלום המקדמה אחרי השליחה.',
 },
 {
 label: 'שיעורים פרטיים ופעילויות',
 description: 'מורה פרטי, מורה ליוגה, מאמן שחייה, מורה לנהיגה או מורה למוזיקה — קביעת שיעור פרטי או קבוצתי.',
 },
 {
 label: 'פגישות מכירה וייעוץ עסקי',
 description: 'פגישת היכרות עם לקוח חדש, שיחת אבחון או הדגמת מוצר — עם תיוג מקור הליד ושיוך לאיש מכירות.',
 },
 {
 label: 'נדל"ן, שמאות ובדק בית',
 description: 'תיאום ביקור בנכס, שמאות, בדק בית לפני קנייה או שכירות — עם פרטי הנכס וטופס פתיחת תיק.',
 },
 {
 label: 'מסעדות וטעימות',
 description: 'הזמנת שולחן, טעימת תפריט אירוע, סדנת בישול — עם מספר סועדים, העדפות אוכל וזמן הגעה.',
 },
 {
 label: 'אירועים ופעילויות פנאי',
 description: 'סיורים מודרכים, פעילויות סדנאות, חוגי ילדים — עם הרשמה מראש ורשימת השתתפות מסודרת.',
 },
 {
 label: 'שירות לקוחות וביקורי טכנאי',
 description: 'תיאום ביקור טכנאי, התקנה, שירות אחזקה או הובלה — כולל כתובת מדויקת ושעת הגעה משוערת.',
 },
]

const reminderPoints = [
 {
 title: 'מייל אישור מיידי בעברית',
 description: 'מ-Lite אפשר להגדיר מייל אישור אחרי ההגשה עם פרטי התור. שליחה מ-SMTP שלכם זמינה מ-Pro, וקישורי ביטול או הזזה דורשים תהליך נפרד.',
 },
 {
 title: 'SMS אחרי ההגשה, לא תזכורת מועד',
 description: 'SMS זמין מ-Lite כהודעה שנשלחת אחרי ההגשה, למספרים קבועים או למשיב שהסכים לכך, במסגרת מכסת ההודעות. בתקופת הניסיון הודעות SMS לא נשלחות. Formy לא שולחת תזכורות מתוזמנות לפני התור ולא שולחת WhatsApp; לזה משתמשים ב-Webhook או ב-Make מול ספק מתאים.',
 },
 {
 title: 'ביטול והזזה דרך תהליך נפרד',
 description: 'במייל האישור (מ-Lite) אפשר להסביר איך משיבים לעסק או לפתוח טופס עדכון נפרד. ביטול והזזה מנוהלים אצלכם או בכלי החיצוני שחיברתם.',
 },
 {
 title: 'רשימת המתנה דרך אוטומציה חיצונית',
 description: 'רשימת המתנה דורשת אוטומציה חיצונית ומקור אמת לזמינות. אפשר להעביר נתונים דרך Webhook או Make ולבדוק את התהליך שם.',
 },
]

const bookingTemplates = [
 {
 label: 'תבנית להזמנת תור ותשלום',
 description: 'בקשת פגישה בעברית עם פרטי קשר, בחירת שירות או חבילה ומועד מועדף. אחרי השליחה חוזרים ללקוח עם אישור המועד ופרטי התשלום.',
 to: '/templates/session-booking-and-payment-form-template',
 },
 {
 label: 'תבניות טופסי קביעת תור',
 description: 'קטגוריית טפסי קביעת תור: פגישת ייעוץ, פגישת היכרות וטפסי "קביעת מועד".',
 to: '/templates/types/appointment_forms',
 },
 {
 label: 'תבניות טופסי הזמנה ו-Booking',
 description: 'קטגוריית טפסי הזמנת שירות ומועד: סדנאות, חוגים, פעילויות והדגמות מוצר.',
 to: '/templates/types/booking_forms',
 },
 {
 label: 'תבניות טופסי שמירת מקום',
 description: 'קטגוריית טפסי הרשמה ושמירת מקום: שולחן במסעדה, סיור מודרך והרשמה לאירוע.',
 to: '/templates/types/reservation_forms',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'טפסי תשלום אונליין',
 description: 'גבייה בתוך הטופס אינה זמינה כעת באתר; אפשר לשלוח את הלקוח לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite.',
 to: '/features/payment-forms',
 },
 {
 label: 'טפסים מרובי עמודים',
 description: 'מפצלים טופס קביעת תור ארוך לשלבים: סוג שירות, בחירת מועד ופרטי לקוח.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'לוגיקה מותנית בטפסים',
 description: 'מציגים שדות שונים לפי סוג השירות שנבחר — פגישה ראשונה, מעקב, או טיפול ארוך.',
 to: '/features/conditional-logic',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'Slack (מ-Basic); Google Sheets, Webhooks ו-Make זמינים בכל המסלולים. Google Calendar ו-Outlook דורשים Webhook או מערכת מתווכת.',
 to: { name: 'integrations' },
 },
 {
 label: 'התראות SMS לטפסים',
 description: 'SMS אחרי ההגשה לעסק או ללקוח שסימן הסכמה, ממסלול Lite. מה נשלח, כמה הודעות כלולות, ולמה אין תזכורת לפני התור.',
 to: '/features/sms-notifications',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלול חינמי להתחלה, ומסלולים בתשלום לעסקים פעילים עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_appointment_booking_related' } },
 },
 {
 label: 'מדריך: טופס קביעת תורים',
 description: 'מדריך לבניית טופס קביעת תורים בעברית — בחירת מועד, אישור מייל וחיבורים סביב התהליך.',
 to: '/blog/appointment-booking-form-guide',
 },
 {
 label: 'מדריך: טופס אישור הגעה לאירוע',
 description: 'איך מארגנים רשימת מוזמנים ואישורי הגעה (RSVP) לאירוע, ומה לבדוק לפני תזכורות או חיבורים חיצוניים.',
 to: '/blog/rsvp-form-guide',
 },
]

const faqItems = computed(() => [
 {
 question: 'איך לקוח קובע תור דרך טופס Formy?',
 answer: 'מקבלים מ-Formy קישור לטופס קביעת תור בעברית. שולחים אותו בוואטסאפ העסקי, מטמיעים באתר או מציגים בחתימת המייל. הלקוח בוחר אפשרות מתוך המועדים שהגדרתם וממלא פרטים בעברית. מ-Lite אפשר לשלוח לו מייל אישור אוטומטי.',
 },
 {
 question: 'האם Formy מסנכרנת את התור ל-Google Calendar ול-Outlook?',
 answer: 'אין ב-Formy מחבר יומן מובנה ל-Google Calendar או Outlook. אפשר לשלוח הגשות ל-Webhook או ל-Make, ושם להגדיר יצירת אירוע אם החשבון והיומן תומכים בכך. צריך לבדוק הרשאות, כפילויות וכשלי סנכרון במערכת המתווכת.',
 },
 {
 question: 'אפשר להוציא תזכורת SMS ולא רק תזכורת במייל?',
 answer: 'התראת אימייל לעסק זמינה בכל המסלולים, ומייל אישור ללקוח מ-Lite. הודעת SMS אחרי הגשה זמינה מ-Lite, למספרים קבועים או למשיב שהסכים לכך, במסגרת מכסת ההודעות. בתקופת הניסיון הודעות SMS לא נשלחות. Formy לא שולחת תזכורות מתוזמנות לפני התור ולא שולחת WhatsApp; אם צריך תזכורת מועד או WhatsApp מחברים Webhook או Make לספק מתאים, או משתפים קישור ידנית.',
 },
 {
 question: 'איך הלקוח מבטל תור או מזיז אותו ללא טלפון לעסק?',
 answer: 'Formy שומרת את ההגשה ויכולה לשלוח מייל לעסק, ומ-Lite גם ללקוח, לפי ההגדרות. ביטול, הזזה ועדכון יומן אינם מנגנון תורים מובנה; אפשר לבנות טופס עדכון או תהליך חיצוני דרך Webhook או Make ולבדוק אותו מול היומן.',
 },
 {
 question: 'אפשר לחייב מקדמה כדי לקבע את התור?',
 answer: paymentsEnabled.value
 ? 'כן, בחשבון Stripe זכאי: מוסיפים לטופס תשלום בכרטיס אשראי, והסכום יכול להיות קבוע או להגיע משדה בטופס. מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה להגשה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם.'
 : 'גבייה בתוך הטופס אינה זמינה כעת באתר. אחרי השליחה מעבירים את הלקוח לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite, ומאשרים את התור אחרי שהתשלום התקבל. מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה להגשה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם.',
 },
 {
 question: 'מה ההבדל בין Formy לבין Calendly, Setmore או Acuity?',
 answer: paymentsEnabled.value
 ? `Calendly, Setmore ו-Acuity הם כלי תורים ייעודיים. Formy היא קודם כל מערכת ישראלית לבניית טפסים בעברית: אפשר לאסוף פרטי לקוח, הצהרות, מסמכים וחתימה דיגיטלית באותו טופס, ולגבות תשלום בכרטיס אשראי בחשבון Stripe זכאי.${customDomainsSentence.value}`
 : `Calendly, Setmore ו-Acuity הם כלי תורים ייעודיים. Formy היא קודם כל מערכת ישראלית לבניית טפסים בעברית: אפשר לאסוף פרטי לקוח, הצהרות וחתימה דיגיטלית באותו טופס, ומ-Lite גם מסמכים. גבייה בתוך הטופס אינה זמינה כעת באתר.${customDomainsSentence.value}`,
 },
 {
 question: 'יש מסלול חינמי לטופס קביעת תור?',
 answer: `כן. אפשר לבנות ולפרסם טופס קביעת תור במסלול החינמי, בלי כרטיס אשראי. לייט מסיר את המיתוג של Formy, בייסיק מוסיף אנליטיקה, חיבורים מתקדמים והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${customDomainsEntitlement.value}`,
 },
 {
 question: 'אפשר לבחור איזה ימים ושעות פתוחים לקביעת תור?',
 answer: 'אפשר לבנות בטופס שדות בחירת מועד או רשימת אפשרויות, אבל זמינות דינמית מול יומן אינה מחבר מובנה. אם צריך לבדוק חלונות פנויים או לסגור חופשות, משתמשים במערכת מתווכת או כלי תורים ייעודי.',
 },
 {
 question: 'איך מטפלים בשני מטפלים או מספר נותני שירות?',
 answer: 'אפשר להגדיר בטופס בחירה של נותן שירות ולהשתמש בלוגיקה מותנית כדי להציג שדות שונים. שיוך ליומן אישי או מניעת כפילויות דורשים Webhook או מערכת מתווכת מול היומנים הרלוונטיים.',
 },
 {
 question: 'איזה אינטגרציות Formy מציעה למערכת תורים?',
 answer: 'דרך אזור החיבורים של הטופס אפשר להפעיל התראת אימייל, Google Sheets, Make ו-Webhooks. מ-Basic יש חיבורים ל-Slack, Discord וטלגרם, וחיבור לחשבונית ירוקה (Morning) להפקת חשבונית מס, הצעת מחיר או חשבון עסקה באישור מייל מ-Morning. Notion, monday.com, HubSpot, Salesforce וכלי יומן כמו Google Calendar או Outlook מתחברים דרך Webhook או Make.',
 },
 {
 question: 'הטופס נראה טוב במובייל ובעברית?',
 answer: 'כן. טופס בעברית מוצג מימין לשמאל, כולל בוחר התאריך, יישור הטקסט וסדר הכפתורים. הטופס מתאים את עצמו למסך, בנייד, בטאבלט ובמחשב.',
 },
 {
 question: 'מה קורה לתורים הישנים אחרי שהם מתבצעים?',
 answer: 'כל תור נשמר כתגובה לטופס, בלשונית "תגובות": פרטי הלקוח, סוג השירות, התאריך והשעה, וכל המסמכים והחתימות שצורפו. אפשר לחפש, לסנן ולייצא ל-Excel או CSV, כך ש-Formy משמשת גם כהיסטוריית לקוח בסיסית למי שעדיין לא עובד עם CRM.',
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
 ogImageAlt: () => `${appName.value} — טופס קביעת תור אונליין בעברית עם חיבורים לפי הצורך`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'קביעת תור אונליין', url: '/features/appointment-booking' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ab-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'טופס קביעת תור אונליין בעברית עם חיבורים לפי הצורך',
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
 { '@type': 'Thing', name: 'קביעת תור אונליין' },
 { '@type': 'Thing', name: 'מערכת תורים בעברית' },
 { '@type': 'Thing', name: 'יומן חיצוני דרך Webhook או Make' },
 ],
 mentions: bookingTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ab-software-jsonld',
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
 key: 'ab-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'טופס קביעת תור אונליין בעברית עם חיבורים לפי הצורך',
 name: `${appName.value} — קביעת תור אונליין בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, מטפלים, יועצים ונותני שירות בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Online Appointment Scheduling',
 serviceOutput: [
 'אירוע יומן דרך Webhook או Make, אם הוגדר',
 'מייל אישור בעברית ללקוח (מ-Lite)',
 'מייל אישור ללקוח (מ-Lite); SMS אחרי הגשה (מ-Lite) לפי הסכמה ומכסה',
 'רשומת קביעת תור מלאה עם פרטי הלקוח',
 'חשבונית מס, הצעת מחיר או חשבון עסקה דרך Morning מ-Basic באישור מייל מ-Morning; קבלה במערכת החשבונות שלכם',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות מערכת קביעת התור',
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
 key: 'ab-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך לבנות טופס קביעת תור אונליין בעברית עם ${appName.value}`,
 description: 'תהליך 4 שלבים לבניית טופס קביעת תור אונליין בעברית: בוחרים תבנית, מגדירים שדות מועד, בודקים חיבורים חיצוניים ומשתפים את הקישור עם הלקוחות.',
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
 key: 'ab-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות טופס קביעת תור ב-Formy',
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
 key: 'ab-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#booking-templates`,
 name: 'תבניות טופסי קביעת תור מומלצות',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: bookingTemplates.length,
 itemListElement: bookingTemplates.map((template, index) => ({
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
 key: 'ab-faq-jsonld',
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
