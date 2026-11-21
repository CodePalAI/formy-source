<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
  <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
   <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
    <div class="lg:col-span-7">
     <NuxtLink to="/features" class="inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700">
      <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
      יכולות
     </NuxtLink>
     <p class="mt-8 text-sm font-semibold text-brand-600">תגובות ללא הגבלה</p>
     <h1 class="mt-3 max-w-3xl text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
      טפסים ללא הגבלת תגובות — בכל המסלולים
     </h1>
     <p class="mt-5 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
      ב-Formy אין מכסה לתגובות ללא חתימה וללא המשך לתהליך חתימה, גם במסלול החינמי. מסמכים שנחתמים או נשלחים להמשך חתימה כן נכללים במכסת המסמכים של המסלול. כאן מוסבר מה נספר, מה נשאר חופשי ואילו מגבלות נוספות כדאי להכיר.
     </p>
     <div class="mt-8 flex flex-wrap items-center gap-3">
      <NuxtLink
       :to="primaryCta.to"
       class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
      >
       {{ primaryCta.label }}
       <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
      </NuxtLink>
      <NuxtLink
       to="/pricing"
       class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
      >
       מה כלול בכל מסלול
      </NuxtLink>
     </div>
     <ul class="mt-8 flex flex-wrap gap-2">
      <li
       v-for="item in heroProof"
       :key="item"
       class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
      >
       {{ item }}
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
        height="776"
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

  <section id="overview" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-overview-heading">
   <div class="mx-auto max-w-3xl">
    <h2 id="ur-overview-heading" class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     למה בכלל יש מכסות תגובות אצל אחרים
    </h2>
    <p class="mt-5 text-base leading-8 text-ink-600 sm:text-lg">
     בין מערכות הטפסים והחתימה יש מודלים שונים: תגובות בחודש, מסמכים, שליחות, תבניות או משתמשים. יש גם מסלולים ללא הגבלת תגובות. לפני שמשווים מחיר כדאי לבדוק מה היחידה שנמדדת, מתי המכסה מתחדשת ומה קורה כשמגיעים אליה — לא כל ספק עוצר איסוף באותה דרך.
    </p>
    <p class="mt-4 text-base leading-8 text-ink-600 sm:text-lg">
     הבעיה חריפה במיוחד כשהטופס לא נועד להחתים אף אחד: שאלון שביעות רצון, טופס פנייה באתר, הרשמה לאירוע או סקר פנימי. אלה טפסים שאוספים מידע, ואין שום סיבה שכמות התשובות בהם תקבע כמה תשלמו. לכן ב-Formy תגובות ללא חתימה אינן נספרות כלל, בשום מסלול — כולל החינמי.
    </p>
   </div>
  </section>

  <section id="metered" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-metered-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">בלי אותיות קטנות</p>
     <h2 id="ur-metered-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      מה נספר ומה לא
     </h2>
     <p class="mt-4 text-base leading-8 text-ink-600">
      אנחנו מעדיפים שתדעו את זה לפני ההרשמה ולא אחריה. זו התמונה המלאה.
     </p>
    </div>
    <div class="mt-8 grid gap-6 lg:grid-cols-2 lg:gap-8">
     <article class="rounded-lg border border-brand-200 bg-white p-6 shadow-sm sm:p-8">
      <h3 class="flex items-center gap-2 text-xl font-bold tracking-tight text-ink-950">
       <UIcon name="i-lucide-infinity" class="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
       לא נספר — ללא הגבלה
      </h3>
      <ul class="mt-4 space-y-3">
       <li v-for="item in notMetered" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
        <UIcon name="i-lucide-check" class="mt-1.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
        <span>{{ item }}</span>
       </li>
      </ul>
     </article>
     <article class="rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
      <h3 class="flex items-center gap-2 text-xl font-bold tracking-tight text-ink-950">
       <UIcon name="i-lucide-gauge" class="h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
       כן נספר — לפי מסלול
      </h3>
      <ul class="mt-4 space-y-3">
       <li v-for="item in metered" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
        <UIcon name="i-lucide-minus" class="mt-1.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
        <span>{{ item }}</span>
       </li>
      </ul>
     </article>
    </div>
   </div>
  </section>

  <section id="plans" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-plans-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">לפי מסלול</p>
     <h2 id="ur-plans-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      תגובות מול מסמכים חתומים בכל מסלול
     </h2>
    </div>
    <div class="mt-8 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
     <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
      <thead>
       <tr class="border-b border-ink-100 bg-surface-sunken/50">
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מסלול</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-brand-700">תגובות לטופס</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מסמכים חתומים</th>
        <th scope="col" class="px-5 py-4 text-start font-semibold text-ink-700">מספר טפסים</th>
       </tr>
      </thead>
      <tbody>
       <tr v-for="row in planRows" :key="row.plan" class="border-b border-ink-50 last:border-b-0">
        <th scope="row" class="px-5 py-4 text-start font-medium text-ink-900">{{ row.plan }}</th>
        <td class="px-5 py-4 text-ink-700">
         <span class="inline-flex items-start gap-2">
          <UIcon name="i-lucide-check" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          <span>{{ row.responses }}</span>
         </span>
        </td>
        <td class="px-5 py-4 text-ink-600">{{ row.signatures }}</td>
        <td class="px-5 py-4 text-ink-600">{{ row.forms }}</td>
       </tr>
      </tbody>
     </table>
    </div>
    <p class="mt-4 text-xs text-ink-500">
     הטבלה מציגה מכסה חודשית. בחיוב שנתי במסלולים בתשלום מתקבלת מכסה לתקופת החיוב: 300 ב-Lite, ‏1,800 ב-Basic ו-6,000 ב-Pro. ב-Free המכסה מתחדשת בכל חודש קלנדרי. מסמך אחד נספר פעם אחת, לא פעם לכל חותם.
    </p>
   </div>
  </section>

  <section id="limits" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-limits-heading">
   <div class="mx-auto max-w-4xl rounded-lg border border-ink-200 bg-white p-6 shadow-sm sm:p-8">
    <p class="text-sm font-semibold text-ink-500">בלי לייפות</p>
    <h2 id="ur-limits-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     מה כן מוגבל — ומה זה אומר בפועל
    </h2>
    <p class="mt-4 text-base leading-8 text-ink-600">
     "ללא הגבלת תגובות" זו אמירה מדויקת, אבל היא לא אומרת "הכול ללא הגבלה". אלה הגבולות האמיתיים.
    </p>
    <ul class="mt-5 space-y-3">
     <li v-for="item in honestLimits" :key="item" class="flex gap-3 text-sm leading-7 text-ink-700">
      <UIcon name="i-lucide-corner-down-left" class="mt-1.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
      <span>{{ item }}</span>
     </li>
    </ul>
   </div>
  </section>

  <section id="use-cases" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-usecases-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">מי מרוויח מזה הכי הרבה</p>
     <h2 id="ur-usecases-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      תרחישים שבהם מכסת תגובות באמת כואבת
     </h2>
    </div>
    <div class="mt-8 grid gap-6 lg:grid-cols-3 lg:gap-8">
     <article
      v-for="useCase in useCases"
      :key="useCase.title"
      class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
     >
      <h3 class="text-xl font-bold tracking-tight text-ink-950">{{ useCase.title }}</h3>
      <p class="mt-3 text-sm leading-7 text-ink-600">{{ useCase.body }}</p>
     </article>
    </div>
    <p class="mt-8 max-w-3xl text-base leading-8 text-ink-600">
     כשלאירוע יש מספר מקומות, את התקרה קובעים אתם ולא המסלול. איך קובעים מספר תגובות מרבי, תאריך סגירה והודעה למי שמגיע אחרי שהמקומות נגמרו:
     <NuxtLink to="/features/form-access-controls" class="font-semibold text-brand-700 underline underline-offset-4">מגבלת נרשמים ותאריך סגירה לטופס</NuxtLink>.
    </p>
   </div>
  </section>

  <section id="howto" class="border-t border-ink-100 px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-howto-heading">
   <div class="mx-auto max-w-3xl">
    <p class="text-sm font-semibold text-brand-600">שלב אחר שלב</p>
    <h2 id="ur-howto-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     איך מקימים טופס שאוסף תגובות בלי מכסה
    </h2>
    <p class="mt-4 text-base leading-7 text-ink-600">
     אין הגדרה מיוחדת שצריך להפעיל — ברירת המחדל היא ללא מכסת תגובות. אלה השלבים מפתיחת החשבון
     ועד קבלת התשובה הראשונה:
    </p>
    <ol class="mt-8 space-y-6">
     <li
      v-for="(step, index) in workflowSteps"
      :key="step.title"
      :id="`howto-step-${index + 1}`"
      class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
     >
      <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-600">
       {{ index + 1 }}
      </span>
      <h3 class="mt-3 text-lg font-bold tracking-tight text-ink-950">{{ step.title }}</h3>
      <p class="mt-2 text-sm leading-7 text-ink-600">{{ step.description }}</p>
     </li>
    </ol>
   </div>
  </section>

  <section id="templates" class="border-y border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-templates-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">להתחיל מהר</p>
     <h2 id="ur-templates-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      תבניות שמקבלות הרבה תשובות
     </h2>
    </div>
    <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
     <NuxtLink
      v-for="template in templateLinks"
      :key="template.to"
      :to="template.to"
      class="rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
     >
      {{ template.label }}
     </NuxtLink>
    </div>
   </div>
  </section>

  <section id="related" class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-related-heading">
   <div class="mx-auto max-w-7xl">
    <div class="max-w-2xl">
     <p class="text-sm font-semibold text-brand-600">להשוות לבד</p>
     <h2 id="ur-related-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      איך זה נראה מול מערכות אחרות
     </h2>
    </div>
    <div class="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
     <NuxtLink
      v-for="link in relatedLinks"
      :key="link.to"
      :to="link.to"
      class="flex items-center gap-3 rounded-lg border border-ink-100 bg-white p-5 text-sm font-semibold text-ink-800 t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:text-brand-700 hover:shadow-sm"
     >
      <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-500" aria-hidden="true" />
      {{ link.label }}
     </NuxtLink>
    </div>
   </div>
  </section>

  <section id="faq" class="border-t border-ink-100 bg-surface-muted px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-24" aria-labelledby="ur-faq-heading">
   <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
    <div class="lg:col-span-5">
     <p class="text-sm font-semibold text-brand-600">שאלות נפוצות</p>
     <h2 id="ur-faq-heading" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
      מה שחשוב לדעת על המכסות
     </h2>
    </div>
    <div class="space-y-3 lg:col-span-7">
     <details
      v-for="faq in faqItems"
      :key="faq.question"
      class="group rounded-lg border border-ink-100 bg-white p-5"
     >
      <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-ink-950">
       {{ faq.question }}
       <UIcon name="i-lucide-chevron-down" class="h-4 w-4 shrink-0 text-ink-500 t-fast group-open:rotate-180" aria-hidden="true" />
      </summary>
      <p class="mt-3 text-sm leading-7 text-ink-600">{{ faq.answer }}</p>
     </details>
    </div>
   </div>
  </section>

  <section class="px-5 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-18 lg:px-10 lg:pb-28 lg:pt-24">
   <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
    <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
     בנו טופס אחד ותראו כמה תשובות הוא מקבל
    </h2>
    <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
     בלי מכסת תגובות, בלי הפתעות באמצע החודש. המסלול החינמי מספיק כדי לבדוק את זה על טופס אמיתי.
    </p>
    <div class="mt-8 flex flex-wrap justify-center gap-3">
     <NuxtLink
      :to="primaryCtaFinal.to"
      class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
     >
      {{ primaryCtaFinal.label }}
     </NuxtLink>
     <NuxtLink
      to="/pricing"
      class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
     >
      השוואת מסלולים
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

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/unlimited-responses` : '/features/unlimited-responses'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/unlimited-responses']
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
  return { to: { name: 'forms-create', query: { ref: 'features_unlimited_responses' } }, label: 'יצירת טופס' }
 }
 if (isSelfHosted.value) {
  return { to: { name: 'login', query: { ref: 'features_unlimited_responses' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_unlimited_responses' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_unlimited_responses_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_unlimited_responses_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `טפסים ללא הגבלת תגובות — בכל המסלולים | ${appName.value}`)
const seoDescription = computed(() => 'ב-Formy טפסים ותגובות ללא חתימה אינם מוגבלים, גם בחינם. מסמכים שנחתמים או נשלחים להמשך חתימה כן נמדדים. הסבר על המכסות, שלבי החתימה והעלאת קבצים.')
const seoKeywords = 'טפסים ללא הגבלת תגובות, טופס ללא הגבלת תשובות, מכסת תגובות בטופס, טופס מקוון חינם ללא הגבלה, unlimited form responses, מגבלת הגשות טופס, כמה תגובות בטופס חינם, סקר ללא הגבלת משתתפים, טופס הרשמה ללא הגבלה, בונה טפסים בעברית'

const heroProof = [
 'ללא מכסת תגובות',
 'תקף גם במסלול החינמי',
 'מסמך אחד, לא חיוב לכל חותם',
 'ייצוא לגיליון',
]

const notMetered = [
 'תגובות לטופס ללא חתימה וללא המשך לתהליך חתימה — בלי תקרה חודשית או שנתית, בכל המסלולים כולל החינמי.',
 'תשובות לסקרים, שאלונים, טופסי פנייה, הרשמות לאירועים וטופסי משוב.',
 'חותמים, מאשרים ונמעני עותק אינם יחידות חיוב נוספות — מסמך נספר פעם אחת. מספר השלבים בתהליך מוגבל: 3 ב-Free, ‏5 ב-Lite, ‏10 ב-Basic ועד 20 ב-Pro וב-Unlimited.',
 'צפייה בטופס, פתיחות ונטישות — אלה נתונים, לא יחידות חיוב.',
 'ייצוא התגובות לגיליון אינו יחידת חיוב. Google Sheets ו-Webhooks זמינים בכל המסלולים, ו-Slack מ-Basic.',
]

const metered = [
 'מסמכים חתומים: 5 בחודש במסלול החינמי, 25 ב-Lite, ‏150 ב-Basic, ‏500 ב-Pro, וללא תקרה ב-Unlimited. בחיוב שנתי בתשלום המכסה היא פי 12 לכל תקופת החיוב.',
 'מסמך שממתין לחתימת גורם נוסף שומר יחידה במכסה כבר בזמן ההמתנה. אם כל החותמים דחו או שפג התוקף בלי שנחתם, היחידה משתחררת; מסמך שכבר נחתם נשאר נספר.',
 'שלבים נוספים אחרי ממלא הטופס: 3 ב-Free, ‏5 ב-Lite, ‏10 ב-Basic ועד 20 ב-Pro וב-Unlimited לפי תקרת השמירה הנוכחית. בשני האחרונים אין תקרת משתתפים נוספת מצד המסלול. כל חותם, מאשר, מאשר קבלה ונמען עותק מוגדר נספר בנפרד, והם פועלים אחד אחרי השני לפי הסדר שקבעתם; ממלא הטופס המקורי אינו נספר בין המשתתפים הנוספים.',
 'העלאת קבצים בטופס: זמינה מ-Lite, בכפוף לגודל הקובץ ולאחסון בסביבת העבודה.',
]

const planRows = [
 { plan: 'Free', responses: 'ללא הגבלה', signatures: '5 בחודש', forms: 'ללא הגבלה' },
 { plan: 'Lite', responses: 'ללא הגבלה', signatures: '25 בחודש', forms: 'ללא הגבלה' },
 { plan: 'Basic', responses: 'ללא הגבלה', signatures: '150 בחודש', forms: 'ללא הגבלה' },
 { plan: 'Pro', responses: 'ללא הגבלה', signatures: '500 בחודש', forms: 'ללא הגבלה' },
 { plan: 'Unlimited', responses: 'ללא הגבלה', signatures: 'ללא תקרה', forms: 'ללא הגבלה' },
]

const honestLimits = [
 'מספר הטפסים אינו מוגבל באף מסלול, כולל החינמי — אפשר להחזיק כמה טפסים פעילים שצריך.',
 'מסמכים חתומים או ממתינים לחתימה כן נמדדים, במכסה משותפת לסביבות העבודה של אותו חשבון מחויב. מספר החותמים על אותו מסמך אינו מגדיל את מספר היחידות.',
 'העלאת קבצים בטופס אינה זמינה במסלול החינמי. טופס שדורש צירוף מסמכים מחייב מסלול בתשלום.',
 'שימוש חריג שפוגע ביציבות השירות כפוף לתנאי השימוש, כמו בכל שירות מתארח. זו אינה מכסה מסחרית אלא הגנה תפעולית.',
 'אין הגבלת תגובות ללא חתימה, אבל אחסון סביבת העבודה מוגבל לפי המסלול: 50 MB ב-Free, ‏500 MB ב-Lite, ‏5 GB ב-Basic ו-20 GB ב-Pro. ב-Unlimited אין מכסת אחסון, אך גודל קובץ בודד מוגבל ל-100 MB.',
]

const useCases = [
 {
  title: 'סקר או שאלון לקהל גדול',
  body: 'סקר עובדים, משוב לקוחות או שאלון קהילתי יכולים לקבל אלפי תשובות בשבוע. במערכות שמתמחרות לפי הגשות, ההצלחה עצמה היא מה שמייקר. כאן היא פשוט ההצלחה.',
 },
 {
  title: 'טופס פנייה קבוע באתר',
  body: 'בטופס "צור קשר" קשה לחזות את הנפח. ב-Formy איסוף פניות ללא חתימה וללא המשך לתהליך חתימה אינו דורש שדרוג בגלל כמות הפניות.',
 },
 {
  title: 'הרשמה לאירוע או לפעילות',
  body: 'הרשמות מגיעות בגלים: מאות בשעות הראשונות אחרי פרסום. טופס שנחסם באמצע גל הרשמה עולה הרבה יותר מהפרש המחיר בין המסלולים.',
 },
]

const workflowSteps = [
 {
  title: 'פותחים חשבון ובוחרים תבנית או טופס ריק',
  description: 'ההרשמה חינמית ולא דורשת כרטיס אשראי. אפשר להתחיל מתבנית קרובה לצורך או לבנות טופס מאפס במחולל הגרירה.',
 },
 {
  title: 'בונים את השדות שאתם באמת צריכים',
  description: 'מוסיפים שדות, מגדירים חובה וולידציה, ומפצלים לשלבים אם הטופס ארוך. מספר השדות והשלבים אינו משפיע על כמות התגובות שהטופס יכול לקבל.',
 },
 {
  title: 'מפרסמים ומשתפים את הקישור',
  description: 'כל טופס מקבל קישור ציבורי, קוד להטמעה באתר וקוד QR. אין צורך להפעיל הגדרה כלשהי כדי לאפשר כמות תגובות גבוהה — זו ברירת המחדל.',
 },
 {
  title: 'עוקבים אחרי התגובות בדשבורד',
  description: 'התשובות נכנסות לטבלה אחת עם סינון וחיפוש, ואפשר לייצא ל-CSV או ל-PDF ולחבר אוטומציות לאימייל, ל-Google Sheets או ל-Webhook.',
 },
]

const templateLinks = [
 { label: 'טופס פנייה ויצירת קשר', to: '/templates/client-inquiry-service-request-form-template', description: 'טופס פנייה כללי לאתר או לדף נחיתה' },
 { label: 'טופס הרשמה לאירוע', to: '/templates/business-event-registration-form-template', description: 'הרשמה לאירוע עם פרטי משתתף' },
 { label: 'תבניות סקרים', to: '/templates/types/survey_templates', description: 'סקרים ושאלוני משוב מוכנים' },
 { label: 'טופס קליטת עובד חדש', to: '/templates/employee-onboarding-form-template', description: 'פרטי עובדים חדשים, הגשה נפרדת לכל עובד' },
]

const relatedLinks = [
 { label: 'חלופה ל-PowerDoc — מודל השליחות', to: '/compare/powerdoc' },
 { label: 'חלופה ל-Adobe Acrobat Sign', to: '/compare/adobe-sign' },
 { label: 'חלופה ל-Google Forms בעברית', to: '/compare/google-forms' },
 { label: 'שליחת מסמך לחתימה מרחוק', to: '/features/send-for-signature' },
 { label: 'טפסים בעברית ו-RTL מלא', to: '/features/hebrew-rtl-forms' },
]

const faqItems = [
 {
  question: 'באמת אין הגבלה על מספר התגובות, גם בחינם?',
  answer: 'כן. מספר הטפסים והתגובות ללא חתימה וללא המשך לתהליך חתימה אינו מוגבל, גם ב-Free. במסלול החינמי יש מכסה של 5 מסמכים חתומים בחודש, עד 3 שלבי חתימה נוספים ו-30 שדות לטופס. העלאת קבצים בטופס זמינה מ-Lite.',
 },
 {
  question: 'מה נחשב "תגובה" ומה נחשב "מסמך חתום"?',
  answer: 'תגובה היא כל הגשה של טופס. הגשה שנחתמה או נשלחה להמשך חתימה שומרת יחידה במכסת המסמכים. טופס שאוסף פרטים בלבד, ללא חתימה וללא המשך לתהליך חתימה, אינו צורך יחידה. מסמך אחד הוא יחידה אחת בלי קשר למספר החותמים, המאשרים ונמעני העותק; מספר השלבים המותר עדיין תלוי במסלול: 3 ב-Free, ‏5 ב-Lite, ‏10 ב-Basic ועד 20 ב-Pro וב-Unlimited.',
 },
 {
  question: 'מה קורה אם אני עובר את מכסת המסמכים החתומים?',
  answer: 'טפסים שאוספים מידע ללא חתימה וללא המשך לתהליך חתימה ממשיכים לקבל תגובות. הגשות עם חתימה או עם המשך לחותם נוסף עשויות להיחסם כשמכסת המסמכים מלאה. כדי להמשיך בהן צריך להמתין לחידוש המכסה או לשדרג למסלול עם מכסה גדולה יותר: 25 מסמכים בחודש ב-Lite, ‏150 ב-Basic, ‏500 ב-Pro, וללא תקרה ב-Unlimited. מסמך ממתין שכבר שומר יחידה אינו מחויב שוב לכל חותם.',
 },
 {
  question: 'איך זה שונה ממערכות שמתמחרות לפי שליחות?',
  answer: 'במודל לפי שליחות, יחידת המדידה עשויה להיות מסמך שנשלח ולא תגובה שהתקבלה. צריך לבדוק אצל כל ספק מה נספר ומתי המכסה מתחדשת. ב-Formy תגובות ללא חתימה וללא המשך לתהליך חתימה אינן נמדדות; מכסת המסמכים החתומים מתחדשת לפי תקופת המסלול.',
 },
 {
  question: 'יש מגבלת קצב על טופס שמקבל הרבה תשובות בבת אחת?',
  answer: 'אין מכסת תגובות מסחרית לטופס ללא חתימה וללא המשך לתהליך חתימה. זו אינה הבטחה לקצב מסוים או לזמינות בלתי מוגבלת: הגנות נגד שימוש לרעה ומגבלות תפעוליות עדיין חלות. לפני אירוע עם עומס חריג כדאי לתאם את הצורך עם התמיכה.',
 },
 {
  question: 'התגובות נשמרות לתמיד?',
  answer: 'אין התחייבות לאחסון לצמיתות. בלי תקופת מחיקה מוגדרת, מנגנון המחיקה האוטומטית אינו מוחק תגובות. עדיין אפשר למחוק אותן ידנית. מומלץ לייצא עותק תקופתי לגיליון או למערכת שאתם עובדים איתה, בעיקר כשצריך לשמור מידע לאורך זמן.',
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
 ogImageAlt: () => `${appName.value} — טפסים ללא הגבלת תגובות בעברית`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
  { name: 'בית', url: '/' },
  { name: 'יכולות', url: '/features' },
  { name: 'טפסים ללא הגבלת תגובות', url: '/features/unlimited-responses' },
 ],
})

useHead({
 script: [
  {
   type: 'application/ld+json',
   key: 'ur-webpage-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${canonicalUrl.value}#webpage`,
    url: canonicalUrl.value,
    name: seoTitle.value,
    description: seoDescription.value,
    headline: 'טפסים ללא הגבלת תגובות בעברית',
    inLanguage: 'he-IL',
    datePublished: '2026-08-14',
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
     { '@type': 'Thing', name: 'מכסת תגובות בטופס מקוון' },
     { '@type': 'Thing', name: 'טפסים ללא הגבלת תגובות' },
     { '@type': 'Thing', name: 'תמחור בוני טפסים' },
    ],
    mainEntity: { '@id': `${canonicalUrl.value}#software` },
   })),
  },
  {
   type: 'application/ld+json',
   key: 'ur-software-jsonld',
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
    featureList: notMetered,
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
   key: 'ur-template-itemlist-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    '@id': `${canonicalUrl.value}#response-templates`,
    name: 'תבניות טפסים שמקבלות נפח תגובות גבוה',
    itemListOrder: 'https://schema.org/ItemListUnordered',
    numberOfItems: templateLinks.length,
    itemListElement: templateLinks.map((template, index) => ({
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
   key: 'ur-howto-jsonld',
   innerHTML: computed(() => JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    '@id': `${canonicalUrl.value}#howto`,
    name: `איך מקימים ב-${appName.value} טופס שאוסף תגובות בלי מכסה`,
    description: 'ארבעה שלבים מפתיחת חשבון ועד קבלת התגובה הראשונה — בלי להפעיל הגדרה מיוחדת, כי היעדר מכסת תגובות הוא ברירת המחדל.',
    inLanguage: 'he-IL',
    totalTime: 'PT5M',
    tool: [{ '@type': 'HowToTool', name: appName.value }],
    step: workflowSteps.map((step, index) => ({
     '@type': 'HowToStep',
     position: index + 1,
     name: step.title,
     text: step.description,
     url: `${canonicalUrl.value}#howto-step-${index + 1}`,
    })),
   })),
  },
  {
   type: 'application/ld+json',
   key: 'ur-faq-jsonld',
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
