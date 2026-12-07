<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">עבודת צוות והרשאות</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · סביבות עבודה ותפקידים
 </p>
 <h1
 id="tc-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 עבודת צוות בטפסים: סביבת עבודה משותפת עם שלושה תפקידים
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 בסביבת עבודה ב-Formy הטפסים והתגובות משותפים לכל הצוות. כל חבר מקבל אחד משלושה תפקידים: מנהל, חבר או קריאה בלבד, והתפקיד קובע מה מותר לו לשנות. הזמנת חברי צוות במייל זמינה מ-Basic, וסביבות עבודה נוספות מ-Pro.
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
 :to="{ name: 'pricing', state: { ref: 'features_team_collaboration' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 מסלולים לצוותים
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="עיקרי היכולת">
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
 height="628"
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
 aria-labelledby="tc-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה סביבת עבודה משותפת</p>
 <h2 id="tc-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כל הטפסים והתגובות של הצוות במקום אחד, עם גישה לפי תפקיד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשכמה אנשים עובדים על אותם טפסים, כל אחד צריך להיכנס עם חשבון משלו ולא עם סיסמה משותפת. בסביבת עבודה ב-Formy כל חבר רואה את הטפסים והתגובות של הסביבה, והתפקיד שלו קובע אם הוא יכול לערוך, לנהל חברים או רק לצפות.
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

 <!-- Roles -->
 <section
 id="roles"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-roles-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">תפקידים והרשאות</p>
 <h2 id="tc-roles-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שלושה תפקידים: מנהל, חבר וקריאה בלבד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אלה התפקידים שמופיעים בהגדרות סביבת העבודה. מנהל בוחר תפקיד לכל חבר כשהוא מזמין אותו, ויכול לשנות אותו בכל שלב.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 בתוך סביבה, כל החברים רואים את כל הטפסים והתגובות שלה. התפקיד קובע מה מותר לשנות, לא מה רואים. כדי שטפסים מסוימים לא יהיו גלויים לכל הצוות, שמים אותם בסביבה נפרדת.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4">
 <div
 v-for="role in roleProfiles"
 :key="role.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="flex items-center gap-2 text-base font-bold text-ink-950">
 <span :class="['inline-flex h-7 w-7 items-center justify-center rounded-md', role.accentClass]" aria-hidden="true">
 <UIcon :name="role.icon" class="h-4 w-4" />
 </span>
 {{ role.title }}
 </dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ role.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Permissions matrix -->
 <section
 id="permissions"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-permissions-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מי יכול לעשות מה</p>
 <h2 id="tc-permissions-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ההרשאות של כל תפקיד, פעולה אחר פעולה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ההרשאות נבדקות בשרת בכל בקשה, כולל בקשות API, ולא רק במסך. חבר בתפקיד קריאה בלבד לא יכול לשנות טופס או תגובה גם אם ינסה לעקוף את הממשק.
 </p>
 </div>
 <div
 class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm"
 tabindex="0"
 role="region"
 aria-labelledby="tc-permissions-heading"
 >
 <table class="min-w-full text-start [&_th]:text-start text-sm">
 <caption class="sr-only">הרשאות לפי תפקיד בסביבת עבודה ב-Formy: מנהל, חבר וקריאה בלבד</caption>
 <thead class="bg-ink-50 text-ink-700">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold">פעולה</th>
 <th
 v-for="role in permissionColumns"
 :key="role.key"
 scope="col"
 class="px-4 py-3 font-bold"
 >
 {{ role.label }}
 </th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr
 v-for="row in permissionRows"
 :key="row.action"
 >
 <th scope="row" class="bg-ink-50/50 px-4 py-3 font-semibold text-ink-900">{{ row.action }}</th>
 <td
 v-for="role in permissionColumns"
 :key="role.key"
 class="px-4 py-3 leading-6"
 >
 <span
 v-if="row[role.key]"
 class="inline-flex items-center gap-1.5 font-semibold text-ink-900"
 >
 <UIcon name="i-lucide-check" class="h-4 w-4 text-brand-600" aria-hidden="true" />
 כן
 </span>
 <span
 v-else
 class="text-ink-500"
 >לא</span>
 </td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">הזמנת חברי צוות</p>
 <h2 id="tc-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איך מצרפים חברים לסביבת העבודה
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

 <!-- Workspaces deep dive -->
 <section
 id="workspaces"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-workspaces-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סביבות עבודה</p>
 <h2 id="tc-workspaces-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 סביבה נפרדת לכל לקוח, מותג או מחלקה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לכל סביבת עבודה יש טפסים, תגובות, חברים והגדרות משלה, ומי שהוזמן לסביבה אחת לא רואה את הטפסים של סביבה אחרת. ב-Free, ב-Lite וב-Basic יש סביבת עבודה אחת. ב-Pro ומעלה פותחים כמה סביבות שצריך ועוברים ביניהן מתפריט הסביבות.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="workspace in workspaceUseCases"
 :key="workspace.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ workspace.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ workspace.description }}</p>
 </li>
 </ul>
 <p class="mt-6 max-w-3xl text-sm leading-6 text-ink-500">
 כל חבר שמצטרף, גם בתפקיד קריאה בלבד, נספר במספר החברים של המסלול. מעבר לחברים הכלולים מתווסף חיוב לפי המחירון.
 </p>
 </div>
 </section>

 <!-- Organizing the workspace's forms: folders, duplicate, move, trash -->
 <section
 id="organize"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-organize-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סדר בטפסים של הסביבה</p>
 <h2 id="tc-organize-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תיקיות, שכפול, העברה בין סביבות ואשפה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשכמה אנשים עובדים באותה סביבה, הטפסים מצטברים מהר. אלה הכלים לסדר אותם, והם זמינים בכל המסלולים. מי שבתפקיד קריאה בלבד רואה את הסידור, אבל לא משכפל, לא מעביר ולא מוחק טפסים.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2">
 <li
 v-for="item in organizeTools"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Security & privacy -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="tc-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="tc-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה שומר על התגובות של הצוות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשטפסים אוספים מספרי זהות, מידע רפואי או מסמכים, כדאי שכמה שפחות אנשים יוכלו לשנות אותם, ושמי שלא צריך לא יראה אותם בכלל. זה מה ש-Formy עושה, וזה מה שאין בה כיום.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="item in securityPoints"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="tc-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="tc-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="tc-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="tc-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על עבודת צוות והרשאות ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="tc-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="tc-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להעביר את ניהול הטפסים של הצוות ל-Formy?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם ומקימים סביבת עבודה ראשונה. הזמנת חברי צוות זמינה מ-Basic, עם 3 חברים כלולים, אך לא בתקופת הניסיון; Pro כולל 10 ומאפשר סביבות עבודה מרובות.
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
 :to="{ name: 'pricing', state: { ref: 'features_team_collaboration_final' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
 >
 מסלולי צוות ומחירים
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/team-collaboration` : '/features/team-collaboration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/team-collaboration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_team_collaboration' } }, label: 'יצירת טופס חדש' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_team_collaboration' } }, label: 'כניסה לסביבת הצוות' }
 }
 return { to: { name: 'register', query: { ref: 'features_team_collaboration' } }, label: 'יצירת טופס בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_team_collaboration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_team_collaboration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `ניהול צוות בטפסים בעברית | סביבות עבודה והרשאות | ${appName.value}`)
const seoDescription = computed(() => `סביבת עבודה משותפת לטפסים ולתגובות, עם שלושה תפקידים: מנהל, חבר וקריאה בלבד. הזמנת חברי צוות במייל מ-Basic, וסביבות עבודה נוספות מ-Pro.`)
const seoKeywords = 'עבודת צוות בטפסים, הרשאות בטפסים, סביבות עבודה, workspaces בעברית, ניהול הרשאות לצוות, שיתוף טפסים בצוות, מערכת ניהול טפסים לעסק, ניהול תגובות לצוות, הזמנת חברי צוות, הרשאות לפי תפקיד, הרשאת קריאה בלבד, ניהול לקוחות בסוכנות, ניהול כמה מותגים, Formy לעסק, Formy לסוכנות'

const heroProof = [
 'מנהל, חבר וקריאה בלבד',
 'הזמנה במייל מ-Basic, לא בתקופת ניסיון',
 'סביבות עבודה נוספות מ-Pro',
 'הרשאות שנבדקות בשרת',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'roles', label: 'תפקידים' },
 { id: 'permissions', label: 'מי יכול מה' },
 { id: 'workflow', label: 'הזמנת חברים' },
 { id: 'workspaces', label: 'סביבות עבודה' },
 { id: 'organize', label: 'תיקיות ואשפה' },
 { id: 'security', label: 'אבטחה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-users',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'טפסים ותגובות במקום אחד',
 description: 'כל הטפסים של הסביבה והתגובות שלהם זמינים לכל חברי הסביבה, וכל אחד נכנס עם החשבון שלו. לא צריך לשתף קבצים או סיסמאות.',
 },
 {
 icon: 'i-lucide-user-cog',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'שלושה תפקידים ברורים',
 description: 'מנהל, חבר או קריאה בלבד. התפקיד קובע מה מותר לשנות, ומנהל יכול להחליף אותו בכל שלב.',
 },
 {
 icon: 'i-lucide-mail',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'הזמנה במייל',
 description: 'מנהל מזמין חבר לפי כתובת מייל ובוחר לו תפקיד. הזמנת חברי צוות זמינה מ-Basic ואינה פעילה בתקופת הניסיון. מי שעוד אין לו חשבון מקבל קישור הצטרפות שתקף 7 ימים.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'הרשאות שנבדקות בשרת',
 description: 'כל בקשה נבדקת בשרת מול התפקיד, לא רק במסך. חבר בתפקיד קריאה בלבד לא יכול לשנות טופס או תגובה גם דרך ה-API.',
 },
 {
 icon: 'i-lucide-layers',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'סביבות נפרדות מ-Pro',
 description: 'סביבה לכל לקוח, מותג או מחלקה, עם טפסים, תגובות וחברים משלה. ב-Free, ב-Lite וב-Basic יש סביבה אחת.',
 },
 {
 icon: 'i-lucide-user-minus',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'הסרה שנכנסת לתוקף מיד',
 description: 'מסירים חבר שעזב, והגישה שלו לטפסים ולתגובות של הסביבה נחסמת מיד. הטפסים והתגובות נשארים בסביבה.',
 },
]

const roleProfiles = [
 {
 icon: 'i-lucide-user-cog',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'מנהל',
 description: 'כל מה שחבר יכול לעשות, ובנוסף: מזמין חברים (מ-Basic), משנה תפקידים ומסיר חברים, מנהל את הגדרות הסביבה, כמו שרת מייל מותאם מ-Pro והחיבור לחשבונית ירוקה (Morning) מ-Basic, ומוחק את הסביבה. כל עוד יש בסביבה חברים נוספים, נשאר בה לפחות מנהל אחד.',
 },
 {
 icon: 'i-lucide-pencil',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'חבר',
 description: 'יוצר, עורך ומוחק טפסים, צופה בתגובות, עורך ומוחק אותן ומייצא אותן, ומחבר אינטגרציות לטפסים. ניהול החברים והגדרות כמו שרת מייל מותאם (מ-Pro) שמורים למנהל.',
 },
 {
 icon: 'i-lucide-eye',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'קריאה בלבד',
 description: 'צופה בכל הטפסים והתגובות של הסביבה ויכול לייצא אותן, בלי לשנות דבר. מתאים למי שצריך לראות נתונים ולא לעבוד עליהם, כמו רואה חשבון או איש קשר אצל לקוח. הזמנת חברי צוות זמינה מ-Basic.',
 },
]

const permissionColumns = [
 { key: 'admin', label: 'מנהל' },
 { key: 'member', label: 'חבר' },
 { key: 'readonly', label: 'קריאה בלבד' },
]

const permissionRows = [
 { action: 'צפייה בטפסים ובתגובות של הסביבה', admin: true, member: true, readonly: true },
 { action: 'ייצוא תגובות', admin: true, member: true, readonly: true },
 { action: 'יצירה, עריכה ומחיקה של טפסים', admin: true, member: true, readonly: false },
 { action: 'שכפול טופס, העברה לתיקייה או לסביבה אחרת ושחזור מהאשפה', admin: true, member: true, readonly: false },
 { action: 'עריכה ומחיקה של תגובות', admin: true, member: true, readonly: false },
 { action: 'חיבור אינטגרציות לטופס', admin: true, member: true, readonly: false },
 { action: 'שינוי השם והסמל של הסביבה', admin: true, member: true, readonly: false },
 { action: 'הזמנה והסרה של חברים ושינוי תפקידים', admin: true, member: false, readonly: false },
 { action: 'שרת מייל, קוד מותאם אישית וחיבור Morning', admin: true, member: false, readonly: false },
 { action: 'מחיקת הסביבה', admin: true, member: false, readonly: false },
]

const workflowSteps = [
 {
 title: 'פותחים את לשונית החברים',
 description: 'בהגדרות סביבת העבודה עוברים ללשונית חברים. רק מנהל יכול להזמין משם, והזמנת חברי צוות זמינה מ-Basic, אך לא בתקופת הניסיון.',
 },
 {
 title: 'מזינים מייל ובוחרים תפקיד',
 description: 'מזינים כתובת מייל ובוחרים מנהל, חבר או קריאה בלבד. אם לכתובת יש חשבון Formy מאומת, החבר מצטרף מיד והסביבה מופיעה אצלו ברשימת הסביבות.',
 },
 {
 title: 'מי שאין לו חשבון מקבל הזמנה',
 description: 'אחרת נשלח מייל הזמנה עם קישור שתקף 7 ימים. אחרי הרשמה דרך הקישור, עם אותה כתובת מייל, החבר מצורף לסביבה בתפקיד שנבחר. אפשר לשלוח את ההזמנה שוב, וזה מחדש את הקישור, או לבטל אותה.',
 },
 {
 title: 'משנים תפקיד או מסירים חבר',
 description: 'מנהל יכול לשנות תפקיד בכל שלב. הסרת חבר חוסמת מיד את הגישה שלו לסביבה, והטפסים והתגובות נשארים בה. את המנהל האחרון אי אפשר להסיר או להוריד בתפקיד כל עוד יש בסביבה חברים נוספים.',
 },
]

const workspaceUseCases = [
 {
 title: 'סוכנות שמנהלת לקוחות',
 description: 'סביבה לכל לקוח. את איש הקשר אצל הלקוח מזמינים בתפקיד קריאה בלבד, והוא רואה רק את הטפסים והתגובות של הסביבה שלו.',
 },
 {
 title: 'עסק עם כמה מותגים',
 description: 'סביבה לכל מותג, עם צוות משלה. גם שרת מייל מותאם וקוד מותאם אישית, מ-Pro, נקבעים לכל סביבה בנפרד.',
 },
 {
 title: 'מחלקות שצריכות הפרדה',
 description: 'בתוך סביבה כל החברים רואים את כל התגובות. כשטופסי גיוס או שכר לא צריכים להיות גלויים לכל הארגון, שמים אותם בסביבה נפרדת ומזמינים אליה רק את מי שצריך.',
 },
]

// Folders, duplicate, move and trash, as the dashboard and the form menu name
// them (dashboard.folders.*, dashboard.form_card.menu.*, dashboard.trash.*).
// FolderController (folders belong to the workspace; deleting one unfiles its
// forms), FormController::duplicate (FormIntegrationDuplicator: copy, inactive
// or skip per integrations.json), FormController::updateWorkspace (update on
// the form and create in the destination), TrashedFormsController (lists the
// actor's own forms; no automatic purge).
const organizeTools = [
 {
 title: 'תיקיות לטפסים',
 description: 'בדשבורד, תחת ״תיקיות״, יוצרים ״תיקייה״ עם שם וצבע. מסמנים כמה טפסים ובוחרים ״העברה״ כדי לשים אותם בתיקייה, ולחיצה על שם התיקייה מציגה רק את הטפסים שבה. התיקיות שייכות לסביבת העבודה, כך שכל החברים רואים את אותו סידור, ומחיקת תיקייה משאירה את הטפסים שבה במקומם, מחוץ לתיקייה.',
 },
 {
 title: 'שכפול טופס',
 description: '״שכפול טופס״ בתפריט של הטופס יוצר ״עותק של״ הטופס באותה סביבה, בכתובת חדשה: אותן שאלות, הגדרות ותבנית PDF, בלי התגובות. את סבב החתימות מגדירים בעותק מחדש. התראות מייל, Slack,‏ Discord, טלגרם, Webhook ו-Make עוברות לעותק; SMS וחשבונית ירוקה מגיעים כבויים; את Google Sheets ו-Google Drive מחברים מחדש. עותק של טופס מפורסם מתפרסם גם הוא, כשהמייל של מי ששכפל מאומת.',
 },
 {
 title: 'העברה לסביבה אחרת',
 description: 'ב״החלפת סביבת עבודה״ שבתפריט הטופס מעבירים אותו, עם התגובות שלו, לסביבה אחרת שאתם חברים בה. צריך הרשאת עריכה בטופס, ובסביבת היעד תפקיד שאינו קריאה בלבד. הגדרה בתשלום שהמסלול של סביבת היעד לא כולל נכבית בטופס במעבר.',
 },
 {
 title: 'אשפה ושחזור',
 description: '״מחיקת טופס״ מעבירה אותו ל״אשפה״ יחד עם התגובות שלו, והוא מפסיק לקבל תגובות. באשפה בוחרים ״שחזור״ או ״מחיקה סופית״, ויש גם ״שחזור הכול״ ו״ריקון האשפה״. אין ריקון אוטומטי: טופס נשאר באשפה עד שמוחקים אותו סופית, ואת זה אי אפשר לבטל. בדף האשפה כל אחד רואה את הטפסים שהוא יצר, גם אם חבר אחר בצוות מחק אותם. מחיקה של תגובה בודדת, לעומת זאת, סופית מיד.',
 },
]

const securityPoints = [
 {
 title: 'הפרדה בין סביבות',
 description: 'מי שאינו חבר בסביבה לא רואה את הטפסים והתגובות שלה, גם אם הוא חבר בסביבה אחרת שלכם.',
 },
 {
 title: 'מינימום הרשאות',
 description: 'מי שצריך רק לראות נתונים מקבל קריאה בלבד. כך פחות אנשים יכולים לשנות או למחוק תגובות.',
 },
 {
 title: 'אימות דו-שלבי',
 description: 'כל חבר יכול להפעיל בחשבון שלו אימות דו-שלבי עם אפליקציית אימות.',
 },
 {
 title: 'מחיקה אוטומטית של תגובות ישנות',
 description: 'לכל טופס אפשר לקבוע כמה זמן לשמור תגובות. תגובות ישנות יותר נמחקות אוטומטית.',
 },
 {
 title: 'הצפנה באחסון ובחיבור מהדפדפן',
 description: 'התקשורת בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה, ומסד הנתונים והקבצים שהועלו מוצפנים באחסון.',
 },
 {
 title: 'מה אין כיום',
 description: 'אין הרשאה לטופס בודד, אין הסתרת שדות לפי תפקיד ואין יומן שמראה מי צפה באילו תגובות. מידע שצריך להישאר אצל מעטים שמים בסביבה נפרדת.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'פרטיות ושמירת מידע',
 description: 'שמירה ומחיקה של תגובות, ומה נשאר באחריות העסק.',
 to: '/features/privacy-compliance',
 },
 {
 label: 'אנליטיקה לטפסים',
 description: 'צפיות, תגובות ואחוז השלמה לכל טופס, מ-Basic.',
 to: '/features/form-analytics',
 },
 {
 label: 'תבנית: סקר שביעות רצון עובדים',
 description: 'איך אוספים משוב מהצוות, בוחרים שאלות ומנתחים את התשובות כדי לשפר את העבודה המשותפת.',
 to: '/templates/employee-feedback-and-satisfaction-survey-template',
 },
 {
 label: 'מדריך: התראות Slack על כל הגשה',
 description: 'הודעה לערוץ Slack של הצוות על כל הגשה, מ-Basic.',
 to: '/integrations/how-to-enable-slack-notifications-on-your-form',
 },
 {
 label: 'חיבור ל-CRM דרך Zapier ו-Make',
 description: 'CRM כמו HubSpot, Salesforce, Pipedrive, Zoho או monday דורש Webhook או מערכת מתווכת ומיפוי נפרד.',
 to: '/features/zapier-make-integration',
 },
 {
 label: 'מחירים ומסלולי צוות',
 description: 'הזמנת חברי צוות מ-Basic עם 3 חברים כלולים; Pro כולל 10 ומאפשר סביבות עבודה מרובות.',
 to: { name: 'pricing', state: { ref: 'features_team_collaboration_related' } },
 },
]

const faqItems = [
 {
 question: 'מה זה סביבת עבודה ב-Formy?',
 answer: 'סביבת עבודה היא המקום שבו נמצאים הטפסים, התגובות וחברי הצוות. כל חבר בסביבה רואה את כל הטפסים והתגובות שלה, ומה שהוא יכול לשנות תלוי בתפקיד שלו. ב-Free, ב-Lite וב-Basic יש סביבת עבודה אחת. מ-Pro אפשר לפתוח סביבות נוספות, למשל אחת לכל לקוח או מותג.',
 },
 {
 question: 'אילו תפקידים יש ב-Formy ומה כל אחד יכול לעשות?',
 answer: 'יש שלושה תפקידים: מנהל, חבר וקריאה בלבד. חבר יוצר, עורך ומוחק טפסים, עובד עם התגובות ומחבר אינטגרציות. קריאה בלבד צופה בטפסים ובתגובות ומייצא אותן, בלי לשנות דבר. מנהל יכול לעשות את כל אלה, ובנוסף מזמין (מ-Basic) ומסיר חברים, משנה תפקידים, מגדיר שרת מייל וקוד מותאם אישית מ-Pro, וחיבור ל-Morning מ-Basic, ומוחק את הסביבה. ההרשאות נבדקות בשרת בכל בקשה.',
 },
 {
 question: 'איך מזמינים חבר צוות?',
 answer: 'בהגדרות סביבת העבודה, בלשונית חברים, מזינים כתובת מייל ובוחרים תפקיד. אם לכתובת יש חשבון Formy מאומת, החבר מצטרף מיד. אחרת נשלח אליו מייל הזמנה עם קישור שתקף 7 ימים. רק מנהל יכול להזמין, ואפשר לשלוח שוב או לבטל הזמנה שעוד לא התקבלה. הזמנת חברי צוות זמינה מ-Basic, אך לא בתקופת הניסיון.',
 },
 {
 question: 'אפשר להסתיר טפסים או שדות רגישים מחלק מהצוות?',
 answer: 'לא בתוך אותה סביבה. כל חבר בסביבה רואה את כל הטפסים והתגובות שלה, ואין הרשאה לטופס בודד או הסתרת שדות לפי תפקיד. כדי להפריד, שמים את הטפסים הרגישים בסביבה נפרדת ומזמינים אליה רק את מי שצריך. סביבות נוספות זמינות מ-Pro.',
 },
 {
 question: 'מה קורה כשעובד עוזב?',
 answer: 'מנהל מסיר אותו בלשונית חברים, והגישה שלו לטפסים ולתגובות של הסביבה נחסמת מיד. הטפסים והתגובות נשארים בסביבה, כי הם שייכים לסביבה ולא לחבר מסוים. אם הוא המנהל היחיד ויש בסביבה חברים נוספים, צריך קודם להפוך חבר אחר למנהל.',
 },
 {
 question: 'אפשר לתת ללקוח חיצוני גישה רק לתגובות שלו?',
 answer: 'כן, כשהטפסים שלו נמצאים בסביבה משלו. מזמינים אותו לסביבה הזו בתפקיד קריאה בלבד, והוא רואה רק את הטפסים והתגובות שלה ויכול לייצא אותן. סביבות נוספות זמינות מ-Pro, וגם חבר בתפקיד קריאה בלבד נספר במספר החברים של המסלול.',
 },
 {
 question: 'יש מסלול חינמי לעבודת צוות?',
 answer: 'Free ו-Lite כוללים חבר אחד וסביבת עבודה אחת, ללא הזמנת חברי צוות. שיתוף צוות מתחיל ב-Basic עם 3 חברים כלולים, אך לא בתקופת הניסיון; Pro כולל 10 ומאפשר סביבות עבודה מרובות. מספר החברים הכלולים אינו תקרה קשיחה: מ-Basic אפשר להוסיף חברים בתשלום, ₪29 לחודש לחבר או ₪25 לחודש בחיוב שנתי. אין צורך במושב צוות כדי למלא טופס או לחתום באמצעות קישור.',
 },
 {
 question: 'איך זה משתלב עם Slack ועם CRM?',
 answer: 'אינטגרציות מחברים לכל טופס בנפרד, וכל מנהל או חבר יכול לחבר אותן. Slack, Discord וטלגרם זמינים מ-Basic. CRM כמו HubSpot, Salesforce, Pipedrive, Zoho או monday דורש מערכת מתווכת או מקבל Webhook מתאים, עם מיפוי ובדיקת הרשאות מחוץ ל-Formy.',
 },
 {
 question: 'איך מסדרים טפסים בתיקיות או משכפלים טופס לסניף אחר?',
 answer: 'בדשבורד יוצרים ״תיקייה״ ומעבירים אליה טפסים מסומנים ב״העברה״. התיקיות שייכות לסביבת העבודה, ולכן כל החברים רואים אותן. ״שכפול טופס״ בתפריט הטופס יוצר עותק באותה סביבה, עם השאלות וההגדרות ובלי התגובות, ואת סבב החתימות מגדירים בו מחדש. לסביבה אחרת מעבירים טופס ב״החלפת סביבת עבודה״. כל אלה זמינים בכל המסלולים, למי שאינו בתפקיד קריאה בלבד.',
 },
 {
 question: 'אפשר לשחזר טופס שנמחק?',
 answer: 'כן. ״מחיקת טופס״ מעבירה אותו ל״אשפה״ יחד עם התגובות שלו, ומשם בוחרים ״שחזור״. בדף האשפה כל אחד רואה את הטפסים שהוא יצר, כך שטופס שחבר צוות מחק מופיע באשפה של מי שיצר אותו. טופס נשאר באשפה עד שמוחקים אותו סופית, ומחיקה סופית אי אפשר לבטל. תגובה בודדת שנמחקה לא עוברת לאשפה, ואין לה שחזור.',
 },
 {
 question: 'איך Formy עוזרת לעמוד בחוק הגנת הפרטיות הישראלי וב-GDPR?',
 answer: 'הרשאות הצוות (מ-Basic) עוזרות לצמצם גישה: סביבת עבודה מחלקת חברים לשלושה תפקידים, מנהל, חבר וקריאה בלבד, כך שאפשר לתת גישה לתגובות בלי לתת הרשאות עריכה. אפשר גם להגדיר לכל טופס תקופת שמירה עם מחיקה אוטומטית של תגובות ישנות. התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה, והנתונים מוצפנים באחסון. שימו לב למגבלות: אין כיום SSO, אין מסך יומן גישה שאתם יכולים לפתוח או לייצא כדי להראות מי צפה באילו תגובות, ואין הצפנה ברמת השדה.',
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
 ogImageAlt: () => `${appName.value} — עבודת צוות בטפסים בעברית, סביבות עבודה והרשאות לפי תפקיד`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'עבודת צוות והרשאות', url: '/features/team-collaboration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'tc-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'עבודת צוות בטפסים: סביבת עבודה משותפת עם שלושה תפקידים',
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
 { '@type': 'Thing', name: 'עבודת צוות בטפסים' },
 { '@type': 'Thing', name: 'סביבות עבודה' },
 { '@type': 'Thing', name: 'הרשאות לפי תפקיד' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'tc-software-jsonld',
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
 featureList: valueProps.map((value) => value.title),
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'tc-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'ניהול טפסים בצוות עם סביבות עבודה והרשאות לפי תפקיד',
 name: `${appName.value} — עבודת צוות בטפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'סוכנויות, עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Online Form Builder',
 serviceOutput: [
 'סביבות עבודה משותפות',
 'שלושה תפקידים: מנהל, חבר וקריאה בלבד',
 'הזמנת חברי צוות במייל',
 'תיקיות, שכפול, העברה בין סביבות ואשפה לטפסים',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות עבודת צוות',
 itemListElement: valueProps.map((value) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: value.title,
 description: value.description,
 },
 })),
 },
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'tc-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מצרפים חברי צוות לסביבת עבודה ב-${appName.value}`,
 description: 'ארבעה שלבים: פתיחת לשונית החברים, הזמנה לפי מייל ותפקיד, קבלת ההזמנה וניהול התפקידים.',
 inLanguage: 'he-IL',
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
 key: 'tc-roles-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#roles-list`,
 name: 'תפקידים בסביבת עבודה ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: roleProfiles.length,
 itemListElement: roleProfiles.map((role, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: role.title,
 description: role.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'tc-faq-jsonld',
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
