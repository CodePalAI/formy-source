<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">QR code לטופס דיגיטלי</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · QR code לטופס דיגיטלי
 </p>
 <h1
 id="qr-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 יצירת QR code לטופס דיגיטלי בעברית — הלקוח סורק במובייל וממלא בלי הקלדה
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 בעמוד השיתוף של כל טופס שפורסם ב-Formy יש <span class="font-semibold">קוד QR שמוביל ישר לטופס</span>. מעתיקים את התמונה בלחיצה ומדביקים אותה בשלט בסניף, בתפריט במסעדה, במדבקה ליד הקופה או במצגת. הלקוח סורק במצלמה של הטלפון, הטופס נפתח בעברית מלאה, וכל תגובה נשמרת בחשבון שלכם.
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
 :to="{ name: 'templates', state: { ref: 'features_qr_code_forms' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות טפסים לסריקת QR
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
 height="609"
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
 <li v-for="item in sectionNav" :key="item.id">
 <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
 </li>
 </ol>
 </nav>

 <!-- Overview -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה QR code לטופס</p>
 <h2 id="qr-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 קוד QR שמחבר את העולם הפיזי בישראל לטופס דיגיטלי בעברית — בלי הקלדת כתובת, בלי אפליקציה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אף אחד לא יקליד כתובת ארוכה מתוך שלט, ומעטים יורידו אפליקציה כדי להשאיר משוב. אבל <strong>סריקת QR</strong> במצלמה של הטלפון לוקחת שנייה, בקופה, במרפאה או בכניסה לאירוע. הקוד ש-Formy יוצרת מכיל את כתובת הטופס עצמה, {{ qrLinkDomain }}, בלי שירות קיצור קישורים באמצע ובלי תאריך תפוגה. הטופס נפתח בעברית מלאה, בפריסה שמתאימה למסך הטלפון.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 הקוד כאן פותח את הטופס. כשמי שכבר ממלא את הטופס צריך לסרוק ברקוד או קוד QR אל תוך אחת התשובות, למשל מספר מוצר או מספר נכס, זה שדה אחר בעורך:
 <NuxtLink to="/features/barcode-scanner-field" class="font-semibold text-brand-700 underline underline-offset-4">סריקת ברקוד לתוך שדה בטופס</NuxtLink>.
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

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="qr-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מקוד QR להגשת טופס בעברית במובייל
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

 <!-- Formats -->
 <section
 id="formats"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-formats-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מה מקבלים</p>
 <h2 id="qr-formats-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 קוד QR בשחור-לבן, כתמונת PNG שאפשר להעתיק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy יוצרת קוד QR רגיל: ריבועים שחורים על רקע לבן, עם שוליים לבנים מסביב שעוזרים למצלמה לזהות אותו. התמונה קטנה ומתאימה למסך, להודעה ולהדפסה בגודל של כמה סנטימטרים. אין בה לוגו, צבעים או מסגרת, ואין הורדה כקובץ וקטורי.
 </p>
 </div>
 <div class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <article
 v-for="format in qrFormats"
 :key="format.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md font-mono text-sm font-bold', format.accentClass]" aria-hidden="true">
 {{ format.badge }}
 </span>
 <div>
 <h3 class="text-lg font-bold text-ink-950">{{ format.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ format.description }}</p>
 </div>
 </div>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתאים ל</dt>
 <dd class="mt-1 text-ink-600">{{ format.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">כדאי לדעת</dt>
 <dd class="mt-1 text-ink-600">{{ format.print }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="qr-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איפה QR לטופס מחליף נייר, פנקס והקלדה ידנית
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

 <!-- Print best practices -->
 <section
 id="print-tips"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-print-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">המלצות הדפסה</p>
 <h2 id="qr-print-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שש המלצות לפני שמדפיסים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 קוד שלא נסרק הוא פנייה שלא הגיעה. כמה בדיקות פשוטות חוסכות הדפסה חוזרת.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="tip in printTips"
 :key="tip.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ tip.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ tip.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Tracking -->
 <section
 id="tracking"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="qr-tracking-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מדידה</p>
 <h2 id="qr-tracking-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה אפשר למדוד אחרי שהשלט תלוי
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="track in trackingPoints"
 :key="track.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ track.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ track.description }}</p>
 </li>
 </ul>
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-600">
 קוד QR יכול לפתוח גם טופס שחלק מהשדות בו כבר ממולאים, למשל שדה מוסתר עם שם הסניף או הדוכן: יוצרים קישור ב&quot;מילוי מראש ב-URL&quot; בעמוד השיתוף, ומייצרים ממנו קוד במחולל QR. מבנה הקישור ומה לא לשים בו:
 <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור עם מילוי מראש</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="qr-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="qr-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="qr-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="qr-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על יצירת QR code לטופס דיגיטלי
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="qr-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="qr-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להפוך כל שלט, מדבקה ותפריט לטופס דיגיטלי בעברית?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בונים ומפרסמים טופס, מעתיקים את ה-QR מעמוד השיתוף ומדפיסים. הלקוח סורק וממלא בטלפון.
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
 :to="{ name: 'pricing', state: { ref: 'features_qr_code_forms_final' } }"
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
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const qrLinkDomain = computed(() => (customDomainsEnabled.value ? 'בדומיין של Formy או בדומיין שחיברתם' : 'בדומיין של Formy'))
const customDomainsEntitlement = computed(() => (customDomainsEnabled.value ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור לבדה.' : ''))
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/qr-code-forms` : '/features/qr-code-forms'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/qr-code-forms']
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
 return { to: { name: 'forms-create', query: { ref: 'features_qr_code_forms' } }, label: 'יצירת טופס עם QR' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_qr_code_forms' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_qr_code_forms' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_qr_code_forms_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_qr_code_forms_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `יצירת QR Code לטופס בעברית — חינם, סריקה במובייל | ${appName.value}`)
const seoDescription = computed(() => `קוד QR לכל טופס שפורסם, בכל המסלולים: מעתיקים את התמונה מעמוד השיתוף, מדפיסים, והלקוח סורק וממלא בעברית בטלפון.`)
const seoKeywords = 'יצירת QR code לטופס, קוד QR לטופס, QR לסקר, סריקת טופס במובייל, יצירת קוד QR בעברית, טופס לסריקה במסעדה, טופס שביעות רצון QR, סקר QR לאירוע, טופס משוב מודפס, QR code לעסק, טפסים דיגיטליים בעברית, Formy QR'

const heroProof = [
 'קוד QR לכל טופס שפורסם',
 'בכל המסלולים, כולל Free',
 'העתקת התמונה בלחיצה',
 'עריכת הטופס לא משנה את הקוד',
 'בלי שירות קיצור קישורים באמצע',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'formats', label: 'מה מקבלים' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'print-tips', label: 'המלצות הדפסה' },
 { id: 'tracking', label: 'מדידה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = computed(() => [
 {
 icon: 'i-lucide-qr-code',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'QR לכל טופס שפורסם',
 description: 'בעמוד השיתוף של הטופס לוחצים על כפתור ה-QR ומקבלים קוד שמוביל לקישור הטופס. אין כלי נוסף להתקין ואין שירות QR נפרד להירשם אליו.',
 },
 {
 icon: 'i-lucide-smartphone',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'נפתח בטלפון, בעברית',
 description: 'הסריקה פותחת את הטופס בדפדפן של הטלפון, בלי אפליקציה. הטופס מוצג מימין לשמאל ומותאם למסך קטן.',
 },
 {
 icon: 'i-lucide-pencil',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'עורכים בלי להדפיס מחדש',
 description: 'הקוד מוביל לכתובת הטופס, לא לגרסה מסוימת שלו. משנים שאלות, טקסטים ועיצוב, והשלט המודפס ממשיך לעבוד כל עוד הכתובת לא משתנה.',
 },
 {
 icon: 'i-lucide-bar-chart-3',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'UTM לכל שלט',
 description: 'רוצים לדעת מאיזה שלט הגיעה תגובה? מוסיפים UTM לקישור הטופס ויוצרים ממנו QR בכל מחולל QR. Formy שומרת את ה-UTM עם כל תגובה.',
 },
 {
 icon: 'i-lucide-link',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'בלי שירות צד שלישי',
 description: customDomainsEnabled.value
 ? 'ה-QR מצביע ישר על דומיין Formy או על הדומיין שחיברתם לטופס. אין שכבת קיצור קישורים ואין תוקף שפוקע.'
 : 'ה-QR מצביע ישר על כתובת הטופס בדומיין של Formy. אין שכבת קיצור קישורים ואין תוקף שפוקע.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'HTTPS, נגישות ופרטיות',
 description: 'ה-QR מפנה לטופס ב-HTTPS. נגישות הטופס ועמידת תהליך האיסוף בדרישות הפרטיות תלויות בתוכן, בהגדרות ובהקשר הפרסום ודורשות בדיקה.',
 },
])

const workflowSteps = [
 {
 title: 'בונים ומפרסמים טופס',
 description: 'מתחילים מתבנית לפניות, להזמנת תור, למשוב או לרישום לאירוע, או בונים מאפס. ה-QR מופיע אחרי שהטופס מתפרסם.',
 },
 {
 title: 'פותחים את ה-QR בעמוד השיתוף',
 description: 'בעמוד "שיתוף" של הטופס לוחצים על כפתור ה-QR שליד כפתורי השיתוף. הקוד מוביל לקישור שמופיע באותו עמוד.',
 },
 {
 title: 'מעתיקים ומדביקים',
 description: 'לוחצים על "העתקת התמונה" ומדביקים את הקוד בקובץ של השלט, בתפריט, במצגת או בהודעה. לפני הדפסה סורקים אותו מטלפון.',
 },
 {
 title: 'אוספים תגובות',
 description: 'הלקוח סורק וממלא בטלפון, והתגובה נשמרת בחשבון שלכם. אפשר לקבל עליה התראה במייל או להעביר אותה הלאה ב-Webhook.',
 },
]

const qrFormats = computed(() => [
 {
 badge: 'PNG',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'תמונת PNG בשחור-לבן',
 description: 'הקוד נוצר כתמונת PNG שחור-לבן בגודל כ-164 פיקסלים וברמת תיקון שגיאות M, עם שוליים לבנים מסביב. הפעולה היחידה היא "העתקת התמונה": מעתיקים ומדביקים אותה בכל מסמך, תוכנת עיצוב או הודעה.',
 bestFor: 'מסך, הודעה, מצגת, ושלט או מדבקה בגודל של כמה סנטימטרים.',
 print: 'התמונה קטנה, ולכן מדפיסים אותה בגודל קטן עד בינוני ובודקים את ההדפסה בסריקה.',
 },
 {
 badge: 'URL',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'הקישור שבתוך הקוד',
 description: `הקוד מכיל את קישור הטופס, ${qrLinkDomain.value}. אם הפעלתם בעמוד השיתוף "שליחה אוטומטית", גם היא נכנסת לקוד.`,
 bestFor: 'שלט קבוע: עורכים את הטופס, והקוד ממשיך להוביל אליו.',
 print: '"חידוש הקישור" משנה את הכתובת, ואחריו צריך להדפיס קוד חדש.',
 },
 {
 badge: 'SVG',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'שלט גדול או קוד ממותג',
 description: 'Formy לא מייצאת SVG, EPS או PDF, ולא מוסיפה לוגו או צבע. לשלט גדול, לבית דפוס או לקוד בצבעי המותג, מעתיקים את קישור הטופס ויוצרים ממנו קוד בכל מחולל QR.',
 bestFor: 'באנר, שלט חוצות, הדפסה בבית דפוס וקוד עם לוגו.',
 print: 'קוד שנוצר מאותו קישור מוביל לאותו טופס, וכל התגובות נשמרות ב-Formy.',
 },
])

const useCases = [
 {
 label: 'הזמנה או משוב במסעדה',
 description: 'מדבקת QR על השולחן או על התפריט שמובילה לטופס הזמנה או משוב בעברית.',
 },
 {
 label: 'שביעות רצון בקופה',
 description: 'מדבקה ליד הקופה: "איך הייתה החוויה?". הלקוח סורק, נותן ציון וכותב הערה בלי להתעכב.',
 },
 {
 label: 'הזמנת תור בעסק שירותים',
 description: 'במספרה, בקליניקה, באולם אירועים — שלט עם QR שמוביל לטופס תיאום עם בחירת תאריך ושעה.',
 },
 {
 label: 'רישום באירוע ובכנס',
 description: 'בכרטיס המוזמן, בבאנר בכניסה או על הבמה — QR לרישום, לסקר משוב או לשאלות לדובר.',
 },
 {
 label: 'איסוף לידים בדוכן יריד',
 description: 'במקום פנקס נייר, מבקרים סורקים QR בדוכן ומשאירים פרטים שנשמרים ב-Formy ויכולים לעבור ל-CRM דרך Webhook או Make.',
 },
 {
 label: 'טופס פנייה במרפאה',
 description: 'בחדר ההמתנה מטופלים ממלאים שאלון קליטה בטלפון לפני הפגישה, בלי טופס נייר.',
 },
 {
 label: 'שאלון בכיתה ובהדרכה',
 description: 'מורה או מנחה מציג את ה-QR על מסך, התלמידים סורקים ועונים על שאלות הבנה בזמן אמת.',
 },
 {
 label: 'משוב באכסניה ובמלון',
 description: 'מדבקת QR בכניסה לחדר או בקבלה לאיסוף ביקורות וקריאות שירות במהלך השהייה.',
 },
 {
 label: 'הצטרפות למבצע',
 description: 'על מדבקה במוצר או בפלייר: QR שמוביל לטופס הצטרפות למבצע.',
 },
]

const printTips = [
 {
 title: 'לפחות 2 ס"מ לצלע',
 description: 'מתחת לזה הסריקה קשה גם מקרוב. ככל שהקוד נסרק ממרחק גדול יותר, הוא צריך להיות גדול יותר.',
 },
 {
 title: 'שוליים לבנים מסביב',
 description: 'התמונה של Formy כבר כוללת שוליים לבנים. אל תחתכו אותם ואל תצמידו לקוד טקסט או גרפיקה.',
 },
 {
 title: 'כהה על רקע בהיר',
 description: 'הקוד יוצא שחור על לבן, הניגודיות הבטוחה ביותר לסריקה. הדביקו אותו על רקע בהיר ולא על תמונה.',
 },
 {
 title: 'שלט גדול? קוד וקטורי',
 description: 'התמונה של Formy קטנה. להדפסה גדולה, צרו מקישור הטופס קוד וקטורי במחולל QR, כדי שהקצוות יישארו חדים.',
 },
 {
 title: 'בדיקה לפני הפצה',
 description: 'סרקו את ההדפסה עצמה, לא רק את המסך, מאייפון ומאנדרואיד, בתאורה ובמרחק של המקום שבו השלט יעמוד.',
 },
 {
 title: 'כתבו מה יקרה בסריקה',
 description: 'לצד הקוד כתבו מה מחכה ללקוח: "סרקו ומלאו טופס משוב", "סרקו לקבלת הצעת מחיר".',
 },
]

const trackingPoints = [
 {
 title: 'צפיות ותגובות, בלי ספירת סריקות',
 description: 'סריקה פותחת את הטופס כמו כל ביקור אחר, ו-Formy לא סופרת סריקות בנפרד. מ-Basic, עמוד הנתונים של הטופס מציג צפיות ותגובות לאורך זמן.',
 },
 {
 title: 'UTM לכל שלט',
 description: 'יוצרים לכל שלט קישור עם UTM משלו, ומכל קישור קוד במחולל QR. ה-UTM נשמר עם כל תגובה ומופיע כעמודה בטבלת התגובות, חוץ מטפסים ברמת הפרטיות "שאלון מוגן".',
 },
 {
 title: 'ייצוא והעברה הלאה',
 description: 'מייצאים את התגובות עם עמודות ה-UTM ל-CSV או ל-Excel. ה-UTM עובר גם ב-Webhook וב-Make, אל ה-CRM או הגיליון שלכם.',
 },
]

const relatedLinks = computed(() => [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'מטמיעים טופס בעברית באתר שלכם, בתוך העמוד או כחלון קופץ, לצד שלטי ה-QR.',
 to: '/features/embed-forms',
 },
 {
 label: 'טפסים בעברית מלאה ו-RTL',
 description: 'הטופס שמאחורי כל QR: מיושר לימין, עם כפתורים והודעות שגיאה בעברית.',
 to: '/features/hebrew-rtl-forms',
 },
 {
 label: 'טפסי תשלום מקוונים',
 description: 'גבייה בתוך הטופס אינה זמינה כעת באתר; אפשר לשלוח את הלקוח לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite.',
 to: '/features/payment-forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'יצירת קשר, משוב, רישום לאירוע ועוד: תבניות מוכנות שמתאימות לסריקה בטלפון.',
 to: { name: 'templates', state: { ref: 'features_qr_code_forms_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: customDomainsEnabled.value
 ? 'מסלול חינמי להתחלה, הסרת המיתוג של Formy מ-Lite, וזכאות לדומיין מותאם מ-Basic בכפוף לזמינות בפריסה.'
 : 'מסלול חינמי להתחלה, הסרת המיתוג של Formy מ-Lite, ואנליטיקה מ-Basic.',
 to: { name: 'pricing', state: { ref: 'features_qr_code_forms_related' } },
 },
])

const faqItems = computed(() => [
 {
 question: 'איך יוצרים QR code לטופס דיגיטלי בעברית עם Formy?',
 answer: 'מפרסמים את הטופס, נכנסים לעמוד "שיתוף" שלו ולוחצים על כפתור ה-QR שליד כפתורי השיתוף. הקוד מוביל לקישור הטופס. לוחצים על "העתקת התמונה" ומדביקים את הקוד בשלט, במסמך או בהודעה. אין צורך בכלי חיצוני או בהרשמה לשירות QR נפרד.',
 },
 {
 question: 'באיזה פורמט מקבלים את ה-QR?',
 answer: 'תמונת PNG שחור-לבן בגודל כ-164 פיקסלים וברמת תיקון שגיאות M, עם שוליים לבנים מסביב. הפעולה ב-Formy היא העתקת התמונה, לא הורדה לקובץ. Formy לא מייצאת SVG, EPS או PDF. לשלט גדול או לבית דפוס, מעתיקים את קישור הטופס ויוצרים ממנו קוד וקטורי בכל מחולל QR. הקוד יוביל לאותו טופס.',
 },
 {
 question: 'אפשר להוסיף לוגו או צבע מותג לקוד?',
 answer: 'לא ב-Formy: הקוד יוצא בשחור-לבן, בלי לוגו ובלי מסגרת. לקוד ממותג, יוצרים קוד מקישור הטופס במחולל QR שתומך בכך, שומרים על ניגודיות גבוהה וסורקים הדפסת ניסיון לפני שמדפיסים כמות.',
 },
 {
 question: 'האם הסריקה עובדת מהמצלמה הרגילה של האייפון והאנדרואיד?',
 answer: 'כן, ברוב הטלפונים: מכוונים את המצלמה לקוד ומקישים על הקישור שמופיע. הטופס נפתח בדפדפן, בלי להתקין אפליקציה.',
 },
 {
 question: 'אפשר לדעת כמה אנשים סרקו את ה-QR?',
 answer: 'Formy לא סופרת סריקות: סריקה פותחת את הטופס כמו כל ביקור אחר. מ-Basic, עמוד הנתונים של הטופס מציג צפיות ותגובות לאורך זמן. כדי לדעת מאיזה שלט הגיעה תגובה, מוסיפים לקישור UTM, למשל utm_source=qr, ויוצרים ממנו קוד במחולל QR. ה-UTM נשמר עם כל תגובה ועובר גם ב-Webhook וב-Make.',
 },
 {
 question: 'אפשר להפיק QR שונה לכל סניף, לכל אירוע או לכל לקוח?',
 answer: 'כן, מקישור שונה לכל אחד. לכל סניף או אירוע מוסיפים לקישור הטופס UTM משלו, ולכל לקוח אפשר ליצור קישור שבו חלק מהשדות כבר ממולאים ("מילוי מראש ב-URL" בעמוד השיתוף). מכל קישור יוצרים קוד במחולל QR, וכל הקודים מובילים לאותו טופס. ב-Formy אין API ליצירת קודי QR.',
 },
 {
 question: 'מה ההבדל בין QR סטטי ל-QR דינמי?',
 answer: 'הקוד של Formy סטטי: הוא מכיל את כתובת הטופס עצמה. אפשר לערוך את תוכן אותו טופס בכל מסלול, כולל Free, בלי להדפיס קוד חדש כל עוד הכתובת נשארת זהה. "חידוש הקישור" בעמוד השיתוף משנה את הכתובת, ואז קודים שכבר הודפסו מפסיקים לפתוח את הטופס. QR דינמי, שאפשר לכוון לכתובת אחרת אחרי ההדפסה, דורש שירות הפניה חיצוני.',
 },
 {
 question: 'איזה גודל QR מומלץ להדפסה על שלט בעסק?',
 answer: 'אין מידה אחת לכל שלט: ככל שסורקים ממרחק גדול יותר, הקוד צריך להיות גדול יותר, ומתחת ל-2 ס"מ לצלע הסריקה קשה גם מקרוב. התמונה של Formy קטנה, ולכן לשלט גדול כדאי ליצור מהקישור קוד וקטורי. בכל מקרה מדפיסים עותק אחד וסורקים אותו מהמרחק שבו יעמדו הלקוחות.',
 },
 {
 question: 'האם הטופס שמאחורי ה-QR מתאים למובייל ולעברית?',
 answer: 'כן. טפסי Formy מוצגים מימין לשמאל ומתאימים את עצמם למסך הטלפון, עם כפתורים והודעות שגיאה בעברית. מהירות הטעינה תלויה ברשת ובתוכן הטופס, למשל בתמונות גדולות, ולכן כדאי לפתוח אותו מהטלפון לפני שמדפיסים.',
 },
 {
 question: 'איך מוודאים שה-QR נסרק טוב לפני שמדפיסים כמות גדולה?',
 answer: 'מדפיסים עותק אחד וסורקים אותו מאייפון ומאנדרואיד, בתאורה של המקום ומהמרחק שבו יעמדו הלקוחות. בודקים שהסריקה פותחת את הטופס הנכון ושאפשר לשלוח אותו עד הסוף.',
 },
 {
 question: 'מה קורה ל-QR אם משנים מסלול או מבטלים את המנוי?',
 answer: customDomainsEnabled.value
 ? 'ה-QR ממשיך להוביל לאותה כתובת גם אחרי שינוי מסלול. יכולות שאינן כלולות במסלול החדש תלויות בזכאות: הסרת המיתוג של Formy מ-Lite, אנליטיקה מ-Basic וזכאות לדומיין מותאם מ-Basic, בכפוף לזמינות בפריסה. קוד שמוביל לדומיין מותאם מפסיק לעבוד אם הדומיין מתנתק, ואז מדפיסים קוד חדש מהקישור הנוכחי. התגובות שכבר נאספו נשארות בחשבון.'
 : 'ה-QR ממשיך להוביל לאותה כתובת גם אחרי שינוי מסלול. יכולות שאינן כלולות במסלול החדש תלויות בזכאות: הסרת המיתוג של Formy מ-Lite ואנליטיקה מ-Basic. התגובות שכבר נאספו נשארות בחשבון.',
 },
 {
 question: 'אפשר שמי שממלא את הטופס יסרוק קוד QR או ברקוד לתוך אחת התשובות?',
 answer: 'כן, אבל זה לא הקוד שבעמוד הזה, שתפקידו לפתוח את הטופס. בעורך מוסיפים שדה ״קורא ברקוד״: מי שממלא לוחץ ״פתיחת מצלמה״, מכוון את הטלפון לקוד, ומה שנקרא נכתב בשדה. השדה זמין בכל המסלולים, כולל Free.',
 },
 {
 question: 'יש מסלול חינמי ליצירת QR לטפסים?',
 answer: `כן. במסלול החינמי אפשר ליצור טופס בעברית ולשתף אותו באמצעות QR בלי כרטיס אשראי. לייט מגדיל מכסות חתימה ו-AI ומסיר את המיתוג של Formy, בייסיק מוסיף אנליטיקה והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${customDomainsEntitlement.value}`,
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
 ogImageAlt: () => `${appName.value} — יצירת QR code לטופס דיגיטלי בעברית, מודפס על שלט ונסרק במובייל`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'QR code לטופס דיגיטלי', url: '/features/qr-code-forms' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'qr-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'יצירת QR code לטופס דיגיטלי בעברית — הלקוח סורק במובייל וממלא בלי הקלדה',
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
 { '@type': 'Thing', name: 'QR code לטופס דיגיטלי' },
 { '@type': 'Thing', name: 'סריקת טופס במובייל' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qr-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: appName.value,
 applicationCategory: 'BusinessApplication',
 applicationSubCategory: 'Online Form Builder with QR Code',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: valueProps.value.map((value) => value.title),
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
 key: 'qr-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך יוצרים QR code לטופס דיגיטלי עם ${appName.value}`,
 description: 'תהליך 4 שלבים ליצירת קוד QR לטופס בעברית, הדפסה על שלט בעסק וקבלת הגשות במובייל.',
 inLanguage: 'he-IL',
 totalTime: 'PT3M',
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
 key: 'qr-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 name: 'יצירת QR code לטפסים דיגיטליים בעברית',
 serviceType: 'QR Code Form Generator',
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 areaServed: { '@type': 'Country', name: 'Israel' },
 availableLanguage: ['he', 'en'],
 description: seoDescription.value,
 url: canonicalUrl.value,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qr-usecases-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#use-cases`,
 name: 'שימושים מקובלים ב-QR code לטופס בישראל',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: useCases.length,
 itemListElement: useCases.map((useCase, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: useCase.label,
 description: useCase.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'qr-faq-jsonld',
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
