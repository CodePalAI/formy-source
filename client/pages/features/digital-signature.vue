<template>
 <div dir="rtl" class="min-h-full bg-surface text-ink-800">
 <!-- Hero -->
 <section
 class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-hero-heading"
 >
 <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-7">
 <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
 <ol class="flex flex-wrap items-center gap-2">
 <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
 <li aria-hidden="true">/</li>
 <li aria-current="page" class="font-semibold text-ink-700">חתימה דיגיטלית</li>
 </ol>
 </nav>
 <p class="text-sm font-semibold text-brand-700">
 יכולות Formy · חתימה דיגיטלית אונליין
 </p>
 <h1
 id="ds-hero-heading"
 class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
 >
 חתימה דיגיטלית אונליין: הלקוח חותם מהנייד על טופס או על PDF שהעליתם
 </h1>
 <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
 ב-Formy מוסיפים לטופס <span class="font-semibold">שדה חתימה</span>, משתפים קישור, והלקוח, העובד או הספק ממלאים וחותמים בדפדפן, בנייד או במחשב, בלי להתקין דבר. בטופס ציבורי שאינו דורש התחברות, החותם אינו צריך לפתוח חשבון. כל מסמך חתום נשמר עם <span class="font-semibold">ראיות החתימה ויומן ביקורת</span>, ובטפסים חדשים נשמר כברירת מחדל גם PDF של המסמך, עם תעודת השלמה.
 </p>
 <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600">
 במסלול Free אפשר להחתים {{ freeSignedLimit }} מסמכים בחודש קלנדרי, וטפסים ותגובות ללא חתימה אינם מוגבלים. יש לכם כבר חוזה ב-PDF? במצב <span class="font-semibold">טופס על גבי PDF מקורי</span> מעלים את הקובץ, ממקמים עליו את השדות, והחותם חותם על העמודים המקוריים. השלבים במדריך
 <NuxtLink to="/blog/how-to-sign-a-pdf" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">איך חותמים על PDF</NuxtLink>.
 </p>
 <p class="mt-4 max-w-2xl text-sm leading-6 text-ink-600">
 לתהליך שחוזר אצל לקוחות או עובדים:
 <a href="#use-cases" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">איסוף חתימות מרחוק</a>.
 להכנת משלוח לנמענים:
 <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">שליחת מסמך לחתימה</NuxtLink>.
 </p>
 <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="ds-byline">
 <span class="inline-flex items-center gap-2">
 <picture class="flex shrink-0">
 <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
 <img
 :src="publicAssetUrl(author.photo.avatarJpg)"
 alt=""
 width="24"
 height="24"
 class="h-6 w-6 rounded-full object-cover"
 decoding="async"
 fetchpriority="low"
 >
 </picture>
 <span>
 מאת
 <NuxtLink :to="author.path" rel="author" class="font-semibold text-brand-700 underline underline-offset-4">{{ author.name }}</NuxtLink>, {{ author.role }}
 </span>
 </span>
 <span aria-hidden="true">·</span>
 <span>עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ contentUpdatedLabel }}</time></span>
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
 :to="{ name: 'templates', state: { ref: 'features_digital_signature' } }"
 class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
 >
 תבניות עם חתימה בעברית
 </NuxtLink>
 </div>
 <ul class="mt-8 flex flex-wrap gap-2" aria-label="יכולות הטופס">
 <li
 v-for="proof in heroProof"
 :key="proof"
 class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
 >
 {{ proof }}
 </li>
 </ul>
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
 height="900"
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
 aria-labelledby="ds-overview-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">למה Formy</p>
 <h2 id="ds-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 פרטי הלקוח, הספק או העובד והחתימה &mdash; באותו טופס
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 ב-Formy החתימה היא שדה בתוך הטופס, או שדה שממוקם על עמוד של PDF שהעליתם. המשיב ממלא וחותם בדפדפן, וההגשה מופיעה במסך &quot;הטפסים שלי&quot; עם החתימה והראיות שנשמרו. משם מורידים PDF, ממשיכים לסבב חתימות של חותמים נוספים או מעבירים את הנתונים הלאה.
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
 <SigningReportMention
 class="mt-10 max-w-3xl"
 :prefer="['finding-mobile', 'finding-typed']"
 />
 </div>
 </section>

 <!-- Signing a PDF you already have: what the document queries ask, with captures -->
 <section
 id="existing-pdf"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-pdf-heading"
 data-testid="ds-original-pdf"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">חתימה על מסמך קיים</p>
 <h2 id="ds-pdf-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חתימה דיגיטלית על מסמך PDF שכבר יש לכם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 יש לכם חוזה, הסכם או נספח מוכן? במצב &quot;טופס על גבי PDF מקורי&quot; מצרפים את הקובץ לטופס וממקמים עליו את שדות הטופס, למשל שם, תאריך וחתימה. החותם רואה את העמודים המקוריים, גם בטלפון, ממלא את השדות וחותם בדפדפן. ה-PDF של ההגשה משלב את העמודים המקוריים עם התשובות והחתימה.
 </p>
 </div>
 <div class="mt-10 grid gap-10 lg:grid-cols-12 lg:items-start">
 <div class="lg:col-span-5">
 <h3 class="text-lg font-bold text-ink-950">איך מגדירים</h3>
 <ol class="mt-4 space-y-3">
 <li v-for="(step, index) in pdfSetupSteps" :key="step" class="flex gap-3 text-sm leading-6 text-ink-700">
 <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
 <span>{{ step }}</span>
 </li>
 </ol>
 <h3 class="mt-8 text-lg font-bold text-ink-950">מה הקובץ צריך להיות, ומה קורה לו</h3>
 <ul class="mt-4 space-y-2 text-sm leading-6 text-ink-700">
 <li v-for="limit in pdfLimits" :key="limit" class="flex items-start gap-2">
 <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ limit }}</span>
 </li>
 </ul>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 השלבים עם צילומי מסך, וכלי חינמי לחתימה עצמית על PDF בדפדפן, במדריך
 <NuxtLink to="/blog/how-to-sign-a-pdf" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">חתימה דיגיטלית על מסמך PDF</NuxtLink>.
 המסמך שלכם בוורד?
 <NuxtLink to="/blog/how-to-sign-in-word" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">איך מוסיפים חתימה בוורד</NuxtLink>.
 </p>
 </div>
 <div class="grid gap-6 sm:grid-cols-2 lg:col-span-7">
 <figure class="sm:col-span-2">
 <picture>
 <CaptureSources
 :jpg="pdfAttachShot.jpg"
 :webp="pdfAttachShot.webp"
 sizes="(min-width: 1360px) 730px, (min-width: 1024px) calc(58.34vw - 63px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(pdfAttachShot.jpg)"
 :alt="pdfAttachShot.alt"
 :width="pdfAttachShot.width"
 :height="pdfAttachShot.height"
 class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ pdfAttachShot.caption }}</figcaption>
 </figure>
 <figure v-for="shot in pdfShots" :key="shot.jpg">
 <picture>
 <CaptureSources
 :jpg="shot.jpg"
 :webp="shot.webp"
 sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(shot.jpg)"
 :alt="shot.alt"
 :width="shot.width"
 :height="shot.height"
 class="mx-auto h-auto w-full max-w-xs rounded-lg border border-ink-200 bg-white shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ shot.caption }}</figcaption>
 </figure>
 </div>
 </div>
 </div>
 </section>

 <HowToVideoEmbed slug="form-with-signature-from-template" heading="צפו: טופס עם חתימה דיגיטלית מתבנית" />

 <!-- Signing evidence: what Formy keeps with every signature, and what it does not prove -->
 <section
 id="signature-evidence"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-evidence-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="grid gap-10 lg:grid-cols-12 lg:items-start lg:gap-14">
 <div class="lg:col-span-6">
 <p class="text-sm font-semibold text-brand-700">ראיות החתימה</p>
 <h2 id="ds-evidence-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה נשמר בכל מסמך חתום &mdash; ומה זה לא מוכיח
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 לצד כל חתימה, Formy שומרת את ראיות החתימה: מתי נחתם לפי שעון השרתים של Formy, מאיזו כתובת IP ובאיזה דפדפן, טביעת אצבע (SHA-256) של התשובות, ההסכמה המפורשת לחתום ויומן ביקורת משורשר של הפעולות. בטפסים חדשים הראיות מסוכמות כברירת מחדל באישור השלמה בסוף ה-PDF, ואפשר לכבות אותו. זה מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-600">
 תמונת חתימה או חותמת שמודבקת על קובץ היא קובץ גרפי, לא בקשת חתימה מלקוח: היא אינה מראה לבדה מי הוסיף אותה או מה ראה. הראיות של Formy מוסיפות הקשר שאפשר לבדוק בדיעבד; הן אינן אישור לזהות האדם או לתוקף המשפטי של המסמך.
 </p>
 </div>
 <figure class="lg:col-span-6">
 <picture>
 <CaptureSources
 :jpg="evidenceShot.jpg"
 :webp="evidenceShot.webp"
 sizes="(min-width: 1360px) 612px, (min-width: 1024px) calc(50vw - 68px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(evidenceShot.jpg)"
 :alt="evidenceShot.alt"
 :width="evidenceShot.width"
 :height="evidenceShot.height"
 class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ evidenceShot.caption }}</figcaption>
 </figure>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0" role="region" aria-labelledby="ds-evidence-table-caption">
 <table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <caption id="ds-evidence-table-caption" class="px-4 pt-4 text-start text-base font-bold text-ink-950">
 ראיות החתימה ב-Formy (נכון ל-{{ contentUpdatedLabel }})
 </caption>
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">רכיב</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">מה Formy שומרת</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">מה זה לא מוכיח</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in evidenceComparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.formy }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.limit }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <div class="mt-8 grid gap-8 lg:grid-cols-12 lg:items-start">
 <div class="space-y-5 lg:col-span-7">
 <article class="rounded-lg border border-brand-100 bg-brand-50/40 p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">בודקים בדיעבד שהרשומה לא השתנתה</h3>
 <p class="mt-2 text-sm leading-7 text-ink-700">
 בתגובה חתומה, הכפתור &quot;בדיקת חתימה&quot; פותח את &quot;בדיקת רשומת חתימה ב-Formy&quot;, ואותה בדיקה זמינה גם מהקישור שבתעודת ההשלמה. הבדיקה מחשבת מחדש את גיבוב התוכן השמור, את שרשרת יומן הביקורת ואת שרשרת המשתתפים בסבב. אפשר גם לבחור קובץ PDF (עד 50MB) ולהשוות את טביעת ה-SHA-256 שלו לעותק שנשמר בארכיון: רק הטביעה נשלחת, והקובץ נשאר בדפדפן.
 </p>
 <p class="mt-2 text-sm leading-7 text-ink-700">
 זו בדיקת עקביות של רשומות Formy, לא אימות עצמאי של חותם, של תעודה או של חותמת זמן. מי שמחזיק במזהה יכול לראות את סיכום הבדיקה, לכן שומרים אותו בין הצדדים.
 </p>
 <HelpArticleCallout to="/help/check-signed-document" lead="איך בודקים, צעד אחר צעד, ומה כל תוצאה אומרת:" class="text-sm" />
 </article>
 <article class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">קיבלתם קובץ חתום ממערכת אחרת?</h3>
 <p class="mt-2 text-sm leading-7 text-ink-700">
 <NuxtLink to="/tools/signature-verification" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">כלי הזיהוי הראשוני של קובץ חתימה</NuxtLink>
 קורא את הקובץ בדפדפן, בלי להעלות אותו, ומחפש סימנים של חתימה דיגיטלית כדי לכוון אתכם לכלי הבדיקה המתאים. הוא אינו מבצע אימות קריפטוגרפי ואינו קובע אם חתימה תקפה; את זה בודקים בכלי של המערכת שיצרה את הקובץ.
 </p>
 </article>
 </div>
 <figure class="lg:col-span-5">
 <picture>
 <CaptureSources
 :jpg="recordShot.jpg"
 :webp="recordShot.webp"
 sizes="(min-width: 1360px) 515px, (min-width: 1024px) calc(41.67vw - 52px), calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(recordShot.jpg)"
 :alt="recordShot.alt"
 :width="recordShot.width"
 :height="recordShot.height"
 class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ recordShot.caption }}</figcaption>
 </figure>
 </div>
 </div>
 </section>

 <!-- Signature scope -->
 <section
 id="legal"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-legal-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">תוקף משפטי בישראל</p>
 <h2 id="ds-legal-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חתימה אלקטרונית רגילה עם ראיות &mdash; מה החוק אומר ומה Formy מספקת
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 חוק חתימה אלקטרונית, התשס״א-2001, מבחין בין שלוש רמות: חתימה אלקטרונית, חתימה אלקטרונית מאובטחת וחתימה אלקטרונית מאושרת, שנשענת על תעודה של גורם מאשר רשום. Formy מספקת חתימה אלקטרונית רגילה, וראיות שנשמרות איתה. <strong>Formy אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת או מאובטחת.</strong> שדה חתימה, קוד חד-פעמי או גיבוב נתונים אינם כשלעצמם עמידה בדרישות של אחת מהן.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 Formy אינה מבטיחה קבילות, אכיפה או קבלה של מסמך אצל רשות, בית משפט או גוף אחר. הדרישות תלויות במסמך, בצדדים ובתהליך. אין להסיק מהופעת תבנית באתר שהיא מאושרת להגשה, לטיפול רפואי או לשימוש משפטי מסוים.
 </p>
 <p class="mt-4 text-sm leading-6 text-ink-500">
 אם נדרשים זיהוי מסוים, תעודה דיגיטלית, חתימת עדים או הליך ייעודי, בדקו את הדרישות עם הגוף המקבל ובעל מקצוע מתאים לפני איסוף חתימות. הקישורים הרשמיים הבאים הם לקריאה נוספת, לא אישור של Formy או של מסמך שנוצר בה.
 </p>
 <ul class="mt-4 space-y-2 text-sm leading-6 text-ink-500">
 <li v-for="source in legalSources" :key="source.href">
 <a
 :href="source.href"
 target="_blank"
 rel="noopener nofollow"
 class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
 >{{ source.label }}</a>
 <span class="text-ink-500"> &mdash; {{ source.note }}</span>
 </li>
 </ul>
 <p class="mt-4 text-xs leading-5 text-ink-500">
 אחריות לתוכן: <NuxtLink :to="author.path" rel="author" class="font-semibold text-ink-600 underline underline-offset-4 hover:text-brand-700">{{ author.name }}</NuxtLink>, {{ author.role }}. תיאור היכולות והמגבלות עודכן ב-{{ contentUpdatedLabel }}, לפי המוצר ולפי לשון החוק במקורות שלמעלה. זהו מידע על המוצר, לא חוות דעת משפטית או אישור תאימות.
 </p>
 <OwnerReviewNote class="mt-2 text-xs leading-5 text-ink-500" />
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="legal in legalPoints"
 :key="legal.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <dt class="text-base font-bold text-ink-950">{{ legal.title }}</dt>
 <dd class="mt-2 text-sm leading-6 text-ink-600">{{ legal.description }}</dd>
 </div>
 </dl>
 </div>
 </div>
 </section>

 <!-- Signature fit -->
 <section
 id="fit"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-fit-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איזו חתימה צריך?</p>
 <h2 id="ds-fit-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 תמונת חתימה, טופס או שירות מבוסס תעודה &mdash; מה צריך לבדוק?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 המונח &quot;חתימה דיגיטלית&quot; משמש לצרכים שונים. התחילו מהמשימה: הוספת סימן גרפי לקובץ, איסוף פרטים וחתימה בטופס, או תהליך עם דרישות לתעודה ולזיהוי. אין להסיק מסוג הקובץ או מצורת החתימה מהי רמתה המשפטית.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-3">
 <article
 v-for="item in signatureFit"
 :key="item.title"
 class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
 >
 <h3 class="text-lg font-bold text-ink-950">{{ item.title }}</h3>
 <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
 <dl class="mt-5 space-y-3 text-sm leading-6">
 <div>
 <dt class="font-semibold text-ink-950">הצורך התפעולי</dt>
 <dd class="mt-1 text-ink-600">{{ item.bestFor }}</dd>
 </div>
 <div>
 <dt class="font-semibold text-ink-950">מה לבדוק</dt>
 <dd class="mt-1 text-ink-600">{{ item.evidence }}</dd>
 </div>
 </dl>
 </article>
 </div>
 </div>
 </section>

 <!-- Capabilities -->
 <section
 id="capabilities"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-capabilities-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">יכולות החתימה</p>
 <h2 id="ds-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שדה חתימה, ניהול הגשות ואפשרויות להפקת PDF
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

 <!-- Signature and stamp: the signer signs over their company stamp, in one field -->
 <section
 id="signature-and-stamp"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-stamp-heading"
 data-testid="ds-signature-stamp"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">חתימה וחותמת</p>
 <h2 id="ds-stamp-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 חתימה מעל חותמת החברה, בשדה אחד
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 על מסמך עסקי חותמים לרוב מעל חותמת החברה. בשדה חתימה שמבקש &quot;חתימה וחותמת&quot;, החותם מוסיף את החותמת, ממקם אותה וחותם מעליה, וב-PDF שתיהן מודפסות יחד בתיבה אחת. החותמת כלולה ממסלול {{ stampPlanName }}, כמו העלאת תמונה של חתימה.
 </p>
 </div>
 <div class="mt-10 grid gap-10 lg:grid-cols-2 lg:items-start">
 <div>
 <h3 class="text-lg font-bold text-ink-950">שלוש דרכים להוסיף חותמת</h3>
 <ol class="mt-4 space-y-3">
 <li v-for="(way, index) in stampWays" :key="way" class="flex gap-3 text-sm leading-6 text-ink-700">
 <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
 <span>{{ way }}</span>
 </li>
 </ol>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 אחר כך גוררים את החותמת למקום, משנים גודל וזווית באצבעות, בעכבר או במקלדת, וחותמים מעליה. בטלפון השדה נפתח במסך מלא.
 </p>
 </div>
 <div>
 <h3 class="text-lg font-bold text-ink-950">מה נשמר ומה מופיע ב-PDF</h3>
 <ul class="mt-4 space-y-2 text-sm leading-6 text-ink-700">
 <li v-for="fact in stampFacts" :key="fact" class="flex items-start gap-2">
 <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
   <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
 </span>
 <span>{{ fact }}</span>
 </li>
 </ul>
 </div>
 </div>
 <HelpArticleCallout to="/help/add-signature-and-stamp" lead="איך מגדירים בטופס ובסבב חתימות, צעד אחר צעד:" class="text-sm" />
 <p class="mt-3 text-sm leading-7 text-ink-600">
 עוד אין לכם חותמת בקובץ? במדריך
 <NuxtLink to="/blog/digital-stamp-guide" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">חותמת דיגיטלית לעסק</NuxtLink>
 יש מחולל חותמות חינמי, והחותם יכול גם ליצור חותמת בתוך הטופס.
 </p>
 </div>
 </section>

 <!-- Workflow -->
 <section
 id="workflow"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-workflow-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">איך מגדירים</p>
 <h2 id="ds-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 איך מגדירים טופס חתימה דיגיטלית: ארבעה שלבים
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
 <figure class="mt-10 max-w-4xl">
 <picture>
 <CaptureSources
 :jpg="settingShot.jpg"
 :webp="settingShot.webp"
 sizes="(min-width: 944px) 896px, calc(100vw - 2.5rem)"
 />
 <img
 :src="publicAssetUrl(settingShot.jpg)"
 :alt="settingShot.alt"
 :width="settingShot.width"
 :height="settingShot.height"
 class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
 loading="lazy"
 decoding="async"
 >
 </picture>
 <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ settingShot.caption }}</figcaption>
 </figure>
 </div>
 </section>

 <!-- Plans and limits -->
 <section
 id="plans"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-plans-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">מסלולים ומגבלות</p>
 <h2 id="ds-plans-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 כמה מסמכים אפשר להחתים בכל מסלול
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 המכסה סופרת מסמכים חתומים, לא חותמים: מסמך אחד נספר פעם אחת, גם כשחותמים עליו כמה אנשים, ואישור, אישור קריאה ועותק אינם נספרים. טפסים ותגובות ללא חתימה אינם מוגבלים בשום מסלול. הנתונים נכונים ל-{{ contentUpdatedLabel }}; המחירים בעמוד <NuxtLink :to="{ name: 'pricing' }" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">המחירים</NuxtLink>.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0" role="region" aria-labelledby="ds-plans-caption">
 <table class="min-w-[44rem] w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <caption id="ds-plans-caption" class="sr-only">חתימה דיגיטלית לפי מסלול, נכון ל-{{ contentUpdatedLabel }}</caption>
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">יכולת</th>
 <th v-for="plan in planColumns" :key="plan.key" scope="col" class="px-4 py-3 font-bold text-ink-950">{{ plan.label }}</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in planRows" :key="row.label">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.label }}</th>
 <td v-for="(cell, index) in row.cells" :key="`${row.label}-${index}`" class="px-4 py-3 text-ink-700">{{ cell }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <ul class="mt-6 space-y-2 text-sm leading-6 text-ink-600">
 <li v-for="note in planNotes" :key="note" class="flex items-start gap-2">
 <UIcon name="i-lucide-info" class="mt-1 h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
 <span>{{ note }}</span>
 </li>
 </ul>
 <h3 class="mt-10 text-xl font-bold text-ink-950">מה Formy לא עושה</h3>
 <ul class="mt-4 grid gap-3 md:grid-cols-2">
 <li v-for="item in notSupported" :key="item" class="rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700 shadow-sm">
 {{ item }}
 </li>
 </ul>
 </div>
 </section>

 <!-- Recurring processes: one form, a separate submission for each signer -->
 <section
 id="use-cases"
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-usecases-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">תהליכים חוזרים</p>
 <h2 id="ds-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 טופס אחד לתהליך שחוזר, הגשה נפרדת לכל חותם
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 עסק שאוסף שוב ושוב פרטים וחתימות מלקוחות, מעובדים או מספקים בונה טופס אחד עם התוכן, השדות ושדה החתימה, ומשתף את אותו קישור. כל מילוי נשמר כהגשה נפרדת, עם החתימה, הראיות וה-PDF שלה.
 </p>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 קישור ציבורי אינו רשימת נמענים: הוא אוסף הגשות, אבל אינו מראה מי מהאנשים שקיבלו אותו עדיין לא מילא. למעקב אישי נדרש סבב מוגדר. בסבב חתימות כל משתתף מקבל קישור אישי במייל, ובשליחה מרוכזת (מ-Lite) רואים לכל נמען אם הבקשה נשלחה, נפתחה או נענתה.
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

 <!-- Security & Privacy -->
 <section
 id="security"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-security-heading"
 >
 <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
 <div class="lg:col-span-5">
 <p class="text-sm font-semibold text-brand-700">אבטחה ופרטיות</p>
 <h2 id="ds-security-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 גישה, שמירה ומחיקה &mdash; מה לבדוק לפני שימוש עסקי
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 תכונות המוצר אינן אישור לעמידה בחוק הגנת הפרטיות, ב-GDPR או בדרישות האבטחה של הארגון שלכם. לפני איסוף מידע רגיש, בקשו מידע עדכני על אחסון, גישה, ספקי משנה, גיבוי ומחיקה ועל ההסכמים הנדרשים. אין בעמוד זה אישור הסמכה או התחייבות לתצורת תשתית מסוימת.
 </p>
 </div>
 <div class="lg:col-span-7">
 <dl class="grid gap-4 sm:grid-cols-2">
 <div
 v-for="point in securityPoints"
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
 class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-comparison-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">השוואה</p>
 <h2 id="ds-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 מה לבדוק כשמשווים מערכות חתימה לעסק?
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 השוו את אותו תהליך אצל כל ספק: מה החותם רואה, איזה מידע נאסף, מה נכלל בפלט ומי מקבל אותו. במקום להסיק התאמה משם המוצר, בקשו הדגמה ומסמכים עדכניים. הטבלה מתארת את גבולות Formy ואת השאלות לבדיקה, לא דירוג של ספקים אחרים.
 </p>
 </div>
 <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white" tabindex="0">
				<table class="min-w-full divide-y divide-ink-100 text-start [&_th]:text-start text-sm">
 <thead class="bg-ink-50/70">
 <tr>
 <th scope="col" class="px-4 py-3 font-bold text-ink-950">קריטריון</th>
 <th scope="col" class="px-4 py-3 font-bold text-brand-700">Formy</th>
 <th scope="col" class="px-4 py-3 font-bold text-ink-700">שאלה לבדיקה אצל כל ספק</th>
 </tr>
 </thead>
 <tbody class="divide-y divide-ink-100">
 <tr v-for="row in comparisonRows" :key="row.criterion">
 <th scope="row" class="px-4 py-3 font-semibold text-ink-950">{{ row.criterion }}</th>
 <td class="px-4 py-3 text-ink-700">{{ row.formy }}</td>
 <td class="px-4 py-3 text-ink-600">{{ row.check }}</td>
 </tr>
 </tbody>
 </table>
 </div>
 <p class="mt-4 text-xs text-ink-500">
 לשאלות נוספות לבחירת ספק:
 <NuxtLink to="/blog/digital-signature-software-israel" class="font-semibold text-brand-700 underline underline-offset-4">השוואת מערכות חתימה דיגיטלית</NuxtLink>.
 בדקו מחירים, תנאים ואפשרויות עדכניות אצל הספק לפני רכישה.
 </p>
 </div>
 </section>

 <!-- Online vs installed software -->
 <section
 id="online-vs-software"
 class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
 aria-labelledby="ds-online-vs-software-heading"
 >
 <div class="mx-auto max-w-7xl">
 <div class="max-w-3xl">
 <p class="text-sm font-semibold text-brand-700">אונליין מול תוכנה שמתקינים</p>
 <h2 id="ds-online-vs-software-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 עבודה בדפדפן או עם קובץ קיים &mdash; לא מדד לרמת החתימה
 </h2>
 <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
 Formy אוספת פרטים וחתימה בדפדפן, בטופס או על PDF שהעליתם. כלים אחרים חותמים על קובץ בעזרת תעודה, ותמיכה בתעודות ובאימות תלויה בכלי. התקנה במחשב אינה מבטיחה חתימה מאושרת, ועבודה בדפדפן אינה שוללת שימוש בתעודה. בדקו את התהליך בפועל.
 </p>
 </div>
 <div class="mt-10 grid gap-5 lg:grid-cols-2">
 <article class="rounded-lg border border-brand-100 bg-brand-50/40 p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">מתי לבחור חתימה אונליין בטופס (Formy)</h3>
 <p class="mt-2 text-sm leading-7 text-ink-700">
 כשצריך לאסוף פרטים וחתימה באותה הגשה, או להחתים כמה אנשים על חוזה שכבר ניסחתם, בונים טופס ובודקים אותו עם משיב אחר. מגדירים מי רשאי למלא, אילו פרטים נחוצים, האם להפעיל קוד חד-פעמי ומה ייכלל ב-PDF. התאמת התוכן ודרישות החתימה למסמך היא בדיקה נפרדת.
 </p>
 </article>
 <article class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
 <h3 class="text-lg font-bold text-ink-950">מתי לבדוק כלי או תהליך אחר</h3>
 <p class="mt-2 text-sm leading-7 text-ink-700">
 כשנדרשת חתימה מבוססת תעודה, או כשבקובץ כבר יש חתימה דיגיטלית שצריך לשמור (Formy דוחה PDF כזה), בחרו כלי שתומך בכך במפורש. לחתימה עצמית מהירה על PDF קיים, <NuxtLink to="/blog/how-to-sign-a-pdf#pdf-signer" class="font-semibold text-brand-700 underline underline-offset-4">כלי ה-PDF המקומי</NuxtLink> מוסיף תמונת PNG בדפדפן ומפיק קובץ מעודכן להורדה. זו אינה חתימה מבוססת תעודה או בדיקת זהות, ואין הבטחה לשימור תוקפה של חתימה קריפטוגרפית קיימת.
 </p>
 </article>
 </div>
 <p class="mt-6 text-sm leading-7 text-ink-600">
 שלושת סוגי החתימה בחוק, ומתי נדרש כל אחד, במדריך
 <NuxtLink to="/blog/digital-signature-complete-guide" class="font-semibold text-brand-700 hover:text-brand-800">חתימה דיגיטלית על מסמך: איך חותמים ומה קובע החוק</NuxtLink>.
 מתי צריך תוכנה או תעודה ומתי מספיק טופס, במדריך
 <NuxtLink to="/blog/digital-signature-software-comparison" class="font-semibold text-brand-700 hover:text-brand-800">תוכנה לחתימה דיגיטלית לעסק: תוכנה, תעודה או טופס</NuxtLink>.
 </p>
 </div>
 </section>

 <!-- Templates: the page's own guide item, then the gallery templates
 whose form already has a signature field (SEO + GEO plan item #10). -->
 <CapabilityTemplates
 capability="signature-field"
 section-id="templates"
 heading-id="ds-templates-heading"
 item-list-id="signature-templates"
 eyebrow="תבניות מוכנות"
 title="להתחיל מתבנית חתימה מוכנה במקום לבנות חוזה או אישור מאפס"
 :intro="signatureTemplatesIntro"
 :lead-items="signatureLeadItems"
 :limit="9 - signatureLeadItems.length"
 :more="{ to: '/templates/types/consent_forms', label: 'כל תבניות טפסי ההסכמה' }"
 />

 <!-- Related links -->
 <section
 class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
 aria-labelledby="ds-related-heading"
 >
 <div class="mx-auto max-w-7xl">
 <h2 id="ds-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
 קריאה משלימה: יכולות ומדריכים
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
 aria-labelledby="ds-faq-heading"
 >
 <div class="mx-auto max-w-3xl">
 <div class="text-center">
 <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
 <h2 id="ds-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
 שאלות נפוצות על חתימה דיגיטלית ב-Formy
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
 <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ds-final-heading">
 <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
 <div class="max-w-2xl">
 <h2 id="ds-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
 מוכנים להעביר את החתימות של העסק לדיגיטל &mdash; בעברית?
 </h2>
 <p class="mt-3 text-base leading-7 text-white/75">
 פותחים חשבון Formy בחינם, מוסיפים שדה חתימה לטופס ובודקים מילוי ופלט עם משיב אחר לפני שיתוף עם לקוחות.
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
 :to="{ name: 'pricing', state: { ref: 'features_digital_signature_final' } }"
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
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'
import SigningReportMention from '~/components/pages/reports/SigningReportMention.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { ogCardPath } from '~/data/seo/og-cards.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import { SIGNATURE_SCREENSHOTS } from '~/data/seo/signature-screenshots.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/digital-signature` : '/features/digital-signature'))
const ogImage = computed(() => {
  const cardPath = ogCardPath('digital-signature')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
// The hero is this page's own capability: a customer signing a published form.
const heroShot = SIGNATURE_SCREENSHOTS.formSigned
const heroImage = heroShot.jpg

const isSelfHosted = computed(
 () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
 if (shouldGoDashboard.value) {
 return { to: { name: 'forms-create', query: { ref: 'features_digital_signature' } }, label: 'יצירת טופס עם חתימה' }
 }
 if (isSelfHosted.value) {
 return { to: { name: 'login', query: { ref: 'features_digital_signature' } }, label: 'כניסה ליצירת טופס' }
 }
 return { to: { name: 'register', query: { ref: 'features_digital_signature' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
 const base = primaryCta.value
 if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_digital_signature_final' } }, label: base.label }
 return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_digital_signature_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-15'
const contentUpdatedLabel = '15 בנובמבר 2026'
const freeSignedLimit = FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit

const legalSources = [
 {
 label: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע״ח-2018 — ספר החוקים 2696',
 href: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
 note: 'הנוסח הרשמי של התיקון, 28.2.2018, עמ׳ 212-214: החלפת סעיפים 2 ו-3 והתוספת הראשונה',
 },
 {
 label: 'חוק חתימה אלקטרונית, התשס״א-2001 — נוסח משולב',
 href: 'https://www.nevo.co.il/law_html/law00/72042.htm',
 note: 'נוסח משולב לא רשמי באתר נבו, עדכני ל-30.9.2026; נקרא ב-5.11.2026',
 },
 {
 label: 'מרשם גורמים מאשרים — הרשות להגנת הפרטיות, משרד המשפטים',
 href: 'https://www.gov.il/he/pages/approving_authorities',
 note: 'הגורמים המאשרים הרשומים בעמוד, שעודכן ב-18.9.2019: פרסונל איי.די. וקומסיין. Formy אינה ביניהם; נקרא ב-5.11.2026',
 },
 {
 label: 'הנחיות רשם גורמים מאשרים',
 href: 'https://www.gov.il/he/pages/2electronic_signature_directives',
 note: 'עודכן ב-29.3.2020; לקריאת הנחיות הרשם. אין בקישור אישור לשירות Formy',
 },
]

const seoTitle = computed(() => `חתימה דיגיטלית אונליין על מסמכים וטפסים, מהנייד | ${appName.value}`)
const seoDescription = computed(() => `חתימה דיגיטלית אונליין בטופס חתימה דיגיטלי או על PDF שהעליתם: חותמים מהנייד, ונשמרים ראיות, יומן ביקורת ו-PDF מההגשה. ב-Free: 5 מסמכים חתומים בחודש.`)
const seoKeywords = 'איסוף חתימות אונליין, החתמה מרחוק, טופס עם חתימה דיגיטלית, יצירת טופס מקוון עם חתימה, חתימה דיגיטלית על טפסים, חתימת לקוח אונליין, חתימה מרחוק, חתימה דיגיטלית, חתימה אלקטרונית, חתימה דיגיטלית בעברית, חתימה דיגיטלית קבילה, חתימה אלקטרונית רגילה, חוק חתימה אלקטרונית, חתימה על PDF, חתימה דיגיטלית בטופס, חתימה במובייל, חתימה דיגיטלית בחינם, חתימה דיגיטלית לעסק, חתימה דיגיטלית אונליין, חתימה דיגיטלית של עוסק מורשה, חוזה דיגיטלי, חוזה עבודה דיגיטלי, חוזה עבודה אונליין, NDA דיגיטלי, הסכם סודיות אונליין, אישור הורים דיגיטלי, אישור הורים אונליין, הצהרת בריאות דיגיטלית, אישור עבודה דיגיטלי, תוכנה לחתימה דיגיטלית, חתימה דיגיטלית בלי תוכנה, חתימה סרוקה, צילום חתימה, האם חתימה סרוקה קבילה, הוכחת חתימה, שובל ביקורת, חתימה אלקטרונית מאושרת, חתימה אלקטרונית מאובטחת, e-signature ישראל, digital signature Israel, Formy חתימה'

const author = TOMER_GAL

const heroProof = [
 'חתימה בטופס או על PDF מקורי',
 'תעודת השלמה ב-PDF כברירת מחדל',
 'יומן ביקורת משורשר',
 'מובייל, אייפד ומחשב',
]

const evidenceShot = SIGNATURE_SCREENSHOTS.completionCertificate
const recordShot = SIGNATURE_SCREENSHOTS.recordCheck
const settingShot = SIGNATURE_SCREENSHOTS.certificateSetting
const pdfAttachShot = SIGNATURE_SCREENSHOTS.pdfAttach
const pdfShots = [SIGNATURE_SCREENSHOTS.pdfEditor, SIGNATURE_SCREENSHOTS.pdfRespondentPhone]

const pdfSetupSteps = [
 'שומרים את הטופס עם השדות שצריך, למשל שם, תאריך וחתימה. בלי שמירה אי אפשר לצרף PDF.',
 'בהגדרות הטופס, בלשונית "שליחה ותגובות", בקטע "טופס על גבי PDF מקורי", לוחצים "צירוף PDF מקורי", מאשרים ש"ברור לי שקובץ ה-PDF יהיה גלוי לכל מי שמורשה לפתוח את הטופס" ולוחצים "בחירת קובץ PDF".',
 'בוחרים שדה ולוחצים במקום הרצוי בעמוד, או משתמשים בכפתור "הוספת מיקום בעמוד הזה". בסוף לוחצים "שמירת מיקומי השדות".',
 'פותחים את הקישור לטופס בטלפון, ממלאים וחותמים כמו משיב, ומורידים את ה-PDF מההגשה במסך "הטפסים שלי".',
]

const pdfLimits = [
 'PDF בלבד, עד 10 MiB ועד 30 עמודים, ועד 200 מיקומי שדות במסמך.',
 'קובץ מוצפן, קובץ שכבר נחתם דיגיטלית ו-PDF עם שדות טופס אינטראקטיביים אינם נתמכים.',
 'על העמוד ממקמים שדות טקסט, אימייל, טלפון, מספר, תאריך, קישור, בחירה, תיבת סימון וחתימה. שדות בקבוצה חוזרת אינם נתמכים.',
 'הטופס עובר לתצוגה קלאסית, והקובץ גלוי לכל מי שמורשה לפתוח את הטופס.',
 'החלפת הקובץ אחר כך אינה משנה הגשות שכבר נחתמו: כל אחת שומרת את המסמך המקורי שלה.',
 'המצב זמין בכל המסלולים, והקובץ נספר באחסון של סביבת העבודה.',
 'החתימות על המסמך הן חתימות אלקטרוניות רגילות, וה-PDF שנוצר אינו נחתם קריפטוגרפית.',
]

const sectionNav = [
 { id: 'overview', label: 'סקירה' },
 { id: 'existing-pdf', label: 'חתימה על PDF' },
 { id: 'video-form-with-signature-from-template', label: 'סרטון' },
 { id: 'signature-evidence', label: 'ראיות החתימה' },
 { id: 'legal', label: 'תוקף משפטי' },
 { id: 'fit', label: 'סוג חתימה' },
 { id: 'capabilities', label: 'יכולות' },
 { id: 'signature-and-stamp', label: 'חתימה וחותמת' },
 { id: 'workflow', label: 'איך מגדירים' },
 { id: 'plans', label: 'מסלולים ומגבלות' },
 { id: 'use-cases', label: 'תהליכים חוזרים' },
 { id: 'security', label: 'אבטחה ופרטיות' },
 { id: 'comparison', label: 'השוואה' },
 { id: 'online-vs-software', label: 'אונליין מול תוכנה' },
 { id: 'templates', label: 'תבניות' },
 { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
 {
 icon: 'i-lucide-pen-line',
 accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
 title: 'חתימה ישר בטופס, בלי תוכנה נוספת',
 description: 'חותמים במסך הטופס מהנייד או מהמחשב, באצבע, בעט או בעכבר. בטופס ציבורי שאינו דורש התחברות, המשיב אינו צריך לפתוח חשבון.',
 },
 {
 icon: 'i-lucide-file-badge',
 accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
 title: 'ראיות נשמרות עם כל חתימה',
 description: 'זמן שרת, כתובת IP ודפדפן, טביעת SHA-256 של התשובות, הסכמה מפורשת לחתום ויומן ביקורת משורשר נשמרים עם ההגשה, גם כשהטופס אינו שומר IP לתגובות רגילות.',
 },
 {
 icon: 'i-lucide-file-text',
 accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
 title: 'PDF עם תעודת השלמה',
 description: 'מורידים PDF של כל מסמך חתום. בטפסים חדשים מצורפת אליו כברירת מחדל תעודת השלמת חתימה אלקטרונית שמסכמת את הראיות, ואפשר לכבות אותה; משלוח עותק תלוי בהגדרות.',
 },
 {
 icon: 'i-lucide-file-pen-line',
 accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
 title: 'חתימה על PDF מקורי',
 description: 'מעלים PDF לא חתום, עד 10 MiB ו-30 עמודים, ממקמים עליו שדות מהטופס, והחותם חותם על העמודים המקוריים. מתאים לחוזה או לנספח שכבר ניסחתם.',
 },
 {
 icon: 'i-lucide-workflow',
 accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
 title: 'כמה חותמים, לפי סדר',
 description: 'סבב חתימות מעביר את המסמך אחרי המילוי לחותמים, למאשרים ולמקבלי עותק, אחד אחרי השני, עם תזכורות אוטומטיות. מסמך אחד נספר פעם אחת במכסה, גם כשחותמים עליו כמה אנשים.',
 },
 {
 icon: 'i-lucide-shield-check',
 accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
 title: 'ניהול גישה ושמירה',
 description: 'הגשות חתומות לא נמחקות במחיקה האוטומטית, ומשתמש מורשה יכול למחוק ידנית. הגדרות המוצר אינן מחליפות מדיניות פרטיות, הסכמים ובדיקת התאמה ארגונית.',
 },
]

const legalPoints = [
 {
 title: 'קבילות: לא נפסלת רק כי היא אלקטרונית',
 description: 'לפי סעיף 3(א) לחוק, חתימה אינה נפסלת כראיה רק משום שהיא אלקטרונית. המשקל שלה תלוי בנסיבות ובראיות שמלוות אותה, ולכן חשוב מה נשמר איתה.',
 },
 {
 title: 'דרישת חתימה בחוק או בתקנה',
 description: 'מאז תיקון מס׳ 3 (2018), סעיף 2(א) מאפשר לקיים דרישת חתימה שבחיקוק בחתימה מאושרת, או בחתימה אלקטרונית אחרת שמקיימת את תכליות הדרישה ברמת ודאות מספקת בנסיבות העניין.',
 },
 {
 title: 'התוספת לחוק מחריגה רק צוואות',
 description: 'התוספת הראשונה, כפי שהוחלפה ב-2018: צוואה לפי סעיפים 20 או 22 לחוק הירושה, וזיכרון דברים על צוואה בעל פה, דורשים חתימה מאושרת; צוואה בכתב יד אינה ניתנת לחתימה אלקטרונית. ב-Formy, טופס שמטרתו מוגדרת ״עריכת צוואה / מסמך ירושה״ אינו מאפשר שדה חתימה או סבב חתימות.',
 },
 {
 title: 'מה מוסיפות חתימה מאובטחת ומאושרת',
 description: 'לפי סעיף 3(ב), חתימה מאובטחת היא ראיה לכאורה שהמסר לא שונה אחרי החתימה ושנחתם באמצעי החתימה המזוהה; חתימה מאושרת מוסיפה ראיה לכאורה שבעל אמצעי החתימה הוא שחתם. אלה חזקות שאפשר לסתור, לא חסינות מפני הכחשה.',
 },
 {
 title: 'מי צריך להוכיח שהצד השני חתם',
 description: 'לפי סעיף 3א, צד לחוזה שיש לו עדיפות בעיצוב אופן החתימה (״גורם מעצב״) ומבקש להסתמך על חתימת הצד השני, נושא בנטל להוכיח שהוא חתם, אלא אם נחתם בחתימה מאושרת. מי הגורם המעצב בעסקה מסוימת היא שאלה של עובדות ודין; הראיות שנשמרו הן מה שתוכלו להציג.',
 },
 {
 title: 'קוד חד-פעמי אינו זיהוי',
 description: 'כשהאפשרות מופעלת, קוד חד-פעמי שנשלח במייל, או ב-SMS (מ-Lite) בתנאים שמפורטים בעמוד השליחה, מראה גישה לתיבת האימייל או לטלפון שאליו הגיע. הוא מאמת גישה, לא זהות אזרחית או סמכות לחתום בשם אדם או ארגון.',
 },
 {
 title: 'אין שקילות ל-eIDAS',
 description: 'Formy אינה מספקת חתימה מוסמכת (QES) לפי תקנת eIDAS האירופית, וחתימה ישראלית מכל רמה אינה שקולה אוטומטית לרמות של eIDAS או מוכרת בחו״ל.',
 },
]

const signatureFit = [
 {
 title: 'חתימה בטופס Formy',
 description: 'איסוף פרטים וחתימה בטופס, או על עמודי PDF שהעליתם, לצד ראיות החתימה שנשמרות בתהליך.',
 bestFor: 'איסוף פרטים וחתימה בהגשות נפרדות של לקוחות, עובדים או ספקים, או חתימה על חוזה שכבר ניסחתם.',
 evidence: 'התוכן שהחותם רואה, דרישות הגישה, קוד חד-פעמי אם הופעל, ראיות החתימה והפלט שהפקתם.',
 },
 {
 title: 'תמונה או ציור על קובץ',
 description: 'הוספת סימן גרפי למסמך קיים אינה כשלעצמה חתימה קריפטוגרפית.',
 bestFor: 'עבודה עם קובץ שכבר הכנתם, בכלי שתומך בעריכתו.',
 evidence: 'איזה תוכן נשלח, מי הוסיף את הסימן ואיזה תיעוד נשמר מחוץ לקובץ. כלי ה-PDF המקומי של Formy מוסיף תמונת PNG ל-PDF קיים בדפדפן; הוא נפרד מתהליך איסוף התשובות בטופס ואינו אימות קריפטוגרפי.',
 },
 {
 title: 'חתימה מבוססת תעודה',
 description: 'תהליך שבו יש לבדוק גם את התעודה, מנפיק התעודה והחתימה על התוכן, בנפרד מהמראה הגרפי.',
 bestFor: 'צורך מפורש בתעודה או ברמת חתימה מסוימת, לאחר בירור הדרישה.',
 evidence: 'סוג התעודה, תוקפה, שרשרת האמון, ביטול תעודות, התוכן החתום ומקור הזמן. Formy אינה מספקת חתימה מאושרת.',
 },
]

const capabilities = computed(() => [
 {
 title: 'שדה חתימה בכל טופס',
 description: 'מוסיפים שדה חתימה דיגיטלית בלחיצה אחת, מסמנים כשדה חובה ובוחרים אם יופיע בעמוד נפרד בסוף הטופס.',
 bullets: [
 'חתימה בעט באייפד או באנדרואיד, בעכבר במחשב ובאצבע במובייל',
 'תצוגה מקדימה של החתימה לפני הגשה, עם אפשרות לאיפוס',
 'אפשר להוסיף כמה שדות חתימה; שדות שונים אינם הוכחה לחותמים שונים',
 'העלאת תמונה של חתימה במקום ציור זמינה רק במסלולים שכוללים העלאת קבצים, מ-Lite; ב-Free חותמים בציור',
 ],
 },
 {
 title: 'PDF מההגשה או על ה-PDF המקורי',
 description: 'מורידים PDF של כל הגשה חתומה. במצב PDF מקורי, הקובץ שנוצר משלב את העמודים המקוריים עם התשובות והחתימות. ה-PDF אינו נחתם קריפטוגרפית.',
 bullets: [
 'תעודת השלמה עם הראיות הזמינות מצורפת ל-PDF כברירת מחדל בטפסים חדשים, ואפשר לכבות אותה',
 'PDF מקורי: עד 10 MiB, 30 עמודים ו-200 מיקומי שדות; קובץ מוצפן או קובץ שכבר נחתם דיגיטלית נדחה',
 'בסבב חתימות שהושלם, ה-PDF החתום נשלח במייל לכל הצדדים כברירת מחדל; בלי סבב, משלוח עותק במייל דורש הגדרה ובדיקת הנמענים והפלט',
 ],
 },
 {
 title: 'תיעוד טכני לצד החתימה',
 description: 'נתוני הבקשה והאירועים שנאספו מוסיפים הקשר להגשה, לא אימות משפטי או זיהוי עצמאי של אדם.',
 bullets: [
 'זמן שנרשם במערכת, לא חותמת זמן מאומתת של צד שלישי',
 'כתובת IP ודפדפן נשמרים עם כל חתימה, אבל אינם מזהים אדם',
 'שמירת הקשר החתימה אינה תלויה בהפעלת עמודת ה-IP לאנליטיקה במסך "הטפסים שלי"',
 ],
 },
 {
 title: 'התאמה לעסק שלכם',
 description: customDomainsEnabled.value
 ? 'התאימו את חוויית החתימה למיתוג העסקי ולדומיין, ואת תוכן הטופס לשפה של הלקוחות שלכם.'
 : 'התאימו את חוויית החתימה למיתוג העסקי, ואת תוכן הטופס לשפה של הלקוחות שלכם.',
 bullets: [
 'התאמת צבעים, פונט בעברית ולוגו',
 'מסך תודה מותאם עם הוראות המשך',
 customDomainsEnabled.value
 ? 'זכאות לדומיין מותאם מ-Basic, בכפוף לזמינות בפריסה'
 : 'הסרת המיתוג של Formy מ-Lite',
 ],
 },
 {
 title: 'אוטומציות אחרי חתימה',
 description: 'הגשה חתומה אינה סוף התהליך — היא ההתחלה של כל מה שצריך לקרות אצלכם בעסק.',
 bullets: [
 'התראת אימייל ו-PDF לפי הגדרות הטופס והמשלוח',
 'אינטגרציות: Google Sheets ו-Webhooks בכל המסלולים, Slack מ-Basic',
 'בדיקת הנתונים המועברים לפני חיבור למערכת חיצונית',
 ],
 },
 {
 title: 'ניהול תגובות וצוותים',
 description: 'מי שמטפל בלקוחות צריך לראות הכל במקום אחד, לפי תפקיד ולפי הרשאה.',
 bullets: [
 'חיפוש, סינון לפי סטטוס וייצוא של תגובות חתומות',
 'שיתוף צוות והרשאות לפי תפקיד, מ-Basic',
 'מחיקה ידנית בידי משתמש מורשה, בנפרד ממדיניות השמירה האוטומטית',
 ],
 },
])

const workflowSteps = [
 {
 title: 'מוסיפים שדה "חתימה"',
 description: 'בעורך הוסיפו שדה מסוג "חתימה", מתבנית או לטופס קיים, סמנו אותו כחובה והוסיפו מעליו את הנוסח שעליו חותמים. לחתימה על מסמך קיים: "טופס על גבי PDF מקורי" בהגדרות הטופס.',
 },
 {
 title: 'בודקים את הראיות וה-PDF',
 description: 'בהגדרות הטופס, בלשונית "שליחה ותגובות", בדקו: "צירוף אישור השלמת חתימה אלקטרונית" מופעל כברירת מחדל בטפסים חדשים, ו"אימות אימייל החותם (קוד חד-פעמי)" כבוי עד שתפעילו אותו.',
 },
 {
 title: 'בוחרים איך החותם מקבל את המסמך',
 description: 'פרסמו את הטופס ושתפו קישור, הגדירו סבב חתימות שמעביר את המסמך לנמענים לפי סדר, או שלחו לרשימה בשליחה מרוכזת (מ-Lite). קישור ציבורי אינו רשימת נמענים למעקב.',
 },
 {
 title: 'בודקים הגשה אמיתית',
 description: 'מלאו וחתמו עם משיב אחר. במסך "הטפסים שלי" בדקו את ההגשה, הורידו את ה-PDF ולחצו "בדיקת חתימה". פתיחת קישור או הורדת תמונת חתימה אינן הגשה חתומה.',
 },
]

const planTierOrder = ['free', 'lite', 'basic', 'pro', 'enterprise']
const planTiers = planTierOrder.map((key) => ({ key, ...FALLBACK_PLAN_MATRIX.tiers[key] }))
const planColumns = planTiers.map((tier) => ({ key: tier.key, label: tier.key === 'enterprise' ? 'Unlimited' : tier.name }))
// The stamp rides on the uploads plan feature, like a picture of a signature.
const stampPlanName = planColumns[planTiers.findIndex((tier) => tier.features.file_upload)]?.label

const stampWays = [
 'מצלמים חותמת על דף לבן או בוחרים תמונה שלה. הנייר מוסר במכשיר של החותם ונשארת רק הדיו, והתמונה המקורית במרחק לחיצה.',
 'יוצרים חותמת בטופס: שם החברה, ח.פ. או ע.מ., כתובת, צורה מלבנית או עגולה וצבע דיו.',
 'בוחרים חותמת ששמרתם בפעם קודמת בדפדפן הזה, אם ביקשתם לזכור אותה. אפשר לשכוח אותה בכל רגע.',
]

const stampFacts = [
 'בעל הטופס בוחר בכל שדה חתימה: בלי חותמת, חותמת רשות או חותמת חובה. בחותמת חובה, חתימה בלי חותמת לא נשלחת, והחותם רואה הודעה ליד השדה.',
 'ב-PDF החתימה מודפסת מעל החותמת בתיבה אחת, ברוחב של עד כ-10 ס"מ.',
 'החותמת והחתימה נשמרות כשכבות נפרדות לצד התמונה המשולבת, כ-PNG ובלי המידע הנלווה שהיה בקובץ.',
 'בתעודת ההשלמה כל חותמת מופיעה עם טביעת SHA-256, יומן הביקורת רושם מתי נוספה, ובדיקת המסמך מוודאת שהקבצים לא השתנו.',
 'בסבב חתימות קובעים לכל שלב חתימה אם לבקש חותמת. בעל הטופס לא יכול לשים חותמת בשם החותם.',
 'החותמת היא תמונה שהחותם מוסיף. היא לא מאמתת את החברה או את הסמכות לחתום בשמה.',
]
const formatAllowance = (value, suffix = '', unlimited = 'ללא תקרה') => (value === null || value === undefined ? unlimited : `${value}${suffix}`)

const planRows = [
 {
 label: 'מסמכים חתומים',
 cells: planTiers.map((tier) => (tier.key === 'free'
 ? `${tier.limits.signed_submissions_limit} בחודש קלנדרי`
 : formatAllowance(tier.limits.signed_submissions_limit, ' בתקופת חיוב'))),
 },
 {
 label: 'שלבים בסבב חתימות',
 cells: planTiers.map((tier) => (tier.limits.max_signing_steps === null ? 'עד 20 (תקרת שמירה)' : String(tier.limits.max_signing_steps))),
 },
 {
 label: 'תעודת השלמה, יומן ביקורת וקוד חד-פעמי',
 cells: planTiers.map((tier) => (tier.features.evidence_chain && tier.features.identity_verification ? 'כלול' : 'לא כלול')),
 },
 {
 label: 'חתימה וחותמת (חתימה מעל חותמת החברה)',
 cells: planTiers.map((tier) => (tier.features.file_upload ? 'כלול' : 'לא כלול')),
 },
 {
 label: 'שליחה מרוכזת לרשימה',
 cells: planTiers.map((tier) => (tier.features.bulk_send ? 'כלול' : 'לא כלול')),
 },
 {
 label: 'הודעות SMS בחודש (גם לבקשות חתימה)',
 cells: planTiers.map((tier) => (tier.features.phone_delivery ? formatAllowance(tier.limits.messaging_credits_per_month, '', 'ללא תקרה חודשית') : 'לא כלול')),
 },
]

const planNotes = [
 'טפסים ותגובות ללא חתימה אינם מוגבלים בשום מסלול, כולל Free.',
 'בתשלום שנתי, מכסות המסמכים החתומים של השנה מצטברות למאגר אחד.',
 'שליחה מרוכזת ו-SMS אינם כלולים בתקופת הניסיון של Basic, רק במנוי בתשלום.',
 'SMS לחותם יוצא רק למספר שיש לו הרשאה רשומה בסביבת העבודה; בלעדיה הבקשה נשלחת במייל בלבד.',
 'PDF מקורי זמין בכל המסלולים; הקובץ נספר באחסון של סביבת העבודה.',
]

const notSupported = [
 'אין חתימה אלקטרונית מאושרת או מאובטחת, ו-Formy אינה גורם מאשר.',
 'אין חותמת זמן של צד שלישי וחתימה קריפטוגרפית (PAdES) על קובץ ה-PDF.',
 'קוד חד-פעמי, במייל או ב-SMS, אינו אימות זהות.',
 'אין שליחת בקשות חתימה בוואטסאפ; את הקישור אפשר לשתף בוואטסאפ בעצמכם.',
 'אין חתימה על PDF מוצפן, על PDF שכבר נחתם דיגיטלית או על PDF עם שדות טופס אינטראקטיביים.',
 'אין שלבים מקבילים בעורך הסבב; השלבים רצים אחד אחרי השני.',
]

const useCases = [
 {
 label: 'אישור קריאת נוהל לעובד',
 description: 'כל עובד מאשר בטופס שקרא את הנוהל, וההגשה שלו נשמרת בנפרד עם שמו והחתימה. כשהנוהל מתעדכן, משתפים שוב את אותו טופס.',
 },
 {
 label: 'קליטת עובד חדש',
 description: 'פרטי העובד והחתימה באותה הגשה. בדקו בנפרד דרישות לחוזים ולמסמכי מס; תבנית אינה אישור להגשה.',
 },
 {
 label: 'אישור קבלת ציוד והשבתו',
 description: 'פרטי הציוד ואישור הקבלה בהגשה אחת לכל עובד או לקוח, ואותו טופס שוב בהשבה. צירוף תמונות תלוי בשדה העלאת קבצים (מ-Lite).',
 },
 {
 label: 'NDA והסכמי סודיות',
 description: 'איסוף פרטי הצדדים וחתימה על תוכן שנבדק ואושר לתהליך שלכם.',
 },
 {
 label: 'הצהרות בריאות לפעילויות וקייטנות',
 description: 'לפני איסוף מידע רפואי או פרטי קטינים, בדקו את נוסח הטופס, הרשאות הגישה ודרישות ההסכמה עם בעל מקצוע מתאים.',
 },
 {
 label: 'חוזי שירות וחוזי לקוח',
 description: 'פרטי בקשת שירות, תנאים וחתימה באותה הגשה, לאחר בדיקת התאמת התוכן והתהליך.',
 },
 {
 label: 'אישורי שימוש בתמונה ומדיה',
 description: 'איסוף פרטים וחתימה על נוסח הרשאה שבחנתם; החתימה לבדה אינה מאמתת הורות או סמכות לתת הרשאה.',
 },
 {
 label: 'אישורי קבלן וספק',
 description: 'פרטי עבודה, מסירה וחתימה על הטופס, בלי להחליף חשבונית או אישור מס.',
 },
]

// The section's own item: Form 101 is the official PDF and its guide, not a
// Formy template (docs/seo/form-101-employer-boundaries.mdx). The templates
// after it are the gallery's forms that already hold a signature field.
const signatureLeadItems = [
 {
 label: 'טופס 101: PDF רשמי ומדריך',
 description: 'קובץ PDF רשמי להורדה ומדריך למילוי, לא תבנית לאיסוף פרטי מס מקוון ב-Formy. בדקו את דרישות המילוי וההגשה מול הגורם המקבל.',
 to: '/templates/form-101',
 },
]
const signatureTemplatesIntro = 'התבניות הן נקודת פתיחה לעריכה, לא נוסח שאושר משפטית או להגשה לרשות. בדקו את התוכן, השדות ודרישות הגוף המקבל לפני השימוש; במסמכים רפואיים, משפטיים או לצורכי מס נדרשת בחינת התהליך עם בעל מקצוע מתאים. בכל תבנית מהגלריה כאן כבר יש שדה חתימה בטופס, ולידה כתובים שדות החתימה שבה.'

const relatedLinks = [
 {
 label: 'שליחת מסמך לחתימה',
 description: 'סבב חתימות שעובר בין החותמים לפי הסדר, שליחה מרוכזת לרשימה (מ-Lite), תזכורות ומעקב אחרי כל נמען.',
 to: '/features/send-for-signature',
 },
 {
 label: 'ייצוא טפסים ל-PDF בעברית',
 description: 'הגדרת PDF מההגשה ובחירת התוכן; תעודת ההשלמה נכללת כברירת מחדל בטפסים חדשים.',
 to: '/features/pdf-export',
 },
 {
 label: 'המרת טופס נייר לטופס דיגיטלי',
 description: 'כבר יש לכם הסכם או הצהרה מודפסים? מעלים צילום או PDF ומקבלים גרסה מקוונת שאפשר להחתים.',
 to: '/features/paper-form-to-digital',
 },
 {
 label: 'העלאת קבצים בטפסים',
 description: 'אוספים מסמכים מצורפים לצד החתימה (מ-Lite), כמו תעודות, אישורים וצילומים, באותה הגשה.',
 to: '/features/file-upload',
 },
 {
 label: 'אינטגרציות ואוטומציות',
 description: 'אפשרויות חיבור למערכות אחרות: Google Sheets ו-Webhooks בכל המסלולים, Slack מ-Basic; בדקו הרשאות ומה מועבר בכל חיבור.',
 to: { name: 'integrations' },
 },
 {
 label: 'חתימה דיגיטלית על מסמך: איך חותמים ומה קובע החוק',
 description: 'שלושת סוגי החתימה לפי סעיפי החוק, מה מוכיחה חותמת זמן ומה Formy שומרת עם כל חתימה.',
 to: '/blog/digital-signature-complete-guide',
 },
 {
 label: 'חתימה דיגיטלית בנייד',
 description: 'איך חותמים על מסמך מהטלפון באייפון ובאנדרואיד, ומה רואה מי שחותם מהטלפון על טופס ששלחתם לו.',
 to: '/blog/mobile-digital-signature',
 },
 {
 label: 'חתימה דיגיטלית חינם',
 description: 'לחתום פעם אחת על מסמך או לאסוף חתימות מאחרים שוב ושוב: מה כל מסלול חינמי נותן.',
 to: '/blog/free-digital-signature',
 },
 {
 label: 'חתימה דיגיטלית לעורכי דין',
 description: 'בדיקת התאמה לפני החתמת לקוחות: הגורמים המאשרים הרשומים, ומה Formy עושה בתהליך ומה לא.',
 to: '/blog/digital-signature-for-lawyers',
 },
 {
 label: 'חותמת דיגיטלית לעסק',
 description: 'יוצרים תמונת חותמת לעסק, מוסיפים אותה למסמך Word או PDF, ומה ההבדל בינה לבין חתימה לפי החוק.',
 to: '/blog/digital-stamp-guide',
 },
 {
 label: 'מחולל חתימה גרפית חינם',
 description: 'מציירים או מקלידים חתימה ומורידים PNG שקוף, בדפדפן ובלי חשבון.',
 to: '/tools/signature-maker',
 },
]

const securityPoints = [
 {
 title: 'גישה להגשות',
 description: 'הגישה להגשות במסך "הטפסים שלי" כפופה להרשאות הטופס וסביבת העבודה. בדקו מי בצוות יכול לצפות, לייצא ולמחוק; אין להסיק מכך שקיים לוג זמין של כל צפייה או שיתוף.',
 },
 {
 title: 'מחיקה אוטומטית והחרגות',
 description: 'תקופת מחיקה אוטומטית מוגדרת לכל טופס ואינה מופעלת כברירת מחדל. היא אינה מוחקת הגשות חתומות, הגשות עם ראיות חתימה או הגשות המקושרות למסמך שהופק ב-Morning.',
 },
 {
 title: 'מחיקה ידנית ועותקים',
 description: 'משתמש מורשה יכול לבצע מחיקה ידנית גם של הגשה המוחרגת מהמחיקה האוטומטית. אין בכך הבטחה למחיקת עותקים שכבר הורדו, נשלחו במייל או הועברו לאינטגרציה; טיפול בגיבויים ובבקשות מידע דורש בירור נפרד.',
 },
 {
 title: 'מידע רגיש והסכמים',
 description: 'החליטו אילו פרטים נחוצים, מי רשאי לקבלם ולכמה זמן צריך לשמור אותם. תיבת הסכמה, הצפנה או שדה חתימה אינם לבדם אישור לעמידה בדרישות פרטיות או אבטחה.',
 },
 {
 title: 'מה לבקש בבדיקת רכש',
 description: 'בקשו מידע עדכני על מיקום האחסון, ספקי משנה, גישה למידע, הסכמי עיבוד, תהליך מחיקה ויכולת שחזור. אין להסיק מהצהרה של ספק ענן או מהגדרת מוצר שהבקרה נבדקה עבור השירות שלכם.',
 },
 {
 title: 'תעודת השלמה ושיתוף',
 description: 'תעודת ההשלמה, שמופעלת כברירת מחדל בטפסים חדשים, מציגה למקבלי ה-PDF פרטי תיעוד כמו כתובת IP, דפדפן וכתובות המייל של המשתתפים. בדקו מי מקבל את הקובץ, וכבו אותה אם צריך. שמרו על פרטיות קישור האימות: מי שמחזיק במזהה יכול לצפות בסיכום הבדיקה.',
 },
]

const comparisonRows = [
 {
 criterion: 'קובץ קיים או טופס',
 formy: 'אוספים פרטים וחתימה בטופס, או מעלים PDF לא חתום וממקמים עליו שדות לחתימה על העמודים המקוריים',
 check: 'האם נדרש לשמור על קובץ מקורי, לערוך אותו או לאסוף תשובות מובנות?',
 },
 {
 criterion: 'עברית ומובייל',
 formy: 'עורך וטפסים בעברית עם חתימה בדפדפן',
 check: 'בדקו טופס אמיתי, עותק PDF ותצוגת נייד בשפה הנדרשת.',
 },
 {
 criterion: 'אימות ותיעוד',
 formy: 'קוד חד-פעמי לחותם אם הופעל (כבוי כברירת מחדל), ויומן ביקורת משורשר עם ראיות החתימה',
 check: 'איזו זהות נבדקת, אילו ראיות נשמרות, ומה חסר כשאפשרות לא הופעלה?',
 },
 {
 criterion: 'PDF ותעודה',
 formy: 'תעודת השלמה מסכמת את רשומות התהליך (מופעלת כברירת מחדל בטפסים חדשים), ואינה תעודה מגורם מאשר',
 check: 'האם הקובץ חתום קריפטוגרפית, מי מנפיק את התעודה ואיך בודקים אותה?',
 },
 {
 criterion: 'שמירה ומחיקה',
 formy: 'הגשות חתומות מוחרגות ממחיקה אוטומטית; מחיקה ידנית נשארת אפשרית',
 check: 'מי יכול למחוק, מה קורה לעותקים ולגיבויים, ומהי מדיניות הארגון?',
 },
]

const evidenceComparisonRows = [
 {
 criterion: 'מועד החתימה',
 formy: 'זמן השרת ברגע שההגשה התקבלה. זמני הדפדפן נשמרים בנפרד, כדיווח של המכשיר בלבד',
 limit: 'זמן מערכת, לא חותמת זמן מאומתת של צד שלישי',
 },
 {
 criterion: 'כתובת IP ודפדפן',
 formy: 'נשמרים עם כל חתימה, גם כשהטופס אינו שומר IP לתגובות רגילות',
 limit: 'כתובת ודפדפן אינם מזהים אדם; כתובת IP יכולה להיות משותפת לכמה אנשים',
 },
 {
 criterion: 'טביעת אצבע של התשובות',
 formy: 'גיבוב SHA-256 של נתוני התגובה שנחתמו',
 limit: 'שינוי בנתונים יתגלה בבדיקה, אבל זו לא חתימה קריפטוגרפית על קובץ ה-PDF',
 },
 {
 criterion: 'הסכמה לחתימה אלקטרונית',
 formy: 'כל חותם מאשר בעצמו נוסח הסכמה. נשמרים גרסת הנוסח, טביעת SHA-256 שלו, זמן שרת, כתובת IP ודפדפן',
 limit: 'הסכמה מתעדת כוונה שהוצהרה, לא את זהות מי שסימן אותה',
 },
 {
 criterion: 'יומן ביקורת החתימה',
 formy: 'פעולות המילוי והחתימה (פתיחת הטופס, הצגת הנוסח, ההסכמה, ציור החתימה והשליחה) משורשרות בגיבובי SHA-256',
 limit: 'השרשרת חושפת מחיקה, שינוי או החלפת סדר של פעולה; היא לא מונעת שינוי, ואינה תיעוד של כל צפייה או ייצוא אחרי החתימה',
 },
 {
 criterion: 'החלטות בסבב חתימות',
 formy: 'כל חתימה, אישור או דחייה של משתתף נקשרים לקודמים בשרשרת שמאומתת במפתח ראיות ייעודי (HMAC-SHA-256), ומעוגנת לראיות החתימה של ממלא הטופס כשהוא חתם',
 limit: 'המפתח מוחזק בידי Formy, ולכן זו בדיקה של רשומות Formy ולא אימות בלתי תלוי',
 },
 {
 criterion: 'מה החותם ראה',
 formy: 'עותק של נוסח הטופס בזמן החתימה נשמר ומאומת יחד עם הראיות',
 limit: 'אינו הוכחה שהחותם קרא את המסמך',
 },
 {
 criterion: 'קוד חד-פעמי',
 formy: 'כשהופעל: רשומה שהקוד אושר, ובאיזה ערוץ נשלח',
 limit: 'מראה גישה לתיבת האימייל או לטלפון, לא זהות אזרחית או סמכות לחתום',
 },
 {
 criterion: 'עותק ה-PDF השמור',
 formy: 'טביעת SHA-256 של קובץ ה-PDF שנוצר בחתימה נשמרת בארכיון, ואפשר להשוות אליה קובץ שקיבלתם',
 limit: 'התאמה מראה שהקובץ זהה לעותק השמור. היא אינה אימות קריפטוגרפי של חתימה, של תעודה או של ביטול תעודה',
 },
 {
 criterion: 'תעודת השלמה',
 formy: 'עמודים בסוף ה-PDF שמסכמים את הרכיבים, עם מזהה וקישור לבדיקה',
 limit: 'אינה תעודה אלקטרונית מגורם מאשר',
 },
]

const faqItems = [
 {
 question: 'האם חתימה דיגיטלית ב-Formy קבילה משפטית בישראל?',
 answer: 'לפי סעיף 3(א) לחוק חתימה אלקטרונית, חתימה אינה נפסלת כראיה רק משום שהיא אלקטרונית, ומאז תיקון מס׳ 3 (2018) אפשר לקיים דרישת חתימה שבחיקוק גם בחתימה אלקטרונית שאינה מאושרת, אם מתקיימות תכליות הדרישה ברמת ודאות מספקת בנסיבות העניין. Formy מספקת חתימה אלקטרונית רגילה עם ראיות; היא אינה גורם מאשר, אינה מנפיקה חתימה מאושרת ואינה מבטיחה קבילות, אכיפה או קבלה של מסמך. בדקו דרישות מיוחדות עם הגוף המקבל ובעל מקצוע מתאים.',
 },
 {
 question: 'מה ההבדל בין חתימה דיגיטלית רגילה לחתימה אלקטרונית מאושרת?',
 answer: 'החוק מבחין בשלוש רמות. חתימה אלקטרונית מאובטחת עומדת בארבעה תנאים: היא ייחודית לבעל אמצעי החתימה, מאפשרת לזהות אותו לכאורה, הופקה באמצעי שבשליטתו הבלעדית ומאפשרת לזהות שינוי במסמך אחרי החתימה. חתימה מאושרת היא חתימה מאובטחת שגורם מאשר רשום הנפיק לה תעודה, והיא מוסיפה ראיה לכאורה שבעל אמצעי החתימה הוא שחתם. Formy מספקת חתימה אלקטרונית רגילה; קוד חד-פעמי, גיבוב או קובץ PDF אינם הופכים אותה למאובטחת או למאושרת.',
 },
 {
 question: 'אפשר לחתום חתימה דיגיטלית אונליין ישר מהנייד?',
 answer: 'כן. המשיב פותח את הטופס בדפדפן בטלפון, באייפד או במחשב, ממלא וחותם: מצייר את החתימה באצבע, בעט או בעכבר. העלאת תמונה של חתימה במקום ציור זמינה רק בטפסים שהמסלול שלהם כולל העלאת קבצים, מ-Lite; ב-Free חותמים בציור. בדקו את הטופס במכשירים של הנמענים, במיוחד אם יש בו טקסט ארוך או PDF מקורי לצפייה.',
 },
 {
 question: 'מה כולל ה-PDF ומהי תעודת ההשלמה?',
 answer: 'ה-PDF כולל את נתוני הטופס והחתימה. בטפסים חדשים מצורפת אליו כברירת מחדל תעודת השלמת חתימה אלקטרונית (ואפשר לכבות אותה), שמציגה את מועד החתימה, כתובת ה-IP והדפדפן, ההסכמה לחתימה, טביעת SHA-256 של התשובות, סבב החתימות ויומן הביקורת, עם מזהה וקישור לבדיקה. היא אינה תעודה דיגיטלית מגורם מאשר. בסבב חתימות שהושלם, Formy שולחת כברירת מחדל את ה-PDF החתום במייל לכל הצדדים, ואם התעודה פעילה היא נכללת בו, לכן בדקו מראש מה מופיע בה. בטופס עם "שאלון מוגן" ה-PDF לא נשלח במייל, ובלי סבב משלוח עותק במייל דורש הגדרה מתאימה.',
 },
 {
 question: 'אפשר להשתמש ב-Formy כדי לחתום על PDF קיים?',
 answer: 'כן. במצב "טופס על גבי PDF מקורי" מעלים PDF לא חתום, עד 10 MiB ו-30 עמודים, ממקמים עליו שדות מהטופס, והחותמים ממלאים וחותמים על העמודים המקוריים. קובץ מוצפן, קובץ שכבר נחתם דיגיטלית או PDF עם שדות טופס אינטראקטיביים נדחים. בטופס רגיל, בלי PDF מקורי, נוצר PDF חדש מההגשה. בנפרד, כלי ה-PDF המקומי בעמוד המדריך לחתימה על PDF מוסיף תמונת PNG לקובץ קיים בדפדפן ומאפשר להוריד עותק מעודכן. הכלי אינו מאמת זהות, תעודה או חתימה קריפטוגרפית, ואין הבטחה לשימור תוקפה של חתימה קריפטוגרפית קיימת.',
 },
 {
 question: 'צריך להוריד תוכנה או להירשם כדי לחתום?',
 answer: 'לא. ממלאים וחותמים בדפדפן, בלי להתקין תוכנת חתימה. בטופס ציבורי שאינו דורש התחברות, המשיב גם אינו צריך לפתוח חשבון Formy. הגדרות הטופס יכולות לדרוש סיסמה או אימות אימייל, ולכן בדקו את חוויית הנמען לפני השיתוף. אם נדרשים תעודה דיגיטלית או אימות של קובץ שנחתם במערכת אחרת, צריך כלי שתומך בכך.',
 },
 {
 question: 'איך עובד התיעוד של החתימה (audit trail)?',
 answer: 'יומן ביקורת החתימה רושם את פעולות המילוי והחתימה, כמו פתיחת הטופס, הצגת נוסח ההסכמה, אישור ההסכמה, ציור החתימה והשליחה. כל פעולה נקשרת לקודמת בגיבוב SHA-256, כך שמחיקה, שינוי או החלפת סדר של פעולה מתגלים בבדיקה. לצד היומן נשמרים זמן השרת, כתובת ה-IP, הדפדפן, טביעת התשובות וההסכמה, ובסבב חתימות גם ההחלטה של כל משתתף. זה אינו רישום של כל צפייה או ייצוא אחרי החתימה. הקשר החתימה נשמר בנפרד מאפשרות עמודת ה-IP לאנליטיקה.',
 },
 {
 question: 'אפשר להחתים כמה אנשים על אותו טופס?',
 answer: 'כן, בסבב חתימות: אחרי שהטופס מולא ונשלח, הוא עובר לפי הסדר שקבעתם לחותמים, למאשרים ולמקבלי עותק, וכל אחד מקבל קישור אישי. מסמך אחד נספר פעם אחת במכסה, גם כשחותמים עליו כמה אנשים. כמה שדות חתימה באותה הגשה אינם הוכחה לכך שאנשים שונים חתמו. ההגדרה, התזכורות והמגבלות מפורטות בעמוד שליחת מסמך לחתימה.',
 },
 {
 question: 'איך עושים חתימה דיגיטלית בחינם?',
 answer: 'פותחים חשבון במסלול Free, מוסיפים שדה חתימה לטופס ובודקים את התהליך עם משיב אחר. ב-Free אפשר להחתים 5 מסמכים בחודש קלנדרי, עם תעודת השלמה, יומן ביקורת וסבב חתימות של עד 3 שלבים; טפסים ותגובות ללא חתימה אינם מוגבלים גם בחינם. המכסות של שאר המסלולים מפורטות בעמוד המחירים.',
 },
 {
 question: 'איך מחברים את ההגשה החתומה ל-CRM, Slack או Google Sheets?',
 answer: 'באזור האינטגרציות בוחרים חיבור (Google Sheets ו-Webhooks בכל המסלולים, Slack מ-Basic) ומגדירים את הפעולה והמידע שיועבר. אין להסיק שה-PDF או כל ראיות החתימה נכללים בכל חיבור. בדקו משלוח לדוגמה והרשאות במערכת המקבלת לפני שימוש בנתוני לקוחות.',
 },
 {
 question: 'כמה זמן נשמרת ההגשה החתומה וה-PDF?',
 answer: 'הגדרת מחיקה אוטומטית אינה פעילה כברירת מחדל. גם כשהוגדרה, היא אינה מוחקת הגשות חתומות או הגשות עם ראיות חתימה; משתמש מורשה יכול למחוק אותן ידנית. אין כאן הבטחת שמירה לתקופה קבועה או מחיקה מכל גיבוי ועותק. קבעו מדיניות מתאימה ובדקו את גבולותיה לפני הסתמכות על האחסון.',
 },
 {
 question: 'אפשר להחתים לקוח שמדבר ערבית, רוסית או אנגלית?',
 answer: 'אפשר לערוך את תוכן הטופס בשפה הדרושה; ממשק הטופס, כולל נוסח ההסכמה לחתימה, מוצג בעברית, או באנגלית כשתוכן הטופס כתוב באנגלית. בדקו בנפרד את הניסוח, כיווניות הטקסט, מסך החתימה וה-PDF; כתיבת הטופס בשפה אחרת אינה אישור לתרגום או לפרשנות המשפטית של המסמך.',
 },
 {
 question: 'האם חתימה סרוקה או צילום של חתימה ידנית קבילים כמו חתימה דיגיטלית?',
 answer: 'החוק מגדיר חתימה אלקטרונית בהגדרה רחבה: "חתימה שהיא מידע אלקטרוני או סימן אלקטרוני, שהוצמד או שנקשר למסר אלקטרוני" (סעיף 1), וקובע ש"לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית" (סעיף 3(א)). תמונה של חתימה שצורפה למסמך אינה נפסלת רק משום שהיא אלקטרונית, אבל היא גם אינה מראה לבדה מי הוסיף אותה, מתי ועל מה. בטופס Formy נשמרים לצד החתימה זמן השרת, כתובת ה-IP, הדפדפן, ההסכמה ויומן הביקורת. כמה משקל יש לכל אלה, נקבע לפי הנסיבות והראיות.',
 },
 {
 question: 'האם החותם צריך תעודת זהות או הזדהות מיוחדת כדי לחתום?',
 answer: 'שדה החתימה אינו דורש תעודה דיגיטלית. אפשר להפעיל קוד חד-פעמי, במייל או ב-SMS (מ-Lite), אך הוא מראה גישה לתיבה או לטלפון ואינו בודק זהות אזרחית או סמכות חתימה. אל תוסיפו מספר תעודת זהות או צילום תעודה רק כדי ליצור מראית עין של אימות; אספו מידע כזה רק כשיש צורך ובסיס מתאים לתהליך.',
 },
 {
 question: 'איך אני מוודא שטופס באמת נחתם ולא שונה אחרי החתימה?',
 answer: 'בתגובה החתומה לוחצים "בדיקת חתימה", או נכנסים לקישור שבתעודת ההשלמה. הבדיקה מחשבת מחדש את גיבוב התוכן השמור ואת שרשראות יומן הביקורת והמשתתפים, ויכולה להשוות טביעת SHA-256 של קובץ PDF שבחרתם לעותק שבארכיון. זו בדיקת עקביות של רשומות Formy, לא הוכחה שאי אפשר לשנות אותן, ולא אימות של תעודה קריפטוגרפית, של זהות אדם או של חותמת זמן חיצונית. ראיות הסכמה ואימייל מוצגות רק כשנרשמו. שמרו את מזהה הבדיקה פרטי.',
 },
 {
 question: 'מה קורה אם צריך להחתים על צוואה?',
 answer: 'לפי התוספת הראשונה לחוק, צוואה לפי סעיפים 20 או 22 לחוק הירושה דורשת חתימה אלקטרונית מאושרת, וצוואה בכתב יד אינה ניתנת לחתימה אלקטרונית. Formy אינה מספקת חתימה מאושרת, ולכן טופס שמטרתו מוגדרת "עריכת צוואה / מסמך ירושה" אינו מאפשר שדה חתימה או סבב חתימות. לצוואה פונים לעורך דין.',
 },
 {
 question: 'האם קוד אימות ב-SMS מוכיח מי חתם?',
 answer: 'לא. הקוד החד-פעמי כבוי כברירת מחדל. כשמפעילים אותו, הוא נשלח במייל, או ב-SMS (מ-Lite) כשהשלב בסבב משתמש ב-SMS ולמספר יש הרשאה רשומה בסביבת העבודה. הוא מראה שמי שהזין אותו קיבל גישה לתיבה או לטלפון באותו רגע, לא מי האדם.',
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
 ogImageWidth: 1200,
 ogImageHeight: 630,
 ogImageAlt: () => `${appName.value} — חתימה בטופס בעברית והפקת PDF מההגשה`,
 twitterCard: 'summary_large_image',
 twitterTitle: seoTitle,
 twitterDescription: seoDescription,
 twitterImage: ogImage,
 breadcrumbs: [
 { name: 'בית', url: '/' },
 { name: 'יכולות', url: '/features' },
 { name: 'חתימה דיגיטלית', url: '/features/digital-signature' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'ds-webpage-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'WebPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: seoTitle.value,
 description: seoDescription.value,
 headline: 'חתימה דיגיטלית אונליין: הלקוח חותם מהנייד על טופס או על PDF שהעליתם',
 inLanguage: 'he-IL',
 datePublished: '2026-05-24',
 dateModified: lastUpdatedIso,
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 author: authorPersonJsonLd(TOMER_GAL, seoOrigin.value, { image: 'avatar' }),
 publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 primaryImageOfPage: {
 '@type': 'ImageObject',
 url: absoluteAsset(heroImage),
 width: heroShot.width,
 height: heroShot.height,
 caption: heroShot.caption,
 },
 about: [
 { '@type': 'Thing', name: 'חתימה דיגיטלית' },
 { '@type': 'Thing', name: 'חתימה דיגיטלית בעברית' },
 { '@type': 'Thing', name: 'חתימה אלקטרונית רגילה' },
 { '@type': 'Thing', name: 'טופס עם חתימה דיגיטלית' },
 { '@type': 'Thing', name: 'החתמה מרחוק' },
 { '@type': 'Thing', name: 'חתימה על PDF' },
 { '@type': 'Thing', name: 'יומן ביקורת חתימה' },
 { '@type': 'Thing', name: 'תעודת השלמת חתימה אלקטרונית' },
 ],
 mainEntity: { '@id': `${canonicalUrl.value}#service` },
 })),
 },
 {
 type: 'application/ld+json',
 key: 'ds-software-jsonld',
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
 featureList: capabilities.value.flatMap((capability) => [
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
 key: 'ds-service-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'Service',
 '@id': `${canonicalUrl.value}#service`,
 serviceType: 'חתימה דיגיטלית בעברית בתוך טפסים מקוונים',
 name: `${appName.value} — חתימה דיגיטלית בעברית`,
 description: seoDescription.value,
 url: canonicalUrl.value,
 inLanguage: 'he-IL',
 availableLanguage: ['he-IL', 'en'],
 mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
 areaServed: { '@type': 'Country', name: 'IL' },
 audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, עמותות ומוסדות חינוך בישראל' },
 provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
 category: 'Electronic Signature',
 serviceOutput: [
 'PDF של המסמך החתום, עם תעודת השלמה כברירת מחדל בטפסים חדשים',
 'ראיות חתימה: זמן שרת, כתובת IP ודפדפן, טביעת SHA-256 של התשובות, הסכמה לחתימה ויומן ביקורת משורשר',
 'חתימה על עמודי PDF מקורי שהועלה',
 'רשומת הגשה עם פרטי המילוי והחתימה',
 ],
 hasOfferCatalog: {
 '@type': 'OfferCatalog',
 name: 'יכולות חתימה דיגיטלית',
 itemListElement: capabilities.value.map((cap) => ({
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
 key: 'ds-howto-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'HowTo',
 '@id': `${canonicalUrl.value}#howto`,
 name: `איך להחתים לקוח על טופס דיגיטלי בעברית עם ${appName.value}`,
 description: 'מגדירים תוכן ושדה חתימה, בוחרים גישה ומשלוח ובודקים את ההגשה והפלט עם משיב אחר לפני שימוש עסקי.',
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
 key: 'ds-itemlist-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'ItemList',
 '@id': `${canonicalUrl.value}#capabilities-list`,
 name: 'יכולות חתימה דיגיטלית ב-Formy',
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
 key: 'ds-faq-jsonld',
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
