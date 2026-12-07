<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7 min-w-0">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">הטמעת טפסים באתר</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · הטמעת טפסים באתר
 </p>
 <h1
 id="ef-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 הטמעת טופס באתר ב-WordPress, Wix, Shopify, Webflow ו-Squarespace &mdash; בהדבקת קוד
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 עם Formy מטמיעים טופס דיגיטלי בעברית בכל אתר: מסגרת iframe בתוך הדף, או כפתור צף שפותח את הטופס בלחיצה. הטופס מקבל <span class="font-semibold">התאמה אוטומטית לרוחב ולמובייל</span>, הגובה שלו מתעדכן לבד, וסקריפט ההטמעה קטן ולא טוען ספריות נוספות.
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
 :to="{ name: 'templates', state: { ref: 'features_embed_forms' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות טפסים בעברית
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
 <div class="lg:col-span-5 min-w-0">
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
 height="750"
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
 aria-labelledby="ef-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="ef-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס באתר העסק בהדבקת קוד אחת, בלי תוסף
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy נותנת קוד הטמעה קצר עם <strong>סקריפט קטן ובלי תלויות</strong>. הטופס מתאים את עצמו לרוחב המכולה, מוצג מימין לשמאל לפי שפת הטופס ורץ בתוך iframe נפרד, כך שהקוד שלו לא מתנגש עם קוד האתר.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="value in valueProps"
 :key="value.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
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

 <!-- Embed methods -->
 <section
 id="methods"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-methods-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">שיטות הטמעה</p>
 <h2 id="ef-methods-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבע דרכים להטמיע טופס באתר &mdash; בוחרים מה שמתאים לחוויית המשתמש שלכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 את קוד ההטמעה ואת קוד הכפתור הצף מעתיקים מלשונית "שיתוף" של הטופס ומדביקים איפה שצריך, בלי תוסף ובלי לערוך קבצי תבנית. את ה-SDK מוסיפים רק כשרוצים לשלוט בטופס מהקוד. כל האירועים והפקודות שלו מפורטים ב<NuxtLink to="/developers/embed" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד ה-SDK למפתחים</NuxtLink> (באנגלית).
 </p>
 </div>
 <div class="mt-10 grid gap-6 md:grid-cols-2">
 <article
 v-for="method in embedMethods"
 :key="method.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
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
 <dt class="font-semibold text-ink-950">חוויה</dt>
 <dd class="mt-1 text-ink-600">{{ method.ux }}</dd>
 </div>
 </dl>
 <figure class="mt-5 overflow-hidden rounded-md border border-ink-100 bg-ink-950">
 <figcaption class="border-b border-white/10 px-4 py-2 text-xs font-mono text-white/70">{{ method.codeLabel }}</figcaption>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" class="overflow-x-auto px-4 py-3 text-xs leading-6 text-white" dir="ltr"><code>{{ method.code }}</code></pre>
 </figure>
 </article>
 </div>
 </div>
 </section>

 <!-- Platforms -->
 <section
 id="platforms"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-platforms-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">לכל פלטפורמת אתר</p>
 <h2 id="ef-platforms-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הוראות הטמעה ייעודיות לכל בונה אתרים ופלטפורמה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy עובד בלי תוסף ייעודי בכל מערכת ניהול תוכן &mdash; קוד iframe סטנדרטי או סקריפט קצר שמתלבש על המכולה שלכם. לפניכם הדרך המהירה ביותר להטמיע ב-CMS הפופולריים בישראל.
 </p>
 </div>
 <div class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <article
 v-for="platform in platforms"
 :key="platform.name"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ platform.name }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ platform.description }}</p>
				<ol class="mt-4 list-decimal space-y-2 pe-5 text-sm leading-6 text-ink-700">
 <li v-for="step in platform.steps" :key="step">{{ step }}</li>
 </ol>
 <p class="mt-4 text-xs text-ink-500">{{ platform.note }}</p>
 </article>
 </div>
 </div>
 </section>

 <!-- Performance -->
 <section
 id="performance"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-perf-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5 min-w-0">
 <p class="text-sm font-semibold text-brand-700">ביצועים ו-Core Web Vitals</p>
 <h2 id="ef-perf-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס מוטמע שנטען בנפרד מהעמוד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס מוטמע יכול להאט את הדף כולו: סקריפטים של אנליטיקה, גופנים נוספים, ספריות jQuery והרבה CSS מעכבים את ה-LCP ומעלים את ה-CLS. Formy ניגשה לזה אחרת: הטופס רץ בתוך iframe נפרד, הסקריפט שנוסף לדף קטן ובלי תלויות, והכפתור הצף טוען את הטופס רק אחרי לחיצה.
 </p>
 </div>
 <div class="lg:col-span-7 min-w-0">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="perf in performancePoints"
 :key="perf.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ perf.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ perf.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Customization -->
 <section
 id="customization"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-customization-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">התאמה למיתוג</p>
 <h2 id="ef-customization-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הטופס המוטמע נראה כמו חלק טבעי מהאתר &mdash; לא תוסף חיצוני
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in customizationCapabilities"
 :key="capability.title"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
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
 <p class="mt-8 max-w-3xl text-base leading-7 text-ink-600">
 מילוי מראש עובד בטופס מוטמע כמו בקישור: אותם מזהי שדות וערכים, בכתובת שבקוד ההטמעה. איפה מוצאים את מזהה השדה, באיזה פורמט כותבים כל ערך ואיך נועלים ערך שמולא:
 <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">מילוי מראש דרך הקישור</NuxtLink>.
 </p>
 <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600">
 Google Analytics,‏ Meta Pixel או Google Tag Manager שחיברתם בהגדרות הטופס לא נטענים בטופס מוטמע, כי באנר ההסכמה של האתר שלכם הוא שמחליט שם. מודדים את השליחה באתר עצמו, עם האירוע submit של ה-SDK. מה נשלח לכל כלי, בקישור ובהטמעה:
 <NuxtLink to="/features/conversion-tracking" class="font-semibold text-brand-700 underline underline-offset-4">מעקב המרות בטופס</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="ef-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהרגע שיצרתם טופס ועד שהוא חי באתר שלכם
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
 <HelpArticleCallout to="/help/embed-form-on-website" class="max-w-3xl" />
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="ef-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 עשרות תרחישים יומיומיים שעסקים בישראל מטמיעים באתר עם Formy
 </h2>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="useCase in useCases"
 :key="useCase.label"
 class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ useCase.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Contact form fields -->
 <section
 id="contact-form"
 class="px-5 pb-16 sm:px-6 sm:pb-20 lg:px-10"
 aria-labelledby="ef-contact-heading"
 >
 <div class="mx-auto max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">טופס יצירת קשר</p>
 <h2 id="ef-contact-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 אילו שדות לכלול בטופס יצירת קשר, ומה להשאיר בחוץ
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בקשו את המינימום שמאפשר לחזור לפונה ולהבין מה הוא צריך. כל שדה נוסף הוא עוד סיבה לעזוב את הטופס באמצע.
 </p>
 <ul class="mt-6 list-disc space-y-2 ps-5 text-base leading-7 text-ink-700">
 <li v-for="field in contactFormFields" :key="field">{{ field }}</li>
 </ul>
 <p class="mt-6 text-base leading-7 text-ink-600">
 שדה "סוג הפנייה" מאפשר גם לנתב: מגדירים התראת מייל עם תנאי, כך שפנייה מכירתית נשלחת לצוות המכירות ופנייה טכנית לתמיכה. שליחת התראה לנמענים נוספים מעבר לבעל החשבון זמינה ממסלול Lite.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 כדי שתיבת הפניות לא תתמלא בהודעות של בוטים, מפעילים
 <NuxtLink to="/features/anti-spam-captcha" class="font-semibold text-brand-700 hover:text-brand-800">הגנה מספאם ובוטים</NuxtLink>
 בהגדרות הטופס.
 </p>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ef-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="ef-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הטמעה עם Formy, תוסף WordPress או iframe של Google Forms: מה בודקים
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם אתם שוקלים תוסף WordPress כמו Contact Form 7, WPForms או Elementor Forms, או הטמעה של Google Forms ב-iframe, אלה הנקודות שכדאי לבדוק בכל אחת מהאפשרויות. הטבלה מרכזת מה יש ב-Formy בכל נקודה.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white">
 <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <caption class="sr-only">מה יש ב-Formy בכל נקודה לבדיקה</caption>
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">נקודה לבדיקה</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">ב-Formy</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 align-top font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 align-top leading-6 text-ink-700">{{ row.formy }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="ef-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="ef-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="ef-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ef-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על הטמעת טפסים באתר עם Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ef-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ef-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להטמיע טופס בעברית באתר שלכם?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, בונים טופס מתבנית מוכנה, מעתיקים קוד הטמעה וממקמים אותו בעמוד שאתם רוצים &mdash; הכל בעוד דקות בודדות, בלי תוסף ובלי מתכנת.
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
 :to="{ name: 'pricing', state: { ref: 'features_embed_forms_final' } }"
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
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { FEATURE_HERO_SCREENSHOTS } from '~/data/seo/feature-hero-screenshots.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/embed-forms` : '/features/embed-forms'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/embed-forms']
const heroImage = heroShot.jpg

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_embed_forms' } }, label: 'יצירת טופס להטמעה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_embed_forms' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_embed_forms' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_embed_forms_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_embed_forms_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-26'

const seoTitle = computed(() => `הטמעת טופס ב-WordPress, ב-Wix וב-Shopify בעברית | ${appName.value}`)
const seoDescription = computed(() => `הטמעת טופס בעברית באתר: iframe עם התאמת גובה אוטומטית, iframe בלי סקריפט או כפתור צף. מדריך ל-WordPress, ל-Wix, ל-Shopify, ל-Webflow ול-Squarespace. בחינם.`)
const seoKeywords = 'הטמעת טופס באתר, הטמעת טופס בוורדפרס, טופס ב-WordPress, טופס ב-Wix, טופס ב-Shopify, טופס ב-Webflow, טופס ב-Squarespace, embed form, iframe טופס, קוד הטמעת טופס, טופס יצירת קשר באתר, טופס לידים באתר, סקריפט הטמעת טופס, popup form, טופס קופץ באתר, חלופה ל-Google Forms, טופס בעברית באתר, hebrew form embed, Formy הטמעה'

const heroProof = [
 'iframe בדף או כפתור צף',
 'התאמת רוחב וגובה אוטומטית',
 'סקריפט קטן, בלי jQuery',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'methods', label: 'שיטות הטמעה' },
 { id: 'platforms', label: 'פלטפורמות' },
 { id: 'performance', label: 'ביצועים' },
 { id: 'customization', label: 'התאמה למיתוג' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-code-2',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'קוד הטמעה בלחיצה אחת',
 description: 'מעתיקים קטע iframe או סקריפט קצר מתוך מסך השיתוף של הטופס ומדביקים בעמוד באתר. בלי תוסף, בלי לערוך תבנית.',
 },
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'טעינה שלא מעכבת את הדף',
 description: 'ה-iframe לא חוסם את הצגת הדף, הכפתור הצף טוען את הטופס רק בלחיצה, ו-loading="lazy" דוחה טופס שבתחתית העמוד עד שמגיעים אליו.',
 },
 {
 icon: 'i-lucide-smartphone',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'התאמה אוטומטית למובייל',
 description: 'גובה ה-iframe מתעדכן אוטומטית כשהטופס משנה אורך (שדות מותנים, ולידציה), בלי גלילה כפולה ובלי קוטעים בתחתית.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'נגישות ואבטחה מובנות',
 description: 'בסיס נגישות לטפסים בעברית וניווט מקלדת, הגנה מפני בוטים עם reCAPTCHA לפי בחירה, ו-HTTPS בכל טופס.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'אוטומציה אחרי הגשה',
 description: 'מייל, רשומה ב-Google Sheets, התראה ב-Slack (מ-Basic), Webhook ל-CRM ו-Make — הכל מהטופס המוטמע לפי ההגדרות.',
 },
]

const embedMethods = [
 {
 icon: 'i-lucide-square-code',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'iframe עם התאמת גובה אוטומטית',
 description: 'זה הקוד שמעתיקים מלשונית "שיתוף" של הטופס: מסגרת iframe ואחריה סקריפט קטן שמתאים את גובה המסגרת לטופס. מתאים לרוב מערכות ניהול התוכן ובוני האתרים ולכל עמוד HTML.',
 bestFor: 'דפי "צור קשר", דפי נחיתה, וטפסים שרוצים שיופיעו תמיד בתוך הזרימה של העמוד.',
 ux: 'הטופס משולב בדף בלי גלילה כפולה. כשהוא מתארך או מתקצר, למשל בשדות מותנים או בהודעות שגיאה, גובה המסגרת מתעדכן.',
 codeLabel: 'iframe + SDK',
 code: '<iframe style="border:none;width:100%;" id="your-form-slug" src="https://formy.co.il/forms/your-form-slug"></iframe>\n<' + 'script src="https://formy.co.il/widgets/formy-sdk.min.js"></' + 'script>',
 },
 {
 icon: 'i-lucide-code-xml',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'iframe בלבד, בלי סקריפט',
 description: 'תג iframe יחיד בגובה קבוע, למקומות שלא מאפשרים להוסיף סקריפט. התכונה loading="lazy" דוחה את טעינת הטופס עד שהמבקר מתקרב אליו.',
 bestFor: 'בוני אתרים שמסננים תגי script, וטפסים שנמצאים בתחתית עמוד ארוך.',
 ux: 'הגובה לא משתנה לבד, לכן בוחרים גובה שמכיל את הטופס כולו. אחרת תופיע גלילה בתוך המסגרת.',
 codeLabel: 'iframe',
 code: '<iframe\n src="https://formy.co.il/forms/your-form-slug"\n title="טופס יצירת קשר"\n width="100%"\n height="700"\n loading="lazy"\n style="border:0;"\n></iframe>',
 },
 {
 icon: 'i-lucide-message-circle',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'כפתור צף שפותח את הטופס',
 description: 'כפתור עגול בפינת המסך פותח את הטופס בחלון צף, ולחיצה נוספת סוגרת אותו. בלשונית "שיתוף", תחת "הטמעה כ-פופאפ", בוחרים אמוג\'י, צבע, צד ורוחב ומעתיקים את הקוד. לא זמין לטופס בתצוגה ממוקדת.',
 bestFor: 'פניות, משוב ובקשות הצעת מחיר שצריכים להיות זמינים מכל עמוד באתר.',
 ux: 'הדף נשאר נקי. הטופס נטען רק בלחיצה הראשונה, כך שהכפתור כמעט לא מוסיף לזמן הטעינה של העמוד.',
 codeLabel: 'popup',
 code: '<' + 'script async\n data-nf=\'{"formurl":"https://formy.co.il/forms/your-form-slug","emoji":"\\ud83d\\udcac","position":"right","bgcolor":"#3B82F6","width":"500"}\'\n src="https://formy.co.il/widgets/embed-min.js"></' + 'script>',
 },
 {
 icon: 'i-lucide-braces',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'שליטה בטופס מהקוד (JavaScript SDK)',
 description: 'סקריפט ה-SDK שבקוד ההטמעה חושף לדף אובייקט formy: האזנה לשליחה ולמעבר בין עמודים, מילוי שדות מראש, ניווט ושליחה מהקוד.',
 bestFor: 'אתרים עם מפתח: אירוע המרה ב-Google Analytics אחרי שליחה, מילוי פרטים של משתמש מחובר, או כפתור שליחה של האתר עצמו.',
 ux: 'המבקר רואה את אותו טופס מוטמע, והקוד שלכם מגיב למה שקורה בו. את הקוד מוסיפים אחרי קוד ההטמעה.',
 codeLabel: 'JavaScript',
 code: '<' + 'script>\n let sent = false\n formy.on(\'submit\', () => {\n   if (sent) return // the event currently fires twice per submission\n   sent = true\n   window.dataLayer?.push({ event: \'form_submission\' })\n })\n</' + 'script>',
 },
]

const platforms = [
 {
 name: 'WordPress',
 description: 'מטמיעים ב-WordPress בלי תוסף — בעמוד, ברשומה או בווידג\'ט.',
 steps: [
 'בעריכת עמוד ב-Block Editor (Gutenberg), מוסיפים בלוק "HTML מותאם".',
 'מדביקים את קוד ה-iframe או סקריפט ההטמעה של Formy.',
 'שומרים ומפרסמים — הטופס יופיע בתוך הדף.',
 ],
 note: 'במצב Classic Editor משתמשים בטאב "טקסט" (Text) ולא ב-"חזותי" כדי שהקוד לא ייעלם.',
 },
 {
 name: 'Wix',
 description: 'ב-Wix משתמשים באלמנט HTML מובנה שמכיל קוד iframe.',
 steps: [
 'בעורך Wix, לוחצים על "הוסף +" ובוחרים Embed ואז "Embed HTML".',
 'מדביקים את קוד ה-iframe של Formy ובוחרים "עדכן".',
 'מגדירים גובה התחלתי של הרכיב ומפרסמים.',
 ],
 note: 'ב-Wix הרכיב שומר על הגובה שהגדרתם בעורך ולא גדל עם הטופס, לכן בוחרים גובה שמכיל את הטופס כולו.',
 },
 {
 name: 'Shopify',
 description: 'בחנויות Shopify מטמיעים בעמוד תוכן או במוצר ספציפי.',
 steps: [
 'במנהל החנות פותחים את Online Store ואז את Pages, ויוצרים או עורכים עמוד.',
 'בעורך, לוחצים על אייקון "<>" ועוברים למצב HTML.',
 'מדביקים את קוד ה-iframe או הסקריפט של Formy ושומרים.',
 ],
 note: 'כדי שהכפתור הצף יופיע בכל עמודי החנות, מדביקים את הקוד שלו בקובץ theme.liquid.',
 },
 {
 name: 'Webflow',
 description: 'ב-Webflow מטמיעים דרך אלמנט Embed.',
 steps: [
 'בעורך Webflow, גוררים אלמנט "Embed" לתוך הקנבס.',
 'מדביקים את קוד ה-iframe או הסקריפט של Formy.',
 'לוחצים "Save & Close" ופרסום (Publish) לדומיין.',
 ],
 note: 'מומלץ לעטוף את ה-Embed ב-div עם רוחב max-width כדי לשמור על קונטיינר עיצובי.',
 },
 {
 name: 'Squarespace',
 description: 'ב-Squarespace משתמשים בבלוק "Code".',
 steps: [
 'בעריכת עמוד, מוסיפים בלוק חדש מסוג "Code".',
 'בוחרים שפה: HTML, ומבטלים את "Display Source".',
 'מדביקים את קוד ה-iframe של Formy ושומרים.',
 ],
 note: 'בלוקי Code זמינים בכל המסלולים בתשלום של Squarespace, גם בתבניות 7.0 וגם ב-7.1.',
 },
 {
 name: 'HTML, React, Next.js, Vue ו-Nuxt',
 description: 'באתר בקוד מטמיעים ישירות באמצעות תג iframe או רכיב Embed.',
 steps: [
 'מעתיקים את קוד ה-iframe או הסקריפט של Formy.',
 'מדביקים בקובץ ה-HTML או ב-template של הקומפוננטה.',
 'באתרי Next.js / Nuxt מומלץ להשתמש בסקריפט עם defer כדי לא לחסום רינדור.',
 ],
 note: 'באתר עם Content Security Policy מתירים את https://formy.co.il ב-frame-src וב-script-src. הסקריפטים של Formy לא טוענים ספריות נוספות.',
 },
]

const performancePoints = [
 {
 title: 'טעינה עצלה כשצריך',
 description: 'בהטמעת iframe מוסיפים loading="lazy", והדפדפן טוען את הטופס רק כשהוא מתקרב לאזור הצפייה. הכפתור הצף טוען את הטופס רק אחרי לחיצה.',
 },
 {
 title: 'סקריפט קטן ובלי תלויות',
 description: 'כל אחד מהסקריפטים של Formy שוקל פחות מ-15KB ב-gzip ולא תלוי בספריות כמו jQuery או React.',
 },
 {
 title: 'הטופס רץ בנפרד מהאתר',
 description: 'הטופס נטען בתוך iframe משלו, כך שהקוד והעיצוב שלו לא מתנגשים עם ה-CSS וה-JavaScript של האתר.',
 },
 {
 title: 'פחות קפיצות בפריסה (CLS)',
 description: 'כשנותנים ל-iframe גובה התחלתי קרוב לגובה הטופס, התאמת הגובה אחרי הטעינה כמעט לא מזיזה את התוכן שמתחת.',
 },
 {
 title: 'ללא חסימת רינדור',
 description: 'ה-iframe לא חוסם את הצגת הדף, ואת סקריפט ה-SDK אפשר לטעון עם defer. את התוצאה בודקים ב-Lighthouse אחרי ההטמעה.',
 },
 {
 title: 'preconnect אופציונלי',
 description: 'אפשר להוסיף link rel="preconnect" ל-formy.co.il כדי לקצר את ההתחברות בדפים שבהם הטופס חיוני.',
 },
]

const customizationCapabilities = [
 {
 title: 'התאמת מיתוג',
 description: 'הטופס יורש את צבעי המותג והפונט שהגדרתם בהגדרות הטופס, או מקבל CSS ייעודי שלכם (מ-Pro).',
 bullets: [
 'בחירת צבע ראשי, רקע וצבע כפתורים',
 'גופן עברי מתוך עשרה, עם תגים ובלי',
 'הסרת מיתוג Formy מ-Lite',
 ],
 },
 {
 title: 'התנהגות בדף',
 description: 'שולטים בגודל, ב-padding ובמרווחים של הטופס המוטמע בתוך הקונטיינר באתר.',
 bullets: [
 'רוחב תגובה מלא או רוחב מקסימלי',
 'מעבר חלק בין שלבים בטופסי multi-step',
 'גלילה אוטומטית לראש הטופס במעבר עמוד',
 ],
 },
 {
 title: 'מילוי מראש (prefill)',
 description: 'אפשר להעביר ערכים מה-URL של האתר אל הטופס המוטמע כדי להתחיל עם שדות מלאים.',
 bullets: [
 'העברת UTM ו-referrer אוטומטית',
 'prefill דרך query string או JavaScript API',
 'תמיכה בערכים מוסתרים לשיוך מקור',
 ],
 },
 {
 title: 'אירועים והתממשקות',
 description: 'ה-SDK מודיע לאתר על אירועים בטופס, ומשם מעבירים אותם ל-GTM, ל-GA4 או לקוד משלכם.',
 bullets: [
 'formy.on(\'ready\') — כשהטופס נטען',
 'formy.on(\'submit\') — אחרי שליחה מוצלחת, לטריגר של המרה',
 'formy.on(\'submitError\') — כשהשליחה נכשלה',
 ],
 },
 {
 title: 'תרגום וכיווניות',
 description: 'הטופס מזהה את כיווניות הדף ויורש שפה — נכון לעברית ולחוויית מובייל בישראל.',
 bullets: [
 'עברית מלאה לעברית וערבית',
 'תוויות ולידציה בעברית עסקית',
 'התאמת קלט מספרים וטלפון לישראל (+972)',
 ],
 },
 {
 title: 'אבטחה ופרטיות',
 description: 'הטופס המוטמע מקיים את אותם תקני אבטחה ופרטיות של עמוד הטופס המלא ב-Formy.',
 bullets: [
 'HTTPS בכל טופס',
 'הגנה מפני בוטים עם reCAPTCHA, לפי בחירה',
 'אותן הגדרות פרטיות ואבטחה כמו בקישור הציבורי',
 ],
 },
]

const workflowSteps = [
 {
 title: 'בונים טופס בעברית',
 description: 'מתחילים מתבנית מוכנה (יצירת קשר, רישום, לידים) או מאפס. עורך גרירה מלא בעברית.',
 },
 {
 title: 'מעצבים ומחברים אוטומציות',
 description: 'בוחרים צבעים, פונט ופעולות אחרי הגשה: מייל, Slack (מ-Basic), Sheets, Webhook, CRM.',
 },
 {
 title: 'מעתיקים קוד הטמעה',
 description: 'בלשונית "שיתוף" מעתיקים את קוד ההטמעה לדף, או מגדירים כפתור צף ומעתיקים את הקוד שלו.',
 },
 {
 title: 'מדביקים באתר ומפרסמים',
 description: 'בעורך WordPress, Wix, Shopify, Webflow או בקוד — מדביקים ושומרים. הטופס חי באתר.',
 },
]

const useCases = [
 {
 label: 'טופס צור קשר באתר העסק',
 description: 'הטמעת טופס "צור קשר" בעברית בדף "אודות" או בעמוד ייעודי, עם שליחה למייל ול-CRM.',
 },
 {
 label: 'טופס לידים בדף נחיתה',
 description: 'איסוף לידים חמים מקמפיין Google Ads או Meta, עם UTM, prefill ושיוך מקור.',
 },
 {
 label: 'טופס הרשמה לוובינר או אירוע',
 description: 'הטמעה בעמוד אירוע עם תאריך, שעה, הרשמה ואישור אוטומטי במייל (מ-Lite).',
 },
 {
 label: 'הזמנת תור בעמוד שירות',
 description: 'הטמעת טופס קביעת תור באתר של מרפאה, סטודיו או יועץ עסקי. את המועד מאשרים מול היומן שלכם; אין סנכרון יומן מובנה.',
 },
 {
 label: 'טופס תמיכה ושירות לקוחות',
 description: 'כפתור צף שמופיע בכל האתר ופותח טופס פנייה לתמיכה עם קובץ מצורף.',
 },
 {
 label: 'הזמנת מוצר או הצעת מחיר',
 description: 'בחנות Shopify או WooCommerce, טופס בקשת הצעת מחיר עם חישוב סכום ושליחה אוטומטית.',
 },
 {
 label: 'משוב לקוחות ו-NPS',
 description: 'טופס NPS מוטמע בעמוד "תודה" אחרי רכישה, או טופס משוב צמוד למאמרי בלוג.',
 },
 {
 label: 'רישום לניוזלטר עם הסכמה',
 description: 'טופס דיוור עם מסך הסכמה לפי חוק הגנת הפרטיות. שמירה בכלי דיוור כמו Mailchimp או Sendgrid דורשת Webhook או מערכת מתווכת.',
 },
 {
 label: 'אישור הורים ומסמכי הסכמה',
 description: 'בעמודי בית ספר, גן או חוג — הטמעת טופס אישור הורים בעברית עם חתימה דיגיטלית.',
 },
]

const contactFormFields = [
 'שם, כדי לפנות אישית בתגובה.',
 'דרך התקשרות אחת לפחות: מייל או טלפון.',
 'נושא או סוג הפנייה, רצוי כבחירה מרשימה.',
 'תוכן ההודעה בשדה טקסט חופשי.',
 'הסכמה ליצירת קשר, כשהיא נדרשת.',
]

const comparisonRows = [
 {
 criterion: 'התקנה',
 formy: 'הדבקת קוד iframe או script, בלי תוסף',
 },
 {
 criterion: 'עברית',
 formy: 'מימין לשמאל לפי שפת הטופס, עם פונט עברי מובנה',
 },
 {
 criterion: 'ביצועים',
 formy: 'סקריפט ששוקל פחות מ-15KB ב-gzip ולא טוען jQuery; הטופס רץ בתוך iframe נפרד',
 },
 {
 criterion: 'התאמת מיתוג',
 formy: 'צבעים, פונט, לוגו וכפתורים מותאמים',
 },
 {
 criterion: 'אינטגרציות',
 formy: 'מייל, Google Sheets, Make ו-Webhooks; Slack מ-Basic. CRM וכלים נוספים דרך Webhook או Make',
 },
 {
 criterion: 'עדכונים',
 formy: 'שירות מנוהל: העדכונים נפרסים אצלנו, ואין תוסף לעדכן באתר',
 },
 {
 criterion: 'חיוב',
 formy: 'מסלולים בתשלום בשקלים, בחיוב דרך Paddle',
 },
]

const relatedLinks = computed(() => [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'הוסיפו שדה חתימה דיגיטלית לטופס המוטמע, עם תיעוד של מועד השליחה לפי שעון השרת ושרשרת ראיות לבדיקת עקביות.',
 to: '/features/digital-signature',
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'מחולל הטפסים האוטומטי של Formy בעברית — בונה טופס מוכן להטמעה מתיאור פשוט.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'טפסים עם קוד QR',
 description: 'מייצרים קוד QR לטופס לשילוט, אריזות וחומרי דפוס — סריקה אחת פותחת את הטופס בנייד.',
 to: '/features/qr-code-forms',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'יצירת קשר, לידים, רישום, הזמנת תור — תבניות מוכנות שמתאימות להטמעה באתר.',
 to: { name: 'templates', state: { ref: 'features_embed_forms_related' } },
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'אימייל, Slack (מ-Basic), Google Sheets, Webhooks ו-Make לטופס המוטמע באתר.',
 to: { name: 'integrations' },
 },
 {
 label: 'מחירים ומסלולים',
 description: customDomainsEnabled.value
 ? 'מסלול חינמי להתחלה, הסרת מיתוג מלייט, וזכאות לדומיין מותאם מבייסיק בכפוף לזמינות בפריסה.'
 : 'מסלול חינמי להתחלה, הסרת מיתוג מלייט, ואנליטיקה ואינטגרציות מתקדמות מבייסיק.',
 to: { name: 'pricing', state: { ref: 'features_embed_forms_related' } },
 },
])

const faqItems = computed(() => [
 {
 question: 'איך מטמיעים טופס Formy באתר WordPress בלי תוסף?',
 answer: 'בעריכת עמוד ב-Block Editor של WordPress מוסיפים בלוק "HTML מותאם", מדביקים את קוד ה-iframe או סקריפט ההטמעה מהמסך "שיתוף" של הטופס ב-Formy, ושומרים. אין צורך בתוסף, אין עדכונים חיצוניים ולא נטענים סקריפטים מיותרים. ב-Classic Editor משתמשים בטאב "טקסט" כדי שהקוד לא ייעלם.',
 },
 {
 question: 'האם הטופס נטען בלי לפגוע במהירות האתר?',
 answer: 'הטופס רץ בתוך iframe נפרד, וסקריפט ה-SDK שוקל פחות מ-15KB ב-gzip, לא טוען ספריות נוספות ואפשר לטעון אותו עם defer. בהטמעת iframe אפשר להוסיף loading="lazy" כדי שהטופס ייטען רק כשהמבקר מתקרב אליו, והכפתור הצף טוען את הטופס רק אחרי לחיצה. אחרי ההטמעה כדאי לבדוק את הדף ב-Lighthouse.',
 },
 {
 question: 'איזה אפשרויות הטמעה יש?',
 answer: 'יש ארבע אפשרויות: iframe עם סקריפט שמתאים את הגובה לטופס, שזה הקוד שבלשונית "שיתוף"; iframe בלבד בגובה קבוע, למקומות שלא מאפשרים סקריפט; כפתור צף בפינת המסך שפותח את הטופס בלחיצה; ו-JavaScript SDK, שמאפשר להאזין לאירועים ולמלא שדות מהקוד של האתר.',
 },
 {
 question: 'האם הטופס המוטמע תומך בעברית מלאה?',
 answer: 'כן. הטופס המוטמע מוצג מימין לשמאל לפי שפת הטופס, ולא לפי הדף שבו הוא מוטמע. השדות מיושרים לימין, הגופן עברי, אחד מעשרה לבחירתכם (למשל Rubik, Heebo או Frank Ruhl Libre), והודעות השגיאה בעברית.',
 },
 {
 question: 'אפשר להטמיע ב-Wix, Shopify, Webflow ו-Squarespace?',
 answer: 'כן. כל המערכות האלה תומכות בהטמעת HTML חיצוני. ב-Wix משתמשים ברכיב Embed HTML, ב-Shopify בעריכת עמוד תוכן או theme.liquid, ב-Webflow באלמנט Embed וב-Squarespace בבלוק Code. בכולם הקוד של Formy עובד בלי שינוי. ב-Wix הרכיב שומר על הגובה שהגדרתם בעורך, לכן בוחרים שם גובה שמכיל את הטופס כולו.',
 },
 {
 question: 'מה ההבדל בין iframe לסקריפט הטמעה?',
 answer: 'iframe לבד מציג את הטופס במסגרת בגובה קבוע, ועובד גם במקומות שלא מאפשרים סקריפט. כשמוסיפים אחריו את סקריפט ה-SDK (formy-sdk.min.js), גובה המסגרת מתעדכן לפי הטופס, ואפשר להאזין לאירועים כמו שליחה ומעבר עמוד ולמלא שדות מהקוד. הכפתור הצף נטען מסקריפט אחר (embed-min.js), שמוסיף לדף כפתור ופותח את הטופס בלחיצה.',
 },
 {
 question: 'איך עוקבים אחרי הגשות מהטופס המוטמע ב-Google Analytics?',
 answer: 'עם סקריפט ה-SDK מאזינים לשליחה ב-formy.on(\'submit\', ...) ודוחפים אירוע ל-dataLayer, למשל generate_lead או form_submission. ב-Google Tag Manager יוצרים Trigger לאירוע הזה ומעבירים אותו ל-GA4 כדי למדוד שיעור המרה. פרמטרי UTM ומזהי קליקים כמו gclid ו-fbclid מכתובת הדף עוברים אוטומטית לטופס המוטמע.',
 },
 {
 question: 'אפשר להעביר ערכי prefill לטופס המוטמע מה-URL של האתר?',
 answer: 'כן, בשתי דרכים. בלשונית "שיתוף" יוצרים קישור עם מילוי מראש ב-URL, שמתאים גם לטופס מוטמע. מהקוד של האתר אפשר למלא שדות עם setField או setFields של ה-JavaScript SDK. פרמטרי UTM (utm_source, utm_medium, utm_campaign) ומזהי קליקים מכתובת הדף נשמרים בהגשה לשיוך מקור הליד.',
 },
 {
 question: 'איך הטופס המוטמע מתאים את הגובה אוטומטית?',
 answer: 'כשקוד ההטמעה כולל את סקריפט ה-SDK, הטופס שולח למארח הודעת postMessage בטעינה ובכל שינוי באורך התוכן, למשל בשדות מותנים, בהודעות שגיאה ובמעבר בין עמודים בטופס רב-שלבי. הסקריפט מעדכן לפי ההודעה את גובה ה-iframe, כך שאין גלילה כפולה ואין קטעים נחתכים.',
 },
 {
 question: 'האם הטופס המוטמע נגיש ועומד בתקן הישראלי?',
 answer: 'הטופס המוטמע משתמש באותה תשתית RTL, סמנטיקה ודפוסי מקלדת של Formy, אך ההטמעה מוסיפה את אתר המארח, כותרת ה-iframe וסדר המיקוד של העמוד. לכן יש לבדוק את הטופס בתוך האתר הסופי ולא להסתמך על ההטמעה כאישור עמידה בתקן.',
 },
 {
 question: 'אפשר להטמיע יותר מטופס אחד באותו עמוד?',
 answer: 'כן. אפשר להטמיע כמה טפסים באותו עמוד, או טופס מוטמע לצד כפתור צף. לכל iframe צריך id משלו, וה-slug של הטופס מתאים לזה. סקריפט ה-SDK מזהה כל iframe, מתאים לו גובה ומדווח על האירועים שלו בנפרד.',
 },
 {
 question: 'יש מסלול חינמי להטמעת טפסים באתר?',
 answer: `כן. במסלול החינמי אפשר לבנות טפסים ולהטמיע אותם באתר בלי כרטיס אשראי ובלי הגבלת מספר אתרים. לייט מסיר את מיתוג Formy, ובייסיק מוסיף אנליטיקה ואינטגרציות מתקדמות.${customDomainsEntitlement.value}`,
 },
 {
 question: 'איך Formy שונה מ-Google Forms או מתוספי טפסים ל-WordPress?',
 answer: 'ב-Formy אין תוסף להתקין ולעדכן באתר: מדביקים קוד iframe או סקריפט. הטופס רץ בתוך iframe נפרד, הסקריפט שוקל פחות מ-15KB ב-gzip ולא טוען jQuery, והטופס מוצג מימין לשמאל לפי שפת הטופס. יש חיבורים למייל, ל-Google Sheets, ל-Make, ל-Webhooks ול-Slack (מ-Basic), והמסלולים בתשלום מחויבים בשקלים. השוואה מפורטת ל-Google Forms, עם קישורים למקורות, נמצאת בעמוד Formy מול Google Forms.',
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
 ogImageAlt: () => `${appName.value} — הטמעת טופס בעברית באתר WordPress, Wix, Shopify, Webflow ו-Squarespace`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'הטמעת טפסים באתר', url: '/features/embed-forms' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ef-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'הטמעת טופס באתר WordPress, Wix, Shopify, Webflow ו-Squarespace',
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
 { '@type': 'Thing', name: 'הטמעת טופס באתר' },
 { '@type': 'Thing', name: 'iframe form embed' },
 { '@type': 'Thing', name: 'טופס בעברית בוורדפרס' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ef-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: appName.value,
 applicationCategory: 'BusinessApplication',
 applicationSubCategory: 'Online Form Builder',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: customizationCapabilities.flatMap((capability) => [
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
 key: 'ef-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מטמיעים טופס באתר עם ${appName.value}`,
 description: 'תהליך 4 שלבים להטמעת טופס דיגיטלי בעברית באתר ב-WordPress, Wix, Shopify, Webflow או Squarespace.',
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
 key: 'ef-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#embed-methods`,
 name: 'שיטות הטמעת טופס באתר ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: embedMethods.length,
 itemListElement: embedMethods.map((method, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: method.title,
 description: method.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ef-platforms-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#platforms`,
 name: 'פלטפורמות שתומכות בהטמעת טפסי Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: platforms.length,
 itemListElement: platforms.map((platform, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: platform.name,
 description: platform.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ef-faq-jsonld',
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
