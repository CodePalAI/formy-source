<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">אינטגרציה ל-CRM</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אינטגרציה לטפסים מול CRM
 </p>
 <h1
 id="crm-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חיבור טופס ל-CRM דרך Make או Webhook
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 אוספים פניות בטופס בעברית ומעבירים נתוני הגשה לחיבור חיצוני שהגדרתם. <span class="font-semibold">מיפוי שדות, יצירה או עדכון ושיוך לאחראי מתבצעים באוטומציה או ב-CRM</span>. אין כאן חיבור CRM מובנה או הדגמה מחוברת; לפני פרסום בודקים מה נשמר ביעד ומי מטפל בפנייה.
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
 :to="{ name: 'integrations', state: { ref: 'features_crm_integration' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 כל האינטגרציות
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="מאפייני החיבור">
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
 height="894"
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
 aria-labelledby="crm-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="crm-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הטופס אוסף את הפנייה; החיבור החיצוני קובע מה יקרה ב-CRM
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לצורך <strong>חיבור טפסים דיגיטליים למערכות CRM</strong> אפשר להשתמש ב-Make או במקבל Webhook מתאים. Formy מספקת נתוני הגשה; האוטומציה והיעד צריכים לדעת איך לקרוא אותם, לאילו שדות למפות ומה לעשות במקרה של פנייה חוזרת. אפשר להתחיל בצפייה בתגובות ובהתראה לעצמכם, ולהוסיף אוטומציה רק כשהצורך וההגדרות ברורים. הגשה שנקלטה אינה ליד מסונן, אישור לטיפול או עסקה.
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

 <!-- Supported CRMs -->
 <section
 id="crms"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-list-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">בחירת יעד חיצוני</p>
 <h2 id="crm-list-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בודקים את דרך החיבור לפני שבוחרים יעד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אין ב-Formy חיבור CRM מובנה ל-HubSpot, Salesforce, Pipedrive, Zoho או monday. בדקו שהשירות החיצוני שבחרתם תומך בפעולה ובחשבון שלכם. מודול שמופיע בתיעוד של ספק אינו הוכחה שחיבור מסוים הוגדר או נבדק אצלכם.
 </p>
 </div>
 <div class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <article
 v-for="crm in supportedCrms"
 :key="crm.name"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start justify-between gap-3">
 <h3 class="text-lg font-bold text-ink-950">{{ crm.name }}</h3>
 <span
 :class="['rounded-full px-2.5 py-0.5 text-xs font-semibold', crm.methodClass]"
 >{{ crm.methodLabel }}</span>
 </div>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ crm.description }}</p>
 <ul class="mt-4 space-y-2 text-sm text-ink-700">
 <li
 v-for="bullet in crm.bullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 <p class="mt-4 text-xs text-ink-500">{{ crm.note }}</p>
 </article>
 </div>
 </div>
 </section>

 <!-- Field mapping -->
 <section
 id="mapping"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-mapping-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מיפוי שדות</p>
 <h2 id="crm-mapping-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מיפוי מפורש בין מזהי השדות לבין שדות היעד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 את המיפוי מגדירים בשירות האוטומציה או במקבל הבקשה, לא במסך מיפוי CRM של Formy. קראו תשובות מתוך data.&lt;field-id&gt;.value לפי המזהים בטופס שהעתקתם. כותרת בעברית עשויה להשתנות; בדקו גם סוגי ערכים, שדות חסרים ואילו ערכים מותר לעדכן ביעד.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
                <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <caption class="sr-only">דוגמת תכנון למיפוי חיצוני, לא חיבור CRM מוגדר מראש</caption>
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">שדה בטופס Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">שדה יעד לבחירתכם</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">סוג ערך</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">הערות</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in mappingRows" :key="row.formField">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.formField }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.crmField }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.type }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.note }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-600">
 אותם מזהי שדות עובדים גם בכיוון ההפוך: מערכת CRM יכולה לבנות לכל לקוח קישור לטופס שהפרטים שלו כבר בו, למשל עם מספר הלקוח בשדה מוסתר, כדי שהתגובה תחזור מזוהה. הפורמט, הנעילה ומה לא לשים בקישור:
 <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור אישי עם מילוי מראש</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Attribution -->
 <section
 id="attribution"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-attribution-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">שיוך מקור הליד</p>
 <h2 id="crm-attribution-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 נתוני קמפיין מועברים כאשר הם קיימים, ובנפרד מהתשובות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 פרמטרי קמפיין נתמכים נקראים מקישור הטופס או מועברים מדף המארח באמצעות ה-SDK של ההטמעה. כאשר הם קיימים, הם נשלחים בנפרד תחת attribution, למשל attribution.utm_source. אין הבטחה למקור קמפיין בכל הגשה, וערכים אלה אינם מאמתים ערוץ רכישה או ערך כספי.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in attributionPoints"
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

 <!-- BI & data warehouse -->
 <section
 id="bi"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-bi-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">חיבור ל-BI ולמחסן נתונים</p>
 <h2 id="crm-bi-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 דוחות BI הם שלב נפרד מהעברת ההגשה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 <strong>חיבור CRM למערכת BI</strong> דורש מקור נתונים, הרשאות והגדרת דוח נפרדים. Formy אינה מספקת כאן חיבור מובנה ל-Power BI, Looker Studio, Tableau או BigQuery. נתוני הגשה לבדם לא מוכיחים שהפנייה טופלה או שהתקבל תשלום.
 </p>
 </div>
 <div class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <article
 v-for="bi in biDestinations"
 :key="bi.name"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start justify-between gap-3">
 <h3 class="text-lg font-bold text-ink-950">{{ bi.name }}</h3>
 <span :class="['rounded-full px-2.5 py-0.5 text-xs font-semibold', bi.methodClass]">{{ bi.methodLabel }}</span>
 </div>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ bi.description }}</p>
 <ul class="mt-4 space-y-2 text-sm text-ink-700">
 <li
 v-for="bullet in bi.bullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 </article>
 </div>
 <p class="mt-8 max-w-3xl text-sm leading-7 text-ink-500">
 לפני בניית דוח, הגדירו מה כל מספר מייצג: הגשות, רשומות ביעד וטיפול בפועל הם שלבים שונים. שמרו רק מידע שנחוץ לדוח ובהרשאות מתאימות; אין להסיק הכנסה או החזר השקעה ממספר הגשות או מערך תקציב שהמשיב הזין.
 </p>
 </div>
 </section>

 <!-- Connection methods -->
 <section
 id="methods"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-methods-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">שיטות חיבור</p>
 <h2 id="crm-methods-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בוחרים אוטומציה, מקבל Webhook או התחלה במעקב ידני
 </h2>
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
 <h3 class="text-lg font-bold text-ink-950">{{ method.title }}</h3>
 </div>
 <p class="mt-3 text-sm leading-6 text-ink-600">{{ method.description }}</p>
 <dl class="mt-4 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתי לבחור</dt>
 <dd class="mt-1 text-ink-600">{{ method.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מה נדרש לפני הפעלה</dt>
 <dd class="mt-1 text-ink-600">{{ method.prerequisites }}</dd>
 </div>
 </dl>
 </article>
 </div>
 <figure class="mt-10 overflow-hidden rounded-md border border-ink-100 bg-ink-950">
 <figcaption class="border-b border-white/10 px-4 py-2 text-xs font-mono text-white/70">
 דוגמה סינתטית: שדות מתוך Webhook גנרי, לא בקשת API מוכנה ל-CRM. הכותרת X-Webhook-Signature מצורפת רק אם הוגדר סוד; ב-Webhook הגנרי נשלחים גם submission ו-message הישנים, שלא מוצגים כאן.
 </figcaption>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" class="overflow-x-auto px-4 py-3 text-xs leading-6 text-white" dir="ltr"><code>{{ webhookExample }}</code></pre>
 </figure>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="crm-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה שלבים להגדרה ולבדיקה לפני פרסום
 </h2>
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
 <h3 class="mt-4 text-base font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
 </li>
 </ol>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="crm-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישי שימוש נפוצים לחיבור טופס בעברית ל-CRM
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

 <!-- Routing & deduplication -->
 <section
 id="routing"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-routing-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תנאים, אחריות ופניות חוזרות</p>
 <h2 id="crm-routing-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה מגדירים ב-Formy ומה נשאר באוטומציה וב-CRM
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in routingCapabilities"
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

 <!-- Security -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="crm-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הגדירו הרשאות, אימות בקשה ומינימום מידע נחוץ
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 פרטי קשר ותשובות עשויים לכלול מידע אישי. בחרו יעד מורשה, בדקו איזה מידע מועבר אליו והפרידו בקשת מענה מהסכמה לדיוור. התכונות המתוארות כאן אינן אישור לעמידה בדיני פרטיות או דיוור; את ההתאמה לתהליך שלכם יש לבדוק בנפרד.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="point in securityPoints"
 :key="point.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ point.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="crm-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">חלוקת אחריות</p>
 <h2 id="crm-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה צריך לבדוק בכל שלב של החיבור
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אין די בכך שהטופס נשלח או שהאוטומציה הציגה הצלחה. הטבלה מפרידה בין נתוני Formy, ההגדרות שלכם והמידע שצריך לראות ביעד.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
                <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">קריטריון</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">אחריות המגדיר</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">האוטומציה או ה-CRM</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">ראיה לבדיקה</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.formy }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.operator }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.receiver }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.evidence }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="crm-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="crm-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה ותיעוד ספקים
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
 aria-labelledby="crm-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="crm-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חיבור טפסים ל-CRM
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="crm-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="crm-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מתחילים מטופס אחד ומחיבור שאפשר לבדוק
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר להתחיל בחינם עם טופס ללא חתימה, צפייה בתגובות והתראה לכתובת שלכם. הוסיפו חיבור חיצוני רק לפי הצורך, ובדקו את הנתונים שנשמרו ואת האחריות לטיפול לפני שימוש עם לקוחות.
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
 :to="{ name: 'pricing', state: { ref: 'features_crm_integration_final' } }"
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/crm-integration` : '/features/crm-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/crm-integration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_crm_integration' } }, label: 'יצירת טופס לחיבור ל-CRM' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_crm_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_crm_integration' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_crm_integration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_crm_integration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `חיבור טפסים ל-CRM דרך Make ו-Webhook | ${appName.value}`)
const seoDescription = computed(() => 'חיבור חיצוני ל-CRM: מיפוי לפי מזהי שדות, נתוני קמפיין כשקיימים ובדיקת הרשומה ביעד. Make ו-Webhook כלולים ב-Free; שירותים חיצוניים עשויים לעלות בנפרד.')
const seoKeywords = 'חיבור טופס ל-CRM, טפסים דיגיטליים עם אינטגרציה למערכות crm, Make, Webhook, מיפוי שדות, UTM ל-CRM, חיבור CRM למערכת BI'

const heroProof = [
 'אוטומציה חיצונית לפי הגדרה',
 'מיפוי לפי מזהי שדות',
 'נתוני קמפיין כשקיימים',
 'בדיקת הרשומה ביעד',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'crms', label: 'בחירת יעד' },
 { id: 'mapping', label: 'מיפוי שדות' },
 { id: 'attribution', label: 'שיוך מקור' },
 { id: 'bi', label: 'חיבור ל-BI' },
 { id: 'methods', label: 'שיטות חיבור' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'routing', label: 'תנאים ואחריות' },
 { id: 'security', label: 'אבטחה' },
 { id: 'comparison', label: 'חלוקת אחריות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'נתוני הגשה לחיבור חיצוני',
 description: 'חיבור פעיל יכול לשלוח JSON למקבל שהגדרתם. קבלת הבקשה אינה מוכיחה שהיעד שמר איש קשר או הקצה אותו לטיפול.',
 },
 {
 icon: 'i-lucide-map',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מזהים יציבים למיפוי',
 description: 'מזהה השדה מאפשר לקרוא את תשובתו גם אם משנים את הכותרת. את שדות ה-CRM והמרות הפורמט מגדירים בשירות החיצוני.',
 },
 {
 icon: 'i-lucide-radar',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מטא-נתונים של קמפיין',
 description: 'פרמטרים נתמכים נשלחים תחת attribution כאשר הם קיימים. הם נפרדים מתשובה לשאלה ״איך שמעתם עלינו״.',
 },
 {
 icon: 'i-lucide-users-round',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'תנאים לפי תשובות',
 description: 'אפשר להגדיר תנאי להפעלת חיבור לפי תשובה. הקצאת בעל אחריות ב-CRM היא הגדרה נפרדת שאותה בודקים ביעד.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'בדיקה לפני הפעלה',
 description: 'בדקו תשובות שונות, תנאי דילוג ופנייה חוזרת. CAPTCHA שמופעל ומוגדר כראוי אינו תחליף לבדיקת התאמה או כפילויות ב-CRM.',
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'אפשר להתחיל ללא אוטומציה',
 description: 'צפייה בתגובות והתראה לכתובת שלכם עשויות להספיק בתחילת הדרך. אין צורך בחתימה או בחיבור CRM כדי לאסוף פנייה.',
 },
]

const supportedCrms = [
 {
 name: 'HubSpot',
 methodLabel: 'דרך שירות חיצוני',
 methodClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 description: 'תיעוד Make מפרט מודולים ליצירה, עדכון וקריאה של אנשי קשר ב-HubSpot. החיבור לחשבון HubSpot והגדרת המודולים נעשים ב-Make, לא ב-Formy.',
 bullets: [
 'נדרש חשבון יעד והרשאות מתאימות',
 'מגדירים מיפוי ומדיניות יצירה או עדכון במודול שבחרתם',
 'קוראים את איש הקשר ביעד ובודקים נתונים ובעל אחריות',
 ],
 note: 'זהו מסלול אפשרי לפי תיעוד הספק, לא תרחיש מותקן או חיבור שנבדק עבור החשבון שלכם.',
 },
 {
 name: 'Salesforce, Pipedrive, Zoho ו-monday',
 methodLabel: 'נדרשת בדיקת ספק',
 methodClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 description: 'אין חיבור מובנה של Formy למערכות אלה. אם משתמשים בהן, בדקו את הפעולה הנדרשת ואת זמינותה בשירות האוטומציה או ב-API של היעד לפני תכנון החיבור.',
 bullets: [
 'זמינות API ותנאי מסלול נקבעים אצל ספק ה-CRM',
 'יצירת Contact, Deal או Item הן פעולות שונות',
 'אין הבטחה לשדות, לניתוב או להתנהגות כפילויות אחידה',
 ],
 note: 'שמות המערכות אינם רשימת אינטגרציות CRM מובנות או התחייבות לתאימות.',
 },
 {
 name: 'CRM עם מקבל בקשות מתאים',
 methodLabel: 'Webhook ומיפוי חיצוני',
 methodClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 description: 'API פתוח לבדו אינו מבטיח התאמה ל-JSON של Formy. ייתכן שנדרש מקבל ביניים שיאמת את הבקשה, ימפה שדות ויבצע את פעולת ה-CRM.',
 bullets: [
 'כתובת HTTPS ציבורית מורשית וקבלת POST',
 'הגדרת אימות ומיפוי אצל מקבל הבקשה',
 'טיפול בכשלים ובפניות חוזרות, ובדיקת הרשומה שנשמרה',
 ],
 note: 'אין להזין סודות בכתובת הטופס. כותרת Authorization אינה ניתנת להתאמה ב-Webhook הגנרי של Formy.',
 },
]

const mappingRows = [
 { formField: 'שם מלא: data.<name-id>.value', crmField: 'שדה שם מלא שתבחרו', type: 'טקסט', note: 'אין פיצול אוטומטי לשם פרטי ומשפחה; בחרו מיפוי שמתאים לשמות שלכם' },
 { formField: 'אימייל: data.<email-id>.value', crmField: 'שדה אימייל', type: 'טקסט', note: 'בדיקת פורמט אינה אימות בעלות. קבעו כיצד מטפלים באימייל קיים' },
 { formField: 'טלפון: data.<phone-id>.value', crmField: 'שדה טלפון', type: 'לפי השדה בטופס', note: 'התאימו לפורמט היעד ובדקו שדה ריק; אין כאן הבטחת המרה ל-E.164' },
 { formField: 'חברה: data.<company-id>.value', crmField: 'שדה חברה שתבחרו', type: 'טקסט', note: 'מיפוי טקסט אינו יצירת Company או Account וקישורם לאיש קשר' },
 { formField: 'תקציב: data.<budget-id>.value', crmField: 'שדה תקציב מותאם', type: 'לפי השדה בטופס', note: 'זהו מידע שהמשיב הזין, לא שווי עסקה או הכנסה' },
 { formField: 'מקור קמפיין: attribution.utm_source', crmField: 'שדה קמפיין שתבחרו', type: 'טקסט, כאשר קיים', note: 'נפרד ממקור פנייה שהמשיב בחר; אין לעדכן מידע קיים בריק ללא מדיניות' },
 { formField: 'בחירת דיוור: data.<consent-id>.value', crmField: 'שדה בחירה נפרד', type: 'לפי השדה שהגדרתם', note: 'הסכמה אופציונלית ולא מסומנת מראש; אין הרשמה אוטומטית או אישור משפטי' },
 { formField: 'form_id ו-submission_id', crmField: 'אסמכתת הגשה ביעד', type: 'מזהים', note: 'מסייעים לקישור ולבירור; אינם הבטחת שליחה בדיוק פעם אחת' },
]

const attributionPoints = [
 {
 title: 'פרמטרים נתמכים בלבד',
 description: 'Formy מעבירה רשימת פרמטרים מוגדרת, ובה utm_source, utm_medium ו-utm_campaign. ערכים חסרים או לא תקינים אינם הופכים למקור אוטומטי.',
 },
 {
 title: 'קישור הטופס והטמעה',
 description: 'פרמטר בקישור הטופס גובר על אותו פרמטר שמועבר מדף המארח דרך ה-SDK. בדקו את אופן ההטמעה שבו תשתמשו בפועל.',
 },
 {
 title: 'בלי השלמת נתונים מומצאת',
 description: 'אין בחוזה ה-Webhook הזה הבטחה ל-referrer מלא, לדף נחיתה, למכשיר או ל-GA Client ID. אין להסיק ״אורגני״ או ״ישיר״ רק מכך שאין UTM.',
 },
 {
 title: 'לא אירוע מכירה',
 description: 'הגשת טופס אינה אירוע של לקוח שנרכש. אין לשלוח תשובות אישיות לכלי אנליטיקה כחלק ממיפוי CRM.',
 },
 {
 title: 'מיפוי נפרד ביעד',
 description: 'בחרו במפורש אילו פרמטרים לשמור ולאיזה שדה. Formy אינה יוצרת אוטומטית תגית או אובייקט Campaign ב-CRM.',
 },
 {
 title: 'מקור מדווח, לא הוכחה',
 description: 'משיב יכול לשנות פרמטרים בקישור. הנתונים מספקים הקשר, לא אימות מקור או בסיס יחיד לחישוב הכנסה והחזר השקעה.',
 },
]

const biDestinations = [
 {
 name: 'דוח מעל נתוני ה-CRM',
 methodLabel: 'הגדרה חיצונית',
 methodClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 description: 'אם מערכת הדוחות שלכם יכולה לקרוא את ה-CRM, הגדירו זאת מול ספקי המערכות ובדקו הרשאות ושדות. זה אינו חיבור BI שמוגדר ב-Formy.',
 bullets: [
 'הגדירו בנפרד הגשה, טיפול ופגישה',
 'בדקו אילו רשומות נכללות ומתי עודכנו',
 'תעדו את מקור הראיה לכל תוצאה עסקית',
 ],
 },
 {
 name: 'Google Sheets למעקב',
 methodLabel: 'חיבור Formy נפרד',
 methodClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 description: 'חיבור Google Sheets כלול ב-Free לאחר חיבור חשבון והגדרת יעד. בדקו אילו עמודות נכתבות; אין להניח שכל מטא-נתון קמפיין מופיע בגיליון.',
 bullets: [
 'שורה בגיליון אינה רשומת CRM',
 'בדקו כותרות וערכים אחרי שינוי שדות',
 'דוח מעל הגיליון דורש הגדרה נפרדת',
 ],
 },
 {
 name: 'מקבל נתונים או מחסן נתונים',
 methodLabel: 'פיתוח או אוטומציה חיצונית',
 methodClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 description: 'אפשר לתכנן מקבל לנתוני ה-Webhook, אך אימות, שמירה, מדיניות כפילויות והרשאות הם חלק מהפתרון החיצוני. אין כאן מחסן נתונים מובנה.',
 bullets: [
 'שמרו רק שדות נחוצים',
 'בדקו שמירה וקריאה חוזרת של נתוני דמה',
 'אל תערבבו ספירת הגשות עם הכנסה',
 ],
 },
]

const connectionMethods = [
 {
 icon: 'i-lucide-plug-zap',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'Make ושירות אוטומציה חיצוני',
 description: 'חיבור Make של Formy שולח נתוני הגשה לכתובת שהוגדרה. ממשיכים את התהליך בשירות החיצוני, שבו בוחרים פעולת CRM וממפים שדות.',
 bestFor: 'כאשר לשירות יש מודול מתאים לפעולה ולחשבון שלכם, ומי שמתחזק את התרחיש יכול לטפל בשגיאות.',
 prerequisites: 'חשבון חיצוני, הרשאות, מיפוי ובדיקה. Make כלול ב-Free של Formy; קרדיטים ומגבלות אצל הספק נפרדים.',
 },
 {
 icon: 'i-lucide-webhook',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'Webhook למקבל מתאים',
 description: 'Formy שולחת POST עם JSON לכתובת HTTPS ציבורית שהגדרתם. כאשר מוגדר סוד, ה-Webhook הגנרי מוסיף חתימת HMAC-SHA256 בכותרת X-Webhook-Signature.',
 bestFor: 'כאשר יש מקבל מורשה שיודע לקרוא את מבנה הנתונים, לאמת בקשה ולבצע את פעולת היעד.',
 prerequisites: 'מימוש או הגדרת מקבל, מדיניות כשלים וכפילויות ובדיקת שמירה. אין כאן הבטחת ניסיונות מסירה חוזרים או Replay.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מעקב ידני לפני אוטומציה',
 description: 'אפשר לצפות בתגובות ב-Formy ולהגדיר התראה לכתובת שלכם, ואז להזין ל-CRM רק את מה שנחוץ.',
 bestFor: 'כשהיקף הפניות מאפשר טיפול ידני או כשהחיבור החיצוני עדיין לא נבדק.',
 prerequisites: 'אחראי לטיפול ובדיקת פניות. Free מאפשר חיבור מייל אחד לטופס, לכתובת המשתמש שמגדיר אותו בלבד.',
 },
]

const webhookExample = `POST https://receiver.example.test/formy
Content-Type: application/json
X-Webhook-Signature: sha256=<hmac-of-exact-body-if-configured>

{
  "form_id": 42,
  "form_title": "טופס פנייה לדוגמה",
  "form_slug": "example-inquiry",
  "submission_id": 101,
  "data": {
    "email": {
      "value": "demo@example.test",
      "name": "אימייל",
      "type": "email"
    },
    "need": {
      "value": "בקשת מידע לדוגמה",
      "name": "מה הצורך שלכם?",
      "type": "text"
    }
  },
  "attribution": {
    "utm_source": "example",
    "utm_medium": "email",
    "utm_campaign": "synthetic-demo"
  }
}`

const workflowSteps = [
 {
 title: 'בונים טופס בעברית',
 description: 'מתחילים מהתבנית הקיימת או מעורך ריק. אוספים רק פרטים נחוצים ומגדירים הודעת אישור עם ציפיות למענה.',
 },
 {
 title: 'בוחרים מקבל חיצוני',
 description: 'בוחרים Make או Webhook. מגדירים את השירות וההרשאות ביעד, ולא מניחים שהתחברות לחשבון Formy מחברת גם CRM.',
 },
 {
 title: 'ממפים שדות',
 description: 'ממפים data.<field-id>.value לשדות שנבחרו ביעד. פרמטרי קמפיין נמצאים תחת attribution כאשר הם קיימים; בודקים גם ערכים חסרים.',
 },
 {
 title: 'קובעים אחריות ומדיניות',
 description: 'מגדירים ביעד מי מטפל בפנייה ומה עושים בפנייה חוזרת. תנאי חיבור ב-Formy אינו בעל אחריות, ניקוד התאמה או מנגנון למניעת כפילויות.',
 },
 {
 title: 'בודקים לפני פרסום',
 description: 'בסביבת בדיקה מורשית שולחים שתי פניות דמה, פנייה חוזרת ותשובה שאינה עומדת בתנאי. בודקים שגיאות וקריאה חוזרת של הרשומה ביעד, ללא הודעות ללקוחות.',
 },
]

const useCases = [
 {
 label: 'בקשת הדגמה באתר',
 description: 'אוספים צורך ופרטי קשר לקראת שיחה. החיבור החיצוני צריך להגדיר מי בודק את הבקשה; הטופס אינו קובע פגישה ביומן.',
 },
 {
 label: 'בקשת הצעת מחיר',
 description: 'מוסיפים תקציב ומועד רצוי אם הם נחוצים. הנתונים הם בסיס לבירור, לא עסקה שנוצרה או הכנסה מאומתת.',
 },
 {
 label: 'פנייה לייעוץ',
 description: 'אפשר להתחיל במעקב ידני ובהתראה לכתובת שלכם. מגדירים זמן מענה בהתאם ליכולת העסק, לא לזמן מסירה מובטח של חיבור.',
 },
 {
 label: 'פנייה חוזרת',
 description: 'מזהים ביעד אם איש הקשר כבר קיים ובוחרים כיצד לעדכן מידע. בדקו שהגשה חוזרת אינה יוצרת רשומה או משימה מיותרת.',
 },
 {
 label: 'פנייה עם העדפת דיוור',
 description: 'העדפת דיוור נשאלת בנפרד ואינה מסומנת מראש. עצם הפנייה אינו רישום לרשימה או הרשאה להפעלת רצף שיווקי.',
 },
 {
 label: 'טופס בדף נחיתה',
 description: 'בודקים פרמטרי קמפיין בקישור או בהטמעה. זהו טופס אתר, לא חיבור מובנה לטופסי Facebook Lead Ads.',
 },
]

const routingCapabilities = [
 {
 title: 'בעל אחריות נקבע ביעד',
 description: 'אם נדרש ניתוב לאיש מכירות, מגדירים אותו בשירות החיצוני או ב-CRM ובודקים אותו שם.',
 bullets: [
 'בחרו בעל אחריות או כלל נתמך ביעד',
 'קבעו מה קורה אם אין אחראי זמין',
 'בדקו שהרשומה נראית לאדם שצריך לטפל בה',
 ],
 },
 {
 title: 'תנאי חיבור אינו Qualification',
 description: 'אפשר להתנות חיבור בתשובה. הכלל אינו מאמת כוונת רכישה ואינו הופך את המשיב לליד מתאים.',
 bullets: [
 'השלימו ובדקו את תנאי החיבור',
 'בדקו גם תשובה שלא מפעילה אותו',
 'פנייה חסרה או לא ברורה דורשת מדיניות בירור',
 ],
 },
 {
 title: 'פניות חוזרות וכפילויות',
 description: 'Formy אינה מבטיחה מניעת כפילויות ב-CRM. היעד צריך להגדיר מפתח זיהוי והתנהגות ליצירה או עדכון.',
 bullets: [
 'בדקו אימייל קיים ואימייל חדש',
 'מנעו מחיקה של מידע קיים בגלל ערך חסר',
 'בדקו ביעד מה קרה לפני ניסיון נוסף אחרי timeout',
 ],
 },
 {
 title: 'הצלחה, דילוג ושגיאה',
 description: 'יומן החיבור עוזר לזהות ריצה שנכשלה או דולגה. הצלחת HTTP אינה הוכחת שמירה שמישה ב-CRM.',
 bullets: [
 'דילוג בגלל תנאי אינו מסירה',
 'אפשר להשהות חיבור ולבדוק את ההגדרות',
 'אין הבטחת Replay או שליחה בדיוק פעם אחת',
 ],
 },
 {
 title: 'אובייקטים עסקיים נפרדים',
 description: 'Contact, Deal ו-Company אינם אותה רשומה. אם צריך יותר מאובייקט אחד, יש להגדיר ולבדוק כל פעולה בשירות החיצוני.',
 bullets: [
 'אין יצירת Deal מובנית בטופס',
 'תקציב משוער אינו הכנסה',
 'בדקו גם קישור בין אובייקטים, אם הגדרתם אותו',
 ],
 },
 {
 title: 'התראה שמתאימה לצורך',
 description: 'התראה לכתובת שלכם יכולה להספיק בלי שדרוג. שליחה לנמען אחר או לערוץ אחר תלויה ביכולת ובהגדרה.',
 bullets: [
 'Free: חיבור מייל אחד לטופס, לכתובת המשתמש שמגדיר אותו',
 'מייל למשיב או לנמען אחר זמין במסלול Lite ומעלה',
 'Slack, Discord ו-Telegram דורשים את יכולת האינטגרציות במסלול Basic ומעלה',
 ],
 },
]

const securityPoints = [
 {
 title: 'מקבל HTTPS מורשה',
 description: 'הגדירו כתובת HTTPS ציבורית שבשליטתכם או של שירות שבחרתם. ודאו שהמקבל מתאים לנתונים ולהרשאות הנדרשות.',
 },
 {
 title: 'אימות HMAC לבקשת Webhook',
 description: 'ב-Webhook הגנרי, הגדרת סוד מוסיפה X-Webhook-Signature בערך sha256= ואחריו HMAC של גוף הבקשה. המקבל צריך לאמת את הגוף המקורי; אין להסיק מכך שמירה או מניעת Replay.',
 },
 {
 title: 'הרשאות אצל הספק החיצוני',
 description: 'חיבור לחשבון CRM והרשאותיו מוגדרים אצל הספק או באוטומציה. התחברות Google או Facebook ל-Formy אינה חיבור OAuth ל-CRM.',
 },
 {
 title: 'מינימום מידע נחוץ',
 description: 'ה-Webhook עשוי לכלול גם תשובות לשדות נסתרים. בדקו את גוף הבקשה בפועל והגבילו מידע והרשאות; שדה מוסתר אינו מנגנון סודיות.',
 },
 {
 title: 'הפרדת דיוור מפנייה',
 description: 'אם מבקשים בחירה בדיוור, הגדירו אותה כאופציונלית ולא מסומנת מראש. טיפול בפנייה אינו הרשאה אוטומטית לשיווק.',
 },
 {
 title: 'בדיקה של התהליך המלא',
 description: 'בדקו מי יכול לקרוא נתונים ב-Formy וביעד, מה נשמר ולכמה זמן. אין בדף זה אישור משפטי או הבטחת תאימות לתקנות.',
 },
]

const comparisonRows = [
 {
 criterion: 'איסוף פנייה',
 formy: 'טפסים ותגובות ללא חתימה ללא הגבלה גם ב-Free',
 operator: 'בחירת השדות והודעת האישור',
 receiver: 'טרם נדרשת אוטומציה',
 evidence: 'התגובה מופיעה ב-Formy',
 },
 {
 criterion: 'מיפוי',
 formy: 'data לפי מזהי שדות, attribution כשקיים',
 operator: 'בחירת שדות היעד ומדיניות ערכים חסרים',
 receiver: 'קריאה והמרה לפורמט הנתמך',
 evidence: 'הרשומה ביעד מכילה את הערכים הצפויים',
 },
 {
 criterion: 'אחריות לטיפול',
 formy: 'אין בעל אחריות מובנה ב-CRM',
 operator: 'קביעת אחראי ומחליף',
 receiver: 'שמירת השיוך לפי ההגדרה',
 evidence: 'האחראי רואה את הפנייה ויודע שהיא באחריותו',
 },
 {
 criterion: 'פנייה חוזרת',
 formy: 'אסמכתת טופס והגשה, לא הבטחת Dedupe',
 operator: 'בחירת מדיניות יצירה או עדכון',
 receiver: 'יישום המדיניות וטיפול בשגיאות',
 evidence: 'קריאה חוזרת אחרי פנייה באותו אימייל',
 },
 {
 criterion: 'מסירה',
 formy: 'יומן ריצה עם הצלחה, דילוג או שגיאה',
 operator: 'בדיקת היעד לפני ניסיון נוסף',
 receiver: 'שמירה וחשיפת תוצאת עיבוד',
 evidence: 'לא רק HTTP 200: רשומה שמישה ביעד',
 },
 {
 criterion: 'עלות',
 formy: 'Webhook, Make ו-Google Sheets כלולים ב-Free',
 operator: 'בדיקת הצורך בנמענים או ביכולות נוספות',
 receiver: 'מגבלות ותמחור נפרדים אצל הספק',
 evidence: 'בדיקת המסלול והיקף השימוש אצל כל ספק',
 },
]

const relatedLinks = [
 {
 label: 'תיעוד Make לחיבור HubSpot',
 description: 'תיעוד הספק למודולי אנשי קשר ולהרשאות; בדקו את הפעולה והחשבון שלכם.',
 to: 'https://apps.make.com/hubspotcrm',
 },
 {
 label: 'מגבלות ותמחור Make',
 description: 'קרדיטים, משאבים ומסלולים אצל שירות האוטומציה נפרדים מהחיבור החינמי ב-Formy.',
 to: 'https://www.make.com/en/pricing',
 },
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'הטמעת טפסים באתר',
 description: 'אפשרויות הטמעת טופס באתר והגדרות שכדאי לבדוק לפני פרסום.',
 to: '/features/embed-forms',
 },
 {
 label: 'טפסי לידים ופניות בעברית',
 description: 'תבנית קיימת, שאלות להמשך טיפול ובדיקת חיבור חיצוני.',
 to: '/solutions/lead-generation-forms',
 },
 {
 label: 'Formy מול Zoho Forms',
 description: 'אם העסק כבר עובד ב-Zoho CRM: מה נותן הטופס של Zoho, מה נותנת Formy ומתי עדיף להישאר.',
 to: '/compare/zoho-forms',
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'נקודת פתיחה לבניית טופס; את השדות, התוכן והחיבורים צריך לבדוק בנפרד.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'אנליטיקה ומדידת המרה',
 description: 'היכרות עם נתוני הטופס ועם ההבדל ביניהם לבין תוצאה עסקית.',
 to: '/features/form-analytics',
 },
 {
 label: 'כל האינטגרציות של Formy',
 description: 'בדקו אילו חיבורים זמינים בחשבון ובמסלול שלכם ומה צריך להגדיר.',
 to: { name: 'integrations', state: { ref: 'features_crm_integration_related' } },
 },
 {
 label: 'Webhook לטפסים',
 description: 'העברת JSON למקבל שהגדרתם; בדף זה מפורטות מגבלות המסירה והבדיקה הנדרשת ביעד.',
 to: '/features/webhooks',
 },
 {
 label: 'ניהול לידים ב-monday.com',
 description: 'מידע על חיבור חיצוני אפשרי. אין כאן יצירת פריט או הקצאת אחראי מובנות ב-Formy.',
 to: '/features/monday-integration',
 },
 {
 label: 'מדריך: לידים מהטופס ללוח monday.com',
 description: 'תרחיש Make לייבוא שיוצר פריט לכל פנייה. את העמודות בלוח ממפים בעצמכם, ובודקים את הפריט בלוח.',
 to: '/integrations/how-to-connect-your-form-with-monday',
 },
 {
 label: 'שמירת לידים ב-Notion',
 description: 'בדקו את דרך החיבור ואת הדרישות לשמירה ביעד לפני תכנון מסד לקוחות.',
 to: '/features/notion-integration',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'תבניות לאיסוף פניות כנקודת פתיחה להתאמה, לא תהליכי CRM מוגדרים מראש.',
 to: { name: 'templates', state: { ref: 'features_crm_integration_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'איסוף פניות ללא חתימה נשאר ללא הגבלה גם בחינם. בחרו יכולות נוספות רק אם הן נחוצות.',
 to: { name: 'pricing', state: { ref: 'features_crm_integration_related' } },
 },
]

const faqItems = [
 {
 question: 'האם יש ל-Formy חיבור CRM מובנה?',
 answer: 'לא. אין כאן חיבור CRM מובנה ל-HubSpot, Salesforce, Pipedrive, Zoho או monday, ואין מסך OAuth או מיפוי שדות ייעודי עבורם ב-Formy. אפשר לתכנן חיבור חיצוני דרך Make או מקבל Webhook מתאים, לפי יכולות היעד וההרשאות שלכם.',
 },
 {
 question: 'מה צריך כדי לחבר את הטופס ל-HubSpot דרך Make?',
 answer: 'נדרשים חשבונות מורשים, מודול מתאים לפעולה, מיפוי לפי מזהי השדות ומדיניות לעדכון איש קשר קיים. תיעוד Make מציג מודולי יצירה, עדכון וקריאה, אך צריך להגדיר ולבדוק אותם בחשבון שלכם. אין בדף זה חיבור חי או זמן הקמה מובטח.',
 },
 {
 question: 'איך מחברים את ה-CRM והטפסים למערכת BI כמו Power BI או Looker Studio?',
 answer: 'זהו שלב חיצוני ונפרד. בדקו אם כלי הדוחות יכול לקרוא את ה-CRM או מקור נתונים שהגדרתם, ומהן הרשאותיו. Formy אינה מבטיחה כאן מחסן נתונים או דוח BI מובנה. הגשות, טיפול בפניות והכנסה דורשים ראיות שונות.',
 },
 {
 question: 'איך עובדת העברת UTM ומקור הליד ל-CRM?',
 answer: 'פרמטרים נתמכים מקישור הטופס או מה-SDK של ההטמעה נשלחים תחת attribution כאשר הם קיימים. פרמטר בקישור הטופס גובר על אותו פרמטר מדף המארח. ממפים את הערכים ביעד במפורש; אין הבטחה לנתוני קמפיין בכל הגשה או ל-referrer, למכשיר ול-GA Client ID בחוזה הזה.',
 },
 {
 question: 'האם אפשר לנתב לידים אוטומטית לאיש מכירות נכון?',
 answer: 'ניתוב לבעל אחריות מוגדר באוטומציה או ב-CRM אם הם תומכים בכך. Formy יכולה להתנות הפעלת חיבור בתשובה, אבל אינה מבטיחה כאן round-robin, Qualification או שיוך בעל אחריות. בדקו את השיוך ביעד ואת מי שאמור לטפל בפנייה.',
 },
 {
 question: 'מה קורה אם הליד כבר קיים ב-CRM?',
 answer: 'ההתנהגות נקבעת אצל המקבל או ה-CRM, לא באופן אחיד ב-Formy. הגדירו האם יוצרים או מעדכנים, מהו מפתח הזיהוי ומה עושים בערכים חסרים. בדקו פנייה חוזרת באותו אימייל; אל תניחו ששם חברה או אימייל מבטיחים מניעת כפילויות בכל פעולה.',
 },
 {
 question: 'האם אפשר להעביר שדות מותאמים אישית (Custom Fields) ל-CRM?',
 answer: 'אם היעד והחיבור החיצוני תומכים בהם, ממפים את data.<field-id>.value לשדה המתאים שם. בדקו מזהים, סוגי נתונים וערכי בחירה. אין כאן פיצול שמות, יצירת חברה או המרת טלפון אוטומטיים ב-Formy.',
 },
 {
 question: 'איך מאבטחים את העברת המידע מ-Formy ל-CRM?',
 answer: 'בוחרים מקבל HTTPS מורשה, בודקים הרשאות ואת המידע שנשלח. ב-Webhook הגנרי אפשר להגדיר סוד ואז לאמת אצל המקבל את X-Webhook-Signature מול גוף הבקשה המקורי. חתימה זו אינה הוכחת שמירה, מניעת Replay או אישור לעמידה בדיני פרטיות.',
 },
 {
 question: 'מה קורה אם ה-CRM שלי לא מגיב או יש שגיאה?',
 answer: 'בודקים את יומן החיבור ואת היעד. שגיאת חיבור אינה מחיקת התגובה שכבר נשמרה ב-Formy, אך אין כאן הבטחת ניסיונות מסירה חוזרים או כפתור Replay. אחרי timeout ייתכן שהיעד כבר קיבל את הבקשה; לפני ניסיון נוסף בדקו מה נשמר כדי לא ליצור כפילות.',
 },
 {
 question: 'האם החיבור ל-CRM כלול במסלול החינמי של Formy?',
 answer: 'Webhook, Make ו-Google Sheets כלולים ב-Free, לצד טפסים ותגובות ללא חתימה ללא הגבלה. האוטומציה וה-CRM עשויים לגבות תשלום ולהגביל שימוש בנפרד. התראה חינמית לכתובת שלכם עשויה להספיק; נמענים מתקדמים והסרת מיתוג (במסלול Lite ומעלה) או Slack (במסלול Basic ומעלה) הם יכולות נפרדות, לא דרישה לאיסוף פניות.',
 },
 {
 question: 'אפשר ליצור גם Deal או Opportunity, לא רק Contact?',
 answer: 'רק אם תגדירו פעולה מתאימה בשירות החיצוני ותבדקו אותה. אין יצירת עסקה מובנית ב-Formy. גם רשומת Deal או סכום משוער ב-CRM אינם הוכחה לעסקה שנסגרה או לתשלום שהתקבל.',
 },
 {
 question: 'האם Zapier או n8n הם חיבורים מובנים ל-CRM?',
 answer: 'לא. הם שירותים חיצוניים שדורשים תרחיש והגדרת יעד נפרדים. חיבורי האוטומציה הללו מסומנים כחינמיים בצד Formy, אך זמינות Zapier תלויה גם בהפעלתו בהתקנה. בדקו את הקטלוג בחשבון ואת עלויות ומגבלות הספק; אין להסיק מהם תמיכה בכל CRM.',
 },
 {
 question: 'האם תיבת סימון מספיקה לאישור דיוור או לעמידה בדין?',
 answer: 'אין בדף זה אישור משפטי. הפרידו בחירה אופציונלית בדיוור מבקשת מענה לפנייה, ואל תסמנו אותה מראש. בדקו את הנוסח, ההרשאות, השמירה והעברת המידע בתהליך שלכם; אין כאן הבטחה ליומן הסכמה הכולל IP וגרסת מדיניות.',
 },
 {
 question: 'איך יודעים שהחיבור באמת עובד?',
 answer: 'שולחים נתוני דמה בסביבה מורשית ובודקים לא רק HTTP 200 אלא את הרשומה השמורה, ערכי השדות ובעל האחריות ביעד. בודקים גם תנאי דילוג, שדה חסר, פנייה חוזרת ושגיאה. הדף מציע רשימת בדיקה — הוא אינו מוכיח שחיבור ה-CRM שלכם הושלם.',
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
 ogImageAlt: () => `${appName.value} — טפסים בעברית וחיבור חיצוני ל-CRM`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'אינטגרציה ל-CRM', url: '/features/crm-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'crm-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'חיבור טופס ל-CRM דרך Make או Webhook',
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
 { '@type': 'Thing', name: 'אינטגרציה CRM' },
 { '@type': 'Thing', name: 'lead routing' },
 { '@type': 'Thing', name: 'CRM webhook' },
 { '@type': 'Thing', name: 'attribution UTM' },
 { '@type': 'Thing', name: 'חיבור CRM ל-BI' },
 ],
 })),
 },
 {
 type: 'application/ld+json',
 key: 'crm-faq-jsonld',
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
