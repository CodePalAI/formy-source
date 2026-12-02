<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">Zapier, Make ו-n8n</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אינטגרציה ל-Zapier, Make ו-n8n
 </p>
 <h1
 id="zmi-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חיבור טפסים ל-Zapier, Make ו-n8n: מה נתמך ומה צריך לבדוק
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 Formy יכולה לשלוח נתוני הגשה לכתובת Webhook שהגדרתם. משם, כלי האוטומציה צריך לקבל את הנתונים, למפות שדות ולהפעיל פעולה מורשית במערכת היעד. זהו מדריך לבדיקת התאמה, לא מתכון שנבדק מול חשבון ספק. HTTP 200 אינו הוכחה שהפעולה ביעד הושלמה.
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
 to="/integrations/how-to-connect-your-form-with-zapier"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 Zapier: מדריך חיבור דרך Webhook
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="נקודות לבדיקה">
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
 aria-labelledby="zmi-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה לחבר טפסים לאוטומציה</p>
 <h2 id="zmi-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מהגשת טופס לפעולה ביעד: שלושה שלבים נפרדים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 שליחה מ-Formy, הרצה בכלי האוטומציה ותוצאה נכונה ביעד הן בדיקות שונות. צריך להגדיר הרשאות, מזהי שדות, תנאי הפעלה וטיפול בכישלון לכל תהליך. אם אין צורך בהעברה למערכת אחרת, אפשר להישאר עם צפייה בתגובות ב-Formy; טופס מובנה במערכת היעד עשוי להיות חלופה פשוטה יותר.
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

 <!-- Platform fit -->
 <section
 id="platforms"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-platforms-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">Zapier, Make או n8n &mdash; מה מתאים לי?</p>
 <h2 id="zmi-platforms-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 אפליקציה ייעודית ו-Webhook כללי אינם אותו חיבור
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ל-Formy אין אפליקציה בקטלוג של Zapier. מחברים את Formy ל-Zapier דרך אינטגרציית ה-Webhook של Formy: ב-Zapier יוצרים טריגר Catch Hook של Webhooks by Zapier, ואת הכתובת שהוא נותן מדביקים בטופס. כרטיס Make ב-Formy אינו מפנה עוד להזמנה חיצונית: מדביקים בו כתובת Custom Webhook של Make, כמו במסלול ה-Webhook הכללי. אפליקציית Formy ל-Make פורסמה ב-23 באוקטובר 2026 כאפליקציה שזמינה בהזמנה בלבד, ובאותו יום נשלחה לבדיקה של Make. האפליקציה עוד לא אושרה ואינה מופיעה בקטלוג האפליקציות של Make, ולכן אין עדיין מודול ציבורי זמין, וכדי להתחבר לא צריך הזמנה: מדביקים בכרטיס Make כתובת Custom Webhook.
 </p>
 <p class="mt-4 text-sm leading-7 text-ink-600">
 תרחיש שצריך לשלוף רשימת טפסים ושדות, לרשום Webhook בעצמו או לשלוח מסמך לחתימה משתמש בנקודות הקצה של Formy לאוטומציה, עם טוקן API. הן מתועדות ב<NuxtLink to="/developers/automation" class="font-semibold text-brand-700 hover:text-brand-800">תיעוד נקודות הקצה לאוטומציה</NuxtLink> (באנגלית).
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="platform in platformFit"
 :key="platform.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-center gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', platform.accentClass]" aria-hidden="true">
 <UIcon :name="platform.icon" class="h-5 w-5" />
 </span>
 <h3 class="text-lg font-bold text-ink-950">{{ platform.title }}</h3>
 </div>
 <p class="mt-3 text-sm leading-6 text-ink-600">{{ platform.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתאים ל</dt>
 <dd class="mt-1 text-ink-600">{{ platform.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">איך מתחברים</dt>
 <dd class="mt-1 text-ink-600">{{ platform.connection }}</dd>
 </div>
 </dl>
 </article>
 </div>
 <p class="mt-8 max-w-3xl text-sm leading-7 text-ink-700">
 רוצים לשאול את ChatGPT או את Claude על הטפסים והתגובות, בלי לבנות אוטומציה? זה חיבור מסוג אחר:
 <NuxtLink to="/features/ai-assistants" class="font-semibold text-brand-700 underline underline-offset-4">חיבור ChatGPT ו-Claude לטפסים דרך MCP</NuxtLink>,
 שבו העוזר קורא רק את מה שאישרתם, ורק כשאתם שואלים אותו.
 </p>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות האוטומציה</p>
 <h2 id="zmi-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חוזה הנתונים ומגבלות השליחה שכדאי להכיר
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

 <!-- Popular destination apps -->
 <section
 id="apps"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-apps-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">בחירת יעד</p>
 <h2 id="zmi-apps-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 דוגמאות ליעדים שדורשים בדיקה נפרדת
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 הרשימה אינה קטלוג מחברים מובנים של Formy ואינה עדות לשימוש של לקוחות. לכל יעד צריך לבדוק אם כלי האוטומציה מציע את הפעולה הרצויה, מהן ההרשאות והמגבלות שלה, ואיך מאשרים שהתוצאה נשמרה במקום הנכון.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="group in popularApps"
 :key="group.category"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ group.category }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ group.description }}</p>
 <ul class="mt-3 flex flex-wrap gap-2">
 <li
 v-for="app in group.apps"
 :key="app"
 class="rounded-full border border-ink-100 bg-surface-sunken/70 px-2.5 py-1 text-xs font-medium text-ink-700"
 >
 {{ app }}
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
 aria-labelledby="zmi-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מחברים</p>
 <h2 id="zmi-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמש בדיקות לפני שמסתמכים על אוטומציה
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
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
 </li>
 </ol>
 </div>
 </section>

 <!-- Recipes -->
 <section
 id="recipes"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-recipes-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תרחישי אוטומציה</p>
 <h2 id="zmi-recipes-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שתי דוגמאות לתכנון תהליך, לא אוטומציות מותקנות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אלה דוגמאות רעיוניות לליד ולפניית שירות ללא חתימה. כל אחת דורשת הגדרה ובדיקה נפרדת של המתווך והיעד; הן אינן תיאור של תהליך שנבדק מול ספק או של לקוחות שמשתמשים בו.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 lg:grid-cols-2">
 <li
 v-for="recipe in recipes"
 :key="recipe.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <p class="text-xs font-semibold uppercase tracking-wide text-brand-700">{{ recipe.audience }}</p>
 <h3 class="mt-2 text-lg font-bold text-ink-950">{{ recipe.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ recipe.description }}</p>
 <ol class="mt-4 space-y-2 text-sm text-ink-700">
 <li
 v-for="(action, index) in recipe.steps"
 :key="action"
 class="flex items-start gap-2"
 >
 <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700 ring-1 ring-brand-100">{{ index + 1 }}</span>
 <span>{{ action }}</span>
 </li>
 </ol>
 </li>
 </ul>
 </div>
 </section>

 <!-- CRM through Make -->
 <section
 id="crm"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-crm-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">CRM דרך Make</p>
 <h2 id="zmi-crm-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חיבור ל-CRM דרך Make: HubSpot כדוגמה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אין ב-Formy חיבור CRM מובנה ל-HubSpot, ל-Salesforce, ל-Pipedrive, ל-Zoho או ל-monday. Formy שולחת את ההגשה לכרטיס Make או ל-Webhook, והפעולה ב-CRM מוגדרת בתרחיש שלכם. זה מסלול לתכנון ולבדיקה בחשבון שלכם; לא הרצנו אותו מול חשבון HubSpot.
 </p>
 </div>
 <div class="mt-10 grid gap-8 lg:grid-cols-2">
 <div>
 <h3 class="text-lg font-bold text-ink-950">HubSpot דרך Make, שלב אחר שלב</h3>
 <ol class="mt-4 space-y-3 text-sm leading-6 text-ink-700">
 <li
 v-for="(step, index) in crmSteps"
 :key="step"
 class="flex items-start gap-2"
 >
 <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[11px] font-bold text-brand-700 ring-1 ring-brand-100">{{ index + 1 }}</span>
 <span>{{ step }}</span>
 </li>
 </ol>
 <h3 class="mt-8 text-lg font-bold text-ink-950">שדות קמפיין (UTM)</h3>
 <p class="mt-3 text-sm leading-6 text-ink-700">
 פרמטרי קמפיין נתמכים, כמו utm_source, utm_medium ו-utm_campaign, נקראים מקישור הטופס או מועברים מדף המארח דרך ה-SDK של ההטמעה. כשהם קיימים, הם נשלחים בנפרד תחת attribution, למשל attribution.utm_source, ופרמטר בקישור הטופס גובר על אותו פרמטר מדף המארח. בחרו במפורש לאיזה שדה ב-CRM נכנס כל פרמטר. Formy לא יוצרת אובייקט Campaign ב-CRM, ומשיב יכול לשנות פרמטרים בקישור, כך שזה מידע על המקור ולא הוכחה שלו.
 </p>
 <h3 class="mt-8 text-lg font-bold text-ink-950">רשימת בדיקה לפני פרסום</h3>
 <ul class="mt-3 list-disc space-y-2 ps-5 text-sm leading-6 text-ink-700">
 <li v-for="item in crmChecklist" :key="item">{{ item }}</li>
 </ul>
 </div>
 <div class="overflow-hidden rounded-lg border border-ink-100 bg-white">
 <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <caption class="px-4 pt-4 text-start text-base font-bold text-ink-950">מיפוי שדות לדוגמה</caption>
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">ב-Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">ב-CRM</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">מה לבדוק</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in crmMappingRows" :key="row.formField">
 <th scope="row" class="px-4 py-3 align-top font-semibold text-ink-950" dir="auto">{{ row.formField }}</th>
 <td class="px-4 py-3 align-top text-ink-700">{{ row.crmField }}</td>
 <td class="px-4 py-3 align-top leading-6 text-ink-700">{{ row.note }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-600">
 אותם מזהי שדות עובדים גם בכיוון ההפוך: מערכת CRM יכולה לבנות לכל לקוח קישור לטופס שהפרטים שלו כבר בו, למשל עם מספר הלקוח בשדה מוסתר, כדי שהתגובה תחזור מזוהה. הפורמט, הנעילה ומה לא לשים בקישור:
 <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור אישי עם מילוי מראש</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Notion through Make -->
 <section
 id="notion"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-notion-heading"
 >
 <div class="mx-auto max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">Notion דרך Make</p>
 <h2 id="zmi-notion-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 Notion דרך Make: מה לבדוק ב-Database
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אין ב-Formy מחבר מובנה ל-Notion. אם הצוות כבר עובד ב-Notion, בדקו קודם אם Notion Forms מספיק לכם. אם אוספים ב-Formy, שולחים את ההגשה לתרחיש Make שיוצר רשומה ב-Database. גם כאן מדובר במסלול לבדיקה בחשבון שלכם; לא הרצנו אותו מול Database ב-Notion.
 </p>
 <ul class="mt-6 list-disc space-y-2 ps-5 text-base leading-7 text-ink-700">
 <li v-for="item in notionChecks" :key="item">{{ item }}</li>
 </ul>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="zmi-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="zmi-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 למי כדאי לבדוק תהליך כזה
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
 aria-labelledby="zmi-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">נקודת התחלה לטופס</p>
 <h2 id="zmi-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תבניות טופס לבחינת השדות הדרושים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 תבנית טופס אינה כוללת אוטומציה מחוברת. לאחר יצירת טופס מתבנית, בדקו את מזהי השדות, סוגי הערכים וההרשאות של העותק שלכם לפני שתגדירו פעולה במערכת חיצונית.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in automationTemplates"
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
 aria-labelledby="zmi-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="zmi-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="zmi-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="zmi-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על Zapier, Make ו-n8n עם Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="zmi-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="zmi-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מתחילים מטופס ומתוצאה מוגדרת
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר ליצור טופס ב-Formy בחינם ולבדוק אם בכלל נדרשת אוטומציה. Webhook הוא אינטגרציה, לא שדה בטופס; כלי האוטומציה והיעד עשויים לדרוש מנוי והרשאות נפרדים. אין צורך להוסיף חתימה לליד או לפניית שירות רגילה.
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
 :to="{ name: 'pricing', state: { ref: 'features_zapier_make_integration_final' } }"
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
import { stripBidiMarks } from '~/lib/bidi.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/zapier-make-integration` : '/features/zapier-make-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/zapier-make-integration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_zapier_make_integration' } }, label: 'יצירת טופס לתהליך עבודה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_zapier_make_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_zapier_make_integration' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_zapier_make_integration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_zapier_make_integration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-26'

const seoTitle = computed(() => `Zapier ו-Make ו-n8n: בדיקת חיבור טפסים | ${appName.value}`)
const seoDescription = computed(() => 'מה Formy שולחת ב-Webhook, איך בודקים מיפוי שדות ומה ההבדל בין אישור HTTP לפעולה שהושלמה ביעד. מגבלות חיבור, הרשאות ועלויות נפרדות של כלי האוטומציה.')
const seoKeywords = 'Zapier בעברית, חיבור טפסים ל-Zapier, אינטגרציה Zapier טפסים, חיבור Make לטופס, n8n טפסים, אוטומציה לטפסים בעברית, חיבור טופס ל-CRM, חיבור טופס ל-Salesforce, חיבור טופס ל-HubSpot, חיבור טופס ל-monday, חיבור טופס ל-Notion, אוטומציה לידים, Webhook טופס, Zapier Formy, Make Formy, n8n Formy, אוטומציות עסק קטן, Zap לטופס, no-code אוטומציה, Formy אינטגרציה'

const heroProof = [
 'Webhook ב-Formy במסלול Free',
 'חיבור חיצוני דורש הגדרה',
 'מיפוי לפי מזהי שדות',
 'הרשאות נפרדות ביעד',
 'בדיקת כישלון וכפילויות',
 'אישור קבלה אינו השלמה',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'platforms', label: 'Zapier, Make, n8n' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'apps', label: 'בחירת יעד' },
 { id: 'workflow', label: 'בדיקות מוכנות' },
 { id: 'recipes', label: 'תרחישים' },
 { id: 'crm', label: 'CRM' },
 { id: 'notion', label: 'Notion' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'שליחה לכתובת שהגדרתם',
 description: 'אינטגרציית Webhook פעילה יכולה לשלוח נתוני הגשה כשהתנאים שלה מתקיימים. תורים, זמינות ושגיאות עשויים לעכב או למנוע את המשך העיבוד.',
 },
 {
 icon: 'i-lucide-puzzle',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'פעולה מוגדרת במערכת היעד',
 description: 'יצירת רשומה, עדכון שדה ושליחת הודעה הן פעולות שונות. בדקו שהמודול הנבחר תומך בפעולה, בחשבון ובסוגי השדות הדרושים לכם.',
 },
 {
 icon: 'i-lucide-languages',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'ערכים ומזהי שדות',
 description: 'הנתונים כוללים ערך, שם וסוג תחת מזהה השדה. עברית במטען אינה הוכחה שהיעד קיבל מספר טלפון, תאריך או ערך בחירה בפורמט הנדרש.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'אימות בקשה לפי ההגדרות',
 description: 'אינטגרציית Webhook הכללית יכולה לצרף HMAC רק אם הוגדר סוד. המקבל צריך לאמת את גוף הבקשה המקורי; זו אינה חתימת מסמך או הגנה מפני כל בקשה חוזרת.',
 },
 {
 icon: 'i-lucide-refresh-cw',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'אירועים מקומיים והיסטוריית המקבל',
 description: 'Formy מציגה אירועי אינטגרציה עם הצלחה, שגיאה או דילוג ופרטים זמינים. יש לבדוק בנפרד את היסטוריית כלי האוטומציה ואת התוצאה ביעד.',
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'קבצים דורשים טיפול נפרד',
 description: 'קישור לקובץ אינו הוכחה שהקובץ נשמר ביעד. קישורים עשויים לפוג, וצירוף PDF מותנה בהגדרות ובזמינות התוצר. העלאה ליעד היא פעולה נפרדת.',
 },
]

const platformFit = [
 {
 title: 'Zapier',
 icon: 'i-lucide-bolt',
 accentClass: 'bg-orange-50 text-orange-700 ring-1 ring-orange-100',
 description: 'ל-Formy אין אפליקציה בקטלוג של Zapier. Zap מקבל תגובה חדשה מ-Formy דרך Webhooks by Zapier, לא דרך התחברות לחשבון Formy או OAuth.',
 bestFor: 'מי שכבר משתמש ב-Zapier ויכול לבדוק את הפעולה, ההרשאות ומסלול החיוב הנדרשים.',
 connection: 'ב-Zapier יוצרים טריגר Catch Hook של Webhooks by Zapier ומעתיקים את הכתובת שלו. ב-Formy מוסיפים לטופס התראת Webhook ומדביקים בה את הכתובת. אינטגרציית Webhook זמינה בכל המסלולים של Formy, כולל Free. התראת Webhook מנסה שוב אחרי כישלון, וחותמת על הבקשה כשמוגדר סוד.',
 },
 {
 title: 'Make',
 icon: 'i-lucide-workflow',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 description: 'ב-Make, את הכתובת נותן מודול Custom Webhook שמוסיפים לתרחיש. קבלת הנתונים אינה יוצרת מיפוי או פעולה תקינה במערכת היעד מעצמה.',
 bestFor: 'מי שכבר בונה תרחישים ב-Make ויכול לבדוק בחשבון שלו את הפעולה, ההרשאות והעלות.',
 connection: 'כרטיס Make ב-Formy נערך בתוך המוצר: מדביקים בו כתובת Custom Webhook, והטופס שולח אליה. אין כאן אימות של מודול Make ייעודי, של פרטי החיבור שלו או של מיפוי תקין בצד המקבל. כרטיס Make שולח כל תגובה פעם אחת, בלי חתימה ובלי ניסיון חוזר.',
 },
 {
 title: 'n8n',
 icon: 'i-lucide-server',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 description: 'כמו ל-Zapier, גם ל-n8n מתחברים דרך אינטגרציית ה-Webhook של Formy: התגובות מגיעות לכתובת של צומת Webhook, ומשם התהליך שבניתם ב-n8n ממשיך אותן ליעד.',
 bestFor: 'צוותים שכבר עובדים עם n8n ויכולים לבדוק בעצמם את הגישה, האחסון והעברת הנתונים לכל יעד.',
 connection: 'ב-n8n מוסיפים לתהליך צומת Webhook ומעתיקים את הכתובת שלו. ב-Formy מוסיפים לטופס התראת Webhook ומדביקים בה את הכתובת. את הכתובת שמתאימה לתהליך פעיל ואת אופן האימות בודקים ב-n8n.',
 },
]

const capabilities = [
 {
 title: 'מטען הגשה לפי מזהי שדות',
 description: 'ממפים ערך מתוך data[field-id].value, לצד name ו-type. שינוי שם השדה אינו הופך אותו למזהה חדש, אבל מחיקה, יצירה מחדש או שינוי סוג מחייבים בדיקת מיפוי.',
 bullets: [
 'form_id ו-form_title מזהים את הטופס; submission_id מצורף כשזמין',
 'attribution מצורף כשקיימים נתוני מקור, ולא כרשימת UTM או IP מובטחת',
 'שדות מוסתרים נכללים במטען: אין להשתמש בהסתרה כאמצעי למניעת שיתוף',
 ],
 },
 {
 title: 'Zapier: כתובת Catch Hook, לא אפליקציה',
 description: 'ב-Zapier, הטופס מתחבר לטריגר Catch Hook של Webhooks by Zapier, לא לאפליקציה עם התחברות לחשבון.',
 bullets: [
 'שולחים תגובת בדיקה מהטופס ולוחצים Test trigger לפני המיפוי',
 'שדה בלי ערך אינו נשלח: מלאו בתגובת הבדיקה כל שדה שתרצו למפות',
 'דוגמה שהוצגה בכלי האוטומציה אינה הוכחה להגשה שנשמרה או לפעולה ביעד',
 ],
 },
 {
 title: 'מבנה נתונים ומיפוי ב-Make',
 description: 'חיבור Make של Formy מסיר את המפתחות הישנים submission ו-message מהמטען היוצא. יש להשתמש במפתחות הנוכחיים ולבדוק את אופן הצגתם במקבל.',
 bullets: [
 'זיהוי מבנה מדוגמה אינו ולידציה של הנתונים',
 'דוגמה בלי שדה אופציונלי אינה מכסה את כל הערכים האפשריים',
 'ערכי בחירה, תאריכים, טלפונים וקבצים דורשים התאמה לפעולת היעד',
 ],
 },
 {
 title: 'אימות, כתובת וזמן המתנה',
 description: 'המקבל צריך להיות נגיש בכתובת ציבורית תקינה. שולח ה-Webhook הכללי ממתין עד עשר שניות; תהליך ארוך עשוי להמשיך אצל המקבל גם אחרי שהשולח מדווח על timeout.',
 bullets: [
 'X-Formy-Signature הוא HMAC אופציונלי בחיבור Webhook הכללי כשמוגדר סוד, ולצידו נשלחת גם X-Webhook-Signature הוותיקה; כרטיס Make אינו חותם',
 'אפשר להגדיר כותרות מותאמות במגבלות החיבור; Authorization חסומה',
 'אין כאן הבטחה לאימות HMAC מובנה במקבל, למניעת שליחה חוזרת או לעמידה בדרישה משפטית',
 ],
 },
 {
 title: 'קבלה, הרצה ותוצאה',
 description: 'תשובת HTTP 200 מכלי האוטומציה יכולה לציין רק שהבקשה התקבלה, ולא שהתהליך הושלם.',
 bullets: [
 'בדקו סטטוס ופרטי הרצה במתווך, ואז קריאה חוזרת של הרשומה והערכים ביעד',
 'בדקו בכלי עצמו מה הוא מחזיר כשהתהליך כבוי, נמחק או לא יצר הרצה',
 ],
 },
 {
 title: 'כישלון, תוצאה לא ידועה וכפילויות',
 description: 'אירוע הצלחה ב-Formy אינו אישור לתוצאה העסקית, ואין התחייבות לביצוע פעם אחת בלבד. ה-Webhook הכללי, שדרכו מתחברים גם Zapier ו-n8n, שולח שוב כשהמקבל לא זמין, לא עונה בזמן, מחזיר שגיאת שרת או מבקש להאט: עד שמונה ניסיונות, האחרון כיממה אחרי הראשון. כרטיס Make שולח ניסיון אחד.',
 bullets: [
 'שגיאת הרשאה או מיפוי דורשת תיקון; 429 מחייב טיפול לפי מגבלות המקבל והיעד',
 'בדקו בתרחיש ב-Make מה קורה בו אחרי שגיאה, ואם יש בו ניסיון חוזר',
 'לפני ניסיון חוזר אחרי timeout, בררו אם הפעולה כבר בוצעה; מזהה הגשה לבדו אינו מנגנון למניעת כפילויות',
 ],
 },
]

const popularApps = [
 {
 category: 'CRM ומכירות',
 description: 'בדקו אם נדרשת פנייה חדשה או עדכון איש קשר קיים. כתובת אימייל אינה מזהה ייחודי של פנייה.',
 apps: ['Salesforce', 'HubSpot', 'Pipedrive', 'Zoho CRM', 'monday CRM', 'Close', 'Copper'],
 },
 {
 category: 'ניהול פרויקטים ותפעול',
 description: 'בדקו מזהי לוח או פרויקט, עמודות ניתנות לכתיבה, הרשאות ושיוך אחראים.',
 apps: ['monday.com', 'Asana', 'ClickUp', 'Trello', 'Jira', 'Notion', 'Linear'],
 },
 {
 category: 'מסרים והתראות',
 description: 'בדקו הרשאה לערוץ או לנמען ואת תנאי ספק ההודעות, לרבות הסכמה ועלויות כשנדרשות.',
 apps: ['Slack', 'Microsoft Teams', 'Discord', 'Telegram', 'WhatsApp Business', 'SMS דרך Twilio'],
 },
 {
 category: 'מסדי נתונים וגיליונות',
 description: 'בדקו מזהי גיליון או טבלה, סוגי ערכים, הרשאות ודרך למנוע יצירה כפולה.',
 apps: ['Google Sheets', 'Airtable', 'Notion Databases', 'Microsoft Excel Online', 'PostgreSQL', 'MongoDB'],
 },
 {
 category: 'דיוור וניוזלטרים',
 description: 'פניית שירות אינה הסכמה לדיוור. בדקו הסכמה מתאימה, רשימת יעד ותנאי הספק לפני הוספת נמען.',
 apps: ['Mailchimp', 'ActiveCampaign', 'MailerLite', 'Brevo', 'Klaviyo', 'Smoove', 'Rav Messer'],
 },
 {
 category: 'אחסון קבצים',
 description: 'קישור שהתקבל אינו קובץ בארכיון. בדקו הורדה לפני תפוגה, תיקיית יעד והרשאות צפייה.',
 apps: ['Google Drive', 'Dropbox', 'OneDrive'],
 },
]

const workflowSteps = [
 {
 title: 'מגדירים תוצאה ומינימום נתונים',
 description: 'הגדירו איזו רשומה או פעולה נדרשת ואילו שדות צריך להעביר. בדקו אם צפייה בתגובות או טופס מובנה ביעד מספיקים.',
 },
 {
 title: 'בודקים את מסלול החיבור',
 description: 'בדקו מקבל, הרשאות ומנוי. כתובת בדיקה או דוגמה שהתקבלה אינן חיבור ייצור מאומת.',
 },
 {
 title: 'ממפים את החוזה בפועל',
 description: 'התאימו מזהי שדות לערכים ולסוגים ביעד. כללו מקרי שדה חסר, עברית, בחירה מרובה וקישור שפג תוקפו, לפי הצורך.',
 },
 {
 title: 'מאשרים תוצאה ביעד',
 description: 'בסביבה ובהרשאה מתאימות, נדרשת בדיקה עם שתי הגשות סינתטיות נפרדות ואימות הרשומה והערכים של כל אחת. דוגמת מטען אינה מספיקה.',
 },
 {
 title: 'מתכננים עצירה והתאוששות',
 description: 'הגדירו מי מטפל בשגיאה, איך בודקים תוצאה לא ידועה ואיך מונעים כפילויות לפני שחוזרים על פעולה. אל תסתמכו על אישור HTTP בלבד.',
 },
]

const recipes = [
 {
 audience: 'מכירות B2B',
 title: 'מפניית מכירות לרשומת פנייה ב-CRM',
 description: 'תכנון אפשרי לצוות שרוצה לשמור כל פנייה בנפרד, גם כשאותו אדם פונה שוב. החיבור והמיפוי אינם כלולים בטופס.',
 steps: [
 'מקור: שדות פרטי קשר ותוכן הפנייה, עם מזהה הגשה כשזמין',
 'יעד מתוכנן: רשומת פנייה עם מיפוי ואימות הרשאות נפרדים',
 'קבלה: קריאה חוזרת של הרשומה ובדיקה שלא מוזגה עם פנייה אחרת או נוצרה פעמיים',
 ],
 },
 {
 audience: 'שירות לקוחות',
 title: 'מפניית שירות למשימה במערכת התפעול',
 description: 'תכנון אפשרי לצוות שירות עם מערכת קיימת. סטטוס ואחראי דורשים מזהים וערכים שהיעד מתיר; אין כאן הבטחה להקצאה אוטומטית.',
 steps: [
 'מקור: קטגוריית שירות, תיאור ופרטי קשר נחוצים בלבד',
 'יעד מתוכנן: משימה עם מזהה פנייה וסטטוס נתמך',
 'קבלה: בדיקת המיקום והערכים ביעד לפני הסתמכות על מספר פנייה או הודעת המשך',
 ],
 },
]

const crmSteps = [
 'ב-Make יוצרים תרחיש שמתחיל ב-Custom Webhook, ומדביקים את הכתובת שלו בכרטיס Make בטופס.',
 'שולחים תגובת בדיקה, כדי ש-Make יזהה את מבנה הנתונים.',
 'מוסיפים מודול HubSpot שמתאים לפעולה, למשל יצירה או עדכון של איש קשר. את החשבון ב-HubSpot מחברים בתוך Make, לא ב-Formy.',
 'ממפים את ערכי השדות (data.<field-id>.value) לשדות ב-HubSpot, וקובעים מה קורה כשאיש הקשר כבר קיים.',
 'פותחים את איש הקשר ב-HubSpot ובודקים את הערכים ואת בעל האחריות.',
]

const crmMappingRows = [
 { formField: 'data.<name-id>.value', crmField: 'שם מלא', note: 'אין פיצול אוטומטי לשם פרטי ושם משפחה. בחרו מיפוי שמתאים לשמות שלכם.' },
 { formField: 'data.<email-id>.value', crmField: 'מייל', note: 'בדיקת פורמט אינה אימות בעלות. קבעו מה עושים כשהמייל כבר קיים.' },
 { formField: 'data.<phone-id>.value', crmField: 'טלפון', note: 'התאימו לפורמט שה-CRM מצפה לו, ובדקו גם שדה ריק.' },
 { formField: 'data.<company-id>.value', crmField: 'חברה', note: 'מיפוי טקסט לא יוצר רשומת חברה ולא מקשר אותה לאיש הקשר.' },
 { formField: 'attribution.utm_source', crmField: 'שדה קמפיין שתבחרו', note: 'נשלח רק כשהפרמטר קיים. אל תדרסו ערך קיים בערך ריק.' },
 { formField: 'data.<consent-id>.value', crmField: 'שדה הסכמה נפרד', note: 'הסכמה לדיוור לא מסומנת מראש, ונשמרת בשדה משלה.' },
 { formField: 'form_id, submission_id', crmField: 'אסמכתת הגשה', note: 'עוזרים לקשר רשומה להגשה ולזהות שליחה כפולה.' },
]

const crmChecklist = [
 'שולחים שתי פניות דמה ובודקים ששתיהן נוצרו ב-CRM עם הערכים הנכונים.',
 'שולחים פנייה חוזרת עם אותו מייל ובודקים שהיא מעדכנת או נוצרת לפי המדיניות שקבעתם.',
 'שולחים תשובה שאינה עומדת בתנאי החיבור ובודקים שהיא לא הגיעה ל-CRM.',
 'בודקים ששדה ריק בטופס לא מוחק ערך קיים ב-CRM.',
 'בודקים מי מקבל את הפנייה ב-CRM, ושאף לקוח לא קיבל הודעה בזמן הבדיקה.',
]

const notionChecks = [
 'כל Property ב-Database מקבל ערך מסוג מתאים: תאריך לתאריך, בחירה לבחירה, מספר למספר. שינוי סוג או ערך בחירה חדש מחייב בדיקה מחדש.',
 'לכל Database ב-Notion יש Property אחד מסוג כותרת (Title). בחרו איזה שדה מהטופס ממלא אותו, כדי שרשומות לא ייווצרו בלי שם.',
 'קישורי הקבצים ש-Formy שולחת הם קישורים זמניים. שמרו עותק של הקובץ ב-Notion, או רשמו ב-Database את מזהה ההגשה (submission_id) כדי למצוא אותה ב-Formy.',
 'אחרי תגובת בדיקה, פתחו את ה-Database ובדקו שהרשומה נוצרה בו ולא ב-Database אחר, עם הערכים הנכונים בכל Property.',
]

const useCases = [
 {
 label: 'צוותי מכירות B2B ו-B2C',
 description: 'צוותים שצריכים לשמור פניות ב-CRM ויכולים להגדיר מיפוי, הרשאות וטיפול בפניות חוזרות.',
 },
 {
 label: 'צוותי שירות לקוחות',
 description: 'צוותים שרוצים לבחון העברת פנייה למערכת תפעול קיימת, עם בקרה על רשומות חסרות או כפולות.',
 },
 {
 label: 'מנהלי תפעול',
 description: 'מי שיכול להגדיר תוצאה ברורה, אחראי לתקלות ומדיניות שמירה וחשיפה לכל שירות שמשתתף בתהליך.',
 },
 {
 label: 'סוכנויות שיווק וצוותי no-code',
 description: 'מי שכבר מתחזק כלי אוטומציה ויכול לבדוק את התהליך בחשבון מתאים, בלי להניח שהטופס מגיע עם תרחיש מוכן.',
 },
]

const automationTemplates = [
 {
 label: 'טופס יצירת קשר',
 description: 'בסיס לבחירת פרטי הקשר ותוכן הפנייה; מיפוי ל-CRM מוגדר בנפרד.',
 to: '/templates/client-inquiry-service-request-form-template',
 },
 {
 label: 'טופס הרשמה לאירוע',
 description: 'בסיס לאיסוף נרשמים; רישום לאירוע אינו אישור אוטומטי להוספה לרשימת דיוור.',
 to: '/templates/business-event-registration-form-template',
 },
 {
 label: 'טופס פנייה לשירות לקוחות',
 description: 'בסיס לקטגוריה ולתיאור הפנייה; סטטוס, אחראי וזמן מענה אינם נקבעים ביעד מעצמם.',
 to: '/templates/customer-support-and-inquiry-form-template',
 },
 {
 label: 'טופס מועמדות למשרה',
 description: 'בסיס לפרטי מועמדות; אם משתמשים בהעלאת קבצים (זמינה מ-Lite), נדרש טיפול נפרד באחסון.',
 to: '/templates/job-application-form-template',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'אינטגרציות ב-Formy',
 description: 'דף האינטגרציות הראשי עם Slack ו-Discord (מ-Basic), Google Sheets, Webhooks ועוד.',
 to: { name: 'integrations' },
 },
 {
 label: 'Webhook ישיר מהטופס',
 description: 'הגדרת כתובת מקבל ואימות בקשה בחיבור Webhook, בנפרד מתוצאת העיבוד ביעד.',
 to: '/features/webhooks',
 },
 {
 label: 'סנכרון ל-Google Sheets',
 description: 'מידע על חיבור לגיליון. יש לבדוק זמינות חיבור, הרשאות ותוצאה בגיליון הנכון.',
 to: '/features/google-sheets-integration',
 },
 {
 label: 'Make: מדריך חיבור מלא',
 description: 'חיבור הטופס ל-Make דרך כתובת Webhook: שלבי ההגדרה, מבנה המטען הנשלח ובדיקת התוצאה ביעד.',
 to: '/integrations/how-to-connect-your-form-with-make',
 },
 {
 label: 'monday.com דרך Make: פריט לכל תגובה',
 description: 'תרחיש Make לייבוא שיוצר פריט בלוח monday.com, עם קישור ל-PDF החתום כשהטופס מגדיר זאת. את העמודות ממפים ללוח שלכם.',
 to: '/integrations/how-to-connect-your-form-with-monday',
 },
 {
 label: 'Zapier: מדריך חיבור דרך Webhook',
 description: 'שלב אחר שלב: טריגר Catch Hook ב-Zapier, הדבקת הכתובת בהתראת Webhook בטופס, תגובת בדיקה ומיפוי השדות.',
 to: '/integrations/how-to-connect-your-form-with-zapier',
 },
 {
 label: 'איזו פלטפורמת אוטומציה לחבר לטופס',
 description: 'מה Formy שולחת לכל פלטפורמה, איך מחברים את Make, ומתי עדיף Webhook ישיר בלי פלטפורמת ביניים.',
 to: '/blog/make-vs-zapier-vs-n8n',
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'מידע על תהליך חתימה כשבאמת נדרשת חתימת נמען; הוא נפרד מהעברת נתוני הגשה.',
 to: '/features/digital-signature',
 },
 {
 label: 'טופסי תשלום בעברית',
 description: 'מידע על טפסי תשלום. הגשה אינה הוכחה לתשלום שהושלם או למסמך חשבונאי שהופק.',
 to: '/features/payment-forms',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלולי Formy וההבדלים ביניהם; חיובי כלי האוטומציה ומערכות היעד נפרדים.',
 to: { name: 'pricing', state: { ref: 'features_zapier_make_integration_related' } },
 },
]

const faqItems = [
 {
 question: 'איך מחברים טופס Formy ל-Zapier?',
 answer: 'ל-Formy אין אפליקציה בקטלוג של Zapier. ב-Zapier יוצרים Zap עם טריגר Catch Hook של Webhooks by Zapier, ואת הכתובת שלו מדביקים בהתראת Webhook בטופס ב-Formy. אחר כך שולחים תגובת בדיקה, ממפים את השדות לפעולה ובודקים את התוצאה ביעד. המדריך נשען על אופן השליחה של Formy, ולא על בדיקה מול חשבון Zapier.',
 },
 {
 question: 'מה ההבדל בין Zapier, Make ו-n8n כשמשלבים עם Formy?',
 answer: 'בצד של Formy, את Zapier ואת n8n מחברים דרך התראת Webhook, ואת Make דרך כרטיס Make. שני הכרטיסים שולחים כל תגובה כ-JSON לכתובת שהדבקתם, אבל רק התראת Webhook חותמת על הבקשה כשמוגדר סוד ומנסה שוב אחרי כישלון. בצד של כל כלי בודקים בחשבון שלכם את ההגדרות, המגבלות ומסלול החיוב. בחרו לפי הפעולה הדרושה ויכולת התפעול שלכם, לא לפי הנחה שיש מודול Formy מוכן או שכל הנתונים נשארים בשרת אחד.',
 },
 {
 question: 'איך ממפים שדות בעברית?',
 answer: 'משתמשים במזהה השדה בתוך data ולא בכותרת העברית או ב-slug. לכל שדה מצורפים value, name ו-type. בדקו עברית ואת סוג הערך בפעולת היעד, במיוחד בחירה, תאריך, טלפון ורשימת קבצים. שינוי סוג או יצירת שדה חלופי עשויים לדרוש מיפוי מחדש; שם קריא אינו מבטיח תאימות לכל CRM.',
 },
 {
 question: 'מה קורה אם מערכת היעד נופלת באמצע אוטומציה?',
 answer: 'בודקים בנפרד את אירוע השליחה ב-Formy, הרצת המתווך והתוצאה ביעד. אם הייתה תגובת שגיאה, מטפלים בסיבה לפני חזרה; אם היה timeout אחרי שהפעולה אולי בוצעה, זו תוצאה לא ידועה ויש לברר אותה לפני יצירה נוספת. כרטיס Make שולח כל תגובה בניסיון אחד, ואם Make מנסה שוב בתוך התרחיש, זו אינה הבטחת מסירה של Formy. צריך לתכנן עצירה, טיפול ידני ומניעת כפילויות.',
 },
 {
 question: 'איך מאמתים שה-Webhook הגיע באמת מ-Formy?',
 answer: 'בחיבור Webhook הכללי אפשר להגדיר סוד, ואז נשלחת חתימת HMAC-SHA256 בכותרת X-Webhook-Signature. המקבל צריך לאמת אותה מול גוף הבקשה המקורי, לא JSON ששונה בדרך. בלי סוד אין חתימה כזו, וכרטיס Make אינו מצרף אותה. HMAC אינו מאמת את זהות ממלא הטופס ואינו מונע כשלעצמו שימוש חוזר בבקשה תקינה.',
 },
 {
 question: 'אפשר לשלוח גם קבצים מצורפים וגם PDF חתום באוטומציה?',
 answer: 'המטען יכול לכלול קישורים לקבצים, ו-PDF עשוי להצטרף רק לפי ההגדרות וזמינות התוצר. קישורים יכולים לפוג; צריך לבדוק הורדה והעלאה נפרדות והרשאות ביעד. PDF אינו מוכיח שהנמען השלים חתימה. העלאת קבצים זמינה מ-Lite, ואין צורך להוסיף חתימה לליד או לפניית שירות רגילה.',
 },
 {
 question: 'יש דרך להריץ אוטומציה רק על חלק מההגשות?',
 answer: 'Formy בודקת את תנאי הלוגיקה של האינטגרציה ויכולה לרשום דילוג כשהם אינם מתקיימים. אפשר לבחון גם תנאים במתווך, אך צריך לבדוק כל מסלול בנפרד, כולל ערכים חסרים ותנאי שאינו מתקיים. בקשה שהמקבל קיבל אינה בהכרח הרצה שהמשיכה לפעולה.',
 },
 {
 question: 'מה צריך לבדוק לגבי פרטיות הנתונים?',
 answer: 'הנתונים עוברים לכל שירות שמשתתף בתהליך, גם כשכלי האוטומציה עצמו רץ על שרת שלכם. הגדירו מינימום שדות, הרשאות, שמירה, מחיקה והסכמות מתאימות; זכרו שגם שדות מוסתרים עשויים להישלח. המדריך אינו אישור לעמידה ב-GDPR או בדין הישראלי. בדקו את מדיניות הספקים ואת הדרישות החלות על התהליך עם גורם מתאים.',
 },
 {
 question: 'מה חינמי ב-Formy ומה מחויב בנפרד?',
 answer: 'טפסים ותגובות רגילות ללא חתימה אינם מוגבלים במספרם במסלול Free, כל עוד אין המשך לתהליך חתימה. Webhook ו-Make מוגדרים כ-Free בצד Formy; זה אינו אישור לזמינות אפליקציה חיצונית או פעולה שהושלמה. את העלות בצד של Zapier, ‏Make, ‏n8n, האחסון ומערכות היעד בודקים במסלול שלכם בכל אחד מהם, וב-Zapier גם אם Webhooks by Zapier כלול בו; אין כאן הבטחה לעלות כוללת אפס.',
 },
 {
 question: 'מה רואים בהיסטוריית האינטגרציה של Formy?',
 answer: 'רואים תאריך, סטטוס ופרטי אירוע זמינים, למשל סיבת שגיאה או דילוג. זו אינה תצוגה מלאה של כל בקשה, תגובה ופעולה בהמשך, ואין כאן הבטחה לייצוא לוגים או להתראות כישלון. אירוע הצלחה בשליחה אינו מחליף בדיקת הרצה במתווך וקריאה חוזרת של התוצאה ביעד.',
 },
 {
 question: 'אפשר לחבר את Formy גם ל-Make וגם ל-Zapier בו-זמנית על אותו טופס?',
 answer: 'כן. אפשר להגדיר בטופס כמה אינטגרציות, למשל כרטיס Make והתראת Webhook שמובילה ל-Zapier, וכל אחת שולחת בנפרד. אין להתייחס אליהן כעסקה אחת: חלק מהפעולות עשויות להתבצע ואחרות להיכשל. תכננו זיהוי הגשה וטיפול בתוצאה חלקית לפני חזרה על תהליך שלם.',
 },
 {
 question: 'איך Formy שונה מכלי טפסים אחרים כשמדובר באוטומציה?',
 answer: 'כדאי להשוות את הטופס, החיבור והיעד כשלושה חלקים נפרדים. אם כלי אחר כבר מספק לכם טופס וחיבור מתועדים שעונים לצורך, אין סיבה להחליף רק בגלל אפשרות לשלוח Webhook. אפשר לבחור ב-Formy לצורך הטופס בעברית, אבל צריך לבדוק בנפרד את המיפוי, העלויות והכישלונות; חתימה אינה תנאי לאוטומציה של פנייה רגילה.',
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
 ogImageAlt: () => `${appName.value} — בדיקת התאמה לחיבור טפסים לכלי אוטומציה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'Zapier, Make ו-n8n', url: '/features/zapier-make-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'zmi-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'חיבור טפסים ל-Zapier, Make ו-n8n: מה נתמך ומה צריך לבדוק',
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
 { '@type': 'Thing', name: 'Zapier' },
 { '@type': 'Thing', name: 'Make' },
 { '@type': 'Thing', name: 'n8n' },
 { '@type': 'Thing', name: 'אוטומציה לטפסים' },
 { '@type': 'Thing', name: 'אינטגרציה ל-CRM' },
 ],
 })),
 },
 {
 type: 'application/ld+json',
 key: 'zmi-faq-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'FAQPage',
 '@id': `${canonicalUrl.value}#faq`,
 inLanguage: 'he-IL',
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 mainEntity: faqItems.map((item) => ({
 '@type': 'Question',
 name: stripBidiMarks(item.question),
 acceptedAnswer: { '@type': 'Answer', text: stripBidiMarks(item.answer) },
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
