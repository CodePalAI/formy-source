<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="asc-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">הגנה מספאם וקפצ&apos;ה</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · הגנה מספאם בטפסים
 </p>
 <h1
 id="asc-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 הגנה מספאם בטפסים בעברית: אימות "אני לא רובוט" לפני כל שליחה
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 מפעילים בטופס את "הגנה מפני בוטים", והמשיב מסמן לפני השליחה שהוא לא רובוט. Formy בודקת את האימות בשרת בכל הגשה, ומה שלא עבר <span class="font-semibold">לא נשמר, לא מגיע לתיבת המייל ולא מפעיל אינטגרציה.</span>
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
 :to="{ name: 'templates', state: { ref: 'features_anti_spam_captcha' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 לתבניות הטפסים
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
 height="961"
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

 <!-- Overview / value -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="asc-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה הגנה מספאם בטפסים</p>
 <h2 id="asc-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס ציבורי מושך בוטים. ההגנה עוצרת אותם לפני שההגשה נשמרת
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס שמתפרסם באתר או בקמפיין מגיע מהר גם לסורקים אוטומטיים, שממלאים ושולחים אותו. כשההגנה פעילה, כל הגשה צריכה אימות תקף מ-Google, ו-Formy בודקת אותו בשרת <em>לפני</em> שהיא שומרת את התגובה, שולחת מייל או מפעילה אינטגרציה.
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

 <!-- Threats -->
 <section
 id="threats"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="asc-threats-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">סוגי איומים</p>
 <h2 id="asc-threats-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה בעצם נכנס לטופס כשאין הגנה?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כל סוג של הגשה לא רצויה נעצר בכלי אחר. אימות "אני לא רובוט" עוצר בוטים, וסיסמה, תאריך סגירה ומספר תגובות מרבי קובעים מי יכול לענות ועד מתי.
 איך מגדירים את שלושתם, ומה כל אחד מהם לא עוצר:
 <NuxtLink to="/features/form-access-controls" class="font-semibold text-brand-700 underline underline-offset-4">סיסמה, תאריך סגירה ומגבלת תגובות לטופס</NuxtLink>.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="threat in threats"
 :key="threat.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ threat.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ threat.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Protection layers -->
 <section
 id="layers"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="asc-layers-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">כלי ההגנה</p>
 <h2 id="asc-layers-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה כלים בהגדרות הטופס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 האימות עוצר בוטים. שלושת האחרים קובעים מי יכול לענות ועד מתי. כולם בהגדרות "אבטחה וגישה" של הטופס, בכל המסלולים.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-2">
 <article
 v-for="layer in protectionLayers"
 :key="layer.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-center gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', layer.accentClass]" aria-hidden="true">
 <UIcon :name="layer.icon" class="h-5 w-5" />
 </span>
 <h3 class="text-lg font-bold text-ink-950">{{ layer.title }}</h3>
 </div>
 <p class="mt-3 text-sm leading-6 text-ink-600">{{ layer.description }}</p>
 <dl class="mt-5 grid gap-3 sm:grid-cols-2 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מה זה עוצר</dt>
 <dd class="mt-1 text-ink-600">{{ layer.blocks }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מה המשיב רואה</dt>
 <dd class="mt-1 text-ink-600">{{ layer.ux }}</dd>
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
 aria-labelledby="asc-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות ההגנה ב-Formy</p>
 <h2 id="asc-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה ההגנה עושה בטופס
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
 aria-labelledby="asc-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="asc-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהפעלת ההגנה ועד הגשת בדיקה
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
 aria-labelledby="asc-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">שימושים</p>
 <h2 id="asc-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איזה כלי מתאים לאיזה טופס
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
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="asc-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="asc-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתחילים מתבנית, ומוסיפים את ההגנה בעורך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופסי יצירת קשר, לידים מקמפיינים והרשמה לניוזלטר הם הטפסים שבוטים מוצאים הכי מהר. רוב התבניות לא כוללות הגנה מפני בוטים כברירת מחדל, ומוסיפים אותה בעורך לפני הפרסום. בטופס יצירת הקשר הקצר היא כבר מופעלת.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in protectedTemplates"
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

 <!-- Gallery templates whose form already has bot protection on (SEO + GEO plan item #10) -->
 <CapabilityTemplates
 capability="bot-protection"
 :exclude="protectedTemplates.map((item) => String(item.to).replace(/^\/templates\//, ''))"
 />

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="asc-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="asc-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="asc-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="asc-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על הגנה מספאם וקפצ&apos;ה בטפסים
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="asc-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="asc-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להגן על הטופס הבא שלכם?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בונים טופס ומפעילים בו הגנה מפני בוטים. בלי מפתחות ובלי שורת קוד.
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
 :to="{ name: 'pricing', state: { ref: 'features_anti_spam_captcha_final' } }"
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

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/anti-spam-captcha` : '/features/anti-spam-captcha'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/anti-spam-captcha']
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
 return { to: { name: 'forms-create', query: { ref: 'features_anti_spam_captcha' } }, label: 'יצירת טופס מוגן מספאם' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_anti_spam_captcha' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_anti_spam_captcha' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_anti_spam_captcha_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_anti_spam_captcha_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-05-24'

const seoTitle = computed(() => `הגנה מספאם וקפצ'ה לטפסים בעברית | ${appName.value}`)
const seoDescription = computed(() => `הגנה מספאם בטפסים של ${appName.value}: אימות Google reCAPTCHA לפני השליחה, בדיקה בשרת בכל הגשה, סיסמה ותאריך סגירה. בכל המסלולים, בלי מפתחות ובלי קוד.`)
const seoKeywords = 'הגנה מספאם, קפצ\'ה לטפסים, captcha בעברית, recaptcha, אני לא רובוט, חסימת בוטים בטפסים, ספאם בטופס יצירת קשר, לידים מזויפים, חסימת ספאם בלידים, אבטחת טפסים, אנטי ספאם בטפסים, סיסמה לטופס, הגבלת מספר תגובות, נגישות captcha, ספאם בלידים, סינון פניות מזויפות, Formy אנטי ספאם'

const heroProof = [
 'תיבת "אני לא רובוט" של Google reCAPTCHA',
 'בדיקה בשרת בכל הגשה',
 'בכל המסלולים, כולל Free',
 'הגשה שנחסמה לא נשמרת ולא שולחת מייל',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'threats', label: 'סוגי איומים' },
 { id: 'layers', label: 'כלי ההגנה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'הגשה בלי אימות לא נשמרת',
 description: 'Formy בודקת בשרת את האימות של כל הגשה. הגשה בלי אימות תקף נדחית ולא נכנסת לטבלת התגובות, גם אם שלחו אותה ישירות לשרת.',
 },
 {
 icon: 'i-lucide-mail-x',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'בלי התראות על בוטים',
 description: 'מייל ההתראה נשלח רק על הגשה שנשמרה, כך שבוט שנעצר לא מגיע לתיבת המייל שלכם.',
 },
 {
 icon: 'i-lucide-list-checks',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'האינטגרציות מקבלות רק מה שעבר',
 description: 'Google Sheets, Webhook וכל אינטגרציה אחרת מקבלים רק הגשות שעברו את האימות ונשמרו.',
 },
 {
 icon: 'i-lucide-bot',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'סימון אחד למשיב',
 description: 'המשיב מסמן "אני לא רובוט" בסוף הטופס. לפעמים Google מבקשת גם לזהות תמונות לפני שהאימות עובר.',
 },
 {
 icon: 'i-lucide-lock',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'בלי מפתחות ובלי קוד',
 description: 'Formy מחברת את reCAPTCHA בעצמה. מפעילים את ההגנה בעורך, וגם טופס שכבר מוטמע באתר מקבל אותה.',
 },
 {
 icon: 'i-lucide-gauge',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'בכל המסלולים, כולל Free',
 description: 'ההגנה מפני בוטים, סיסמה לטופס, תאריך סגירה ומספר תגובות מרבי זמינים בכל המסלולים.',
 },
]

const threats = [
 {
 title: 'בוטים שממלאים טפסים',
 description: 'סקריפטים שמוצאים טופס באתר, ממלאים את השדות ושולחים שוב ושוב. אימות "אני לא רובוט" לפני השליחה עוצר אותם.',
 },
 {
 title: 'הצפה של הגשות',
 description: 'הרבה הגשות בזמן קצר, שממלאות את טבלת התגובות ואת תיבת המייל. האימות נבדק בכל הגשה, ובטופס הרשמה אפשר גם להגביל את מספר התגובות.',
 },
 {
 title: 'קישורים ופרסומות בשדות טקסט',
 description: 'הגשות כאלה נשלחות בדרך כלל אוטומטית, ובשבילן יש את האימות. Formy לא מסננת את תוכן התשובות, כך שמה שעבר את האימות נשמר כרגיל.',
 },
 {
 title: 'קישור פנימי שהגיע רחוק מדי',
 description: 'טופס לעובדים או ללקוחות קבועים שהקישור אליו הופץ הלאה. לטופס כזה מתאימה סיסמה: בלעדיה לא רואים את השדות.',
 },
]

const protectionLayers = [
 {
 icon: 'i-lucide-bot',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'אימות "אני לא רובוט"',
 description: 'תיבת הסימון של Google reCAPTCHA בסוף הטופס. Formy בודקת בשרת את האימות של כל הגשה, ודוחה הגשה בלי אימות תקף.',
 blocks: 'בוטים שממלאים ושולחים טפסים אוטומטית.',
 ux: 'סימון אחד לפני השליחה. לפעמים גם זיהוי תמונות.',
 },
 {
 icon: 'i-lucide-lock',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'סיסמה לטופס',
 description: 'הטופס נפתח רק אחרי שמקלידים את הסיסמה שקבעתם. מתאים לטפסים פנימיים ולקהל סגור.',
 blocks: 'כל מי שהגיע לקישור בלי הסיסמה.',
 ux: 'שדה סיסמה לפני הטופס.',
 },
 {
 icon: 'i-lucide-gauge',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מספר תגובות מרבי',
 description: 'אחרי מספר התגובות שקבעתם הטופס מפסיק לקבל תגובות ומציג הודעה, שאפשר לנסח בעצמכם.',
 blocks: 'הרשמות אחרי שהמקומות נגמרו, והצפה של טופס עם מכסה.',
 ux: 'הודעה במקום הטופס.',
 },
 {
 icon: 'i-lucide-timer',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'תאריך סגירה',
 description: 'מהמועד שקבעתם הטופס סגור ומציג הודעת סגירה, שאפשר לנסח בעצמכם.',
 blocks: 'הגשות שמגיעות אחרי שהקמפיין או ההרשמה הסתיימו.',
 ux: 'הודעת סגירה במקום הטופס.',
 },
]

const capabilities = [
 {
 title: 'הפעלה מתוך העורך',
 description: 'מוסיפים את "הגנה מפני בוטים" מרשימת הבלוקים, או מפעילים אותה בהגדרות "אבטחה וגישה". אין חשבון לפתוח אצל Google ואין מפתחות להדביק.',
 bullets: [
 'ההגנה תמיד בסוף הטופס, אחרי השאלה האחרונה',
 'אחת לכל טופס',
 'בכל המסלולים, כולל Free',
 ],
 },
 {
 title: 'בדיקה בשרת בכל שליחה',
 description: 'Formy בודקת מול Google את האימות של כל הגשה לפני שהיא שומרת אותה. כך גם כשמנסים לשלוח ישירות לשרת, בלי לעבור בטופס.',
 bullets: [
 'הגשה בלי אימות תקף לא נשמרת',
 'הגשה שנדחתה לא שולחת מייל ולא מפעילה אינטגרציה',
 'אותה בדיקה בקישור הציבורי ובטופס המוטמע',
 ],
 },
 {
 title: 'הודעות בעברית למשיב',
 description: 'תיבת האימות מוצגת בשפת הטופס. כשמשהו משתבש, המשיב רואה הודעה בעברית עם מה שצריך לעשות.',
 bullets: [
 'תזכורת לסמן לפני השליחה',
 'הודעה כשתוקף האימות פג',
 'כפתור "נסו שוב" כשהאימות לא נטען',
 ],
 },
]

const workflowSteps = [
 {
 title: 'פותחים את הטופס בעורך',
 description: 'טופס חדש או קיים. אפשר גם להתחיל מתבנית של טופס יצירת קשר, לידים או הרשמה.',
 },
 {
 title: 'מוסיפים "הגנה מפני בוטים"',
 description: 'מרשימת הבלוקים, או בהגדרות "אבטחה וגישה". ההגנה נכנסת לסוף הטופס.',
 },
 {
 title: 'מפרסמים כרגיל',
 description: 'הקישור, קוד ההטמעה וקוד ה-QR לא משתנים. ההגנה פועלת בכל מקום שבו הטופס מוצג.',
 },
 {
 title: 'שולחים הגשת בדיקה',
 description: 'ממלאים את הטופס מהקישור הציבורי, מסמנים "אני לא רובוט" ובודקים שההגשה הגיעה לטבלת התגובות.',
 },
]

const useCases = [
 {
 label: 'טופס יצירת קשר באתר',
 description: 'הטופס שבוטים מוצאים הכי מהר. כאן כדאי להפעיל את האימות.',
 },
 {
 label: 'טפסי לידים מקמפיינים',
 description: 'כל הגשה מזויפת נספרת כליד. אימות לפני השליחה עוצר את ההגשות האוטומטיות, במחיר של סימון אחד למשיב.',
 },
 {
 label: 'הרשמה לניוזלטר',
 description: 'בוטים שמזינים כתובות של אחרים פוגעים ברשימת התפוצה. האימות עוצר הרשמות אוטומטיות.',
 },
 {
 label: 'הרשמה לאירוע עם מקומות מוגבלים',
 description: 'אימות לפני השליחה, ומספר תגובות מרבי שסוגר את הטופס כשהמקומות נגמרים.',
 },
 {
 label: 'טופס פנימי לעובדים',
 description: 'סיסמה לטופס מתאימה כאן יותר מאימות: מי שאין לו את הסיסמה לא רואה את השדות.',
 },
 {
 label: 'קמפיין עם תאריך סיום',
 description: 'תאריך סגירה מפסיק לקבל הגשות במועד שקבעתם ומציג הודעה במקום הטופס.',
 },
]

const protectedTemplates = [
 {
 label: 'טופס יצירת קשר',
 description: 'טופס "צור קשר" קצר בעברית, שההגנה מפני בוטים כבר מופעלת בו. Formy בודקת את האימות בשרת.',
 to: '/templates/simple-contact-form-template',
 },
 {
 label: 'טופס יצירת ליד',
 description: 'טופס לידים לעמודי נחיתה. פרמטרי UTM שבקישור נשמרים עם התגובה.',
 to: '/templates/sales-lead-capture-form-template',
 },
 {
 label: 'טופס הרשמה לניוזלטר',
 description: 'איסוף מינויים לדיוור. כדאי להפעיל בו אימות לפני השליחה.',
 to: '/templates/newsletter-subscription-and-updates-preferences-template',
 },
 {
 label: 'תבניות טפסי יצירת קשר',
 description: 'כל תבניות יצירת הקשר ב-Formy. ברובן מוסיפים את ההגנה בעורך.',
 to: '/templates/types/contact_forms',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'טפסים בעברית מלאה ו-RTL',
 description: 'איך Formy מותאמת לעברית ולכתיבה מימין לשמאל, כולל הודעות השגיאה בטופס.',
 to: '/features/hebrew-rtl-forms',
 },
 {
 label: 'מדיניות הפרטיות של Formy',
 description: 'מה Formy שומרת בכל הגשה, ואילו שירותים חיצוניים מקבלים מידע, כולל Google reCAPTCHA.',
 to: '/privacy-policy',
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'איך מטמיעים טופס Formy באתר. ההגנה מפני בוטים עובדת גם בטופס המוטמע.',
 to: '/features/embed-forms',
 },
 {
 label: 'פרטיות בטפסים',
 description: 'הסכמה בטופס, מחיקת תגובות והרשאות צוות לנתונים.',
 to: '/features/privacy-compliance',
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'מוסיפים לטופס שדה חתימה, ואפשר להוריד PDF של כל תגובה.',
 to: '/features/digital-signature',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'הגשות שעברו את האימות נשלחות ל-Google Sheets, ל-Webhook או ל-Slack (מ-Basic).',
 to: { name: 'integrations' },
 },
]

const faqItems = [
 {
 question: 'איך Formy עוצרת הגשות של בוטים?',
 answer: 'מפעילים בטופס את "הגנה מפני בוטים". לפני השליחה המשיב מסמן "אני לא רובוט" בתיבה של Google reCAPTCHA, ו-Formy בודקת בשרת את האימות של כל הגשה. הגשה בלי אימות תקף לא נשמרת, לא שולחת מייל ולא מפעילה אינטגרציה.',
 },
 {
 question: 'ההגנה פעילה בכל טופס כברירת מחדל?',
 answer: 'לא. בטופס חדש היא כבויה, ומפעילים אותה בטפסים שצריכים אותה. טופס פנימי או טופס לקהל מוכר יכול להישאר בלי השלב הנוסף.',
 },
 {
 question: 'מה המשיב רואה?',
 answer: 'תיבת סימון בסוף הטופס, בשפת הטופס. לפעמים Google מבקשת גם לזהות תמונות לפני שהאימות עובר. אם המשיב לא סימן, אם תוקף האימות פג או אם הוא לא נטען, מופיעה הודעה בעברית עם מה לעשות.',
 },
 {
 question: 'צריך לפתוח חשבון ב-Google או להדביק מפתחות?',
 answer: 'לא. Formy מחברת את reCAPTCHA בעצמה. אתם רק מפעילים את ההגנה בטופס.',
 },
 {
 question: 'אפשר לבחור hCaptcha או reCAPTCHA v3 בלתי נראה?',
 answer: 'לא. ב-Formy ההגנה עובדת עם Google reCAPTCHA, בתיבת הסימון "אני לא רובוט".',
 },
 {
 question: 'מה קורה כשמשיב לא עובר את האימות?',
 answer: 'הטופס לא נשלח. המשיב רואה הודעה ויכול לסמן שוב. הגשה שנדחתה לא נשמרת ב-Formy, ולכן אין רשימה של הגשות חסומות לבדוק או לשחזר.',
 },
 {
 question: 'ההגנה עובדת גם בטופס מוטמע באתר?',
 answer: 'כן. הבדיקה רצה בשרת של Formy, ולכן היא זהה בקישור הציבורי ובטופס שמוטמע באתר שלכם, ב-WordPress, ב-Wix או בכל אתר אחר.',
 },
 {
 question: 'ההגנה פוגעת בנגישות?',
 answer: 'יכולה. בתיבה של Google יש גם אתגר שמע, אבל רכיב ה-CAPTCHA עוד לא נבדק אצלנו ידנית עם קוראי מסך, כפי שכתוב בהצהרת הנגישות. אם בין המשיבים יש משתמשים בטכנולוגיות מסייעות, בדקו את הטופס לפני הפרסום. בטופס פנימי אפשר להשתמש בסיסמה במקום באימות.',
 },
 {
 question: 'מה Google מקבלת כשההגנה פעילה?',
 answer: 'הדפדפן של המשיב טוען את רכיב האימות מ-Google, ו-Google מקבלת את כתובת ה-IP שלו ופועלת לפי מדיניות הפרטיות שלה. כדאי לציין זאת במדיניות הפרטיות שלכם.',
 },
 {
 question: 'אפשר לעקוף את האימות?',
 answer: 'אף אימות לא עוצר הכול. יש שירותים שבהם אנשים פותרים אימותים בתשלום. לכן כדאי לשלב: אימות בטופס ציבורי, סיסמה בטופס פנימי, ותאריך סגירה או מספר תגובות מרבי כשלטופס יש סוף ברור.',
 },
 {
 question: 'יש מסלול חינמי להגנה מספאם בטפסים?',
 answer: 'כן. ההגנה מפני בוטים זמינה בכל המסלולים, כולל Free, וכך גם סיסמה לטופס, תאריך סגירה ומספר תגובות מרבי.',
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
 ogImageAlt: () => `${appName.value}: הגנה מספאם בטפסים בעברית עם Google reCAPTCHA`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'הגנה מספאם וקפצ\'ה', url: '/features/anti-spam-captcha' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'asc-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'הגנה מספאם בטפסים בעברית עם Google reCAPTCHA',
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
 { '@type': 'Thing', name: 'הגנה מספאם בטפסים' },
 { '@type': 'Thing', name: 'CAPTCHA' },
 { '@type': 'Thing', name: 'reCAPTCHA' },
 ],
 mentions: protectedTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'asc-software-jsonld',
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
 key: 'asc-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'הגנה מספאם וקפצ\'ה לטפסים מקוונים בעברית',
 name: `${appName.value} — הגנה מספאם בטפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Form Security & Anti-Spam',
 serviceOutput: [
 'אימות "אני לא רובוט" לפני שליחת הטופס',
 'בדיקת האימות בשרת בכל הגשה',
 'דחיית הגשות בלי אימות תקף',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'כלי הגנה וגישה בטופס',
 itemListElement: protectionLayers.map((layer) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: layer.title,
 description: layer.description,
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
 key: 'asc-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך להפעיל הגנה מספאם וקפצ'ה על טופס בעברית עם ${appName.value}`,
 description: 'ארבעה שלבים להפעלת הגנה מפני בוטים בטופס ב-Formy: פותחים את הטופס, מוסיפים את ההגנה, מפרסמים ושולחים הגשת בדיקה.',
 inLanguage: 'he-IL',
 totalTime: 'PT5M',
 tool: [
 { '@type': 'HowToTool', name: appName.value },
 { '@type': 'HowToTool', name: 'Google reCAPTCHA' },
 ],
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
 key: 'asc-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#layers-list`,
 name: 'כלי הגנה וגישה בטופס ב-Formy',
 itemListOrder: 'https://schema.org/ItemListOrdered',
 numberOfItems: protectionLayers.length,
 itemListElement: protectionLayers.map((layer, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: layer.title,
 description: layer.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'asc-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#protected-templates`,
 name: 'תבניות לטפסים שכדאי להגן עליהם',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: protectedTemplates.length,
 itemListElement: protectedTemplates.map((template, index) => ({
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
 key: 'asc-faq-jsonld',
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
