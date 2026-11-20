<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">אינטגרציה ל-Google Sheets</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · אינטגרציית Google Sheets לטפסים בעברית
 </p>
 <h1
 id="gs-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חיבור טופס ל-Google Sheets: מפניית לקוח לתור טיפול ידני
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 אוספים בקשת שירות בטופס בעברית ושולחים את התשובות כשורות ל-Google Sheets, בלי מחבר חיצוני. אחרי בדיקת החיבור מנהלים ידנית מי חוזר ללקוח, מה הסטטוס ומה הצעד הבא. Google Sheets כלול גם במסלול Free.
 </p>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="ctaWithRef('features_google_sheets_hero')"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 to="/integrations/how-to-integrate-google-sheets-with-your-form"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 מדריך החיבור צעד-אחר-צעד
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות מרכזיים">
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
 height="964"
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

 <nav
 aria-label="ניווט פנים-עמוד"
 class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 px-5 py-3 backdrop-blur sm:px-6 lg:px-10"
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

 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Google Sheets ב-Formy</p>
 <h2 id="gs-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס מקבל את הבקשה; אדם אחראי על המשך הטיפול
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 העבודה כאן פשוטה: מקבלים שם, פרטי קשר, שירות מבוקש ומועד מועדף; בודקים שהפנייה הגיעה; ואז מקצים אחראי טיפול וקובעים מועד לחזרה. שורה בגיליון אינה איש קשר מעודכן ב-CRM, ליד שסווג או עסקה שהושלמה.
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

 <section
 id="rtl"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-rtl-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">כותרות, טקסט ותאריכים</p>
 <h2 id="gs-rtl-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה נשלח לגיליון, ומה צריך להגדיר ב-Google
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כותרות העמודות נגזרות משמות השדות, גם בעברית. תשובה לשדה מספר נכתבת כמספר כשהיא מספר פשוט, ושאר הערכים נכתבים כטקסט. החיבור אינו מגדיר אוטומטית כיוון RTL, אזור או אזור זמן לגיליון; התאימו את התצוגה ב-Google לפי הצורך ובדקו טלפון, אימייל וטקסט מעורב.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in rtlPoints"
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

 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות האינטגרציה</p>
 <h2 id="gs-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חיבור ישיר, עם גבולות ברורים של יעד, עמודות ומסירה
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
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-700">
 בטופס שבו המשיב מוסיף כמה פריטים, משתתפים או הוצאות (רשימת פריטים, זמינה מ-Basic), החיבור יכול לכתוב שורה לכל פריט במקום שורה לכל תגובה. איך בונים את הרשימה ומה נכתב בכל שורה:
 <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס ושורה לכל פריט ב-Google Sheets</NuxtLink>.
 </p>
 <p class="mt-4 max-w-3xl text-base leading-7 text-ink-700">
 החיבור כותב רק תגובות שמגיעות אחרי שהוא נוצר. את התגובות שכבר התקבלו, או עותק חד-פעמי של כולן, מורידים מלשונית התגובות כקובץ Excel או CSV:
 <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ייצוא תגובות לאקסל ול-CSV</NuxtLink>.
 </p>
 <p class="mt-4 max-w-3xl text-base leading-7 text-ink-700">
 קבצים שמועלים בטופס מגיעים לגיליון כקישור. כשהטופס מחובר גם ל-Google Drive, מ-Lite, הקבצים עצמם נשמרים בתיקייה ב-Drive, ובהגדרות של חיבור Sheets אפשר לבחור שהקישור בגיליון יפתח את העותק ב-Drive או את התיקייה שלו:
 <NuxtLink to="/features/google-drive-integration" class="font-semibold text-brand-700 underline underline-offset-4">שמירת קבצים מטופס ב-Google Drive</NuxtLink>.
 </p>
 </div>
 </section>

 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מחברים בארבעה שלבים</p>
 <h2 id="gs-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בקשת שירות ללא חתימה, בדיקת שתי פניות ותור טיפול פרטי
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600">
 התחילו מ-
 <NuxtLink to="/templates/client-inquiry-service-request-form-template" class="font-bold text-brand-700 hover:text-brand-800">
 תבנית פנייה ובקשת שירות
 </NuxtLink>
 והסירו שדות שאינם נחוצים. אין צורך להוסיף חתימה או קובץ כדי לנהל פנייה רגילה.
 </p>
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
 <div class="mt-8 rounded-lg border border-brand-100 bg-brand-50/40 p-5 text-sm leading-7 text-ink-700">
 רוצים את פירוט ההרשאות והבדיקה?
 <NuxtLink to="/integrations/how-to-integrate-google-sheets-with-your-form" class="font-bold text-brand-700 hover:text-brand-800">
 פתחו את המדריך "איך מחברים טופס ל-Google Sheets"
 </NuxtLink>
 — כולל הגדרת היעד, מגבלות המסירה ולשונית ניהול נפרדת.
 </div>
 </div>
 </section>

 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">Formy, Google Forms ו-Fillout</p>
 <h2 id="gs-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 בוחרים לפי העבודה שצריך להשלים, לא לפי הבטחת מעבר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Google Forms עם Sheets יכול להספיק לפנייה רגילה ולמעקב ידני. אם זה כבר עובד עבורכם, אין צורך להחליף מערכת. Formy מתאימה כשמעדיפים את עורך הטפסים בעברית שלה; אם צריך עדכון אנשי קשר או הקצאה אוטומטית, בדקו מחבר ייעודי ולא רק הוספת שורות.
 </p>
 </div>

 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50 text-ink-950">
 <tr>
 <th scope="col" class="px-5 py-4 font-bold">צורך עסקי</th>
 <th scope="col" class="px-5 py-4 font-bold">Google Forms + Sheets</th>
 <th scope="col" class="px-5 py-4 font-bold">Fillout + Sheets</th>
 <th scope="col" class="px-5 py-4 font-bold">Formy ל-Google Sheets</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.need">
 <th scope="row" class="px-5 py-4 align-top font-bold text-ink-950">{{ row.need }}</th>
 <td class="px-5 py-4 align-top leading-6 text-ink-600">{{ row.googleForms }}</td>
 <td class="px-5 py-4 align-top leading-6 text-ink-600">{{ row.fillout }}</td>
 <td class="px-5 py-4 align-top leading-6 text-ink-700">{{ row.formy }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-5 text-sm leading-7 text-ink-600">
 מבוסס על תיעוד ציבורי שנקרא ב-5 בספטמבר 2026, לא על בדיקת חשבון אצל הספקים:
 <a href="https://support.google.com/docs/answer/2917686?hl=en" class="font-semibold text-brand-700 underline">יעדי תגובות ב-Google Forms</a>,
 <a href="https://www.fillout.com/help/google-sheets" class="font-semibold text-brand-700 underline">חיבור Sheets ב-Fillout</a>,
 <a href="https://www.fillout.com/help/hubspot" class="font-semibold text-brand-700 underline">מיפוי ועדכון HubSpot ב-Fillout</a>.
 מחירי המתחרים לא נבדקו במלואם; בדקו את המסלול הדרוש לפני בחירה.
 </p>
 </div>
 </section>

 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">דוגמה לתור עבודה ידני</p>
 <h2 id="gs-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה עושים בפנייה אחרי שהגיעה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 משאירים את לשונית התגובות הגולמית ללא שינויי כותרות או סדר עמודות. בלשונית ניהול נפרדת מעתיקים ידנית רק את המידע הנחוץ לזיהוי ולחזרה ללקוח. שיתוף והרשאות חלים ברמת הקובץ: לשונית נפרדת באותו קובץ אינה גבול גישה נפרד.
 </p>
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

 <section
 id="automations"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-automations-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מעבר לשורה בגיליון</p>
 <h2 id="gs-automations-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 נשארים ב-Free כל עוד זו העבודה הדרושה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Free כולל טפסים והגשות ללא חתימה ללא הגבלה, חיבור Sheets וסיכומי תגובות. שיתוף הגיליון ב-Google אינו הזמנת חבר צוות ל-Formy. בוחרים יכולת בתשלום רק אם נוצר צורך נוסף אמיתי, לא כדי להוסיף שורה או סטטוס ידני.
 </p>
 </div>
 <div class="lg:col-span-7">
 <ul class="grid gap-4 sm:grid-cols-2">
 <li
 v-for="automation in automationPaths"
 :key="automation.title"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md', automation.accentClass]" aria-hidden="true">
 <UIcon :name="automation.icon" class="h-5 w-5" />
 </span>
 <div>
 <h3 class="text-base font-bold text-ink-950">{{ automation.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ automation.description }}</p>
 </div>
 </div>
 </li>
 </ul>
 </div>
 </div>
 </section>

 <section
 id="security"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה, פרטיות והרשאות</p>
 <h2 id="gs-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חשבון Google והרשאות הקובץ הם חלק מההגדרה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אישור OAuth לחיבור Sheets נפרד מכניסה ל-Formy באמצעות Google. הרשאת drive.file מתייחסת לקבצים שבשימוש האפליקציה וכוללת קריאה, עריכה, יצירה ומחיקה — היא אינה הרשאת כתיבה בלבד ואינה מוגבלת ללשונית. בורר היעד של Formy מצומצם יותר מהרשאת הספק.
 </p>
 <p class="mt-3 text-sm leading-7 text-ink-600">
 <a href="https://developers.google.com/workspace/sheets/api/scopes" class="font-semibold text-brand-700 underline">הסבר Google על היקף הרשאות Sheets</a>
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

 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="gs-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="gs-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה ויכולות נוספות שמתחברות ל-Google Sheets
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

 <section
 id="faq"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="gs-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="gs-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חיבור טפסים ל-Google Sheets ב-Formy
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

 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="gs-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="gs-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מתחילים בטופס פנייה ובבדיקת מסירה
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים טופס ללא חתימה ב-Free, מגדירים את החיבור ובודקים שתי פניות נפרדות בגיליון לפני שימוש שוטף. זהו מתכון עבודה מוצע, לא תיאור של חיבור Google שנבדק בחשבונכם או של תוצאה עסקית שהושגה.
 </p>
 </div>
 <div class="flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="ctaWithRef('features_google_sheets_final')"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'pricing', state: { ref: 'features_google_sheets_final' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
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
import { FEATURE_HERO_SCREENSHOTS } from '~/data/seo/feature-hero-screenshots.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/google-sheets-integration` : '/features/google-sheets-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
 const url = publicAssetUrl(assetPath)
 return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/google-sheets-integration']
const heroImage = heroShot.jpg

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_google_sheets_integration' } }, label: 'יצירת טופס לגיליון' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_google_sheets_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_google_sheets_integration' } }, label: 'התחלה בחינם' }
})

const ctaWithRef = (refName) => {
 const base = primaryCta.value.to
 if (typeof base === 'string') return { path: base, query: { ref: refName } }
 return { ...base, query: { ...(base.query || {}), ref: refName } }
}

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `חיבור טופס ל-Google Sheets — פניות לקוחות ומעקב ידני | ${appName.value}`)
const seoDescription = computed(() => `חיבור טופס פנייה בעברית ל-Google Sheets כלול ב-Free. מדריך ליעד הנתמך, עמודות ותאריכים, בדיקת מסירה וניהול ידני של אחראי טיפול וסטטוס.`)
const seoKeywords = 'אינטגרציית Google Sheets, חיבור טופס ל-Google Sheets, גוגל שיטס טפסים, סנכרון טופס לגיליון, טופס לגוגל שיטס בעברית, אינטגרציה Google Sheets טפסים, טופס לידים לגיליון, ייצוא תגובות לגיליון, חלופה ל-Google Forms בעברית, טפסים אוטומציה לגיליון, Formy Google Sheets, אינטגרציה ללא Zapier'

const heroProof = [
 'Google Sheets כלול ב-Free',
 'כותרות לפי שדות הטופס',
 'הוספת שורות, לא עדכון CRM',
 'חיבור ישיר ללא Zapier',
 'OAuth והרשאות קובץ',
 'בודקים לפני שימוש שוטף',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'rtl', label: 'עברית ו-RTL' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך מחברים' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'security', label: 'אבטחה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide:zap',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'הוספת שורות מהטופס',
 description: 'לאחר השלמת ההגדרה, חיבור פעיל שתנאי ההפעלה שלו מתקיימים שולח הגשות חדשות להוספה בגיליון. המסירה עוברת בתור משימות ועלולה להיכשל.',
 },
 {
 icon: 'i-lucide:columns-3',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'מיפוי שדות אוטומטי לעמודות',
 description: 'בגיליון חדש נכתבת חותמת זמן ולאחריה שדות התשובה לפי סדר הטופס. המיפוי כולל גם שדות מוסתרים; אין בורר נפרד לבחירת שדות לייצוא.',
 },
 {
 icon: 'i-lucide:languages',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'טקסט בעברית, הגדרות תצוגה ב-Google',
 description: 'שמות השדות ורוב התשובות נשלחים כטקסט; תשובה לשדה מספר נשלחת כמספר. הגדרות כיוון הגיליון, אזור ותאריכים ב-Google אינן משתנות אוטומטית.',
 },
 {
 icon: 'i-lucide:link-2',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'חיבור ישיר — בלי Zapier באמצע',
 description: 'לא צריך מנוי למחבר חיצוני כדי להשתמש בחיבור Sheets של Formy. עדיין נדרשים חשבון Google, הרשאות מתאימות והשלמת ההגדרה.',
 },
 {
 icon: 'i-lucide:users',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'שיתוף עם הצוות לפי הרשאות Google',
 description: 'בדקו מי יכול לצפות בקובץ ומי לערוך אותו. הגדרת שיתוף ב-Google נפרדת מהרשאות סביבת העבודה ב-Formy.',
 },
 {
 icon: 'i-lucide:file-spreadsheet',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'מעקב ידני, לא הבטחת טיפול',
 description: 'החיבור אינו מקצה עובדים, שולח תזכורות טיפול או מסווג לידים. בעל התור בודק את הפניות וחוזר ללקוחות.',
 },
]

const rtlPoints = [
 {
 title: 'כותרות עמודות בעברית',
 description: 'שמות השדות בטופס משמשים כותרות. מומלץ לתת להם שמות מובחנים ולהימנע משינוי הכותרות או סדר העמודות בלשונית התגובות.',
 },
 {
 title: 'טלפון ותיאור כטקסט',
 description: 'כתיבת RAW שומרת ערכים טקסטואליים כגון טלפון עם אפס בתחילתו ותיאור שמתחיל בסימן שווה, במקום לבקש מ-Google לפרש אותם כנוסחה.',
 },
 {
 title: 'חותמת זמן של ההגשה',
 description: 'מועד ההגשה השמור ב-Formy נשלח כתאריך בסדר שנה-חודש-יום, ואחריו שעה ודקות בתצוגת 24 שעות לפי Asia/Jerusalem. זהו טקסט, לא הגדרת אזור הזמן של קובץ Google.',
 },
 {
 title: 'מועד השירות המבוקש',
 description: 'תשובת שדה תאריך נשלחת בפורמט DD/MM/YYYY, עם שעה אם הופעלה. היא נפרדת מחותמת ההגשה ואינה עוברת המרה מובטחת לירושלים. לחישוב או למיון כתאריך צריך להמיר את הטקסט בנפרד.',
 },
]

const capabilities = [
 {
 title: 'מסירה בתור משימות',
 description: 'שמירת החיבור אינה אישור שהנתונים הגיעו. גם ההגדרה הראשונית מתבצעת ברקע, והגשה שהגיעה לפני סיומה עלולה להידלג.',
 bullets: [
 'בודקים שהיעד הוגדר ושפניית בדיקה מופיעה בקובץ עצמו',
 'תנאי הפעלה יכולים לדלג על הגשה',
 'אין התחייבות לזמן מסירה קבוע',
 ],
 },
 {
 title: 'בחירת גיליון ולשונית ספציפית',
 description: 'אפשר ליצור קובץ חדש או לבחור גיליון קיים דרך בורר הקבצים של Google. Formy מחזיקה רק בהרשאת drive.file: קבצים שיצרה או שבחרתם במפורש בבורר.',
 bullets: [
 'אין גישה כללית לכל Drive; רק קבצים שנוצרו על ידי Formy או נבחרו בבורר',
 'אפשר לשונית חדשה או לשונית זמינה בקובץ הנתמך',
 'לשונית תגובות נפרדת לכל טופס מצמצמת התנגשויות כותרות',
 ],
 },
 {
 title: 'עמודות שנבנות מהטופס ומתעדכנות עם השדות',
 description: 'הוספת שדה גורמת להתאמת כותרות, בדרך כלל בהוספת עמודה בסוף. כותרת לא משויכת עם אותו שם יכולה לשמש את השדה. ההתאמה אינה הזמנה לערוך את מבנה לשונית התגובות.',
 bullets: [
 'עמודות ישנות אינן מוסרות או מסודרות מחדש על ידי ההתאמה',
 'שורות קודמות אינן מתמלאות אוטומטית בתשובה לשדה חדש',
 'שינוי שם שדה עשוי לשנות כותרת משותפת; העדיפו לשונית לכל טופס',
 'עמודות ידניות לא משויכות מקבלות ערך ריק בשורה חדשה',
 ],
 },
 {
 title: 'שדה מוסתר אינו הרשאה',
 description: 'תשובות בשדות מוסתרים נכללות במיפוי. אל תשתמשו בשדה מוסתר לקבלת סטטוס פנימי, אחראי טיפול או הערה שמותר לצוות בלבד לשנות.',
 bullets: [
 'אוספים רק את פרטי הלקוח הנחוצים',
 'מקור קמפיין שסופק על ידי הממלא אינו נתון מהימן לצורך הרשאה',
 'פרטי הטיפול נשמרים בנפרד ובהרשאות צוות מתאימות',
 ],
 },
 {
 title: 'שורה חדשה אינה עדכון איש קשר',
 description: 'החיבור מוסיף שורות. הוא אינו מאחד פניות לפי אימייל ואינו מעדכן סטטוס בשורה שכבר נשלחה.',
 bullets: [
 'שתי פניות מאותו אימייל עשויות ליצור שתי שורות',
 'שליחה חוזרת של אותה הגשה עלולה ליצור כפילות',
 'לפני ניסיון נוסף בדקו אם השורה כבר קיימת',
 ],
 },
 {
 title: 'שורה לכל פריט ברשימה',
 description: 'בטופס עם רשימת פריטים (זמינה מ-Basic) אפשר לבחור, ביצירת החיבור, שכל פריט ייכתב בשורה משלו לצד שאר פרטי התגובה. את מבנה השורות אי אפשר לשנות אחרי שהחיבור נוצר.',
 bullets: [
 'רשימת פריטים זמינה במסלול Basic ומעלה',
 'כל שורה מקבלת מזהה תגובה ומספר פריט',
 'חיבור במבנה הזה כותב ללשונית חדשה בשם הטופס',
 ],
 },
 {
 title: 'שליטה בחיבור אחרי ההגדרה',
 description: 'חשבון Google, הקובץ והלשונית נשארים קבועים בחיבור שנשמר. לשינוי היעד יש להסיר את החיבור ולהגדיר אותו מחדש.',
 bullets: [
 'אפשר להשהות את החיבור בלי למחוק תגובות ב-Formy',
 'אין הבטחה להשלמה אוטומטית של הגשות שהוחמצו',
 'אחרי הסרת החיבור האחרון לקובץ, ייתכן שלא יוצע שוב בבורר',
 ],
 },
]

const workflowSteps = [
 {
 title: 'מצמצמים את בקשת השירות',
 description: 'בתבנית הפנייה שומרים שם, אימייל, שירות מבוקש, תיאור ומועד מועדף לפי הצורך. משאירים את הטופס ללא חתימה ומסירים שדות מיותרים. סטטוס פנימי ואחראי טיפול אינם שדות לממלא.',
 },
 {
 title: 'מאשרים חשבון ויעד נתמך',
 description: 'בעלי הרשאת עריכה בסביבת העבודה פותחים את אינטגרציית Sheets ומאשרים גישת Google. יוצרים קובץ חדש או בוחרים גיליון קיים דרך בורר Google; בהרשאת drive.file Formy רואה רק קבצים ש-Formy יצרה או שבחרתם במפורש. מומלצת לשונית תגובות חדשה.',
 },
 {
 title: 'בודקים שתי פניות נפרדות',
 description: 'מחכים להשלמת ההגדרה ושולחים שתי פניות בדיקה עם פרטים בדויים מחלונות נפרדים. בודקים בקובץ Google שתי שורות תואמות, כותרות ותאריכים, ושהשנייה מופיעה ללא פרטי הפנייה הראשונה. אירוע הצלחה ב-Formy אינו בדיקה עצמאית של הקובץ.',
 },
 {
 title: 'מפעילים מעקב ידני',
 description: 'אחרי הבדיקה מפרסמים. בלשונית ניהול נפרדת מעתיקים ידנית מזהה פנייה או פרטי קשר נחוצים, ומוסיפים אחראי טיפול, סטטוס טיפול ומועד לחזרה. חוזרים לתור באופן קבוע; אין סנכרון אוטומטי של לשונית הניהול.',
 },
]

const comparisonRows = [
 {
 need: 'בקשת שירות ומעקב ידני',
 googleForms: 'טופס עם יעד Sheets מובנה יכול להספיק. יש גם תיעוד Google בעברית.',
 fillout: 'מחבר Sheets מתועד; יש להגדיר ולבדוק את היעד. המעקב האנושי עדיין נפרד.',
 formy: 'העורך בעברית והחיבור הישיר ב-Free מאפשרים להתחיל בלי מחבר חיצוני; הטיפול בפנייה ידני.',
 },
 {
 need: 'יעד לתגובות',
 googleForms: 'אפשר ליצור קובץ חדש או לבחור קובץ אחר מהחשבון.',
 fillout: 'לפי התיעוד, החיבור יוצר קובץ חדש ואינו מתחבר לקובץ שהוכן מראש.',
 formy: 'חדש, או גיליון קיים שנבחר דרך Google Picker או ש-Formy יצרה. אין גישה כללית לכל הקבצים ב-Drive.',
 },
 {
 need: 'ניתוק וחיבור מחדש',
 googleForms: 'ניתוק אינו מוחק את הנתונים שנאספו; אפשר לקשר שוב דרך בחירת יעד התגובות.',
 fillout: 'התיעוד מזהיר שחיבור מחדש יוצר קובץ חדש.',
 formy: 'שינוי יעד מחייב הסרה והגדרה מחדש; קובץ ללא חיבור רשום נוסף עלול להיעלם מהבורר.',
 },
 {
 need: 'תאריכים',
 googleForms: 'בדקו את ערכי התאריך וההגדרות בקובץ שלכם לפני שימוש בחישובים.',
 fillout: 'התיעוד מתאר תשובות תאריך-שעה ב-UTC והמרה מקומית בנוסחה נפרדת.',
 formy: 'חותמת ההגשה לפי Asia/Jerusalem; תשובת תאריך בפורמט יום/חודש/שנה. תשובות מספר נכתבות כמספרים, ושאר הערכים נכתבים כטקסט.',
 },
 {
 need: 'עדכון איש קשר לפי אימייל',
 googleForms: 'העברת תגובות ל-Sheets אינה כשלעצמה מחבר CRM.',
 fillout: 'מחבר HubSpot נפרד מתעד מיפוי מאפיינים ויצירה או עדכון של איש קשר לפי אימייל; זו אינה פעולת מחבר Sheets.',
 formy: 'מחבר Sheets מוסיף שורות בלבד. אין בו עדכון איש קשר, סיווג ליד או הבטחת מניעת כפילויות.',
 },
]

const useCases = [
 {
 label: 'מזהים את הפנייה',
 description: 'מעתיקים פרטי קשר נחוצים וחותמת הגשה כדי לאתר את שורת המקור. החיבור אינו מוסיף אוטומטית עמודת מזהה הגשה ייעודית; אם דרוש מזהה לתור הידני, נותנים אותו בלשונית הניהול.',
 },
 {
 label: 'קובעים אחראי טיפול',
 description: 'אדם בצוות מזין ידנית מי חוזר ללקוח. שיתוף הקובץ לבדו אינו מקצה את הפנייה ואינו מבטיח שמישהו ראה אותה.',
 },
 {
 label: 'מעדכנים סטטוס טיפול',
 description: 'משתמשים בערכים פשוטים כמו חדש, בטיפול וממתין ללקוח. זהו תיעוד ידני של העבודה, לא סטטוס שנשלח מהטופס.',
 },
 {
 label: 'חוזרים במועד שקבעתם',
 description: 'מוסיפים מועד לחזרה ובודקים בקביעות מה נשאר פתוח. מועד השירות שהלקוח ביקש אינו תזכורת אוטומטית לצוות.',
 },
 {
 label: 'משאירים נתוני בדיקה נפרדים',
 description: 'בודקים תחילה עם שמות וכתובות בדויים, בלי מידע של לקוחות. לא מסיקים מהשורות האלה שהתקבלה פנייה אמיתית או הושלמה מכירה.',
 },
 {
 label: 'מפרידים גישה בעת הצורך',
 description: 'לשונית מוסתרת אינה הרשאה. אם לקהל אחר מותר לראות רק את הטיפול ולא את התשובות הגולמיות, השתמשו בקובץ ניהול נפרד ובהרשאות שיתוף נפרדות.',
 },
]

const automationPaths = [
 {
 icon: 'i-lucide:mail',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'פנייה רגילה: Free',
 description: 'אין צורך בשדרוג בשביל שם, פרטי קשר, בקשת שירות, שורה ב-Sheets וסיכומי תגובות. אין צורך להוסיף חתימה לתהליך הזה.',
 },
 {
 icon: 'i-lucide:file-down',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'מיתוג או קבצים: רק אם צריך',
 description: 'Lite רלוונטי לצורך אמיתי בהסרת מיתוג Formy או בהעלאת קבצים. אלה צרכים נפרדים, לא תנאי לחיבור Sheets.',
 },
 {
 icon: 'i-lucide:bell-ring',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'עבודה בתוך Formy עם צוות',
 description: 'Basic רלוונטי להזמנת חברי צוות ל-Formy. שותף שרק מטפל בגיליון Google אינו בהכרח צריך חברות בסביבת העבודה ב-Formy.',
 },
 {
 icon: 'i-lucide:plug-zap',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'התראות צ׳אט הן צורך נפרד',
 description: 'חיבורי Slack, Discord ו-Telegram דורשים Basic ומעלה. הם אינם חלק ממתכון המעקב הידני ואינם מוכיחים שהשורה נשמרה ב-Google.',
 },
 {
 icon: 'i-lucide:credit-card',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'CRM דורש מחבר מתאים',
 description: 'אם נדרש איחוד פניות, עדכון איש קשר או הקצאה אוטומטית, יש לאפיין ולבדוק תהליך נפרד. שורה ב-Sheets אינה תחליף להוכחת הפעולות האלה.',
 },
 {
 icon: 'i-lucide:workflow',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'מחבר חיצוני רק לעבודה נוספת',
 description: 'Make או Zapier עשויים להתאים לאוטומציה נוספת, עם הגדרות ועלויות משלהם. הם אינם נדרשים לעצם העברת התשובות ל-Sheets.',
 },
]

const securityPoints = [
 {
 title: 'הסכמה לחיבור, לא רק לכניסה',
 description: 'הכניסה עם Google לבדה אינה אישור ל-Sheets. בעת החיבור נדרשת הסכמת האינטגרציה, וחשבון Google המשויך חייב להשתייך לחבר בסביבת העבודה.',
 },
 {
 title: 'הגיליון נשאר ב-Drive שלכם',
 description: 'בדקו באיזה חשבון נוצר הקובץ ולמי הוא משותף. ניהול הקובץ והרשאות Google אינו מוחלף על ידי ניהול המשתמשים ב-Formy.',
 },
 {
 title: 'הפסקת חיבור אינה מחיקת נתונים',
 description: 'אפשר להשהות או להסיר את האינטגרציה ב-Formy, או לבטל את ההרשאה ב-Google. ביטול אינו מוחק עותקים שכבר נשמרו בקובץ או ב-Formy; טפלו בהם בנפרד.',
 },
 {
 title: 'מצמצמים מידע והרשאות',
 description: 'אל תפרסמו קובץ תגובות או תור ניהול לכל בעלי הקישור. קבעו הרשאות ומדיניות שמירה לפי הצורך; עצם החיבור אינו אישור לעמידה בחובות פרטיות.',
 },
 {
 title: 'הרשאות צוות לפי תפקיד',
 description: 'ניהול האינטגרציה מחייב הרשאת עריכה בסביבת העבודה; מפתח API צריך הרשאת manage-integrations. הרשאות הקובץ ב-Google מנוהלות בנפרד.',
 },
 {
 title: 'בודקים תקלה לפני שליחה חוזרת',
 description: 'בדקו את אירועי האינטגרציה, הרשאות החשבון והקובץ עצמו. תשובת API או אירוע הצלחה אינם קריאה עצמאית של השורה; פסק זמן יכול להשאיר אי-ודאות אם הכתיבה הושלמה.',
 },
]

const relatedLinks = [
 {
 label: 'מדריך: איך מחברים טופס Formy ל-Google Sheets',
 description: 'מדריך מעשי צעד-אחר-צעד לחיבור הטופס לגיליון, כולל בחירת חשבון, גיליון יעד ולשונית ספציפית.',
 to: '/integrations/how-to-integrate-google-sheets-with-your-form',
 },
 {
 label: 'אינטגרציות נוספות של Formy',
 description: 'סקירת חיבורים נוספים. לכל חיבור הגדרות והרשאות משלו, ולחלקם נדרש מסלול בתשלום.',
 to: { name: 'integrations' },
 },
 {
 label: 'Formy מול Google Forms בעברית',
 description: 'בדקו את אפשרויות הטופס מול הצורך שלכם לפני שמחליפים תהליך שכבר עובד.',
 to: '/compare/google-forms',
 },
 {
 label: 'Webhook ישיר מהטופס',
 description: 'חיבור נפרד לשליחת נתוני טופס לשרת שלכם, עם אחריות נפרדת לקליטה ולהמשך טיפול.',
 to: '/features/webhooks',
 },
 {
 label: 'סנכרון ל-monday.com',
 description: 'מידע על חיבור נפרד לניהול בלוחות; חיבור Sheets כשלעצמו אינו יוצר פריט ב-monday.',
 to: '/features/monday-integration',
 },
 {
 label: 'אוטומציה עם Make ו-Zapier',
 description: 'אפשרויות לתהליך נוסף מעבר לגיליון, המחייב הגדרה ובדיקה בכלי החיצוני.',
 to: '/features/zapier-make-integration',
 },
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'עיצוב, לוגיקה ותהליכים נוספים. בחרו רק יכולות שנחוצות לטופס שלכם.',
 to: { name: 'features' },
 },
 {
 label: 'ייצוא טפסים ל-PDF בעברית',
 description: 'אפשרות למסמך נוסף כאשר הוא נדרש; PDF אינו שלב חובה בטופס פנייה רגיל.',
 to: '/features/pdf-export',
 },
 {
 label: 'טפסים בעברית מלאה ו-RTL',
 description: 'מידע על תצוגת הטופס בעברית. תצוגת קובץ Google מוגדרת ב-Google בנפרד.',
 to: '/features/hebrew-rtl-forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'נקודות התחלה שאפשר להתאים; כל טופס דורש הגדרת חיבור ובדיקת יעד משלו.',
 to: { name: 'templates' },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'Sheets כלול ב-Free. בדקו מסלול נוסף רק לצורך ממשי כגון העלאות והסרת מיתוג (מ-Lite) או חברות צוות ב-Formy (מ-Basic).',
 to: { name: 'pricing', state: { ref: 'features_google_sheets_related' } },
 },
]

const faqItems = [
 {
 question: 'איך מחברים טופס Formy ל-Google Sheets?',
 answer: 'באזור האינטגרציות בוחרים Sheets, מאשרים את חשבון Google ובוחרים יעד נתמך. בחיבור ראשון נוצר קובץ חדש. כל שדות התשובה, כולל מוסתרים, נכללים במיפוי; אין בורר ייצוא לשדות נבחרים. ממתינים להגדרה ובודקים שתי פניות בקובץ.',
 },
 {
 question: 'מתי יודעים שהפנייה הגיעה לגיליון?',
 answer: 'העיבוד מתבצע בתור משימות, ללא התחייבות לזמן קבוע. שמירה או מצב פעיל אינם מעידים שההגדרה הושלמה. בדקו שורה תואמת בקובץ עצמו; אירוע הצלחה ב-Formy אינו קריאה עצמאית של הנתונים ב-Google.',
 },
 {
 question: 'האם החיבור מגדיר RTL ותאריכים ב-Google?',
 answer: 'הכותרות נגזרות משמות השדות. תשובה לשדה מספר נכתבת כמספר כשהיא מספר פשוט, ושאר הערכים נכתבים כטקסט. החיבור אינו מגדיר RTL או אזור זמן לקובץ. חותמת ההגשה היא לפי Asia/Jerusalem: תאריך בסדר שנה-חודש-יום, ואחריו שעה ודקות בתצוגת 24 שעות; תשובת שדה תאריך היא DD/MM/YYYY. לחישובי תאריכים ייתכן שתצטרכו המרה.',
 },
 {
 question: 'האם צריך מסלול בתשלום או מנוי למחבר חיצוני?',
 answer: 'Google Sheets כלול גם במסלול Free, ללא צורך ב-Zapier או Make. פנייה רגילה ללא חתימה אינה סיבה לשדרג. Lite מיועד גם לצרכי קבצים או הסרת מיתוג; Basic להזמנת צוות ל-Formy או לחיבורי הצ׳אט שבתשלום.',
 },
 {
 question: 'מה ההבדל בין Formy ל-Google Forms עם גיליון Sheets?',
 answer: 'Google Forms עם Sheets יכול להספיק לפנייה רגילה ולמעקב ידני, ו-Google מאפשרת גם בחירת קובץ יעד אחר מהחשבון. ב-Formy מתחילים בעורך בעברית ובתבנית פנייה, אבל רשימת היעדים לשימוש חוזר מוגבלת. אין צורך לעבור אם התהליך הקיים מספק אתכם.',
 },
 {
 question: 'אפשר לחבר כמה טפסים לאותו גיליון?',
 answer: 'אפשר לבחור גיליון קיים ש-Formy יצרה או גיליון שבחרתם במפורש בבורר הקבצים של Google תחת אותה הרשאת drive.file. מומלצת לשונית תגובות נפרדת לכל טופס: התאמה לפי שם עלולה לשתף עמודה, ושינוי שם שדה עשוי לשנות כותרת שמשמשת טופס אחר.',
 },
 {
 question: 'אפשר שכל פריט ברשימה ייכנס לשורה נפרדת בגיליון?',
 answer: 'כן, כשבטופס יש רשימת פריטים (זמינה מ-Basic). ביצירת החיבור בוחרים ״שורה לכל פריט ברשימה״, ותגובה עם שלושה פריטים מתווספת כשלוש שורות, כל אחת עם שאר פרטי התגובה. את מבנה השורות בוחרים ביצירת החיבור ואי אפשר לשנות אותו אחר כך.',
 },
 {
 question: 'מה קורה אם משנים את הטופס אחרי החיבור?',
 answer: 'המיפוי מתעדכן עם שינוי שדות הטופס; שדה חדש מתווסף או מתאים לכותרת לא משויכת בעלת אותו שם. עמודות ישנות ושורות קודמות נשארות, ללא מילוי תשובות היסטוריות. אל תשנו כותרות וסדר עמודות בלשונית הגולמית; התאמה אינה מתבצעת מחדש בכל הגשה.',
 },
 {
 question: 'איזו הרשאת Google נדרשת?',
 answer: 'הרשאת drive.file לחיבור נפרדת מהכניסה עם Google ומאפשרת פעולות בקבצים ש-Formy יצרה או שבחרתם בבורר Google, לא רק כתיבה ולא רק בלשונית אחת. ניהול האינטגרציה דורש הרשאת עריכה ב-Formy; שיתוף הקובץ ב-Google נפרד ממנה.',
 },
 {
 question: 'האם אפשר לנהל אחראי טיפול וסטטוס אוטומטית?',
 answer: 'לא באמצעות חיבור Sheets לבדו. במתכון הזה מעתיקים ידנית פרטים נחוצים ללשונית ניהול נפרדת ומעדכנים שם את הטיפול. אין הקצאה, עדכון CRM או תזכורת אוטומטית. שדה מוסתר אינו הרשאה ולכן אינו מקום לפרטי צוות פנימיים.',
 },
 {
 question: 'מה עושים כשהגשה חסרה או כשמחדשים חיבור?',
 answer: 'בודקים אירועי אינטגרציה, הרשאות ויעד בקובץ Google. אין הבטחה להשלמה אוטומטית של הגשות שהוחמצו. לפני ניסיון נוסף בדקו אם השורה כבר קיימת: ניסיון חוזר עלול ליצור כפילות. להסרת חיבור אין משמעות של מחיקת עותקי הנתונים שכבר נשמרו.',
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
 ogImageAlt: () => `${appName.value} — אינטגרציית Google Sheets לטפסים בעברית`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'אינטגרציה ל-Google Sheets', url: '/features/google-sheets-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'gs-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 inLanguage: 'he-IL',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(heroImage),
 width: heroShot.width,
 height: heroShot.height,
 caption: heroShot.caption,
 },
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'gs-software-jsonld',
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
 key: 'gs-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'אינטגרציה בין טפסים מקוונים ל-Google Sheets',
 name: `${appName.value} — אינטגרציה ל-Google Sheets לטפסים בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות, מוסדות חינוך וצוותי תפעול בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Form to Google Sheets integration',
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות אינטגרציה ל-Google Sheets',
 itemListElement: capabilities.map((capability) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: capability.title,
 description: capability.description,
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
 isRelatedTo: [
 { '@type': 'SoftwareApplication', name: 'Google Sheets', applicationCategory: 'BusinessApplication' },
 ],
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'gs-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מחברים טופס Formy ל-Google Sheets בעברית`,
 description: 'מתכון מוצע לפנייה ללא חתימה: מצמצמים שדות, מאשרים חשבון ויעד נתמך, בודקים שתי פניות בקובץ Google ומנהלים ידנית אחראי טיפול וסטטוס בלשונית נפרדת.',
 inLanguage: 'he-IL',
 tool: [
 { '@type': 'HowToTool', name: appName.value },
 { '@type': 'HowToTool', name: 'Google Sheets' },
 ],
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
 key: 'gs-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות אינטגרציה ל-Google Sheets ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.length,
 itemListElement: capabilities.map((capability, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: capability.title,
 description: capability.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'gs-faq-jsonld',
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
