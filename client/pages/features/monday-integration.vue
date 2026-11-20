<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">חיבור Formy ל-monday.com</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אינטגרציה ל-monday.com
 </p>
 <h1
 id="mon-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חיבור טופס Formy ל-monday.com: מדריך לבדיקת התאמה
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 אין ב-Formy מחבר מובנה ל-monday.com. אפשר לשלוח נתוני טופס ל-Webhook של מערכת מתווכת, כמו Make, ולהגדיר בה פעולה מול הלוח. <span class="font-semibold">המיפוי, ההרשאות והטיפול בכשלים דורשים הגדרה ובדיקה נפרדות.</span> זהו מדריך לבדיקת התאמה, לא מתכון שנבדק מול חשבון Monday.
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
 :to="{ name: 'integrations', state: { ref: 'features_monday_integration' } }"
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
 aria-labelledby="mon-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy ו-monday.com</p>
 <h2 id="mon-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס בעברית ולוח עבודה: שני חלקים שצריך לחבר ולבדוק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם הצוות כבר עובד ב-monday, כדאי לבדוק קודם את WorkForms המובנה. אם בוחרים לאסוף פניות ב-Formy, ה-Webhook יכול להעביר את נתוני הטופס למערכת מתווכת. אישור HTTP מהמערכת המקבלת אינו הוכחה שנוצר פריט תקין בלוח: צריך לבדוק את הלוח, הקבוצה וערכי העמודות בפועל.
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
 aria-labelledby="mon-methods-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">בחירת דרך עבודה</p>
 <h2 id="mon-methods-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חיבור מתווך או טופס מובנה: מה צריך להגדיר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy שולחת JSON לכתובת שהגדרתם באינטגרציה פעילה ובהתאם לתנאים שלה. היא אינה בוחרת לוח Monday, ממירה עמודות או מאמתת את הפריט ביעד. האפשרויות הבאות נבדלות באחריות ההקמה והתחזוקה, ולא מייצגות חיבורים מוכנים.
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

 <!-- Workflow / How it works -->
 <section
 id="workflow"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="mon-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה תנאים לפני שמסתמכים על החיבור
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 התחילו בפנייה ללא קבצים וללא חתימה, בסביבת בדיקה מאושרת ועם נתונים מומצאים בלבד. המטרה היא לא רק לקבל אישור שליחה, אלא לזהות פריט שימושי ביעד ולהבין מה יקרה כשחלק מהתהליך נכשל.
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
 aria-labelledby="mon-recipe-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">רשימת הכנה ל-Make</p>
 <h2 id="mon-recipe-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה לבדוק בתרחיש קליטת ליד או פניית שירות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 תיעוד Make כולל מודולים ליצירת פריט ולקריאת פריט ב-monday, אך עצם קיום המודולים אינו מוכיח שהתרחיש שלכם עובד. הרשימה הבאה היא הכנה לבדיקה, ללא הבטחת זמן הקמה. להגדרה צעד אחר צעד ראו את <NuxtLink to="/integrations/how-to-connect-your-form-with-monday" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">המדריך לחיבור טופס <span class="whitespace-nowrap">ל-monday.com</span></NuxtLink>, שכולל תרחיש מוכן לייבוא ב-Make.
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
 aria-labelledby="mon-mapping-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מיפוי שדות</p>
 <h2 id="mon-mapping-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מיפוי אפשרי: לפי סוג העמודה, לא רק לפי השם שלה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בדקו את מזהי העמודות, הסוגים וההגדרות בלוח שבחרתם. ערכי Formy נמצאים ב-data[field-id].value; שם השדה וסוגו אינם מיפוי מוכן ל-Monday. יש עמודות לקריאה בלבד, וכתיבה לעמודות מחושבות עשויה שלא לשנות את הערך גם כשה-API מחזיר הצלחה.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">שדה ב-Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">עמודה מומלצת ב-monday.com</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">מה צריך לאמת</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in fieldMapping" :key="row.field">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.field }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.column }}</td>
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
 aria-labelledby="mon-automations-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">כשלים וניסיונות חוזרים</p>
 <h2 id="mon-automations-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הצלחה, כשל ותוצאה לא ידועה הם מצבים שונים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy מתעדת תוצאת ניסיון מול המערכת המקבלת, לא תוצאה עסקית בלוח Monday. יש להגדיר במערכת המתווכת טיפול בכשלים, אחראי למעקב והתאמה בין מזהה הפנייה לפריט. אין כאן הבטחה למסירה אוטומטית של כל פנייה או למניעת כפילויות.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="automation in mondayAutomations"
 :key="automation.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ automation.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ automation.description }}</p>
 <p class="mt-3 text-xs font-mono text-ink-500" dir="ltr">{{ automation.recipe }}</p>
 </li>
 </ul>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 לעיון בתיעוד הספקים:
 <a href="https://developer.monday.com/api-reference/docs/error-handling" class="text-brand-700 underline">שגיאות Monday</a>,
 <a href="https://developer.monday.com/api-reference/docs/idempotency" class="text-brand-700 underline">מגבלות Idempotency-Key</a>,
 <a href="https://help.make.com/incomplete-executions" class="text-brand-700 underline">ריצות שלא הושלמו ב-Make</a>.
 </p>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="mon-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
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

 <!-- Boards / templates -->
 <section
 id="boards"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-boards-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תכנון לוח הבדיקה</p>
 <h2 id="mon-boards-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מבנה התחלתי ללוח לידים או שירות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אלו הצעות למבנה לוח, לא תבניות מחוברות או תרחישים שנבדקו. גם לוח CRM דורש אימות של המזהים, סוגי העמודות והרשאות המשתמש בפועל. אין צורך להוסיף חתימה לפניית שירות או לליד רגיל.
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="board in boardTemplates"
 :key="board.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ board.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ board.description }}</p>
 <p class="mt-3 text-xs font-semibold text-brand-700">{{ board.formyTemplate }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="mon-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 Formy עם מערכת מתווכת, monday WorkForms או Fillout
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 WorkForms הוא נקודת פתיחה טבעית לאיסוף פניות ישירות ללוח. Fillout מתעד חיבור Monday ומיפוי שדות, וגם תמיכה בעברית וב-RTL. כדאי לבחור לפי הצורך והתחזוקה הנדרשת, לא מתוך הנחה שרק Formy תומכת בעברית או בחיבור טפסים.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">קריטריון</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">Formy עם monday.com</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">monday WorkForms</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">Fillout</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.formy }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.workforms }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.fillout }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 מקורות שנבדקו ב-5 בספטמבר 2026:
 <a href="https://support.monday.com/hc/en-us/articles/360000358700-Get-started-with-WorkForms" class="text-brand-700 underline">monday WorkForms</a>,
 <a href="https://www.fillout.com/help/monday" class="text-brand-700 underline">מיפוי Monday ב-Fillout</a>,
 <a href="https://www.fillout.com/help/right-to-left-forms" class="text-brand-700 underline">תמיכת RTL ב-Fillout</a>.
 המידע מתאר תיעוד ספקים, לא בדיקה בחשבון מחובר.
 </p>
 </div>
 </section>

 <!-- Security -->
 <section
 id="security"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="mon-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="mon-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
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
 aria-labelledby="mon-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="mon-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="mon-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="mon-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חיבור Formy ל-monday.com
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="mon-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="mon-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 בודקים אם Formy מתאימה לאיסוף הפניות שלכם?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר להתחיל בטופס ללא חתימה ולבחון את איסוף התגובות ב-Formy. החיבור ללוח דורש מערכת מתווכת, הרשאות ובדיקה נפרדת; פתיחת חשבון אינה מחברת אוטומטית ל-Monday.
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
 :to="{ name: 'pricing', state: { ref: 'features_monday_integration_final' } }"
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/monday-integration` : '/features/monday-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/monday-integration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_monday_integration' } }, label: 'יצירת טופס לבדיקה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_monday_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_monday_integration' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_monday_integration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_monday_integration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `חיבור טפסים ל-monday: מיפוי, הרשאות וכשלים | ${appName.value}`)
const seoDescription = computed(() => 'בודקים חיבור טופס בעברית ל-monday? מדריך ל-Webhook דרך מערכת מתווכת: דרישות מיפוי, הרשאות, כשלים וחלופות. ללא מחבר Monday מובנה ב-Formy.')
const seoKeywords = 'חיבור טפסים ל-monday, טפסים בעברית למאנדיי, טופס לידים Monday, טופס פניות שירות Monday, מיפוי שדות Monday, Formy Webhook Make, monday WorkForms'

const heroProof = [
 'Webhook יוצא זמין ב-Free',
 'נדרשת מערכת מתווכת',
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
 { id: 'boards', label: 'תכנון לוח' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'security', label: 'אבטחה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'איסוף הפנייה ב-Formy',
 description: 'אפשר להתחיל בטופס שם, אימייל ונושא. הפריט ב-Monday הוא שלב חיצוני שצריך להגדיר ולאמת בנפרד.',
 },
 {
 icon: 'i-lucide-grid-3x3',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מיפוי לפי מזהים וסוגים',
 description: 'ממפים ערכי שדות ב-Formy לעמודות שהוגדרו בלוח. שינוי סוג עמודה, מחיקה או אפשרות בחירה חדשה מחייבים בדיקה מחדש.',
 },
 {
 icon: 'i-lucide-languages',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'בחירה לפי הצורך',
 description: 'עברית ו-RTL אינם יתרון בלעדי של Formy. בדקו גם WorkForms לאיסוף מובנה ו-Fillout לטפסים חיצוניים עם מיפוי Monday.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'אחריות על התרחיש',
 description: 'המערכת המתווכת אחראית להמרת הנתונים ולפעולה ב-Monday. הקצאת אחראי, תזכורות וניתוב הם הגדרות נפרדות, לא תוצאה מובטחת של ה-Webhook.',
 },
 {
 icon: 'i-lucide-paperclip',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'קבצים הם שלב נוסף',
 description: 'קישור לקובץ אינו קובץ שהועלה ל-Monday. הורדה לפני פקיעת הקישור, העלאה ליעד ואימות הקובץ דורשים טיפול נפרד.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'אימות התוצאה ביעד',
 description: 'בודקים את הפריט עצמו ואת ערכי העמודות. הצלחת שליחה ב-Formy או במערכת המתווכת אינה מחליפה התאמה מול הלוח.',
 },
]

const connectionMethods = [
 {
 icon: 'i-lucide-shuffle',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'חיבור דרך Make',
 description: 'Make מתעד מודולים ליצירת פריט, קריאתו ועדכון עמודות. Formy שולחת לכתובת המקבלת; המודול והמיפוי ב-Make מוגדרים בנפרד.',
 bestFor: 'צוות שכבר מפעיל תרחישי Make ויכול לתחזק את החיבור.',
 requirements: 'חשבון Make, הרשאה מתאימה ל-Monday ומודול נתמך. תיעוד Make מפנה לגרסה 2 של מודולי Monday.',
 setupTime: 'הרשאות, מיפוי, תנאים, טיפול בכשלים וקריאה חוזרת של הפריט.',
 },
 {
 icon: 'i-lucide-bolt',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'monday WorkForms',
 description: 'הטפסים המובנים של Monday מקבלים פניות כפריטים בלוח, לפי תיעוד הספק, ללא צורך ב-Formy כשלב מתווך.',
 bestFor: 'צוות שרוצה בעיקר לאסוף מידע ישירות ללוח הקיים.',
 requirements: 'בדיקת סוגי השאלות, הגדרות השיתוף והמגבלות בחשבון Monday.',
 setupTime: 'התאמת הטופס לעבודה שלכם לפני בחירה בשירות חיצוני.',
 },
 {
 icon: 'i-lucide-code-2',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'שירות מתווך בפיתוח שלכם',
 description: 'שירות שלכם יכול לקבל את ה-JSON של Formy ולממש פעולה מול ה-API של Monday. הפיתוח והתחזוקה אינם חלק ממחבר מובנה של Formy.',
 bestFor: 'צוות טכני עם צורך שלא נענה בתרחיש קיים ויכולת לנטר אותו.',
 requirements: 'ניהול הרשאות וסודות, גרסת API נתמכת, אחסון מצב ותהליך התאוששות.',
 setupTime: 'אין לשלוח את ה-Webhook הגנרי ישירות ל-Monday GraphQL: הוא אינו מכיל פעולת GraphQL או אימות Monday.',
 },
]

const workflowSteps = [
 {
 title: 'מגדירים פנייה מצומצמת',
 description: 'שם, אימייל ונושא הם נקודת פתיחה. מסמנים שדות נחוצים כחובה ומשאירים קבצים וחתימה מחוץ לבדיקה הראשונית.',
 },
 {
 title: 'מגדירים יעד מקבל',
 description: 'את כתובת ה-Webhook יוצרים במערכת המקבלת ומדביקים ב-Formy. אין ב-Formy כתובת Monday מוכנה או בחירת לוח.',
 },
 {
 title: 'מאשרים יעד והרשאות',
 description: 'בוחרים סביבת בדיקה מאושרת ומזהים את הלוח, הקבוצה והעמודות. הרשאה למערכת המתווכת אינה מבטיחה הרשאת כתיבה לכל לוח.',
 },
 {
 title: 'מתכננים מיפוי והתאוששות',
 description: 'מגדירים ערכים מותרים, תנאי ביצוע, מזהה פנייה ומעקב אחר כשל או תוצאה לא ידועה. תכנון זה אינו מובנה ב-Webhook.',
 },
 {
 title: 'מאמתים מול הלוח',
 description: 'לפני שימוש שוטף בודקים שתי פניות נפרדות, משלוח חוזר וכשל. קוראים את הפריט ואת ערכיו ביעד ולא מסתפקים באישור שליחה.',
 },
]

const makeRecipe = [
 {
 title: 'בודקים זכאות ועלויות נפרדות',
 description: 'Webhook ואינטגרציית Make זמינים ב-Free של Formy. חשבון Make וחשבון Monday כפופים למסלולים, להרשאות ולמכסות שלהם.',
 tip: 'קרדיטים של Make אינם מספר פניות: תרחיש יכול לצרוך כמה פעולות לפנייה, כולל קריאות אימות וניסיונות חוזרים.',
 },
 {
 title: 'מזהים את כתובת הקבלה',
 description: 'כתובת Custom Webhook נוצרת ב-Make ומוגדרת כיעד ב-Formy. היא אינה מחברת בפני עצמה ללוח Monday.',
 },
 {
 title: 'בודקים את מבנה הנתונים',
 description: 'הערכים ממופים מתוך data[field-id].value. שמרו גם form_id ו-submission_id כשזמין; אל תבנו מיפוי על כותרת שאלה שאפשר לשנות.',
 tip: 'בהודעת Make של Formy המפתחות הישנים submission ו-message אינם נשלחים. נתוני attribution הם אופציונליים.',
 },
 {
 title: 'מפרידים בין יצירה לאימות',
 description: 'תיעוד Make כולל Create an Item וגם Get an Item. פעולת יצירה דורשת מיפוי והרשאות, ואחריה צריך לבדוק את מזהה הפריט, הלוח, הקבוצה והערכים בפועל.',
 tip: 'עצם הופעת שם המודול בתיעוד אינה בדיקה של התרחיש שלכם.',
 },
 {
 title: 'מגדירים תנאים וכשלים',
 description: 'תנאי באינטגרציית Formy יכול לדלג על שליחה. ניתוב ללוחות שונים וטיפול בשגיאת Monday הם חלק מהמערכת המתווכת. ודאו שפנייה שדולגה אינה מוצגת כהצלחה עסקית.',
 },
 {
 title: 'קובעים תנאי קבלה לפני הפעלה',
 description: 'נדרשת בדיקה מאושרת עם נתונים מומצאים: שתי פניות שונות, שליחה חוזרת, הרשאה חסרה ושגיאת יעד. תעדו תוצאה מול הלוח והגדירו מי מטפל בפנייה שלא הושלמה.',
 tip: 'המדריך אינו מציג בדיקת ספק שבוצעה ואינו מבטיח תרחיש מוכן להפעלה.',
 },
]

const fieldMapping = [
 {
 field: 'שם ונושא הפנייה',
 column: 'Item name / Text / Long text',
 notes: 'שם פריט שאינו ריק; בחירת יעד כתיב לפי סוגו. זהו מיפוי שצריך להגדיר, לא המרה אוטומטית של כל שדה.',
 },
 {
 field: 'שדה אימייל',
 column: 'Email column',
 notes: 'עמודת Email מקבלת כתובת וטקסט להצגה. היא אינה מזהה ייחודי לפנייה ואינה מבטיחה מניעת כפילויות.',
 },
 {
 field: 'שדה טלפון',
 column: 'Phone column',
 notes: 'יש לבדוק את המספר ואת countryShortName. אין להניח שכל מספר ישראלי או להוסיף קידומת אוטומטית ללא אימות.',
 },
 {
 field: 'סוג פנייה או סטטוס התחלתי',
 column: 'Status',
 notes: 'מגדירים מראש התאמה לערך או לאינדקס קיים בלוח. אפשרות חדשה או עמודה מחושבת מחייבות טיפול מפורש ובדיקת הערך שנשמר.',
 },
 {
 field: 'אחראי מטעם הצוות',
 column: 'People',
 notes: 'נדרש מזהה משתמש או צוות מורשה וסוגו, לא שם הלקוח או האימייל שמילא. הקצאה בתורנות אינה חלק מה-Webhook.',
 },
 {
 field: 'קובץ מצורף',
 column: 'Files — פעולה נפרדת',
 notes: 'העלאת קבצים זמינה מ-Lite ב-Formy. קישורים פוקעים; העברת קובץ ל-Monday דורשת הורדה, העלאה ואימות נפרדים.',
 },
 {
 field: 'UTM / מקור פנייה',
 column: 'Text',
 notes: 'ממפים רק attribution שקיים בהודעה. היעדר ערך אינו מקור ידוע, והמיפוי כשלעצמו אינו חישוב ROI.',
 },
 {
 field: 'מזהה פנייה',
 column: 'Text ומעקב במערכת המתווכת',
 notes: 'form_id ו-submission_id לצד יעד החיבור מאפשרים לזהות משלוח חוזר. ניהול מצב ומניעת כפילויות דורשים מימוש נפרד.',
 },
]

const mondayAutomations = [
 {
 title: 'HTTP 200 אינו מספיק',
 description: 'Monday עשויה להחזיר errors או נתונים חלקיים גם עם HTTP 200. בדקו את תוכן התשובה ואת ערכי הפריט ביעד.',
 recipe: 'HTTP 200 is not item proof',
 },
 {
 title: 'הרשאה או עמודה לא תקינה',
 description: 'תקנו הרשאה חסרה, עמודה שנמחקה או ערך שלא הוגדר. ניסיון חוזר ללא תיקון לא פותר את הסיבה לכשל.',
 recipe: 'Configuration: operator review',
 },
 {
 title: 'מגבלת קצב',
 description: 'יש מגבלות נפרדות לקצב, לכמות קריאות ולמורכבות. כבדו Retry-After או retry_in_seconds והגדירו גבול לניסיונות ולתור הממתין.',
 recipe: 'Rate limit: bounded retry',
 },
 {
 title: 'תוצאה לא ידועה',
 description: 'אחרי timeout או שגיאת שרת ייתכן שהפריט כבר נוצר. לפני יצירה נוספת, התאימו את מזהה הפנייה למצב בלוח. אל תניחו שכשל בתשובה פירושו שלא בוצעה כתיבה.',
 recipe: 'Unknown: reconcile before replay',
 },
 {
 title: 'פנייה חוזרת לעומת משלוח חוזר',
 description: 'אותה כתובת אימייל יכולה לייצג שתי פניות שונות. חיפוש לפני יצירה אינו פעולה אטומית: שני ניסיונות מקבילים עלולים ליצור כפילות.',
 recipe: 'Request ID is not customer ID',
 },
 {
 title: 'מגבלות מפתח מניעת כפילויות',
 description: 'Monday מתעדת Idempotency-Key עם מטמון של 30 דקות ומגבלות גודל ותקציב. צריך לבדוק אם הכלי המתווך מעביר אותו. התמיכה אינה הבטחה לביצוע פעם אחת בלבד.',
 recipe: 'Cache is not exactly-once delivery',
 },
]

const useCases = [
 {
 label: 'פניית מכירה',
 description: 'מטרה לבדיקה: שם, אימייל ונושא מגיעים לפריט בלוח הנכון. מוסיפים מקור רק אם הוא קיים בנתונים. שיוך לאיש מכירות נבדק בנפרד.',
 },
 {
 label: 'פניית שירות',
 description: 'מטרה לבדיקה: כל פנייה נפרדת נשמרת גם אם אותו לקוח פנה שוב. מתחילים בפירוט טקסטואלי ומוסיפים קבצים רק לאחר אימות תהליך ההעברה.',
 },
]

const boardTemplates = [
 {
 title: 'לוח לידים לבדיקה',
 description: 'שם פריט, שם פונה, אימייל, נושא, סטטוס ומזהה פנייה. בחרו עמודות רגילות שניתן לכתוב אליהן.',
 formyTemplate: 'הצעת מבנה בלבד; אינה תבנית Formy מחוברת.',
 },
 {
 title: 'לוח שירות לבדיקה',
 description: 'שם פריט, אימייל, סוג פנייה, פירוט, סטטוס ומזהה פנייה. הוספת אחראי מחייבת מזהה משתמש מורשה.',
 formyTemplate: 'אין כאן לוח מותקן, אוטומציית SLA או חיבור מוכן.',
 },
]

const comparisonRows = [
 {
 criterion: 'הדרך ללוח',
 formy: 'Webhook למערכת מתווכת; הגדרת מיפוי ואימות נפרדים.',
 workforms: 'טופס מובנה שיוצר פריטים בלוח לפי תיעוד Monday.',
 fillout: 'מחבר Monday עם מיפוי שדות ותנאי ביצוע לפי תיעוד Fillout.',
 },
 {
 criterion: 'עברית ו-RTL',
 formy: 'טפסים בעברית וב-RTL.',
 workforms: 'בדקו את השפות ואת תצוגת הטופס בחשבון לפני בחירה.',
 fillout: 'מתועדת אפשרות RTL הכוללת עברית; אין צורך לטעון לבלעדיות.',
 },
 {
 criterion: 'עלויות ומגבלות',
 formy: 'Webhook ו-Make זמינים ב-Free; עלות המערכת המתווכת ו-Monday נבדקת בנפרד.',
 workforms: 'בדקו את הזכאות והמגבלות של החשבון והיכולות הנדרשות.',
 fillout: 'בדקו מסלול, מכסת תגובות ודרישות החיבור במחירון העדכני.',
 },
 {
 criterion: 'מתי להתחיל כאן',
 formy: 'כשאיסוף הפניות ב-Formy מתאים לצוות ויש יכולת לתחזק תרחיש חיצוני.',
 workforms: 'כשעיקר הצורך הוא איסוף ישיר ללוח קיים.',
 fillout: 'כשנדרש בונה טפסים חיצוני עם מיפוי Monday מתועד.',
 },
]

const securityNotes = [
 {
 title: 'בחירת כתובת מקבלת',
 description: 'בחרו כתובת HTTPS של מערכת שאושרה לקבל את המידע. בדקו מי ניגש לנתונים במערכת המתווכת וב-Monday.',
 },
 {
 title: 'הרשאות הטוקן',
 description: 'טוקן אישי של Monday יורש את הרשאות המשתמש בממשק; הוא אינו מוגבל מעצמו ללוח אחד. בטוקן יישום יש לבדוק גם את ה-scopes.',
 },
 {
 title: 'סוד Webhook אופציונלי',
 description: 'באינטגרציית Webhook הגנרית אפשר להגדיר HMAC-SHA256. כדי להסתמך עליו, המערכת המקבלת צריכה לאמת את החתימה; אין בכך אימות של פריט ב-Monday.',
 },
 {
 title: 'קישורים ומידע רגיש',
 description: 'אל תציגו טוקנים או קישורי קבצים חתומים בצילומי מסך. שדה מוסתר עשוי להיכלל בנתוני ה-Webhook; הסתרה חזותית אינה בקרת גישה.',
 },
 {
 title: 'תיעוד שאינו הוכחת מסירה',
 description: 'אירועי אינטגרציה ב-Formy מבחינים בין הצלחה, כשל ודילוג. לבדיקת היעד צריך גם את תוצאת המערכת המתווכת ואת הפריט עצמו.',
 },
 {
 title: 'בדיקת פרטיות נפרדת',
 description: 'הגדירו מידע נחוץ, הרשאות, שמירה ומחיקה בכל המערכות. שימוש בטופס או בחיבור אינו אישור לעמידה בדרישות דין או תקן.',
 },
]

const relatedLinks = [
 {
 label: 'המדריך לחיבור טופס ל-monday.com',
 description: 'הגדרה צעד אחר צעד דרך Make, עם תרחיש מוכן לייבוא וקישור ל-PDF החתום כשהטופס מגדיר זאת.',
 to: '/integrations/how-to-connect-your-form-with-monday',
 },
 {
 label: 'כל האינטגרציות של Formy',
 description: 'בדקו אילו חיבורים זמינים ואילו דורשים מערכת חיצונית או הגדרה נוספת.',
 to: { name: 'integrations', state: { ref: 'features_monday_integration_related' } },
 },
 {
 label: 'חיבור הטופס ל-CRM',
 description: 'מידע נוסף לבחינת תהליך קליטת הפניות במערכת ניהול הלקוחות.',
 to: '/features/crm-integration',
 },
 {
 label: 'התראות Slack על כל הגשה',
 description: 'התראת Formy על הגשה היא חיבור נפרד, זמין מ-Basic, ולא אישור ליצירת פריט ב-Monday.',
 to: '/features/slack-integration',
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'הטמעת טופס Formy באתר אינה מגדירה או מאמתת את החיבור ללוח.',
 to: '/features/embed-forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'נקודת פתיחה לטופס; בחירת תבנית אינה כוללת מיפוי או חיבור Monday.',
 to: { name: 'templates', state: { ref: 'features_monday_integration_related' } },
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'לצורך חתימה אמיתי בלבד; ליד או פניית שירות רגילים אינם דורשים חתימה.',
 to: '/features/digital-signature',
 },
 {
 label: 'ייצוא PDF בעברית',
 description: 'הפקת PDF והעברת קובץ ל-Monday הם תהליכים נפרדים.',
 to: '/features/pdf-export',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'הבחינו בין Free לאיסוף רגיל, יכולות בתשלום ועלויות הספקים החיצוניים.',
 to: { name: 'pricing', state: { ref: 'features_monday_integration_related' } },
 },
]

const faqItems = [
 {
 question: 'האם יש ב-Formy מחבר Monday מובנה?',
 answer: 'לא. Webhook או אינטגרציית Make שולחים את נתוני הטופס לכתובת של מערכת מקבלת. את הכתובת יוצרים במערכת המקבלת ומדביקים ב-Formy. בחירת לוח Monday, אימות, מיפוי וטיפול בכשלים נעשים בנפרד. זה אינו חיבור מוכן או מתכון שנבדק מול חשבון Monday.',
 },
 {
 question: 'מה ההבדל בין Formy ל-monday WorkForms?',
 answer: 'WorkForms הוא מוצר הטפסים המובנה של Monday, ומתועד בו איסוף פניות ישירות לפריטים בלוח. כדאי לבדוק אותו קודם כשזה הצורך המרכזי. Formy היא אפשרות לאיסוף טופס חיצוני עם Webhook, אך דורשת חיבור מתווך. גם Fillout מתעד מיפוי Monday ותמיכה בעברית וב-RTL.',
 },
 {
 question: 'האם הקבצים שהלקוח מעלה בטופס נשמרים בפריט ב-monday.com?',
 answer: 'לא באופן מובנה. העלאת קבצים זמינה מ-Lite ב-Formy, וקישורי הקבצים שמועברים החוצה פוקעים לפי ההגדרות. המערכת המתווכת צריכה להוריד את הקובץ ולהעלות אותו ל-Monday בפעולה נפרדת, ואז לבדוק את הקובץ שנשמר. קישור בהודעה או אישור HTTP אינם הוכחה לכך.',
 },
 {
 question: 'איך יודעים שפנייה הגיעה ללוח הנכון?',
 answer: 'צריך לקרוא את הפריט ב-Monday ולבדוק את מזהה הלוח והקבוצה ואת כל הערכים שמופו. ה-API עשוי להחזיר errors או נתונים חלקיים, ובחלק מהעמודות המחושבות ערך לא ישתנה גם בתשובה שנראית מוצלחת. הצלחת ה-Webhook ב-Formy מתייחסת למערכת המקבלת בלבד.',
 },
 {
 question: 'האם החיבור עולה כסף?',
 answer: 'Webhook ואינטגרציית Make זמינים ב-Free של Formy. טפסים ותגובות רגילות ללא חתימה אינם מוגבלים במספרם, כל עוד אין המשך לתהליך חתימה. צפייה בסיסית בתגובות אינה דורשת שדרוג. העלאת קבצים זמינה מ-Lite. עלות Monday והמערכת המתווכת תלויה במסלול, בפעולות ובמכסות שלהם; אין כאן מחיר כולל מובטח או סיבה להוסיף חתימה לפנייה רגילה.',
 },
 {
 question: 'מה קורה אם monday.com לא זמינה רגעית?',
 answer: 'יש לתכנן טיפול לפי סוג הכשל במערכת המתווכת. Make מתעד ניסיונות חוזרים רק בתנאים מסוימים; שמירת incomplete executions כבויה כברירת מחדל ויש לה מגבלות. Formy אינה מממשת ניסיונות חוזרים ייעודיים ל-Monday. אחרי timeout התוצאה יכולה להיות לא ידועה, ולכן צריך לבדוק אם הפריט נוצר לפני יצירה נוספת ולהגדיר אחראי לפניות שלא הושלמו.',
 },
 {
 question: 'איך מעבירים שדות UTM ומקור פנייה לפריט ב-monday?',
 answer: 'כשיש נתוני attribution הם מופיעים לצד data בהודעת ה-Webhook. ממפים רק ערכים שנמצאים בפועל, למשל לעמודות Text. לא בכל הודעה יש מקור פנייה, והיעדר ערך אינו מקור ידוע. המיפוי אינו מוכיח הכנסה או החזר על השקעה.',
 },
 {
 question: 'אפשר ליצור פריט בלוח לפי תשובה בטופס (לוגיקה מותנית)?',
 answer: 'באינטגרציית Formy אפשר להגדיר תנאים שקובעים אם לשלוח את ההודעה. אם הם אינם מתקיימים, הריצה מדולגת. ניתוב בין לוחות או פעולות Monday דורש הגדרה ובדיקה במערכת המתווכת; הצגה או הסתרה של שדה בטופס אינה הגדרה של יעד בלוח.',
 },
 {
 question: 'איך מטפלים בכפילויות — אותו לקוח שולח טופס פעמיים?',
 answer: 'מבחינים בין שליחה חוזרת של אותה פנייה לבין פנייה חדשה של אותו אדם. השתמשו בזהות הפנייה וביעד, ולא רק באימייל. חיפוש לפני יצירה עלול להתחרות בניסיון מקביל. תמיכת Idempotency-Key של Monday מוגבלת ואינה מוכיחה שהכלי המתווך משתמש בה או שיש הבטחת ביצוע פעם אחת בלבד.',
 },
 {
 question: 'איך בודקים התאמה לנפח הפניות?',
 answer: 'סופרים גם קריאות אימות, פעולות קבצים וניסיונות חוזרים. ל-Monday יש מגבלות יומיות, קצב ומורכבות; ל-Make יש קרדיטים, תורים ואחסון. יש לבדוק את המסלול והתרחיש בפועל ולא להסיק ממכסת קרדיטים מספר מובטח של פניות.',
 },
 {
 question: 'איך מגדירים אחראי לפנייה?',
 answer: 'עמודת People משתמשת במזהה משתמש או צוות קיים ומורשה, לא בשם הפונה או באימייל שלו. התחילו בהקצאה מפורשת שנבדקה. תורנות, תזכורות או אוטומציות נוספות הן הגדרות נפרדות ביעד או במערכת המתווכת, ולא יכולת של ה-Webhook.',
 },
 {
 question: 'האם החיבור עומד בתקנות הגנת הפרטיות בישראל?',
 answer: 'אי אפשר להסיק עמידה בדרישות דין מעצם השימוש בטופס או ב-Webhook. יש לבדוק את מטרת האיסוף, המידע המועבר, הרשאות הגישה ומדיניות השמירה והמחיקה בכל המערכות עם הגורם המתאים בארגון. המדריך אינו אישור משפטי או הסמכה.',
 },
 {
 question: 'אפשר לחבר טופס Formy ל-monday CRM ולא רק ללוח רגיל?',
 answer: 'יש לבדוק את הלוח המסוים, ההרשאות, סוגי העמודות והמודול שבו משתמשים. שם מוצר כמו CRM אינו מבטיח שכל עמודה או אוטומציה נתמכת באותו אופן. המדריך אינו מציג חיבור שנבדק ללוחות CRM או סנכרון דו-כיווני.',
 },
 {
 question: 'האם PDF בהודעה מעיד על מסמך חתום שהגיע ל-Monday?',
 answer: 'לא. צירוף PDF ל-Webhook תלוי בהגדרות ובזמינות הקובץ, והוא עשוי להיעדר מההודעה. PDF אינו מוכיח שכל החותמים השלימו את התהליך. גם כשהקובץ קיים, העלאה ואימות שלו ב-Monday הם שלב נפרד שאינו מובנה ב-Formy.',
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
 ogImageAlt: () => `${appName.value} — מדריך לבדיקת חיבור טופס ל-monday.com`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'חיבור ל-monday.com', url: '/features/monday-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'mon-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'חיבור טופס Formy ל-monday.com: מדריך לבדיקת התאמה',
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
 { '@type': 'Thing', name: 'אינטגרציה ל-monday.com' },
 { '@type': 'Thing', name: 'monday.com forms in Hebrew' },
 { '@type': 'Thing', name: 'חיבור טפסים ל-CRM' },
 ],
 })),
 },
 {
 type: 'application/ld+json',
 key: 'mon-faq-jsonld',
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
