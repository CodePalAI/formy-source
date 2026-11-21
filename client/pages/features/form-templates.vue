<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">תבניות טפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · מאגר תבניות טפסים בעברית
 </p>
 <h1
 id="ft-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 מאגר תבניות טפסים בעברית — מוכנות לשימוש, בלי לבנות מאפס
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עשרות תבניות טפסים בעברית לעוסקים, חברות, עמותות ומוסדות חינוך בישראל: יצירת קשר, הרשמה לאירוע, הסכם עבודה, משוב לקוחות, קליטת עובד, אישור הורים, NDA, הצעת מחיר ועוד. בוחרים תבנית, יוצרים ממנה טופס בקליק, עורכים בעברית ושולחים את הקישור, בלי מתכנת.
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
 :to="{ name: 'templates', state: { ref: 'features_form_templates_hero' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 עיון במאגר התבניות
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
 height="1016"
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
 aria-labelledby="ft-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה תבניות בעברית</p>
 <h2 id="ft-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 במקום טופס Word שעובר במייל: טופס דיגיטלי שמתחיל מתבנית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס Word שעובר בין מיילים קשה למלא בטלפון, ואת התשובות צריך לרכז ידנית. בתבנית של Formy השאלות כבר כתובות בעברית, הטופס מוצג מימין לשמאל עם הודעות שגיאה בעברית, וכל תגובה נשמרת בטבלה אחת. אפשר להוסיף שדה חתימה ולהוריד כל תגובה כ-PDF.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 אין תבנית שמתאימה, ויש לכם כבר את טופס ה-Word או ה-PDF שלכם? אפשר
 <NuxtLink to="/features/paper-form-to-digital" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">להמיר אותו לטופס מקוון עם AI</NuxtLink>,
 ולבדוק את הטיוטה מול המקור לפני הפרסום.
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

 <!-- Why Hebrew vs alternatives -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-comparison-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">תבנית, Word או טופס מאפס</p>
 <h2 id="ft-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה תבנית מוכנה חוסכת לכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס בעברית הוא יותר מכיוון כתיבה. ב-Formy גם סדר הכפתורים, הודעות השגיאה ולוח השנה מותאמים לעברית, תאריך מוצג כיום/חודש/שנה, ושדה הטלפון נפתח עם הקידומת של ישראל. גם ה-PDF של כל תגובה יוצא בעברית.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in comparisonPoints"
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

 <!-- Categories -->
 <section
 id="categories"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-categories-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">קטגוריות תבניות</p>
 <h2 id="ft-categories-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות לפי סוג הטופס — מה אתם רוצים שהלקוח ימלא?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כל קטגוריה מובילה לתבניות מוכנות בעברית, עם שאלות ושדות חובה שכבר מוגדרים. בוחרים את הקטגוריה הקרובה למקרה השימוש, פותחים תבנית ומתאימים אותה לעסק.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="category in categories"
 :key="category.label"
 class="rounded-lg border border-ink-100 bg-white shadow-sm t-fast hover:shadow-pop"
 >
 <NuxtLink :to="category.to" class="group block h-full rounded-lg p-6">
 <h3 class="text-lg font-bold text-brand-700 group-hover:text-brand-800">{{ category.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ category.description }}</p>
 <p class="mt-3 text-sm font-semibold text-ink-700">
 דוגמאות:
 <span class="font-normal text-ink-600">{{ category.examples }}</span>
 </p>
 </NuxtLink>
 </li>
 </ul>
 </div>
 </section>

 <!-- Highlighted templates -->
 <section
 id="popular"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-popular-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות נבחרות</p>
 <h2 id="ft-popular-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות נבחרות מהמאגר, מוכנות לעבודה בעברית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כמה מהתבניות השימושיות במאגר: ליד חדש, קליטת עובד, משוב לקוחות, אישור הורים, פניית שירות, תלונת לקוח, בקשת חופשה והרשמה לניוזלטר. כל תבנית כתובה בעברית ומוכנה לפרסום. שדה חתימה מוסיפים כשצריך, ואת כל תגובה אפשר להוריד כ-PDF.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="template in highlightedTemplates"
 :key="template.slug"
 class="flex flex-col rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <div class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 <UIcon :name="template.icon" class="h-5 w-5" />
 </div>
 <div class="min-w-0">
 <h3 class="text-base font-bold text-ink-950">
 <NuxtLink :to="`/templates/${template.slug}`" class="hover:text-brand-700">{{ template.title }}</NuxtLink>
 </h3>
 <p class="mt-1 text-xs font-medium text-ink-500">{{ template.audience }}</p>
 </div>
 </div>
 <p class="mt-4 text-sm leading-6 text-ink-600">{{ template.description }}</p>
 <ul class="mt-4 space-y-1.5 text-sm text-ink-700">
 <li
 v-for="bullet in template.bullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 <NuxtLink
 :to="`/templates/${template.slug}`"
 class="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:text-brand-800"
 >
 לתבנית
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 </li>
 </ul>
 </div>
 </section>

 <!-- Industries -->
 <section
 id="industries"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-industries-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות לפי תעשייה</p>
 <h2 id="ft-industries-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות טפסים לפי ענף — חינוך, בריאות, מסחר, נדל״ן ומוסדות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בכל ענף יש מונחים ותהליכים משלו. בחרו את תחום הפעילות ותגיעו לתבניות שנבחרו לו, בעברית.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="industry in industries"
 :key="industry.label"
 class="rounded-lg border border-ink-100 bg-white shadow-sm t-fast hover:shadow-pop"
 >
 <NuxtLink :to="industry.to" class="group block h-full rounded-lg p-6">
 <h3 class="text-lg font-bold text-brand-700 group-hover:text-brand-800">{{ industry.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ industry.description }}</p>
 </NuxtLink>
 </li>
 </ul>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="ft-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מהתבנית הראשונה ועד הטופס הראשון שנשלח — בארבעה שלבים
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
 <!-- Before copying a template: its page says what its form is built with
 (SEO + GEO plan item #10). A real screenshot; the phone shot below 640px. -->
 <figure class="mx-auto mt-12 max-w-4xl" data-testid="ft-built-with-figure">
 <picture>
 <source
 media="(max-width: 639px)"
 :srcset="publicAssetUrl(builtWithShots.phone.webp)"
 type="image/webp"
 :width="builtWithShots.phone.width"
 :height="builtWithShots.phone.height"
 >
 <source
 media="(max-width: 639px)"
 :srcset="publicAssetUrl(builtWithShots.phone.jpg)"
 type="image/jpeg"
 :width="builtWithShots.phone.width"
 :height="builtWithShots.phone.height"
 >
 <CaptureSources
 :jpg="builtWithShots.desktop.jpg"
 :webp="builtWithShots.desktop.webp"
 sizes="(min-width: 944px) 896px, calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(builtWithShots.desktop.jpg)"
 :alt="builtWithShots.alt"
 :width="builtWithShots.desktop.width"
 :height="builtWithShots.desktop.height"
 class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ builtWithShots.caption }}</figcaption>
 </figure>
 </div>
 </section>

 <!-- Customization -->
 <section
 id="customization"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-customization-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מה אפשר לשנות בתבנית</p>
 <h2 id="ft-customization-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבנית היא נקודת התחלה — לא כלוב
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כל תבנית ב-Formy פתוחה לעריכה מלאה: שדות, ניסוחים, צבעים, פונט עברי, לוגו, לוגיקה מותנית, מסך תודה, אינטגרציות וכל מה שהופך טופס כללי לטופס של העסק שלכם.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in customization"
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

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="ft-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות לעוסקים, חברות, עמותות ומוסדות חינוך בישראל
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

 <!-- Related links -->
 <section
 class="px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="ft-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="ft-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ft-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ft-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על תבניות טפסים ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ft-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ft-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להתחיל מתבנית במקום מאפס — בעברית?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בוחרים תבנית מוכנה מהמאגר ושולחים את הטופס הראשון לוואטסאפ, למייל או באתר בעוד דקות בודדות.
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
 :to="{ name: 'templates', state: { ref: 'features_form_templates_final' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
 >
 עיון בכל התבניות
 </NuxtLink>
 </div>
 </div>
 </section>
 </div>
</template>

<script setup>
import { FEATURE_HERO_SCREENSHOTS } from '~/data/seo/feature-hero-screenshots.js'
import { TEMPLATE_BUILT_WITH_SCREENSHOTS } from '~/data/seo/template-built-with-screenshots.js'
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
const customDomainsEntitlement = computed(() => (customDomainsEnabled.value ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור לבדה.' : ''))
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/form-templates` : '/features/form-templates'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const builtWithShots = TEMPLATE_BUILT_WITH_SCREENSHOTS
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/form-templates']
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
 return { to: { name: 'forms-create', query: { ref: 'features_form_templates' } }, label: 'בחירת תבנית והתחלה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_form_templates' } }, label: 'כניסה ובחירת תבנית' }
 }
 return { to: { name: 'register', query: { ref: 'features_form_templates' } }, label: 'התחלה בחינם עם תבנית' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_form_templates_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_form_templates_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `תבניות טפסים בעברית | מאגר טפסים מוכנים לעסקים | ${appName.value}`)
const seoDescription = computed(() => `עשרות תבניות טפסים בעברית: יצירת קשר, הרשמה לאירוע, הסכם עבודה, משוב לקוחות, קליטת עובד, אישור הורים, NDA והצעת מחיר. עורכים תבנית מוכנה ומפרסמים בקישור.`)
const seoKeywords = 'תבניות טפסים, תבנית טופס, מאגר טפסים, טפסים מוכנים, תבניות טפסים בעברית, טפסים בעברית, תבנית טופס יצירת קשר, תבנית טופס הרשמה, תבנית טופס משוב, תבנית NPS, טופס קליטת עובד, תבנית חוזה עבודה, תבנית NDA, תבנית אישור הורים, תבנית הצהרת בריאות, תבנית בקשת הצעת מחיר, תבנית טופס הזמנה, חלופה ל-Google Forms בעברית, Formy תבניות, תבניות טפסים בחינם'

const heroProof = [
 'עשרות תבניות מוכנות',
 'שדה טלפון ישראלי',
 'חתימה דיגיטלית ו-PDF',
 'אינטגרציות מובנות',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'categories', label: 'קטגוריות' },
 { id: 'popular', label: 'תבניות נבחרות' },
 { id: 'industries', label: 'תעשיות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'customization', label: 'התאמה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'התחלה תוך דקות, לא ימים',
 description: 'בוחרים תבנית, משכפלים בקליק לחשבון שלכם ועורכים בעברית בעורך הוויזואלי. הטופס הראשון שלכם מוכן לפרסום באותו יום.',
 },
 {
 icon: 'i-lucide-flag',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'מותאם לעסק ישראלי',
 description: 'שדה טלפון עם הקידומת של ישראל, תאריך בפורמט יום/חודש/שנה, לוח שנה בעברית ושדה חתימה שאפשר להוסיף לכל טופס.',
 },
 {
 icon: 'i-lucide-layers',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מאגר מסודר לפי סוג ותחום',
 description: 'התבניות מסודרות לפי סוג טופס ולפי תחום פעילות: יצירת קשר, הרשמה, גיוס, משוב, NDA, אישור הורים, הצעת מחיר ועוד.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'נגישות ופרטיות מובנות',
 description: 'התבניות משתמשות בתשתית ה-RTL וברכיבי הליבה של Formy. התאמת התוכן, המיתוג, הפרטיות והנגישות נשארת חלק מבדיקת הטופס הסופי.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'מוכנות לאוטומציה ול-CRM',
 description: 'מחברים את הטופס להתראה במייל, ל-Google Sheets ול-Webhooks בכל המסלולים, ול-Slack מ-Basic. מערכות CRM מתחברות דרך Webhook או Make.',
 },
]

const comparisonPoints = [
 {
 title: 'תבנית של Formy',
 description: 'טופס בעברית שנפתח בעורך עם שאלות ושדות חובה מוכנים. משנים מה שצריך, מוסיפים חתימה כשצריך ומפרסמים בקישור, באתר או בקוד QR.',
 },
 {
 title: 'טופס PDF להדפסה',
 description: 'מדפיסים, ממלאים בכתב יד, סורקים ושולחים. כתב יד לא תמיד קריא, ואת הפרטים מקלידים מחדש.',
 },
 {
 title: 'טופס Word במייל',
 description: 'הלקוח מוריד, ממלא ושולח חזרה במייל. אין בדיקה ששדות החובה מולאו, והתשובות לא מתרכזות בטבלה אחת.',
 },
 {
 title: 'טופס מקוון שבונים מאפס',
 description: 'אפשרי, אבל לוקח זמן. בתבנית השאלות והניסוחים כבר כתובים, ונשאר להתאים אותם לעסק שלכם.',
 },
]

const categories = [
 {
 label: 'טפסי יצירת קשר וליד חדש',
 description: 'איסוף פרטי לקוח פוטנציאלי ופניות שירות, והעברה ל-CRM דרך Webhook או מערכת מתווכת.',
 examples: 'פנייה לתמיכה, בקשת שירות, ליד למכירות, עדכון פרטי לקוח.',
 to: '/templates/types/contact_forms',
 },
 {
 label: 'טפסי הרשמה ואירועים',
 description: 'הרשמה לסדנה, להדרכה או לאירוע, ואישורי הגעה.',
 examples: 'סדנה מקצועית, אירוע עסקי, אישור הגעה לטקס, מפגש מחזור.',
 to: '/templates/types/event_registration_forms',
 },
 {
 label: 'טפסי משוב לקוחות',
 description: 'סקר שביעות רצון לקוחות ומשוב על השירות.',
 examples: 'סקר שביעות רצון, משוב אחרי שירות.',
 to: '/templates/types/customer_feedback_forms',
 },
 {
 label: 'טפסי משאבי אנוש וגיוס',
 description: 'הגשת מועמדות, קליטת עובד, הסכם עבודה, הערכת ביצועים וראיון עזיבה.',
 examples: 'הגשת מועמדות, קליטת עובד, השאלת ציוד מחשוב, החזר הוצאות.',
 to: '/templates/types/employment_forms',
 },
 {
 label: 'טפסי חוזים והסכמות',
 description: 'הצהרות בריאות, אישורי הורים, הסכמה לצילום ולפרסום והסכמי שירות.',
 examples: 'הצהרת בריאות, אישור הורים לטיול, הסכמה לפרסום תמונות, הסכם תחזוקה.',
 to: '/templates/types/consent_forms',
 },
 {
 label: 'טפסי הזמנה ותשלום',
 description: 'הזמנת מוצר או בקשת הצעת מחיר, ומעבר לעמוד התשלום שלכם אחרי השליחה. מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם.',
 examples: 'הצעת מחיר, השכרת ציוד לאירוע, הזמנה סיטונאית, רכישת מוצרים.',
 to: '/templates/types/order_forms',
 },
 {
 label: 'טפסי תלונה ושירות לקוחות',
 description: 'תלונות לקוחות והסלמת תלונה לטיפול.',
 examples: 'תלונת לקוח, הסלמת תלונה.',
 to: '/solutions/customer-service-forms',
 },
 {
 label: 'טפסי הזמנת תור וביקור',
 description: 'קביעת תור, הזמנת ביקור ורישום לפגישת ייעוץ; סנכרון ליומן ותזכורות דורשים Webhook או מערכת מתווכת.',
 examples: 'תור לטיפול ברכב, נסיעת מבחן, ייעוץ רפואי מרחוק, פגישת הורים ומורים.',
 to: '/templates/types/appointment_forms',
 },
 {
 label: 'טפסי הערכה ומשוב',
 description: 'הערכת עובדים, משוב על הדרכות, הערכת קורסים ותצפית בשיעור.',
 examples: 'הערכת ביצועים, משוב על הדרכה, הערכת קורס, ראיון עזיבה.',
 to: '/templates/types/evaluation_forms',
 },
]

const highlightedTemplates = [
 {
 slug: 'sales-lead-capture-form-template',
 title: 'תבנית טופס ליד חדש למכירות',
 audience: 'יזמים, אנשי מכירות, סוכנויות',
 description: 'פנייה עסקית ראשונה: שם, אימייל ותיאור הצורך הם שדות חובה, וחברה, טלפון, תקציב ומקור הפנייה הם רשות. פרמטרי UTM שבקישור נשמרים עם התגובה.',
 icon: 'i-lucide-target',
 bullets: ['שם, אימייל, טלפון וחברה', 'מקור הפנייה: אתר, המלצה, פרסום ממומן או אחר', 'העברה ל-CRM דרך Webhook או Make'],
 },
 {
 slug: 'employee-onboarding-form-template',
 title: 'טופס קליטת עובד חדש',
 audience: 'מעסיקים, מנהלי משאבי אנוש, חשבי שכר',
 description: 'פרטי קשר, תפקיד, תאריך התחלה וחשבון בנק לשכר של עובד חדש, ללא חתימה. טופס 101 נשאר בטופס הרשמי או במערכת מאושרת.',
 icon: 'i-lucide-user-plus',
 bullets: ['שדות רשות שאפשר להסיר לפני פרסום', 'הגשה נפרדת לכל עובד', 'הסכם עבודה ואישור נהלים כטפסים נפרדים'],
 },
 {
 slug: 'customer-feedback-and-survey-form-template',
 title: 'תבנית משוב וסקר לקוחות',
 audience: 'מנהלי שירות, מנהלי שיווק',
 description: 'דירוג של החוויה הכוללת, שאלת המלצה בסולם 1 עד 5 ושתי שאלות פתוחות: מה אהבו ומה כדאי לשפר.',
 icon: 'i-lucide-message-square-heart',
 bullets: ['דירוג בכוכבים, מ-1 עד 5', 'צירוף צילום מסך או קובץ, מ-Lite', 'חיבור ל-Google Sheets בכל המסלולים'],
 },
 {
 slug: 'field-trip-permission-slip-form-template',
 title: 'אישור הורים לטיול / פעילות',
 audience: 'בתי ספר, גני ילדים, תנועות נוער',
 description: 'פרטי התלמיד והטיול, פרטי ההורה, אנשי קשר לשעת חירום, מידע רפואי, הסכמה לרחצה ולצילום, ואישור השתתפות עם חתימת הורה.',
 icon: 'i-lucide-school',
 bullets: ['מקום לאלרגיות ולתרופות קבועות', 'חתימת הורה או אפוטרופוס', 'PDF של כל אישור לתיק התלמיד'],
 },
 {
 slug: 'customer-support-and-inquiry-form-template',
 title: 'תבנית פנייה לתמיכה ולבירורים',
 audience: 'מוקדי שירות, צוותי IT, ספקי SaaS',
 description: 'פנייה לשירות או לתמיכה: נושא, פירוט הפנייה וקבצים מצורפים (מ-Lite), יחד עם שם, אימייל וטלפון.',
 icon: 'i-lucide-life-buoy',
 bullets: ['נושא ופירוט הפנייה', 'צירוף צילום מסך או קובץ, מ-Lite', 'התראה ב-Slack מ-Basic; Jira דרך Webhook או Make'],
 },
 {
 slug: 'customer-complaint-form-template',
 title: 'תבנית תלונת לקוח',
 audience: 'שירות לקוחות, מנהלי איכות',
 description: 'תלונה מסודרת: פרטי קשר, מספר הזמנה, פירוט התלונה וקבצים מצורפים (מ-Lite). כל תלונה נשמרת בטבלת התגובות של הטופס.',
 icon: 'i-lucide-message-square-warning',
 bullets: ['מספר הזמנה ופירוט התלונה', 'צירוף צילום מסך או חשבונית, מ-Lite', 'התראה במייל על כל תלונה חדשה'],
 },
 {
 slug: 'leave-request-form-template',
 title: 'תבנית בקשת חופשה',
 audience: 'משאבי אנוש, מנהלי צוותים',
 description: 'בקשת היעדרות: שם העובד, סוג ההיעדרות, תאריך התחלה ותאריך סיום, וסיבת הבקשה.',
 icon: 'i-lucide-calendar-clock',
 bullets: ['חופשה שנתית, מחלה או חופשה אישית', 'התראה במייל על כל בקשה חדשה', 'יומן דרך Webhook או Make'],
 },
 {
 slug: 'newsletter-subscription-and-updates-preferences-template',
 title: 'תבנית הרשמה לרשימת תפוצה',
 audience: 'שיווק דיגיטלי, מנהלי תוכן',
 description: 'הרשמה לניוזלטר עם תחומי עניין ושפה מועדפת, ובעמוד השני בחירה נפרדת לכל סוג עדכון. חיבור לכלי דיוור דורש Webhook או מערכת מתווכת.',
 icon: 'i-lucide-mail-plus',
 bullets: ['תיבת סימון נפרדת לכל סוג דיוור', 'בחירת תחומי עניין', 'כלי דיוור דרך Webhook או Make'],
 },
]

const industries = [
 { label: 'חינוך והדרכה', description: 'הרשמה לשנה״ל, אישורי הורים, סקרי הורים, הערכת מורים ובחני ידע.', to: '/templates/industries/education_forms' },
 { label: 'בריאות ורפואה', description: 'הצהרות בריאות, טפסי מטופל חדש, סקרי שביעות רצון בקליניקה ואישורי הסכמה לפעולה.', to: '/templates/industries/healthcare_forms' },
 { label: 'מכשור וציוד רפואי', description: 'קריאות שירות ותחזוקת ציוד, דיווח על תקלה במוצר ועל אירוע בטיחות, רישום ספקים ומשוב מצוותים.', to: '/templates/industries/medical_device_forms' },
 { label: 'משאבי אנוש וארגון', description: 'הגשת מועמדות, קליטת עובד, הסכם עבודה, בקשות חופשה ואישורי מדיניות פנים-ארגוניים.', to: '/templates/industries/human_resources_forms' },
 { label: 'נדל״ן, משכירים וועד בית', description: 'פרטי נכס לקראת מודעה, פנייה של מתעניינים, חוזה שכירות, בדיקת מצב דירה, בקשות תיקון וקבלות של ועד הבית.', to: '/templates/industries/real_estate_forms' },
 { label: 'תעשייה וייצור', description: 'פתיחת ספק והזמנת רכש, ביקורת קבלה לחומר נכנס, יומן ייצור ואצוות, דוח אי התאמה ורישום כיול מכשירים.', to: '/templates/industries/manufacturing_forms' },
 { label: 'בנייה וקבלנות', description: 'אפיון לפני הצעת מחיר, הערכת בטיחות ותדריך, יומן עבודה, הוראת שינוי, רשימת ליקויים ואישור ביצוע בחתימת הלקוח.', to: '/templates/industries/construction_forms' },
 { label: 'רכב, מוסכים וצי רכב', description: 'בקשה לטיפול ולנסיעת מבחן, בדיקת רכב, זיכרון דברים למכירת רכב, מסירה והחזרה עם תמונות (מ-Lite), ודיווח נזק ותאונה.', to: '/templates/industries/automotive_forms' },
 { label: 'חנויות וקמעונאות', description: 'קבלת מוצר לתיקון, בריף להזמנת הדפסה, החזרה או החלפה, אישור קבלת משלוח בחתימה וסגירת קופה בסוף משמרת.', to: '/templates/industries/retail_forms' },
 { label: 'גנים ומעונות יום', description: 'בקשת רישום, מידע רפואי ואלרגיות, הסכמה לשימוש בתמונות, הרשאה לאיסוף, דיווח יומי להורים ותיעוד אירוע.', to: '/templates/industries/childcare_forms' },
 { label: 'קייטנות ומחנות קיץ', description: 'בקשת הרשמה, הצהרת בריאות, הרשאה לאיסוף הילד, אישור הורים ליציאה לטיול וגיוס מדריכים.', to: '/templates/industries/summer_camps_forms' },
 { label: 'מסחר מקוון', description: 'הזמנות, בקשות החזר, רישום ללקוחות מועדון ומשוב חוויית קנייה לחנות ישראלית.', to: '/templates/industries/ecommerce_forms' },
 { label: 'ביטוח', description: 'דיווח נזק ותאונה לרכב, בדיקת רכב, פרטי ביטוח בריאות ועדכון פרטי לקוח.', to: '/templates/industries/insurance_forms' },
 { label: 'משפט וייעוץ', description: 'הסכם עבודה אישי והסכם התקשרות למתן שירותים עם חתימה דיגיטלית, בקשה ל-NDA והגשת הצעת חוזה.', to: '/templates/types/legal_forms' },
 { label: 'עמותות וגיוס תרומות', description: 'טפסי תרומה, הצטרפות למתנדבים, הרשמה לאירועי גיוס ועדכוני תורמים בעברית.', to: '/templates/industries/charity_forms' },
 { label: 'אירועים והפקות', description: 'הרשמה לאירוע עסקי ולאירוע התרמה, בקשת דוכן למציגים והגשת תקציר לכנס.', to: '/templates/industries/event_forms' },
 { label: 'ביטחון והגנה', description: 'דיווחי אירוע, בקשות גישה והרשאות, השאלת ציוד, יומן עבודה ורישום ספקים.', to: '/templates/industries/defense_forms' },
]

const workflowSteps = [
 { title: 'מחפשים תבנית', description: 'מחפשים לפי שם, לפי קטגוריה, לפי תעשייה או לפי המטרה: "טופס יצירת קשר", "קליטת עובד", "אישור הורים".' },
 { title: 'משכפלים בקליק', description: 'לחיצה על "שימוש בתבנית" יוצרת ממנה טופס חדש בחשבון שלכם. התבנית המקורית לא משתנה.' },
 { title: 'עורכים בעברית', description: 'משנים שדות, ניסוחים, צבעים ולוגו בעורך הוויזואלי. מוסיפים חתימה דיגיטלית או לוגיקה מותנית לפי הצורך.' },
 { title: 'מפרסמים ומחברים', description: 'מקבלים קישור ייעודי, מטמיעים באתר, מדפיסים QR או שולחים בוואטסאפ. Google Sheets זמין בכל המסלולים ו-Slack מ-Basic; CRM מחברים דרך Webhook או Make.' },
]

const customization = computed(() => [
 {
 title: 'עיצוב ומיתוג',
 description: 'מתאימים את הטופס למותג שלכם כדי שירגיש כמו חלק טבעי מהאתר ולא כמו כלי חיצוני.',
 bullets: ['צבע מותג, לוגו ופונט: Rubik, Heebo או Assistant', 'תמונת כיסוי ומסך תודה משלכם', 'הסרת מיתוג Formy מ-Lite'],
 },
 {
 title: 'שדות ולוגיקה',
 description: 'משנים שדות, סדר וניסוחים, מוסיפים לוגיקה מותנית ושומרים על חוויית מילוי קצרה.',
 bullets: ['הסתרה והצגה לפי תשובות', 'חישוב סכומים ומחירים', 'ולידציה בעברית עם הסברים ברורים'],
 },
 {
 title: 'אינטגרציות בזמן אמת',
 description: 'מחברים את התבנית לכלי העבודה שלכם מבלי לכתוב שורה אחת של קוד.',
 bullets: ['Google Sheets בכל המסלולים; Slack, Discord ו-Telegram מ-Basic', 'Webhooks ל-CRM ו-ERP', 'Make בכל המסלולים, וכלים אחרים דרך Webhook'],
 },
 paymentsEnabled.value
 ? {
 title: 'תשלום וחתימה',
 description: 'מוסיפים תשלום בכרטיס אשראי בתוך הטופס, בחשבון Stripe זכאי, וחתימה דיגיטלית מתועדת לכל הסכם או הרשמה.',
 bullets: ['תשלום חד-פעמי בכרטיס אשראי', 'חתימה דיגיטלית ותיעוד PDF לפי הגדרות הטופס', 'חשבונית מס, הצעת מחיר או חשבון עסקה דרך Morning מ-Basic באישור מייל מ-Morning; קבלה במערכת החשבונות שלכם'],
 }
 : {
 title: 'חתימה ומעבר לתשלום',
 description: 'מוסיפים חתימה דיגיטלית מתועדת לכל הסכם או הרשמה, ואחרי השליחה מעבירים את הלקוח לעמוד התשלום שלכם.',
 bullets: ['חתימה דיגיטלית ותיעוד PDF לפי הגדרות הטופס', 'קישור לתשלום בהודעת התודה בכל המסלולים, או הפניה אוטומטית מ-Lite', 'חשבונית מס, הצעת מחיר או חשבון עסקה דרך Morning מ-Basic באישור מייל מ-Morning; קבלה במערכת החשבונות שלכם'],
 },
 {
 title: 'הפצה והטמעה',
 description: 'בוחרים את הדרך שבה הטופס מגיע ללקוח: קישור, אתר, QR או חלון מוקפץ.',
 bullets: [customDomainsEnabled.value ? 'קישור ייעודי; דומיין משלכם מ-Basic' : 'קישור ייעודי לשיתוף', 'הטמעה ב-WordPress, Wix, Shopify, Webflow', 'יצירת QR להדפסה בסניף או על תפריט'],
 },
 {
 title: 'נגישות ופרטיות',
 description: 'התבניות בנויות מרכיבי הטופס של Formy, עם תוויות לשדות והודעות שגיאה בעברית. את הטופס הסופי בודקים לפני פרסום, כי התוכן והעיצוב משתנים מטופס לטופס.',
 bullets: ['כתובת IP לא נשמרת כברירת מחדל', 'מחיקה אוטומטית של תגובות אחרי תקופה שתבחרו', 'מחיקת תגובה בודדת ויצוא התגובות ל-CSV'],
 },
])

const useCases = [
 { label: 'עוסקים מורשים ופרילנסרים', description: 'טופס יצירת קשר ראשון, בקשת הצעת מחיר וחוזה שירות עם חתימה דיגיטלית. מ-Basic גם חשבונית מס דרך חיבור לחשבונית ירוקה (Morning), באישור מייל מ-Morning.' },
 { label: 'חברות וסטארטאפים', description: 'גיוס לידים, הגשת מועמדות, NDA למועמדים, סקרי שביעות רצון של עובדים וקליטת לקוח B2B.' },
 { label: 'משרדי עורכי דין ורואי חשבון', description: 'פתיחת תיק לקוח, איסוף פרטי מקרה, אישור ייפוי כוח לפעולות עסקיות ושאלון פרופיל חשבונאי.' },
 { label: 'קליניקות, מטפלים ורפואה משלימה', description: 'הצהרות בריאות, טופס מטופל חדש, אישורי טיפול ומשוב לאחר סשן — בעברית, מהמובייל.' },
 { label: 'בתי ספר וגני ילדים', description: 'אישור הורים, הרשמה לחוגים, סקרי הורים, הערכת מורים והסכמת שימוש בתמונות תלמידים.' },
 { label: 'עמותות וארגונים ללא כוונת רווח', description: 'הצטרפות מתנדבים, טפסי תרומה, רישום לאירועי גיוס ועדכוני תורמים לרשימות תפוצה.' },
 { label: 'אירועים והפקות', description: 'הרשמה לאירוע, רישום ספקים, סקר אורחים ובקשת הצעת מחיר לאולמות, מצלמים ו-DJ.' },
 { label: 'נדל״ן וסוכנויות שיווק נכסים', description: 'בקשת מידע על נכס, רישום לפרויקט יזמי, פתיחת תיק לקוח וסקר צרכים לדיירים פוטנציאליים.' },
 { label: 'מסחר מקוון ושירות לקוחות', description: 'טפסי החזר, ביטול עסקה, פתיחת תקלה ומשוב חוויית קנייה לחנות ישראלית.' },
]

const relatedLinks = [
 { label: 'יכולות Formy — סקירה מלאה', description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.', to: { name: 'features' } },
 { label: 'מאגר התבניות המלא', description: 'דפדפו בכל התבניות לפי קטגוריה, לפי תעשייה ולפי מקרה שימוש.', to: { name: 'templates', state: { ref: 'features_form_templates_related' } } },
 { label: 'מדריך: איך יוצרים טופס דיגיטלי', description: 'מדריך שלב-אחר-שלב לבניית טופס בעברית מאפס — שדות, לוגיקה, פרסום ושמירה כתבנית.', to: '/blog/how-to-create-a-form' },
 { label: 'בנייה של טפסים עם AI', description: 'מחולל הטפסים האוטומטי של Formy בעברית — מתארים את המטרה ומקבלים טופס מוכן.', to: '/features/ai-form-builder' },
 { label: 'טפסים מרובי עמודים', description: 'הופכים תבנית ארוכה לטופס רב-שלבי עם פס התקדמות וניווט בין שלבים.', to: '/features/multi-step-forms' },
 { label: 'חתימה דיגיטלית', description: 'הוספת שדה חתימה לכל תבנית, והורדת כל תגובה חתומה כ-PDF.', to: '/features/digital-signature' },
 { label: 'אינטגרציות ואוטומציות', description: 'אימייל, Google Sheets, Slack (מ-Basic), Webhooks ו-Make, ומערכות אחרות דרך Webhook.', to: '/integrations' },
 { label: 'מחירים ומסלולים', description: 'מסלול חינמי להתחלה, ומסלולים בתשלום עם חיוב בשקלים.', to: { name: 'pricing', state: { ref: 'features_form_templates_related' } } },
 { label: 'מדריך: איך למלא טופס 101', description: 'מדריך לחלקי טופס 101, למסמכים לצירוף ולהגשה למעסיק, עם קישור ל-PDF הרשמי.', to: '/templates/form-101#form-101-how-to-fill' },
]

const faqItems = computed(() => [
 {
 question: 'האם תבניות Formy חינמיות?',
 answer: `כן. אפשר לפתוח חשבון חינמי ולהתחיל מתבנית במאגר, לפי מגבלות השדות והיכולות במסלול. לייט מוסיף שדות ללא הגבלה, העלאת קבצים והסרת המיתוג של Formy. בייסיק מוסיף אנליטיקה, חיבורים מתקדמים והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${customDomainsEntitlement.value}`,
 },
 {
 question: 'מה מקבלים בתבנית של Formy?',
 answer: 'טופס בעברית שמוכן לפרסום: השאלות כתובות, שדות החובה מוגדרים, והטופס מוצג מימין לשמאל עם הודעות שגיאה בעברית. אפשר לשנות כל שדה, להוסיף חתימה, להוריד כל תגובה כ-PDF ולפרסם בקישור, באתר או בקוד QR.',
 },
 {
 question: 'אפשר לערוך תבנית באופן מלא או שזה מוגבל?',
 answer: 'תבנית היא נקודת התחלה, לא כלוב. אחרי ששכפלתם תבנית לחשבון שלכם אתם יכולים לערוך הכל: שדות, ניסוחים, סדר עמודים, צבעי מותג, פונט עברי, לוגו, מסך תודה, לוגיקה מותנית, אינטגרציות וגם להוסיף חתימה דיגיטלית אם היא לא קיימת בתבנית.',
 },
 {
 question: 'יש תבניות ל-NDA, לחוזה עבודה או לאישור הורים?',
 answer: 'כן. במאגר יש, בין השאר, הסכם סודיות (NDA), הסכם עבודה אישי, הסכם התקשרות למתן שירותים, אישור הורים לטיול, הצהרת בריאות, טופס קליטת עובד וטופס קליטת לקוח חדש. בדקו בכל תבנית אם יש בה שדה חתימה, והתאימו מסמכים משפטיים לפני שימוש. לטופס 101 יש קישור ל-PDF הרשמי בלבד: Formy אינה מערכת 101 מאושרת.',
 },
 {
 question: 'אפשר להוסיף תשלום בכרטיס אשראי לתבנית?',
 answer: paymentsEnabled.value
 ? 'כן. לכל תבנית של הזמנה, רישום בתשלום או תרומה אפשר להוסיף שדה תשלום חד-פעמי בכרטיס אשראי דרך Stripe, בחשבון זכאי. מגדירים סכום קבוע או מקשרים לשדה סכום בטופס, והלקוח משלם בלי לעזוב את הטופס. מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה להגשה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם, למשל בחיבור דרך Make או Webhook.'
 : 'גבייה בתוך הטופס אינה זמינה כעת באתר. התבנית אוספת את פרטי ההזמנה, ואחרי השליחה הלקוח עובר לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite. מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה להגשה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם, למשל בחיבור דרך Make או Webhook.',
 },
 {
 question: 'אפשר להטמיע תבנית באתר WordPress, Wix או Shopify?',
 answer: 'כן. כל תבנית הופכת לטופס פעיל עם קישור ייעודי ועם קוד הטמעה. אפשר להטמיע את הטופס באתר WordPress, Wix, Shopify, Webflow, Squarespace או באתר מותאם דרך iframe או סקריפט קצר. הטופס מותאם גם למובייל.',
 },
 {
 question: 'התבניות נגישות לפי תקן ישראלי 5568?',
 answer: 'התבניות מספקות נקודת התחלה בעברית וב-RTL ומשתמשות ברכיבי הטופס של Formy. הן אינן אישור עמידה בתקן: תוכן, צבעים, תמונות, סדר שדות והטמעה משתנים בכל טופס ודורשים בדיקה לפני פרסום.',
 },
 {
 question: 'איך התבניות מתחברות ל-CRM, ל-Google Sheets או ל-Slack?',
 answer: 'כל תבנית יכולה לעבוד עם אינטגרציות Formy, כמו אימייל, Google Sheets, Make ו-Webhooks, ומ-Basic גם Slack, Discord ו-Telegram. Notion, monday.com, HubSpot, Salesforce, Pipedrive, Zoho, HiBob וכל מערכת CRM אחרת דורשים Webhook או מערכת מתווכת והגדרה נפרדת.',
 },
 {
 question: 'אפשר ליצור תבנית פרטית שלי לארגון?',
 answer: 'כן. כל טופס אפשר לשמור כתבנית, והיא מופיעה תחת "תבניות הטפסים שלי". התבנית גלויה רק למי שיצר אותה ואינה מופיעה במאגר הציבורי. הזמנת חברי צוות היא יכולת נפרדת: היא מתחילה ב-Basic עם 3 חברים כלולים, ו-Pro כולל 10 ומאפשר סביבות עבודה מרובות.',
 },
 {
 question: 'התבניות תומכות בשפות נוספות חוץ מעברית?',
 answer: 'כן, באנגלית. טופס שכתוב באנגלית מוצג משמאל לימין, עם הודעות מערכת באנגלית. את השאלות ואת טקסט הכפתורים אפשר לכתוב בכל שפה, אבל הודעות המערכת, כמו הודעות שגיאה, מוצגות בעברית או באנגלית בלבד.',
 },
 {
 question: 'כמה זמן לוקח להפעיל תבנית מהמאגר?',
 answer: 'תבנית אפשר לפרסם כמו שהיא: לוחצים על "שימוש בתבנית", עוברים על השדות ומפרסמים. עיצוב, אינטגרציות וחיבור ל-CRM לוקחים עוד קצת זמן. הסכם עבודה או מסמך משפטי אחר כדאי להתאים ולבדוק לפני שליחה.',
 },
 {
 question: 'מה Formy מציעה לעסקים בישראל?',
 answer: 'Formy היא מערכת טפסים בעברית: העורך, הטפסים, הודעות השגיאה וה-PDF בעברית ומימין לשמאל, ושדה הטלפון נפתח עם הקידומת של ישראל. אפשר להוסיף חתימה דיגיטלית לכל טופס. CRM מתחבר דרך Webhook או Make; מ-Basic החיבור לחשבונית ירוקה (Morning) יכול להפיק חשבונית מס, הצעת מחיר או חשבון עסקה אחרי חיבור חשבון Morning באישור מייל מ-Morning. קבלה מפיקים במערכת החשבונות שלכם.',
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
 ogImageAlt: () => `${appName.value} — מאגר תבניות טפסים בעברית, מקוטלג לפי סוג ולפי תעשייה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'תבניות טפסים', url: '/features/form-templates' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ft-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'CollectionPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'מאגר תבניות טפסים בעברית לעסקים בישראל',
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
 { '@type': 'Thing', name: 'תבניות טפסים' },
 { '@type': 'Thing', name: 'מאגר טפסים בעברית' },
 { '@type': 'Thing', name: 'טפסים מוכנים לעסקים' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#template-list` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ft-software-jsonld',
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
 featureList: categories.map((c) => c.label),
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
 key: 'ft-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'מאגר תבניות טפסים בעברית לעסקים בישראל',
 name: `${appName.value} — מאגר תבניות טפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Form Templates',
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'קטגוריות תבניות טפסים',
 itemListElement: categories.map((cat) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: cat.label,
 description: cat.description,
 url: seoOrigin.value ? `${seoOrigin.value}${cat.to}` : cat.to,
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
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ft-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך להתחיל מתבנית טופס בעברית עם ${appName.value}`,
 description: 'תהליך בארבעה שלבים: בוחרים תבנית, משכפלים בקליק לחשבון שלכם, עורכים בעברית בעורך הוויזואלי ומפרסמים את הטופס באתר, בוואטסאפ או ב-QR.',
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
 key: 'ft-categories-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#category-list`,
 name: 'קטגוריות תבניות טפסים בעברית',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: categories.length,
 itemListElement: categories.map((cat, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: cat.label,
 description: cat.description,
 url: seoOrigin.value ? `${seoOrigin.value}${cat.to}` : cat.to,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ft-templates-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#template-list`,
 name: 'תבניות טפסים נבחרות',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: highlightedTemplates.length,
 itemListElement: highlightedTemplates.map((template, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: template.title,
 description: template.description,
 url: seoOrigin.value ? `${seoOrigin.value}/templates/${template.slug}` : `/templates/${template.slug}`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ft-industries-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#industry-list`,
 name: 'תבניות טפסים לפי תעשייה',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: industries.length,
 itemListElement: industries.map((industry, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: industry.label,
 description: industry.description,
 url: seoOrigin.value ? `${seoOrigin.value}${industry.to}` : industry.to,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ft-faq-jsonld',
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
