<template>
 <div dir="rtl" class="ai-feature-page min-h-full bg-surface text-ink-800">
 <section
 class="relative isolate overflow-hidden border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-feature-hero-heading"
 >
 <picture class="contents">
 <CaptureSources :jpg="heroImage" sizes="100vw" />
 <img
 :src="publicAssetUrl(heroImage)"
 alt=""
 aria-hidden="true"
 width="1554"
 height="978"
 class="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-[0.18]"
 decoding="async"
 loading="eager"
 fetchpriority="high"
 >
 </picture>
 <div class="ai-hero-overlay absolute inset-0 -z-10" aria-hidden="true" />

 <div class="mx-auto max-w-4xl text-center">
 <div>
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center justify-center gap-2">
 <li><NuxtLink to="/" class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">בנאי טפסים AI</li>
 </ol>
 </nav>

 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · בנאי טפסים מבוסס AI בעברית
 </p>
 <h1
 id="ai-feature-hero-heading"
 class="mt-4 text-3xl font-bold tracking-tight text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 בנאי טפסים מבוסס AI בעברית: יצירת טופס חכם מתיאור קצר בתוך דקות
 </h1>
 <p class="mx-auto mt-6 max-w-3xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
        מתארים ל-Formy מה העסק צריך לאסוף &mdash; הרשמה, פנייה, הזמנה, סקר, טופס עובד או בקשת מסמכים &mdash; ומקבלים טופס חכם בעברית עם שדות, ולידציה, סדר הגיוני, ניסוח עסקי תקין. אחר כך עורכים כל פרט, מוסיפים חתימה דיגיטלית, PDF או אינטגרציה, ומפרסמים קישור מוכן ללקוחות.
 </p>
 <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
 <NuxtLink
 :to="primaryCta.to"
 class="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-6 py-3 text-base font-bold text-white t-fast hover:bg-brand-700 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 sm:w-auto"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-sparkles" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'templates', state: { ref: 'features_ai_form_builder_hero' } }"
 class="inline-flex min-h-12 w-full items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 sm:w-auto"
 >
 עיון בתבניות בעברית
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap justify-center gap-2" aria-label="יתרונות מרכזיים">
 <li
 v-for="proof in heroProof"
 :key="proof"
 class="rounded-full border border-ink-100 bg-white/90 px-3 py-1.5 text-xs font-medium text-ink-600 shadow-xs"
 >
 {{ proof }}
 </li>
 </ul>
 <OwnerReviewNote class="mx-auto mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
 <PageUpdatedNote :date="lastUpdatedIso" class="mx-auto mt-4 max-w-2xl text-sm leading-6 text-ink-500" />
 </div>
 </div>
 </section>

 <nav
 aria-label="ניווט פנים-עמוד"
 class="sticky top-[var(--site-navbar-height)] z-10 overflow-x-auto overscroll-x-contain border-b border-ink-100 bg-white/90 px-5 backdrop-blur sm:px-6 lg:px-10"
 >
 <ol class="mx-auto flex w-max min-w-full max-w-7xl flex-nowrap items-center gap-5 text-sm font-medium text-ink-600">
 <li v-for="item in sectionNav" :key="item.id">
 <a
 :href="`#${item.id}`"
 class="inline-flex min-h-11 items-center whitespace-nowrap rounded-sm hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >{{ item.label }}</a>
 </li>
 </ol>
 </nav>

 <section
 id="overview"
 class="scroll-mt-32 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה AI בתוך מערכת הטפסים</p>
 <h2 id="ai-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 לא עוד מסמך ריק: ה-AI בונה את השלד, Formy הופכת אותו לטופס עסקי שאפשר לפרסם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כלי AI כללי יכול לכתוב רשימת שאלות. Formy עושה את הצעד החשוב יותר: היא מתרגמת את הרשימה לטופס אמיתי עם סוגי שדות נכונים, חובה או רשות, ניסוח עברי, התאמה למובייל והמשך טיפול בתגובות. כך צוות מכירות, שירות, HR או תפעול יכול להתחיל מתיאור אחד ולא ממסך ריק.
 </p>
 </div>

 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="value in valueProps"
 :key="value.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', value.accentClass]" aria-hidden="true">
 <UIcon :name="value.icon" class="h-5 w-5" aria-hidden="true" />
 </div>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ value.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ value.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <section
 id="prompts"
 class="scroll-mt-32 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-prompts-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">דוגמאות לפרומפטים</p>
 <h2 id="ai-prompts-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כותבים בשפה טבעית, מקבלים טופס עם מבנה שמתאים לתהליך העסקי
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אין צורך לדעת איך קוראים לכל שדה או איך כותבים ולידציה. מספיק להסביר את המטרה, הקהל והפעולה הבאה, ו-Formy מציעה טופס שאפשר לדייק לפני הפרסום.
 </p>
 </div>

 <div class="mt-10 grid gap-5 lg:grid-cols-2">
 <article
 v-for="example in promptExamples"
 :key="example.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <p class="text-sm font-semibold text-brand-700">{{ example.title }}</p>
 <blockquote class="mt-3 rounded-lg border border-ink-100 bg-surface-muted p-4 text-sm leading-7 text-ink-700">
 “{{ example.prompt }}”
 </blockquote>
 <div class="mt-4 grid gap-3 sm:grid-cols-2">
 <div>
 <h3 class="text-sm font-bold text-ink-950">מה ה-AI מייצר</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ example.result }}</p>
 </div>
 <div>
 <h3 class="text-sm font-bold text-ink-950">מה מוסיפים אחרי זה</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ example.nextStep }}</p>
 </div>
 </div>
 </article>
 </div>
 </div>
 </section>

 <section
 id="from-document"
 class="scroll-mt-32 border-b border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-document-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="grid gap-10 lg:grid-cols-12 lg:items-center lg:gap-14">
 <div class="lg:col-span-6">
 <h2 id="ai-document-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">
 כבר יש לכם את הטופס על נייר? אפשר להתחיל ממנו
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לא תמיד צריך לתאר טופס מאפס. אם המסמך כבר קיים כדף מודפס, כסריקה, כקובץ PDF או כקובץ Word, אפשר להעלות אותו באותו מסך יצירה, בשורה &quot;יש לי טופס קיים&quot;. ה-AI קורא אותו, מזהה את השדות ובונה טיוטה של טופס מקוון בעברית, ומונחה לשמור על הנוסח, הסדר והאפשרויות של המסמך.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 גם כאן התוצאה היא טיוטה לעריכה, ובודקים אותה מול המקור. הקובץ נשלח לספק ה-AI לקריאה, ו-Formy שומרת אותו עד 30 יום לצורכי תמיכה ומוחקת אותו אחר כך.
 </p>
 <NuxtLink
 :to="{ path: '/features/paper-form-to-digital', state: { ref: 'features_ai_form_builder_document' } }"
 class="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 להמרת טופס נייר לדיגיטלי
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 </div>

 <div class="lg:col-span-6">
 <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-pop">
 <picture>
 <CaptureSources
 :jpg="heroImage"
 sizes="(min-width: 1360px) 612px, (min-width: 1024px) calc(50vw - 68px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(heroImage)"
 alt="טופס דיגיטלי בעברית שנבנה ב-Formy ומוצג במסך העריכה"
 width="1554"
 height="978"
 class="w-full object-cover"
 decoding="async"
 loading="lazy"
 >
 </picture>
 </figure>
 </div>
 </div>
 </div>
 </section>

 <section
 id="capabilities"
 class="scroll-mt-32 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות AI בטפסים</p>
 <h2 id="ai-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כל מה שצריך כדי לעבור מתיאור כללי לטופס שמוכן לעבודה עם לקוחות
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

 <section
 id="workflow"
 class="scroll-mt-32 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="grid gap-10 lg:grid-cols-12 lg:items-start lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="ai-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהרעיון הראשוני ועד טופס פעיל שמקבל תגובות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ה-AI מקצר את הבנייה הראשונית, אבל אתם נשארים בשליטה מלאה: אפשר לערוך שדות, לשנות ניסוחים, להוסיף תנאים, לבדוק תצוגת מובייל ולחבר את התגובות למערכות הארגון לפני הפרסום.
 </p>
 </div>

 <ol class="grid gap-5 sm:grid-cols-2 lg:col-span-7">
 <li
 v-for="(step, index) in workflowSteps"
 :key="step.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 {{ index + 1 }}
 </span>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
 </li>
 </ol>
 </div>
 </div>
 </section>

 <HowToVideoEmbed slug="create-form-with-ai" heading="צפו: יוצרים טופס עם AI ומשנים אותו בשיחה" />

 <section
 id="use-cases"
 class="scroll-mt-32 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="ai-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טפסים שעסק ישראלי צריך היום, בלי לחכות למאפיין או למפתח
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

 <section
 id="comparison"
 class="scroll-mt-32 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">AI מול בנייה ידנית</p>
 <h2 id="ai-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה משתנה כשמתחילים מטופס שה-AI כבר ניסח ובנה עבורכם
 </h2>
 </div>

 <div class="mt-10 space-y-3 md:hidden">
 <article
 v-for="row in comparisonRows"
 :key="`mobile-${row.stage}`"
 class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ row.stage }}</h3>
 <dl class="mt-4 space-y-4 text-sm">
 <div>
 <dt class="font-semibold text-ink-700">בנייה ידנית</dt>
 <dd class="mt-1 leading-6 text-ink-600">{{ row.manual }}</dd>
 </div>
 <div class="border-t border-ink-100 pt-4">
 <dt class="font-semibold text-brand-700">AI של Formy</dt>
 <dd class="mt-1 leading-6 text-ink-700">{{ row.ai }}</dd>
 </div>
 </dl>
 </article>
 </div>

 <div
 class="mt-10 hidden overflow-x-auto overscroll-x-contain rounded-lg border border-ink-100 bg-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 md:block"
 tabindex="0"
 role="region"
 aria-label="השוואה בין בנייה ידנית לבנייה בעזרת Formy AI"
 >
 <table class="w-full min-w-[720px] border-collapse text-start text-sm">
 <thead class="bg-ink-950 text-white">
 <tr>
 <th class="px-4 py-3 text-start font-bold">שלב</th>
 <th class="px-4 py-3 text-start font-bold">בנייה ידנית</th>
 <th class="px-4 py-3 text-start font-bold">AI של Formy</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.stage">
 <th class="bg-surface-muted px-4 py-4 text-start font-bold text-ink-950">{{ row.stage }}</th>
 <td class="px-4 py-4 leading-6 text-ink-600">{{ row.manual }}</td>
 <td class="px-4 py-4 leading-6 text-ink-700">{{ row.ai }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <section
 id="after-ai"
 class="scroll-mt-32 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-after-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">מה קורה אחרי היצירה</p>
 <h2 id="ai-after-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הטופס שנוצר הוא התחלה חכמה, לא קובץ סטטי שנשאר בצד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אחרי שה-AI בונה את הטופס, Formy ממשיכה לשרת את כל התהליך: עיצוב, פרסום, תגובות, חתימות, PDF ואינטגרציות, ומ-Basic גם אנליטיקה וצוותים. לכן הדף הזה לא מתחרה רק על “AI form builder”, אלא עונה גם לכוונה העסקית שמאחורי החיפוש: להפעיל טופס אמיתי מהר.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 אחרי שהטופס נוצר ממשיכים לשנות אותו בצ׳אט: ״עוזר AI״ בעורך מוסיף ומנסח שאלות, משנה עיצוב והגדרות ומעתיק שאלות ממסמך שמצרפים, ומכין סבב חתימות, פרסום או סגירה בכרטיס שמחכה לאישור שלכם.
 <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4">עוזר ה-AI לעריכת טופס קיים</NuxtLink>.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 גם אחרי הפרסום העוזר בעורך עובד בשבילכם: כותבים לו שם של לקוח והפרטים שלו, והוא מכין קישור אישי שהטופס נפתח בו כשהפרטים כבר בפנים, ויכול לנעול אותם.
 <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור אישי עם מילוי מראש</NuxtLink>.
 </p>
 </div>

 <div class="grid gap-4 sm:grid-cols-2 lg:col-span-7">
 <NuxtLink
 v-for="related in relatedLinks"
 :key="related.label"
 :to="related.to"
 class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-200 hover:bg-brand-50/40 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
 >
 <h3 class="text-base font-bold text-ink-950 group-hover:text-brand-700">{{ related.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ related.description }}</p>
 </NuxtLink>
 </div>
 </div>
 </section>

 <section
  id="local"
  class="scroll-mt-32 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
  aria-labelledby="ai-local-heading"
 >
  <div class="mx-auto max-w-5xl">
   <div class="max-w-3xl">
    <p class="text-sm font-semibold text-brand-700">מול הכלים הישראליים</p>
    <h2 id="ai-local-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
     מה קורה כשמחפשים בניית טופס עם AI בעברית
    </h2>
    <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
     יצירת טופס מתיאור כבר אינה נדירה. ההבדל בין הכלים הוא מה מקבלים אחרי הניסוח: עברית שלא נשמעת מתורגמת, שדות שמתאימים לשוק הישראלי, וטופס שאפשר מיד לחתום עליו ולהפיק ממנו PDF.
    </p>
   </div>
   <div class="mt-10 grid gap-6 md:grid-cols-2">
    <article
     v-for="camp in localLandscape"
     :key="camp.title"
     class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8"
    >
     <h3 class="text-xl font-bold text-ink-950">{{ camp.title }}</h3>
     <p class="mt-3 text-sm leading-7 text-ink-600">{{ camp.body }}</p>
     <ul class="mt-4 space-y-2">
      <li v-for="point in camp.points" :key="point" class="flex gap-2 text-sm leading-6 text-ink-700">
       <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
        <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
       </span>
       <span>{{ point }}</span>
      </li>
     </ul>
    </article>
   </div>
   <p class="mt-6 text-sm leading-7 text-ink-700">
    גם Formy מתחברת לעוזרי AI דרך MCP: מחברים את Claude, ‏ChatGPT, ‏Cursor או VS Code לחשבון, ושואלים אותם על הטפסים והתגובות שכבר יש לכם, בגבולות שאתם בוחרים. עם הרשאה העוזר גם יוצר טיוטות של טפסים ועורך אותן, אבל לא טופס שכבר פורסם; טופס מתיאור בונים כאן, בבנאי ה-AI.
    <NuxtLink to="/features/ai-assistants" class="font-semibold text-brand-700 underline underline-offset-4">איך מחברים את ChatGPT ו-Claude לטפסים</NuxtLink>.
   </p>
   <p class="mt-6 text-xs leading-6 text-ink-500">
    את הכלים הישראליים שבכרטיס בדקנו באתרי הספקים ב-<time :datetime="vendorsReadOn">17 באוקטובר 2026</time>. תיאורי מוצר משתנים מעת לעת — כדאי לאמת מול הספק לפני החלטה.
   </p>
  </div>
 </section>

 <section
 id="faq"
 class="scroll-mt-32 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ai-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ai-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על בנאי טפסים מבוסס AI בעברית
 </h2>
 </div>

 <div class="mt-8 space-y-3">
 <details
 v-for="(item, index) in faqItems"
 :key="item.question"
 class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
 :open="index === 0"
 >
 <summary class="flex min-h-11 cursor-pointer list-none items-start justify-between gap-4 rounded-sm text-base font-bold text-ink-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
 <span>{{ item.question }}</span>
 <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
 </summary>
 <p class="mt-3 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
 </details>
 </div>
 </div>
 </section>

 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ai-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ai-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 יש לכם רעיון לטופס? תנו ל-Formy לבנות את הגרסה הראשונה עכשיו
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 מתחילים מתיאור קצר בעברית, בודקים את התוצאה, מדייקים שדות וולידציה, ומפרסמים טופס מוכן למובייל בלי כרטיס אשראי.
 </p>
 </div>
 <div class="flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCtaFinal.to"
 class="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 sm:w-auto"
 >
 {{ primaryCtaFinal.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ name: 'pricing', state: { ref: 'features_ai_form_builder_final' } }"
 class="inline-flex min-h-12 w-full items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950 sm:w-auto"
 >
 צפייה במחירים
 </NuxtLink>
 </div>
 </div>
 </section>
 </div>
</template>

<script setup>
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'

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
const canonicalPath = '/features/ai-form-builder'
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${canonicalPath}` : canonicalPath))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/product/form-editor-he.jpg` : '/img/product/form-editor-he.jpg'))
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
// The editor capture behind the hero and in the "from a document" section.
const heroImage = '/img/product/form-editor-he.jpg'

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const freeAiAllowance = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month
const liteAiAllowance = FALLBACK_PLAN_MATRIX.tiers.lite.limits.ai_generations_per_month
const freePlanMonthlyPrice = FALLBACK_PLAN_MATRIX.tiers.free.price.monthly
const planCurrency = FALLBACK_PLAN_MATRIX.currency
const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_ai_form_builder' } }, label: 'יצירת טופס עם AI' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_ai_form_builder' } }, label: 'כניסה לבנאי הטפסים' }
 }
 return { to: { name: 'register', query: { ref: 'features_ai_form_builder' } }, label: 'פתיחת חשבון ליצירה עם AI' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_ai_form_builder_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_ai_form_builder_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-20'
// When the vendors' sites in the local-tools card were read (docs/seo/briefs/compare/_batch-2026-10-17-refresh.md).
const vendorsReadOn = '2026-10-17'
const seoTitle = computed(() => `יצירת טופס חכם עם AI — בונים טופס בעברית בדקות | ${appName.value}`)
const seoDescription = computed(() => `יצירת טופס חכם בעברית עם AI: מתארים את הצורך ומקבלים טופס מקוון עם שדות, ולידציה, עיצוב RTL ופרסום בלחיצה — בלי קוד ובלי להתחיל מתבנית ריקה.`)
const seoKeywords = 'בנאי טפסים AI, מחולל טפסים חכם, בנאי טפסים מבוסס בינה מלאכותית, יצירת טופס עם AI, טופס חכם בעברית, טפסים חכמים, AI form builder, מחולל טפסים בעברית, בניית טפסים בעברית, טופס מקוון בעברית, טפסים לעסקים בישראל, בניית טופס עם בינה מלאכותית, יצירת טופס אוטומטית, AI form builder עברית, טופס מתיאור בעברית, Formy AI'

const heroProof = [
 'טיוטה ראשונה בתוך דקות',
 `${freeAiAllowance} בקשות AI בחודש בחינם ב-Formy Cloud`,
 'שדות וולידציה אוטומטיים',
 'עריכה מלאה לפני פרסום',
 'חתימה, PDF ואינטגרציות אחרי היצירה',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'prompts', label: 'דוגמאות' },
 { id: 'from-document', label: 'מטופס נייר' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'video-create-form-with-ai', label: 'סרטון' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'local', label: 'מול הישראליים' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide:sparkles',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'מתיאור קצר לטופס אמיתי',
 description: 'כותבים מה צריך לאסוף, וה-AI מציע שדות, סדר, כותרות וניסוח שמתאים למטרה העסקית במקום להתחיל ממסך ריק.',
 },
 {
 icon: 'i-lucide:languages',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'עברית עסקית מההתחלה',
 description: 'התוצאה נבנית בעברית מלאה: כיוון נכון, ניסוח מקומי, שדות טלפון ותעודת זהות, הודעות ולידציה ותצוגה נוחה במובייל.',
 },
 {
 icon: 'i-lucide:sliders-horizontal',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'שליטה מלאה אחרי היצירה',
 description: 'הטופס שנוצר הוא בסיס לעריכה: אפשר לשנות כל שדה, להוסיף עמודים, לוגיקה מותנית וחתימה דיגיטלית, ומ-Lite גם העלאת קבצים.',
 },
 {
 icon: 'i-lucide:shield-check',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'ולידציה שמפחיתה טעויות',
 description: 'Formy מזהה שדות שדורשים אימות ומציע חובה, פורמט אימייל, מספר טלפון ישראלי, תאריך, בחירה ורב-ברירה לפי ההקשר.',
 },
 {
 icon: 'i-lucide:send',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'פרסום מידי בכל ערוץ',
 description: 'אחרי העריכה מקבלים קישור, קוד הטמעה, QR ותצוגת מובייל. אפשר לשתף את הקישור בוואטסאפ, להטמיע באתר או לחבר לקמפיין.',
 },
 {
 icon: 'i-lucide:workflow',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'אוטומציות אחרי כל תגובה',
 description: 'הטופס החכם לא נגמר בהגשה: שולחים מייל, יוצרים PDF, מוסיפים שורה ל-Google Sheets או שולחים Webhook ל-CRM.',
 },
]

const promptExamples = [
 {
 title: 'טופס לידים לעסק שירותים',
 prompt: 'בנה לי טופס פנייה בעברית ליועץ משכנתאות, עם פרטים אישיים, סכום משכנתא רצוי, אזור בארץ והסכמה לחזרה טלפונית.',
 result: 'שדות פרטי קשר, טלפון ישראלי, בחירה מאזורי שירות, סכום מספרי, מקור הגעה והסכמה לשמירת פרטים.',
 nextStep: 'מחברים מייל לצוות המכירות (מ-Lite), מוסיפים UTM ומטמיעים באתר או בדף נחיתה.',
 },
 {
 title: 'הרשמה לסדנה או קורס',
 prompt: 'צור טופס הרשמה לסדנת צילום בתל אביב, כולל בחירת מועד, רמת ניסיון ושאלות ציוד.',
 result: 'עמוד הרשמה עם בחירת תאריך, שאלות התאמה, פרטי חשבונית והודעת אישור בעברית.',
 nextStep: 'מוסיפים קישור לתשלום בהודעת התודה ושורה אוטומטית ל-Google Sheets, ומ-Lite גם מייל אישור ללקוח.',
 },
 {
 title: 'קליטת עובד חדש',
 prompt: 'אני צריך טופס קליטת עובד בעברית עם פרטים אישיים, תפקיד, העלאת תעודת זהות, פרטי בנק וחתימה בסוף.',
 result: 'טופס רב-שלבי עם העלאת קבצים (מ-Lite), שדות חובה, פרטי חשבון בנק ושדה חתימה דיגיטלית.',
 nextStep: 'מייצאים PDF לתיק העובד ומחברים Webhook למערכת HR או לתיבת המייל של מנהלת המשרד (מ-Lite).',
 },
 {
 title: 'סקר שביעות רצון',
 prompt: 'בנה סקר NPS קצר ללקוחות אחרי התקנה, עם דירוג, שאלה פתוחה, אישור ליצירת קשר והפרדה לפי סניף.',
 result: 'סקר קצר עם דירוג, שדות פתוחים, בחירת סניף ולוגיקה שמבקשת פרטים רק כשצריך חזרה ללקוח.',
 nextStep: 'מוסיפים תגיות וייצוא של התגובות לניתוח, ומ-Basic גם התראת Slack על ציון נמוך.',
 },
]

const capabilities = [
 {
 title: 'זיהוי סוגי שדות לפי ההקשר',
 description: 'ה-AI לא רק כותב שאלות, אלא מציע את סוג השדה הנכון כדי שהמידע ייכנס נקי ומסודר.',
 bullets: ['אימייל, טלפון, תאריך, מספר, רשימה, רב-ברירה וטקסט פתוח', 'שדות ישראליים כמו טלפון ותעודת זהות כשזה מתאים', 'חלוקה לעמודים בטפסים ארוכים כדי לשפר השלמה'],
 },
 {
 title: 'ולידציה ושדות חובה כברירת מחדל חכמה',
 description: 'Formy מזהה אילו פרטים קריטיים לתהליך ומציע חובה או ולידציה לפני שהלקוח שולח.',
 bullets: ['פרטי קשר חובה בטפסי לידים', 'פורמט אימייל וטלפון תקין', 'מניעת תשובות חסרות בטפסים תפעוליים'],
 },
 {
 title: 'ניסוח עברי שמתאים לקהל',
 description: 'אפשר לבקש ניסוח רשמי, שירותי, קצר או ידידותי, ולהתאים את הטון לקהל ישראלי.',
 bullets: ['כותרות, תיאורי שדות והודעות עזרה בעברית', 'שפה עסקית ברורה בלי תרגום מכונה', 'יכולת לערוך ידנית כל מילה לפני פרסום'],
 },
 {
 title: 'המשך עריכה בבונה הוויזואלי',
 description: 'אחרי היצירה עוברים לעורך Formy המלא: גרירה, שינוי סדר, הוספת עיצוב, לוגו וצבעים.',
 bullets: ['תצוגה מקדימה במובייל ובדסקטופ', 'הוספת לוגיקה מותנית ועמודי תודה', 'לוגו וצבעים של העסק, ומ-Lite גם הסרת המיתוג של Formy'],
 },
 {
 title: 'שדרוג לטופס עסקי מלא',
 description: 'הטופס שנוצר יכול לכלול יכולות שמערכות AI כלליות לא מפעילות עבורכם בפועל.',
 bullets: ['חתימה דיגיטלית ו-PDF בעברית', 'מ-Lite: העלאת קבצים ותמונות מהמובייל', 'התראה במייל ושורה ב-Google Sheets על כל הגשה'],
 },
 {
 title: 'חיבור לתפעול ולמדידה',
 description: 'כל תגובה יכולה להמשיך אוטומטית למערכות העבודה שלכם, בלי העתקה ידנית.',
 bullets: ['אימייל לעסק, ומ-Lite גם ללקוח', 'Google Sheets, Webhook ו-Make, ומ-Basic גם Slack', 'מ-Basic: צפיות, תגובות ואחוז השלמה לכל טופס'],
 },
]

const workflowSteps = [
 {
 title: 'מתארים את הטופס בעברית',
 description: 'כותבים משפט או פסקה: למי הטופס מיועד, איזה מידע צריך לאסוף ומה אמור לקרות אחרי ההגשה.',
 },
 {
 title: 'מקבלים מבנה שדות ראשוני',
 description: 'Formy יוצרת טופס עם כותרות, שאלות, סוגי שדות, ולידציה וסדר שמתאים לתהליך.',
 },
 {
 title: 'מדייקים בעורך הוויזואלי',
 description: 'משנים ניסוח, מוסיפים לוגיקה, חתימה, עיצוב ומסך תודה, ומ-Lite גם העלאת קבצים.',
 },
 {
 title: 'מפרסמים ומחברים אוטומציות',
 description: 'שולחים קישור, מטמיעים באתר או מדפיסים QR, ומחברים התראות, PDF, Sheets או CRM.',
 },
]

const useCases = [
 { label: 'טפסי לידים ומכירות', description: 'פנייה מהאתר, בקשת הצעת מחיר, תיאום שיחה, סינון ראשוני ושיוך למקור קמפיין.' },
 { label: 'הרשמה לאירועים וקורסים', description: 'בחירת מועד, שאלות התאמה, אישור הגעה ורשימת משתתפים מסודרת.' },
 { label: 'קליטת עובדים ו-HR', description: 'פרטי קשר ותפקיד, הסכם עבודה ואישור נהלים, כל אחד כטופס נפרד, עם חתימה רק במסמך שצריך אותה.' },
 { label: 'שירות לקוחות ופניות', description: 'בקשת תמיכה, תלונה, החזר כספי וניתוב לפי סוג הפנייה, ומ-Lite גם העלאת מסמכים.' },
 { label: 'סקרים ומשוב לקוחות', description: 'NPS, שביעות רצון, משוב אחרי שירות, סקר עובדים או שאלון קצר למועדון לקוחות.' },
 { label: 'הזמנות ותפעול שטח', description: 'הזמנת עבודה, בקשת שירות, דיווח תקלה ותיעוד מיקום או סניף, ומ-Lite גם צילום מהשטח.' },
 { label: 'קליניקות ונותני שירות', description: 'שאלון מקדים, הצהרת בריאות, הסכמה לטיפול ושאלון המשך, ומ-Lite גם העלאת מסמכים.' },
 { label: 'עמותות ומוסדות חינוך', description: 'הרשמה לפעילות, אישור הורים, בקשת מלגה, תרומה, טפסי התנדבות ושאלוני מעקב.' },
 { label: 'טפסים פנימיים לצוות', description: 'בקשת רכש, החזר הוצאות, דיווח שעות, בקשת חופשה וטפסי אישור מנהל.' },
]

const comparisonRows = [
 {
 stage: 'אפיון השאלות',
 manual: 'מנסים לזכור אילו פרטים צריך, כותבים מסמך, מעתיקים לעורך ומגלים שחסרים שדות.',
 ai: 'מתארים את המטרה וה-AI מציע רשימת שדות מלאה, כולל שאלות המשך נפוצות לאותו תרחיש.',
 },
 {
 stage: 'סוגי שדות וולידציה',
 manual: 'מגדירים ידנית כל שדה, חובה, פורמט אימייל, בחירה מרובה ותנאים.',
 ai: 'Formy מציעה סוג שדה וולידציה לפי ההקשר, ואז אתם מאשרים או משנים בעורך.',
 },
 {
 stage: 'עברית וחוויית מובייל',
 manual: 'בודקים כיוון טקסט, סדר כפתורים, ניסוחים ומרווחים אחרי שהטופס כבר בנוי.',
 ai: 'הטופס נוצר בעברית מלאה, עם ניסוח מקומי ותצוגה שמתאימה למילוי מהטלפון.',
 },
 {
 stage: 'פרסום והמשך טיפול',
 manual: 'צריך לזכור לחבר מיילים, Sheets, CRM, PDF או חתימה אחרי בניית השדות.',
 ai: 'מתחילים מבסיס מוכן ומוסיפים מיד את שכבת התפעול: חתימה, PDF, התראות ואוטומציות.',
 },
]

const localLandscape = [
 {
  title: 'הכלים הישראליים לחתימה וטפסים',
  body: 'חלק מהכלים הישראליים כבר משלבים AI. למשל, SimpleSign מציעה זיהוי AI של מקומות החתימה במסמך, ו-Frondy מציגה עוזר AI שמבצע פעולות לפי בקשה בשפה טבעית, וחיבור MCP שמאפשר ל-ChatGPT או ל-Claude לעבוד מולה. מנגד, בעמודי הבית והמחירון של easy2sign ו-PowerDoc לא מצאנו יצירת טופס מתיאור, ו-Tofsy מציינת באפליקציה שלה "בקרוב גם AI לבניה". הרשימה הזו חלקית, ואין להסיק ממנה ש-Formy היא היחידה שבונה טופס מתיאור.',
  points: [
   '"AI" מתאר יכולות שונות מאוד: בניית טופס שלם, מיקום שדות חתימה על מסמך קיים, או עוזר שמבצע פעולות',
   'כדאי לנסות את אותו תיאור בכמה כלים ולבדוק את הטופס שמתקבל, לא את שם התכונה',
   'בדקו גם מה קורה אחרי הניסוח: חתימה, PDF, סבב חותמים ושמירת התשובות',
  ],
 },
 {
  title: 'הכלים הגלובליים',
  body: 'בוני טפסים בינלאומיים מציעים גם הם יצירת טופס מתיאור. בעברית כדאי לבדוק בכל אחד מהם שלושה דברים:',
  points: [
   'אם הניסוח נשמע מתורגם, וכמה שכתוב הוא דורש',
   'אם RTL הוא ברירת המחדל של התוצאה או הגדרה שמפעילים',
   'אם שדות כמו ת"ז, טלפון ישראלי או ח"פ מוצעים מעצמם',
  ],
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'מפת היכולות של מערכת הטפסים הדיגיטליים בעברית: בנייה, חתימה, PDF ואוטומציות, ומ-Basic גם צוותים.',
 to: { name: 'features' },
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'אם אתם יודעים מה צריך לבנות, אפשר להתחיל גם מתבנית מוכנה ולשנות אותה בעורך.',
 to: { name: 'templates', state: { ref: 'features_ai_form_builder_related' } },
 },
 {
 label: 'חתימה דיגיטלית בתוך הטופס',
 description: 'הוסיפו שדה חתימה לטופס שנוצר עם AI וקבלו PDF חתום עם תיעוד מלא.',
 to: '/features/digital-signature',
 },
 {
 label: 'מאגר תבניות טפסים בעברית',
 description: 'מעדיפים להתחיל מבסיס מוכן? עשרות תבניות טפסים בעברית עם RTL מובנה, מוכנות לעריכה.',
 to: '/features/form-templates',
 },
 {
 label: 'טפסים מרובי עמודים (רב-שלביים)',
 description: 'ה-AI בנה טופס ארוך? פצלו אותו לעמודים קצרים, עם פס התקדמות ושמירה אוטומטית של התשובות.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'בניית חידונים וסקרים',
 description: 'אחרי שה-AI בנה את הטופס, אפשר להפוך אותו לחידון או סקר עם ניקוד אוטומטי ותוצאה מותאמת.',
 to: '/features/quiz-builder',
 },
 {
 label: 'פתרון: טפסים דיגיטליים לעסק',
 description: 'איך טפסים מקוונים מחליפים Word, PDF ומיילים חוזרים בתהליך אחד מסודר.',
 to: '/solutions/digital-forms',
 },
 {
 label: 'סטודיו מסמכים לטפסים להדפסה',
 description: 'צריכים טופס להדפסה בתבנית הקבועה של הארגון, או לעדכן מאות טפסי PDF ו-Word קיימים? פיילוט לארגונים, בתיאום מראש.',
 to: '/features/document-studio',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'חיבור תגובות ל-Google Sheets, Slack (מ-Basic), Webhooks ו-Make; CRM דורש מיפוי במערכת מתווכת.',
 to: { name: 'integrations' },
 },
 {
 label: 'חיבור ChatGPT ו-Claude לטפסים',
 description: 'שואלים עוזר AI חיצוני על הטפסים והתגובות שכבר יש לכם, רק בגבולות שאתם מאשרים.',
 to: '/features/ai-assistants',
 },
 {
 label: 'עוזר AI לעריכת טופס קיים',
 description: 'משנים טופס שכבר קיים בצ׳אט בעורך, ומאשרים בכרטיס פרסום, סגירה, סבב חתימות וחיבורים.',
 to: '/features/ai-form-assistant',
 },
 {
 label: 'מחירים ומסלולים',
 description: 'התחלה בחינם ומסלולים מתקדמים לעסקים עם חיוב בשקלים.',
 to: { name: 'pricing', state: { ref: 'features_ai_form_builder_related' } },
 },
]

const faqItems = [
 {
 question: 'מה זה טופס חכם ואיך יוצרים אותו?',
 answer: 'טופס חכם הוא טופס שמתאים את עצמו לממלא: מציג ומסתיר שדות לפי תשובות, מוודא שהנתונים תקינים ומזין את ההמשך אוטומטית. ב-Formy יצירת טופס חכם מתחילה מתיאור קצר בעברית: ה-AI בונה את השדות והולידציה, ואתם מוסיפים לוגיקה מותנית, חתימה, קישור לתשלום חיצוני ואוטומציות — הכל בלי לכתוב שורת קוד.',
 },
 {
 question: 'מה זה בנאי טפסים מבוסס AI?',
 answer: 'בנאי טפסים מבוסס AI הוא כלי שמקבל תיאור קצר של הטופס הרצוי ומייצר טופס ראשוני עם שדות, כותרות, אפשרויות תשובה, ולידציה וסדר הגיוני. ב-Formy התוצאה אינה רק טקסט: מתקבל טופס אמיתי שאפשר לערוך, לעצב, לפרסם ולחבר לאוטומציות.',
 },
 {
 question: 'האם אפשר ליצור טפסים בעברית מלאה?',
 answer: 'כן. ב-Formy כיוון הטופס, יישור השדות, סדר הכפתורים והודעות העזרה והשגיאה מותאמים לעברית. אפשר ליצור טופס בעברית, לערוך את הניסוחים ולפרסם חוויית מילוי נוחה במובייל ובדסקטופ.',
 },
 {
 question: 'איזה תיאור צריך לכתוב כדי שה-AI יבנה טופס טוב?',
 answer: 'התיאור הטוב ביותר כולל את סוג העסק, מטרת הטופס, מי ימלא אותו, אילו פרטים חובה לאסוף ומה הפעולה הבאה אחרי ההגשה. לדוגמה: “בנה טופס הרשמה לסדנת צילום, עם בחירת מועד, פרטי קשר, רמת ניסיון וקישור לתשלום מקדמה אחרי השליחה”.',
 },
 {
 question: 'האם אפשר לערוך את הטופס אחרי שה-AI יוצר אותו?',
 answer: 'כן. הטופס שנוצר הוא נקודת פתיחה. אפשר לשנות כל שאלה, להוסיף או למחוק שדות, לסדר עמודים, להוסיף לוגיקה מותנית, חתימה דיגיטלית, עיצוב ומסך תודה, ומ-Lite גם העלאת קבצים, לפני הפרסום, ידנית בעורך או בבקשה בצ׳אט לעוזר ה-AI שבעורך.',
 },
 {
 question: 'ה-AI יודע לבחור סוגי שדות וולידציה?',
 answer: 'Formy מציעה סוגי שדות לפי ההקשר: אימייל, טלפון, מספר, תאריך, בחירה יחידה, בחירה מרובה, טקסט פתוח ועוד. היא יכולה להציע שדות חובה וולידציה בסיסית, ואתם יכולים לשנות הכל בעורך לפני שהטופס עולה לאוויר.',
 },
 {
 question: 'אפשר להוסיף חתימה דיגיטלית או PDF לטופס שנוצר עם AI?',
 answer: 'כן. אחרי יצירת הטופס אפשר להוסיף שדה חתימה דיגיטלית, להפיק PDF בעברית לכל הגשה, לשלוח אותו במייל לעסק, ומ-Lite גם ללקוח, ולשמור את התגובה בהטפסים שלי של Formy.',
 },
 {
 question: 'איך Formy AI שונה מכתיבת שאלות ב-ChatGPT?',
 answer: 'ChatGPT יכול לעזור לנסח שאלות, אבל הוא לא מפרסם טופס, לא מנהל תגובות, לא מוסיף ולידציה בפועל, לא מפיק PDF לכל הגשה ולא מחבר את ההגשה ל-Google Sheets או ל-CRM. Formy AI יוצר טופס בתוך מערכת הטפסים עצמה, כך שאפשר לעבוד איתו מיד.',
 },
 {
 question: 'האם צריך לדעת לתכנת כדי להשתמש בבנאי הטפסים?',
 answer: 'לא. כותבים תיאור בעברית, בודקים את הטופס שנוצר ועורכים אותו בעורך ויזואלי. אין צורך בקוד, ב-HTML או בהגדרות טכניות כדי לפרסם קישור או להטמיע את הטופס באתר.',
 },
 {
 question: 'אפשר להתחיל בחינם?',
 answer: `ב-Formy Cloud אפשר לפתוח חשבון ולקבל ${freeAiAllowance} בקשות AI בחודש ללא תשלום. המכסה משותפת ליצירת טפסים ולעריכות בעזרת AI, ולא למספר טפסים מוגמרים. עריכה ידנית אינה משתמשת במכסה. לייט מגדיל את המכסה ל-${liteAiAllowance}. לפירוט היכולות וזמינותן בכל מסלול, בדקו את עמוד המחירים. בהתקנה עצמית השימוש ב-AI תלוי בהגדרות ובספק שהמפעיל בחר.`,
 },
]

const featureListForSchema = computed(() => capabilities.flatMap((capability) => [
 capability.title,
 ...capability.bullets,
]))

useOpnSeoMeta({
 title: seoTitle,
 description: seoDescription,
 keywords: seoKeywords,
 canonical: canonicalUrl,
 ogTitle: seoTitle,
 ogDescription: seoDescription,
 ogType: 'website',
 ogLocale: 'he_IL',
 ogSiteName: () => appName.value,
 ogUrl: canonicalUrl,
 ogImage,
 ogImageWidth: 1554,
 ogImageHeight: 978,
 ogImageAlt: () => `${appName.value} — בנאי טפסים מבוסס AI בעברית`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'בנאי טפסים AI', url: canonicalPath },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ai-feature-webpage-jsonld',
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
 width: 1554,
 height: 978,
 },
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ai-feature-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: `${appName.value} AI Form Builder`,
 alternateName: `${appName.value} בנאי טפסים AI בעברית`,
 applicationCategory: 'BusinessApplication',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: featureListForSchema.value,
 screenshot: absoluteAsset(heroImage),
 offers: {
 '@type': 'Offer',
 price: String(freePlanMonthlyPrice),
 priceCurrency: planCurrency,
 availability: 'https://schema.org/InStock',
 url: canonicalUrl.value,
 },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ai-feature-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'בנאי טפסים מבוסס AI בעברית',
 name: `${appName.value} — מחולל טפסים חכם בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות, מוסדות חינוך וצוותי תפעול בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'AI Form Builder',
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות בנאי טפסים AI',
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
 price: String(freePlanMonthlyPrice),
 priceCurrency: planCurrency,
 availability: 'https://schema.org/InStock',
 url: canonicalUrl.value,
 },
 termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ai-feature-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך ליצור טופס מקוון בעברית עם AI ב-${appName.value}`,
 description: 'תהליך 4 שלבים ליצירת טופס בעברית בעזרת AI: מתארים את הצורך, מקבלים שדות, עורכים בעורך הוויזואלי ומפרסמים עם אוטומציות.',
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
 key: 'ai-feature-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות בנאי טפסים מבוסס AI ב-Formy',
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
 key: 'ai-feature-faq-jsonld',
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
.ai-hero-overlay {
 background:
 linear-gradient(90deg, rgba(255, 255, 255, 0.58) 0%, rgba(255, 255, 255, 0.86) 46%, #fff 100%),
 linear-gradient(180deg, rgba(255, 255, 255, 0.2) 0%, #fff 100%);
}

.ai-feature-page summary::-webkit-details-marker {
 display: none;
}

.ai-feature-page :where(h1, h2, h3) {
 text-wrap: balance;
}

.ai-feature-page :where(p, li) {
 text-wrap: pretty;
}

@media (prefers-reduced-motion: reduce) {
 .ai-feature-page * {
  scroll-behavior: auto !important;
 }
}

@media (max-width: 767px) {
 .ai-hero-overlay {
 background:
 linear-gradient(180deg, rgba(255, 255, 255, 0.96) 0%, rgba(255, 255, 255, 0.92) 54%, #fff 100%);
 }
}
</style>