<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">טפסי תשלום</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · טפסי תשלום בעברית
 </p>
 <h1
 id="pf-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 טופס תשלום בעברית &mdash; זמינות, זכאות ומגבלות לפני שמתחילים
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 צריכים לאסוף פרטים עבור הרשמה בתשלום או מקדמה? אפשר להתחיל מטופס הרשמה בעברית.
 <template v-if="paymentsEnabled === true">גביית כסף בתוך הטופס היא יכולת נפרדת: היא דורשת חיבור Stripe זמין וחשבון עסק זכאי, ואינה מבטיחה סליקה לעסק ישראלי או זיכוי לחשבון בנק בישראל.</template>
 <template v-else>גביית כסף בתוך הטופס אינה זמינה כעת באתר; את התשלום אפשר לגבות בעמוד התשלום של העסק.</template>
 </p>
 <div id="eligibility" class="mt-6 rounded-lg border border-brand-200 bg-white p-5" aria-labelledby="pf-eligibility-heading">
 <h2 id="pf-eligibility-heading" class="text-lg font-bold text-ink-950">לפני פתיחת חשבון לצורך גבייה</h2>
 <p data-testid="payment-availability" class="mt-2 font-semibold text-ink-800">{{ paymentAvailability }}</p>
 <p class="mt-3 text-sm leading-7 text-ink-700">
 מדינת הלקוח, מטבע החיוב, מדינת הישות העסקית ומדינת חשבון הבנק הם דברים שונים. בחירת ILS או תשלום בכרטיס ישראלי אינם אישור לזכאות העסק או לזיכוי בשקלים בישראל.
 </p>
 <p class="mt-3 text-sm leading-7 text-ink-700">
 ישראל אינה מופיעה ברשימת המדינות של Stripe Payments שנבדקה ב-<time datetime="2026-11-20">20 בנובמבר 2026</time>. Stripe מתעדת גם הסדרי Express ו-Custom הכוללים את ישראל בתנאים מסוימים; אין להסיק מכך שהם זמינים בחיבור OAuth לחיוב ישיר המתואר כאן. יש לבדוק את הישות העסקית, סוג החשבון ואפשרויות הזיכוי מול Stripe לפני התחייבות ללקוחות.
 </p>
 <p class="mt-3 text-sm leading-7">
 מקורות:
 <a href="https://stripe.com/global" class="font-semibold text-brand-700 underline">מדינות Stripe Payments</a>,
 <a href="https://docs.stripe.com/connect/accounts" class="font-semibold text-brand-700 underline">סוגי חשבונות Connect</a>,
 <a href="https://docs.stripe.com/payments/currencies/settlement-payouts" class="font-semibold text-brand-700 underline">מטבעות וזיכויים</a>.
 </p>
 </div>
 <div class="mt-8 flex flex-wrap items-center gap-3">
 <NuxtLink
 :to="primaryCta.to"
 class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
 >
 {{ primaryCta.label }}
 <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
 </NuxtLink>
 <NuxtLink
 :to="{ path: '/templates/types/payment_forms', state: { ref: 'features_payment_forms' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות טפסי תשלום בעברית
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="נושאים במדריך">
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
 height="690"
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
 aria-labelledby="pf-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">הרשמה ותשלום הם שלבים נפרדים</p>
 <h2 id="pf-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה אפשר להכין בטופס, ומה צריך לאמת לפני גבייה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 טופס הרשמה מרכז פרטי קשר, בחירת שירות ושאלות מקדימות גם בלי תשלום מובנה. התיאור שלהלן מסביר את חיבור Stripe כאשר הוא מופעל ובהתאם לזכאות החשבון; תבנית, מנוי Formy או חשבון Stripe לבדם אינם הוכחה שאפשר לגבות ולזכות את העסק.
 </p>
 <p v-if="paymentsEnabled !== true" class="mt-4 text-base leading-7 text-ink-600" data-testid="pf-pay-elsewhere">
 בינתיים גובים בעמוד התשלום של העסק: מוסיפים אליו קישור בהודעת התודה של הטופס, בכל מסלול, או מגדירים הפניה אוטומטית אליו אחרי השליחה, מ-Lite. את חשבונית המס אפשר להפיק במורנינג מתגובה שהושלמה, בחיבור שזמין מ-Basic. ומספר כרטיס לא נכנס לטופס: Formy דוחה תשובה בשדה טקסט שיש בה מספר כרטיס אשראי, והמשיב רואה הודעה שאין להזין בטופס מספר כרטיס.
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

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="pf-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הרשמה, הזמנה ומקדמה &mdash; מתחילים בהגדרת הצורך
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לקורס, סדנה או פגישת ייעוץ אפשר לאסוף בקשות מסודרות כבר עכשיו. אם נדרשת גבייה בתוך הטופס, בדקו קודם את הזמינות והזכאות. אם נדרשת סליקה לעסק ישראלי שאינה נתמכת בחיבור שלכם, יש לבחור פתרון גבייה מתאים בנפרד.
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

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">היכולות בטפסי תשלום</p>
 <h2 id="pf-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 היקף חיבור Stripe, כאשר הוא זמין לחשבון זכאי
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

 <!-- Pricing & fees -->
 <section
 id="fees"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-fees-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">עלויות ועמלות</p>
 <h2 id="pf-fees-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כמה עולה לקבל תשלום דרך טופס Formy?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מנוי Formy ועסקאות שהלקוחות משלמים לעסק שלכם הם חיובים שונים. עמלות עיבוד, המרה וזיכוי תלויות במדינת החשבון ובהסכם עם הספק. אין כאן תעריף סליקה ישראלי מובטח או התחייבות למטבע ולחשבון הבנק שבהם יתקבל הכסף.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 לפני גבייה, בדקו את תנאי החשבון והפלטפורמה ואת <a href="https://stripe.com/pricing" class="text-brand-700 underline">תמחור Stripe</a>. פתיחת מנוי Formy אינה פותחת זכאות אצל ספק התשלומים.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in feesPoints"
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

 <!-- Security & compliance -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-security-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אבטחה ואחריות העסק</p>
 <h2 id="pf-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 Stripe Elements מצמצם טיפול בפרטי כרטיס &mdash; לא מבטל אחריות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 בחיבור המתואר, הקלדת הכרטיס נעשית ב-Stripe Elements ולא בשדה טקסט רגיל. לפי <a href="https://docs.stripe.com/security/guide" class="text-brand-700 underline">הנחיות האבטחה של Stripe</a>, PCI הוא אחריות משותפת והעסק נדרש לבדוק ולהצהיר על התאמתו. שימוש ברכיב תשלום או באימות 3D Secure אינו אישור משפטי, פטור מ-PCI או הבטחה למניעת הכחשות עסקה.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="item in securityItems"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-base font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
 <h2 id="pf-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 ארבע בדיקות לפני שמציעים ללקוחות תשלום בטופס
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

 <!-- Comparison -->
 <section
 id="compare"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-compare-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="pf-compare-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איך לבחור בין טופס, קישור תשלום וחנות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 קישור תשלום שמתארח אצל ספק מתאים יכול להיות פתרון מאובטח. הבחירה תלויה בזכאות העסק, במידע שצריך לאסוף ובאופן התאמת ההזמנה לתשלום. אין לשלוח או לבקש מספרי כרטיס במייל, בהודעות או בשדות טקסט בטופס.
 </p>
 </div>
 <div class="mt-10 overflow-hidden rounded-lg border border-ink-100 bg-white shadow-sm">
				<table class="w-full text-start [&_th]:text-start text-sm">
 <caption class="sr-only">השוואה בין טופס תשלום ב-Formy לבין דרכים אחרות לגביית תשלום</caption>
 <thead class="bg-surface-sunken/60 text-ink-700">
 <tr>
 <th scope="col" class="px-4 py-3 font-semibold">קריטריון</th>
 <th scope="col" class="px-4 py-3 font-semibold">טופס תשלום ב-Formy</th>
 <th scope="col" class="px-4 py-3 font-semibold">קישור תשלום ידני</th>
 <th scope="col" class="px-4 py-3 font-semibold">חנות אונליין מלאה</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100 text-ink-700">
 <tr v-for="row in comparison" :key="row.criterion">
					  <th scope="row" class="px-4 py-3 text-end font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 text-emerald-700">{{ row.formy }}</td>
 <td class="px-4 py-3">{{ row.manual }}</td>
 <td class="px-4 py-3">{{ row.shop }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 </div>
 </section>

 <!-- Templates -->
 <section
 id="templates"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="pf-templates-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תבניות טפסי תשלום</p>
 <h2 id="pf-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 להתחיל מתבנית טופס תשלום מוכנה בעברית במקום מסך ריק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 התבניות הן נקודת פתיחה לאיסוף פרטים. הן אינן מבטיחות שדה תשלום פעיל, חשבון מחובר או גבייה מוצלחת. בדקו את מבנה התבנית והורידו הוראות תשלום שאינן מתאימות לתהליך שלכם לפני פרסום.
 </p>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
 <li
 v-for="template in paymentTemplates"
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

 <!-- Related -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="pf-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="pf-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="pf-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="pf-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על טפסי תשלום ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="pf-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="pf-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מתחילים מטופס הרשמה, בלי להבטיח גבייה שטרם הוגדרה
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 אפשר להכין טופס לאיסוף פרטים גם בלי סליקה. גבייה בתוך הטופס דורשת זמינות, זכאות ובדיקה נפרדת; אישור שליחת הטופס אינו אישור שהכסף התקבל.
 </p>
 <p class="mt-3 text-sm leading-7 text-white/90">{{ paymentAvailability }}</p>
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
 :to="{ name: 'pricing', state: { ref: 'features_payment_forms_final' } }"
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
import { isNoindexedMarketingPath } from '~/lib/seo/indexability-contract.js'
definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const paymentsEnabled = useFeatureFlagRef('payments.enabled', false)
const paymentAvailability = computed(() => paymentsEnabled.value === true
 ? 'חיבור התשלום מופעל באתר, אך גבייה מחייבת חשבון עסק זכאי ואימות אפשרויות החיוב והזיכוי מול Stripe.'
 : 'גבייה בתוך הטופס אינה זמינה כעת באתר. אפשר לאסוף בטופס את פרטי ההרשמה ולשלוח את הלקוח לעמוד התשלום של העסק, בקישור בהודעת התודה בכל המסלולים או בהפניה אוטומטית מ-Lite. פתיחת חשבון או שדרוג מסלול אינם מפעילים סליקה.')

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/payment-forms` : '/features/payment-forms'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/payment-forms']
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
 return { to: { name: 'forms-create', query: { ref: 'features_payment_forms' } }, label: 'יצירת טופס הרשמה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_payment_forms' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_payment_forms' } }, label: 'יצירת טופס הרשמה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_payment_forms_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_payment_forms_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-26'

const seoTitle = computed(() => `טופס תשלום בעברית — זמינות וזכאות העסק | ${appName.value}`)
const seoDescription = computed(() => paymentsEnabled.value === true
 ? 'טופס תשלום בעברית: חיבור Stripe מחייב זכאות עסק וחשבון מתאים. ILS אינו אישור לזיכוי בישראל. מדריך לתשלום חד-פעמי, אישורים ומגבלות.'
 : 'גבייה בתוך טופס Formy אינה זמינה כעת באתר. מדריך לזכאות עסק ב-Stripe, ההבדל בין ILS לזיכוי בישראל, ותכנון הרשמה ללא גבייה.')
const seoKeywords = 'טופס תשלום, טופס תשלום בעברית, טופס הרשמה עם תשלום, זכאות עסק Stripe, מטבע חיוב וזיכוי, טופס הרשמה'

const heroProof = [
 'זכאות העסק',
 'מטבע חיוב לעומת זיכוי',
 'אישור תשלום לעומת מסמך מס',
]

const sectionNav = [
 { id: 'eligibility', label: 'זמינות וזכאות' },
 { id: 'overview', label: 'סקירה' },
 { id: 'use-cases', label: 'שימושים' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'fees', label: 'עמלות' },
 { id: 'security', label: 'אבטחה' },
 { id: 'workflow', label: 'איך זה עובד' },
 { id: 'compare', label: 'השוואה' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-credit-card',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'איסוף פרטי ההרשמה',
 description: 'אפשר לאסוף פרטי קשר ובחירת שירות בלי גבייה. הציגו לממלא מה קרה אחרי השליחה ומה עדיין דורש אישור.',
 },
 {
 icon: 'i-lucide-banknote',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'חשבון העסק ומסלול הזיכוי',
 description: 'החיבור המתואר יוצר חיוב ישיר בחשבון Stripe המחובר. יש לבדוק זכאות לחיוב, זכאות לזיכוי והגדרות בנק; אין הבטחה לזיכוי בישראל.',
 },
 {
 icon: 'i-lucide-calculator',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'סכום ומטבע מפורשים',
 description: 'בחיבור זמין אפשר להגדיר סכום קבוע או להפנות לשדה סכום מתאים. ודאו שהסכום והמטבע תואמים לשירות ולחשבון העסק.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'הקלדת כרטיס רק ברכיב תשלום',
 description: 'Stripe Elements מיועד להזנת כרטיס. אל תשתמשו בשדה טקסט, בהערות או בקובץ מצורף כדי לאסוף פרטי אשראי.',
 },
 {
 icon: 'i-lucide-mail-check',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'אישורים שונים לתהליכים שונים',
 description: 'מייל על הגשת טופס, אישור תשלום מ-Stripe ומסמך מס הם שלושה דברים שונים. יש להגדיר ולבדוק כל אחד בנפרד.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'מעקב לפי מקור המידע',
 description: 'הגשות נשמרות ב-Formy. את מצב העסקה, הזיכוי וההחזרים בודקים ב-Stripe; אוטומציה על הגשת טופס אינה מערכת להתאמת החזרים.',
 },
]

const useCases = [
 {
 label: 'בקשת שירות ומקדמה',
 description: 'אספו את פרטי השירות והלקוח. אם העבודה מותנית במקדמה, ודאו במערכת התשלומים שהתקבלה לפני תחילת העבודה.',
 },
 {
 label: 'הרשמה לקורס, סדנה או אירוע בתשלום',
 description: 'רכזו פרטי משתתף ותנאי הרשמה. גבייה בתוך הטופס מותנית בזמינות החיבור ובזכאות העסק, ולא בעצם פתיחת ההרשמה.',
 },
 {
 label: 'טופס תרומה לעמותה או מלכ"ר',
 description: 'אספו פנייה או כוונת תרומה. זכאות העמותה לגבייה והנפקת מסמכי מס מחייבות בדיקה נפרדת; התבנית אינה אישור לצורכי מס.',
 },
 {
 label: 'הזמנת מוצר או חבילת שירות',
 description: 'הגדירו מוצר, כמות ופרטי קשר. אל תציגו בקשת הזמנה כהזמנה ששולמה ללא אישור ממערכת התשלומים.',
 },
 {
 label: 'בקשה לפגישת ייעוץ',
 description: 'אספו העדפת מועד ונושא לפגישה. אישור זמינות המועד ותשלום הם שלבים נפרדים מבקשת הפגישה.',
 },
 {
 label: 'דמי השתתפות חד-פעמיים',
 description: 'אפשר לתכנן בקשת השתתפות עם סכום ידוע. שדה התשלום המתואר אינו יוצר מנוי או חיוב חוזר אוטומטי.',
 },
 {
 label: 'הזמנה מאירוע, יריד או דוכן',
 description: 'QR יכול להפנות לטופס איסוף פרטים. הוא אינו מפעיל אמצעי תשלום ואינו מחליף בדיקת זכאות לגבייה.',
 },
 {
 label: 'בקשה לתוכן דיגיטלי',
 description: 'לפני מסירת תוכן בתשלום, תכננו כיצד מאמתים תשלום. הודעת תודה על הגשת טופס לבדה אינה הוכחה לכך.',
 },
 {
 label: 'תשלום עבור שירותי תיירות, אירוח ודברי מתיקה',
 description: 'אספו בקשת הזמנה ופרטי שירות. הציגו בנפרד את תנאי האישור, התשלום והביטול המתאימים לעסק.',
 },
]

const capabilities = [
 {
 title: 'שדה תשלום בכרטיס אשראי',
 description: 'כאשר החיבור זמין והחשבון זכאי, שדה התשלום משתמש ב-Stripe Elements ובחיוב ישיר בחשבון המחובר.',
 bullets: [
 'סוגי הכרטיסים תלויים במדינת החשבון ובהגדרות Stripe',
 'הקלדת כרטיס ב-Stripe Elements, לא בשדה טקסט',
 'Stripe עשויה לדרוש אימות נוסף, לרבות 3D Secure',
 ],
 },
 {
 title: 'סכום החיוב',
 description: 'כאשר החיבור זמין, הגדירו סכום קבוע או שדה סכום מתאים ובדקו את התוצאה לפני פרסום.',
 bullets: [
 'סכום קבוע למוצר או לחבילה',
 'קישור לשדה סכום שהוגדר בטופס',
 'בדיקת סכומים חסרים, שגויים ואפסיים',
 ],
 },
 {
 title: 'תשלום חד-פעמי',
 description: 'החיבור, כאשר הוא זמין, יוצר PaymentIntent עבור התשלום; הוא אינו יוצר מנוי Stripe.',
 bullets: [
 'ללא הבטחה לחיובים חוזרים',
 'ללא Bit או PayPal מובנים בשדה זה',
 'מנוי Formy נפרד מתשלום לקוח לעסק',
 ],
 },
 {
 title: 'תשלום בשקלים ובמטבעות נוספים',
 description: 'כאשר החיבור זמין, ILS מופיע ברשימת מטבעות החיוב, אך אינו ברירת מחדל לעסק ישראלי ואינו אישור לזיכוי בישראל.',
 bullets: [
 'יש לבחור מטבע שהחשבון ואמצעי התשלום תומכים בו',
 'הצגת מטבע ברור לצד הסכום בטופס',
 'מטבע הזיכוי והמרות נקבעים לפי תנאי חשבון Stripe',
 ],
 },
 {
 title: 'אבטחה ואחריות',
 description: 'רכיב תשלום מתארח מפחית טיפול ישיר בפרטי אשראי, אך אינו אישור לעמידה בכל דין.',
 bullets: [
 'בדיקת חובות PCI מול Stripe',
 'איסוף רק המידע הנדרש בטופס',
 'בדיקת הרשאות וגישה להגשות',
 ],
 },
 {
 title: 'הגשה, אישור והחזר',
 description: 'יש להפריד בין הגשת הטופס לבין מצב העסקה אצל הספק.',
 bullets: [
 'אוטומציות הגשה: Google Sheets ו-Webhooks בכל המסלולים, Slack מ-Basic, לפי ההגדרות של כל טופס',
 'אישור תשלום במייל תלוי בהגדרות Stripe',
 'בדיקת החזרים ומצבם בלוח Stripe',
 ],
 },
]

const feesPoints = [
 {
 title: 'מנוי Formy',
 description: 'התשלום על שימוש במערכת נפרד מהכסף שמשיבים משלמים לעסק. Paddle במסך רכישת מנוי אינו חיבור סליקה לטפסי העסק.',
 },
 {
 title: 'עמלות העסקאות',
 description: 'בדקו את תעריף העיבוד ואת תנאי הפלטפורמה בחשבון בפועל. סוג העסקה, המדינה והסכם החשבון עשויים להשפיע על המחיר.',
 },
 {
 title: 'המרות וזיכויים',
 description: 'חיוב ב-ILS אינו מבטיח זיכוי ב-ILS. בדקו מראש בנק נתמך, מטבע זיכוי, זמני העברה ועמלות המרה או העברה.',
 },
 {
 title: 'בדיקת מצב העסקה',
 description: 'מזהה PaymentIntent בהגשה מאפשר לפתוח את העסקה ב-Stripe. הוא אינו הוכחה לזיכוי בנקאי או לדוח כספי מותאם להחזרים.',
 },
]

const securityItems = [
 {
 title: 'אחריות משותפת ב-PCI',
 description: 'Stripe Elements מצמצם את היקף הטיפול בפרטי כרטיס. על העסק לבדוק את דרישות PCI ואת ההצהרה השנתית הנדרשת ממנו.',
 },
 {
 title: 'אימות 3D Secure 2',
 description: 'Stripe עשויה לבקש אימות של בעל הכרטיס. אין בכך הבטחה למניעת הונאה, הכחשת עסקה או הצלחת כל תשלום.',
 },
 {
 title: 'ניהול גישה',
 description: 'בדקו מי רשאי לקרוא הגשות ומי מנהל את חשבון Stripe. חיבור OAuth מעניק לפלטפורמה הרשאות API בחשבון המחובר.',
 },
 {
 title: 'ללא פרטי כרטיס בשדות חופשיים',
 description: 'אין לבקש מספר כרטיס או CVV בהערות, במייל או בקובץ. Formy דוחה תשובה בשדה טקסט שיש בה מספר כרטיס אשראי, כדי שהמספר לא יישמר בתגובה, במייל או ב-PDF.',
 },
 {
 title: 'הפרדת מצבי תשלום',
 description: 'עסקה בעיבוד אינה כסף שהתקבל בבנק. בדקו ב-Stripe הצלחה, כישלון, זיכוי והחזר, בלי להסתמך רק על הגשת הטופס.',
 },
 {
 title: 'פרטיות ומסמכי מס',
 description: 'התאימו הודעת פרטיות, מדיניות החזר ומסמכי מס לצורכי העסק עם בעלי מקצוע מתאימים. יכולת תוכנה לבדה אינה אישור לעמידה בדין.',
 },
]

const workflowSteps = [
 {
 title: 'בודקים זמינות וזכאות',
 description: 'ודאו שהחיבור זמין וש-Stripe מאשרת את הישות העסקית, סוג החשבון, החיוב והזיכוי. אל תפרסמו הבטחת גבייה לפני הבדיקה.',
 },
 {
 title: 'מכינים את טופס ההרשמה',
 description: 'מגדירים פרטי שירות, סכום ותנאי ביטול. אפשר לאסוף פרטים בלי גבייה; שדה תשלום מוסיפים רק כשהחיבור זמין והחשבון מתאים.',
 },
 {
 title: 'בודקים בסביבת בדיקה מאושרת',
 description: 'לפני פרסום בודקים הצלחה, כישלון, ניסיון חוזר, החזר ואישור תשלום במצב בדיקה בלבד. תצוגה מקדימה לבדה אינה הוכחה שהחיוב עובד.',
 },
 {
 title: 'מפרסמים רק את מה שאומת',
 description: 'הציגו ללקוח במדויק מה נשלח, מה שולם ומה עדיין ממתין לאישור. אם הגבייה אינה זמינה, פרסמו טופס הרשמה ללא הבטחת תשלום.',
 },
]

const comparison = [
 {
 criterion: 'התאמה לעסק ולבנק',
 formy: 'חיבור זמין וחשבון Stripe זכאי נדרשים',
 manual: 'תלוי בספק הקישור ובהסכם העסק',
 shop: 'תלוי בספק הסליקה ובחיבור לחנות',
 },
 {
 criterion: 'איסוף פרטי הרשמה',
 formy: 'שדות טופס הניתנים להתאמה',
 manual: 'בדקו אילו פרטים הקישור אוסף',
 shop: 'בדקו את שדות ההזמנה הזמינים',
 },
 {
 criterion: 'בדיקת תשלום והחזרים',
 formy: 'הגשה ב-Formy ועסקה ב-Stripe',
 manual: 'במערכת ספק התשלומים',
 shop: 'בדקו את הסנכרון בין החנות לספק',
 },
 {
 criterion: 'מסמכי מס וחובות העסק',
 formy: 'דורשים הגדרה ובדיקה נפרדת',
 manual: 'תלוי בשירות ובתנאי העסק',
 shop: 'תלוי במערכת ובתוספים שהוגדרו',
 },
]

const paymentTemplates = [
 {
 label: 'מאגר טפסי תשלום בעברית',
 description: 'תבניות לתכנון הזמנות והרשמה; בדקו את המבנה והזכאות לגבייה לפני שימוש.',
 to: { path: '/templates/types/payment_forms', state: { ref: 'features_payment_forms_templates' } },
 },
 {
 label: 'טופס תרומה לעמותה',
 description: 'נקודת פתיחה לאיסוף פרטי תורם; אינה אישור לגבייה או להנפקת מסמך מס.',
 to: '/templates/types/payment_forms',
 },
 {
 label: 'טופס הזמנת מוצר',
 description: 'איסוף בחירת מוצר, כמות ופרטי משלוח, בנפרד מאימות התשלום.',
 to: '/templates/types/order_forms',
 },
 {
 label: 'טופס הרשמה לקורס בתשלום',
 description: 'איסוף פרטי משתתף לקורס או לסדנה; תשלום מותנה בחיבור זמין וחשבון זכאי.',
 to: '/templates/types/registration_forms',
 },
 {
 label: 'תבנית הצעת מחיר',
 description: 'פירוט השירות והסכום המוצע. אישור הצעת מחיר אינו אישור שהתקבלה מקדמה.',
 to: '/templates/price-quote-form-template',
 },
]

const relatedLinks = [
 {
 label: 'יכולות Formy — סקירה מלאה',
 description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית במקום אחד.',
 to: { name: 'features' },
 },
 {
 label: 'חתימה דיגיטלית בטפסים',
 description: 'למקרים שבהם נחוץ גם אישור מסמך; חתימה אינה תנאי לכל טופס הרשמה או תשלום.',
 to: '/features/digital-signature',
 },
 {
 label: 'חיבור טופס למורנינג (חשבונית ירוקה)',
 description: 'איך מפיקים במורנינג חשבונית מס או מסמך נתמך אחר מתגובה שהושלמה. החיבור זמין ב-Formy מ-Basic.',
 to: '/features/morning-integration',
 },
 {
 label: 'טפסים מרובי עמודים',
 description: 'מחלקים טופס ארוך לשלבים לפי צורכי איסוף המידע.',
 to: '/features/multi-step-forms',
 },
 {
 label: 'שיתוף טופס עם קוד QR',
 description: 'QR מפנה לטופס; הוא אינו מפעיל סליקה.',
 to: '/features/qr-code-forms',
 },
 {
 label: 'מאגר תבניות טפסים',
 description: 'תבניות מוכנות בעברית לעוסקים, חברות, עמותות ומוסדות חינוך בישראל.',
 to: { name: 'templates', state: { ref: 'features_payment_forms_related' } },
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'חיבור הגשות למערכות המשך: Google Sheets ו-Webhooks בכל המסלולים, Slack מ-Basic.',
 to: { name: 'integrations' },
 },
 {
 label: 'מחירים ומסלולים',
 description: 'מסלולי שימוש ב-Formy, בנפרד מזכאות העסק לגבייה ומעמלות ספק התשלומים.',
 to: { name: 'pricing', state: { ref: 'features_payment_forms_related' } },
 },
]

const faqItems = computed(() => [
 {
 question: 'האם אפשר להתחיל לגבות באתר עכשיו?',
 answer: paymentAvailability.value,
 },
 {
 question: 'איזה אמצעי תשלום אפשר לקבל דרך טופס Formy?',
 answer: 'החיבור המתואר מיועד לתשלום חד-פעמי בכרטיס דרך Stripe, כשהיכולת זמינה והחשבון זכאי. סוגי הכרטיסים והמטבעות תלויים בחשבון ובמדינתו. Bit ו-PayPal אינם אמצעי תשלום מובנים בשדה זה.',
 },
 {
 question: 'איך מחברים את Formy ל-Stripe?',
 answer: 'תחילה בודקים שהיכולת זמינה ושחשבון העסק מתאים. בחיבור הזמין מוסיפים שדה תשלום ובוחרים חשבון שמחובר דרך OAuth. השלמת החיבור אינה לבדה אישור ש-Stripe מאפשרת חיובים או זיכויים; יש לבדוק דרישות פתוחות והגדרות חשבון מול Stripe.',
 },
 {
 question: 'האם אפשר לקבל זיכוי לחשבון בנק בישראל?',
 answer: 'אין כאן הבטחה לזיכוי בישראל. מדינת הישות העסקית, סוג חשבון Stripe, מסלול החיוב, מדינת הבנק ומטבע הזיכוי חייבים להתאים לתנאי Stripe. החיבור המתואר משתמש ב-OAuth ובחיוב ישיר בחשבון המחובר; הסדרי Express או Custom שבהם Stripe מציינת את ישראל אינם הוכחה שהם זמינים דרך חיבור זה.',
 },
 {
 question: 'אילו עלויות צריך לבדוק?',
 answer: 'בדקו בנפרד מנוי Formy, תנאי הפלטפורמה בחשבון Stripe, עמלות עיבוד, המרת מטבע וזיכוי. אין בדף זה תעריף ישראלי מובטח או התחייבות להיעדר עמלות נוספות. Paddle לרכישת מנוי Formy אינו ספק גבייה שהופעל עבור טפסי העסק.',
 },
 {
 question: 'האם Stripe Elements פוטר את העסק מחובות PCI?',
 answer: 'לא. רכיב התשלום מצמצם טיפול ישיר בפרטי כרטיס, אך PCI נשאר אחריות משותפת והעסק צריך לבדוק את הדרישות וההצהרה השנתית. 3D Secure אינו הבטחה למניעת הכחשת עסקה, והיכולת אינה אישור לעמידה בחוקי פרטיות או בדיני מס.',
 },
 {
 question: 'אפשר לקבל תשלום בשקלים, ולקבוע סכום משתנה?',
 answer: 'כאשר החיבור זמין, ILS קיים ברשימת מטבעות החיוב, בכפוף לתמיכת חשבון Stripe ואמצעי התשלום. יש לבחור מטבע וסכום במפורש, או להפנות לשדה סכום מתאים. ILS אינו אישור לזכאות עסק ישראלי או לזיכוי בשקלים, ואינו ברירת המחדל המובטחת לעסק בישראל.',
 },
 {
 question: 'מה קורה אם תשלום נכשל או הכרטיס נדחה?',
 answer: 'כאשר תשלום נדרש נכשל, השליחה הסופית של הטופס נעצרת ומוצגת שגיאה. אין הבטחה שנוצרת הגשה שמורה במצב המתנה לתשלום. שמירה חלקית (מ-Basic) היא יכולת נפרדת, ויש לבדוק את מצב העסקה ב-Stripe לפני ניסיון נוסף או טיפול ידני.',
 },
 {
 question: 'מה ההבדל בין אישור תשלום, אישור הגשה ומסמך מס?',
 answer: 'אישור תשלום של Stripe תלוי בהצלחת העסקה, בכתובת האימייל ובהגדרות החשבון המחובר; אין הבטחה למשלוח מיידי או בעברית. מייל אישור הגשה מ-Formy הוא נפרד. אישור Stripe אינו בהכרח חשבונית מס או קבלה תקפה בישראל. Formy עצמה לא מפיקה קבלות; מ-Basic יש ב-Formy חיבור לחשבונית ירוקה (Morning) שמפיק חשבונית מס, אבל אחרי שמחברים חשבון Morning הוא עדיין מחייב הגדרה ובדיקה משלו.',
 },
 {
 question: 'אפשר לחבר את התשלום ל-CRM, ל-Google Sheets או לסיסטם פנימי?',
 answer: 'אפשר לחבר הגשות לאינטגרציות בהגדרות הטופס: Google Sheets ו-Webhooks בכל המסלולים, ו-Slack מ-Basic. אירוע הגשה אינו אישור לזיכוי בנקאי, והאוטומציה אינה מבטיחה עדכון בעקבות החזר או הכחשת עסקה. יש לתכנן התאמה מול נתוני Stripe בנפרד.',
 },
 {
 question: 'אפשר להחזיר תשלום ללקוח (Refund) דרך Formy?',
 answer: 'ניהול ההחזר נעשה ב-Stripe, ולא באמצעות כפתור החזר ב-Formy. אפשר לפתוח משם את העסקה לפי מזהה התשלום בהגשה. החזר עשוי להיות בהמתנה או להיכשל; אין כאן הבטחה לסנכרון אוטומטי של מצב ההחזר אל ההגשה.',
 },
 {
 question: 'האם חייבים תשלום מובנה כדי להשתמש בטופס הרשמה?',
 answer: 'לא. אפשר לאסוף פרטי הרשמה בלי גבייה. אם משתמשים בפתרון תשלום נפרד שמתאים לעסק, צריך לתכנן כיצד מתאימים בינו לבין ההרשמה ולא להציג שליחת טופס כאישור תשלום.',
 },
 {
 question: 'האם שדרוג מסלול מפעיל גבייה או תשלומים חוזרים?',
 answer: 'לא. מסלול Formy אינו מחליף חיבור זמין וחשבון עסק זכאי. שדה התשלום המתואר הוא לתשלום חד-פעמי ואינו יוצר מנוי או חיוב חוזר. טפסי הרשמה ללא גבייה זמינים גם במסגרת המסלול החינמי.',
 },
])

useOpnSeoMeta({
 // Out of the index until the feature is available (NOINDEXED_MARKETING_PAGES).
 ...(isNoindexedMarketingPath('/features/payment-forms') ? { robots: 'noindex, follow' } : {}),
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
 ogImageAlt: () => `${appName.value} — מדריך לזמינות וזכאות בגביית תשלום בטופס`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'טפסי תשלום', url: '/features/payment-forms' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'pf-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'טופס תשלום בעברית — זמינות, זכאות ומגבלות לפני שמתחילים',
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
 { '@type': 'Thing', name: 'טפסי תשלום' },
 { '@type': 'Thing', name: 'גביית תשלום אונליין' },
 { '@type': 'Thing', name: 'סליקה בכרטיס אשראי' },
 { '@type': 'Thing', name: 'Stripe' },
 ],
 mentions: paymentTemplates.map((template) => ({
 '@type': 'CreativeWork',
 name: template.label,
 url: seoOrigin.value ? `${seoOrigin.value}${typeof template.to === 'string' ? template.to : template.to.path}` : (typeof template.to === 'string' ? template.to : template.to.path),
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pf-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: 'איך בודקים התאמה לתשלום בטופס',
 description: 'בדיקות זמינות, זכאות ותהליך לפני פרסום גבייה; אין התחייבות לזמן הפעלה או לזיכוי בישראל.',
 inLanguage: 'he-IL',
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
 key: 'pf-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות טפסי תשלום ב-Formy',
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
 key: 'pf-template-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#payment-templates`,
 name: 'תבניות טופסי תשלום מומלצות בעברית',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: paymentTemplates.length,
 itemListElement: paymentTemplates.map((template, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: template.label,
 description: template.description,
 url: seoOrigin.value
 ? `${seoOrigin.value}${typeof template.to === 'string' ? template.to : template.to.path}`
 : (typeof template.to === 'string' ? template.to : template.to.path),
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'pf-faq-jsonld',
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
