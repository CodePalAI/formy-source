<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">התראות מייל לטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · התראות מייל אוטומטיות
 </p>
 <h1
 id="em-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 התראות מייל לטפסים בעברית: מה נשלח, למי ומאיזה מסלול
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 בכל טופס אפשר להגדיר התראת אימייל על הגשה. במסלול Free נשלחת התראה אחת לכתובת בעל החשבון בלבד. מ-Lite אפשר להוסיף כמה נמענים או לקחת כתובת אימייל מתוך שדה בטופס. ב-Pro וב-Unlimited אפשר לשלוח מיילים משרת משלכם דרך הגדרות אימייל.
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
 :to="{ name: 'templates', state: { ref: 'features_email_notifications' } }"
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
 <li v-for="item in sectionNav" :key="item.id">
 <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
 </li>
 </ol>
 </nav>

 <!-- Overview -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="em-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 התראות מייל שמפרידות בין איסוף התגובה, בחירת הנמענים והובלת הדואר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 התראת האימייל של Formy פועלת אחרי הגשה ושולחת הודעה לנמענים שבחרתם, עם נושא, תוכן, Reply-To ואפשרות לצרף PDF כשהטופס מוגדר לכך. ברשימת האירועים של החיבור רואים הצלחה, כשל או דילוג ולכמה נמענים נשלחה. אין מעקב אחרי מסירה, פתיחה או החזרה של כל הודעה.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 צריכים לדעת על תגובה גם כשלא בודקים מייל? ממסלול Lite אפשר להוסיף לאותו טופס
 <NuxtLink to="/features/sms-notifications" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800">התראת SMS על תגובה חדשה</NuxtLink>,
 לעד 10 מספרי נייד או למשיב שסימן שהוא מסכים לקבל SMS. ההתראה במייל נשארת נפרדת וממשיכה לפעול.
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

 <!-- Impact / benchmarks -->
 <section
 id="impact"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-impact-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">נתונים ותקנים</p>
 <h2 id="em-impact-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה חשוב לבדוק לפני שמסתמכים על מיילים מטופס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 שליחת מייל מטופס מורכבת משלושה חלקים: כתובת הנמען, תוכן ההודעה והשרת שמעביר אותה. Formy מטפלת ביצירת ההודעה ובקריאת נתוני ההגשה. כשמשתמשים בשרת משלכם, אימות הדומיין והמוניטין מנוהלים אצל ספק הדואר וה-DNS שלכם.
 </p>
 </div>
 <div class="mt-10 grid gap-6 lg:grid-cols-2">
 <figure class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <figcaption class="text-base font-bold text-ink-950">סיכוי לקיים שיחה משמעותית עם הליד, לפי מהירות התגובה</figcaption>
 <p class="mt-1 text-sm leading-6 text-ink-600">ככל שחוזרים מהר יותר, כך עולה הסיכוי להסמיך את הליד &mdash; וזה בדיוק מה שהתראת מייל מיידית מאפשרת.</p>
 <ul class="mt-6 space-y-5">
 <li v-for="bar in responseBenchmark" :key="bar.label">
 <div class="flex items-baseline justify-between text-sm">
 <span class="font-semibold text-ink-800">{{ bar.label }}</span>
 <span class="font-mono text-xs text-ink-500" dir="ltr">{{ bar.multiplier }}</span>
 </div>
 <div class="mt-2 h-3 w-full overflow-hidden rounded-full bg-ink-100" role="presentation">
 <div :class="['h-full rounded-full', bar.barClass]" :style="{ width: bar.pct + '%' }" />
 </div>
 <p class="mt-1.5 text-xs leading-5 text-ink-600">{{ bar.note }}</p>
 </li>
 </ul>
 <p class="mt-6 border-t border-ink-100 pt-3 text-xs leading-5 text-ink-500">
 מבוסס על המחקר "The Short Life of Online Sales Leads" (Harvard Business Review): עסקים שיצרו קשר תוך שעה היו בעלי סיכוי גבוה פי 7 לקיים שיחה עם מקבל החלטות מאלו שהמתינו שעה, ופי 60 מאלו שהמתינו 24 שעות ומעלה.
 </p>
 </figure>
 <div class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-base font-bold text-ink-950">תקני מסירת אימייל 2024 &mdash; Formy עומדת בהם אוטומטית</h3>
 <ul class="mt-5 space-y-4">
 <li v-for="standard in deliverabilityStandards" :key="standard.title" class="flex items-start gap-3">
 <span class="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
 <UIcon :name="standard.icon" class="h-4 w-4" />
 </span>
 <div>
 <p class="text-sm font-bold text-ink-950">{{ standard.title }}</p>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ standard.description }}</p>
 </div>
 </li>
 </ul>
 <p class="mt-6 border-t border-ink-100 pt-3 text-xs leading-5 text-ink-500">
 מקור: הנחיות שולחי האימייל של Google (Gmail) ודרישות Yahoo לאימות ולמסירה, בתוקף מ-2024.
 </p>
 </div>
 </div>
 </div>
 </section>

 <!-- Notification types -->
 <section
 id="types"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-types-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">סוגי התראות</p>
 <h2 id="em-types-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישי מייל נתמכים: בעל הטופס, נמענים נוספים ועותק למשיב
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אפשר להוסיף התראת אימייל לטופס ולהגדיר מתי היא תרוץ. ב-Free קיימת כתובת אחת — כתובת בעל החשבון. מ-Lite אפשר להגדיר כמה נמענים או להשתמש בשדה אימייל של המשיב כנמען.
 </p>
 </div>
 <div class="mt-10 grid gap-6 md:grid-cols-2">
 <article
 v-for="notification in notificationTypes"
 :key="notification.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div class="flex items-start gap-3">
 <span :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', notification.accentClass]" aria-hidden="true">
 <UIcon :name="notification.icon" class="h-5 w-5" />
 </span>
 <div>
 <h3 class="text-lg font-bold text-ink-950">{{ notification.title }}</h3>
 <p class="mt-1 text-sm leading-6 text-ink-600">{{ notification.description }}</p>
 </div>
 </div>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">מתי לבחור</dt>
 <dd class="mt-1 text-ink-600">{{ notification.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מה כולל</dt>
 <dd class="mt-1 text-ink-600">{{ notification.includes }}</dd>
 </div>
 </dl>
 <figure class="mt-5 overflow-hidden rounded-md border border-ink-100 bg-ink-50/60">
 <figcaption class="border-b border-ink-100 px-4 py-2 text-xs font-mono text-ink-500" dir="ltr">{{ notification.exampleSubject }}</figcaption>
 <p class="px-4 py-3 text-sm leading-6 text-ink-700 whitespace-pre-line">{{ notification.exampleBody }}</p>
 </figure>
 </article>
 </div>
 </div>
 </section>

 <!-- Merge tags -->
 <section
 id="merge-tags"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-mergetags-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">שדות דינמיים במייל</p>
 <h2 id="em-mergetags-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תוכן מייל אישי עם אזכורי שדות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 עורך המייל יכול להשתמש באזכורי שדות ש-Formy מחליפה בערכי ההגשה. האזכורים נתמכים בנושא, בתוכן, בשם השולח, ב-Reply-To ובנמענים (נמען מתוך שדה זמין מ-Lite). אם שדה הנמען ריק או לא תקין, המייל לא נשלח לכתובת הזו. אם לא נשארה אף כתובת תקינה, ההתראה מדלגת על ההגשה והסיבה מופיעה ברשימת האירועים.
 </p>
 </div>
 <div class="mt-10 grid gap-6 lg:grid-cols-2">
 <article class="min-w-0 rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">דוגמת תבנית מייל ללקוח</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">תבנית שנכתבת פעם אחת ומשמשת לכל ההגשות. בעורך כל אזכור מופיע כתגית של השדה; כאן הוא מסומן בסוגריים מרובעים.</p>
 <pre tabindex="0" role="group" aria-label="קטע קוד, ניתן לגלילה" v-pre class="mt-4 overflow-x-auto rounded-md bg-ink-950 px-4 py-3 text-xs leading-6 text-white" dir="rtl"><code>שלום [שם מלא],

תודה על הפנייה אלינו. קיבלנו את הפרטים:

• שם מלא: [שם מלא]
• טלפון: [טלפון]
• נושא: [נושא הפנייה]

נחזור אליכם בהקדם,
צוות הסטודיו</code></pre>
 </article>
 <article class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">מה אפשר לשלב במייל</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">אזכור של כל שדה בטופס, ועוד כמה אפשרויות בהגדרות ההתראה.</p>
 <ul class="mt-4 grid grid-cols-1 gap-2 text-sm leading-6 text-ink-700 sm:grid-cols-2">
 <li v-for="tag in mergeTagsList" :key="tag.label" class="flex flex-col rounded-md border border-ink-100 bg-ink-50/60 px-3 py-2">
 <span class="text-xs font-semibold text-brand-700">{{ tag.label }}</span>
 <span class="mt-1 text-xs text-ink-600">{{ tag.description }}</span>
 </li>
 </ul>
 </article>
 </div>
 </div>
 </section>

 <!-- Deliverability -->
 <section
 id="deliverability"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-deliv-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">שליחה משרת משלכם &mdash; מה מוגדר ב-Formy ומה נשאר אצל ספק הדואר</p>
 <h2 id="em-deliv-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שליחת מיילים משרת משלכם מ-Pro
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ב-Pro וב-Unlimited מנהל סביבת העבודה יכול לשמור בהגדרות אימייל את מארח / שרת, פורט, הצפנה, שם משתמש, סיסמה וכתובת השולח. בלי הגדרה מלאה, המייל יוצא מהשולח של Formy. SPF, DKIM ו-DMARC מוגדרים אצל ספק הדואר וה-DNS שלכם.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="deliv in deliverabilityPoints"
 :key="deliv.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ deliv.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ deliv.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Conditional routing -->
 <section
 id="routing"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-routing-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">ניתוב חכם</p>
 <h2 id="em-routing-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תנאי הפעלה ונמענים: מה קורה בתוך Formy ומה נשאר אצלכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אפשר להגדיר תנאים להתראת אימייל כך שהיא תרוץ רק בחלק מההגשות. לניהול סניפים, תורנויות או מערכות חיצוניות משתמשים בכמה התראות או בחיבור דרך Webhook או Make.
 </p>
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

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="em-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבעה שלבים מהרגע שבונים טופס ועד שכל הגשה מפעילה מייל אוטומטי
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
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="em-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תרחישים שימושיים להתראות אימייל מטופס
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

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="em-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="em-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה מגדירים ב-Formy ומה נשאר אצל ספק הדואר
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 אם אתם משווים לכלי אחר או לשרת מייל משלכם, בדקו את הנקודות האלה. כך הן עובדות ב-Formy.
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

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="em-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="em-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="em-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="em-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על התראות מייל אוטומטיות מטפסים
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="em-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="em-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 רוצים לבדוק התראות מייל בטופס הראשון?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר להתחיל בהתראת אימייל לבעל החשבון במסלול Free. מ-Lite מקבלים נמענים מתקדמים במייל. ב-Pro וב-Unlimited אפשר לשלוח מיילים משרת משלכם דרך הגדרות אימייל.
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
 :to="{ name: 'pricing', state: { ref: 'features_email_notifications_final' } }"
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/email-notifications` : '/features/email-notifications'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/email-notifications']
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
 return { to: { name: 'forms-create', query: { ref: 'features_email_notifications' } }, label: 'יצירת טופס עם התראות מייל' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_email_notifications' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_email_notifications' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_email_notifications_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_email_notifications_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'

const seoTitle = computed(() => `התראות אימייל לטפסים בעברית | נמענים נוספים (מ-Lite) | ${appName.value}`)
const seoDescription = computed(() => `התראות אימייל לטפסים בעברית: Free שולח לבעל החשבון, מ-Lite נמענים מתקדמים במייל, וב-Pro ו-Unlimited אפשר לשלוח מיילים משרת משלכם.`)
const seoKeywords = 'התראות מייל לטפסים, מייל אישור ללקוח, מייל אוטומטי מטופס, email notification, form email, התראת לידים במייל, נמענים מתקדמים, שליחה משרת משלכם, PDF במייל אישור, אזכורי שדות במייל, Formy התראות מייל'

const heroProof = [
 'Free: כתובת בעל החשבון בלבד',
 'מ-Lite: נמענים נוספים או שדה אימייל כנמען',
 'PDF מצורף רק כשה-PDF הופעל ונבחר',
 'שליחת מיילים משרת משלכם ב-Pro ו-Unlimited',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'impact', label: 'נתונים ותקנים' },
 { id: 'types', label: 'סוגי התראות' },
 { id: 'merge-tags', label: 'שדות דינמיים' },
 { id: 'deliverability', label: 'הגעה לתיבה' },
 { id: 'routing', label: 'ניתוב חכם' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const responseBenchmark = [
 {
 label: 'מענה תוך שעה',
 multiplier: '×7 סיכוי',
 pct: 100,
 barClass: 'bg-brand-gradient',
 note: 'הסיכוי הגבוה ביותר לקיים שיחה עם מקבל ההחלטות — בדיוק כאן נכנסת התראת המייל המיידית של Formy.',
 },
 {
 label: 'מענה אחרי שעה',
 multiplier: 'בסיס',
 pct: 16,
 barClass: 'bg-amber-400',
 note: 'פי 7 פחות סיכוי לקיים שיחה משמעותית בהשוואה למענה תוך שעה.',
 },
 {
 label: 'מענה אחרי 24 שעות',
 multiplier: '×1/60',
 pct: 4,
 barClass: 'bg-rose-400',
 note: 'כמעט פי 60 פחות סיכוי — לרוב הליד כבר בחר במתחרה שחזר אליו מהר יותר.',
 },
]

const deliverabilityStandards = [
 {
 icon: 'i-lucide-shield-check',
 title: 'SPF, DKIM ו-DMARC מוגדרים אצל ספק הדואר',
 description: 'Formy שומרת את פרטי שרת המייל שלכם ומשתמשת בהם כשהם מלאים. רשומות DNS, אימות דומיין ומוניטין שליחה מנוהלים אצל ספק הדואר שלכם.',
 },
 {
 icon: 'i-lucide-gauge',
 title: 'אין הבטחת תיבה ראשית',
 description: 'האירוע ב-Formy מתעד הצלחה או כשל של האינטגרציה. הוא אינו מדד delivered/opened/bounced ואינו מבטיח באיזו תיקייה ההודעה תופיע.',
 },
 {
 icon: 'i-lucide-at-sign',
 title: 'From ו-Reply-To נפרדים',
 description: 'בלי הגדרות אימייל מלאות, Formy משתמשת בכתובת השולח של השירות. Reply-To יכול להצביע לכתובת מוגדרת או לשדה בטופס, אם הערך תקין.',
 },
]

const valueProps = [
 {
 icon: 'i-lucide-mail-check',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'התראה לבעל הטופס',
 description: 'ב-Free אפשר לשמור התראת אימייל אחת לטופס, והיא נשלחת רק לכתובת של בעל החשבון שמגדיר אותה.',
 },
 {
 icon: 'i-lucide-users',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'נמענים מתקדמים מ-Lite',
 description: 'מ-Lite אפשר להגדיר יותר מכתובת אחת או להשתמש בשדה אימייל של המשיב כנמען לעותק אישור.',
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'PDF לפי הגדרות הטופס',
 description: 'אם PDF פעיל בטופס והאינטגרציה ביקשה לצרף אותו, Formy מנסה לצרף את הקובץ; אם הוא גדול מדי, יופיע קישור הורדה זמני.',
 },
 {
 icon: 'i-lucide-git-branch',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'תנאי הפעלה',
 description: 'אפשר להצמיד תנאים לאינטגרציה. אם התנאים לא מתקיימים, האירוע נרשם כדילוג ולא כמייל שנשלח.',
 },
 {
 icon: 'i-lucide-server-cog',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'שליחת מיילים משרת משלכם ב-Pro וב-Unlimited',
 description: 'הגדרות אימייל הן ברמת סביבת העבודה: מארח / שרת, פורט, הצפנה, שם משתמש, סיסמה וכתובת השולח. היכולת זמינה ב-Pro וב-Unlimited.',
 },
]

const notificationTypes = [
 {
 icon: 'i-lucide-building-2',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'מייל לבעל החשבון',
 description: 'התראה פנימית על הגשה חדשה לכתובת של בעל החשבון. זו האפשרות הזמינה גם במסלול Free.',
 bestFor: 'טופס יצירת קשר, בקשת שירות, רישום לאירוע או כל תהליך שבו בעל הטופס צריך לדעת שנכנסה תגובה.',
 includes: 'נושא ותוכן מותאמים, אפשרות לכלול את נתוני ההגשה, Reply-To וקישור להגשה לפי ההגדרות.',
 exampleSubject: 'הגשה חדשה: טופס יצירת קשר',
 exampleBody: 'התקבלה הגשה חדשה. בדקו את פרטי התגובה בדשבורד או בגוף ההודעה לפי ההגדרות שבחרתם.',
 },
 {
 icon: 'i-lucide-mail-plus',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'עותק למשיב מ-Lite',
 description: 'כאשר יש בטופס שדה אימייל, אפשר להשתמש בו כנמען כדי לשלוח סיכום או אישור קבלה.',
 bestFor: 'אישור קבלת פנייה, הרשמה לאירוע או תיעוד בסיסי למי שמילא את הטופס.',
 includes: 'שימוש בשדה אימייל כנמען, תוכן מותאם ואפשרות לצרף PDF אם הטופס והאינטגרציה הוגדרו לכך.',
 exampleSubject: 'קיבלנו את הפרטים שלך',
 exampleBody: 'שלום, קיבלנו את הטופס ונחזור אליך בהתאם לתהליך שהוגדר אצלנו.',
 },
 {
 icon: 'i-lucide-users',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'נמענים פנימיים נוספים מ-Lite',
 description: 'אפשר לשלוח לאנשים נוספים בארגון או לכתובות קבועות, כל עוד המסלול מאפשר נמענים מתקדמים.',
 bestFor: 'צוות קטן שבו מנהל, תפעול ורואה חשבון צריכים לקבל עותק מאותה הגשה.',
 includes: 'כמה כתובות, אזכורי שדות כנמענים ותיעוד של מספר הנמענים שנפתרו בפועל.',
 exampleSubject: 'הזמנה חדשה לבדיקה',
 exampleBody: 'הודעה פנימית לצוות עם פרטי ההגשה שבחרתם לכלול.',
 },
 {
 icon: 'i-lucide-git-branch',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'מייל מותנה',
 description: 'אותה אינטגרציה יכולה לרוץ רק אם תנאי הטופס מתקיימים. התנאי קובע אם לשלוח, לא מבטיח טיפול ביעד.',
 bestFor: 'הודעה למנהל רק בפניות דחופות או עותק לחשבונות רק כשהטופס עוסק בתשלום.',
 includes: 'תנאי הפעלה של האינטגרציה ואירוע דילוג כשהתנאי לא מתקיים.',
 exampleSubject: 'פנייה שמצריכה בדיקה',
 exampleBody: 'המייל נשלח כי תנאי ההפעלה שהגדרתם התקיים בהגשה הזו.',
 },
]

const mergeTagsList = [
 { label: 'אזכור שדה', description: 'אפשר להכניס אזכור של שדה לגוף המייל או לנושא, ו-Formy תחליף אותו בערך שהוגש.' },
 { label: 'שדה אימייל כנמען', description: 'מ-Lite אפשר להשתמש בשדה אימייל כדי לשלוח עותק למשיב או לנמען שנאסף בטופס.' },
 { label: 'Reply-To משדה', description: 'אפשר להגדיר Reply-To מתוך שדה אימייל תקין, כדי שתשובה למייל תחזור לאדם הנכון.' },
 { label: 'נתוני הגשה', description: 'אפשר לכלול את טבלת התשובות בגוף ההודעה, כולל קישורים חתומים לקבצים לפי ההגדרות.' },
 { label: 'PDF מצורף', description: 'אם לטופס מוגדר PDF ובחרתם לצרף אותו להתראה, הוא נשלח עם המייל או כקישור הורדה זמני.' },
 { label: 'שדות מוסתרים', description: 'אפשר לכלול או להחריג שדות מוסתרים מנתוני ההגשה במייל.' },
]

const deliverabilityPoints = [
 {
 title: 'הגדרות אימייל מלאות',
 description: 'Formy משתמשת בשרת משלכם רק כשמוגדרים מארח / שרת, פורט, שם משתמש וסיסמה. כתובת שולח לבדה לא מספיקה.',
 },
 {
 title: 'כתובת שולח תלויה בשרת',
 description: 'כאשר שליחה משרת משלכם פעילה וכוללת כתובת שולח, המייל יוצא מהכתובת ששמרתם. אחרת הוא יוצא מכתובת השירות.',
 },
 {
 title: 'DNS אצל הספק שלכם',
 description: 'SPF, DKIM ו-DMARC נקבעים אצל ספק הדואר וה-DNS. Formy אינה מייצרת או מאמתת את הרשומות האלה.',
 },
 {
 title: 'Reply-To ניתן להגדרה',
 description: 'אפשר להגדיר Reply-To קבוע או כזה שמגיע משדה אימייל בטופס, אם הערך שנפתר הוא כתובת תקינה.',
 },
 {
 title: 'אירוע אינטגרציה אינו מדד מסירה',
 description: 'Formy שומרת הצלחה, כשל או דילוג של האינטגרציה. היא לא מציגה delivered, opened, bounced או complaint לכל מייל.',
 },
 {
 title: 'בדיקה לפני שימוש שוטף',
 description: 'שלחו הגשת בדיקה לחשבונות אמיתיים ובדקו את השרת, התוכן, הקבצים והתיקייה שבה ההודעה התקבלה.',
 },
]

const routingCapabilities = [
 {
 title: 'תנאי לפי תשובה',
 description: 'אפשר להריץ אינטגרציית מייל רק כשהתשובה עומדת בתנאי שהגדרתם.',
 bullets: [
 'מתאים לפיצול בסיסי לפי סוג פנייה',
 'אירוע שלא עומד בתנאי נרשם כדילוג',
 'בדקו כל תנאי עם הגשות ניסיון',
 ],
 },
 {
 title: 'כתובת קבועה או שדה אימייל',
 description: 'מ-Lite, נמען יכול להיות כל כתובת שהקלדתם או שדה אימייל מתוך הטופס.',
 bullets: [
 'Free מוגבל לכתובת בעל החשבון',
 'מ-Lite אפשר להשתמש בשדה כנמען',
 'כתובת לא תקינה לא תישלח',
 ],
 },
 {
 title: 'כמה אינטגרציות לטופס',
 description: 'מ-Lite אפשר להגדיר כמה התראות אימייל על אותו טופס.',
 bullets: [
 'תוכן שונה לכל אינטגרציה',
 'תנאי הפעלה שונים',
 'בדיקת כפילויות באחריותכם',
 ],
 },
 {
 title: 'מייל אינו מערכת משימות',
 description: 'שיוך עובד, תורנות או SLA אינם נוצרים מהמייל לבדו.',
 bullets: [
 'לניהול טיפול השתמשו בסטטוסים בדשבורד או במערכת חיצונית',
 'אפשר להעביר נתונים דרך Webhook או Make',
 'אין הבטחת מעקב אחרי פתיחה',
 ],
 },
]

const workflowSteps = [
 {
 title: 'בונים טופס בעברית',
 description: 'מתחילים מתבנית או מטופס ריק ומוודאים שיש שדה אימייל אם תרצו לשלוח עותק למשיב.',
 },
 {
 title: 'מוסיפים התראת אימייל',
 description: 'מגדירים נמען, נושא, תוכן, Reply-To והאם לכלול את נתוני ההגשה או PDF.',
 },
 {
 title: 'בודקים זכאות במסלול',
 description: 'Free מוגבל לכתובת בעל החשבון ולהתראה אחת לטופס; נמענים מתקדמים במייל זמינים מ-Lite; שליחה משרת משלכם זמינה מ-Pro.',
 },
 {
 title: 'שולחים הגשת בדיקה',
 description: 'בודקים שהנמען נפתר, שה-PDF צורף אם ביקשתם, ושהמייל נראה נכון בתיבת היעד.',
 },
]

const useCases = [
 {
 label: 'מייל ליצירת קשר באתר',
 description: 'התראה לבעל הטופס כשהתקבלה פנייה חדשה, עם הפרטים שבחרתם לכלול.',
 },
 {
 label: 'אישור קבלת פנייה',
 description: 'מ-Lite אפשר לשלוח למשיב עותק בסיסי לכתובת האימייל שהוא הזין בטופס.',
 },
 {
 label: 'רישום לאירוע',
 description: 'מייל פנימי למארגן, ומ-Lite אפשרות לעותק למשתתף, ללא הבטחת כרטיס יומן או מערכת כרטוס מובנית.',
 },
 {
 label: 'פניית שירות',
 description: 'שליחה לצוות השירות (מ-Lite) לפי תנאי הפעלה פשוטים, ובדיקה ידנית שהטיפול נפתח במקום הנכון.',
 },
 {
 label: 'הגשה עם PDF',
 description: 'כאשר PDF פעיל והאינטגרציה ביקשה לצרף אותו, המייל יכול לשאת עותק או קישור זמני.',
 },
 {
 label: 'התראה לחשבונות',
 description: 'עותק פנימי לגורם נוסף בארגון, מ-Lite.',
 },
]

const comparisonRows = [
 {
 criterion: 'כתובת שולח',
 formy: 'ברירת מחדל: כתובת השירות. שליחה משרת משלכם זמינה ב-Pro וב-Unlimited.',
 },
 {
 criterion: 'נמענים',
 formy: 'Free: בעל החשבון בלבד. מ-Lite: נמענים נוספים או שדה אימייל כנמען.',
 },
 {
 criterion: 'PDF במייל',
 formy: 'אפשרי אם PDF פעיל והאינטגרציה הוגדרה לצרף אותו; קובץ גדול מקבל קישור זמני.',
 },
 {
 criterion: 'תנאי הפעלה',
 formy: 'תנאי אינטגרציה יכולים לשלוח או לדלג. הם אינם מערכת משימות.',
 },
 {
 criterion: 'יומן מסירה',
 formy: 'אירוע הצלחה, כשל או דילוג; אין delivered/opened/bounced.',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'ייצוא טפסים ל-PDF בעברית',
 description: 'איך PDF נוצר, מתי אפשר לצרף אותו למייל ומה צריך לבדוק לפני שימוש שוטף.',
 to: '/features/pdf-export',
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'חתימה היא יכולת נפרדת; מייל יכול לשאת תיעוד רק לפי הגדרות הטופס וה-PDF.',
 to: '/features/digital-signature',
 },
 {
 label: 'הגנה מספאם וקפצ\'ה בטפסים',
 description: 'צמצום הגשות מזויפות לפני שהן מפעילות מייל או אינטגרציה אחרת.',
 to: '/features/anti-spam-captcha',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'מעבר למייל — Slack (מ-Basic), Google Sheets, Make ו-Webhooks.',
 to: { name: 'integrations' },
 },
 {
 label: 'התראות SMS לטפסים',
 description: 'הודעה לנייד על כל תגובה, ממסלול Lite: לעד 10 מספרים או למשיב שסימן הסכמה, מתוך מכסת הודעות חודשית.',
 to: '/features/sms-notifications',
 },
 {
 label: 'תבניות טפסים בעברית',
 description: 'תבניות כנקודת פתיחה; את נמעני המייל, ה-PDF והתנאים צריך לבדוק בכל טופס.',
 to: { name: 'templates', state: { ref: 'features_email_notifications_related' } },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'נמענים מתקדמים במייל מ-Lite; שליחה משרת משלכם ב-Pro וב-Unlimited.',
 to: { name: 'pricing', state: { ref: 'features_email_notifications_related' } },
 },
]

const faqItems = [
 {
 question: 'האם Formy שולחת מייל מהדומיין העסקי שלי?',
 answer: 'כן, ב-Pro וב-Unlimited אפשר לשלוח מיילים משרת משלכם. במסך הגדרות אימייל ממלאים מארח / שרת, פורט, הצפנה, שם משתמש, סיסמה וכתובת השולח. רשומות SPF, DKIM ו-DMARC מוגדרות אצל ספק הדואר וה-DNS שלכם.',
 },
 {
 question: 'מה אפשר לעשות במסלול Free?',
 answer: 'ב-Free אפשר להגדיר התראת אימייל אחת לטופס, והיא נשלחת רק לכתובת בעל החשבון. מ-Lite מקבלים נמענים מתקדמים במייל: כמה נמענים או כתובת שנלקחת משדה בטופס.',
 },
 {
 question: 'מתי אפשר לשלוח עותק למשיב?',
 answer: 'מ-Lite ומעלה אפשר להשתמש בשדה אימייל מתוך הטופס כנמען, למשל לשליחת אישור קבלה. ודאו שהשדה באמת מכיל כתובת תקינה ושהתוכן מתאים למי שמילא את הטופס.',
 },
 {
 question: 'האם המייל כולל PDF של ההגשה?',
 answer: 'רק אם לטופס מוגדר PDF ובחרתם לצרף אותו להתראה. אם צירוף ה-PDF נכשל או שהקובץ גדול מדי, המייל נשלח עם קישור הורדה זמני במקום הקובץ.',
 },
 {
 question: 'אפשר לראות אם המייל נמסר או נפתח?',
 answer: 'לא. Formy מציגה ברשימת האירועים של החיבור אם הריצה הצליחה, נכשלה או דולגה, ולכמה נמענים נשלחה. אין מעקב אחרי מסירה, פתיחה או החזרה של כל הודעה.',
 },
 {
 question: 'איך עובדות תגיות השדות במייל?',
 answer: 'עורך המייל משתמש באזכורי שדות. בזמן השליחה Formy מחליפה אותם בערכי ההגשה בנושא, בגוף, בשם השולח, ב-Reply-To, ומ-Lite גם ברשימת נמענים. ערך חסר או כתובת לא תקינה עשויים לגרום לדילוג או לשליחה לפחות נמענים.',
 },
 {
 question: 'אפשר לשלוח מייל רק בתנאים מסוימים?',
 answer: 'כן. לאינטגרציה אפשר להגדיר תנאי הפעלה. אם התנאי לא מתקיים, האירוע נרשם כדילוג. התנאי קובע אם המייל נשלח; הוא לא מקצה משימה, לא יוצר רשומה ב-CRM ולא מוכיח שמישהו טיפל בפנייה.',
 },
 {
 question: 'אפשר להפעיל מייל לצד Slack, Google Sheets או Webhook?',
 answer: 'כן. התראת אימייל היא אחד החיבורים ב-Formy ואפשר להפעיל אותה לצד חיבורים אחרים: Google Sheets ו-Webhook בכל המסלולים, ו-Slack מ-Basic. אם צריך CRM או כלי חיצוני ללא מחבר מובנה, השתמשו ב-Webhook או ב-Make ובדקו את המיפוי שם.',
 },
 {
 question: 'אפשר להוסיף לוגו ומיתוג למייל ההתראה?',
 answer: 'מ-Lite זמינים עיצוב התראות והסרת המיתוג של Formy מהטפסים ומהודעות ההתראה. שליחת מיילים משרת משלכם היא יכולת נפרדת ב-Pro וב-Unlimited.',
 },
 {
 question: 'איך בודקים שההגדרה תקינה?',
 answer: 'שולחים הגשת בדיקה עם כתובות אמיתיות ורואים ברשימת האירועים אם ההתראה הצליחה, נכשלה או דולגה. כך בודקים את הנמענים, גוף ההודעה, Reply-To, צירוף PDF והתוצאה בתיבת היעד.',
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
 ogImageAlt: () => `${appName.value} — התראות אימייל לטפסים בעברית: נמענים, PDF ושרת משלכם`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'התראות מייל לטפסים', url: '/features/email-notifications' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'em-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'התראות אימייל לטפסים בעברית: נמענים נוספים מ-Lite ושרת משלכם מ-Pro',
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
 { '@type': 'Thing', name: 'התראות מייל אוטומטיות' },
 { '@type': 'Thing', name: 'מייל אישור ללקוח' },
 { '@type': 'Thing', name: 'שליחת מיילים משרת משלכם' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#software` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'em-software-jsonld',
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
 featureList: routingCapabilities.flatMap((capability) => [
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
 key: 'em-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מגדירים התראות מייל אוטומטיות לטופס ב-${appName.value}`,
 description: 'תהליך 4 שלבים להגדרת התראת אימייל בטופס, כולל נמענים, תוכן, PDF אופציונלי ושליחה משרת משלכם מ-Pro.',
 inLanguage: 'he-IL',
 totalTime: 'PT10M',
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
 key: 'em-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#notification-types`,
 name: 'סוגי התראות מייל אוטומטיות ב-Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: notificationTypes.length,
 itemListElement: notificationTypes.map((notification, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: notification.title,
 description: notification.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'em-usecases-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#use-cases`,
 name: 'שימושים נפוצים בהתראות מייל מטפסים',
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
 key: 'em-faq-jsonld',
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
