<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">חיבור Formy ל-Notion</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אינטגרציה ל-Notion
 </p>
 <h1
 id="ni-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חיבור טופס Formy ל-Notion: מדריך לבדיקת התאמה
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 אין ב-Formy מחבר מובנה ל-Notion ואין מסך OAuth או מיפוי Properties ייעודי. אפשר לשלוח נתוני טופס ל-Webhook של מערכת מתווכת, כמו Make, ולהגדיר בה פעולה מול Database ב-Notion. <span class="font-semibold">המיפוי, ההרשאות והטיפול בכשלים דורשים הגדרה ובדיקה נפרדות.</span> זהו מדריך לבדיקת התאמה, לא מתכון שנבדק מול חשבון Notion.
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
 :to="{ name: 'integrations', state: { ref: 'features_notion_integration' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 כל האינטגרציות של Formy
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="גבולות החיבור">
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
 height="978"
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
 aria-labelledby="ni-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy ו-Notion</p>
 <h2 id="ni-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס בעברית ו-Database תפעולי הם שני חלקים שצריך לחבר ולבדוק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם הצוות כבר עובד ב-Notion, בדקו קודם אם Notion Forms מספיק לכם. אם בוחרים לאסוף פניות ב-Formy, ה-Webhook או כרטיס Make יכולים להעביר את נתוני הטופס למערכת מתווכת. אישור HTTP מהמערכת המקבלת אינו הוכחה שנוצרה רשומה תקינה ב-Notion: צריך לבדוק את ה-Database, את ה-Properties ואת הערכים בפועל.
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

 <!-- Connection methods -->
 <section
 id="methods"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-methods-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">בחירת דרך עבודה</p>
 <h2 id="ni-methods-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חיבור מתווך או טופס מובנה: מה צריך להגדיר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy שולחת JSON לכתובת שהגדרתם באינטגרציה פעילה ובהתאם לתנאים שלה. היא אינה בוחרת Database ב-Notion, אינה ממירה Properties ואינה מאמתת את הרשומה ביעד. האפשרויות הבאות נבדלות באחריות ההקמה והתחזוקה, ולא מייצגות חיבורים מוכנים.
 </p>
 </div>
 <div class="mt-10 grid gap-6 md:grid-cols-3">
 <article
 v-for="method in connectionMethods"
 :key="method.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', method.accentClass]" aria-hidden="true">
 <UIcon :name="method.icon" class="h-5 w-5" />
 </span>
 <div>
 <h3 class="text-lg font-bold text-ink-950">{{ method.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ method.description }}</p>
 </div>
 </div>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתי לבחור</dt>
 <dd class="mt-1 text-ink-600">{{ method.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">דרישות</dt>
 <dd class="mt-1 text-ink-600">{{ method.requirements }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מה נשאר לבדוק</dt>
 <dd class="mt-1 text-ink-600">{{ method.setupTime }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="ni-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה תנאים לפני שמסתמכים על החיבור
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 התחילו בפנייה ללא קבצים וללא חתימה, בסביבת בדיקה מאושרת ועם נתונים מומצאים בלבד. המטרה היא לא רק לקבל אישור שליחה, אלא לזהות רשומה שימושית ביעד ולהבין מה יקרה כשחלק מהתהליך נכשל.
 </p>
 </div>
 <ol class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-5">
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

 <!-- Step-by-step Make recipe -->
 <section
 id="recipe"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-recipe-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">רשימת הכנה ל-Make</p>
 <h2 id="ni-recipe-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה לבדוק בתרחיש קליטת ליד או פניית שירות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כרטיס Make ב-Formy מקבל כתובת Custom Webhook של Make ושולח אליה את נתוני ההגשה. את הפעולה ב-Notion, ההרשאות והמיפוי מגדירים ב-Make. הרשימה הבאה היא הכנה לבדיקה, ללא תבנית התקנה או הבטחת זמן הקמה.
 </p>
 </div>
 <ol class="mt-10 space-y-5">
 <li
 v-for="(step, index) in makeRecipe"
 :key="step.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-4">
 <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 {{ index + 1 }}
 </span>
 <div class="flex-1">
 <h3 class="text-lg font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-700">{{ step.description }}</p>
 <p v-if="step.tip" class="mt-2 text-xs text-ink-500">
 <span class="font-semibold text-ink-700">טיפ:</span> {{ step.tip }}
 </p>
 </div>
 </div>
 </li>
 </ol>
 </div>
 </section>

 <!-- Field mapping -->
 <section
 id="mapping"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-mapping-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מיפוי שדות</p>
 <h2 id="ni-mapping-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מיפוי אפשרי: לפי סוג ה-Property, לא רק לפי השם שלו
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בדקו את מזהי ה-Properties, הסוגים וההגדרות ב-Database שבחרתם, ואם אפשר לכתוב לכל אחד מהם. ערכי Formy נמצאים ב-data[field-id].value; שם השדה וסוגו אינם מיפוי מוכן ל-Notion. משלוח נרשם ב-Formy כמוצלח לפי התשובה של המערכת המתווכת, לא לפי מה שנכתב ב-Notion, ולכן את התוצאה בודקים ב-Database.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
 <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">שדה ב-Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">Property אפשרי ב-Notion</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">מה צריך לאמת</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in fieldMapping" :key="row.field">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.field }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.property }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.notes }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Automations -->
 <section
 id="automations"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-automations-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">כשלים וניסיונות חוזרים</p>
 <h2 id="ni-automations-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הצלחה, כשל ותוצאה לא ידועה הם מצבים שונים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy מתעדת תוצאת ניסיון מול המערכת המקבלת, לא תוצאה עסקית ב-Notion. יש להגדיר במערכת המתווכת טיפול בכשלים, אחראי למעקב והתאמה בין מזהה הפנייה לרשומה. אין כאן הבטחה למסירה אוטומטית של כל פנייה או למניעת כפילויות.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="automation in notionAutomations"
 :key="automation.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ automation.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ automation.description }}</p>
 <p class="mt-3 text-xs font-mono text-ink-500" dir="ltr">{{ automation.recipe }}</p>
 </li>
 </ul>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 לעיון בתיעוד הספקים בדקו את תיעוד Notion API ואת תיעוד Make או Zapier הרלוונטי לחשבון שלכם. זמינות, מסלולים והגדרות עשויים להשתנות.
 </p>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="ni-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שני תרחישים שכדאי לבחון לפני שמרחיבים את החיבור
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

 <!-- Databases / templates -->
 <section
 id="databases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-databases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תכנון Database הבדיקה</p>
 <h2 id="ni-databases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מבנה התחלתי ללידים או פניות שירות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אלו הצעות למבנה Database, לא תבניות מחוברות או תרחישים שנבדקו. גם Database פשוט דורש אימות של הגישה, סוגי ה-Properties והרשאות החיבור בפועל. אין צורך להוסיף חתימה לפניית שירות או לליד רגיל.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="database in databaseTemplates"
 :key="database.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ database.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ database.description }}</p>
 <p class="mt-3 text-xs font-semibold text-brand-700">{{ database.formyTemplate }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Security -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ni-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="ni-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הרשאות, קבצים ומידע אישי: אחריות שצריך להגדיר
 </h2>
 </div>
 <ul class="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="item in securityNotes"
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
 aria-labelledby="ni-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="ni-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="ni-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ni-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חיבור Formy ל-Notion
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ni-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ni-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 בודקים אם Formy מתאימה לאיסוף הפניות שלכם?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר להתחיל בטופס ללא חתימה ולבחון את איסוף התגובות ב-Formy. החיבור ל-Notion דורש מערכת מתווכת, הרשאות ובדיקה נפרדת; פתיחת חשבון אינה מחברת אוטומטית ל-Notion.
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
 :to="{ name: 'pricing', state: { ref: 'features_notion_integration_final' } }"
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

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/notion-integration` : '/features/notion-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/notion-integration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_notion_integration' } }, label: 'יצירת טופס לבדיקה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_notion_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_notion_integration' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_notion_integration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_notion_integration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-20'

const seoTitle = computed(() => `חיבור טפסים ל-Notion דרך Webhook או Make שלכם | ${appName.value}`)
const seoDescription = computed(() => 'בודקים חיבור טופס בעברית ל-Notion? מדריך ל-Webhook דרך מערכת מתווכת: דרישות מיפוי, הרשאות, כשלים וחלופות. ללא מחבר Notion מובנה ב-Formy.')
const seoKeywords = 'חיבור טפסים ל-Notion, טופס ל-Notion, Notion Database, Formy Webhook Make, Webhook ל-Notion, Zapier Notion, CRM ב-Notion, טופס בעברית ל-Notion'

const heroProof = [
 'Webhook ו-Make זמינים ב-Free',
 'אין מחבר Notion מובנה',
 'מיפוי ובדיקה באחריות הצוות',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'methods', label: 'דרכי חיבור' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'recipe', label: 'הכנה ל-Make' },
 { id: 'mapping', label: 'מיפוי שדות' },
 { id: 'automations', label: 'כשלים וכפילויות' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'databases', label: 'תכנון Database' },
 { id: 'security', label: 'אבטחה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-send',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'איסוף הפנייה ב-Formy',
 description: 'אפשר להתחיל בטופס שם, אימייל ונושא. הרשומה ב-Notion היא שלב חיצוני שצריך להגדיר ולאמת בנפרד.',
 },
 {
 icon: 'i-lucide-webhook',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'שליחה למערכת מתווכת',
 description: 'Webhook כללי או כרטיס Make שולחים JSON לכתובת שהגדרתם. המערכת המקבלת אחראית לפעולה מול Notion.',
 },
 {
 icon: 'i-lucide-database',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'מיפוי לפי Properties',
 description: 'ממפים ערכי שדות ב-Formy ל-Properties שהוגדרו ב-Database. שינוי סוג, מחיקה או ערך בחירה חדש מחייבים בדיקה מחדש.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'אחריות על התרחיש',
 description: 'המערכת המתווכת אחראית להמרת הנתונים ולפעולה ב-Notion. סטטוסים, שיוך, תזכורות וניתוב הם הגדרות נפרדות.',
 },
 {
 icon: 'i-lucide-paperclip',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'קבצים הם שלב נוסף',
 description: 'קישור לקובץ אינו קובץ שנשמר ב-Notion, ושמירת הקובץ ואימותו דורשים טיפול נפרד.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'אימות התוצאה ביעד',
 description: 'בודקים את הרשומה עצמה ואת ערכי ה-Properties. הצלחת שליחה ב-Formy או במערכת המתווכת אינה מחליפה בדיקה מול ה-Database.',
 },
]

const connectionMethods = [
 {
 icon: 'i-lucide-shuffle',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'חיבור דרך Make',
 description: 'ב-Formy מדביקים כתובת Custom Webhook של Make. ב-Make מגדירים את הפעולה מול Notion ואת המיפוי.',
 bestFor: 'צוות שכבר מפעיל תרחישי Make ויכול לתחזק את החיבור.',
 requirements: 'חשבון Make, גישה ל-Database ב-Notion ומודול או פעולה מתאימים בתרחיש.',
 setupTime: 'הרשאות, מיפוי, תנאים, טיפול בכשלים וקריאה חוזרת של הרשומה.',
 },
 {
 icon: 'i-lucide-bolt',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'Webhook דרך Zapier',
 description: 'ל-Formy אין אפליקציה בקטלוג Zapier. מדביקים ב-Webhook של Formy כתובת של Webhooks by Zapier, ובתוך ה-Zap מגדירים את הפעולה מול Notion.',
 bestFor: 'צוות שמתחזק Zaps ומעדיף את הממשק של Zapier.',
 requirements: 'חשבון Zapier שבו זמין Webhooks by Zapier, הרשאת Notion ופעולה נתמכת ב-Zap.',
 setupTime: 'בדיקת הטריגר, מיפוי השדות, מסלול החיוב והיסטוריית ריצות שנכשלו.',
 },
 {
 icon: 'i-lucide-notebook-tabs',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'Notion Forms',
 description: 'אם עיקר הצורך הוא לאסוף פניות ישר ל-Database, בדקו ב-Notion אם Notion Forms עושה את זה בשבילכם, לפני שמוסיפים שירות חיצוני.',
 bestFor: 'צוות שמנהל את העבודה בעיקר ב-Notion.',
 requirements: 'בדיקת סוגי השאלות, הרשאות השיתוף וההתאמה לצורך בחשבון Notion.',
 setupTime: 'התאמת הטופס לעבודה שלכם לפני בחירה בשירות חיצוני.',
 },
]

const workflowSteps = [
 {
 title: 'מגדירים פנייה מצומצמת',
 description: 'שם, אימייל ונושא הם נקודת פתיחה. מסמנים שדות נחוצים כחובה ומשאירים קבצים וחתימה מחוץ לבדיקה הראשונית.',
 },
 {
 title: 'מגדירים יעד מקבל',
 description: 'את כתובת ה-Webhook יוצרים במערכת המקבלת ומדביקים ב-Formy. אין ב-Formy כתובת Notion מוכנה או בחירת Database.',
 },
 {
 title: 'מאשרים גישה ל-Database',
 description: 'במערכת המתווכת בוחרים חיבור מורשה ל-Notion ומוודאים שיש לו גישה ל-Database המסוים. הרשאה כללית אינה מבטיחה כתיבה לכל מקום.',
 },
 {
 title: 'מתכננים מיפוי והתאוששות',
 description: 'מגדירים ערכים מותרים, תנאי ביצוע, מזהה פנייה ומעקב אחר כשל או תוצאה לא ידועה. תכנון זה אינו מובנה ב-Webhook.',
 },
 {
 title: 'מאמתים מול Notion',
 description: 'לפני שימוש שוטף בודקים שתי פניות נפרדות, משלוח חוזר וכשל. קוראים את הרשומה ואת ערכיה ביעד ולא מסתפקים באישור שליחה.',
 },
]

const makeRecipe = [
 {
 title: 'בודקים זכאות ועלויות נפרדות',
 description: 'Webhook ואינטגרציית Make זמינים ב-Free של Formy. את המסלול, ההרשאות והמכסות של Make ושל Notion בודקים בכל אחד מהחשבונות.',
 tip: 'פעולה אחת של לקוח יכולה לצרוך כמה פעולות במערכת המתווכת, כולל קריאות אימות וניסיונות חוזרים.',
 },
 {
 title: 'יוצרים Custom Webhook ב-Make',
 description: 'בתרחיש Make מוסיפים Webhooks › Custom webhook, מעתיקים את הכתובת ומדביקים אותה בכרטיס Make או Webhook ב-Formy.',
 tip: 'שלחו תגובת בדיקה, כדי שתהיה בתרחיש דוגמה של data ושל ה-attribution ש-Formy שולחת.',
 },
 {
 title: 'מחברים את Notion למערכת המתווכת',
 description: 'מאשרים את החיבור ל-Notion ובודקים שה-Database נגיש לחיבור ולפעולת Create a Data Source Item. אם ה-Database לא מופיע, צריך לבדוק הרשאות ושיתוף מתוך Notion.',
 tip: 'בדקו אילו הרשאות דורש חיבור Notion ב-Make, ואל תניחו שכל Workspace או Database זמין לכל חיבור שאושר בעבר.',
 },
 {
 title: 'ממפים Properties וערכי ברירת מחדל',
 description: 'בחרו Property לכל שדה, סטטוס פתיחה אם צריך ומזהה פנייה. בדקו Select, Multi-select, Date, Checkbox וקבצים בנפרד.',
 tip: 'שם שדה בעברית אינו מזהה יציב. עדיף לתעד את מזהה השדה ואת Property היעד.',
 },
 {
 title: 'בודקים הצלחה וכשל',
 description: 'שלחו שתי פניות, בדקו את הרשומות ב-Notion, כבו זמנית הרשאה או Property ובדקו איך הכשל נראה ב-Formy ובמערכת המתווכת.',
 tip: 'HTTP 200 מהמקבל אינו הוכחה שהרשומה ב-Notion נוצרה נכון.',
 },
]

const fieldMapping = [
 {
 field: 'טקסט קצר / שם מלא',
 property: 'Title או Rich text',
 notes: 'בדקו איזה Property הוא Title והאם הערך שמור כנוסח שימושי לצוות.',
 },
 {
 field: 'אימייל',
 property: 'Email או Rich text',
 notes: 'בדקו ולידציה בתרחיש המתווך, ומה עושים כשאין כתובת או כשהיא לא תקינה.',
 },
 {
 field: 'טלפון',
 property: 'Phone',
 notes: 'אמתו פורמט ישראלי, רווחים וקידומת. אל תניחו המרה אוטומטית.',
 },
 {
 field: 'בחירה יחידה',
 property: 'Select או Status',
 notes: 'מה קורה לערך שעוד אין לו אפשרות ב-Database, בודקים במפורש בכלי המתווך וב-Notion.',
 },
 {
 field: 'בחירה מרובה',
 property: 'Multi-select',
 notes: 'בדקו הפרדה בין ערכים, תרגום שמות והוספת אפשרויות חדשות.',
 },
 {
 field: 'תאריך / שעה',
 property: 'Date',
 notes: 'בדקו אזור זמן, יום שלם לעומת שעה מדויקת ומה קורה כשהשדה ריק.',
 },
 {
 field: 'תיבת סימון',
 property: 'Checkbox',
 notes: 'Formy שולחת ערכי Checkbox כטקסט "כן" או "לא", ואיך ממירים אותם ל-Checkbox, בודקים בכלי המתווך.',
 },
 {
 field: 'קובץ מצורף / חתימה / PDF',
 property: 'Files או URL',
 notes: 'קישור ב-Webhook אינו קובץ שנשמר ב-Files; את השמירה מגדירים בכלי המתווך.',
 },
 {
 field: 'UTM / מקור פנייה',
 property: 'Rich text או Select',
 notes: 'ממפים רק attribution שקיים בהודעה. היעדר ערך אינו מקור ידוע והמיפוי אינו חישוב ROI.',
 },
 {
 field: 'מזהה פנייה',
 property: 'Rich text ומעקב במערכת המתווכת',
 notes: 'form_id ו-submission_id לצד יעד החיבור מאפשרים לזהות משלוח חוזר. מניעת כפילויות דורשת מימוש נפרד.',
 },
]

const notionAutomations = [
 {
 title: 'HTTP 200 אינו מספיק',
 description: 'המערכת המקבלת עשויה לאשר קליטה לפני שהפעולה מול Notion הושלמה. בדקו את תוצאת התרחיש ואת הרשומה ביעד.',
 recipe: 'HTTP 200 is not row proof',
 },
 {
 title: 'הרשאה או Property לא תקינים',
 description: 'תקנו הרשאה חסרה, Database שלא שותף לחיבור או Property שנמחק. ניסיון חוזר ללא תיקון לא פותר את הסיבה לכשל.',
 recipe: 'Configuration: operator review',
 },
 {
 title: 'מגבלת קצב או מכסה',
 description: 'את מגבלות הקצב, כמות הפעולות והמסלול בודקים בכלי המתווך וב-Notion. הגדירו גבול לניסיונות ולתור הממתין.',
 recipe: 'Rate limit: bounded retry',
 },
 {
 title: 'תוצאה לא ידועה',
 description: 'אחרי timeout ייתכן שהרשומה כבר נוצרה. לפני יצירה נוספת, התאימו את מזהה הפנייה למצב ב-Database.',
 recipe: 'Unknown: reconcile before replay',
 },
 {
 title: 'פנייה חוזרת לעומת משלוח חוזר',
 description: 'אותה כתובת אימייל יכולה לייצג שתי פניות שונות. השתמשו במזהה הפנייה וביעד, ולא רק באימייל.',
 recipe: 'Request ID is not customer ID',
 },
 {
 title: 'קבצים וקישורים',
 description: 'קישור לקובץ עשוי לפקוע או לדרוש הרשאה. אם הקובץ צריך להישמר ב-Notion, הגדירו את השמירה שלו בכלי המתווך.',
 recipe: 'File URL is not file storage',
 },
]

const useCases = [
 {
 label: 'פניית מכירה',
 description: 'מטרה לבדיקה: שם, אימייל ונושא מגיעים לרשומה ב-Database הנכון. מוסיפים מקור רק אם הוא קיים בנתונים. שיוך לאיש מכירות נבדק בנפרד.',
 },
 {
 label: 'פניית שירות',
 description: 'מטרה לבדיקה: כל פנייה נפרדת נשמרת גם אם אותו לקוח פנה שוב. מתחילים בפירוט טקסטואלי ומוסיפים קבצים רק לאחר אימות תהליך ההעברה.',
 },
]

const databaseTemplates = [
 {
 title: 'Database לידים לבדיקה',
 description: 'Title, שם פונה, אימייל, נושא, סטטוס ומזהה פנייה. בדקו ב-Notion שאפשר לכתוב לכל Property שבחרתם.',
 formyTemplate: 'הצעת מבנה בלבד; אינה תבנית Formy מחוברת.',
 },
 {
 title: 'Database שירות לבדיקה',
 description: 'Title, אימייל, סוג פנייה, פירוט, סטטוס ומזהה פנייה. איך משייכים אחראי ב-Database, בודקים ב-Notion.',
 formyTemplate: 'אין כאן Database מותקן, אוטומציית SLA או חיבור מוכן.',
 },
]

const securityNotes = [
 {
 title: 'בחירת כתובת מקבלת',
 description: 'בחרו כתובת HTTPS של מערכת שאושרה לקבל את המידע. בדקו מי ניגש לנתונים במערכת המתווכת וב-Notion.',
 },
 {
 title: 'הרשאות החיבור',
 description: 'בדקו שלחיבור Notion במערכת המתווכת יש גישה ל-Database הרלוונטי, ואל תניחו שחיבור שאושר בעבר, או חיבור ל-Workspace אחר, מספיק.',
 },
 {
 title: 'סוד Webhook אופציונלי',
 description: 'באינטגרציית Webhook הגנרית אפשר להגדיר HMAC-SHA256. כדי להסתמך עליו, המערכת המקבלת צריכה לאמת את החתימה; אין בכך אימות של רשומה ב-Notion.',
 },
 {
 title: 'קישורים ומידע רגיש',
 description: 'אל תציגו טוקנים או קישורי קבצים חתומים בצילומי מסך. שדה מוסתר עשוי להיכלל בנתוני ה-Webhook; הסתרה חזותית אינה בקרת גישה.',
 },
 {
 title: 'תיעוד שאינו הוכחת מסירה',
 description: 'אירועי אינטגרציה ב-Formy מבחינים בין הצלחה, כשל ודילוג. לבדיקת היעד צריך גם את תוצאת המערכת המתווכת ואת הרשומה עצמה.',
 },
 {
 title: 'בדיקת פרטיות נפרדת',
 description: 'הגדירו מידע נחוץ, הרשאות, שמירה ומחיקה בכל המערכות. שימוש בטופס או בחיבור אינו אישור לעמידה בדרישות דין או תקן.',
 },
]

const relatedLinks = [
 {
 label: 'כל האינטגרציות של Formy',
 description: 'בדקו אילו חיבורים זמינים ואילו דורשים מערכת חיצונית או הגדרה נוספת.',
 to: { name: 'integrations', state: { ref: 'features_notion_integration_related' } },
 },
 {
 label: 'Webhook לטפסים',
 description: 'העברת JSON למקבל שהגדרתם; בדף זה מפורטות מגבלות המסירה והבדיקה הנדרשת ביעד.',
 to: '/features/webhooks',
 },
 {
 label: 'חיבור הטופס ל-CRM',
 description: 'מידע נוסף לבחינת תהליך קליטת הפניות במערכת ניהול הלקוחות.',
 to: '/features/crm-integration',
 },
 {
 label: 'התראות Slack על כל הגשה',
 description: 'התראת Formy על הגשה היא חיבור נפרד, זמין מ-Basic, ולא אישור ליצירת רשומה ב-Notion.',
 to: '/features/slack-integration',
 },
 {
 label: 'ניהול לידים ב-monday.com',
 description: 'מידע על חיבור חיצוני אפשרי. אין כאן יצירת פריט או הקצאת אחראי מובנות ב-Formy.',
 to: '/features/monday-integration',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'נקודת פתיחה לטופס; בחירת תבנית אינה כוללת מיפוי או חיבור Notion.',
 to: { name: 'templates', state: { ref: 'features_notion_integration_related' } },
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'לצורך חתימה אמיתי בלבד; ליד או פניית שירות רגילים אינם דורשים חתימה.',
 to: '/features/digital-signature',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'הבחינו בין Free לאיסוף רגיל, יכולות בתשלום ועלויות הספקים החיצוניים.',
 to: { name: 'pricing', state: { ref: 'features_notion_integration_related' } },
 },
]

const faqItems = [
 {
 question: 'האם יש ב-Formy מחבר Notion מובנה?',
 answer: 'לא. אין ב-Formy מחבר Notion מובנה, אין OAuth ל-Notion ואין מסך מיפוי ייעודי ל-Properties. Webhook או אינטגרציית Make שולחים את נתוני הטופס לכתובת של מערכת מקבלת. בחירת Database, אימות, מיפוי וטיפול בכשלים נעשים בנפרד.',
 },
 {
 question: 'איך מחברים טופס Formy ל-Notion בפועל?',
 answer: 'יוצרים Webhook במערכת מתווכת כמו Make או Zapier, מדביקים את הכתובת בכרטיס Make או Webhook ב-Formy, ואז מגדירים במערכת המתווכת פעולה מול Notion. לאחר מכן שולחים תגובת בדיקה ובודקים את הרשומה ב-Database עצמו.',
 },
 {
 question: 'מה ההבדל בין Formy ל-Notion Forms?',
 answer: 'כשאיסוף פניות ישירות ל-Database הוא הצורך המרכזי, כדאי לבדוק קודם אם Notion Forms מספיק לכם. Formy היא אפשרות לאיסוף טופס חיצוני עם Webhook, אך דורשת חיבור מתווך כדי לכתוב ל-Notion.',
 },
 {
 question: 'האם הקבצים שהלקוח מעלה בטופס נשמרים ב-Notion?',
 answer: 'לא באופן מובנה. העלאת קבצים זמינה מ-Lite ב-Formy, ו-Formy שולחת קישור לקובץ, לא את הקובץ עצמו; הקישור פוקע לפי ההגדרות. כדי שהקובץ יישמר ב-Notion, המערכת המתווכת צריכה לשמור אותו בפעולה נפרדת, ואיך עושים זאת, בודקים בכלי המתווך וב-Notion.',
 },
 {
 question: 'איך יודעים שפנייה הגיעה ל-Database הנכון?',
 answer: 'צריך לקרוא את הרשומה ב-Notion ולבדוק את ה-Database ואת כל הערכים שמופו. הצלחת ה-Webhook ב-Formy מתייחסת למערכת המקבלת בלבד. היא אינה מוכיחה שהפעולה ב-Notion הושלמה.',
 },
 {
 question: 'האם החיבור עולה כסף?',
 answer: 'Webhook ואינטגרציית Make זמינים ב-Free של Formy. טפסים ותגובות ללא חתימה וללא המשך לתהליך חתימה הם ללא הגבלה בכל מסלול. צפייה בסיסית בתגובות אינה דורשת שדרוג. העלאת קבצים זמינה מ-Lite. את העלות של Notion ושל המערכת המתווכת בודקים במסלולים שלכם אצלן; אין כאן מחיר כולל מובטח או סיבה להוסיף חתימה לפנייה רגילה.',
 },
 {
 question: 'מה קורה אם Notion לא זמינה רגעית?',
 answer: 'יש לתכנן טיפול לפי סוג הכשל במערכת המתווכת. אחרי timeout התוצאה יכולה להיות לא ידועה, ולכן צריך לבדוק אם הרשומה נוצרה לפני יצירה נוספת ולהגדיר אחראי לפניות שלא הושלמו. Formy אינה מממשת ניסיונות חוזרים ייעודיים ל-Notion.',
 },
 {
 question: 'איך מעבירים שדות UTM ומקור פנייה ל-Notion?',
 answer: 'כשיש נתוני attribution הם מופיעים לצד data בהודעת ה-Webhook. ממפים רק ערכים שנמצאים בפועל, למשל ל-Rich text או Select. לא בכל הודעה יש מקור פנייה, והיעדר ערך אינו מקור ידוע.',
 },
 {
 question: 'אפשר ליצור רשומה לפי תשובה בטופס (לוגיקה מותנית)?',
 answer: 'באינטגרציית Formy אפשר להגדיר תנאים שקובעים אם לשלוח את ההודעה. אם הם אינם מתקיימים, הריצה מדולגת. ניתוב בין Databases או פעולות Notion דורש הגדרה ובדיקה במערכת המתווכת; הצגה או הסתרה של שדה בטופס אינה הגדרה של יעד ב-Notion.',
 },
 {
 question: 'איך מטפלים בכפילויות — אותו לקוח שולח טופס פעמיים?',
 answer: 'מבחינים בין שליחה חוזרת של אותה פנייה לבין פנייה חדשה של אותו אדם. השתמשו בזהות הפנייה וביעד, ולא רק באימייל. חיפוש לפני יצירה עלול להתחרות בניסיון מקביל, ולכן מניעת כפילויות דורשת תכנון נפרד.',
 },
 {
 question: 'איך בודקים התאמה לנפח הפניות?',
 answer: 'סופרים גם קריאות אימות, פעולות קבצים וניסיונות חוזרים. את המגבלות והמסלול של הכלי המתווך ושל Notion בודקים בתרחיש בפועל, ולא מסיקים ממכסה אחת מספר מובטח של פניות.',
 },
 {
 question: 'האם החיבור עומד בתקנות הגנת הפרטיות בישראל?',
 answer: 'אי אפשר להסיק עמידה בדרישות דין מעצם השימוש בטופס או ב-Webhook. יש לבדוק את מטרת האיסוף, המידע המועבר, הרשאות הגישה ומדיניות השמירה והמחיקה בכל המערכות עם הגורם המתאים בארגון. המדריך אינו אישור משפטי או הסמכה.',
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
 ogImageAlt: () => `${appName.value} — מדריך לבדיקת חיבור טופס ל-Notion דרך Webhook או Make`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'חיבור ל-Notion', url: '/features/notion-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ni-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'חיבור טפסים ל-Notion דרך Webhook או Make שלכם',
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
 { '@type': 'Thing', name: 'Webhook' },
 { '@type': 'Thing', name: 'Make' },
 { '@type': 'Thing', name: 'Notion Database' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ni-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'מדריך לחיבור טופס מקוון בעברית ל-Notion דרך Webhook או Make',
 name: `${appName.value} — בדיקת חיבור ל-Notion`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'צוותים, חברות ועמותות בישראל שמנהלים ב-Notion' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Webhook integration guide',
 serviceOutput: [
 'נתוני הגשה שנשלחים למערכת מתווכת',
 'רשימת בדיקה למיפוי Notion',
 'בדיקת הרשאות וכשלים ביעד',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'דרכי חיבור אפשריות ל-Notion',
 itemListElement: connectionMethods.map((method) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: method.title,
 description: method.description,
 },
 })),
 },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ni-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#connection-checklist`,
 name: 'בדיקות לפני חיבור Formy ל-Notion',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: workflowSteps.length,
 itemListElement: workflowSteps.map((step, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: step.title,
 description: step.description,
 url: `${canonicalUrl.value}#workflow`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ni-faq-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'FAQPage',
 '@id': `${canonicalUrl.value}#faq`,
 mainEntity: faqItems.map((item) => ({
 '@type': 'Question',
 name: item.question,
 acceptedAnswer: {
 '@type': 'Answer',
 text: item.answer,
 },
 })),
 })),
 },
 ],
 link: [
 { rel: 'canonical', href: canonicalUrl },
 ],
})
</script>
