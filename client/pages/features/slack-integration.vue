<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">אינטגרציית Slack</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · התראות Slack בעברית
 </p>
 <h1
 id="sl-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 התראות Slack בעברית לכל הגשת טופס דרך Incoming Webhook
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 כל הגשת טופס Formy יכולה להפעיל הודעת Slack בעברית דרך <span class="font-semibold">Incoming Webhook שאתם יוצרים ב-Slack</span>. בוחרים Webhook URL, מחליטים אם לכלול נתוני הגשה וקישורים, ובודקים שהערוץ וההרשאות מתאימים לפני שמסתמכים על ההתראה. החיבור ל-Slack זמין מ-Basic ומעלה.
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
 to="/integrations/how-to-enable-slack-notifications-on-your-form"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 מדריך הפעלה צעד אחר צעד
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
 aria-labelledby="sl-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Slack מטפסי Formy</p>
 <h2 id="sl-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מייל נקבר בתיבת הדואר. ב-Slack הפנייה מגיעה לערוץ של הצוות &mdash; ובעברית
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשצוות עובד ב-Slack, התראת טופס בערוץ הנכון יכולה לקצר טיפול בפניות. Formy שולחת את ההודעה לערוץ דרך Incoming Webhook ששמרתם בחיבור.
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

 <!-- Setup -->
 <section
 id="setup"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-setup-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">הפעלה ב-3 דקות</p>
 <h2 id="sl-setup-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איך מחברים את הטופס ל-Slack &mdash; בלי קוד ובלי מתכנת
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ההגדרה מבוססת על Incoming Webhooks של Slack. את ה-Webhook יוצרים ומאשרים ב-Slack, ואז מדביקים את ה-URL במסך האינטגרציות של Formy. אין צורך ב-Bot Token בתוך Formy, אבל חשוב לבדוק את הרשאות הערוץ וסביבת העבודה ב-Slack.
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
 <p class="mt-6 text-sm text-ink-600">
 מדריך מלא עם צילומי מסך: <NuxtLink to="/integrations/how-to-enable-slack-notifications-on-your-form" class="font-semibold text-brand-700 hover:text-brand-800">איך מפעילים התראות Slack לטפסי Formy</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Message anatomy -->
 <section
 id="message"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-message-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">אנטומיית ההודעה</p>
 <h2 id="sl-message-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הודעת Slack שנראית כאילו צוות התפעול שלכם כתב אותה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 הודעת Slack כוללת את הטקסט שאתם כותבים עם אזכורי שדות. אפשר להוסיף את נתוני ההגשה, שדות מוסתרים, ספירת צפיות והגשות וקישורים לפתיחת הטופס, לעריכת הטופס בדשבורד ולעריכת ההגשה כשהאפשרות הזו פעילה.
 </p>
 <ul class="mt-6 space-y-3 text-sm text-ink-700">
 <li
 v-for="bullet in messageBullets"
 :key="bullet"
 class="flex items-start gap-2"
 >
 <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ bullet }}</span>
 </li>
 </ul>
 </div>
 <div class="lg:col-span-7">
 <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
 <figcaption class="flex items-center gap-2 border-b border-ink-100 bg-ink-50/70 px-4 py-2 text-xs font-mono text-ink-600">
 <span class="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
 #leads-website · התראת Formy
 </figcaption>
 <div class="space-y-3 p-5 text-sm leading-7 text-ink-800" dir="rtl">
 <div class="flex items-center gap-2 text-ink-500">
 <span class="font-mono text-xs">היום ב-09:42</span>
 <span class="font-semibold text-ink-800">Formy</span>
 <span class="rounded-sm bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold text-brand-700">APP</span>
 </div>
 <p class="flex items-center gap-1.5 text-base font-bold text-ink-950">
   <LandingIcon
     name="mail"
     class="h-4 w-4 shrink-0"
   />
   <span>הגשה חדשה: טופס יצירת קשר &mdash; דף הבית</span>
 </p>
 <dl class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
 <div><dt class="font-semibold text-ink-700">שם מלא</dt><dd class="text-ink-800">דניאל כהן</dd></div>
 <div><dt class="font-semibold text-ink-700">טלפון</dt><dd class="text-ink-800">050-1234567</dd></div>
 <div><dt class="font-semibold text-ink-700">אימייל</dt><dd class="text-ink-800">daniel@example.co.il</dd></div>
 <div><dt class="font-semibold text-ink-700">מקור</dt><dd class="text-ink-800">google / cpc · קמפיין אביב</dd></div>
 <div class="sm:col-span-2"><dt class="font-semibold text-ink-700">הודעה</dt><dd class="text-ink-800">מעוניין בהצעת מחיר לטופס הרשמה למוסד חינוכי, 3 כיתות.</dd></div>
 </dl>
 <p class="text-sm text-ink-600"><span class="font-semibold text-brand-700">מקור: קמפיין אביב</span> · <span class="font-semibold text-brand-700">לטיפול צוות המכירות</span></p>
 <div class="flex flex-wrap gap-2 pt-1">
 <span class="rounded-md bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700">צפייה בפנייה</span>
 <span class="rounded-md border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700">פתיחה בדשבורד</span>
 </div>
 </div>
 </figure>
 </div>
 </div>
 </section>

 <!-- Routing -->
 <section
 id="routing"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-routing-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">ניתוב לערוצים</p>
 <h2 id="sl-routing-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 Webhook לכל ערוץ או תרחיש, עם תנאים שצריך לבדוק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אפשר להגדיר יותר מאינטגרציית Slack אחת, וכל אחת מקבלת Webhook URL משלה ותנאי הפעלה משלה. כך אפשר לפצל הודעות לפי טופס או לפי תנאי, כל עוד בדקתם שהאינטגרציות אינן יוצרות כפילויות.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">סוג טופס</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">ערוץ Slack מומלץ</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">הערה פנימית</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">לוגיקה מותנית</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in routingRows" :key="row.formType">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.formType }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.channel }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.note }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.condition }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="sl-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 צוותים בישראל שכבר עובדים על Slack + Formy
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

 <!-- Best practices -->
 <section
 id="best-practices"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-best-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">המלצות תפעוליות</p>
 <h2 id="sl-best-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שמונה כללי אצבע שמייצרים אופרציה אמיתית סביב התראות Slack
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2">
 <li
 v-for="tip in bestPractices"
 :key="tip.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ tip.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ tip.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="sl-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה בודקים בחיבור טופס ל-Slack
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם אתם מחברים Slack דרך מערכת מתווכת, בדקו איפה המיפוי, ההרשאות והכשלים מנוהלים. ב-Formy החיבור ל-Slack הוא כרטיס Basic+ ששולח ל-Incoming Webhook.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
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

 <!-- Security -->
 <section
 id="security"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="sl-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="sl-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 התראות שצוות הצוות שלכם רואה &mdash; ושלא חושפות נתוני לקוח לאינטרנט
 </h2>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="item in securityPoints"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="sl-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="sl-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="sl-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="sl-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חיבור Slack לטפסי Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="sl-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="sl-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 רוצים לבדוק התראת Slack לטופס בעברית?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר לבנות טופס בחינם. להפעלת אינטגרציית Slack נדרש Basic ומעלה: מגדירים Webhook של Slack, בוחרים את הערוץ ובודקים קבלת הודעת ניסיון.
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
 :to="{ name: 'pricing', state: { ref: 'features_slack_integration_final' } }"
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/slack-integration` : '/features/slack-integration'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/slack-integration']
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
 return { to: { name: 'forms-create', query: { ref: 'features_slack_integration' } }, label: 'יצירת טופס עם התראות Slack' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_slack_integration' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_slack_integration' } }, label: 'יצירת טופס בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_slack_integration_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_slack_integration_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-20'

const seoTitle = computed(() => `התראות Slack בעברית לטפסים (מ-Basic): הודעה בכל הגשה | ${appName.value}`)
const seoDescription = computed(() => `התראות Slack בעברית לכל הגשת טופס מ-Basic ומעלה: חיבור Incoming Webhook, נתוני הגשה וקישורים לפי ההגדרות שבחרתם.`)
const seoKeywords = 'אינטגרציית Slack, התראות Slack לטופס, חיבור Slack לטפסים, Slack webhook, Slack form notifications, התראת ליד בסלאק, Formy Slack, ניתוב טפסים לסלאק, התראת פנייה לערוץ, הודעת Slack בעברית, Slack integration hebrew, סלאק לטופס יצירת קשר, התראה ב-Slack על ליד חדש, Incoming Webhook Slack'

const heroProof = [
 'חיבור דרך Incoming Webhook',
 'ערוץ לכל טופס',
 'תוכן הודעה עם נתוני הגשה',
 'תנאי הפעלה לפי תשובות',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'setup', label: 'הפעלה' },
 { id: 'message', label: 'אנטומיית הודעה' },
 { id: 'routing', label: 'ניתוב לערוצים' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'best-practices', label: 'המלצות' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'security', label: 'אבטחה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-zap',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'שליחה ל-Incoming Webhook',
 description: 'Formy מבצעת קריאת HTTP ל-Webhook שהדבקתם ושומרת אירוע הצלחה או כשל.',
 },
 {
 icon: 'i-lucide-route',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'ערוץ לכל טופס',
 description: '#leads-website, #support, #sales-il, #ops-orders — כל טופס מנתב את ההגשות לערוץ המתאים, בלי שיחות צוות שמתעבים.',
 },
 {
 icon: 'i-lucide-at-sign',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'תוכן הודעה וקישורים',
 description: 'אפשר להגדיר את תוכן ההודעה ולבחור אם לכלול נתוני הגשה, שדות מוסתרים וקישורים לטופס או להגשה.',
 },
 {
 icon: 'i-lucide-git-branch',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'לוגיקה מותנית',
 description: 'אפשר להצמיד תנאי הפעלה לאינטגרציה, או להגדיר כמה אינטגרציות עם Webhook URL שונה לכל ערוץ.',
 },
 {
 icon: 'i-lucide-eye-off',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'שדות נסתרים',
 description: 'כדי להשאיר מידע רגיש מחוץ ל-Slack, מכבים את נתוני ההגשה ומכניסים לטקסט ההודעה רק את השדות שרוצים לשלוח באמצעות אזכורים.',
 },
]

const workflowSteps = [
 {
 title: 'יוצרים Slack App ו-Webhook',
 description: 'נכנסים ל-api.slack.com/apps, יוצרים אפליקציה (Formy), מוסיפים Incoming Webhooks, בוחרים ערוץ ומעתיקים את ה-URL.',
 },
 {
 title: 'פותחים את הטופס ב-Formy',
 description: 'בעורך הטופס לוחצים על Integrations ואז על Slack, ומדביקים את ה-Webhook URL שקיבלתם.',
 },
 {
 title: 'מתאימים את ההודעה',
 description: 'בוחרים אם לכלול את נתוני ההגשה, שדות מוסתרים וקישורים, ומגדירים תנאים אופציונליים לפי ערכי השדות.',
 },
 {
 title: 'שולחים הגשת בדיקה',
 description: 'לוחצים "שליחת בדיקה" כדי לראות שההודעה הגיעה לערוץ — ומפעילים את הטופס לקהל. סיימנו.',
 },
]

const messageBullets = [
 'טקסט הודעה מותאם עם אזכורי שדות מתוך הטופס',
 'אפשרות לצרף את כל נתוני ההגשה, או לכבות אותם ולכתוב רק שדות נבחרים בטקסט',
 'בחירה אם לכלול שדות מוסתרים',
 'אפשרות להוסיף ספירת צפיות והגשות של הטופס',
 'קישורים לפתיחת הטופס, לעריכת הטופס ולעריכת ההגשה כשהאפשרות פעילה',
]

const routingRows = [
 {
 formType: 'טופס יצירת קשר באתר',
 channel: '#leads-website',
 note: 'צוות מכירות',
 condition: 'תקציב > 10K: #sales-enterprise',
 },
 {
 formType: 'טופס תמיכה ושירות',
 channel: '#support-il',
 note: 'בדקו מי אחראי בערוץ',
 condition: '"דחוף" בכותרת: Webhook ייעודי לערוץ דחוף',
 },
 {
 formType: 'טופס הזמנת מוצר / שירות',
 channel: '#ops-orders',
 note: 'צוות תפעול בערוץ',
 condition: 'סכום גבוה: אינטגרציה נוספת לפי תנאי',
 },
 {
 formType: 'הרשמה לוובינר / אירוע',
 channel: '#events-marketing',
 note: 'צוות שיווק',
 condition: 'נפח גבוה: אינטגרציה נוספת לפי תנאי',
 },
 {
 formType: 'גיוס עובדים ומועמדים',
 channel: '#hr-candidates',
 note: 'צוות גיוס',
 condition: 'תפקיד = "פיתוח": Webhook ייעודי',
 },
 {
 formType: 'משוב NPS ומדידת חוויה',
 channel: '#customer-success',
 note: 'צוות הצלחת לקוח',
 condition: 'ציון 6 ומטה: ערוץ detractors אם הוגדר',
 },
]

const useCases = [
 {
 label: 'סטארטאפים B2B',
 description: 'כל ליד מהאתר יכול להישלח ל-#sales עם השדות שבחרתם להכניס להודעה, כדי שהצוות יפתח טיפול בערוץ.',
 },
 {
 label: 'סוכנויות שיווק וקריאייטיב',
 description: 'בריפים של לקוחות חדשים יכולים להיכנס לערוץ ייעודי בסוכנות, לפי ה-Webhook והתנאי שהוגדרו.',
 },
 {
 label: 'חברות SaaS עם תמיכה',
 description: 'פניות תמיכה יכולות להישלח ל-#support-il, ותנאי נפרד יכול להפעיל Webhook נוסף לפניות דחופות.',
 },
 {
 label: 'מפתחי תוכנה ופרילנסרים',
 description: 'הצעות מחיר מטופס "בקשת הצעה" מגיעות לערוץ פרטי, עם פרטי הפרויקט והתקציב.',
 },
 {
 label: 'איקומרס וחנויות אונליין',
 description: 'בקשות החזר ופניות לקוח יכולות להיכנס ל-#cs-orders עם מספר ההזמנה מתוך ההגשה.',
 },
 {
 label: 'עמותות ומלכ"רים',
 description: 'הרשמות למתנדבים ותרומות יכולות להיכנס לערוץ צוות ייעודי כדי לפתוח טיפול פנימי.',
 },
 {
 label: 'בתי ספר וגני ילדים',
 description: 'אישורי טיולים ופניות הורים מגיעים לערוץ #parents-il של צוות הניהול.',
 },
 {
 label: 'מרפאות וקליניקות',
 description: 'בקשות לזימון תור נכנסות ל-#clinic-front-desk עם פרטי הפונה שבחרתם לכלול בהודעה.',
 },
 {
 label: 'אולמות אירועים וקייטרינג',
 description: 'בקשת הצעה לאירוע מנותבת ל-#events-quotes עם תאריך, מספר אורחים והערות.',
 },
]

const bestPractices = [
 {
 title: 'ערוץ נפרד לכל טופס',
 description: 'אל תזרקו את כל ההגשות לערוץ אחד. ערוץ לטופס מקטין רעש ועוזר לצוות להתמקד.',
 },
 {
 title: 'בדיקת ערוץ והרשאות',
 description: 'ודאו שה-Webhook שולח לערוץ הנכון ושבעלי התפקיד רואים אותו. Formy אינה מנהלת את הרשאות Slack.',
 },
 {
 title: 'בחרו ידנית את השדות שנשלחים',
 description: 'אם יש בטופס מידע רגיש, כבו שליחת נתוני הגשה והכניסו להודעה רק שדות ספציפיים באמצעות אזכורים.',
 },
 {
 title: 'הוסיפו קישורי פעולה',
 description: 'אפשר לכלול קישור לפתיחת הטופס, לעריכת הטופס בדשבורד ולעריכת ההגשה כשהאפשרות פעילה.',
 },
 {
 title: 'קבעו זמן תגובה בצוות',
 description: 'קבעו מי מטפל בכל הודעה ותוך כמה זמן. Formy שולחת את ההודעה, והמעקב אחרי הטיפול נעשה ב-Slack; אם ואיך מגדירים שם תזכורת, בודקים בעזרה של Slack.',
 },
 {
 title: 'הריצו טופס בדיקה אחת לחודש',
 description: 'בדיקה חודשית מגלה מוקדם כתובת Webhook שכבר לא מקבלת הודעות.',
 },
 {
 title: 'פתחו בשורה שאומרת מה לעשות',
 description: 'שורה ראשונה כמו "ליד חדש מהאתר, לחזור תוך שעה" עוזרת לצוות להבין מה נדרש עוד לפני שפותחים את הפרטים.',
 },
 {
 title: 'תייגו את הגרסה',
 description: 'הוסיפו לטופס שדה מוסתר עם זיהוי גרסה / קמפיין — תוכלו לראות בקלות איזה טופס היה הכי אפקטיבי.',
 },
]

const comparisonRows = [
 {
 criterion: 'אופן השליחה',
 formy: 'קריאה ישירה ל-Incoming Webhook של Slack, וסטטוס כל שליחה נשמר בחיבור',
 },
 {
 criterion: 'מסלול ועלות',
 formy: 'כלול מ-Basic ומעלה, בחיוב בשקלים; כפוף למגבלות התפעול של Formy',
 },
 {
 criterion: 'שמות השדות',
 formy: 'נשלחים כפי שכתבתם אותם בטופס, גם בעברית',
 },
 {
 criterion: 'ניתוב לערוצים',
 formy: 'חיבור נפרד לכל ערוץ, עם תנאים שמגדירים בעורך בלי קוד',
 },
 {
 criterion: 'תוכן ההודעה',
 formy: 'בוחרים אם לכלול את התשובות, שדות מוסתרים וקישורים לטופס ולתגובה',
 },
 {
 criterion: 'תחזוקה',
 formy: 'אין שרת או סקריפט לתחזק: החיבור רץ בתוך Formy',
 },
]

const securityPoints = [
 {
 title: 'HTTPS חובה',
 description: 'הקריאה ל-Slack Webhook נעשית ב-HTTPS. בדקו שהערוץ מתאים למידע שאתם שולחים.',
 },
 {
 title: 'Webhook הוא Secret',
 description: 'ה-URL נשמר ב-Formy ומוצג רק לבעלי הרשאה מתאימה בסביבת העבודה.',
 },
 {
 title: 'שדות נסתרים מוגדרים',
 description: 'כדי לא לשלוח מידע רגיש, כבו את נתוני ההגשה והוסיפו לטקסט רק את השדות הנחוצים באמצעות אזכורים.',
 },
 {
 title: 'תאימות לחוק הגנת הפרטיות',
 description: 'בחרו מראש אילו נתונים מתאימים לערוץ Slack, ועדכנו בהתאם את נוסח ההסכמה בטופס ואת הרשאות הערוץ.',
 },
 {
 title: 'אירוע אינטגרציה',
 description: 'Formy מתעדת הצלחה או כשל של ניסיון השליחה ל-Webhook. זה אינו אישור שמישהו בערוץ קרא או טיפל בהודעה.',
 },
 {
 title: 'בדיקת כשלי Webhook',
 description: 'אם ה-Webhook נכשל, האירוע נשמר כשגיאה וההגשה עצמה נשארת בדשבורד Formy. בדקו את ה-URL וההרשאות ב-Slack.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'הטמעת טופס באתר',
 description: 'מטמיעים את הטופס באתר WordPress, Wix, Shopify או Webflow — וכל הגשה זורמת ל-Slack.',
 to: '/features/embed-forms',
 },
 {
 label: 'בנייה של טפסים עם AI',
 description: 'מחולל הטפסים האוטומטי בעברית — בונה טופס מוכן לשליחה ל-Slack מתיאור פשוט.',
 to: '/features/ai-form-builder',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'יצירת קשר, לידים, רישום, תמיכה — תבניות מוכנות שמתאימות לחיבור Slack.',
 to: { name: 'templates', state: { ref: 'features_slack_integration_related' } },
 },
 {
 label: 'מדריך הפעלת Slack מלא',
 description: 'מדריך מעמיק עם צילומי מסך: יצירת אפליקציית Slack, הגדרת Webhook וחיבור ל-Formy.',
 to: '/integrations/how-to-enable-slack-notifications-on-your-form',
 },
 {
 label: 'כל האינטגרציות והאוטומציות',
 description: 'אימייל, Google Sheets, Webhooks ו-Make — בנוסף ל-Slack. n8n וכלים דומים מתחברים דרך Webhook גנרי.',
 to: { name: 'integrations' },
 },
 {
 label: 'התראות SMS לנייד',
 description: 'כשלא כולם בצוות פותחים את Slack: הודעת SMS לנייד על כל תגובה, ממסלול Lite ומתוך מכסת הודעות חודשית.',
 to: '/features/sms-notifications',
 },
 {
 label: 'שליחה ל-monday.com דרך מתווך',
 description: 'אין מחבר monday מובנה. אפשר לשלוח ל-Webhook או ל-Make, ושם למפות פריט, סטטוס ואחראי אם המערכת תומכת בכך.',
 to: '/features/monday-integration',
 },
 {
 label: 'שיתוף פעולה בצוות',
 description: 'מעבר להתראות Slack, מנהלים את הטפסים יחד עם הצוות בהרשאות לפי תפקיד (מ-Basic) ובכמה סביבות עבודה (מ-Pro).',
 to: '/features/team-collaboration',
 },
 {
 label: 'חיבור ל-Notion דרך Webhook',
 description: 'התראת Slack אינה שומרת את הפנייה ב-Notion. רשומה ב-Database דורשת Webhook או Make ומיפוי שמגדירים בנפרד.',
 to: '/features/notion-integration',
 },
]

const faqItems = [
 {
 question: 'איך מחברים את Formy ל-Slack בעברית?',
 answer: 'נכנסים ל-api.slack.com/apps, יוצרים Slack App חדשה בשם "Formy", מפעילים Incoming Webhooks, בוחרים ערוץ יעד ומעתיקים את ה-Webhook URL. בעורך הטופס ב-Formy פותחים את לשונית Integrations, בוחרים Slack, מדביקים את ה-URL ומאשרים. החיבור ל-Slack זמין מ-Basic ומעלה. ההפעלה לוקחת כ-3 דקות ולא דורשת קוד. מדריך מלא עם צילומי מסך זמין בעמוד /integrations/how-to-enable-slack-notifications-on-your-form.',
 },
 {
 question: 'מה זה Incoming Webhook ולמה אנחנו משתמשים בזה?',
 answer: 'Incoming Webhook הוא כתובת HTTPS שיוצרים ב-Slack, ו-Formy מקבלת רק כתובת שמתחילה ב-https://hooks.slack.com/‎. מ-Basic ומעלה, Formy שולחת אליה הודעה לפי ההגדרות ששמרתם. את יצירת ה-Webhook, בחירת הערוץ וההרשאות מבצעים ב-Slack, ו-Formy לא מנהלת OAuth או Bot Token עבור החיבור הזה.',
 },
 {
 question: 'כמה זמן לוקח מהגשת הטופס עד שההודעה מופיעה ב-Slack?',
 answer: 'Formy מפעילה את האינטגרציה (מ-Basic ומעלה) אחרי קבלת ההגשה ושולחת קריאת Webhook. כמה זמן עובר עד שההודעה מופיעה בערוץ, בודקים בהגשות בדיקה, במיוחד לפני קמפיין עם נפח גבוה.',
 },
 {
 question: 'אפשר לנתב הגשות מאותו טופס לערוצים שונים לפי תשובות?',
 answer: 'מ-Basic ומעלה אפשר להגדיר כמה אינטגרציות Slack עם Webhook URL שונה ותנאי הפעלה שונה. התנאי קובע אם האינטגרציה תרוץ; הוא לא מוכיח שהערוץ קרא או טיפל בהודעה. בדקו שאין כפילויות בין האינטגרציות.',
 },
 {
 question: 'איך מתייגים חבר צוות או קבוצה בהודעה?',
 answer: 'תוכן הודעת Slack (מ-Basic ומעלה) יכול לכלול טקסט ונתוני הגשה לפי ההגדרות. אם אתם מוסיפים תחביר Slack ידני, בדקו אותו בערוץ אמיתי; Formy לא מנהלת רשימת משתמשי Slack או הרשאות תיוג.',
 },
 {
 question: 'אילו ערכי שדות אפשר להציג בהודעה?',
 answer: 'כותבים את הודעת Slack בעצמכם ומשלבים אזכורי שדות מתוך הטופס. אם מפעילים נתוני הגשה, Formy מצרפת את כל נתוני ההגשה; שדות מוסתרים מצורפים רק אם בחרתם בכך. אין בחירה פרטנית של שדות מתוך רשימת נתוני ההגשה. החיבור ל-Slack זמין מ-Basic ומעלה.',
 },
 {
 question: 'איך מסתירים שדות רגישים מהודעת Slack?',
 answer: 'כדי להשאיר שדות רגישים מחוץ ל-Slack, מכבים את נתוני ההגשה ומכניסים לטקסט ההודעה רק את השדות שמותר לשלוח באמצעות אזכורים. ההגשה המלאה נשארת בדשבורד Formy לפי הרשאות הצוות. החיבור ל-Slack זמין מ-Basic ומעלה.',
 },
 {
 question: 'יש מגבלת מספר הגשות שאפשר לשלוח ל-Slack בחודש?',
 answer: 'אין ב-Formy מכסה חודשית להודעות Slack. האינטגרציה זמינה מ-Basic ומעלה. מגבלות הקצב של Formy עדיין חלות, וזכאות במסלול אינה הבטחה למסירת כל הודעה מיד. לפני קמפיין עם הרבה הגשות, בדקו ב-Slack את המגבלות שלו ושלחו הגשות בדיקה.',
 },
 {
 question: 'מה קורה אם Slack לא זמין רגעית או ה-Webhook נכשל?',
 answer: 'אין שליחה חוזרת אוטומטית. אם שליחה נכשלה, תראו את השגיאה ברשימת האירועים של החיבור, וההגשה עצמה נשארת בדשבורד Formy.',
 },
 {
 question: 'אפשר לעבוד עם יותר מ-workspace אחד של Slack?',
 answer: 'כן, מ-Basic ומעלה. כל אינטגרציית Slack ב-Formy שולחת לכתובת Webhook אחת, ואת ה-workspace והערוץ בוחרים ב-Slack כשיוצרים אותה. אפשר להגדיר לטופס אחד מספר אינטגרציות Slack במקביל, או לקבוע אינטגרציות שונות לטפסים שונים — כך שצוות אחד מקבל הודעות ב-workspace שלו, ולקוח שמשלם על הטופס מקבל אותן ב-workspace אחר.',
 },
 {
 question: 'איך זה משתלב עם תקן הגנת הפרטיות הישראלי?',
 answer: 'הודעת Slack היא ערוץ פנים-ארגוני, ולכן כדאי לבחור רק את הנתונים שצריך לערוץ. למידע רגיש כבו נתוני הגשה והכניסו לטקסט ההודעה רק שדות ספציפיים באמצעות אזכורים. ודאו שהערוץ פרטי ושנוסח ההסכמה בטופס מתאים לשימוש הזה.',
 },
 {
 question: 'אפשר להוסיף כפתורים אינטראקטיביים להודעה (Approve / Reject)?',
 answer: 'הודעות Slack של Formy, מ-Basic ומעלה, יכולות לכלול קישורים סטטיים לפתיחת הטופס, לעריכת הטופס או לעריכת ההגשה כשהאפשרות פעילה. אם צריך תהליך אישור, בנו אותו ב-Webhook או בכלי העבודה שמקבל את הנתונים.',
 },
 {
 question: 'יש מסלול חינמי לאינטגרציית Slack?',
 answer: 'לא. אינטגרציית Slack זמינה מ-Basic ומעלה, ולא ב-Free או ב-Lite. אפשר להתחיל לבנות טפסים ולאסוף תגובות ללא חתימה בחינם; שדרוג נדרש רק אם צריך את חיבור Slack או יכולת אחרת שאינה כלולה במסלול.',
 },
 {
 question: 'איך Formy שונה מחיבור Slack דרך כלי אוטומציה חיצוני?',
 answer: 'ב-Formy כרטיס Slack שולח ישירות ל-Incoming Webhook מ-Basic ומעלה, ולכן המיפוי נשאר בתוך הטופס וב-Slack. אם משתמשים בכלי חיצוני, בדקו שם את התור, התנאים, העלויות וההרשאות. בכל מקרה מומלץ לבדוק הגשת ניסיון מקצה לקצה.',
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
 ogImageAlt: () => `${appName.value} — אינטגרציית Slack לטפסים בעברית, התראות בזמן אמת לכל הגשה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'אינטגרציית Slack', url: '/features/slack-integration' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'sl-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'התראות Slack בעברית לכל הגשת טופס Formy',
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
 { '@type': 'Thing', name: 'אינטגרציית Slack' },
 { '@type': 'Thing', name: 'התראות טפסים' },
 { '@type': 'Thing', name: 'Incoming Webhook Slack' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sl-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: `${appName.value} · אינטגרציית Slack`,
 applicationCategory: 'BusinessApplication',
 applicationSubCategory: 'Form Notifications & Team Collaboration',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: [
 'התראות Slack דרך Incoming Webhook',
 'ניתוב לערוצים שונים לפי סוג הטופס',
 'תוכן הודעה עם נתוני הגשה',
 'תנאי הפעלה לפי תשובות',
 'בחירת שדות באמצעות אזכורים בהודעת Slack',
 'תוויות וערכים בעברית מלאה',
 'אירוע הצלחה או כשל של Webhook',
 'בדיקת שגיאות Webhook בדשבורד',
 ],
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sl-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מחברים טופס Formy ל-Slack`,
 description: 'תהליך 4 שלבים לחיבור טופס Formy לערוץ Slack בעברית באמצעות Incoming Webhook שאתם יוצרים ב-Slack. זמין מ-Basic ומעלה.',
 inLanguage: 'he-IL',
 totalTime: 'PT3M',
 tool: [
 { '@type': 'HowToTool', name: appName.value },
 { '@type': 'HowToTool', name: 'Slack' },
 ],
 step: workflowSteps.map((step, index) => ({
 '@type': 'HowToStep',
 position: index + 1,
 name: step.title,
 text: step.description,
 url: `${canonicalUrl.value}#setup`,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sl-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#use-cases`,
 name: 'תרחישי שימוש לאינטגרציית Slack של Formy (מ-Basic ומעלה)',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: useCases.length,
 itemListElement: useCases.map((useCase, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: useCase.label,
 description: useCase.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'sl-faq-jsonld',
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
