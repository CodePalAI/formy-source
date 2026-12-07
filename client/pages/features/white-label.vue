<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">White Label לטפסים</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · White Label למותגים, סוכנויות וארגונים
 </p>
 <h1
 id="wl-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 {{ heroTitle }}
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 {{ heroLead }}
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
 :to="{ name: 'pricing', state: { ref: 'features_white_label' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 יכולות White Label לפי המסלול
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
 height="962"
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

 <!-- Overview / Definition -->
 <section
 id="overview"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מה זה White Label בטפסים</p>
 <h2 id="wl-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 הסרת מיתוג Formy והחלפתו במיתוג שלכם — בעברית ובשם העסק
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 <strong>White Label לטפסים</strong> (בעברית: "תווית לבנה" או "מותג פרטי") הוא מצב שבו מערכת SaaS פועלת ברקע, אבל המשתמש הסופי פוגש בעיקר את המותג של החברה שמשתמשת בה. {{ overviewScope }}
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 שימושי לסוכנויות דיגיטל ושיווק שמוכרות טפסים כשירות ללקוחות שלהן, לחברות אנטרפרייז שצריכות טפסים במיתוג הארגוני, ולעסקים שרוצים שהלקוח יפגוש <strong>את המותג שלהם</strong> ולא את כלי הטפסים.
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

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות White Label</p>
 <h2 id="wl-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 נקודות המגע שבהן הלקוח פוגש את המותג שלכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 {{ capabilitiesIntro }}
 </p>
 </div>
 <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="capability in capabilities"
 :key="capability.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', capability.accentClass]" aria-hidden="true">
 <UIcon :name="capability.icon" class="h-5 w-5" />
 </div>
 <h3 class="mt-4 text-lg font-bold text-ink-950">{{ capability.title }}</h3>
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

 <!-- Custom Domain Spotlight -->
 <section
 v-if="customDomainsEnabled"
 id="custom-domain"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-domain-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">דומיין מותאם</p>
 <h2 id="wl-domain-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 forms.your-brand.co.il במקום הכתובת של Formy
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 כשדומיין מותאם זמין בשירות, אפשר לשלוח ללקוחות קישור כמו <code class="rounded bg-ink-100 px-1.5 py-0.5 text-xs font-mono text-ink-800" dir="ltr">forms.your-brand.co.il/contact</code> במקום הכתובת של Formy. רק הכתובת משתנה: הטופס, ההגדרות וההגשות נשארים אותו דבר.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 את הוראות ה-DNS מקבלים ממפעיל השירות. בדקו את החיבור לפני שמחליפים קישורים שכבר פורסמו.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in domainPoints"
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

 <!-- Branded Emails Spotlight -->
 <section
 id="branded-emails"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-emails-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7 lg:order-2">
 <p class="text-sm font-semibold text-brand-700">שליחת מיילים משרת משלכם</p>
 <h2 id="wl-emails-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מיילים מהכתובת של העסק, דרך שרת הדואר שלכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מייל אישור (מ-Lite) או PDF מצורף תלויים בהגדרות הטופס והתראת האימייל. שליחת מיילים משרת משלכם זמינה ב-Pro וב-Unlimited דרך הגדרות אימייל; SPF, DKIM ו-DMARC מוגדרים אצל ספק הדואר וה-DNS.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 מ-Lite, תבנית המייל יכולה לשאת את הלוגו, הפונט והצבעים שלכם, והתוכן בעברית הוא שלכם. בדקו בפועל מה מופיע בכל סוג מייל לפני שמבטיחים חוויית מותג מלאה ללקוח.
 </p>
 </div>
 <div class="lg:col-span-5 lg:order-1">
 <figure class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-pop">
 <div class="border-b border-ink-100 bg-ink-50/70 px-4 py-3 text-xs font-mono text-ink-600" dir="ltr">
 From: contact@your-brand.co.il<br>
 To: customer@example.com<br>
 Subject: אישור פנייה · your-brand
 </div>
 <div class="p-6 text-sm leading-7 text-ink-700">
 <div class="mb-3 inline-flex h-10 items-center rounded-md bg-brand-600 px-3 text-sm font-bold text-white">[הלוגו שלכם]</div>
 <p>שלום ישראל,</p>
 <p class="mt-2">תודה על פנייתך! קיבלנו את הטופס שלך וניצור איתך קשר בקרוב.</p>
 <p class="mt-2 text-xs text-ink-500">קובץ PDF עם פרטי הפנייה מצורף למייל זה.</p>
 <hr class="my-4 border-ink-100">
 <p class="text-xs text-ink-500">© your-brand · רחוב הברזל 1, תל אביב · 03-1234567</p>
 </div>
 </figure>
 </div>
 </div>
 </section>

 <!-- Setup workflow -->
 <section
 id="setup"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-setup-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תהליך ההפעלה</p>
 <h2 id="wl-setup-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מבחירת המסלול ועד שכל נקודות המגע ממותגות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 {{ setupIntro }}
 </p>
 </div>
 <ol :class="['mt-10 grid gap-6 md:grid-cols-2', workflowSteps.length === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4']">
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

 <!-- Form design. Moved from the former form-branding feature page when it merged here
 (the 4 Nov 2026 verdict, executed 26 Nov 2026). -->
 <section
 id="design"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-design-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-6">
 <p class="text-sm font-semibold text-brand-700">עיצוב הטופס</p>
 <h2 id="wl-design-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 צבע, גופן עברי והתאמה לקמפיין
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 את המראה של הטופס קובעים בלשונית "עיצוב" בעורך, בכל מסלול: סגנון, צבע מודגש, מצב בהיר או כהה, גודל טקסט וגופן. התצוגה המקדימה מראה את הטופס כפי שהמשיב יראה אותו.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600">
 {{ designFonts }}
 </p>
 <h3 class="mt-8 text-lg font-bold text-ink-950">גרסה לכל קמפיין</h3>
 <p class="mt-2 text-base leading-7 text-ink-600">
 כשקמפיין צריך מראה משלו, משכפלים את הטופס ונותנים לעותק רקע, צבע ותמונת כותרת משלו, כך שטופס לקמפיין ממומן נראה אחרת מטופס שנשלח בוואטסאפ. אם רק רוצים לדעת מאיזה קמפיין הגיעה כל תגובה, אפשר להשאיר טופס אחד ולהוסיף לקישור פרמטרי UTM.
 </p>
 <HelpArticleCallout to="/help/set-up-brand-and-letterhead" class="mt-8" />
 </div>
 <div class="lg:col-span-6">
 <figure>
 <picture>
 <CaptureSources
 :jpg="designPanelShot.jpg"
 :webp="designPanelShot.webp"
 sizes="(min-width: 1360px) 616px, (min-width: 1024px) calc(50vw - 66px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(designPanelShot.jpg)"
 :alt="designPanelShot.alt"
 :width="designPanelShot.width"
 :height="designPanelShot.height"
 class="h-auto w-full rounded-lg border border-ink-100 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ designPanelShot.caption }}</figcaption>
 </figure>
 </div>
 </div>
 </section>

 <!-- Use cases -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
 <h2 id="wl-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 למי מתאים White Label של Formy
 </h2>
 </div>
 <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <li
 v-for="useCase in useCases"
 :key="useCase.label"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <div :class="['inline-flex h-9 w-9 items-center justify-center rounded-md', useCase.accentClass]" aria-hidden="true">
 <UIcon :name="useCase.icon" class="h-5 w-5" />
 </div>
 <h3 class="mt-4 text-base font-bold text-ink-950">{{ useCase.label }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
 </li>
 </ul>
 </div>
 </section>

 <!-- Trust / Compliance -->
 <section
 id="trust"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-trust-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אמינות, אבטחה ופרטיות</p>
 <h2 id="wl-trust-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 White Label בלי להתפשר על אבטחה, נגישות ופרטיות
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 גם כשהטופס נושא את המותג שלכם, התשתית מאחוריו היא של Formy, עם אותן הגדרות אבטחה ופרטיות שחלות על כל טופס.
 </p>
 </div>
 <dl class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
 <div
 v-for="point in trustPoints"
 :key="point.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ point.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</dd>
 </div>
 </dl>
 </div>
 </section>

 <!-- Comparison -->
 <section
 id="comparison"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="wl-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="wl-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה בודקים לפני שבוחרים White Label
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לפני שמשדרגים, כדאי לבדוק מה כלול בכל נקודה ובאיזה מסלול. כך זה עובד ב-Formy.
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
 aria-labelledby="wl-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="wl-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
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
 aria-labelledby="wl-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="wl-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על White Label לטפסים ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="wl-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="wl-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים שהטפסים שלכם ייראו וירגישו שלכם — מהטופס ועד ה-PDF?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 {{ finalCtaLead }}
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
 :to="{ name: 'pricing', state: { ref: 'features_white_label_final' } }"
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
import { FEATURE_HERO_SCREENSHOTS, FORM_DESIGN_PANEL_SCREENSHOT } from '~/data/seo/feature-hero-screenshots.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/white-label` : '/features/white-label'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/white-label']
const heroImage = heroShot.jpg
const designPanelShot = FORM_DESIGN_PANEL_SCREENSHOT
const designFonts = 'יש עשרה גופנים עם עברית מלאה. בלי תגים: Rubik (ברירת המחדל), Heebo, Assistant, Noto Sans Hebrew, IBM Plex Sans Hebrew ו-Miriam Libre. עם תגים: Frank Ruhl Libre, David Libre ו-Noto Serif Hebrew. מעוגל: Fredoka. הגופן שבחרתם משמש גם בקובץ ה-PDF של הטופס, ואין אפשרות להעלות גופן פרטי.'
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
 return { to: { name: 'forms-create', query: { ref: 'features_white_label' } }, label: 'יצירת טופס ממותג' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_white_label' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_white_label' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_white_label_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_white_label_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-26'

const seoTitle = computed(() => (customDomainsEnabled.value
 ? `White Label לטפסים: דומיין מ-Basic, מ-Lite בלי קרדיט | ${appName.value}`
 : `White Label לטפסים: מיתוג גם בחינם, מ-Lite בלי קרדיט | ${appName.value}`))
const seoDescription = computed(() => (customDomainsEnabled.value
 ? 'White Label ב-Formy: דומיין מותאם כשהיכולת זמינה בשירות, עמוד תודה ו-PDF ממותגים, הסרת המיתוג של Formy מ-Lite ושליחת מיילים משרת משלכם ב-Pro וב-Unlimited.'
 : 'White Label ב-Formy: לוגו, צבעים ופונט עברי, עמוד תודה ו-PDF ממותגים, הסרת המיתוג של Formy מ-Lite ושליחת מיילים משרת משלכם ב-Pro וב-Unlimited.'))
const seoKeywords = computed(() => [
 'White Label', 'טפסים ממותגים', 'white label forms',
 ...(customDomainsEnabled.value ? ['custom domain', 'דומיין מותאם'] : []),
 'מיתוג טפסים', 'הסרת לוגו Formy', 'white label SaaS', 'מותג פרטי', 'טפסים בעברית למותג', 'סוכנות דיגיטל', 'שליחת מיילים משרת משלכם', 'branded PDF', 'PDF ממותג', 'חוויית מותג', 'אנטרפרייז טפסים', 'פלטפורמת טפסים ישראלית',
].join(', '))

const heroTitle = computed(() => (customDomainsEnabled.value
 ? 'White Label לטפסים: מיתוג בכל מסלול, הסרת קרדיט מ-Lite ודומיין מותאם מ-Basic'
 : 'White Label לטפסים: מיתוג בכל מסלול, הסרת קרדיט מ-Lite ושרת מייל משלכם מ-Pro'))
const heroLead = computed(() => (customDomainsEnabled.value
 ? 'עם Formy אפשר להתאים את חוויית הטופס למותג שלכם: דומיין מותאם כשהיכולת זמינה בשירות, צבעים ולוגו, עמוד תודה ו-PDF ממותגים, והסרת המיתוג של Formy מ-Lite. שליחת מיילים משרת משלכם זמינה ב-Pro וב-Unlimited דרך הגדרות אימייל.'
 : 'עם Formy אפשר להתאים את חוויית הטופס למותג שלכם: צבעים, פונט ולוגו, עמוד תודה ו-PDF ממותגים, והסרת המיתוג של Formy מ-Lite. שליחת מיילים משרת משלכם זמינה ב-Pro וב-Unlimited דרך הגדרות אימייל.'))
const overviewScope = computed(() => (customDomainsEnabled.value
 ? 'ב-Formy זה כולל דומיין מותאם כשהיכולת זמינה בשירות, צבעים ולוגו, PDF ועמוד תודה ממותגים והסרת המיתוג של Formy מ-Lite. מיילים מהדומיין שלכם תלויים בשליחת מיילים משרת משלכם ב-Pro וב-Unlimited.'
 : 'ב-Formy זה כולל צבעים ולוגו, PDF ועמוד תודה ממותגים והסרת המיתוג של Formy מ-Lite. מיילים מהדומיין שלכם תלויים בשליחת מיילים משרת משלכם ב-Pro וב-Unlimited.'))
const capabilitiesIntro = computed(() => (customDomainsEnabled.value
 ? 'White Label טוב הוא לא רק שינוי לוגו. הוא מחבר בין קישור הטופס, צבעים, עמוד תודה, PDF, עיצוב התראות אימייל (מ-Lite) והגדרות דומיין (מ-Basic).'
 : 'White Label טוב הוא לא רק שינוי לוגו. הוא מחבר בין צבעים, עמוד תודה ו-PDF, ומ-Lite גם עיצוב התראות אימייל והתצוגה של הקישור בשיתוף.'))
const setupIntro = computed(() => (customDomainsEnabled.value
 ? 'התהליך מתחיל בבחירת היכולות הדרושות: דומיין מותאם (מ-Basic), מיתוג, הגדרות אימייל (מ-Lite, ושרת משלכם מ-Pro) ולוגו. שאלות על ההגדרה אפשר לשלוח לנו בעברית מטופס יצירת הקשר באתר.'
 : 'התהליך מתחיל בבחירת היכולות הדרושות: מיתוג, הגדרות אימייל (מ-Lite, ושרת משלכם מ-Pro) ולוגו. שאלות על ההגדרה אפשר לשלוח לנו בעברית מטופס יצירת הקשר באתר.'))
const finalCtaLead = computed(() => (customDomainsEnabled.value
 ? 'בוחרים את היכולות הדרושות: הסרת המיתוג של Formy מ-Lite, דומיין מותאם מ-Basic (כשהיכולת זמינה בשירות) ושליחת מיילים משרת משלכם מ-Pro.'
 : 'בוחרים את היכולות הדרושות: הסרת המיתוג של Formy מ-Lite, מעקב המרות מ-Basic ושליחת מיילים משרת משלכם מ-Pro.'))

const heroProof = computed(() => [
 ...(customDomainsEnabled.value ? ['דומיין מותאם מ-Basic, כשהיכולת זמינה בשירות'] : []),
 'שליחת מיילים משרת משלכם ב-Pro ו-Unlimited',
 'הסרת המיתוג של Formy מ-Lite',
 ...(customDomainsEnabled.value ? [] : ['מייל התראה עם הלוגו והצבעים שלכם מ-Lite']),
 'PDF ועמוד תודה ממותגים',
])

const sectionNav = computed(() => [
 { id: 'overview', label: 'סקירה' },
 { id: 'capabilities', label: 'יכולות' },
 ...(customDomainsEnabled.value ? [{ id: 'custom-domain', label: 'דומיין מותאם' }] : []),
 { id: 'branded-emails', label: 'מיילים ממותגים' },
 { id: 'setup', label: 'תהליך הפעלה' },
 { id: 'design', label: 'עיצוב' },
 { id: 'use-cases', label: 'למי זה מתאים' },
 { id: 'trust', label: 'אבטחה ופרטיות' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'faq', label: 'שאלות נפוצות' },
])

const valueProps = computed(() => [
 customDomainsEnabled.value
 ? {
 icon: 'i-lucide-globe',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'דומיין מותאם מ-Basic',
 description: 'דומיין מותאם זמין מ-Basic כשהיכולת זמינה בשירות. את הוראות ה-DNS מקבלים ממפעיל השירות, ובודקים את הכתובת לפני שמשתפים אותה.',
 }
 : {
 icon: 'i-lucide-square-check-big',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'עמוד תודה והפניה',
 description: 'הודעת תודה בעברית שאתם כותבים, או הפניה לעמוד שלכם אחרי השליחה מ-Lite.',
 },
 {
 icon: 'i-lucide-mail',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'שליחת מיילים משרת משלכם מ-Pro',
 description: 'ב-Pro וב-Unlimited אפשר להגדיר שרת מייל של סביבת העבודה. SPF, DKIM ו-DMARC מוגדרים אצל ספק הדואר וה-DNS שלכם.',
 },
 {
 icon: 'i-lucide-eraser',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'הסרת המיתוג של Formy',
 description: 'מ-Lite אפשר להסיר את הקרדיט של Formy מהטופס ומהודעות ההתראה. עמוד תודה, PDF וצבעים ממותגים מוגדרים בנפרד בטופס.',
 },
 {
 icon: 'i-lucide-palette',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מיתוג חזותי',
 description: 'לוגו ותמונת כותרת, צבע ראשי, רקע לעמוד ואחד מעשרה גופנים עבריים בכל טופס. מ-Lite גם favicon, תמונת שיתוף ומיתוג אחד לכל הטפסים, ו-CSS מותאם מ-Pro.',
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
 title: 'PDF ממותג בעברית',
 description: 'כשמפעילים PDF בטופס, כל הגשה מקבלת קובץ בעברית עם הלוגו, תמונת הכותרת ושם הטופס, ואפשר להדפיס אותו בצבע המותג. מ-Lite מוסיפים נייר מכתבים שחוזר בכל עמוד.',
 },
 {
 icon: 'i-lucide-users',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'הרשאות צוות וסוכנות',
 description: 'הזמנת חברי צוות מ-Basic, עם שלושה תפקידים: מנהל, חבר וקריאה בלבד. מ-Pro אפשר לפתוח סביבת עבודה נפרדת לכל לקוח.',
 },
])

const capabilities = computed(() => [
 ...(customDomainsEnabled.value
 ? [{
 icon: 'i-lucide-globe-2',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'דומיין מותאם (Custom Domain)',
 description: 'כשהיכולת זמינה בשירות, קישור הטופס יכול לשבת תחת דומיין שלכם במקום הכתובת של Formy.',
 bullets: [
 'forms.your-brand.co.il או pages.your-brand.com',
 'את הוראות ה-DNS מקבלים ממפעיל השירות',
 'דומיין אחד לסביבת עבודה ב-Basic וב-Pro; בלי תקרה ב-Unlimited',
 'בדיקת הכתובת ב-HTTPS לפני שמחליפים קישורים שפורסמו',
 ],
 }]
 : []),
 {
 icon: 'i-lucide-at-sign',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'דומיין מייל מותאם',
 description: 'ב-Pro וב-Unlimited המיילים יוצאים דרך שרת הדואר שלכם כשהגדרות האימייל של סביבת העבודה מלאות. אימות הדומיין נעשה אצל ספק הדואר שלכם.',
 bullets: [
 'מארח / שרת, פורט, הצפנה, שם משתמש, סיסמה וכתובת השולח בהגדרות אימייל, ב-Pro וב-Unlimited',
 'SPF, DKIM ו-DMARC מוגדרים אצל ספק הדואר וה-DNS',
 'Reply-To לפי הגדרות התראת אימייל',
 'בדיקת מסירה ומוניטין אצל ספק הדואר',
 ],
 },
 {
 icon: 'i-lucide-mail-check',
 accentClass: 'bg-teal-50 text-teal-700 ring-1 ring-teal-100',
 title: 'עיצוב מייל ההתראה',
 description: 'מ-Lite, מייל ההתראה יכול לשאת את הלוגו, הפונט והצבעים שלכם.',
 bullets: [
 'לוגו בראש המייל, מ-Lite',
 'פונט וצבע טקסט',
 'צבע רקע חיצוני ופנימי',
 'בלי הקרדיט של Formy כשהמיתוג הוסר',
 ],
 },
 {
 icon: 'i-lucide-eraser',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'הסרת מיתוג Formy',
 description: 'הסרת המיתוג של Formy זמינה מ-Lite ומסירה את הקרדיט מהטופס ומהודעות ההתראה.',
 bullets: [
 'הסרת הקרדיט מהטופס, מ-Lite',
 'הסרת הקרדיט מהודעות ההתראה',
 'מיתוג עמוד תודה לפי הגדרות הטופס',
 'PDF וצבעים ממותגים לפי ההגדרות',
 ],
 },
 {
 icon: 'i-lucide-palette',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'מיתוג חזותי',
 description: 'התאמת המראה של כל טופס לזהות המותג שלכם.',
 bullets: [
 'לוגו ותמונת כותרת בתוך הטופס',
 'צבע ראשי, מצב בהיר או כהה, רקע לעמוד ורקע שקוף להטמעה',
 'עשרה גופנים בעברית, עם תגים ובלי, שעוברים גם ל-PDF',
 'מיתוג אחד לכל הטפסים ונייר מכתבים ל-PDF, מלייט',
 'CSS וקוד מותאמים מ-Pro',
 ],
 },
 {
 icon: 'i-lucide-square-check-big',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'עמוד תודה (Thank You) מותאם',
 description: 'במקום עמוד גנרי, הלקוח רואה הודעת תודה שכתבתם, או מועבר לעמוד שלכם (מ-Lite).',
 bullets: [
 'הודעת תודה מותאמת בעברית עסקית',
 'הפניה ל-URL שלכם (Redirect) מ-Lite',
 'מעקב המרות עם Google Analytics או Meta Pixel מ-Basic, בהסכמת הממלא',
 'קוד הנחה או קישור להורדה בהודעת התודה',
 ],
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
 title: 'PDF ממותג בעברית',
 description: 'כשמפעילים PDF בטופס, כל הגשה מקבלת קובץ בעברית עם הלוגו שלכם.',
 bullets: [
 'לוגו ותמונת כותרת בראש העמוד הראשון',
 'הדפסה בצבע המותג במקום שחור, אם בוחרים בכך',
 'צירוף למייל או הורדה מעמוד התודה',
 'אפשר לצרף תעודת חתימה בטופס עם חתימה',
 ],
 },
 {
 icon: 'i-lucide-image',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'Favicon ו-OG meta',
 description: 'מ-Lite, גם הקישור עצמו, כשהוא משותף בוואטסאפ ובפייסבוק, מציג את המותג שלכם.',
 bullets: [
 'Favicon מותאם של החברה, מ-Lite',
 'Open Graph image ייעודי לטפסים',
 'כותרת, תיאור ושם אתר בעברית',
 'תמונת שיתוף בוואטסאפ עם הלוגו שלכם',
 ],
 },
 {
 icon: 'i-lucide-users-round',
 accentClass: 'bg-fuchsia-50 text-fuchsia-700 ring-1 ring-fuchsia-100',
 title: 'סביבות עבודה מרובות (לסוכנויות)',
 description: customDomainsEnabled.value
 ? 'מ-Pro, לסוכנויות שמנהלות לקוחות מרובים: סביבת עבודה נפרדת לכל לקוח, ודומיין לכל סביבה כשהיכולת זמינה בשירות.'
 : 'מ-Pro, לסוכנויות שמנהלות לקוחות מרובים: סביבת עבודה נפרדת לכל לקוח.',
 bullets: [
 'סביבת עבודה נפרדת לכל מותג / לקוח',
 'שלושה תפקידים: מנהל, חבר וקריאה בלבד',
 'הזמנת חברי צוות מ-Basic: 3 חברים כלולים ב-Basic ו-10 ב-Pro',
 'בלי תקרה על מספר הסביבות מ-Pro',
 ],
 },
])

const domainPoints = [
 {
 title: 'הוראות DNS ממפעיל השירות',
 description: 'סוג הרשומה והיעד מגיעים ממפעיל השירות כשהיכולת זמינה. אין בעמוד הזה כתובת יעד להעתקה.',
 },
 {
 title: 'בדיקת הדומיין המותאם',
 description: 'אחרי החיבור בודקים שהטופס נטען בכתובת המותג ב-HTTPS ושהשליחה עוברת עד הסוף.',
 },
 {
 title: 'בלי לשבור קישורים ישנים',
 description: 'הקישורים הרגילים של Formy לא מוחלפים כשמחברים דומיין. מעדכנים קישורים שפורסמו רק אחרי שהכתובת החדשה נבדקה.',
 },
 {
 title: 'דומיין לפי מסלול',
 description: 'Basic ו-Pro כוללים זכאות לדומיין אחד לסביבת עבודה; ב-Unlimited אין תקרה על מספר הדומיינים. רכישת מסלול אינה מפעילה את החיבור לבדה.',
 },
]

const workflowSteps = computed(() => [
 {
 title: 'בחירת מסלול לפי היכולות',
 description: customDomainsEnabled.value
 ? 'בוחרים לפי הצורך: הסרת המיתוג של Formy מ-Lite, דומיין מותאם מ-Basic, ושליחת מיילים משרת משלכם או קוד מותאם מ-Pro. אם הדומיין הוא הסיבה לשדרוג, ודאו קודם שהיכולת זמינה בשירות.'
 : 'בוחרים לפי הצורך: הסרת המיתוג של Formy מ-Lite, מעקב המרות מ-Basic, ושליחת מיילים משרת משלכם או קוד מותאם מ-Pro.',
 },
 ...(customDomainsEnabled.value
 ? [{
 title: 'הוספת דומיין ב-DNS',
 description: 'מוסיפים בלוח ה-DNS שלכם (Cloudflare, GoDaddy, Route 53 וכו\') את הרשומה שמפעיל השירות מסר.',
 }]
 : []),
 {
 title: 'בדיקת שרת מייל אם צריך',
 description: 'שליחת מיילים משרת משלכם זמינה ב-Pro וב-Unlimited. את SPF, DKIM ו-DMARC מגדירים אצל ספק הדואר וה-DNS.',
 },
 {
 title: 'העלאת לוגו והגדרת מיתוג',
 description: 'מעלים לוגו, בוחרים צבעי מותג ופונט עברית, ומגדירים תבנית מייל (מ-Lite) ועמוד תודה.',
 },
 {
 title: 'בדיקה ופרסום',
 description: customDomainsEnabled.value
 ? 'בודקים שהטופס נטען בדומיין החדש, שמיילי בדיקה יוצאים לפי ההגדרות שבחרתם, ומפרסמים ללקוחות.'
 : 'שולחים הגשת בדיקה, בודקים שהטופס, עמוד התודה ומיילי הבדיקה נראים כמו שהגדרתם, ומפרסמים ללקוחות.',
 },
])

const useCases = [
 {
 icon: 'i-lucide-briefcase',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 label: 'סוכנויות דיגיטל ושיווק',
 description: 'מוכרים בניית טפסים כשירות ללקוחות. הלקוח פוגש את המיתוג שלכם, ואתם מנהלים את הטפסים.',
 },
 {
 icon: 'i-lucide-building-2',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 label: 'חברות אנטרפרייז',
 description: 'מחלקות HR, שיווק ושירות בארגונים גדולים שצריכים טפסים בזהות הארגונית.',
 },
 {
 icon: 'i-lucide-school',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 label: 'מוסדות חינוך ואקדמיה',
 description: 'אוניברסיטאות, מכללות, בתי ספר וגנים שצריכים טפסי הרשמה, אישור הורים ומשוב במיתוג רשמי.',
 },
 {
 icon: 'i-lucide-stethoscope',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 label: 'מרפאות וקליניקות',
 description: 'הצהרות בריאות, טופסי אנמנזה והסכמה מדעת במיתוג של המרפאה.',
 },
 {
 icon: 'i-lucide-landmark',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 label: 'משרדי עו"ד ורו"ח',
 description: 'טופסי קליטת לקוח, ייפוי כוח ואישור משימה במיתוג של המשרד, עם PDF חתום.',
 },
 {
 icon: 'i-lucide-shopping-bag',
 accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
 label: 'רשתות קמעונאיות',
 description: 'טופסי משוב, הצטרפות למועדון לקוחות ובקשות החזר בכל הסניפים — תחת אותו מותג רשת אחיד.',
 },
 {
 icon: 'i-lucide-handshake',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 label: 'עמותות וארגונים ללא מטרות רווח',
 description: 'טפסי הצטרפות, תרומה ורישום מתנדבים במיתוג העמותה, בלי להחליש את האמון של התורם.',
 },
 {
 icon: 'i-lucide-bot',
 accentClass: 'bg-fuchsia-50 text-fuchsia-700 ring-1 ring-fuchsia-100',
 label: 'יזמי SaaS ומפתחים',
 description: 'מטמיעים טפסי Formy בתוך המוצר שלכם, עם המיתוג שלכם ובלי הקרדיט של Formy מ-Lite.',
 },
 {
 icon: 'i-lucide-megaphone',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 label: 'מפלגות וגופים פוליטיים',
 description: 'טפסי התנדבות, רישום פעילים והרשמה לאירועים במיתוג הרשמי של הקמפיין או המפלגה.',
 },
]

const trustPoints = [
 {
 title: 'נגישות אחרי מיתוג',
 description: 'מצב White Label שומר על תשתית ה-RTL ורכיבי הליבה, אך צבעי המותג, התוכן וההטמעה דורשים בדיקת נגישות מחודשת לפני הפרסום.',
 },
 {
 title: 'כלי פרטיות גם במצב White Label',
 description: 'תיבת הסכמה, מחיקת תגובות לבקשת לקוח וייצוא נתונים זמינים גם כשהמיתוג של Formy הוסר.',
 },
 {
 title: 'HTTPS בכתובת של Formy',
 description: 'הטפסים בכתובת של Formy נטענים ב-HTTPS, עם TLS 1.2 ומעלה.',
 },
 {
 title: 'גיבוי אוטומטי והצפנה באחסון',
 description: 'יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית, עם הצפנה במנוחה וגיבויים אוטומטיים של מסד הנתונים לשבעה ימים.',
 },
 {
 title: 'שאלון אבטחה של הארגון',
 description: 'ארגון שצריך לבדוק דרישות אבטחה לפני רכישה יכול לשלוח לנו את השאלון שלו מטופס יצירת הקשר באתר.',
 },
 {
 title: 'שרת המייל של הארגון, מ-Pro',
 description: 'ב-Pro וב-Unlimited אפשר לחבר את שרת המייל של הארגון, כך שהמיילים יוצאים דרך ספק הדואר שלכם.',
 },
]

const comparisonRows = computed(() => [
 ...(customDomainsEnabled.value
 ? [{
 criterion: 'דומיין מותאם',
 formy: 'Basic ו-Pro כוללים זכאות לדומיין אחד לסביבת עבודה, בכפוף לזמינות בפריסה; Unlimited מסיר את תקרת מספר הדומיינים',
 }]
 : []),
 {
 criterion: 'שליחת מיילים משרת משלכם',
 formy: 'שליחת מיילים משרת משלכם ב-Pro ו-Unlimited; DNS ואימות דומיין אצל ספק הדואר',
 },
 {
 criterion: 'הסרת המיתוג של Formy',
 formy: 'הסרת המיתוג של Formy מ-Lite; מיתוג PDF, עמוד תודה ומיילים (מ-Lite) לפי ההגדרות',
 },
 {
 criterion: 'עברית',
 formy: 'ממשק וטפסים בעברית, פונטים עבריים ותצוגה מימין לשמאל',
 },
 {
 criterion: 'PDF ממותג',
 formy: 'PDF מכל הגשה, עם הלוגו של הטופס',
 },
 {
 criterion: 'סביבות עבודה ללקוחות',
 formy: 'סביבת עבודה נפרדת לכל לקוח מ-Pro, עם הרשאות לפי תפקיד',
 },
 {
 criterion: 'חיוב',
 formy: 'בשקלים דרך Paddle; החשבונית היא של Paddle ואינה חשבונית מס ישראלית',
 },
 {
 criterion: 'כלי פרטיות',
 formy: 'תיבת הסכמה בעברית, מחיקת תגובות לפי בקשה וטופס מוגן בסיסמה בכל המסלולים',
 },
])

const relatedLinks = computed(() => [
 {
 label: 'הטמעת טופס באתר',
 description: customDomainsEnabled.value
 ? 'אחרי שחיברתם דומיין, גם קוד ההטמעה מצביע לכתובת בדומיין שלכם.'
 : 'הטופס מוטמע בעמוד שלכם, בעיצוב שהגדרתם.',
 to: '/features/embed-forms',
 },
 customDomainsEnabled.value
 ? {
 label: 'דומיין מותאם אישית לטופס',
 description: 'מחברים את הטופס לכתובת תחת הדומיין שלכם, כשהיכולת זמינה בשירות.',
 to: '/features/custom-domain',
 }
 : {
 label: 'דומיין מותאם: זמינות ותנאי חיבור',
 description: 'מה נדרש כדי לחבר דומיין משלכם; כרגע היכולת אינה זמינה בשירות.',
 to: '/features/custom-domain',
 },
 {
 label: 'ייצוא PDF אוטומטי',
 description: 'PDF עם הלוגו שלכם לכל הגשה, להורדה או כצירוף למייל.',
 to: '/features/pdf-export',
 },
 {
 label: 'חתימה דיגיטלית בעברית',
 description: 'הוסיפו חתימה אלקטרונית לטופסי White Label שלכם.',
 to: '/features/digital-signature',
 },
 {
 label: 'שיתוף פעולה בצוות',
 description: 'הרשאות לפי תפקיד (מ-Basic), וסביבות עבודה (מ-Pro) לסוכנויות שמנהלות לקוחות מרובים.',
 to: '/features/team-collaboration',
 },
 {
 label: 'מה חדש בעיצוב הטפסים',
 description: 'גודל טקסט וגופן לכל טופס נוספו ב-12 באוקטובר 2026, וצבע הטופס בקובץ ה-PDF ב-7 בספטמבר. כל שינוי במוצר מתועד ביומן השינויים, לפי היום שבו עלה לאוויר.',
 to: '/changelog',
 },
 {
 label: 'מחירים ומסלולים',
 description: customDomainsEnabled.value
 ? 'לייט מסיר את המיתוג של Formy, בייסיק מוסיף זכאות לדומיין אחד לסביבת עבודה בכפוף לזמינות בפריסה, ופרו מוסיף שליחת מיילים משרת משלכם וקוד מותאם.'
 : 'לייט מסיר את המיתוג של Formy, בייסיק מוסיף הזמנת חברי צוות ומעקב המרות, ופרו מוסיף שליחת מיילים משרת משלכם וקוד מותאם.',
 to: { name: 'pricing', state: { ref: 'features_white_label_related' } },
 },
])

const faqItems = computed(() => [
 {
 question: 'מה זה White Label בטפסים ולמה זה חשוב?',
 answer: customDomainsEnabled.value
 ? 'White Label הוא מצב שבו פלטפורמת הטפסים פועלת ברקע, אבל הלקוח הסופי רואה בעיקר את המיתוג שלכם — דומיין מותאם כשהיכולת זמינה בשירות, לוגו, צבעים, PDF ועמוד תודה. מיילים מהדומיין שלכם דורשים שליחת מיילים משרת משלכם ב-Pro או Unlimited.'
 : 'White Label הוא מצב שבו פלטפורמת הטפסים פועלת ברקע, אבל הלקוח הסופי רואה בעיקר את המיתוג שלכם — לוגו, צבעים, PDF ועמוד תודה. מיילים מהדומיין שלכם דורשים שליחת מיילים משרת משלכם ב-Pro או Unlimited.',
 },
 {
 question: 'מה כלול ב-White Label של Formy?',
 answer: customDomainsEnabled.value
 ? 'יכולות המיתוג נפתחות בנפרד: הסרת המיתוג של Formy מ-Lite, זכאות לדומיין אחד לסביבת עבודה מ-Basic, וקוד, CSS ושליחת מיילים משרת משלכם מ-Pro. זכאות לדומיין אינה חיבור פעיל: נדרשת זמינות בפריסה והגדרה מתאימה. אין צורך ב-Unlimited רק כדי לקבל את הזכאויות האלה.'
 : 'יכולות המיתוג נפתחות בנפרד: הסרת המיתוג של Formy ועיצוב מייל ההתראה מ-Lite, מעקב המרות מ-Basic, וקוד, CSS ושליחת מיילים משרת משלכם מ-Pro. אין צורך ב-Unlimited רק כדי לקבל את היכולות האלה.',
 },
 ...(customDomainsEnabled.value
 ? [{
 question: 'איך מגדירים דומיין מותאם ב-Formy?',
 answer: 'כשדומיין מותאם זמין בשירות, מקבלים ממפעיל השירות את הוראות ה-DNS ומוסיפים את הרשומה בלוח ה-DNS שלכם. אחרי שה-DNS מתעדכן, בודקים שהטופס נטען מהדומיין המותאם ושאין קישורים ישנים שנשברו.',
 }]
 : []),
 {
 question: 'איך מוודאים שהמיילים מהמותג שלי לא ייפלו לספאם?',
 answer: 'ב-Pro וב-Unlimited אפשר לשלוח מיילים משרת משלכם. במסך הגדרות אימייל ממלאים מארח / שרת, פורט, הצפנה, שם משתמש, סיסמה וכתובת השולח. את SPF, DKIM ו-DMARC מגדירים אצל ספק הדואר וה-DNS.',
 },
 {
 question: 'האם המיתוג של Formy מוסר באמת מכל מקום?',
 answer: customDomainsEnabled.value
 ? 'מ-Lite זמינה הסרת המיתוג של Formy מהטופס ומהודעות ההתראה. מיתוג עמוד תודה, PDF וצבעים נקבע בהגדרות הטופס והמותג שלכם. דומיין מותאם, כשהיכולת זמינה בשירות, משנה את כתובת הטופס, אבל לא מסיר לבדו כל אזכור של הספק.'
 : 'מ-Lite זמינה הסרת המיתוג של Formy מהטופס ומהודעות ההתראה. מיתוג עמוד תודה, PDF וצבעים נקבע בהגדרות הטופס והמותג שלכם. כתובת הקישור עצמה נשארת בכתובת של Formy.',
 },
 {
 question: 'אני סוכנות דיגיטל. איך זה עובד עם לקוחות מרובים?',
 answer: customDomainsEnabled.value
 ? 'הזמנת חברי צוות מתחילה ב-Basic עם 3 חברים כלולים. Pro כולל 10 ומאפשר סביבות עבודה מרובות. Basic ו-Pro כוללים זכאות לדומיין אחד לכל סביבת עבודה, בכפוף לזמינות בפריסה; Unlimited מסיר את תקרת מספר הדומיינים לסביבה. החיוב לחברים נוספים מתבצע לפי תנאי התמחור המוצגים בעמוד המחירים.'
 : 'הזמנת חברי צוות מתחילה ב-Basic עם 3 חברים כלולים. Pro כולל 10 ומאפשר סביבות עבודה מרובות, כך שכל לקוח מקבל סביבת עבודה נפרדת. החיוב לחברים נוספים מתבצע לפי תנאי התמחור המוצגים בעמוד המחירים.',
 },
 {
 question: 'מה ההבדל בין Lite, Basic, Pro ו-Unlimited ב-White Label?',
 answer: customDomainsEnabled.value
 ? 'Lite מוסיף הסרת המיתוג של Formy. Basic מוסיף הזמנת חברי צוות וזכאות לדומיין אחד לסביבת עבודה, בכפוף לזמינות בפריסה. Pro מוסיף קוד ו-CSS מותאמים, שליחת מיילים משרת משלכם וסביבות עבודה מרובות. Unlimited מסיר את מכסות המסמכים החתומים, האחסון ומספר הדומיינים, אך עדיין מגביל קובץ ל-100 MB. טפסים ותגובות ללא חתימה הם ללא הגבלה בכל מסלול. SSO עדיין אינו זמין ב-Formy.'
 : 'Lite מוסיף הסרת המיתוג של Formy ועיצוב מייל ההתראה. Basic מוסיף הזמנת חברי צוות ומעקב המרות. Pro מוסיף קוד ו-CSS מותאמים, שליחת מיילים משרת משלכם וסביבות עבודה מרובות. Unlimited מסיר את מכסות המסמכים החתומים והאחסון, אך עדיין מגביל קובץ ל-100 MB. טפסים ותגובות ללא חתימה הם ללא הגבלה בכל מסלול. SSO עדיין אינו זמין ב-Formy.',
 },
 {
 question: 'האם White Label פוגע בנגישות או באבטחה?',
 answer: 'White Label לא משנה את תשתית הטופס, אבל שינויי צבע, תוכן והטמעה דורשים בדיקת נגישות ופרטיות לפני פרסום. ודאו שהניגודיות, מסך ההסכמה והרשאות הצוות עדיין מתאימים לשימוש שלכם.',
 },
 {
 question: 'יש דרך לבדוק את ה-White Label לפני שמשלמים?',
 answer: customDomainsEnabled.value
 ? 'חשבון Free יכול לקבל פעם אחת ניסיון של 14 יום במסלול Basic, בלי כרטיס אשראי. הניסיון מוצע כשמפרסמים טופס עם חתימה או כשמגיעים למגבלה של המסלול, והזמנת חברי צוות לא פעילה בזמן הניסיון. אפשר לבדוק את בניית הטופס והפרסום, ולשדרג כשצריך להסיר מיתוג (מ-Lite), לשלוח מיילים משרת משלכם (מ-Pro) או להוסיף דומיין מותאם (מ-Basic).'
 : 'חשבון Free יכול לקבל פעם אחת ניסיון של 14 יום במסלול Basic, בלי כרטיס אשראי. הניסיון מוצע כשמפרסמים טופס עם חתימה או כשמגיעים למגבלה של המסלול, והזמנת חברי צוות לא פעילה בזמן הניסיון. אפשר לבדוק את בניית הטופס והפרסום, ולשדרג כשצריך להסיר מיתוג (מ-Lite) או לשלוח מיילים משרת משלכם (מ-Pro).',
 },
 ...(customDomainsEnabled.value
 ? [{
 question: 'מה קורה לקישורים הקיימים אם אני מחבר דומיין חדש?',
 answer: 'הקישורים הקיימים של Formy (כמו formy.co.il/forms/abc123) ימשיכו לעבוד אחרי שתחברו דומיין מותאם, והטופס יהיה נגיש משתי הכתובות. כדי לרכז את התנועה בכתובת אחת, מעדכנים את הקישורים באתר ובקמפיינים לכתובת בדומיין החדש.',
 }]
 : []),
 {
 question: 'האם White Label זמין למשתמשי Self-Hosted?',
 answer: 'המסלולים והיכולות בעמוד הזה חלים על השירות המנוהל של Formy. קוד המקור זמין לפי רישיון AGPL, כמפורט בעמוד הקוד הפתוח, ומי שמפעיל עותק משלו מנהל בעצמו את הדומיין, האחסון ותשתית הדואר, כולל SPF, DKIM ו-DMARC.',
 },
 {
 question: 'אפשר להפעיל White Label על תבנית טופס קיימת?',
 answer: customDomainsEnabled.value
 ? 'כן. אפשר להחיל צבעים, לוגו והגדרות מותג גם על טפסים קיימים. מ-Basic אפשר לחבר דומיין מותאם (כשהיכולת זמינה בשירות), ומ-Pro גם לשלוח מיילים משרת משלכם.'
 : 'כן. אפשר להחיל צבעים, לוגו והגדרות מותג גם על טפסים קיימים. שליחת מיילים משרת משלכם זמינה מ-Pro.',
 },
 {
 question: 'איך Formy מתמודד עם דרישות תאימות של חברות גדולות בישראל?',
 answer: 'ארגון שצריך לעבור תהליך רכש או בדיקת אבטחה יכול לשלוח לנו את שאלון האבטחה שלו מטופס יצירת הקשר באתר, ונבדוק כל דרישה לגופה. SSO עדיין אינו זמין, ואנחנו לא מציגים הסמכות או דוחות תאימות שלא סופקו במפורש במסגרת ההתקשרות.',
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
 ogImageAlt: () => (customDomainsEnabled.value
 ? `${appName.value} — White Label לטפסים: דומיין מותאם, מיתוג ו-PDF ממותג בעברית`
 : `${appName.value} — White Label לטפסים: מיתוג, מייל התראה ו-PDF ממותג בעברית`),
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'White Label לטפסים', url: '/features/white-label' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'wl-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: customDomainsEnabled.value
 ? 'White Label לטפסים בעברית — דומיין מותאם, מיתוג והסרת הקרדיט של Formy'
 : 'White Label לטפסים בעברית — מיתוג, מיילים והסרת הקרדיט של Formy',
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
 { '@type': 'Thing', name: 'White Label' },
 { '@type': 'Thing', name: 'מיתוג טפסים' },
 ...(customDomainsEnabled.value ? [{ '@type': 'Thing', name: 'דומיין מותאם' }] : []),
 { '@type': 'Thing', name: 'מיילים ממותגים' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wl-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 name: `${appName.value} White Label לטפסים`,
 serviceType: 'White Label Online Form Builder',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 areaServed: [
 { '@type': 'Country', name: 'Israel' },
 { '@type': 'AdministrativeArea', name: 'מדינת ישראל' },
 ],
 audience: {
 '@type': 'BusinessAudience',
 audienceType: 'סוכנויות דיגיטל, חברות אנטרפרייז, מוסדות חינוך, משרדי עו"ד ורו"ח, מרפאות, רשתות קמעונאיות, עמותות',
 },
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות White Label של Formy',
 itemListElement: capabilities.value.map((cap) => ({
 '@type': 'Offer',
 itemOffered: {
 '@type': 'Service',
 name: cap.title,
 description: cap.description,
 },
 })),
 },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wl-software-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'SoftwareApplication',
 '@id': `${canonicalUrl.value}#software`,
 name: appName.value,
 applicationCategory: 'BusinessApplication',
 applicationSubCategory: 'White Label Online Form Builder',
 operatingSystem: 'Web',
 inLanguage: 'he-IL',
 url: canonicalUrl.value,
 description: seoDescription.value,
 featureList: capabilities.value.flatMap((cap) => [cap.title, ...cap.bullets]),
 // No offers: an Offer needs a price, and this page states none (the plans
 // and their prices are on /pricing, which it links to).
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wl-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך מפעילים White Label בטפסי ${appName.value}`,
 description: customDomainsEnabled.value
 ? `תהליך ${workflowSteps.value.length} שלבים להפעלת יכולות White Label: דומיין מותאם, הגדרות אימייל, מיתוג והשקה.`
 : `תהליך ${workflowSteps.value.length} שלבים להפעלת יכולות White Label: הגדרות אימייל, מיתוג והשקה.`,
 inLanguage: 'he-IL',
 tool: [{ '@type': 'HowToTool', name: appName.value }],
 step: workflowSteps.value.map((step, index) => ({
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
 key: 'wl-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities`,
 name: 'יכולות White Label של Formy',
 itemListOrder: 'https://schema.org/ItemListUnordered',
 numberOfItems: capabilities.value.length,
 itemListElement: capabilities.value.map((cap, index) => ({
 '@type': 'ListItem',
 position: index + 1,
 name: cap.title,
 description: cap.description,
 })),
 })),
 },
 {
 type: 'application/ld+json',
 key: 'wl-audience-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#audience`,
 name: 'למי מתאים White Label של Formy',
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
 key: 'wl-faq-jsonld',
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
