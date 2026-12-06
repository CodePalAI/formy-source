<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">שמירה והמשך מילוי מאוחר</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · שמירת טיוטה והמשך מילוי
 </p>
 <h1
 id="sr-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 שמירת טיוטה בטופס: סוגרים את הדף, חוזרים, והתשובות עדיין שם
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 ב-Formy טופס חדש שומר את התשובות של המשיב בזמן המילוי, בדפדפן שלו. נסגרה הלשונית, נגמרה הסוללה או שהמשיב יצא לחפש מסמך? כשהוא פותח שוב את אותו קישור באותו דפדפן, מה שכבר מילא מחכה לו. מבייסיק, בטופס ארוך, הוא יכול גם ללחוץ על "שמירה והמשך אחר כך" ולקבל במייל קישור שפותח את הטופס מכל מכשיר, איפה שעצר, למשך 30 יום. מבייסיק אפשר גם לראות תגובות שלא נשלחו עד הסוף, ולתת למשיבים קישור לעריכת התגובה אחרי השליחה.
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
 :to="{ name: 'templates', state: { ref: 'features_save_and_resume' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות לטפסים ארוכים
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
 <p class="mt-4 text-sm leading-6 text-ink-600">
 נבדק ב-<time :datetime="lastUpdatedIso">{{ checkedOnLabel }}</time>, מול המוצר והגדרות המסלולים של Formy.
 </p>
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
 height="843"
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
 aria-labelledby="sr-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="sr-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבע הגדרות, כדי שמה שכבר מולא לא ילך לאיבוד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס ארוך נקטע מסיבות רגילות: שיחת טלפון, מסמך שצריך למצוא, או פרט שרוצים לבדוק לפני ששולחים. בלי שמירה, מי שסגר את הדף מתחיל מההתחלה, ויש מי שלא יחזור בכלל.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ב-Formy יש לזה ארבע הגדרות, וכל אחת עושה דבר אחר. שמירה אוטומטית שומרת את התשובות בדפדפן של המשיב, כדי שיוכל להמשיך מאותו מכשיר. "שמירה והמשך אחר כך" שולחת לו במייל קישור להמשך, שעובד מכל מכשיר. תגובות חלקיות מראות לכם מי התחיל ולא סיים. עריכת תגובות מאפשרת לתקן תגובה שכבר נשלחה. אפשר להפעיל את כולן יחד.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 איפה רואים את התגובות החלקיות, איך מסננים ומייצאים אותן, ומה נועל תגובה לעריכה:
 <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ניהול תגובות וייצוא</NuxtLink>.
 </p>
 </div>
 </div>
 </section>

 <!-- When to use save & resume -->
 <section
 id="fit"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-fit-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מתי להפעיל</p>
 <h2 id="sr-fit-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מתי כל אחת מההגדרות עוזרת
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 השמירה האוטומטית לא מוסיפה לטופס שדה או כפתור, ולכן מתאימה כמעט לכל טופס. "שמירה והמשך אחר כך" עוזרת בטופס ארוך שלא מסיימים בישיבה אחת, או שמתחילים בטלפון וממשיכים במחשב. תגובות חלקיות שימושיות כשחשוב לכם לדעת מי התחיל ולא סיים. עריכת תגובות מתאימה כשפרטים עשויים להשתנות אחרי השליחה.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="fitPoint in fitPoints"
 :key="fitPoint.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ fitPoint.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ fitPoint.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות שמירה והמשך</p>
 <h2 id="sr-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה כל הגדרה עושה, ואיפה מוצאים אותה
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 lg:grid-cols-2">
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
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מגדירים</p>
 <h2 id="sr-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חמישה צעדים בהגדרות הטופס, כולל בדיקה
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
 <HelpArticleCallout to="/help/save-and-continue-later" lead="צעד אחר צעד, עם מה שהמשיב רואה כשהוא שומר ואיפה מופיעות הטיוטות, במרכז העזרה:" class="max-w-3xl" />
 </div>
 </section>

 <!-- Security & Privacy -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">פרטיות</p>
 <h2 id="sr-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איפה נשמרות התשובות, ומתי כדאי לכבות את השמירה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 השמירה האוטומטית לא דורשת מהמשיב חשבון, סיסמה או מייל. היא נשמרת בדפדפן שבו ממלאים את הטופס, ולא בחשבון Formy שלכם. טיוטה של "שמירה והמשך אחר כך" ותגובות חלקיות, לעומת זאת, נשמרות ב-Formy, ואתם רואים אותן. זה מה שכדאי לדעת על כל אחת.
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

 <!-- Conversion / Best practices -->
 <section
 id="conversion"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-conversion-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">טיפים</p>
 <h2 id="sr-conversion-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה עוד עוזר למשיבים לסיים טופס ארוך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 השמירה מצילה את מה שכבר מולא. את השאר עושה הטופס עצמו: כמה הוא ארוך, כמה הוא ברור, ומה המשיב יודע לפני שהוא מתחיל.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="practice in bestPractices"
 :key="practice.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ practice.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ practice.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Use cases and templates -->
 <section
 id="templates"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">שימושים ותבניות</p>
 <h2 id="sr-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טפסים שבהם שמירה והמשך עוזרים במיוחד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 שאלון חיתום לביטוח, בקשה למלגה או להלוואה, הגשה למכרז או שאלון רפואי לפני פגישה: טפסים ארוכים, עם מסמכים ופרטים שלא תמיד בהישג יד. אפשר להתחיל מתבנית, למשל
 <NuxtLink :to="resumeTemplates[0].to" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ resumeTemplates[0].label }}</NuxtLink>
 או
 <NuxtLink :to="resumeTemplates[1].to" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ resumeTemplates[1].label }}</NuxtLink>,
 ולבחור בהגדרות הטופס מה מכל זה להפעיל.
 </p>
 </div>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sr-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="sr-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבע ההגדרות, זו לצד זו
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600">
 נבדק ב-<time :datetime="lastUpdatedIso">{{ checkedOnLabel }}</time>. המחירים של כל מסלול בעמוד
 <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_save_and_resume_comparison' } }" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">המחירים</NuxtLink>.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm" tabindex="0">
				<table class="min-w-full text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50 text-ink-700">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold">מה משווים</th>
 <th scope="col" class="px-4 py-3 font-bold">שמירה אוטומטית</th>
 <th scope="col" class="px-4 py-3 font-bold">שמירה והמשך אחר כך</th>
 <th scope="col" class="px-4 py-3 font-bold">תגובות חלקיות</th>
 <th scope="col" class="px-4 py-3 font-bold">עריכת תגובות</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr
 v-for="row in comparisonRows"
 :key="row.feature"
 >
					  <th scope="row" class="bg-ink-50/50 px-4 py-3 text-end font-semibold text-ink-900">{{ row.feature }}</th>
 <td class="px-4 py-3 leading-6">{{ row.autoSave }}</td>
 <td class="px-4 py-3 leading-6">{{ row.saveLater }}</td>
 <td class="px-4 py-3 leading-6">{{ row.partial }}</td>
 <td class="px-4 py-3 leading-6">{{ row.edit }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="sr-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="sr-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="sr-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="sr-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על שמירת טיוטה והמשך מילוי טופס מאוחר ב-Formy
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

 <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="sr-about-heading">
 <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6 text-ink-700">
 <h2 id="sr-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
 <p class="mt-3 text-sm leading-7">
 נכתב על ידי
 <NuxtLink
 v-if="authorPath"
 :to="authorPath"
 rel="author"
 class="font-semibold text-brand-700 underline"
 >{{ author.name }}</NuxtLink>
 <span v-else class="font-semibold">{{ author.name }}</span>,
 {{ author.role }}. שמות ההגדרות, המסלולים, משך הקישור והמגבלות בעמוד נבדקו מול הקוד של Formy ומול הגדרות המסלולים בשירות.
 </p>
 <ContentProvenanceNote byline class="mt-3" :last-verified="lastUpdatedIso" />
 <p class="mt-3 text-sm leading-7">
 מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
 </p>
 </div>
 </section>

 <!-- Final CTA -->
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="sr-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="sr-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 טופס ארוך, בלי להתחיל מההתחלה
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם. בטופס חדש השמירה האוטומטית פועלת מההתחלה, ומבייסיק נוספים קישור להמשך במייל, תגובות חלקיות ועריכת תגובות.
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
 :to="{ name: 'pricing', state: { ref: 'features_save_and_resume_final' } }"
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
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/save-and-resume` : '/features/save-and-resume'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/save-and-resume']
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
 return { to: { name: 'forms-create', query: { ref: 'features_save_and_resume' } }, label: 'יצירת טופס עם שמירה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_save_and_resume' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_save_and_resume' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_save_and_resume_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_save_and_resume_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'
const checkedOnLabel = '15 בנובמבר 2026'

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const authorJsonLd = computed(() => (authorPath
 ? authorPersonJsonLd(author, seoOrigin.value)
 : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

const seoTitle = computed(() => `שמירת טיוטה והמשך מילוי טופס מאוחר | ${appName.value}`)
const seoDescription = computed(() => `התשובות נשמרות בדפדפן של המשיב בזמן המילוי. מבייסיק הוא יכול גם לקבל במייל קישור להמשך מכל מכשיר, ואתם רואים תגובות חלקיות. חינם להתחלה.`)
const seoKeywords = 'שמירת טיוטה בטופס, המשך מילוי טופס מאוחר, שמירה והמשך אחר כך, קישור להמשך מילוי במייל, המשך מילוי ממכשיר אחר, שמירה אוטומטית בטופס, save and resume forms, partial submissions, תגובות חלקיות, עריכת תגובה אחרי שליחה, טפסים ארוכים בעברית, טופס מועמדות, טופס ביטוח מקוון, נטישת טפסים, Formy שמירת טופס'

const heroProof = [
 'שמירה אוטומטית בכל המסלולים',
 'קישור להמשך במייל, מכל מכשיר, מבייסיק',
 'בלי הרשמה ובלי סיסמה למשיב',
 'תגובות חלקיות מבייסיק',
 'עריכה אחרי שליחה מבייסיק',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'fit', label: 'מתי להפעיל' },
 { id: 'capabilities', label: 'ההגדרות' },
 { id: 'workflow', label: 'איך מגדירים' },
 { id: 'security', label: 'פרטיות' },
 { id: 'conversion', label: 'טיפים' },
 { id: 'templates', label: 'שימושים ותבניות' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const fitPoints = [
 {
 title: 'טפסים ארוכים',
 description: 'ככל שהמילוי ארוך יותר, גדל הסיכוי שמשהו יקטע אותו. השמירה האוטומטית מחזירה את מה שמולא באותו דפדפן, ו"שמירה והמשך אחר כך" שולחת קישור במייל למי שימשיך רק בעוד כמה ימים, או ממכשיר אחר.',
 },
 {
 title: 'טפסים שדורשים מסמכים',
 description: 'משיב שיוצא לחפש תלוש שכר או אישור חוזר לטופס, והתשובות שכבר הקליד מחכות לו. אם המסמך נמצא במחשב אחר, הוא שומר עם "שמירה והמשך אחר כך" (מבייסיק) וממשיך משם, וקבצים שכבר העלה נשמרים עם הטיוטה. כדאי לכתוב בפתיח אילו מסמכים יידרשו.',
 },
 {
 title: 'טפסים מרובי עמודים',
 description: 'התשובות מכל העמודים נשמרות יחד. עם השמירה האוטומטית הטופס נפתח מהעמוד הראשון, וממשיכים ב"הבא" עד המקום שבו עצרו. קישור ההמשך מהמייל פותח אותו ישר בעמוד שבו המשיב עצר.',
 },
 {
 title: 'הרשמה ופניות של לקוחות',
 description: 'עם תגובות חלקיות רואים גם את מי שהתחיל ולא שלח. אם הספיק להשאיר טלפון או מייל, אפשר לפנות אליו ולהשלים את הפרטים.',
 },
 {
 title: 'פרטים שמשתנים אחרי השליחה',
 description: 'רשימת משתתפים, כתובת למשלוח או שעה מועדפת: עם עריכת תגובות המשיב מעדכן את מה שכבר שלח, במקום לשלוח טופס נוסף.',
 },
 {
 title: 'גם טפסים קצרים',
 description: 'השמירה האוטומטית לא מוסיפה שדה, כפתור או שלב, ולכן לא מפריעה גם בטופס של שלוש שאלות. "שמירה והמשך אחר כך" מופיעה רק בטופס מרובה שלבים או ארוך, ולכן בטופס קצר של עמוד אחד היא לא נראית.',
 },
]

const capabilities = [
 {
 title: 'שמירה אוטומטית',
 description: 'התשובות נשמרות בזמן המילוי, בדפדפן של המשיב. כשהוא פותח שוב את אותו קישור באותו דפדפן, הן מחכות לו והוא ממשיך משם.',
 bullets: [
 'פועלת כברירת מחדל בטופס חדש, בכל המסלולים',
 'לא דורשת מהמשיב חשבון, סיסמה או מייל',
 'נמחקת מהדפדפן ברגע שהטופס נשלח',
 'בהגדרות הטופס, בלשונית "שליחה ותגובות"',
 ],
 },
 {
 title: 'שמירה והמשך אחר כך',
 description: 'המשיב לוחץ על "שמירה והמשך אחר כך" (מבייסיק) שמתחת לכפתורי הטופס, כותב כתובת מייל ומקבל קישור. הקישור פותח את הטופס מכל מכשיר, עם מה שמילא ובעמוד שבו עצר, למשך 30 יום מהשמירה האחרונה.',
 bullets: [
 'זמינה מבייסיק, ופועלת שם כברירת מחדל',
 'מופיעה בטופס מרובה שלבים ובטופס ארוך, כבר מהשלב הראשון',
 'קבצים נשמרים עם הטיוטה. חתימה לא נשמרת, וחותמים שוב לפני השליחה',
 'טיוטה שנשמרה מופיעה אצלכם בתגובות, בסטטוס "בתהליך"',
 'בהגדרות הטופס: "שמירה והמשך אחר כך"',
 ],
 },
 {
 title: 'תגובות חלקיות',
 description: 'מבייסיק, Formy שומרת גם את מה שמולא לפני השליחה, ומציגה לכם אותו כתגובה בסטטוס "בתהליך". כך רואים מי התחיל ולא סיים, ואילו שדות כבר מילא.',
 bullets: [
 'נשמרות כשהמשיב עוצר להקליד לרגע או עוזב את הלשונית',
 'מופיעות בלשונית "תגובות", עם סינון לפי סטטוס',
 'זמינות מבייסיק',
 'בהגדרות הטופס: "איסוף תגובות חלקיות"',
 ],
 },
 {
 title: 'עריכת תגובות',
 description: 'מבייסיק, אחרי השליחה המשיב מקבל קישור אישי שפותח את התגובה שלו. הוא מתקן או משלים, והשינויים נשמרים באותה תגובה.',
 bullets: [
 'כפתור עריכה במסך התודה, עם טקסט שאתם בוחרים',
 'אפשר לצרף את הקישור גם להתראת האימייל',
 'זמינה מבייסיק',
 'בהגדרות הטופס: "תגובות ניתנות לעריכה"',
 ],
 },
]

const workflowSteps = [
 {
 title: 'פותחים את הגדרות הטופס',
 description: 'בעורך, בלשונית "שליחה ותגובות". שם נמצאות ארבע ההגדרות.',
 },
 {
 title: 'בודקים את שתי השמירות',
 description: 'בחלק "כפתורים וטיוטות": השמירה האוטומטית פועלת בטופס חדש, ומבייסיק פועלת לידה גם "שמירה והמשך אחר כך". אפשר לכבות כל אחת בנפרד.',
 },
 {
 title: 'מפעילים תגובות חלקיות, אם צריך',
 description: 'מבייסיק: "איסוף תגובות חלקיות", כדי לראות גם תגובות שלא נשלחו.',
 },
 {
 title: 'מאפשרים עריכה אחרי שליחה',
 description: 'מבייסיק: "תגובות ניתנות לעריכה". אפשר גם לבחור את הטקסט של כפתור העריכה שיופיע במסך התודה.',
 },
 {
 title: 'בודקים בעצמכם',
 description: 'ממלאים חצי טופס, סוגרים את הלשונית ופותחים שוב את הקישור: התשובות אמורות לחכות במקומן. כדי לקבל את המייל עם קישור ההמשך (מבייסיק), שומרים מהטופס החי, דרך קישור השיתוף. מהתצוגה המקדימה לא נשלח מייל.',
 },
]

const securityPoints = [
 {
 title: 'השמירה האוטומטית נשארת בדפדפן',
 description: 'הטיוטה שלה נמצאת בדפדפן שבו ממלאים את הטופס, ולא בחשבון Formy שלכם, ולכן היא עובדת רק באותו מכשיר. כדי להמשיך ממכשיר אחר, המשיב שומר עם "שמירה והמשך אחר כך" ומקבל קישור במייל.',
 },
 {
 title: 'נמחקת אחרי השליחה',
 description: 'ברגע שהטופס נשלח בהצלחה, הטיוטה נמחקת מהדפדפן. אם נשלח קישור המשך, הוא מפסיק לעבוד, והכתובת שאליה נשלח נמחקת.',
 },
 {
 title: 'מחשב משותף? מכבים',
 description: 'בטופס שממולא בעמדה ציבורית או במחשב של כמה אנשים, כבו את השמירה האוטומטית, כדי שתשובות שלא נשלחו לא יחכו למשיב הבא.',
 },
 {
 title: '"שאלון מוגן" מכבה את השמירה',
 description: 'ברמת האיסוף "שאלון מוגן" השמירה האוטומטית, "שמירה והמשך אחר כך" והתגובות החלקיות כבויות, וגם איסוף כתובות IP. כשחוזרים ל"איסוף רגיל", ההגדרות הקודמות חוזרות.',
 },
 {
 title: 'טיוטות ותגובות חלקיות מגיעות אליכם',
 description: 'טיוטה שמשיב שמר מופיעה אצלכם בתגובות עוד לפני שנשלחה, והוא רואה על כך הודעה לפני השמירה. תגובות חלקיות, כשהן פועלות, שומרות אצלכם את מה שהוקלד גם אם בסוף לא נשלח. כדאי לספר על כך למשיבים, למשל בפתיח הטופס.',
 },
 {
 title: 'מי שמחזיק בקישור, פותח',
 description: 'קישור העריכה פותח את התגובה שנשלחה, וקישור ההמשך פותח את הטיוטה, לכל מי שמחזיק בהם. שלחו את קישור העריכה רק למשיב עצמו. משיב שכתב כתובת שגויה מבטל את קישור ההמשך ב"שינוי כתובת".',
 },
]

const bestPractices = [
 {
 title: 'אמרו מראש מה צריך',
 description: 'כתבו בפתיח כמה זמן לוקח המילוי ואילו מסמכים יידרשו. מי שמגיע מוכן נקטע פחות.',
 },
 {
 title: 'חלקו לעמודים',
 description: 'כמה עמודים קצרים קלים יותר מעמוד אחד ארוך, ופס ההתקדמות מראה כמה נשאר.',
 },
 {
 title: 'שאלו רק את מה שצריך',
 description: 'כל שדה שאפשר לוותר עליו מקצר את המילוי. לוגיקה מותנית מציגה שאלה רק למי שהיא רלוונטית לו.',
 },
 {
 title: 'פרטי קשר בהתחלה',
 description: 'שימו טלפון או מייל בעמוד הראשון. כך, עם תגובות חלקיות, יש לכם דרך לחזור גם למי שלא סיים, ומייל שהמשיב כבר כתב ממלא מראש את הכתובת ב"שמירה והמשך אחר כך".',
 },
 {
 title: 'נסו בעצמכם, מהנייד',
 description: 'מלאו את הטופס מהטלפון, עצרו באמצע וחזרו. כך תראו בדיוק מה המשיב יראה.',
 },
 {
 title: 'השאירו דרך לתקן',
 description: 'עם עריכת תגובות, מי ששלח וגילה טעות מתקן אותה בעצמו, בלי טופס נוסף ובלי שתצטרכו לאחד שתי תגובות.',
 },
]

const resumeTemplates = [
 {
 label: 'טופס מועמדות לעבודה',
 description: 'פרטי מועמד, ניסיון, השכלה וקורות חיים כקובץ מצורף (מלייט). עם תגובות חלקיות (מבייסיק) רואים גם מועמדויות שלא נשלחו.',
 to: '/templates/job-application-form-template',
 },
 {
 label: 'טפסי רישום וקליטה',
 description: 'הרשמה לתוכניות, לקורסים ולשירותים, עם כל הפרטים במקום אחד.',
 to: '/templates/types/enrollment_forms',
 },
]

const comparisonRows = [
 {
 feature: 'מה היא עושה',
 autoSave: 'שומרת את התשובות בזמן המילוי, כדי שהמשיב יוכל להמשיך',
 saveLater: 'שולחת למשיב במייל קישור שפותח את הטופס עם מה שמילא',
 partial: 'מראה לכם תגובות שהתחילו ולא נשלחו',
 edit: 'מאפשרת למשיב לעדכן תגובה שכבר שלח',
 },
 {
 feature: 'למי היא עוזרת',
 autoSave: 'למשיב',
 saveLater: 'למשיב, ואתם רואים את הטיוטה',
 partial: 'לכם',
 edit: 'למשיב, ואתם מקבלים תגובה מעודכנת',
 },
 {
 feature: 'איפה המידע נשמר',
 autoSave: 'בדפדפן של המשיב, עד שהטופס נשלח',
 saveLater: 'ב-Formy, כתגובה בסטטוס "בתהליך"',
 partial: 'ב-Formy, בלשונית "תגובות"',
 edit: 'ב-Formy, באותה תגובה',
 },
 {
 feature: 'ממכשיר אחר',
 autoSave: 'לא, רק באותו דפדפן ובאותו מכשיר',
 saveLater: 'כן, הקישור מהמייל עובד מכל מכשיר',
 partial: 'לא, היא מיועדת לכם ולא להמשך מילוי',
 edit: 'כן, הקישור עובד מכל מכשיר',
 },
 {
 feature: 'מתי היא פועלת',
 autoSave: 'כברירת מחדל בטופס חדש',
 saveLater: 'כברירת מחדל, בטופס מרובה שלבים או ארוך',
 partial: 'אחרי שמפעילים אותה בהגדרות',
 edit: 'אחרי שמפעילים אותה בהגדרות',
 },
 {
 feature: 'מסלול',
 autoSave: 'כל המסלולים, גם החינמי',
 saveLater: 'מבייסיק',
 partial: 'מבייסיק',
 edit: 'מבייסיק',
 },
 {
 feature: 'ברמת האיסוף "שאלון מוגן"',
 autoSave: 'כבויה',
 saveLater: 'כבויה',
 partial: 'כבויות',
 edit: 'לא מושפעת',
 },
]

const relatedLinks = [
 {
 label: 'סקירת היכולות של Formy',
 description: 'כל מה שאפשר לבנות ולהגדיר בטפסים, במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'טפסים מרובי עמודים בעברית',
 description: 'חלוקה לעמודים, פס התקדמות וניווט בין שלבים. התשובות מכל העמודים נשמרות יחד.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'לוגיקה מותנית בטפסים',
 description: 'שאלות שמופיעות רק למי שהן רלוונטיות לו, כדי שהטופס יהיה קצר יותר.',
 to: '/features/conditional-logic',
 },
 {
 label: 'העלאת קבצים בטפסים',
 description: 'איסוף מסמכים בטופס עצמו, מלייט. כדאי לכתוב בפתיח אילו קבצים יידרשו.',
 to: '/features/file-upload',
 },
 {
 label: 'חתימה דיגיטלית בטופס',
 description: 'שדה חתימה בסוף הטופס, אחרי שהלקוח קרא ומילא את הפרטים.',
 to: '/features/digital-signature',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'תבניות מוכנות לעסקים, לעמותות ולמוסדות חינוך.',
 to: { name: 'templates', state: { ref: 'features_save_and_resume_related' } },
 },
]

const faqItems = [
 {
 question: 'מה זה שמירת טיוטה בטופס?',
 answer: 'ב-Formy יש לזה שתי דרכים. כשהשמירה האוטומטית פועלת, התשובות שהמשיב מילא נשמרות בדפדפן שלו בזמן המילוי. אם הוא סוגר את הדף ופותח שוב את אותו קישור באותו דפדפן, התשובות מחכות לו, בלי חשבון, סיסמה או מייל. מבייסיק הוא יכול גם ללחוץ על "שמירה והמשך אחר כך" ולקבל במייל קישור שפותח את הטופס מכל מכשיר.',
 },
 {
 question: 'אפשר להמשיך ממכשיר אחר?',
 answer: 'כן, מבייסיק. בטופס מרובה שלבים או ארוך, המשיב לוחץ על "שמירה והמשך אחר כך" שמתחת לכפתורי הטופס, כותב כתובת מייל ומקבל קישור. הקישור פותח את הטופס בכל מכשיר ובכל דפדפן, עם מה שמילא ובעמוד שבו עצר. המייל נשלח כשהמשיב שומר, ו-Formy לא שולחת אחריו תזכורות. השמירה האוטומטית לבדה עובדת רק באותו מכשיר ובאותו דפדפן.',
 },
 {
 question: 'כמה זמן הטיוטה נשמרת?',
 answer: 'קישור ההמשך מהמייל (מבייסיק) עובד 30 יום מהשמירה האחרונה, וכל שמירה נוספת מאריכה אותו. כשהטופס נשלח, הקישור מפסיק לעבוד. כשהקישור פג או בוטל, הטיוטה נמחקת מהתגובות אחרי יום בלי שינוי, אלא אם הטופס אוסף תגובות חלקיות: אז היא נשארת, כמו כל תגובה חלקית. הטיוטה של השמירה האוטומטית נשארת בדפדפן עד שהטופס נשלח, אבל הדפדפן עצמו עלול למחוק אותה קודם, למשל כשמנקים את נתוני הגלישה או בגלישה בסתר. לכן היא מתאימה להמשך באותו יום או בימים הקרובים.',
 },
 {
 question: 'הטופס מחולק לעמודים. המשיב חוזר לאותו עמוד?',
 answer: 'מקישור ההמשך (מבייסיק) כן: הטופס נפתח בעמוד שבו עצר, עם התשובות מכל העמודים. אם בינתיים הוספתם, הסרתם או הזזתם שדות או עמודים, התשובות חוזרות והוא מתחיל מהעמוד הראשון. עם השמירה האוטומטית בלבד, הטופס נפתח מהעמוד הראשון, התשובות כבר במקומן, והמשיב לוחץ "הבא" עד העמוד שבו עצר.',
 },
 {
 question: 'מה נשמר בטיוטה, ומה לא?',
 answer: 'בטיוטה של "שמירה והמשך אחר כך" (מבייסיק) נשמר מה שהמשיב מילא, וגם קבצים שהעלה, שחוזרים איתה כשהוא פותח את הקישור. חתימה לא נשמרת בטיוטה: המשיב רואה על כך הודעה לפני השמירה וכשהטיוטה נפתחת, וחותם שוב לפני השליחה.',
 },
 {
 question: 'מתי "שמירה והמשך אחר כך" לא מופיעה?',
 answer: 'מבייסיק היא מופיעה בטופס מרובה שלבים, בטופס של עמוד אחד עם 10 שאלות ומעלה ובטופס של שאלה אחת בכל מסך עם 5 שאלות ומעלה, כבר מהשלב הראשון, וכדי לשמור צריך למלא לפחות שאלה אחת. היא לא מופיעה ברמת האיסוף "שאלון מוגן", בטופס שמוגדר ל"עדכון רשומה קיימת" ולצד תיעוד מוגן של החתימה. היא גם לא מופיעה בקישור לעריכת תגובה, בקישור אישי ממולא מראש ובהזמנה משליחה מרוכזת, שכבר מובילים לתגובה משלהם.',
 },
 {
 question: 'מה ההבדל בין שמירה אוטומטית לתגובות חלקיות?',
 answer: 'השמירה האוטומטית עוזרת למשיב: היא שומרת את התשובות אצלו, כדי שיוכל להמשיך. תגובות חלקיות (מבייסיק) עוזרות לכם: Formy שומרת את מה שמולא גם לפני השליחה ומציגה אותו בלשונית "תגובות", בסטטוס "בתהליך". טיוטה שמשיב שמר עם "שמירה והמשך אחר כך" (מבייסיק) מופיעה שם באותו סטטוס, גם כשאיסוף תגובות חלקיות כבוי. אפשר להפעיל את כולן יחד.',
 },
 {
 question: 'מתי נשמרת תגובה חלקית?',
 answer: 'בזמן המילוי: כשהמשיב עוצר להקליד לרגע, וגם כשהוא עוזב את הלשונית או עובר לחלון אחר. תגובות חלקיות זמינות מבייסיק, ומפעילים אותן בהגדרות הטופס.',
 },
 {
 question: 'איך המשיב מתקן תגובה שכבר שלח?',
 answer: 'מפעילים "תגובות ניתנות לעריכה" (מבייסיק). במסך התודה יופיע כפתור עריכה, ואפשר לצרף קישור לעריכה גם להתראת האימייל, אם היא נשלחת למשיב. הקישור פותח את אותה תגובה, והשינויים נשמרים בה. תגובה חתומה לא נפתחת לעריכה מהקישור, ולכן אין לה כפתור או קישור עריכה.',
 },
 {
 question: 'כדאי להשאיר את השמירה האוטומטית פועלת בכל טופס?',
 answer: 'ברוב הטפסים כן: היא לא מוסיפה שדות ולא משנה את הטופס. כבו אותה בטופס שממולא במחשב משותף, כמו עמדה בקבלה, כדי שתשובות שלא נשלחו לא יופיעו למי שבא אחריו. בחלק מהתבניות היא כבויה מראש, ואפשר להפעיל אותה בהגדרות.',
 },
 {
 question: 'ואיך זה מסתדר עם פרטיות?',
 answer: 'הטיוטה של השמירה האוטומטית נשארת בדפדפן של המשיב ונמחקת אחרי השליחה. טיוטה של "שמירה והמשך אחר כך" (מבייסיק) נשמרת ב-Formy ומופיעה אצלכם בתגובות עוד לפני שנשלחה, והמשיב רואה על כך הודעה לפני שהוא שומר. הכתובת שאליה נשלח הקישור נמחקת כשהטופס נשלח. תגובות חלקיות (מבייסיק) מגיעות אליכם גם אם המשיב לא שלח, ולכן כדאי לספר לו על כך. ברמת האיסוף "שאלון מוגן" שלושתן כבויות.',
 },
 {
 question: 'יש מסלול חינמי?',
 answer: 'כן. השמירה האוטומטית זמינה בכל המסלולים, כולל החינמי. "שמירה והמשך אחר כך", תגובות חלקיות ועריכת תגובות אחרי שליחה זמינות מבייסיק. הפירוט המלא בעמוד המחירים.',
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
 ogImageAlt: () => `${appName.value} — שמירת טיוטה והמשך מילוי טופס מאוחר בעברית`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'שמירה והמשך מילוי מאוחר', url: '/features/save-and-resume' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'sr-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'שמירת טיוטה והמשך מילוי טופס מאוחר בעברית',
 inLanguage: 'he-IL',
 datePublished: '2026-05-24',
 dateModified: lastUpdatedIso,
 author: authorJsonLd.value,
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
 { '@type': 'Thing', name: 'שמירת טיוטה בטופס' },
 { '@type': 'Thing', name: 'המשך מילוי טופס מאוחר' },
 { '@type': 'Thing', name: 'קישור להמשך מילוי במייל' },
 { '@type': 'Thing', name: 'נטישת טפסים מקוונים' },
 ],
 mentions: resumeTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: (() => {
 if (typeof template.to === 'string') {
 return seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to
 }
 const base = seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'
 return base
 })(),
 })),
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sr-software-jsonld',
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
 key: 'sr-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'שמירת טיוטה והמשך מילוי טופס מאוחר בעברית',
 name: `${appName.value} — שמירת טיוטה והמשך מילוי טופס מאוחר`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Online Form Builder',
 serviceOutput: [
 'שמירה אוטומטית של תשובות בדפדפן המשיב',
 'קישור במייל להמשך מילוי מכל מכשיר (מבייסיק)',
 'תגובות חלקיות (מבייסיק)',
 'עריכת תגובה אחרי שליחה (מבייסיק)',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות שמירת טיוטה והמשך',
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
 key: 'sr-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך להגדיר שמירת טיוטה והמשך מילוי טופס ב-${appName.value}`,
 description: 'חמישה צעדים בהגדרות הטופס: שמירה אוטומטית, ומבייסיק גם שמירה והמשך אחר כך, תגובות חלקיות ועריכת תגובות, ובדיקה.',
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
 key: 'sr-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות שמירת טיוטה והמשך מילוי טופס ב-Formy',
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
 key: 'sr-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#resume-templates`,
 name: 'תבניות טפסים מומלצות לשמירת טיוטה והמשך מאוחר',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: resumeTemplates.length,
 itemListElement: resumeTemplates.map((template, index) => {
 const url = (() => {
 if (typeof template.to === 'string') {
 return seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to
 }
 return seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'
 })()
 return {
 '@type': 'ListItem',
 position: index + 1,
 name: template.label,
 description: template.description,
 url,
 }
 }),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sr-faq-jsonld',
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
