<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">לוגיקה מותנית</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · לוגיקה מותנית בעברית
 </p>
 <h1
 id="cl-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 לוגיקה מותנית בטפסים &mdash; טופס אחד חכם במקום חמישה טפסים נפרדים
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עם Formy מגדירים <span class="font-semibold">חוקי הצגה והסתרה</span> בלי קוד: שדות שמופיעים רק כשרלוונטי, עמודים שמדלגים על שאלות מיותרות, וניתוב חכם של הלקוח לעמוד התודה המתאים &mdash; הכול בעברית מלאה, ובלי לבנות גרסה נפרדת של הטופס לכל סוג לקוח.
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
 :to="{ name: 'templates', state: { ref: 'features_conditional_logic' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות לטפסים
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
 width="1440"
 height="900"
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
 aria-labelledby="cl-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה לוגיקה מותנית</p>
 <h2 id="cl-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 פחות שדות מיותרים, יותר השלמות &mdash; טופס שמתנהג כמו שיחה אישית עם הלקוח
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס ארוך עם שאלות שלא נוגעות ללקוח מעייף, ואנשים עוזבים באמצע. במקום לבנות טופס נפרד לעוסק, לחברה בע"מ, לעמותה ולהורה, ב-Formy בונים טופס אחד שמשנה את עצמו בזמן אמת לפי התשובות. כל לקוח עונה רק על מה שנוגע לו, וצוות התפעול מקבל מידע נקי בלי שדות ריקים.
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

 <HowToVideoEmbed slug="conditional-logic-show-hide-field" heading="צפו: שאלה שמופיעה רק כשצריך" />

 <!-- Logic types -->
 <section
 id="types"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-types-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">סוגי לוגיקה מותנית</p>
 <h2 id="cl-types-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מהצגה והסתרה של שדה בודד ועד הסתעפות שלמה של תהליך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ב-Formy יש לוגיקה בכל שכבה של הטופס: שדות, מעברי עמוד, הסיום ואינטגרציות. כך בונים מסלול שלם בלי לפצל לטפסים נפרדים.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 חוקי התצוגה נבדקים בדפדפן של הלקוח, ולכן שדות מופיעים ונעלמים מיד, גם במובייל וגם כשהטופס מוטמע באתר WordPress, Wix או Shopify.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="type in logicTypes"
 :key="type.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ type.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ type.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Operators / conditions -->
 <section
 id="operators"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-operators-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תנאים ואופרטורים</p>
 <h2 id="cl-operators-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תנאים לפי סוג השדה, עם "וגם" ו"או", בלי נוסחאות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לכל סוג שדה יש תנאים משלו: טקסט, מספרים, תאריכים, בחירה, תיבות סימון וקבצים. מחברים כמה תנאים עם "וגם" או "או", ומשלבים ביניהם בעזרת קבוצת תנאים. על שדה חתימה אי אפשר להגדיר תנאי.
            תנאי יכול לקרוא גם תוצאה של <NuxtLink to="/features/calculated-fields" class="font-semibold text-brand-700 underline underline-offset-4">שדה מחושב</NuxtLink>, למשל להציג שאלה רק כשהסה״כ עובר סכום מסוים.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="group in operatorGroups"
 :key="group.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ group.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ group.description }}</p>
 <ul class="mt-4 flex flex-wrap gap-2">
 <li
 v-for="op in group.operators"
 :key="op"
 class="rounded-full border border-ink-100 bg-surface-sunken/60 px-3 py-1 text-xs font-medium text-ink-700"
 >
 {{ op }}
 </li>
 </ul>
 </article>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות הלוגיקה</p>
 <h2 id="cl-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כל מה שצריך כדי להפוך טופס סטטי לתהליך חכם &mdash; בלי קוד ובלי If-Else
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

 <!-- Examples -->
 <section
 id="examples"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-examples-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">דוגמאות מהשטח</p>
 <h2 id="cl-examples-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבע דוגמאות מהיומיום של עסקים בישראל
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 הכללים כתובים כמו שמגדירים אותם בעורך: תנאי, ואחריו פעולה.
 </p>
 </div>
 <div class="mt-10 grid gap-6 lg:grid-cols-2">
 <article
 v-for="example in examples"
 :key="example.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">{{ example.tag }}</p>
 <h3 class="mt-2 text-lg font-bold text-ink-950">{{ example.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ example.scenario }}</p>
 <div class="mt-5 rounded-md border border-ink-100 bg-surface-sunken/60 p-4">
 <p class="text-xs font-semibold text-ink-500">החוק בטופס</p>
 <p class="mt-1 text-sm font-medium leading-6 text-ink-800">{{ example.rule }}</p>
 </div>
 <p class="mt-4 text-sm leading-6 text-ink-700">
 <span class="font-semibold text-ink-950">התוצאה:</span> {{ example.outcome }}
 </p>
 </article>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="cl-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים להוסיף לוגיקה מותנית לטופס &mdash; בלי קוד, בלי תוספים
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
 <HelpArticleCallout to="/help/add-conditional-logic" class="max-w-3xl" />
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="cl-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישים נפוצים שעסקים בישראל פותרים בעזרת לוגיקה מותנית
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

 <!-- Comparison -->
 <section
 id="compare"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-compare-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="cl-compare-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 לוגיקה מותנית ב-Formy מול Google Forms
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ב-Google Forms ההסתעפות היא מעבר לקטע לפי תשובה, והיא זמינה רק בשאלות מסוג בחירה מרובה ורשימה נפתחת, לפי <a href="https://support.google.com/docs/answer/141062?hl=en" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800" target="_blank" rel="noopener">מרכז העזרה של Google</a> (נבדק ב-<time :datetime="googleBranchingReadOn">15 באוקטובר 2026</time>). כך עובדת כל נקודה ב-Formy:
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-surface-sunken/60 text-xs uppercase tracking-wider text-ink-500">
 <tr>
 <th scope="col" class="px-4 py-3 font-semibold">יכולת</th>
 <th scope="col" class="px-4 py-3 font-semibold">ב-Formy</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr v-for="row in comparisonRows" :key="row.feature">
					  <th scope="row" class="px-4 py-4 text-end font-semibold text-ink-900">{{ row.feature }}</th>
 <td class="px-4 py-4 font-medium text-emerald-700">{{ row.formy }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Templates -->
 <section
 id="templates"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="cl-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="cl-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתחילים מתבנית ומוסיפים כללים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 במקום לבנות מאפס, מתחילים מתבנית בעברית ומוסיפים לה כללים: שדות לפי תפקיד בקליטת עובד, ניתוב פניות שירות, שאלת המשך בסקר משוב ופילוח בטופס לידים.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in logicTemplates"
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

 <!-- Gallery templates whose form already has conditions (SEO + GEO plan item #10) -->
 <CapabilityTemplates
 capability="conditional-logic"
 :exclude="logicTemplates.map((item) => String(item.to).replace(/^\/templates\//, ''))"
 />

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="cl-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="cl-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="cl-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="cl-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על לוגיקה מותנית בטפסים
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="cl-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="cl-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להפוך את הטופס לתהליך חכם &mdash; בלי לבנות גרסה לכל סוג לקוח?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בוחרים תבנית או יוצרים טופס חדש, ומגדירים את החוק הראשון בבנאי הוויזואלי בעוד דקות בודדות &mdash; בעברית.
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
 :to="{ name: 'pricing', state: { ref: 'features_conditional_logic_final' } }"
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
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'
definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const customDomainsEntitlement = computed(() => (customDomainsEnabled.value ? ' זכאות לדומיין מותאם מתחילה בבייסיק, בכפוף לזמינות בפריסה — רכישת מסלול אינה מפעילה את החיבור.' : ''))
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/conditional-logic` : '/features/conditional-logic'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/conditional-logic']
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
 return { to: { name: 'forms-create', query: { ref: 'features_conditional_logic' } }, label: 'יצירת טופס עם לוגיקה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_conditional_logic' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_conditional_logic' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_conditional_logic_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_conditional_logic_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-20'
// When Google's help page on branching was read (commit 9c74222c1; the H1c decision log keeps the record).
const googleBranchingReadOn = '2026-10-15'

const seoTitle = computed(() => `לוגיקה מותנית בטפסים — הצגת והסתרת שדות לפי תשובות | ${appName.value}`)
const seoDescription = computed(() => `לוגיקה מותנית בטפסים בעברית: הצגה והסתרה של שדות, דילוג עמודים וניתוב חכם לפי תשובות הלקוח, בלי קוד ובלי If-Else. מתחילים בחינם עם Formy.`)
const seoKeywords = 'לוגיקה מותנית, לוגיקה מותנית בטופס, conditional logic, branching logic, skip logic, הצגה והסתרה של שדות, טופס דינמי, שאלות מותנות, סקר מסתעף, טופס חכם בעברית, שאלון מותנה, branching בטפסים, טופס עם תנאים, הסתעפות בטופס, חוקים בטופס, טופס עם If, טופס מותאם אישית, Formy לוגיקה, conditional fields, dynamic form'

const heroProof = [
 'תנאים מרובים עם AND/OR',
 'שדות, עמודים וסיום לפי תשובות',
 'תצוגה חיה בעורך',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'video-conditional-logic-show-hide-field', label: 'סרטון' },
 { id: 'types', label: 'סוגי לוגיקה' },
 { id: 'operators', label: 'תנאים' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'examples', label: 'דוגמאות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'compare', label: 'השוואה' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-git-branch',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'טופס אחד שמתאים את עצמו לכל לקוח',
 description: 'במקום חמישה טפסים נפרדים לעוסק, חברה, עמותה, הורה ועובד — בונים טופס אחד שמתאים את השדות, הניסוח והעמודים לפי התשובות.',
 },
 {
 icon: 'i-lucide-eye-off',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'פחות שדות, יותר השלמות',
 description: 'שדות שלא רלוונטיים לא מופיעים, והלקוח רואה טופס קצר וברור יותר.',
 },
 {
 icon: 'i-lucide-route',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'ניתוב חכם של לקוחות לפי תשובות',
 description: 'אחרי השליחה כל לקוח מקבל הודעת תודה שמתאימה לתשובות שלו. מ-Lite אפשר גם להפנות אותו לעמוד תשלום, ליומן זימון תורים או למסך הסבר.',
 },
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'תגובה מיידית בזמן אמת',
 description: 'חוקי התצוגה נבדקים בדפדפן של הלקוח, ולכן שדות מופיעים ונעלמים מיד, בלי לטעון את העמוד מחדש.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'ולידציה שמשתנה עם החוקים',
 description: 'שדה חובה הופך לאופציונלי כשהוא מוסתר, וחזרה לחובה כשהוא מופיע מחדש — בלי לקוחות תקועים על שדות שלא רואים.',
 },
]

const logicTypes = [
 {
 title: 'הצגה והסתרה של שדה',
 description: 'שדה מוסתר מופיע רק כשהתנאי מתקיים, ונעלם שוב אם הלקוח משנה את התשובה.',
 },
 {
 title: 'דילוג על עמודים',
 description: 'על מעבר עמוד מגדירים "דילוג לעמוד אחר". כשהלקוח לוחץ "הבא", הטופס קופץ קדימה לעמוד שבחרתם ומדלג על מה שלא נוגע לו.',
 },
 {
 title: 'מילוי ערך אוטומטי',
 description: 'כשהתנאי מתקיים, השדה מתמלא בערך קבוע או בערך משדה אחר. בשדה מוסתר הערך נשמר עם התשובה בלי שהלקוח יראה אותו.',
 },
 {
 title: 'סיום לפי התשובות',
 description: 'עד עשרה סיומים מותנים, לכל אחד הודעת תודה משלו. מ-Lite סיום יכול גם להפנות לכתובת אחרת, כמו קישור תשלום או יומן זימון תורים.',
 },
 {
 title: 'שדות חובה מותנים',
 description: 'הופכים שדה לחובה רק כשתנאי מתקיים — "מספר ח.פ" הופך לחובה רק כשבחרו "חברה בע"מ".',
 },
 {
 title: 'הפעלת אינטגרציות מותנית',
 description: 'שולחים Webhook ל-CRM, רושמים שורה ב-Google Sheets או מתריעים ב-Slack (מ-Basic), רק כשהליד עומד בתנאי שהגדרתם.',
 },
]

const operatorGroups = [
 {
 title: 'טקסט, אימייל וטלפון',
 description: 'תנאים על טקסט קצר וארוך, אימייל, טלפון וקישור.',
 operators: ['שווה ל', 'לא שווה ל', 'מכיל', 'לא מכיל', 'מתחיל ב', 'מסתיים ב', 'ריק', 'לא ריק'],
 },
 {
 title: 'מספרים ותאריכים',
 description: 'תנאים על מספרים, דירוג, סולם ותאריכים. טווח, למשל גיל בין 18 ל-30, בונים משני תנאים עם "וגם".',
 operators: ['שווה ל', 'גדול מ', 'קטן מ', 'לפני', 'אחרי', 'בשבוע האחרון', 'בחודש הקרוב', 'ריק'],
 },
 {
 title: 'בחירה, תיבת סימון וקבצים',
 description: 'תנאים על רשימה נפתחת, בחירה מרובה, תיבת סימון ושדה העלאת קבצים.',
 operators: ['שווה ל', 'לא שווה ל', 'מכיל', 'לא מכיל', 'מסומן', 'לא מסומן', 'ריק', 'לא ריק'],
 },
]

const capabilities = [
 {
 title: 'בנאי חוקים ויזואלי בעברית',
 description: 'בוחרים שדה, תנאי ופעולה מתוך רשימות בעברית. לא כותבים קוד ולא נוסחאות.',
 bullets: [
 'תצוגת "אם / אז" ברורה לכל חוק',
 'תצוגה חיה — רואים מיד מה הלקוח יראה',
 'העתקת כלל משדה אחד לשדות אחרים',
 ],
 },
 {
 title: 'תנאים מרובים עם AND ו-OR',
 description: 'אפשר לחבר כמה תנאים על אותו חוק — "וגם" כדי לחייב את כולם, "או" כדי לדרוש לפחות אחד.',
 bullets: [
 'כמה תנאים בכל כלל',
 'קבוצת תנאים בתוך הכלל, כדי לשלב "וגם" ו"או"',
 'בדיקת לוגיקה שמסמנת כלל שבודק שדה שנמחק או שחסר בו ערך',
 ],
 },
 {
 title: 'לוגיקה לכל שכבה של הטופס',
 description: 'כללים פועלים על שדות, על מעברי עמוד, על שדות חובה, על הסיום ועל אינטגרציות.',
 bullets: [
 'הצגה, הסתרה ומילוי ערך בשדה',
 'דילוג קדימה בין עמודים וסיום לפי תשובות',
 'הפעלה מותנית של מיילים, Webhooks ואינטגרציות',
 ],
 },
 {
 title: 'ולידציה דינמית בעברית',
 description: 'שדות חובה משתנים יחד עם החוקים, ולכן הלקוח אף פעם לא תקוע על שדה שלא רואה.',
 bullets: [
 'הסרת חובה משדות מוסתרים',
 'הודעות שגיאה בעברית',
 'שמירה אוטומטית בדפדפן המשיב, ותגובות חלקיות מבייסיק',
 ],
 },
 {
 title: 'תצוגה חיה ותצוגה מקדימה',
 description: 'בודקים את החוקים תוך כדי בנייה, בלי לפרסם, בלי לפתוח עוד טאב ובלי לשלוח טופס לעצמכם.',
 bullets: [
 'בדיקת לוגיקה: כל הכללים בטופס במקום אחד',
 'תצוגה מקדימה במובייל ובמחשב',
 'מילוי לדוגמה שמראה אילו כללים מופעלים',
 ],
 },
]

const examples = [
 {
 tag: 'טופס לידים',
 title: 'פילוח לפי סוג עסק — עוסק, חברה או עמותה',
 scenario: 'טופס יצירת קשר אחד שמתאים את עצמו לעוסק מורשה, לחברה בע"מ ולעמותה — בלי לבנות שלושה טפסים נפרדים.',
 rule: 'אם "סוג ישות" = "חברה בע"מ", הצג שדה "מספר ח.פ" וסמן כחובה. אם "סוג ישות" = "עמותה", הצג שדה "מספר עמותה" וקובץ אישור ניהול תקין (העלאת קבצים מ-Lite).',
 outcome: 'איש המכירות מקבל ליד מסודר עם פרטי הזיהוי הנכונים לכל סוג ישות, בלי לרדוף אחרי מסמכים אחרי הפגישה.',
 },
 {
 tag: 'טופס שירות',
 title: 'ניתוב פניות שירות לפי דחיפות',
 scenario: 'טופס פנייה שמפנה תקלות דחופות ישר לערוץ Slack של תורנות (מ-Basic), ופניות שגרתיות לטיקט רגיל.',
 rule: 'אם "רמת דחיפות" = "תקלה משביתה" וגם "קיבלתי שגיאה" = "כן", שלח התראה ל-Slack #urgent ו-Webhook למערכת הפניות.',
 outcome: 'תקלות קריטיות מגיעות מיד לערוץ התורנות, ופניות רגילות עוברות לתור הרגיל, בלי שמישהו יסנן ידנית.',
 },
 {
 tag: 'סקר NPS',
 title: 'שאלת המשך אחרי ציון נמוך',
 scenario: 'סקר שביעות רצון עם NPS שמבקש סיבה רק ממי שנתן ציון נמוך, ובקשת המלצה רק ממקדמים.',
 rule: 'אם "ציון NPS" קטן מ-7, הצג שדה "מה הסיבה לציון?". אם "ציון NPS" גדול מ-8, הצג בקשה "תכתבו לנו ביקורת ב-Google".',
 outcome: 'מקבלים תובנות איכותיות מלקוחות מאוכזבים והופכים מקדמים לביקורות חיוביות, באותו סקר.',
 },
 {
 tag: 'קליטת עובד',
 title: 'קליטת עובד עם שדות לפי תפקיד',
 scenario: 'קליטת עובד חדש שבה שדות של עבודה מרחוק או ציוד מופיעים רק לפי סוג התפקיד שנבחר.',
 rule: 'אם "אופן העבודה" = "מרחוק", הצג את שאלות הציוד לבית. אם "נדרש רכב" = "כן", הצג את פרטי הרישיון.',
 outcome: 'מנהל ה-HR מקבל טופס קליטה שמכיל רק את מה שנוגע לתפקיד — בלי שדות ריקים ובלי שאלות מיותרות. טופס 101 נשאר בטופס הרשמי או במערכת מאושרת.',
 },
]

const workflowSteps = [
 {
 title: 'בוחרים את השדה או העמוד',
 description: 'פותחים בעורך את השדה או את מעבר העמוד, ונכנסים ל"לוגיקה מתקדמת".',
 },
 {
 title: 'מגדירים את התנאי בעברית',
 description: 'בוחרים שדה מקור, אופרטור (שווה, גדול מ, מכיל וכו׳) וערך השוואה — במשפט פשוט בעברית, בלי קוד.',
 },
 {
 title: 'מוסיפים תנאים נוספים אם צריך',
 description: 'מצרפים תנאי נוסף עם "וגם" או "או", ובוחרים את הפעולה: להציג, להסתיר, לחייב, למלא ערך או לדלג לעמוד.',
 },
 {
 title: 'בודקים בתצוגה החיה ומפרסמים',
 description: 'משתמשים בתצוגה המקדימה כדי לוודא שהחוק פועל כצפוי במובייל ובמחשב, ומפרסמים את הטופס לקהל.',
 },
]

const useCases = [
 {
 label: 'טפסי לידים עם פילוח עסקי',
 description: 'שדות זיהוי שמופיעים רק לסוג העסק הרלוונטי — עוסק מורשה, חברה בע"מ או עמותה.',
 },
 {
 label: 'טפסי שירות וטיפול בתקלות',
 description: 'ניתוב פניות לפי דחיפות, מוצר וקטגוריה — לערוצים, לתורנים ולמערכות נכונות.',
 },
 {
 label: 'סקרי NPS ושביעות רצון',
 description: 'שאלות המשך לפי ציון, פילוח מקדמים מול ממליצים שליליים, ובקשת ביקורת ממי שאוהב את השירות.',
 },
 {
 label: 'קליטת עובדים',
 description: 'שדות שמופיעים רק לפי תפקיד, אופן עבודה או ציוד נדרש, כך שכל עובד ממלא רק את מה שנוגע לו.',
 },
 {
 label: 'הרשמה לאירועים וקורסים',
 description: 'בחירת מסלול, ארוחות צמחוניות, התאמות נגישות והעדפות שמופיעות רק כשהן רלוונטיות.',
 },
 {
 label: 'טפסי הזמנה וקופונים',
 description: 'הצגת שדה קופון רק למי שמסמן "יש לי קוד", או הצגת חבילות שונות לפי סוג המנוי.',
 },
 {
 label: 'בוחנים, חידונים וקורסים',
 description: 'שאלות המשך לפי תשובה קודמת, דילוג על עמודים שלא נוגעים למשתתף, והודעת סיום לפי התשובות.',
 },
 {
 label: 'אישורי הורים והצהרות בריאות',
 description: 'שדות פירוט אלרגיות, תרופות ומגבלות שמופיעים רק להורה שמסמן "יש מצב רפואי לדווח".',
 },
 {
 label: 'בקשות פנימיות בארגון',
 description: 'בקשות חופשה, ציוד, רכש ושעות נוספות, עם שאלות שמופיעות לפי סכום, מחלקה ותפקיד.',
 },
]

const comparisonRows = [
 {
 feature: 'הצגה והסתרה של שדה',
 formy: 'מובנה, בעברית',
 },
 {
 feature: 'דילוג בין עמודים',
 formy: 'דילוג קדימה לעמוד שבוחרים, וסיום לפי התשובות',
 },
 {
 feature: 'תנאים מרובים עם "וגם" ו"או"',
 formy: 'מובנה, עם קבוצת תנאים',
 },
 {
 feature: 'שדות חובה מותנים',
 formy: 'מובנה',
 },
 {
 feature: 'הפעלה מותנית של אינטגרציה',
 formy: 'Webhook, Sheets ומייל, ו-Slack מ-Basic',
 },
 {
 feature: 'מחיר התחלה',
 formy: 'חינם; מסלולים בתשלום בשקלים',
 },
]

const logicTemplates = [
 {
 label: 'טופס פנייה ובקשת שירות',
 description: 'טופס לידים בעברית שאפשר להוסיף לו שדות זיהוי לפי סוג הלקוח: עוסק, חברה או עמותה.',
 to: '/templates/client-inquiry-service-request-form-template',
 },
 {
 label: 'סקר משוב לקוחות',
 description: 'סקר שביעות רצון בעברית שאפשר להוסיף לו שאלת המשך למי שנתן ציון נמוך.',
 to: '/templates/customer-feedback-and-survey-form-template',
 },
 {
 label: 'טופס פניית שירות',
 description: 'פנייה לשירות לקוחות בעברית שאפשר לנתב לפי דחיפות לערוץ Slack (מ-Basic) או ל-Webhook.',
 to: '/templates/customer-support-and-inquiry-form-template',
 },
 {
 label: 'קליטת עובד חדש',
 description: 'טופס קליטה בעברית שאפשר להוסיף לו שדות מותנים לפי תפקיד או אופן עבודה.',
 to: '/templates/employee-onboarding-form-template',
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
 description: 'בנייה של טפסים ארוכים עם פס התקדמות, שמירת טיוטה ולוגיקת דילוג בין עמודים.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'טפסי קביעת תורים אונליין',
 description: 'בקשות לתור עם לוגיקה מותנית: כל לקוח רואה רק את השאלות שמתאימות לשירות שבחר.',
 to: '/features/appointment-booking',
 },
 {
 label: 'בניית חידונים וסקרים',
 description: 'הופכים את הלוגיקה המותנית לחידון או סקר עם ניקוד אוטומטי ותוצאה מותאמת לכל ממלא.',
 to: '/features/quiz-builder',
 },
 {
 label: 'חתימה אלקטרונית עם תיעוד',
 description: 'הוספת שדה חתימה בעברית עם תיעוד ההגשה ו-PDF חתום — אפשר להצמיד ללוגיקה מותנית.',
 to: '/features/digital-signature',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'מאגר תבניות מוכנות בעברית, כולל טפסים עם לוגיקה מותנית והסתעפויות מובנות.',
 to: { name: 'templates', state: { ref: 'features_conditional_logic_related' } },
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'הפעלה מותנית של Slack (מ-Basic), Google Sheets, Webhooks ו-Make לפי תנאי בטופס.',
 to: { name: 'integrations' },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלול חינמי להתחלה, ומסלולי PRO לעסקים פעילים עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_conditional_logic_related' } },
 },
]

const faqItems = computed(() => [
 {
 question: 'מה זה לוגיקה מותנית בטפסים?',
 answer: 'לוגיקה מותנית (Conditional Logic, נקראת גם Branching Logic או Skip Logic) היא מנגנון שמאפשר לטופס לשנות את עצמו בזמן אמת לפי התשובות של הלקוח. שדות יכולים להופיע, להיעלם או להיות חובה רק כשמתקיים תנאי, והטופס יכול לדלג על עמודים, וכך טופס אחד מחליף כמה טפסים נפרדים.',
 },
 {
 question: 'האם צריך לדעת לתכנת כדי להגדיר לוגיקה מותנית ב-Formy?',
 answer: 'לא. הבנאי של Formy ויזואלי לחלוטין ובעברית. מגדירים חוק במשפט פשוט — "אם השדה X שווה ל-Y, הצג את השדה Z" — בלי לכתוב If-Else, בלי נוסחאות ובלי לפתוח עורך קוד. גם בעל עסק קטן שלא מתכנת יכול לתחזק את הטופס בעצמו.',
 },
 {
 question: 'אילו סוגי תנאים נתמכים?',
 answer: 'לכל סוג שדה יש תנאים משלו. בטקסט: שווה ל, מכיל, מתחיל ב או מסתיים ב. במספרים ובדירוג: גדול מ או קטן מ. בתאריכים: לפני, אחרי או בשבוע האחרון. בתיבת סימון בודקים אם היא מסומנת, ובשדה קבצים אם הועלה קובץ, וברוב השדות אפשר לבדוק אם השדה ריק. מחברים כמה תנאים עם "וגם" או "או", ומשלבים ביניהם בעזרת קבוצת תנאים. על שדה חתימה אי אפשר להגדיר תנאי.',
 },
 {
 question: 'אפשר להחיל לוגיקה מותנית גם על עמוד שלם או רק על שדות?',
 answer: 'על שניהם. על שדה מגדירים הצגה, הסתרה, חובה או מילוי ערך. על מעבר עמוד מגדירים "דילוג לעמוד אחר" (skip logic): כשהמשיב לוחץ "הבא", הטופס קופץ קדימה לעמוד שבחרתם ומדלג על מה שלא נוגע לו. זה שימושי בטופסי קליטה ארוכים, בהרשמה לאירועים ובטפסי שירות עם כמה מסלולים.',
 },
 {
 question: 'איך עובד שדה חובה מותנה?',
 answer: 'כשמסמנים שדה כחובה ומפעילים עליו חוק תצוגה, Formy מבינה אוטומטית שאם השדה מוסתר — הוא לא נדרש להגשה. ברגע שהשדה חוזר להיות גלוי לפי החוק, הוא חוזר להיות חובה. כך הלקוח לא נתקע על שדה שהוא לא רואה.',
 },
 {
 question: 'אפשר לנתב את הלקוח לעמוד תודה שונה לפי התשובות?',
 answer: 'כן. בהגדרות השליחה של הטופס מגדירים עד עשרה סיומים מותנים, לכל אחד תנאים משלו והודעת תודה משלו. מ-Lite סיום יכול גם להפנות לכתובת אחרת, כמו קישור תשלום או יומן זימון תורים. למשל: מקדם NPS מקבל קישור לכתוב ביקורת ב-Google, ולקוח מאוכזב מקבל הודעה עם פרטי קשר של מנהל שירות.',
 },
 {
 question: 'האם הלוגיקה מותנית עובדת גם באינטגרציות ו-Webhooks?',
 answer: 'כן. אפשר להפעיל אינטגרציה רק כשמתקיים תנאי — למשל לשלוח Webhook ל-CRM רק כשהליד מסומן כ"חם", או להתריע ב-Slack #urgent רק כשפניית שירות מסומנת כ"תקלה משביתה". זה עובד עם אימייל, Google Sheets ו-Webhooks למערכות חיצוניות, ומ-Basic גם עם Slack, Discord ו-Telegram.',
 },
 {
 question: 'מה להשוות בין Formy ל-Google Forms בלוגיקה מותנית?',
 answer: 'את הנקודות שהטופס שלכם צריך. ב-Formy אפשר לשלב כמה תנאים עם "וגם" ו"או", להפוך שדה לחובה לפי תנאי, לדלג קדימה לעמוד שבוחרים ולהפעיל אינטגרציה רק כשמתקיים תנאי, בעברית מלאה ועם חיוב בשקלים. מה מזה זמין ב-Google Forms, בודקים במרכז העזרה של Google; מה מצאנו שם על ההסתעפות, ובאילו סוגי שאלות היא זמינה, מפורט בסעיף ההשוואה שבעמוד.',
 },
 {
 question: 'הלוגיקה משפיעה על מהירות הטופס במובייל?',
 answer: 'לא. חוקי התצוגה נבדקים בדפדפן של הלקוח, בלי פנייה לשרת בכל שינוי, ולכן שדות מופיעים ונעלמים מיד. כך גם כשהטופס מוטמע באתר WordPress, Wix, Shopify או Webflow.',
 },
 {
 question: 'אפשר לראות איך החוק יתנהג לפני שמפרסמים את הטופס?',
 answer: 'כן. בעורך יש מצב תצוגה מקדימה מובנה (Preview) שמדמה את חוויית הלקוח במובייל ובמחשב. אפשר למלא את הטופס בסביבת בדיקה, לראות איך השדות מופיעים ונעלמים, ולתקן את החוקים בלי לפרסם או לשלוח טופס לעצמכם.',
 },
 {
 question: 'יש מסלול חינמי ללוגיקה מותנית?',
 answer: `כן. לוגיקה מותנית זמינה כבר במסלול החינמי, בלי כרטיס אשראי. לייט מסיר מיתוג, בייסיק מוסיף אנליטיקה, אינטגרציות מתקדמות והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות.${customDomainsEntitlement.value}`,
 },
 {
 question: 'אפשר להעתיק טופס קיים שכבר יש בו לוגיקה מובנית?',
 answer: 'כן. משכפלים טופס קיים, והכללים שבו עוברים יחד איתו. אפשר גם להתחיל מתבנית בעברית, כמו סקר משוב או פנייה לשירות לקוחות, ולהוסיף לה כללים בעורך.',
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
 ogImageAlt: () => `${appName.value} — לוגיקה מותנית בטפסים בעברית, בנאי ויזואלי בלי קוד`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'לוגיקה מותנית', url: '/features/conditional-logic' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'cl-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'לוגיקה מותנית בטפסים בעברית — הצגה והסתרה של שדות לפי תשובות',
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
 { '@type': 'Thing', name: 'לוגיקה מותנית' },
 { '@type': 'Thing', name: 'Conditional Logic' },
 { '@type': 'Thing', name: 'Skip Logic' },
 { '@type': 'Thing', name: 'Branching Logic' },
 ],
 mentions: logicTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'cl-software-jsonld',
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
 key: 'cl-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'לוגיקה מותנית בטפסים בעברית',
 name: `${appName.value} — לוגיקה מותנית בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Conditional Logic Form Builder',
 serviceOutput: [
 'טופס דינמי שמשנה את עצמו לפי תשובות',
 'שדות חובה מותנים',
 'דילוג בין עמודים וניתוב לעמוד תודה',
 'הפעלת אינטגרציות מותנית',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות לוגיקה מותנית',
 itemListElement: capabilities.map((cap) => ({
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
 key: 'cl-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך להוסיף לוגיקה מותנית לטופס דיגיטלי בעברית עם ${appName.value}`,
 description: 'תהליך 4 שלבים להוספת לוגיקה מותנית: בוחרים שדה או עמוד, מגדירים תנאי בעברית, מוסיפים תנאים נוספים עם AND/OR, ובודקים בתצוגה החיה לפני הפרסום.',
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
 key: 'cl-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות לוגיקה מותנית ב-Formy',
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
 key: 'cl-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#logic-templates`,
 // The visible heading: these are templates to add rules to, not templates
 // that already have them (those are the CapabilityTemplates list).
 name: 'מתחילים מתבנית ומוסיפים כללים',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: logicTemplates.length,
 itemListElement: logicTemplates.map((template, index) => ({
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
 key: 'cl-faq-jsonld',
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
