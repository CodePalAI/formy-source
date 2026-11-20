<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">אנליטיקה לטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אנליטיקה לטפסים בעברית
 </p>
 <h1
 id="fa-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 אנליטיקה לטפסים בעברית &mdash; כמה צפו, כמה שלחו ומאיפה הגיעו
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 Formy סופרת את הצפיות בטופס ואת התגובות שנשלחו, ומציגה לצידן את אחוז ההשלמה, את זמן המילוי הממוצע ופילוח של הצפיות לפי מקור, מכשיר, מדינה, דפדפן ומערכת הפעלה. בלי לחבר Google Analytics ובלי קוד: הכל בעברית, בלשונית "אנליטיקה" של הטופס, במסלול Basic ומעלה.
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
 :to="{ name: 'templates', state: { ref: 'features_form_analytics' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות טפסים מומלצות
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
 height="873"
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
 aria-labelledby="fa-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה אנליטיקה לטפסים</p>
 <h2 id="fa-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 לדעת כמה נכנסו, כמה שלחו ומאיפה הגיעו
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס שמקבל מעט תגובות יכול לסבול משתי בעיות שונות: מעט מדי אנשים מגיעים אליו, או שרבים מגיעים ומעטים שולחים. מסך האנליטיקה של Formy מפריד בין השתיים: כמה פעמים נפתח הטופס, כמה תגובות נשלחו, מה היחס ביניהן ומאיפה הגיעו המבקרים.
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

 <!-- Metrics -->
 <section
 id="metrics"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-metrics-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">המדדים שאתם מקבלים</p>
 <h2 id="fa-metrics-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה רואים בלשונית האנליטיקה &mdash; בלי להתקין כלי חיצוני
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בכל טופס ב-Formy יש לשונית אנליטיקה מוכנה. אין צורך להגדיר אירועים, לחבר Tag Manager או לכתוב סקריפט: הספירה מתחילה בצפייה הראשונה בטופס שפורסם. הלשונית זמינה מ-Basic ומעלה.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 האנליטיקה סופרת את הביקורים בטופס. את התשובות עצמן, שאלה אחר שאלה ובגרפים, כולל סכומים ופילוחים לשדות מספריים ומחושבים, רואים בלשונית "סיכום", בכל המסלולים, ואת כל התגובות מורידים ל-Excel או ל-CSV:
 <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ניהול תגובות וייצוא לאקסל</NuxtLink>.
 </p>
 <HelpArticleCallout to="/help/summary-totals-and-breakdown" class="mt-6" />
 </div>
 <dl class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <div
 v-for="metric in metrics"
 :key="metric.label"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-sm font-semibold uppercase tracking-wide text-brand-700">{{ metric.label }}</dt>
 <dd class="mt-3 text-base font-bold text-ink-950">{{ metric.title }}</dd>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ metric.description }}</dd>
 </div>
 </dl>
 </div>
 </section>

 <!-- Conversion funnel -->
 <section
 id="funnel"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-funnel-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מצפייה לתגובה</p>
 <h2 id="fa-funnel-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שלושה מספרים שמראים איפה הטופס מאבד ממלאים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כמה תגובות היו השבוע זה רק חצי מהתמונה. כשמסתכלים גם על הצפיות ועל התגובות החלקיות, רואים איפה אנשים נעצרים: לפני שהגיעו לטופס, באמצע המילוי או לפני השליחה.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 הגרף בלשונית האנליטיקה מציג אותם יום אחרי יום, כך שרואים אם שינוי בטופס עזר.
 </p>
 </div>
 <div class="lg:col-span-7">
 <ol class="space-y-4">
 <li
 v-for="(stage, index) in funnelStages"
 :key="stage.label"
 class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-baseline justify-between gap-4">
 <h3 class="text-lg font-bold text-ink-950">
 <span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700 ring-1 ring-brand-100 me-3" aria-hidden="true">{{ index + 1 }}</span>
 {{ stage.label }}
 </h3>
 <span class="text-sm font-semibold text-ink-500">{{ stage.metric }}</span>
 </div>
 <p class="mt-3 text-sm leading-6 text-ink-600">{{ stage.description }}</p>
 <p class="mt-2 text-xs leading-5 text-ink-500">
 <span class="font-semibold text-ink-700">מה בודקים:</span>
 {{ stage.action }}
 </p>
 </li>
 </ol>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות האנליטיקה</p>
 <h2 id="fa-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הכלים שעוזרים לשפר את הטופס &mdash; בעברית, בתוך Formy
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
 aria-labelledby="fa-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מתחילים למדוד</p>
 <h2 id="fa-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מפתיחת חשבון ועד הנתונים הראשונים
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

 <!-- Comparison vs GA -->
 <section
 id="vs-ga"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-vs-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה לא רק Google Analytics?</p>
 <h2 id="fa-vs-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 אנליטיקה לטופס, לצד האנליטיקה של האתר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Google Analytics ו-Google Tag Manager מודדים את האתר כולו. כדי שימדדו גם טופס, צריך לחבר אותם ולוודא שאירוע השליחה נמדד. ב-Formy הספירה של צפיות ותגובות מובנית בכל טופס, ואפשר לחבר אליו גם את Google Analytics, ואת Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
 <div class="overflow-x-auto" tabindex="0">
 <table class="min-w-full divide-y divide-ink-100 text-sm">
 <thead class="bg-ink-50/70 text-ink-700">
 <tr>
 <th scope="col" class="px-5 py-3 text-start font-semibold">מה רוצים לדעת</th>
 <th scope="col" class="px-5 py-3 text-start font-semibold">אנליטיקה ב-Formy</th>
 <th scope="col" class="px-5 py-3 text-start font-semibold">מדידת Google Analytics / GTM</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.question">
 <th scope="row" class="px-5 py-4 text-start font-semibold text-ink-950">{{ row.question }}</th>
 <td class="px-5 py-4 align-top text-ink-700">{{ row.formy }}</td>
 <td class="px-5 py-4 align-top text-ink-600">{{ row.ga }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 <p class="mt-6 text-sm leading-6 text-ink-500">
 רוצים גם וגם? מ-Basic מחברים לטופס את Google Analytics, ובכל שליחה הוא מקבל אירוע form_submit.‏ Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.
 מה עוד הכלי מקבל, מתי הוא נטען ואיך הממלא מתבקש להסכים:
 <NuxtLink to="/features/conversion-tracking" class="font-semibold text-brand-700 underline underline-offset-4">מעקב המרות בטופס</NuxtLink>.
 </p>
 <HelpArticleCallout to="/help/add-meta-pixel-or-ga4" class="mt-6" />
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fa-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="fa-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה בודקים קודם, לפי סוג הטופס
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
 aria-labelledby="fa-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות לטפסים שרוצים למדוד</p>
 <h2 id="fa-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 להתחיל מתבנית מוכנה ולעקוב מהדקה הראשונה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס שנבנה מתבנית נספר בדיוק כמו כל טופס אחר: הצפיות והתגובות נספרות מהפרסום, והנתונים מופיעים בלשונית האנליטיקה מ-Basic ומעלה.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in analyticsTemplates"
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
 aria-labelledby="fa-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="fa-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="fa-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="fa-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על אנליטיקה לטפסים ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="fa-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="fa-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להפסיק לנחש למה הטופס שלכם לא מקבל הגשות?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, יוצרים טופס ראשון בעברית וצופים בסיכומי התגובות. לשונית האנליטיקה, עם צפיות, אחוז השלמה ומקורות תנועה, זמינה מ-Basic ומעלה.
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
 :to="{ name: 'pricing', state: { ref: 'features_form_analytics_final' } }"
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
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/form-analytics` : '/features/form-analytics'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/form-analytics']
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
 return { to: { name: 'forms-create', query: { ref: 'features_form_analytics' } }, label: 'יצירת טופס עם אנליטיקה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_form_analytics' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_form_analytics' } }, label: 'יצירת טופס בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_form_analytics_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_form_analytics_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-20'

const seoTitle = computed(() => `אנליטיקה לטפסים מ-Basic | אחוז השלמה ומקורות תנועה — ${appName.value}`)
const seoDescription = computed(() => `אנליטיקה לטפסים בעברית מ-Basic: צפיות, תגובות, אחוז השלמה, זמן מילוי ופילוח לפי מקור, מכשיר, מדינה, דפדפן ומערכת הפעלה. סיכומי תגובות זמינים גם ב-Free.`)
const seoKeywords = 'אנליטיקה לטפסים, מדידת טפסים, אחוז השלמה של טופס, אחוז המרה של טופס, נטישת טופס, תגובות חלקיות, מקורות תנועה לטופס, UTM בטופס, מדידה ללא Google Analytics, אנליטיקה ללא GA4, אנליטיקה ללא GTM, Meta Pixel בטופס, Google Analytics בטופס, מדידת לידים, שיפור המרה בטופס, form analytics בעברית, אנליטיקה לטופס יצירת קשר, אנליטיקה לטופס נחיתה, Formy אנליטיקה'

const heroProof = [
 'בלי לחבר Google Analytics',
 'צפיות, תגובות ואחוז השלמה',
 'פילוח לפי מקור, מכשיר, מדינה, דפדפן ומערכת הפעלה',
 'UTM נשמר עם התגובה',
 'סיכום תשובות בכל מסלול',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'metrics', label: 'מדדים' },
 { id: 'funnel', label: 'מצפייה לתגובה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך מתחילים' },
 { id: 'vs-ga', label: 'מול Google Analytics' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-bar-chart-3',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'צפיות, תגובות ואחוז השלמה',
 description: 'אחוז ההשלמה הוא מספר התגובות חלקי מספר הצפיות. הרבה צפיות ומעט תגובות? כדאי לבדוק את הטופס עצמו. מעט צפיות? כדאי לבדוק את הדרך אליו.',
 },
 {
 icon: 'i-lucide-radar',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'תגובות חלקיות',
 description: 'מ-Basic אפשר להפעיל שמירה של תגובות חלקיות. מי שהתחיל למלא ועזב לפני השליחה נשמר עם מה שכבר מילא, ומופיע בגרף ובטבלת התגובות.',
 },
 {
 icon: 'i-lucide-smartphone',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מכשיר, דפדפן ומדינה',
 description: 'רואים כמה מהצפיות הגיעו מטלפון, ממחשב או מטאבלט, מאיזה דפדפן ומערכת הפעלה ומאיזו מדינה. אם רוב המבקרים בטלפון, בודקים את הטופס קודם כל בטלפון.',
 },
 {
 icon: 'i-lucide-timer',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'זמן מילוי ממוצע',
 description: 'Formy מודדת כמה זמן עובר מפתיחת הטופס ועד השליחה, ומציגה את הממוצע. כשטופס שאמור לקחת דקה לוקח חמש, כדאי לקצר אותו.',
 },
 {
 icon: 'i-lucide-link-2',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'מקורות תנועה ו-UTM',
 description: 'פילוח המקורות מראה מאיזה אתר הגיעו הצפיות: גוגל, פייסבוק, אינסטגרם, אתר אחר או כניסה ישירה. פרמטרי UTM מהקישור נשמרים עם התגובה עצמה ומופיעים בטבלה ובייצוא.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'פיקסל משלכם, בהסכמת הממלא',
 description: 'מ-Basic אפשר לחבר לטופס את Meta Pixel או Google Analytics, ואת Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות. הקוד נטען רק אחרי שהממלא מסכים, ובטופס שמוטמע באתר אחר הוא לא נטען בכלל.',
 },
]

const metrics = [
 {
 label: 'תעבורה',
 title: 'צפיות בטופס',
 description: 'כמה פעמים נפתח הטופס, גם כשהוא מוטמע באתר.',
 },
 {
 label: 'תוצאה',
 title: 'תגובות',
 description: 'כמה תגובות מלאות נשלחו, בסך הכל ולפי יום.',
 },
 {
 label: 'יחס',
 title: 'אחוז השלמה',
 description: 'התגובות חלקי הצפיות: כמה מהביקורים בטופס הסתיימו בשליחה.',
 },
 {
 label: 'מהירות',
 title: 'זמן מילוי ממוצע',
 description: 'כמה זמן עובר בממוצע מפתיחת הטופס ועד השליחה. עוזר להבין אם הטופס ארוך מדי.',
 },
 {
 label: 'ציר זמן',
 title: 'גרף יומי',
 description: 'צפיות ותגובות לכל יום בטווח תאריכים שבוחרים, עד שלושה חודשים בכל פעם. כשתגובות חלקיות מופעלות (מ-Basic), גם הן בגרף.',
 },
 {
 label: 'מקור',
 title: 'מקורות תנועה',
 description: 'מאיזה אתר הגיעו הצפיות: גוגל, פייסבוק, אינסטגרם, לינקדאין, אתר אחר או כניסה ישירה.',
 },
 {
 label: 'מכשיר',
 title: 'מכשירים, דפדפנים ומערכות הפעלה',
 description: 'טלפון, מחשב או טאבלט, ובאיזה דפדפן ומערכת הפעלה נפתח הטופס.',
 },
 {
 label: 'מיקום',
 title: 'מדינות',
 description: 'מאילו מדינות נפתח הטופס, לפי כתובת ה-IP של המבקר.',
 },
]

const funnelStages = [
 {
 label: 'צפייה בטופס',
 metric: 'הבסיס לחישוב',
 description: 'כל פתיחה של הטופס, גם כשהוא מוטמע באתר. כאן רואים כמה אנשים בכלל הגיעו.',
 action: 'אם יש מעט צפיות, הבעיה בדרך לטופס: בקישור, במודעה או במקום שבו הוא מופיע. פילוח המקורות מראה מאיפה כן מגיעים.',
 },
 {
 label: 'תגובה חלקית',
 metric: 'מ-Basic, כשמפעילים',
 description: 'מי שהתחיל למלא ועזב לפני השליחה נשמר כתגובה חלקית, עם התשובות שכבר מילא.',
 action: 'פתחו כמה תגובות חלקיות ובדקו איפה הן נעצרות. השדה שבו רובן נעצרות הוא הראשון לפשט, להבהיר או להפוך לרשות.',
 },
 {
 label: 'תגובה שנשלחה',
 metric: 'אחוז השלמה',
 description: 'התגובות חלקי הצפיות. זה המספר שמראה אם הטופס עצמו עובד.',
 action: 'אם רבים צופים ומעטים שולחים: קצרו את הטופס, הפכו שדות לא הכרחיים לרשות, פצלו טופס ארוך לעמודים ובדקו אותו בטלפון.',
 },
]

const capabilities = [
 {
 title: 'לשונית אנליטיקה לכל טופס',
 description: 'לכל טופס יש לשונית "אנליטיקה" בעברית, בלי הגדרה מראש. זמינה מ-Basic ומעלה.',
 bullets: [
 'צפיות, תגובות, אחוז השלמה וזמן מילוי ממוצע (מ-Basic)',
 'גרף יומי עם בחירת טווח תאריכים',
 'קו נפרד לתגובות חלקיות כשהן מופעלות (מ-Basic)',
 ],
 },
 {
 title: 'סיכום תשובות לכל שאלה',
 description: 'בלשונית "סיכום" רואים מה ענו על כל שאלה. זמין בכל המסלולים, כולל Free.',
 bullets: [
 'התפלגות תשובות לשאלות בחירה ולשאלות כן/לא',
 'סכום, ממוצע, מינימום, מקסימום ופילוח לשדות מספריים ומחושבים',
 'רשימת התשובות לשאלות פתוחות',
 ],
 },
 {
 title: 'מכשירים, דפדפנים ומדינות (מ-Basic)',
 description: 'הפילוח מראה איך מגיעים לטופס, כדי לדעת איפה לבדוק אותו קודם.',
 bullets: [
 'צפיות לפי טלפון, מחשב וטאבלט',
 'צפיות לפי דפדפן ומערכת הפעלה',
 'צפיות לפי מדינה',
 ],
 },
 {
 title: 'מקורות תנועה (מ-Basic) ו-UTM',
 description: 'פילוח המקורות מראה מאיזה אתר הגיעו הצפיות. פרמטרי UTM מהקישור נשמרים עם התגובה עצמה.',
 bullets: [
 'גוגל, פייסבוק, אינסטגרם, לינקדאין, יוטיוב, אתרים אחרים וכניסה ישירה',
 'utm_source, utm_medium, utm_campaign, utm_term ו-utm_content, וגם gclid ו-fbclid',
 'עמודות UTM בטבלת התגובות ובייצוא; שאלון מוגן לא שומר אותן',
 ],
 },
 {
 title: 'ייצוא נתונים ואינטגרציות',
 description: 'התגובות יוצאות לקובץ או למערכות אחרות, והאנליטיקה נשארת ב-Formy.',
 bullets: [
 'ייצוא ל-CSV ול-Excel, כולל עמודות UTM',
 'Google Sheets שמתעדכן בכל תגובה',
 'Webhook או Make להעברת תגובות ל-CRM',
 ],
 },
 {
 title: 'פיקסל משלכם, בהסכמת הממלא',
 description: 'מ-Basic אפשר לחבר לטופס את Meta Pixel או Google Analytics, ואת Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.',
 bullets: [
 'הקוד נטען רק אחרי שהממלא מסכים, והתשובה שלו נשמרת',
 'מ-Basic, בכל שליחה נשלח אירוע: Lead ב-Meta ו-form_submit ב-Google',
 'בטופס שמוטמע באתר אחר הקוד לא נטען',
 ],
 },
]

const workflowSteps = [
 {
 title: 'יוצרים טופס בעברית',
 description: 'מתחילים מתבנית מוכנה, מטופס ריק או מהבנאי מבוסס ה-AI של Formy — בלי תוספים ובלי קוד.',
 },
 {
 title: 'מפרסמים את הקישור או מטמיעים באתר',
 description: 'שולחים את הקישור בוואטסאפ ובמייל, מטמיעים באתר WordPress, Wix, Shopify או Webflow, או מדפיסים QR לסניף.',
 },
 {
 title: 'פותחים את לשונית "אנליטיקה"',
 description: 'במסלול Basic ומעלה, הלשונית מציגה צפיות, תגובות, אחוז השלמה ומקורות תנועה, בלי שום הגדרה.',
 },
 {
 title: 'משפרים ובודקים שוב',
 description: 'מקצרים שדות, מפצלים לעמודים, משנים כפתור או הסבר, ובודקים בגרף אם אחוז ההשלמה השתנה.',
 },
]

const comparisonRows = [
 {
 question: 'כמה צפו וכמה שלחו',
 formy: 'נספר אוטומטית בכל טופס, בלי הגדרה.',
 ga: 'צריך לחבר את GA לאתר או לטופס ולוודא שאירוע השליחה נמדד.',
 },
 {
 question: 'מאיפה הגיעו',
 formy: 'פילוח הצפיות לפי אתר מפנה, מכשיר, דפדפן, מערכת הפעלה ומדינה.',
 ga: 'דוחות מקורות ומכשירים לאתר כולו.',
 },
 {
 question: 'מקור הליד (UTM)',
 formy: 'נשמר עם התגובה עצמה, בטבלה ובייצוא.',
 ga: 'נשמר בדוחות של GA, בנפרד מפרטי הפונה.',
 },
 {
 question: 'מה מילאו מי שלא שלחו',
 formy: 'תגובות חלקיות שומרות את מה שכבר מולא (מ-Basic, כשמפעילים).',
 ga: 'GA לא שומר את התוכן שהוקלד בשדות.',
 },
 {
 question: 'טופס שמוטמע באתר',
 formy: 'צפיות ותגובות נספרות גם בטופס מוטמע.',
 ga: 'GA של האתר לא רואה מה קורה בתוך ה-iframe. אפשר להעביר אליו את אירוע השליחה דרך ה-SDK של Formy.',
 },
]

const useCases = [
 {
 label: 'טופס יצירת קשר באתר',
 description: 'אם רבים צופים ומעטים פונים, כדאי לקצר את הטופס. אם מעטים צופים, כדאי להבליט את הקישור אליו באתר.',
 },
 {
 label: 'טופס נחיתה לקמפיין שיווקי',
 description: 'פרמטרי ה-UTM נשמרים עם הלידים, כך שבייצוא רואים כמה לידים הגיעו מכל קמפיין.',
 },
 {
 label: 'טופס הרשמה לוובינר או לאירוע',
 description: 'הגרף היומי מראה אם תזכורת או פוסט חדש הזיזו את מספר הנרשמים.',
 },
 {
 label: 'טופס בקשת הצעת מחיר',
 description: 'זמן המילוי הממוצע מראה אם הטופס ארוך מדי לפנייה ראשונה.',
 },
 {
 label: 'טפסי שירות לקוחות והחזרים',
 description: 'תגובות חלקיות מראות עד איפה הגיעו לקוחות שלא שלחו את הבקשה, כדי לפשט בדיוק את החלק הזה.',
 },
 {
 label: 'טפסי גיוס עובדים',
 description: 'אחוז השלמה נמוך וזמן מילוי ארוך הם סימן לקצר את הטופס או לפצל אותו לעמודים.',
 },
 {
 label: 'סקרי NPS ומשוב לקוחות',
 description: 'סיכום התשובות לכל שאלה זמין בכל המסלולים, כולל סכומים ופילוחים לשדות מספריים ומחושבים.',
 },
 {
 label: 'טפסי הרשמה למוסדות חינוך',
 description: 'פילוח המכשירים מראה כמה הורים פותחים את ההרשמה בטלפון, כדי לבדוק אותה קודם כל שם.',
 },
 {
 label: 'טפסי לידים בעמותות ובגיוס תרומות',
 description: 'פילוח המקורות מראה אם הפונים הגיעו מפייסבוק, מגוגל או מקישור ישיר.',
 },
]

const analyticsTemplates = [
 {
 label: 'טופס יצירת קשר',
 description: 'טופס פניות לאתר עסקי בעברית, מוכן לשיתוף ולהטמעה.',
 to: '/templates/client-inquiry-service-request-form-template',
 },
 {
 label: 'טפסי הרשמה לאירועים',
 description: 'תבניות להרשמה לוובינרים, לכנסים ולמפגשים.',
 to: '/templates/types/event_registration_forms',
 },
 {
 label: 'טפסי לידים לקמפיין',
 description: 'תבניות קצרות לאיסוף לידים. פרמטרי UTM מהקישור נשמרים עם הליד.',
 to: '/templates/types/lead_generation_forms',
 },
 {
 label: 'סקר משוב לקוחות',
 description: 'סקר שביעות רצון. סיכום התשובות לכל שאלה זמין בכל המסלולים.',
 to: '/templates/customer-feedback-and-survey-form-template',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'טפסים מרובי עמודים',
 description: 'פיצול טופס ארוך לעמודים עם פס התקדמות.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'שמירה והמשך מילוי מאוחר',
 description: 'משיבים עוצרים באמצע? השמירה האוטומטית מאפשרת להם לחזור לאותו קישור באותו דפדפן ולהמשיך. מבייסיק הם יכולים גם לקבל במייל קישור להמשך מכל מכשיר.',
 to: '/features/save-and-resume',
 },
 {
 label: 'שיתוף פעולה בצוות',
 description: 'עובדים עם הצוות על הטפסים והתגובות, עם הרשאות לפי תפקיד. הזמנת חברי צוות מ-Basic.',
 to: '/features/team-collaboration',
 },
 {
 label: 'לוגיקה מותנית',
 description: 'הצגה והסתרה של שדות לפי תשובות — מקצרת את הטופס לכל ממלא ספציפית.',
 to: '/features/conditional-logic',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'חיבור התגובות ל-Google Sheets, Make, Webhook או Slack (מ-Basic). ל-CRM מחברים דרך Webhook או Make.',
 to: { name: 'integrations' },
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'המחולל האוטומטי של Formy בעברית — מתחילים מטופס שכבר בנוי טוב.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'סיכומי תגובות בכל מסלול, גם ב-Free; לשונית האנליטיקה מ-Basic.',
 to: { name: 'pricing', state: { ref: 'features_form_analytics_related' } },
 },
]

const faqItems = [
 {
 question: 'מה זה בעצם אנליטיקה לטפסים, ובמה היא שונה מ-Google Analytics?',
 answer: 'אנליטיקה לטפסים סופרת מה קורה סביב טופס אחד: כמה פעמים נפתח, כמה תגובות נשלחו, מה היחס ביניהן, כמה זמן לקח למלא ומאיפה הגיעו המבקרים. Google Analytics מודד את האתר כולו, וכדי שימדוד טופס צריך לחבר אותו ולוודא שאירוע השליחה נמדד. ב-Formy הספירה מובנית בכל טופס, ומ-Basic ומעלה רואים אותה בלשונית "אנליטיקה".',
 },
 {
 question: 'האם צריך להתקין משהו, להוסיף סקריפט או לחבר Google Tag Manager?',
 answer: 'לא. הספירה מובנית בכל טופס ופועלת מהצפייה הראשונה, בלי סקריפט נוסף, בלי GTM ובלי dataLayer. במסלול Basic ומעלה נכנסים ללשונית "אנליטיקה" של הטופס ורואים את הנתונים בעברית.',
 },
 {
 question: 'אילו מדדים מקבלים לכל טופס?',
 answer: 'מ-Basic ומעלה: צפיות, תגובות, אחוז השלמה (תגובות חלקי צפיות) וזמן מילוי ממוצע; גרף יומי לטווח תאריכים שבוחרים, עם קו לתגובות חלקיות כשהן מופעלות; ופילוח של הצפיות לפי מקור, מכשיר, דפדפן, מערכת הפעלה ומדינה. פרמטרי UTM לא מוצגים בגרף: הם נשמרים עם התגובה ומופיעים בטבלה ובייצוא.',
 },
 {
 question: 'מהו אחוז השלמה טוב לטופס?',
 answer: 'אין מספר אחד שמתאים לכל טופס. טופס יצירת קשר, טופס הרשמה וטופס הזמנה מתנהגים אחרת, וגם מקור התנועה משנה. ההשוואה שכדאי לעשות היא של הטופס מול עצמו: משנים דבר אחד, ובודקים בגרף אם אחוז ההשלמה עלה.',
 },
 {
 question: 'איך יודעים באיזה שדה ממלאים עוצרים?',
 answer: 'מפעילים בטופס שמירה של תגובות חלקיות (מ-Basic). מי שהתחיל למלא ועזב לפני השליחה נשמר כתגובה חלקית עם מה שכבר מילא, ובטבלת התגובות אפשר לסנן רק אותן. Formy לא מדרגת את השדות אוטומטית, אבל כמה תגובות חלקיות מראות איפה רובן נעצרות: אולי השדה לא הכרחי, אולי ההוראה בו לא ברורה, אולי המקלדת בטלפון לא מתאימה לו.',
 },
 {
 question: 'מה נשמר על מי שצופה בטופס?',
 answer: 'בכל צפייה נשמרים סוג המכשיר, הדפדפן, מערכת ההפעלה, המדינה והאתר שממנו הגיעו. המדינה נקבעת לפי כתובת ה-IP, והכתובת עצמה לא נשמרת כפי שהיא, אלא כגיבוב שמתחלף כל יום. Meta Pixel, Google Analytics או Google Tag Manager שתחברו לטופס נטענים רק אחרי שהממלא מסכים.',
 },
 {
 question: 'אפשר להמשיך להשתמש ב-Google Analytics או ב-GTM לצד Formy?',
 answer: 'כן. מ-Basic אפשר לחבר לטופס את Meta Pixel או Google Analytics, ואת Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות. הקוד נטען רק אחרי שהממלא מסכים, ובכל שליחה נשלח אירוע: Lead ב-Meta ו-form_submit ב-Google. בטופס שמוטמע באתר אחר הקוד הזה לא נטען; שם מאזינים לשליחה דרך ה-SDK של Formy ומעבירים אותה ל-GTM של האתר.',
 },
 {
 question: 'איך פילוח מובייל מול דסקטופ עוזר לשפר את הטופס?',
 answer: 'מ-Basic, הפילוח מראה מאיזה מכשיר נפתח הטופס: טלפון, מחשב או טאבלט. אם רוב הצפיות מגיעות מטלפונים, כדאי לבדוק את הטופס קודם כל בטלפון: שהשדות נכנסים במסך, שנפתחת המקלדת המתאימה ושכפתור השליחה נראה. הפילוח סופר צפיות, ולכן הוא לא מחשב אחוז השלמה נפרד לכל מכשיר.',
 },
 {
 question: 'איך מעבירים את הנתונים ל-CRM, ל-Excel או למערכת ניהול לקוחות?',
 answer: 'מלשונית "תגובות" מייצאים את התגובות לקובץ CSV או Excel, כולל עמודות UTM. ל-CRM כמו HubSpot, Salesforce, Pipedrive, Zoho או monday מחברים Webhook או Make ומגדירים שם את המיפוי וההרשאות.',
 },
 {
 question: 'יש מסלול חינמי לאנליטיקה לטפסים?',
 answer: 'סיכומי תגובות לפי שאלה זמינים בכל המסלולים, כולל Free. לשונית האנליטיקה, עם צפיות, אחוז השלמה ומקורות תנועה, היא יכולת נפרדת שזמינה מ-Basic ומעלה, לא ב-Free או ב-Lite. אין צורך לשדרג רק כדי לקרוא את התשובות או לצפות בסיכומים שלהן.',
 },
 {
 question: 'מה הצעד הראשון לשיפור אחוז ההשלמה?',
 answer: 'לקצר. כל שדה שלא חייבים בפנייה הראשונה אפשר לבקש אחר כך. אחרי שקיצרתם, פצלו טופס ארוך לעמודים עם פס התקדמות, החליפו תוויות לא ברורות, ודאו שכפתור השליחה בולט בטלפון, ואז בדקו בגרף מה השתנה.',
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
 ogImageAlt: () => `${appName.value} — אנליטיקה לטפסים בעברית: צפיות, אחוז השלמה ופילוח לפי מקור ומכשיר`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'אנליטיקה לטפסים', url: '/features/form-analytics' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'fa-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'אנליטיקה לטפסים בעברית — צפיות, אחוז השלמה ומקורות תנועה',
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
 { '@type': 'Thing', name: 'אנליטיקה לטפסים' },
 { '@type': 'Thing', name: 'אחוז השלמה' },
 { '@type': 'Thing', name: 'אופטימיזציה של טופס' },
 { '@type': 'Thing', name: 'מקורות תנועה' },
 ],
 mentions: analyticsTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fa-software-jsonld',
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
 key: 'fa-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'אנליטיקה לטפסים מקוונים בעברית',
 name: `${appName.value} — אנליטיקה לטפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, סוכנויות שיווק, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Form Analytics',
 serviceOutput: [
 'צפיות ותגובות לכל טופס (מ-Basic)',
 'אחוז השלמה (מ-Basic)',
 'זמן מילוי ממוצע (מ-Basic)',
 'פילוח צפיות לפי מקור, מכשיר ומדינה (מ-Basic)',
 'פרמטרי UTM עם התגובה',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות אנליטיקה לטפסים',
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
 key: 'fa-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מתחילים למדוד אנליטיקה לטפסים בעברית עם ${appName.value}`,
 description: 'תהליך 4 שלבים להפעלת אנליטיקה לטופס בעברית: יוצרים טופס, מפרסמים, פותחים את לשונית האנליטיקה ומשפרים לפי הנתונים.',
 inLanguage: 'he-IL',
 totalTime: 'PT5M',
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
 key: 'fa-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות אנליטיקה לטפסים ב-Formy',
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
 key: 'fa-metrics-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#metrics-list`,
 name: 'מדדי אנליטיקה לכל טופס ב-Formy, מ-Basic ומעלה',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: metrics.length,
 itemListElement: metrics.map((metric, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: metric.title,
 description: metric.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fa-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#analytics-templates`,
 name: 'תבניות טפסים מומלצות לאנליטיקה',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: analyticsTemplates.length,
 itemListElement: analyticsTemplates.map((template, index) => ({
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
 key: 'fa-faq-jsonld',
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
