<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">העלאת קבצים בטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · העלאת קבצים בטפסים מקוונים
 </p>
 <h1
 id="fu-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 העלאת קבצים בטפסים &mdash; PDF, תמונות ומסמכים לצד פרטי הלקוח
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עם Formy אפשר לבקש מסמך או תמונה בתוך הטופס ולקבל אותם לצד פרטי הפנייה. העלאת קבצים זמינה מ-Lite ומעלה, לא ב-Free. לפני איסוף מסמכים אמיתיים, בדקו את הטופס עם קובץ לדוגמה, את מכסות המסלול ואת הרשאות הגישה.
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
 :to="{ name: 'templates', state: { ref: 'features_file_upload' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות עם העלאת קבצים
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
 height="946"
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
 aria-labelledby="fu-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="fu-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איסוף מסמכים, תמונות וקבצים מלקוחות &mdash; יחד עם פרטי הפנייה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 במקום להתאים ידנית קובץ במייל לפנייה נפרדת, שדה העלאת קבצים מצרף אותו להגשה בטופס. הממלא יכול לבחור קובץ מהמחשב או מהטלפון, ובעל הטופס בודק אותו בהטפסים שלי לצד התשובות. זהו איסוף קבצים &mdash; לא פענוח תוכן, OCR או קליטה אוטומטית בתוכנה משרדית.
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

 <!-- Email vs. form -->
 <section
 id="vs-email"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-vsemail-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">למה לא מייל או וואטסאפ?</p>
 <h2 id="fu-vsemail-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איסוף מסמכים בטופס מקוון לעומת מייל ווואטסאפ &mdash; מה משתנה בתהליך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשמסמכים מגיעים בכמה ערוצים, צריך להתאים אותם לפנייה ולבדוק מה חסר. בטופס אפשר להציג רשימת מסמכים ושדות חובה. עדיין נדרשת בדיקה של המשרד שהקובץ הנכון צורף, שהוא קריא ושהוא מספיק לטיפול.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in vsEmailPoints"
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

 <!-- Comparison -->
 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="fu-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 העלאת קבצים ב-Formy לעומת Google Forms, Microsoft Forms ומייל/וואטסאפ
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בחרו לפי זהות המשיבים, פרטי הפנייה הדרושים ומקום העבודה של הצוות. מגבלות Microsoft נבדקו בתיעוד הרשמי ב-5 בספטמבר 2026; תנאי חשבון ומדיניות ארגונית עשויים לשנות את האפשרויות.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
 <table class="w-full min-w-[720px] border-collapse text-sm">
 <caption class="sr-only">השוואת יכולות העלאת קבצים בין Formy, Google Forms, Microsoft Forms ומייל או וואטסאפ</caption>
 <thead class="bg-ink-50/70 text-ink-700">
 <tr>
 <th scope="col" class="px-5 py-3 text-start font-bold">יכולת</th>
 <th scope="col" class="px-5 py-3 text-center font-bold text-brand-700">Formy</th>
 <th scope="col" class="px-5 py-3 text-center font-bold">Google Forms רגיל</th>
 <th scope="col" class="px-5 py-3 text-center font-bold">Microsoft Forms רגיל</th>
 <th scope="col" class="px-5 py-3 text-center font-bold">מייל / וואטסאפ</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr v-for="row in comparisonRows" :key="row.capability">
 <th scope="row" class="px-5 py-4 text-start font-semibold text-ink-950">{{ row.capability }}</th>
 <td class="px-5 py-4 text-center font-medium text-emerald-700">{{ row.formy }}</td>
 <td class="px-5 py-4 text-center text-ink-500">{{ row.google }}</td>
 <td class="px-5 py-4 text-center text-ink-500">{{ row.microsoft }}</td>
 <td class="px-5 py-4 text-center text-ink-500">{{ row.email }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 ב-Microsoft Forms שאלת העלאת קבצים מוגבלת למשיבים בתוך הארגון; טופס ציבורי ללא קבצים יכול לאפשר תשובות ללא התחברות. אם צריך רק תיקיית קבצים, Request files ב-OneDrive או SharePoint הוא חלופה אמיתית, בכפוף להגדרות המנהל. ב-Formy העלאה בטופס ציבורי אינה דורשת חשבון מהממלא, אך דורשת זכאות מ-Lite אצל בעל הטופס.
 </p>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות העלאת קבצים</p>
 <h2 id="fu-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הגדרת שדה קבצים ובדיקת התאמה לתהליך העבודה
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

 <!-- Formats & limits -->
 <section
 id="formats"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-formats-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סוגי קבצים ומגבלות</p>
 <h2 id="fu-formats-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איזה קבצים אפשר לצרף בטופס, באיזה משקל ובאיזו רזולוציה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אפשר לאסוף PDF, תמונות, מסמכי Office וקובצי CSV. הגדירו סוגי קבצים מותרים, גודל מרבי וטקסט עזרה בעברית לכל שדה. אם נדרשת תקרה קשיחה למספר הקבצים, בדקו התאמה בנפרד; אין כאן הבטחה למינימום או למקסימום כמות ניתנים להגדרה.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
				<table class="w-full border-collapse text-start [&_th]:text-start text-sm">
 <caption class="sr-only">סוגי קבצים, סיומות ומגבלות העלאה ב-Formy</caption>
 <thead class="bg-ink-50/70 text-ink-700">
 <tr>
 <th scope="col" class="px-5 py-3 text-start font-bold">סוג קובץ</th>
 <th scope="col" class="px-5 py-3 text-start font-bold">סיומות</th>
 <th scope="col" class="px-5 py-3 text-start font-bold">שימוש נפוץ</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr v-for="row in formatRows" :key="row.type">
 <th scope="row" class="px-5 py-4 text-start font-semibold text-ink-950">{{ row.type }}</th>
 <td class="px-5 py-4 font-mono text-xs text-ink-600">{{ row.extensions }}</td>
 <td class="px-5 py-4 text-ink-600">{{ row.usage }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 מכסות המסלולים המוגדרות: Lite: עד 10 MB לקובץ ו-500 MB אחסון לסביבת העבודה; Basic: עד 25 MB ו-5 GB; Pro: עד 50 MB ו-20 GB; ללא הגבלה: עד 100 MB לקובץ וללא תקרת אחסון מוגדרת. העלאה זמינה מ-Lite, לא ב-Free. מגבלת ההעלאה בפועל עשויה להיות נמוכה מתקרת המסלול: בדקו מסמך בגודל הנדרש עד לקבלתו והורדתו. רשימת סוגים מותרים אינה תחליף לבדיקת תוכן הקובץ.
 </p>
 </div>
 </section>

 <!-- Security -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-security-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="fu-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 גישה לקבצים: הרשאות במערכת וקישורי הורדה חתומים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מסמכים עשויים לכלול מידע רגיש. אספו רק מה שנחוץ, הגבילו גישה לטופס וקבעו נוהל שמירה ומחיקה. לפני איסוף מידע רגיש, ודאו את דרישות האחסון, ההצפנה, התיעוד והעברת המידע עם הגורם האחראי במשרד; עמוד זה אינו אישור עמידה בחוק או בתקן.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 הפקת קישור הורדה בהטפסים שלי דורשת התחברות והרשאה לטופס. קישור חתום תקף מאפשר הורדה למי שמחזיק בו גם ללא התחברות; אל תפרסמו אותו ואל תעבירו אותו למי שאינו מורשה.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="item in securityPoints"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ item.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="fu-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהכנת הטופס ועד בדיקת הקובץ שהתקבל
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
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-700">
 רוצים שכל קובץ יגיע גם ל-Google Drive, לתיקייה של הלקוח שלו? מ-Lite מחברים את הטופס ל-Drive, ומ-Basic מחלקים את הקבצים לתיקיות לפי התשובות:
 <NuxtLink to="/features/google-drive-integration" class="font-semibold text-brand-700 underline underline-offset-4">שמירת קבצים מטופס ב-Google Drive</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="fu-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="fu-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תהליכים שבהם כדאי לבדוק איסוף קבצים לצד תשובות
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
 aria-labelledby="fu-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
 <h2 id="fu-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 להתחיל מתבנית טופס עם העלאת קבצים, במקום לבנות מאפס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ריכזנו תבניות שבהן שדה העלאת קבצים הוא הלב של התהליך &mdash; קליטת עובד חדש, פנייה לשירות לקוחות, הגשת מועמדות ויומן עבודה. כל תבנית מוכנה בעברית מלאה.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in uploadTemplates"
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

 <!-- Gallery templates whose form already asks for files (SEO + GEO plan item #10) -->
 <CapabilityTemplates
 capability="file-upload"
 title="עוד תבניות שכבר מבקשות קבצים"
 :exclude="uploadTemplates.map((item) => String(item.to).replace(/^\/templates\//, ''))"
 />

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="fu-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="fu-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="fu-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="fu-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על העלאת קבצים בטפסים ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="fu-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="fu-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים לאסוף קבצים מלקוחות בלי לרדוף אחרי מיילים?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פתחו חשבון להכנת הטופס. לפני איסוף קבצים ודאו זכאות מ-Lite, הגדירו סוגים וגודל ובדקו הגשה חיצונית עם מסמך סינתטי. Free אינו כולל שדה העלאת קבצים.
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
 :to="{ name: 'pricing', state: { ref: 'features_file_upload_final' } }"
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
const customDomainsFlag = useFeatureFlagRef('custom_domains', false)
const customDomainsEnabled = computed(() => customDomainsFlag.value === true)
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/file-upload` : '/features/file-upload'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/file-upload']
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
 return { to: { name: 'forms-create', query: { ref: 'features_file_upload' } }, label: 'הכנת טופס — העלאה מ-Lite' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_file_upload' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_file_upload' } }, label: 'פתחו חשבון להכנת טופס' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_file_upload_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_file_upload_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `העלאת קבצים בטפסים מ-Lite — צירוף PDF ותמונות בעברית | ${appName.value}`)
const seoDescription = computed(() => `העלאת קבצים בטפסים בעברית מ-Lite: PDF, תמונות ומסמכים לצד פרטי הפנייה. בדקו גודל קובץ, אחסון, הרשאות וקישורים חתומים לפני איסוף מלקוחות.`)
const seoKeywords = 'העלאת קבצים בטפסים, טופס העלאת קבצים, צירוף קובץ בטופס, העלאת PDF, העלאת תמונה בטופס, איסוף מסמכים מלקוחות, טופס לקליטת קבצים, העלאת מספר קבצים, הגבלת סוג קובץ, הגבלת משקל קובץ, Formy העלאת קבצים, formy file upload'

const heroProof = [
 'העלאה מ-Lite ומעלה',
 'מכסה לפי המסלול',
 'גרירה והשלכה במחשב',
 'בחירת קבצים מהטלפון',
 'קבצים לצד התשובות',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'vs-email', label: 'לעומת מייל' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'formats', label: 'סוגי קבצים' },
 { id: 'security', label: 'אבטחה' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-upload-cloud',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'העלאה ישירה בתוך הטופס',
 description: 'בטופס ציבורי פעיל (מ-Lite אצל בעל הטופס), הממלא מצרף קובץ לצד פרטי הפנייה בלי לפתוח חשבון Formy.',
 },
 {
 icon: 'i-lucide-smartphone',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'בחירת קובץ מהטלפון',
 description: 'אפשר לבחור קובץ מהטלפון. אפשרויות מצלמה וגלריה תלויות במכשיר, בדפדפן ובהגדרות השדה; בדקו את המכשירים שהלקוחות משתמשים בהם.',
 },
 {
 icon: 'i-lucide-mouse-pointer-square-dashed',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'גרירה והשלכה במחשב',
 description: 'אפשר לגרור קובץ לשדה במחשב, לראות מצב טעינה ולקבל הודעת שגיאה כשההעלאה נכשלת. בדקו שהקובץ מופיע לפני שליחת הטופס.',
 },
 {
 icon: 'i-lucide-folders',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מספר קבצים בשדה אחד',
 description: 'אפשר להגדיר שדה שמקבל מספר קבצים — למשל כל המסמכים לקליטת עובד חדש או כל החשבוניות לבקשת החזר — בלי ליצור עשרה שדות נפרדים.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'ניהול הגישה לקובץ',
 description: 'הטפסים שלי בודק הרשאה לפני הפקת קישור. קישור חתום תקף הוא אמצעי גישה למחזיק בו, גם בלי חשבון; יש להגן עליו כמו על המסמך.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'אוטומציה אחרי ההעלאה',
 description: 'התראות ואינטגרציות דורשות הגדרה וזכאות מתאימות. בדקו את יעד הקבצים ואת ההרשאות בפועל; העלאה לטופס אינה הוכחה שהקובץ הגיע למערכת אחרת.',
 },
]

const vsEmailPoints = [
 {
 title: 'בלי מיילים אבודים בתיקיות',
 description: 'הקבצים נשמרים יחד עם הרשומה של הלקוח, לא בערימה של 200 מיילים עם הכותרת "מסמכים".',
 },
 {
 title: 'הלקוח רואה בדיוק מה צריך',
 description: 'במקום "תשלח לי תעודת זהות וחוזה", הטופס מציג בדיוק אילו קבצים, באיזה פורמט ובאיזה משקל — בעברית.',
 },
 {
 title: 'ולידציה אוטומטית',
 description: 'אם הקובץ במשקל הלא נכון או בפורמט הלא נכון, הטופס מציג שגיאה בעברית מיד — לא יום אחרי, כשניסיתם לפתוח אותו.',
 },
 {
 title: 'שיוך להגשה',
 description: 'הקבצים נשמרים לצד תשובות ההגשה. פרטי קשר שהממלא הקליד אינם אימות זהות, ואין להניח שכל העלאה כוללת תיעוד מכשיר או כתובת IP.',
 },
 {
 title: 'הרשאות צוות',
 description: 'שיתוף צוות מתחיל ב-Basic. הגדירו הרשאות לטופס, וזכרו שקישור חתום שהועבר הלאה מאפשר גישה גם מחוץ להטפסים שלי.',
 },
 {
 title: 'מחיקה לפי דרישה',
 description: 'בדקו את מחיקת ההגשה והקבצים בפועל ואת עדכון מכסת האחסון. עותקים שכבר הועברו למייל או למערכת חיצונית דורשים טיפול נפרד.',
 },
]

const comparisonRows = [
 {
 capability: 'הלקוח מעלה קובץ בלי חשבון/התחברות',
 formy: 'בטופס ציבורי, מ-Lite אצל הבעלים',
 google: 'דורש חשבון Google',
 microsoft: 'שאלת קבצים: משיבים בתוך הארגון בלבד',
 email: 'לא רלוונטי',
 },
 {
 capability: 'ממשק עברית מלא ו-RTL',
 formy: 'ממשק עברית ו-RTL',
 google: 'יש לבדוק את הטופס בשפה הדרושה',
 microsoft: 'יש לבדוק את הטופס בשפה הדרושה',
 email: '—',
 },
 {
 capability: 'צילום ישיר מהמובייל',
 formy: 'תלוי במכשיר ובהגדרות',
 google: 'תלוי במכשיר ובדפדפן',
 microsoft: 'תלוי במכשיר ובדפדפן',
 email: 'ידני',
 },
 {
 capability: 'סוגי קובץ, גודל וכמות',
 formy: 'סוגים וגודל לפי השדה והמסלול; תקרת כמות דורשת בדיקה',
 google: 'הגדרות לפי שאלת ההעלאה',
 microsoft: 'עד 10 קבצים; 10 MB,‏ 100 MB או 1 GB לקובץ',
 email: 'לפי מגבלות שירות המייל',
 },
 {
 capability: 'ולידציה והודעות שגיאה בעברית',
 formy: 'כן',
 google: 'יש לבדוק לפי שפת הטופס',
 microsoft: 'יש לבדוק לפי שפת הטופס',
 email: 'אין',
 },
 {
 capability: 'עבודה עם הקבצים שהתקבלו',
 formy: 'הטפסים שלי וקישורי הורדה חתומים, ומ-Lite גם עותק בתיקייה ב-Google Drive',
 google: 'Google Drive של בעל הטופס',
 microsoft: 'OneDrive for Business לפי מדריך ההעלאה',
 email: 'תיבת מייל',
 },
 {
 capability: 'קובץ לצד תשובות הטופס',
 formy: 'בהגשה בהטפסים שלי',
 google: 'בשאלת הקבצים בתשובה',
 microsoft: 'בשאלת הקבצים בתשובה',
 email: 'ידני',
 },
 {
 capability: 'אוטומציה ל-CRM, Drive ו-Webhooks',
 formy: 'Google Drive מובנה מ-Lite; CRM דרך Webhook או Make',
 google: 'למשל דרך Apps Script',
 microsoft: 'דרך Power Automate',
 email: 'לפי שירות המייל והאוטומציה',
 },
 {
 capability: 'מדיניות שמירה ומחיקה',
 formy: 'בדיקת הגשות, קבצים ועותקים חיצוניים',
 google: 'לפי הגדרות ונוהל הארגון',
 microsoft: 'לפי הגדרות ונוהל הארגון',
 email: 'לפי נוהל הארגון',
 },
]

const capabilities = [
 {
 title: 'שדה העלאה גמיש ומוגדר היטב',
 description: 'מ-Lite אפשר להוסיף שדה קבצים ולהגדיר סוגים מותרים, גודל מרבי וטקסט עזרה.',
 bullets: [
 'הגדרה של סוגי קבצים מותרים (PDF, JPG, PNG, DOCX, XLSX ועוד), מ-Lite',
 'הגבלת גודל קובץ בתוך תקרת המסלול',
 'תווית שדה, טקסט עזרה ומסר שגיאה מותאמים בעברית',
 ],
 },
 {
 title: 'בדיקת העלאה בנייד (מ-Lite)',
 description: 'בדקו בחירת קובץ, שגיאות ושליחה במסך קטן לפני הפצת הטופס ללקוחות.',
 bullets: [
 'אפשרויות צילום תלויות במכשיר ובהגדרות השדה',
 'בחירה מקובצי המכשיר בהתאם לדפדפן',
 'גודל יעד מותאם לאצבע, גם בעברית',
 ],
 },
 {
 title: 'גרירה והשלכה בדפדפן (מ-Lite)',
 description: 'אפשר לגרור קבצים לשדה ולבדוק אילו קבצים נוספו לפני שליחת ההגשה.',
 bullets: [
 'גרירה של מספר קבצים יחד ישר אל השדה',
 'מצב טעינה והודעה במקרה של כשל',
 'בדיקת שם הקובץ והסרת קובץ שנבחר בטעות',
 ],
 },
 {
 title: 'ולידציה בעברית ברורה (מ-Lite)',
 description: 'אם הלקוח בחר קובץ שגוי, הוא רואה הסבר ברור בעברית — לא Error 415 באנגלית.',
 bullets: [
 'הודעה אם הקובץ במשקל גבוה מדי, עם המספר המדויק',
 'הודעה אם סוג הקובץ לא מאושר, עם רשימת הסוגים המותרים',
 'רשימת סוגים מותרים אינה הבטחה לסריקת כל תוכן זדוני',
 ],
 },
 {
 title: 'תצוגה וניהול בהטפסים שלי (מ-Lite)',
 description: 'בעל הרשאה יכול להפיק קישור הורדה לקובץ לצד תשובות ההגשה.',
 bullets: [
 'בדיקת שם הקובץ ושיוכו להגשה',
 'הורדת הקובץ לפתיחה בתוכנה מתאימה',
 'אין הבטחה לתצוגה מקדימה לכל פורמט',
 ],
 },
 {
 title: 'אוטומציות אחרי ההגשה',
 description: 'בחרו אינטגרציה שמתאימה ליעד ובדקו את תנאיה. אינטגרציות Pro דורשות Basic ומעלה.',
 bullets: [
 'התראות במייל רק לאחר הגדרה מתאימה',
 'בדיקת קבלת הקובץ ביעד, לא רק הצלחת ההגשה',
 'שמירה על קישורים חתומים שנמסרים למערכת חיצונית',
 ],
 },
]

const formatRows = [
 { type: 'מסמכים', extensions: 'pdf, doc, docx, txt, rtf', usage: 'חוזים, מסמכי קליטה, טפסי הסכמה, סיכומי פגישה.' },
 { type: 'תמונות', extensions: 'jpg, jpeg, png, heic, webp', usage: 'צילום תעודת זהות, רישיון נהיגה, צילום נזק, תמונת מוצר.' },
 { type: 'גיליונות וטבלאות', extensions: 'xls, xlsx, csv', usage: 'איסוף גיליון כקובץ מצורף; לא ייבוא שורות לטופס.' },
 { type: 'מצגות', extensions: 'ppt, pptx, key', usage: 'מצגות מכירה, מצגות גיוס, חומרי שיווק להגשה.' },
 { type: 'תמונות וקטוריות וגרפיקה', extensions: 'svg, ai, eps', usage: 'הגשת לוגו, גרפיקה למיתוג, מצגות הדפסה.' },
 { type: 'מולטימדיה', extensions: 'mp3, mp4, mov, m4a', usage: 'הגשת סרטון הסבר, הקלטת קול, ראיון לעבודה.' },
 { type: 'קבצי ארכיון', extensions: 'zip', usage: 'חבילת מסמכים שהלקוח רוצה להגיש כיחידה אחת.' },
]

const securityPoints = [
 {
 title: 'דרישות אחסון והצפנה',
 description: 'לפני איסוף חומר רגיש, ודאו את דרישות ההצפנה, מקום האחסון והגיבוי עם הגורם האחראי. אין להסיק עמידה בדרישה מסוימת מעצם האפשרות להעלות קובץ.',
 },
 {
 title: 'קישורים חתומים',
 description: 'הפקת קישור בהטפסים שלי דורשת הרשאה. מי שמחזיק בקישור חתום תקף יכול להוריד גם ללא התחברות; יש להימנע מהפצתו מעבר לנדרש.',
 },
 {
 title: 'הרשאות לפי תפקיד',
 description: 'בדקו גישה לטופס מחשבון מורשה ומחשבון לא מורשה. שיתוף צוות דורש Basic ומעלה; קישור חתום שהועבר הלאה הוא גבול גישה נפרד.',
 },
 {
 title: 'דרישות תיעוד',
 description: 'אם נדרש רישום של כל צפייה או הורדה, אמתו זאת בנפרד. שיוך קובץ להגשה אינו הוכחה לקיומו של יומן גישה מלא.',
 },
 {
 title: 'נוהל שמירה ומחיקה',
 description: 'ללא חלון שמירה מוגדר אין מחיקה אוטומטית לפי גיל. יש חריגים להגשות מוגנות, כגון חתומות; בדקו את המחיקה בפועל ואת העותקים החיצוניים לפי הנוהל שלכם.',
 },
 {
 title: 'בדיקת קבצים לפני שימוש',
 description: 'הגדירו סוגים מותרים ובדקו קובץ שהתקבל לפני פתיחתו במערכת משרדית. בדיקות סוג קובץ אינן תחליף למדיניות אבטחה או לסריקת נוזקות.',
 },
]

const workflowSteps = [
 {
 title: 'בוחרים תבנית או טופס קיים',
 description: 'התחילו מתבנית או מטופס ריק עם פרטי פנייה ורשימת מסמכים נחוצה. השתמשו במסמך סינתטי ללא מידע אישי לבדיקה.',
 },
 {
 title: 'מוסיפים שדה העלאת קבצים',
 description: 'ודאו זכאות מ-Lite לפני איסוף קבצים. הגדירו סוגים מותרים וגודל, שמרו וודאו שהשדה פעיל. ב-Free העלאת קבצים אינה כלולה.',
 },
 {
 title: 'שולחים את הקישור ללקוח',
 description: 'פתחו את הקישור הציבורי בדפדפן לא מחובר ובנייד. נסו קובץ תקין, קובץ גדול מדי וסוג לא מורשה; בדקו הגשה חדשה מנמען שני.',
 },
 {
 title: 'הקבצים מגיעים אליכם מסודרים',
 description: 'פתחו את ההגשה בחשבון המשרד והורידו את הקובץ הנכון. בדקו הרשאות, קישורים ומכסת אחסון. התראה או העברה למערכת אחרת דורשות הגדרה ובדיקה נפרדות.',
 },
]

const useCases = [
 {
 label: 'קליטת עובד חדש (HR)',
 description: 'איסוף מסמכים נלווים לקליטה לפי נוהל המעסיק. אין לראות בשדה העלאה אישור לניהול טופס 101 אלקטרוני.',
 },
 {
 label: 'בקשת ביטוח והגשת תביעה',
 description: 'הצהרת בריאות, אישורים רפואיים, חשבוניות וצילומי נזק — באותו טופס, בלי לחזור ללקוח שוב ושוב.',
 },
 {
 label: 'פנייה לשירות לקוחות',
 description: 'תמונת מוצר פגום, חשבונית רכישה וצילום קופון — קבוצת הקבצים שצריך בשביל לטפל בפנייה בהגשה אחת.',
 },
 {
 label: 'גיוס עובדים והגשת מועמדות',
 description: 'קורות חיים בעברית, תיק עבודות, המלצות מעבודות קודמות ואישורי לימודים — כל מה שהמגייס צריך במקום אחד.',
 },
 {
 label: 'בקשת החזר כספי וביטול עסקה',
 description: 'חשבונית הרכישה, תמונת המוצר, פרטי חשבון בנק לקבלת ההחזר וטופס בקשה חתום דיגיטלית.',
 },
 {
 label: 'הרשמה לקייטנה ולפעילויות',
 description: 'הצהרת בריאות, אישור הורים, צילום תעודת ביטוח רפואי ופרטי איש קשר לחירום — בטופס אחד נוח להורה.',
 },
 {
 label: 'בקשת הצעת מחיר',
 description: 'תוכניות אדריכליות, סקיצות, דרישות לקוח וקבצי עזר — חוסך שיחות טלפון ארוכות עד להבנת הפרויקט.',
 },
 {
 label: 'פנייה לעורך דין או רואה חשבון',
 description: 'איסוף ראשוני של מסמכים, חוזים קיימים ודוחות פיננסיים — לפני הפגישה הראשונה.',
 },
 {
 label: 'תחרויות, הגרלות ופרסים',
 description: 'העלאת תמונה, סרטון או יצירה כחלק מהשתתפות בתחרות, עם זיהוי המשתתף וחתימה על תקנון.',
 },
]

const uploadTemplates = [
 {
 label: 'טופס 101 — הנחיות ומגבלות שימוש',
 description: 'בדקו את ההנחיות בדף; איסוף מסמכים נלווים אינו מערכת מאושרת לניהול 101 אלקטרוני.',
 to: '/templates/form-101',
 },
 {
 label: 'טופס פנייה לשירות לקוחות',
 description: 'איסוף מהיר של פרטי הפנייה, חשבונית וצילום מוצר — קבצים מצורפים כברירת מחדל.',
 to: '/templates/customer-support-and-inquiry-form-template',
 },
 {
 label: 'טופס הגשת מועמדות',
 description: 'קליטת מועמדים עם קורות חיים, תיק עבודות והמלצות, בעברית ובמובייל-פירסט.',
 to: '/templates/job-application-form-template',
 },
 {
 label: 'יומן עבודה ודיווח שטח',
 description: 'יומן עבודה לקבלנים, טכנאים ואנשי שטח — תיעוד יומי עם צירוף תמונות וקבצים מהאתר וייצוא PDF.',
 to: '/templates/work-log-form-template',
 },
 {
 label: 'תבניות טפסי גיוס ו-HR',
 description: 'תבניות מוכנות לכל סוגי הטפסים של מחלקת משאבי אנוש, כולל שדות העלאת קבצים.',
 to: '/templates/industries/human_resources_forms',
 },
]

const relatedLinks = [
 {
 label: 'Google: סוגי שאלות והעלאת קבצים',
 description: 'דרישת חשבון למשיב, אחסון ב-Drive והגדרות שאלת הקבצים.',
 to: 'https://support.google.com/docs/answer/7322334?hl=en',
 },
 {
 label: 'Microsoft Forms ואיסוף קבצים מחוץ לארגון',
 description: 'מגבלות שאלת הקבצים, Power Automate וחלופת Request files ב-OneDrive או SharePoint.',
 to: '/compare/microsoft-forms',
 },
 {
 label: 'Microsoft: בקשת קבצים ל-OneDrive או SharePoint',
 description: 'חלופה לאיסוף קבצים בלבד, בכפוף להגדרות השיתוף של הארגון.',
 to: 'https://support.microsoft.com/en-us/onedrive/create-a-file-request',
 },
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'חתימה דיגיטלית בטפסים',
 description: 'אם התהליך דורש גם חתימה, בדקו בנפרד את סוג החתימה והמכסה. אין צורך להוסיף חתימה רק כדי לאסוף קובץ.',
 to: '/features/digital-signature',
 },
 {
 label: 'שמירה והמשך מילוי מאוחר',
 description: 'בדקו את אפשרויות המשך המילוי ואת הטיפול בקבצים בתהליך שלכם לפני הפצת טופס ארוך.',
 to: '/features/save-and-resume',
 },
 {
 label: 'טפסים מרובי עמודים',
 description: 'אפשר להפריד את שלב העלאת המסמכים לעמוד נפרד בטופס רב-שלבי.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'פתרון: טפסי שירות לקוחות',
 description: 'דף הפתרון של טפסי שירות לקוחות, שבהם איסוף קבצים הוא חלק מרכזי בתהליך.',
 to: '/solutions/customer-service-forms',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'בדקו איזו אינטגרציה מתאימה ליעד, מה זכאות המסלול ואילו נתונים וקישורים היא מעבירה.',
 to: { name: 'integrations' },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'Free להכנת טפסים ולאיסוף ללא חתימה; העלאת קבצים מ-Lite. בדקו מכסות קובץ ואחסון לסביבת העבודה.',
 to: { name: 'pricing', state: { ref: 'features_file_upload_related' } },
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'מחולל הטפסים האוטומטי של Formy בעברית — יודע להוסיף שדה העלאת קבצים לפי תיאור פשוט.',
 to: '/features/ai-form-builder',
 },
]

const faqItems = computed(() => [
 {
 question: 'איזה סוגי קבצים אפשר להעלות בטופס Formy?',
 answer: 'מ-Lite אפשר לאסוף מסמכים, תמונות וקבצים נוספים, כגון PDF, Word, Excel ו-CSV, לפי סוגי הקבצים המותרים בשדה ומגבלות המסלול. קובץ מצורף נשמר כקובץ; אין להסיק מכך פענוח תוכן, ייבוא שורות, OCR או תצוגה מקדימה לכל פורמט. הגדירו רשימה מצומצמת של סוגים ובדקו קובץ לדוגמה.',
 },
 {
 question: 'מה משקל הקובץ המקסימלי שאפשר להעלות?',
 answer: 'העלאת קבצים זמינה מ-Lite. מכסות המסלולים המוגדרות: Lite: עד 10 MB לקובץ ו-500 MB אחסון לסביבת העבודה; Basic: עד 25 MB ו-5 GB; Pro: עד 50 MB ו-20 GB; ללא הגבלה: עד 100 MB לקובץ וללא תקרת אחסון מוגדרת. מכסת האחסון משותפת לטפסים בסביבת העבודה. מגבלת ההעלאה בפועל עשויה להיות נמוכה מערך המסלול: בדקו מסמך בגודל הנדרש מהבחירה ועד ההורדה לפני איסוף מלקוחות. אפשר להגדיר בשדה גודל נמוך יותר. ב-Free אין שדה העלאת קבצים, גם אם מופיע ערך 5 MB בהגדרות.',
 },
 {
 question: 'אפשר להעלות כמה קבצים בשדה אחד?',
 answer: 'מ-Lite אפשר לצרף כמה קבצים לשדה. אין כאן הבטחה למינימום או למקסימום כמות ניתנים להגדרה, לפס התקדמות נפרד או לביטול כל העלאה בזמן אמת. אם נדרשת תקרת כמות קשיחה, בדקו התאמה לפני שימוש; למסמכי חובה שונים אפשר להגדיר שדות נפרדים.',
 },
 {
 question: 'איך הקבצים נשמרים — האם זה מאובטח?',
 answer: 'הקבצים מקושרים להגשה. הפקת קישור הורדה בהטפסים שלי דורשת התחברות והרשאה לטופס, אך קישור חתום תקף מאפשר הורדה למי שמחזיק בו גם ללא התחברות. הגנו על הקישורים ובדקו את דרישות האחסון וההצפנה לפני איסוף חומר רגיש. אין כאן אישור עמידה בתקן או הבטחה שכל גישה מתועדת.',
 },
 {
 question: 'הלקוח יכול לצלם ישר מהמובייל?',
 answer: 'מ-Lite אפשר לבחור קובץ מהטלפון. אפשרויות מצלמה וגלריה תלויות במכשיר, בדפדפן ובהרשאות ובהגדרות השדה; אין הבטחה לחוויה זהה ב-iOS ובאנדרואיד. בדקו עם מסמך לא רגיש במכשירים הרלוונטיים לפני הפצת הטופס.',
 },
 {
 question: 'איך אני מקבל את הקבצים אחרי שהלקוח שלח את הטופס?',
 answer: 'העלאת קבצים זמינה מ-Lite. פתחו את ההגשה בהטפסים שלי והפיקו קישור הורדה לקובץ. בדקו שהורדתם את המסמך הנכון ושהוא קריא. התראות במייל והעברה ליעד אחר דורשות הגדרה וזכאות מתאימות; אין להניח שנשלח מייל או שהקובץ הועבר אוטומטית רק מפני שהטופס התקבל.',
 },
 {
 question: 'מה קורה אם הלקוח מעלה קובץ שגוי?',
 answer: 'בשדה קבצים (מ-Lite) הטופס בודק את גודל הקובץ ואת הסוגים שהוגדרו ומציג הודעה במקרה של דחייה או כשל בהעלאה. עדיין צריך לבדוק את תוכן המסמך שהתקבל: קובץ PDF תקין יכול להיות המסמך הלא נכון. הגדרת סוגים אינה הבטחה לחסימת כל קובץ מסוכן או לסריקת נוזקות.',
 },
 {
 question: 'אפשר להוסיף שדה העלאת קבצים לתבנית קיימת?',
 answer: 'כן, בחשבון הזכאי להעלאה מ-Lite ומעלה. צרו עותק של התבנית, הוסיפו שדה קבצים והגדירו חובה או רשות, סוגים וגודל. שמרו ובדקו שהשדה פעיל. ב-Free אפשר להכין את פרטי הטופס, אך אין להבטיח איסוף קבצים תפעולי.',
 },
 {
 question: 'איפה זה מתאים — אילו תהליכים הכי מרוויחים מהשדה הזה?',
 answer: 'כל תהליך שבו אתם רגילים לבקש מהלקוח "תשלח לי במייל": קליטת עובד חדש (תעודת זהות, חוזה, אישורי לימודים), בקשת ביטוח (אישורים רפואיים, חשבוניות), שירות לקוחות (תמונת מוצר וחשבונית), גיוס עובדים (קורות חיים ותיק עבודות), בקשות החזר, הרשמה לקייטנה, פנייה לעורך דין או רואה חשבון, בקשת הצעת מחיר ותחרויות עם הגשת תוכן.',
 },
 {
 question: 'איך זה מתאים לחוק הגנת הפרטיות הישראלי ול-GDPR?',
 answer: 'עמידה בדין תלויה בתהליך, במידע שנאסף ובהגדרות, ולא בעצם השימוש בשדה קבצים. הגדירו מטרת איסוף, הרשאות, הודעה לממלא ונוהל שמירה ומחיקה עם הגורם המוסמך בארגון. ללא חלון שמירה מוגדר אין מחיקה אוטומטית לפי גיל, ולהגשות מוגנות יש חריגים. בדקו מחיקת קבצים ועותקים חיצוניים בפועל; זו אינה חוות דעת משפטית או הבטחת תאימות.',
 },
 {
 question: 'אפשר להעלות לתיקייה בענן שלי (Google Drive, Dropbox, S3)?',
 answer: 'ל-Google Drive כן: מ-Lite, חיבור Google Drive מעתיק כל קובץ שמועלה בטופס לתיקייה ש-Formy יוצרת ב-Drive שלכם, ומ-Basic אפשר לחלק לתת-תיקיות לפי התשובות, למשל תיקייה לכל לקוח. אי אפשר לבחור תיקייה קיימת. זו העתקה, והעלאה ל-Formy אינה סנכרון אוטומטי: הקובץ נשאר גם בתגובה, והעותק ב-Drive לא משתנה כשמוחקים או עורכים את התגובה ב-Formy. ל-Dropbox ול-S3 אין חיבור מובנה ב-Formy.',
 },
 {
 question: 'איך Formy שונה מ-Google Forms או Microsoft Forms בהעלאת קבצים?',
 answer: 'ב-Google Forms שאלת קבצים דורשת חשבון Google. ב-Microsoft Forms שאלת קבצים מוגבלת למשיבים בתוך הארגון, אף שטפסים ציבוריים ללא קבצים יכולים לקבל תשובות בלי התחברות. ל-Microsoft יש Power Automate וגם Request files ב-OneDrive או SharePoint לאיסוף קבצים דרך קישור, בכפוף להגדרות מנהל. ב-Formy מ-Lite אפשר לאסוף קבצים ופרטי פנייה בטופס ציבורי בלי חשבון לממלא. בלי התחברות אינו אומר בלי מידע מזהה או בלי צורך בהרשאות.',
 },
 {
 question: 'יש מסלול חינמי להעלאת קבצים בטפסים?',
 answer: `לא. העלאת קבצים זמינה מ-Lite, לא ב-Free. Free כולל טפסים ותגובות ללא חתימה וללא המשך לתהליך חתימה ללא הגבלה, וגם 5 מסמכים חתומים בחודש קלנדרי. ערך 5 MB אינו מפעיל את שדה ההעלאה. Lite כולל זכאות להעלאה, הסרת מיתוג ושליחה קבוצתית; ${customDomainsEnabled.value ? 'Basic מוסיף שיתוף צוות, אינטגרציות Pro וזכאות לדומיין מותאם בכפוף לזמינות בפריסה' : 'Basic מוסיף שיתוף צוות ואינטגרציות Pro'}. בדקו את מגבלות הקובץ והאחסון בפועל לפני מעבר. אין צורך בחתימה או בשדרוג רק כדי לקבל יותר תשובות ללא חתימה.`,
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
 ogImageAlt: () => `${appName.value} — העלאת קבצים בטפסים בעברית לצד פרטי הפנייה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'העלאת קבצים בטפסים', url: '/features/file-upload' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'fu-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'העלאת קבצים בטפסים — PDF, תמונות ומסמכים לצד פרטי הלקוח',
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
 { '@type': 'Thing', name: 'העלאת קבצים בטופס' },
 { '@type': 'Thing', name: 'איסוף מסמכים מלקוחות' },
 { '@type': 'Thing', name: 'גישה לקבצים שהוגשו' },
 ],
 mentions: uploadTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fu-software-jsonld',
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
 })),
 },
 {
 type: 'application/ld+json',
 key: 'fu-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'איסוף קבצים ומסמכים בטפסים מקוונים בעברית',
 name: `${appName.value} — העלאת קבצים בטפסים`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'File Upload Forms',
 serviceOutput: [
 'קבצים מצורפים להגשה בטופס (מ-Lite)',
 'פרטי הפנייה לצד המסמכים (מ-Lite)',
 'קישורי הורדה חתומים (מ-Lite)',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות העלאת קבצים בטפסים',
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
 key: 'fu-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך לאסוף מסמכים מלקוחות בטופס דיגיטלי בעברית עם ${appName.value}`,
 description: 'הכנת טופס, בדיקת זכאות מ-Lite, הגשה חיצונית עם קובץ סינתטי ובדיקת הקבלה והגישה בהטפסים שלי.',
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
 key: 'fu-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות העלאת קבצים ב-Formy',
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
 key: 'fu-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#upload-templates`,
 name: 'תבניות טפסים מומלצות לאיסוף קבצים (העלאה מ-Lite)',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: uploadTemplates.length,
 itemListElement: uploadTemplates.map((template, index) => ({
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
 key: 'fu-faq-jsonld',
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
