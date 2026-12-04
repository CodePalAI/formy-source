<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">דומיין מותאם לטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700" role="status" aria-live="polite">
 {{ domainStatus.label }}
 </p>
 <h1
 id="cd-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 {{ pageHeading }}
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 {{ domainStatus.description }} דומיין מותאם הוא <span class="font-semibold">כתובת משלכם לטופס</span>, ולא <span class="font-semibold">אישור שהחיבור כבר עובד</span>. זכאות במסלול, הפעלת השירות ובדיקת הדומיין הם שלושה דברים נפרדים.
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
 :to="{ name: 'pricing', state: { ref: 'features_custom_domain' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 מכסות המסלולים ותנאי הזמינות
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="תנאים לפני חיבור">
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
 <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-pop">
 <!-- object-cover crops the 1554×978 capture to the 4:3 frame, so it shows about 1.19 times the column's width. -->
 <picture>
 <CaptureSources
 :jpg="heroImage"
 sizes="(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)"
 />
 <img
 :src="publicAssetUrl(heroImage)"
 :alt="heroImageAlt"
 width="1554"
 height="978"
 class="aspect-[4/3] w-full object-cover"
 loading="eager"
 decoding="async"
 fetchpriority="high"
 >
 </picture>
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
 aria-labelledby="cd-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה דומיין מותאם</p>
 <h2 id="cd-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כתובת משלכם, בלי לבלבל בין מיתוג לבין חיבור פעיל
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כתובת כמו <span dir="ltr" class="font-semibold">forms.example.com</span> מדגימה סאב-דומיין בשליטת בעל הדומיין. היא שונה מקישור רגיל של Formy, אך אינה מבטיחה יותר הגשות או גישה דרך סינון ארגוני. טפסים ותגובות ללא חתימה נשארים ללא הגבלה גם בחינם; אין צורך בדומיין כדי להתחיל לאסוף בריף או פנייה.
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

 <!-- Trust & conversion -->
 <section
 id="trust"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-trust-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">כתובת, אבטחה והרשאות</p>
 <h2 id="cd-trust-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כתובת מזוהה אינה תחליף לבדיקת התהליך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 חיבור דומיין נועד לכתובת של טופס ציבורי, לא להעברת הטפסים שלי, כל הודעה או כל שלב חתימה לדומיין שלכם. יש לבדוק את הקישור ואת ההמשך מנקודת המבט של המשיב. דומיין אינו הוכחת זהות, בידוד לקוחות או הבטחה לשיפור בדירוג ובתוצאות קמפיין.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="trust in trustPoints"
 :key="trust.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ trust.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ trust.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- How it works -->
 <section
 id="how-it-works"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-how-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד מתחת למכסה המנוע</p>
 <h2 id="cd-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 זמינות השירות, הנחיות הפריסה ובדיקת HTTPS
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לפני חיבור כתובת כמו <span dir="ltr" class="font-semibold">forms.example.com</span> צריך לקבל ממפעיל השירות הוראות שמתאימות לפריסה. שמירת שם דומיין בהגדרות אינה מאמתת שה-DNS מכוון נכון או שהונפקה תעודה תקפה. גם שירות שמדווח שהיכולת מופעלת דורש בדיקת HTTPS ושליחת טופס לפני שיתוף.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="item in howItWorks"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">{{ item.label1 }}</dt>
 <dd class="mt-1 text-ink-600">{{ item.value1 }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">{{ item.label2 }}</dt>
 <dd class="mt-1 text-ink-600">{{ item.value2 }}</dd>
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
 aria-labelledby="cd-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות דומיין מותאם</p>
 <h2 id="cd-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה נכלל בכתובת מותאמת ומה מוגדר בנפרד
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
 aria-labelledby="cd-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">{{ domainStatus.label }}</p>
 <h2 id="cd-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 {{ workflowHeading }}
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

 <!-- DNS table for Israeli registrars -->
 <section
 id="dns"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-dns-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מדריך DNS לרשמים בישראל ובעולם</p>
 <h2 id="cd-dns-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מילון שדות DNS &mdash; דוגמה מותנית, לא ערכי חיבור לשירות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 הטבלה מועילה רק אם השירות מופעל וקיבלתם הוראות לרשומת <span class="font-semibold">CNAME</span>. <span class="font-semibold">סוג</span>, <span class="font-semibold">שם</span> ו<span class="font-semibold">יעד</span> נקבעים לפי הפריסה. רשומות <span class="font-semibold">A</span> ו<span class="font-semibold">AAAA</span> מפנות לכתובות IP; <span class="font-semibold">CNAME</span> מפנה לשם מארח. ערכי <span class="font-semibold">TTL ו-Proxy</span> תלויים בספק ובהוראות שקיבלתם. אין להעתיק את הדוגמאות כהגדרות Formy.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start">
 <caption class="sr-only">שדות של רשומת CNAME לדוגמה בלבד. יש לקבל ערכי חיבור אמיתיים ממפעיל השירות; הטבלה אינה הוראת פריסה.</caption>
 <thead class="bg-surface-sunken/60 text-xs font-semibold uppercase tracking-wide text-ink-500">
 <tr>
 <th scope="col" class="px-4 py-3">שדה</th>
 <th scope="col" class="px-4 py-3">ערך לדוגמה</th>
 <th scope="col" class="px-4 py-3">הסבר</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-sm text-ink-700">
 <tr v-for="row in dnsTable" :key="row.field">
 <td class="px-4 py-3 font-semibold text-ink-950">{{ row.field }}</td>
 <td class="px-4 py-3" dir="ltr">{{ row.example }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.notes }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-4 text-xs leading-5 text-ink-500">
 הדומיין example.com שמור לתיעוד; הוא אינו יעד חיבור של Formy. אין זמן הפעלה מובטח: מטמון DNS, ניתוב והנפקת תעודה נבדקים בנפרד. אין לשנות רשומות לפני שאושרו זמינות השירות וההוראות המתאימות.
 </p>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה חשוב במיוחד</p>
 <h2 id="cd-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתי כדאי לבדוק כתובת מותאמת ומתי הקישור הרגיל מספיק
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

 <!-- Compatibility & limits -->
 <section
 id="compatibility"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cd-compat-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">התאמה לפריסה, לא רק לסיומת הדומיין</p>
 <h2 id="cd-compat-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 סאב-דומיין או דומיין ראשי &mdash; מה צריך לבדוק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 סאב-דומיין ייעודי כגון <span dir="ltr" class="font-semibold">forms.example.com</span>, <span dir="ltr" class="font-semibold">apply.example.com</span> או <span dir="ltr" class="font-semibold">register.example.com</span> מאפשר לתכנן כתובת נפרדת לטפסים. אלה דוגמאות בלבד: יש לבדוק את הרשומות הקיימות ואת הוראות הפריסה כדי לא לפגוע באתר או בדואר. סיומת מקומית או גלובלית אינה אישור לתמיכה בפריסה מסוימת.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2">
 <li
 v-for="compat in compatibility"
 :key="compat.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ compat.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ compat.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="cd-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="cd-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="cd-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="cd-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על דומיין מותאם לטפסים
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="cd-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="cd-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 אפשר להתחיל בטופס בקישור הרגיל
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 {{ domainStatus.description }} יצירת טופס אינה מחברת דומיין. טפסים ותגובות ללא חתימה ללא הגבלה גם בחינם; שדרוג נדרש רק ליכולת מתאימה, לא לעצם איסוף הפניות.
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
 :to="{ name: 'pricing', state: { ref: 'features_custom_domain_final' } }"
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
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { isNoindexedMarketingPath } from '~/lib/seo/indexability-contract.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/custom-domain` : '/features/custom-domain'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const heroImage = '/img/product/form-editor-he.jpg'
const heroImageAlt = 'עורך הטפסים של Formy בעברית: טופס הצטרפות ללקוח חדש עם שדות שם, טלפון, אימייל, בחירת שירות, אישור תנאים וחתימה דיגיטלית'
const pageHeading = 'דומיין מותאם לטפסים — זמינות ותנאי חיבור'
const workflowHeading = 'ארבע בדיקות לפני שיתוף קישור בדומיין משלכם'
const customDomains = useFeatureFlagRef('custom_domains', null)
const { tiers } = usePlanMatrix()

const domainStatus = computed(() => {
 if (customDomains.value === true) {
 return {
 label: 'השירות מדווח שחיבור דומיין מותאם מופעל',
 description: 'הדיווח אינו אימות של דומיין לקוח. נדרשים מסלול מתאים, הרשאת מנהל והוראות חיבור; יש לבדוק DNS ו-HTTPS בפועל לפני שיתוף.',
 }
 }
 if (customDomains.value === false) {
 return {
 label: 'חיבור דומיין מותאם אינו זמין בשירות הזה',
 description: 'זכאות במסלול אינה מפעילה את החיבור. אפשר ליצור טופס בקישור הרגיל, בלי לרכוש שדרוג לצורך דומיין שאינו זמין.',
 }
 }
 return {
 label: 'זמינות חיבור הדומיין טרם אושרה',
 description: 'לא התקבל אישור לזמינות החיבור בשירות הזה. אפשר ליצור טופס בקישור הרגיל; לפני תכנון חיבור יש לבדוק את זמינות השירות.',
 }
})

const domainAllowances = computed(() => tiers.value.map((tier) => {
 const limit = tier.customDomains
 const allowance = limit === 0
 ? 'ללא דומיין מותאם'
 : limit === null
 ? 'דומיינים ללא תקרה לסביבת עבודה'
 : limit === 1
 ? 'דומיין אחד לסביבת עבודה'
 : `עד ${limit} דומיינים לסביבת עבודה`
 return `${tier.name}: ${allowance}`
}))

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_custom_domain' } }, label: 'יצירת טופס בקישור הרגיל' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_custom_domain' } }, label: 'כניסה ליצירת טופס בקישור הרגיל' }
 }
 return { to: { name: 'register', query: { ref: 'features_custom_domain' } }, label: 'יצירת טופס בחינם בקישור הרגיל' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_custom_domain_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_custom_domain_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `${pageHeading} | ${appName.value}`)
const seoDescription = computed(() => `${domainStatus.value.label}. ${domainStatus.value.description}`)
const seoKeywords = 'דומיין מותאם לטפסים, custom domain, סאב-דומיין לטפסים, DNS, CNAME, HTTPS, מכסת דומיינים, זמינות חיבור דומיין'

const heroProof = [
 'זמינות השירות בנפרד מהמסלול',
 'הרשאת מנהל לסביבת העבודה',
 'הוראות DNS לפי הפריסה',
 'בדיקת HTTPS לפני שיתוף',
 'אפשר להתחיל בקישור הרגיל',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'trust', label: 'אבטחה והרשאות' },
 { id: 'how-it-works', label: 'איך זה עובד' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'בדיקות לפני חיבור' },
 { id: 'dns', label: 'מילון DNS' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'compatibility', label: 'סאב-דומיין או Apex' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-globe',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'כתובת מהמותג שלכם',
 description: 'דומיין בשליטתכם יכול לשמש כתובת לטופס כשהשירות מאפשר זאת והחיבור נבדק. קישור רגיל מתאים גם בלי דומיין נוסף.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'HTTPS נבדק בנפרד',
 description: 'הפעלת היכולת או שמירת שם הדומיין אינן הוכחה לתעודה תקפה. מפעיל הפריסה אחראי לבדוק הנפקה, ניתוב וחידוש.',
 },
 {
 icon: 'i-lucide-trending-up',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'החלטה לפי צורך אמיתי',
 description: 'כתובת ממותגת יכולה להתאים לתהליך קבוע. לא נדרש שדרוג כדי לאסוף פניות רגילות, ואין הבטחת שיפור בהמרה או בעלות לליד.',
 },
 {
 icon: 'i-lucide-mail',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'דומיין לטופס אינו דומיין לדיוור',
 description: 'כתובת השולח ותשתית הדואר מוגדרות בנפרד. חיבור טופס אינו מגדיר SMTP, SPF או DKIM ואינו מוכיח מסירה לתיבת הדואר.',
 },
 {
 icon: 'i-lucide-eye-off',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'הסרת קרדיט אינה מיתוג מלא',
 description: 'הסרת הקרדיט השיווקי היא יכולת נפרדת שמתחילה בלייט. קישורי פרטיות ודיווח נשארים; מיילים, מסמכי PDF ועמודי מערכת אינם מקבלים מכך מיתוג אחיד.',
 },
 {
 icon: 'i-lucide-search',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'אינדוקס לפי הגדרות הטופס',
 description: 'נדרשת בחירה מפורשת לאפשר אינדוקס של טופס ציבורי וזמין ללא סיסמה. כתובת canonical אינה הבטחה ש-Google יאנדקס או יבחר בה.',
 },
]

const trustPoints = [
 {
 title: 'בדקו את מסע המשיב',
 description: 'החיבור מתייחס למסלול הטופס הציבורי. בדקו בנפרד קישורי המשך, הזמנות חתימה והודעות; לא כל מסכי המערכת מוגשים בדומיין הזה.',
 },
 {
 title: 'תיאום עם מחלקת IT',
 description: 'יש לבדוק את הכתובת מול מדיניות הרשת של הארגון. דומיין ארגוני אינו מבטיח מעבר של חומת אש או סינון אבטחה.',
 },
 {
 title: 'הרשאות אינן כתובות',
 description: 'חברי סביבת עבודה עשויים לגשת לטפסים ולהגשות שבה. דומיין נפרד ללקוח אינו יוצר בידוד רשומות או פורטל לקוח פרטי.',
 },
 {
 title: 'שינוי כתובת דורש בדיקה',
 description: 'לפני החלפת דומיין בדקו קישורים שכבר הופצו, הטמעות והפניות. אין להניח שהכתובת הישנה תמשיך לפעול או תפנה אוטומטית לחדשה.',
 },
]

const howItWorks = [
 {
 title: 'אצלכם: שליטה בדומיין',
 description: 'נדרשת הרשאה לשנות את הגדרות ה-DNS, אבל לא משנים רשומה לפני שמקבלים הוראות המתאימות לשירות.',
 label1: 'מה צריך',
 value1: 'גישה מורשית לספק ה-DNS של הדומיין והיכרות עם הרשומות שכבר קיימות.',
 label2: 'מה לא מניחים',
 value2: 'אין יעד DNS אוניברסלי או זמן הפעלה קבוע שמתאים לכל פריסה.',
 },
 {
 title: 'בשירות: הרשאה והגדרה',
 description: 'מנהל סביבת עבודה רשאי לשמור דומיינים בהתאם למכסת הדומיינים (מבייסיק) ולזמינות היכולת. השמירה אינה בדיקת בעלות או הנפקת תעודה.',
 label1: 'תשתית אפשרית',
 value1: 'המימוש כולל הרשאת דומיין עבור Caddy. הרשאה זו אינה אישור שהדומיין נותב או קיבל תעודה.',
 label2: 'מה צריך לקבל',
 value2: 'מפעיל השירות צריך לספק יעד, סוג רשומה והנחיות HTTPS שמתאימים לפריסה בפועל.',
 },
 {
 title: 'לפני שיתוף: חיבור עובד',
 description: 'בודקים את שם המארח, תוקף התעודה, טעינת הטופס ושליחת הגשה. אין להסתפק בכך שהשם מופיע בהגדרות.',
 label1: 'חידוש ותפעול',
 value1: 'אוטומציית תעודות תלויה בשרת, ב-DNS וביכולת לבצע אימות. יש לתאם ניטור וחידוש עם מפעיל הפריסה.',
 label2: 'אם החיבור אינו מאושר',
 value2: 'משתמשים בקישור הרגיל של הטופס, ללא הבטחת תאריך הפעלה לדומיין.',
 },
]

const capabilities = computed(() => [
 {
 title: 'מכסת דומיינים לפי קטלוג המסלולים',
 description: `אלה מכסות קטלוג, לא אישור לזכאות החשבון או לחיבור פעיל. ${domainStatus.value.label}. רכישת מסלול אינה מפעילה יכולת שאינה זמינה בשירות.`,
 bullets: domainAllowances.value,
 },
 {
 title: 'שפת הטופס נבחרת בנפרד',
 description: 'הדומיין אינו משנה את שפת הטופס. בדקו את התוכן, הכיווניות והתצוגה של הטופס שבחרתם לפרסם.',
 bullets: [
 'בחרו עברית לטופס שמיועד לקהל בעברית',
 'בדקו טקסט משולב עם מספרים וכתובות',
 'בדקו תצוגה ושליחה גם בנייד',
 ],
 },
 {
 title: 'אינדוקס אינו הרשאת גישה',
 description: 'הטופס אינו מיועד לאינדוקס בלי בחירה מפורשת, או כשהוא מוגן בסיסמה, סגור או הגיע למכסת ההגשות שלו. גם מדיניות מארח הפריסה חלה.',
 bullets: [
 'כתובת canonical מחושבת אינה בדיקת HTTPS',
 'Google עשוי לבחור כתובת אחרת או לא לאנדקס',
 'noindex אינו סיסמה ואינו בידוד לקוחות',
 ],
 },
 {
 title: 'מיתוג הטופס בנפרד מהכתובת',
 description: 'עיצוב והסרת קרדיט נקבעים בהגדרות ובמסלול. שם דומיין אינו משנה אוטומטית את כל תוצרי התהליך.',
 bullets: [
 'הסרת הקרדיט השיווקי מתחילה בלייט',
 'קישורי פרטיות ודיווח נשארים',
 'מסמכי PDF והודעות חתימה נבדקים בנפרד',
 ],
 },
 {
 title: 'מייל ואינטגרציות דורשים הגדרה',
 description: 'דומיין הטופס אינו מחבר אוטומציות, משנה את השולח או מוכיח שהודעה נמסרה. בדקו כל חיבור בנפרד.',
 bullets: [
 'SMTP מותאם הוא יכולת נפרדת מפרו',
 'הגדרות התראות הגשה אינן חלות על כל הודעת חתימה',
 'רישום הודעה או הגשה אינו הוכחת מסירה',
 ],
 },
 {
 title: 'ניהול הרשאות וצוותים',
 description: 'הדומיין מוגדר בסביבת העבודה. כשהשירות מאפשר חיבור, הוספתו דורשת הרשאת מנהל ומכסת דומיינים (מבייסיק); חברות בסביבה אינה הרשאה לרשומה אחת בלבד.',
 bullets: [
 'שמרו הפרדה בין לקוחות גם ברמת הגישה',
 'בדקו מי חבר בכל סביבת עבודה',
 'כתובת נפרדת אינה פורטל לקוח פרטי',
 ],
 },
])

const workflowSteps = computed(() => [
 {
 title: 'בודקים זמינות ומכסה',
 description: `${domainStatus.value.label}. בדקו גם את זכאות סביבת העבודה (מבייסיק) והרשאת המנהל. כשאין אישור לחיבור, ממשיכים בקישור הרגיל.`,
 },
 {
 title: 'מקבלים הוראות לפריסה',
 description: 'רק כשהיכולת מופעלת, מקבלים ממפעיל השירות סוג רשומה, יעד והנחיות HTTPS. לא משתמשים בערכי הדוגמה שבמדריך.',
 },
 {
 title: 'מגדירים ובודקים חיבור',
 description: 'מנהל מורשה שומר את הדומיין בהגדרות, ומי שמורשה לנהל DNS מיישם רק את ההוראות שקיבל. בודקים ניתוב ותעודה תקפה; שמירת השם אינה אישור שהחיבור הצליח.',
 },
 {
 title: 'בודקים טופס לפני שיתוף',
 description: 'פותחים את קישור הטופס בדומיין, שולחים הגשת בדיקה ובודקים קישורי המשך והרשאות. משתפים רק אחרי שהמסלול בפועל נבדק.',
 },
])

const dnsTable = [
 { field: 'סוג רשומה (Type)', example: 'CNAME', notes: 'דוגמה להפניה לשם מארח, רק אם מפעיל הפריסה הורה על סוג זה. לא כלל לכל דומיין.' },
 { field: 'שם (Host / Name)', example: 'forms', notes: 'דוגמה לתווית סאב-דומיין. אופן הזנת השם המלא או התווית תלוי בספק ה-DNS.' },
 { field: 'יעד (Target / Value)', example: 'target.example.com', notes: 'שם שמור להמחשה, לא יעד של Formy. השתמשו רק ביעד שמפעיל השירות סיפק לפריסה שלכם.' },
 { field: 'TTL', example: '3600', notes: 'דוגמה למשך מטמון בשניות, לא זמן עד להפעלה. הערך בפועל נקבע לפי הנחיות הספק והפריסה.' },
 { field: 'Proxy (ב-Cloudflare)', example: 'DNS only', notes: 'דוגמה לשם מצב, לא המלצה גורפת. מצב הפרוקסי חייב להתאים לניתוב ולאימות התעודה בפריסה.' },
]

const useCases = [
 {
 label: 'קמפיינים ב-Google Ads ובפייסבוק',
 description: 'כתובת קבועה יכולה להתאים לניהול קישורי קמפיין. בדקו את ההפניות ואת מדידת התוצאות בלי להניח שהדומיין משפר את ביצועי המודעות.',
 },
 {
 label: 'גיוס עובדים וטפסי קריירה',
 description: 'אפשר לתכנן כתובת ייעודית להגשת מועמדות, בכפוף לחיבור מאושר. איסוף מידע על מועמדים דורש גם החלטה נפרדת על גישה ופרטיות.',
 },
 {
 label: 'הרשמה לכנסים ואירועים',
 description: 'בדקו את הקישור לפני שמדפיסים או מפיצים אותו. אם הדומיין אינו זמין, קישור רגיל של טופס מאפשר לאסוף הרשמות ללא חתימה בחינם.',
 },
 {
 label: 'B2B Enterprise ולקוחות גדולים',
 description: 'בדקו התאמה עם בעלי התשתית והאבטחה בארגון. דומיין משלו אינו אישור תאימות לרשת, לתקן או למדיניות הלקוח.',
 },
 {
 label: 'סוכנויות ופרילנסרים',
 description: 'אפשר להתחיל בבריף בקישור רגיל. דומיין לקוח דורש הרשאה וחיבור שנבדק; הוא אינו חבילת סוכנות, בידוד לקוחות או הסרת כל סימן של ספק.',
 },
 {
 label: 'מיתוג מחדש או שינוי שם',
 description: 'שינוי כתובת דורש בדיקת קישורים, הטמעות ותהליכים קיימים. אין הבטחה להפניה מהקישור הישן או להמשכיות ללא בדיקה.',
 },
]

const compatibility = [
 {
 title: 'סאב-דומיין ייעודי',
 description: 'יכול להפריד את כתובת הטפסים מהאתר הראשי. יש לבדוק שאין רשומה קיימת באותו שם ושהניתוב תואם להוראות השירות.',
 },
 {
 title: 'דומיין ראשי (apex)',
 description: 'אין להסיק תמיכה מתוך דוגמת CNAME. יש לקבל הוראות ייעודיות לספק ולפריסה, ולבדוק השפעה על האתר ועל רשומות דואר קיימות.',
 },
 {
 title: 'דומיין ישראלי',
 description: 'סיומת ישראלית אינה משנה את תנאי השירות, ההרשאות או הצורך בתעודה תקפה. שפת הטופס והמטא-נתונים נקבעת בהגדרות הטופס.',
 },
 {
 title: 'דומיין גלובלי',
 description: 'ממשקי ה-DNS ומצבי הפרוקסי משתנים בין ספקים. פועלים לפי ההוראות לפריסה המסוימת, לא לפי הבטחה גורפת לכל רשם וסיומת.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'הסרת קרדיט Formy',
 description: 'יכולת נפרדת להסרת קרדיט שיווקי, מלייט; אינה מסירה קישורי פרטיות ודיווח ואינה מבטיחה מיתוג של כל התהליך.',
 to: '/features/white-label',
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'הטמעת טופס ב-WordPress, Wix, Shopify, Webflow ו-Squarespace עם קוד קצר.',
 to: '/features/embed-forms',
 },
 {
 label: 'אנליטיקה לטפסים',
 description: 'בדקו אילו מדדים וחיבורים מתאימים לטופס (אנליטיקה ופיקסלי מעקב מבייסיק); דומיין אינו מגדיר מעקב מעצמו.',
 to: '/features/form-analytics',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'בדקו מכסות דומיינים בנפרד מזמינות השירות. הסרת קרדיט, צוותים וסביבות עבודה הם שיקולים נפרדים.',
 to: { name: 'pricing', state: { ref: 'features_custom_domain_related' } },
 },
]

const faqItems = computed(() => [
 {
 question: 'האם אפשר לחבר דומיין בשירות הזה עכשיו?',
 answer: `${domainStatus.value.label}. ${domainStatus.value.description}`,
 },
 {
 question: 'מה זה בעצם דומיין מותאם לטופס?',
 answer: 'כתובת בשליטת בעל הדומיין שמיועדת לגישה לטופס, להבדיל מקישור רגיל של Formy. דומיין מותאם אינו נדרש ליצירת טופס או לאיסוף תגובות ללא חתימה בחינם, ואינו מבטיח תוצאה שיווקית.',
 },
 {
 question: 'איך מחברים דומיין מותאם ב-Formy?',
 answer: 'רק כשהשירות מאפשר חיבור, מנהל עם מכסת דומיינים (מבייסיק) יכול להגדיר דומיין בסביבת העבודה. צריך לקבל הוראות DNS ו-HTTPS ממפעיל הפריסה, ליישם אותן בהרשאה ולבדוק טעינה ושליחה בפועל. עצם שמירת השם אינה אימות חיבור.',
 },
 {
 question: 'איזה סוג רשומת DNS צריך — A, CNAME או ALIAS?',
 answer: 'הסוג והיעד תלויים בפריסה ובהוראות שקיבלתם. CNAME מפנה לשם מארח; A ו-AAAA מפנות לכתובות IP. לדומיין ראשי ולמצב פרוקסי יש מגבלות תלויות ספק. טבלת הדוגמה אינה יעד חיבור או הבטחת תמיכה.',
 },
 {
 question: 'מה לגבי תעודת SSL ו-HTTPS?',
 answer: 'נדרשת תעודה תקפה לשם המארח בפועל. המימוש מאפשר הרשאת דומיין עבור Caddy, אך אישור הרשאה או דגל יכולת מופעל אינם הוכחת הנפקה. מנגנון האימות, החידוש והניטור תלוי בפריסה; אין כאן התחייבות לספק תעודה מסוים או למחזור חידוש.',
 },
 {
 question: 'כמה זמן לוקח לחיבור להיכנס לתוקף?',
 answer: 'אין זמן הפעלה מובטח. זמינות השירות, מטמון DNS, ניתוב ואימות התעודה משפיעים בנפרד. TTL הוא משך מטמון, לא שעון הפעלה. עד שהקישור והתעודה נבדקו, אפשר להשתמש בקישור הרגיל.',
 },
 {
 question: 'אפשר לחבר דומיין .co.il של ישראל?',
 answer: 'סיומת ישראלית אינה פוטרת מבדיקת זמינות השירות, הרשאה, DNS ותעודה. יש לקבל הוראות שמתאימות לספק ולפריסה לפני שינוי רשומות. שפת הטופס נבחרת בנפרד מהדומיין.',
 },
 {
 question: 'מהי מכסת הדומיינים בכל מסלול?',
 answer: `${domainAllowances.value.join('; ')}. אלה מכסות קטלוג לסביבת עבודה, ולא הוכחת זכאות או חיבור פעיל. ${domainStatus.value.label}.`,
 },
 {
 question: 'מה ההבדל בין דומיין מותאם להסרת קרדיט Formy?',
 answer: 'דומיין הוא הכתובת; הסרת הקרדיט השיווקי בטופס היא הגדרה נפרדת מלייט. קישורי פרטיות ודיווח נשארים. מיילים ומסמכי PDF דורשים בדיקה נפרדת, ואין הבטחה להסרת שם הספק מכל שלב או תוצר.',
 },
 {
 question: 'איך זה משפיע על SEO ועל אינדוקס ב-Google?',
 answer: 'טופס ציבורי יכול להיות מיועד לאינדוקס רק אחרי בחירה מפורשת, כשהוא זמין ואינו מוגן בסיסמה, סגור או מלא, ובהתאם למדיניות המארח. כתובת canonical עשויה להשתמש בדומיין שהוגדר, אבל אינה הוכחת חיבור או הבטחת אינדוקס ב-Google. noindex אינו בקרת גישה; מפת האתר השיווקית של Formy אינה מתפרסמת בדומיין הלקוח.',
 },
 {
 question: 'מה קורה לכל ההגשות הקיימות אם משנים דומיין?',
 answer: 'הדומיין הוא הגדרה של כתובת, לא סביבת נתונים חדשה ולא גבול גישה בין לקוחות. לפני שינוי בדקו קישורים קיימים, הגשות, הטמעות והרשאות. אין להניח שהקישור הישן ימשיך לעבוד או יפנה לכתובת החדשה.',
 },
 {
 question: 'האם רכישת מסלול מפעילה דומיין שאינו זמין?',
 answer: 'לא. מכסת המסלול אינה מפעילה את תשתית החיבור. אפשר ליצור טפסים ולאסוף תגובות ללא חתימה ללא הגבלה בחינם, ולשקול שדרוג רק לצורך יכולת מתאימה וזמינה. דומיין הטופס, כתובת שולח המייל והרשאות לקוחות הם נושאים נפרדים.',
 },
])

useOpnSeoMeta({
 // Out of the index until the feature is available (NOINDEXED_MARKETING_PAGES).
 ...(isNoindexedMarketingPath('/features/custom-domain') ? { robots: 'noindex, follow' } : {}),
 title: seoTitle,
 description: seoDescription,
 canonical: canonicalUrl,
 keywords: seoKeywords,
 ogTitle: seoTitle,
 ogDescription: seoDescription,
 ogType: 'website',
 ogLocale: 'he_IL',
 ogSiteName: () => appName.value,
 ogUrl: canonicalUrl,
 ogImage,
 ogImageAlt: () => `${appName.value} — תמונת שיתוף כללית, לא הוכחה לחיבור דומיין`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'דומיין מותאם לטפסים', url: '/features/custom-domain' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'cd-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: pageHeading,
 inLanguage: 'he-IL',
 datePublished: '2026-05-24',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(heroImage),
 width: 1554,
 height: 978,
 },
 about: [
 { '@type': 'Thing', name: 'דומיין מותאם' },
 { '@type': 'Thing', name: 'CNAME' },
 { '@type': 'Thing', name: 'SSL לטפסים' },
 { '@type': 'Thing', name: 'זמינות השירות ומכסות מסלול' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#capabilities-list` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'cd-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: workflowHeading,
 description: workflowSteps.value.map(step => step.description).join(' '),
 inLanguage: 'he-IL',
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
 key: 'cd-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'תנאים וגבולות של דומיין מותאם ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.value.length,
 itemListElement: capabilities.value.map((cap, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: cap.title,
 description: `${cap.description} ${cap.bullets.join('; ')}`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'cd-faq-jsonld',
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
