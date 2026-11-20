<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!--
      The hero splits into its 7/5 columns from lg only while the section has
      56rem of room. Media queries do not grow with the page's text size, so
      at 200% text the twelve-column grid's eleven 3.5rem gaps alone outgrew
      1280px and pushed "בקצרה" 32px past the left edge; measured in rem, the
      room shrinks with the text, and the aside wraps under the copy instead.
    -->
    <section class="@container border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="paper-hero-heading">
      <div class="mx-auto grid max-w-7xl items-start gap-10 lg:@min-[56rem]:grid-cols-12 lg:@min-[56rem]:gap-14">
        <div class="lg:@min-[56rem]:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-600">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="underline underline-offset-4">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="underline underline-offset-4">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">{{ page.breadcrumb }}</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">{{ page.eyebrow }}</p>
          <h1 id="paper-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="paper-form-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="paper-form-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="paper-form-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_paper_form_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומכסות AI בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="paper-form-byline">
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
                <NuxtLink
                  v-if="authorPath"
                  :to="authorPath"
                  rel="author"
                  class="font-semibold text-brand-700 underline underline-offset-4"
                >{{ author.name }}</NuxtLink>
                <span v-else class="font-semibold text-ink-800">{{ author.name }}</span>, {{ author.role }}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>עודכן לאחרונה: <time :datetime="verifiedAt">{{ verifiedLabel }}</time></span>
          </p>
        </div>

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:@min-[56rem]:col-span-5" aria-labelledby="paper-facts-heading">
          <h2 id="paper-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">{{ fact.detail }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים והקוד של Formy.
          </p>
        </aside>
      </div>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section
      v-if="guestOpen"
      id="try"
      class="scroll-mt-24 border-b border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10"
      aria-labelledby="paper-try-heading"
      data-testid="paper-form-guest-converter"
    >
      <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-12 lg:gap-12">
        <div class="lg:col-span-5">
          <h2 id="paper-try-heading" class="text-3xl font-bold text-ink-950">{{ guestConverter.heading }}</h2>
          <p class="mt-4 text-base leading-7 text-ink-700">{{ guestConverter.intro }}</p>
          <ul class="mt-4 list-disc space-y-2 ps-5 text-sm leading-6 text-ink-700">
            <li v-for="line in guestConverter.limits" :key="line">{{ line }}</li>
          </ul>
          <p class="mt-4 text-sm leading-6 text-ink-700">{{ guestConverter.accountRoute }}</p>
        </div>
        <div class="lg:col-span-7">
          <GuestAiConverter v-if="hasMounted" />
          <p v-else class="text-sm leading-6 text-ink-600">{{ guestConverter.checking }}</p>
        </div>
      </div>
    </section>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-what-heading" class="text-3xl font-bold text-ink-950">מה Formy עושה עם הטופס שהעליתם</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ whatIntro }}</p>
        <h3 class="mt-8 text-xl font-bold text-ink-950">מה ה-AI מתבקש לעשות עם המסמך</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="rule in whatRules" :key="rule" class="leading-7 text-ink-700">{{ rule }}</li>
        </ul>
        <ul class="mt-8 space-y-3">
          <li v-for="note in whatNotes" :key="note" class="rounded-lg border border-ink-200 bg-white p-4 leading-7 text-ink-800">{{ note }}</li>
        </ul>
        <p class="mt-8 leading-8 text-ink-700">
          טופס חדש מתיאור במילים, בלי מסמך:
          <NuxtLink to="/features/ai-form-builder" class="font-semibold text-brand-700 underline underline-offset-4">יצירת טופס עם AI</NuxtLink>.
          שאלות ממסמך שנכנסות לטופס שכבר קיים:
          <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4">עוזר AI לעריכת טופס קיים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="how" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-how-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-how-heading" class="text-3xl font-bold text-ink-950">איך הופכים טופס קיים לטופס דיגיטלי, שלב אחר שלב</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים במסך יצירת הטופס, עם השמות שמופיעים בו. ההמרה זמינה בכל המסלולים, כולל Free, אחרי כניסה לחשבון.
        </p>
        <ol class="mt-8 space-y-6">
          <li v-for="(step, index) in setupSteps" :id="`how-step-${index + 1}`" :key="step.name" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.name }}</h3>
            <p class="mt-2 leading-7 text-ink-700">{{ step.text }}</p>
          </li>
        </ol>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in setupNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <HelpArticleCallout to="/help/pdf-to-online-form" />
      </div>
    </section>

    <section id="files" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-files-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="paper-files-heading" class="text-3xl font-bold text-ink-950">אילו קבצים אפשר להעלות, ועד כמה</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הקוד והגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="סוגי הקבצים שאפשר להמיר">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">סוגי הקבצים שאפשר להמיר לטופס ב-Formy, ואיך ה-AI קורא כל סוג</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוג</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פורמטים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך הוא נקרא</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in fileRows" :key="row.kind" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.kind }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.formats }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.read }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של ההמרה">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של המרת מסמך לטופס ב-Formy: גודל קובץ, גודל בקשה, עמודים, קבצים ושאלות</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מגבלה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">ערך</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in limitRows" :key="row.limit" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.limit }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.value }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 class="mt-10 text-xl font-bold text-ink-950">לפי מסלול</h3>
        <div class="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="ההמרה לפי מסלול">
          <table class="w-full min-w-[40rem] text-sm">
            <caption class="sr-only">המרת מסמך לטופס בכל מסלול של Formy: בקשות AI בחודש, קבצים בבקשה, שאלות בטופס מפורסם ורשימת פריטים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בקשות AI בחודש</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">קבצים בבקשה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שאלות בטופס מפורסם</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">רשימת פריטים מטבלה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.requests }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.files }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.questions }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.itemLists }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in costPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כל מה שכלול בכל מסלול:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="reads" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-reads-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="paper-reads-heading" class="text-3xl font-bold text-ink-950">מה ה-AI בונה מכל חלק בטופס, ומה בודקים בעצמכם</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">
          העמודה האמצעית היא מה שההנחיות של Formy אומרות ל-AI לבנות, או מה שהמסלול מאפשר לו. מודל יכול לטעות, ולכן העמודה השלישית חשובה לא פחות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה בודקים בטיוטה">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">מה ה-AI של Formy בונה מכל סוג של שורה בטופס נייר, ומה בודקים בטיוטה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה יש בטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה ה-AI בונה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה בודקים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in readRows" :key="row.paper" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.paper }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.builds }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.check }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 max-w-4xl leading-8 text-ink-700">
          שורות שחוזרות (מ-Basic):
          <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס</NuxtLink>.
          שאלה שמופיעה רק לפי תשובה:
          <NuxtLink to="/features/conditional-logic" class="font-semibold text-brand-700 underline underline-offset-4">לוגיקה מותנית</NuxtLink>.
          סכום שמחושב בטופס:
          <NuxtLink to="/features/calculated-fields" class="font-semibold text-brand-700 underline underline-offset-4">שדה מחושב</NuxtLink>.
          צילום או מסמך שהממלא מצרף (מ-Lite):
          <NuxtLink to="/features/file-upload" class="font-semibold text-brand-700 underline underline-offset-4">העלאת קבצים בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="example" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-example-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="paper-example-heading" class="text-3xl font-bold text-ink-950">דוגמה: טופס הרשמה מודפס, שורה אחר שורה</h2>
        <div class="mt-6 max-w-4xl rounded-lg border border-ink-200 bg-white p-5">
          <p class="text-lg font-bold text-ink-950">{{ example.title }}</p>
          <p class="mt-1 text-sm text-ink-600">{{ example.business }}</p>
          <p class="mt-3 text-sm leading-6 text-ink-700">{{ example.note }}</p>
        </div>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הדוגמה, שורה אחר שורה">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">טופס הרשמה בדוי לחוג: כל שורה בנייר, מה ההנחיות אומרות ל-AI לבנות ממנה, ומה בודקים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בטופס הנייר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בטיוטה, לפי ההנחיות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה בודקים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in example.rows" :key="row.paper" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.paper }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.builds }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.check }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="signature" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-signature-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="paper-signature-heading" class="text-3xl font-bold text-ink-950">כשטופס הנייר צריך חתימה</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ signatureIntro }}</p>
        <div class="mt-8 grid gap-5 md:grid-cols-3">
          <article v-for="path in signaturePaths" :key="path.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ path.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ path.text }}</p>
            <NuxtLink :to="path.to" class="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">{{ path.label }}</NuxtLink>
          </article>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in signatureNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <div class="mt-10 grid items-start gap-8 md:grid-cols-2">
          <figure v-for="shot in pdfShots" :key="shot.webp" class="overflow-hidden rounded-lg border border-ink-200 bg-white">
            <picture>
              <CaptureSources
                :jpg="shot.jpg"
                :webp="shot.webp"
                sizes="(min-width: 1232px) 560px, (min-width: 768px) calc(50vw - 40px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(shot.jpg)"
                :alt="shot.alt"
                :width="shot.width"
                :height="shot.height"
                class="h-auto w-full"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="border-t border-ink-100 p-4 text-sm leading-6 text-ink-700">{{ shot.caption }}</figcaption>
          </figure>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          רק צריכים להוסיף חתימה שלכם לקובץ PDF? הכלי החינמי במדריך
          <NuxtLink to="/blog/how-to-sign-a-pdf" class="font-semibold text-brand-700 underline underline-offset-4">איך חותמים על PDF</NuxtLink>
          עושה את זה בדפדפן, בלי להעלות את הקובץ.
        </p>
      </div>
    </section>

    <section id="bulk" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-bulk-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-bulk-heading" class="text-3xl font-bold text-ink-950">הרבה טפסים בבת אחת: ייבוא מסמכים</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in bulkPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          צריכים לשנות את קובצי ההדפסה עצמם, למשל שם או טלפון במאות טפסים, ולא להפוך אותם לטפסים מקוונים?
          <NuxtLink to="/features/document-studio" class="font-semibold text-brand-700 underline underline-offset-4">סטודיו מסמכים</NuxtLink>,
          פיילוט לארגונים בתיאום מראש. איך עושים שינוי כזה בלי לשבור את הנוסח מוסבר
          <NuxtLink to="/blog/bulk-update-pdf-word-forms" class="font-semibold text-brand-700 underline underline-offset-4">במדריך לעדכון שם, טלפון ולוגו במאות טפסים להדפסה</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="privacy" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-privacy-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-privacy-heading" class="text-3xl font-bold text-ink-950">מה קורה לקובץ שהעליתם</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in privacyPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          הנוסח המחייב, כולל תקופות השמירה:
          <NuxtLink to="/privacy-policy#retention" class="font-semibold text-brand-700 underline underline-offset-4">מדיניות הפרטיות, שמירת מידע</NuxtLink>
          ו<NuxtLink to="/privacy-policy#ai" class="font-semibold text-brand-700 underline underline-offset-4">בינה מלאכותית</NuxtLink>.
          מדיניות הספק:
          <a :href="openAiDataPolicyUrl" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4" dir="ltr">OpenAI: Data controls in the OpenAI platform</a>.
        </p>
      </div>
    </section>

    <section id="no-ai" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-noai-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-noai-heading" class="text-3xl font-bold text-ink-950">בלי AI: תבנית מוכנה או טופס ריק</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in noAiPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          תבניות לפי סוג עסק ומטרה:
          <NuxtLink to="/features/form-templates" class="font-semibold text-brand-700 underline underline-offset-4">תבניות טפסים בעברית</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-not-heading" class="text-3xl font-bold text-ink-950">מה ההמרה לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="paper-compare-heading" class="text-3xl font-bold text-ink-950">המרת PDF ומסמכים לטופס ב-Jotform, ‏Fillout, ‏Typeform, ‏Google Forms ו-Formalingo</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[72rem] text-sm">
            <caption class="sr-only">המרת מסמך לטופס מקוון: מה מעלים, מה מקבלים, העיצוב המקורי ומסלולים, ב-Formy ובכלים אחרים לפי הדפים שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מעלים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מקבלים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">העיצוב המקורי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלולים ומגבלות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ comparisonReadLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.uploads }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.result }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.layout }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.plans }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">
                  <ul v-if="row.sources.length" class="space-y-1">
                    <li v-for="source in row.sources" :key="source.url">
                      <a :href="source.url" rel="noopener" class="text-brand-700 underline underline-offset-4" dir="ltr">{{ source.label }}</a>
                    </li>
                  </ul>
                  <span v-else>העמוד הזה</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 border-t border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="paper-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="paper-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על המרת טופס נייר לדיגיטלי</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="paper-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="paper-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. שמות המסכים והכפתורים, סוגי הקבצים, המגבלות והמסלולים בעמוד נלקחו מהקוד של Formy ומהגדרות המסלולים ב-formy.co.il, כפי שנבדקו ב-{{ verifiedLabel }}, והמידע על כלים אחרים מהדפים שלהם, כפי שנקראו ב-{{ comparisonReadLabel }}. בעמוד אין צילום של טיוטה שה-AI בנה, והדוגמה מתארת את ההנחיות ולא הרצה שמורה.
        </p>
        <ContentProvenanceNote :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="paper-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="paper-related-heading" class="text-2xl font-bold text-ink-950">להמשך העבודה על הטופס</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="paper-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="paper-final-heading" class="text-3xl font-bold text-white">{{ finalCta.heading }}</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          {{ finalCta.text }}
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="primaryCtaFinal.to" data-testid="paper-form-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ primaryCtaFinal.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_paper_form_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומכסות AI בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  BULK_POINTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_READ_LABEL,
  COMPARISON_ROWS,
  COST_POINTS,
  EXAMPLE,
  FILE_ROWS,
  FINAL_CTA,
  GUEST_CONVERTER,
  LIMIT_ROWS,
  NO_AI_POINTS,
  OPENAI_DATA_POLICY_URL,
  PAGE,
  PAPER_FORM_PATH,
  PAPER_FORM_PUBLISHED_AT,
  PAPER_FORM_VERIFIED_AT,
  PAPER_FORM_VERIFIED_LABEL,
  PLAN_ROWS,
  PRIVACY_POINTS,
  QUICK_FACTS,
  READ_ROWS,
  RELATED_LINKS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  SIGNATURE_INTRO,
  SIGNATURE_NOTES,
  SIGNATURE_PATHS,
  WHAT_INTRO,
  WHAT_NOTES,
  WHAT_RULES,
  guestAwareFaq,
  guestAwareNotSupported,
} from '~/data/seo/paper-form-to-digital.js'
import { SIGNATURE_SCREENSHOTS } from '~/data/seo/signature-screenshots.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'

// Client-only: it asks the API live whether the converter is open.
const GuestAiConverter = defineAsyncComponent(() => import('~/components/landing/GuestAiConverter.vue'))

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${PAPER_FORM_PATH}` : PAPER_FORM_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = PAPER_FORM_VERIFIED_AT
const verifiedLabel = PAPER_FORM_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const comparisonReadLabel = COMPARISON_READ_LABEL
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatIntro = WHAT_INTRO
const whatRules = WHAT_RULES
const whatNotes = WHAT_NOTES
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const fileRows = FILE_ROWS
const limitRows = LIMIT_ROWS
const planRows = PLAN_ROWS
const costPoints = COST_POINTS
const readRows = READ_ROWS
const example = EXAMPLE
const signatureIntro = SIGNATURE_INTRO
const signaturePaths = SIGNATURE_PATHS
const signatureNotes = SIGNATURE_NOTES
const bulkPoints = BULK_POINTS
const privacyPoints = PRIVACY_POINTS
const openAiDataPolicyUrl = OPENAI_DATA_POLICY_URL
const noAiPoints = NO_AI_POINTS
const comparisonNote = COMPARISON_NOTE
const comparisonRows = COMPARISON_ROWS
const relatedLinks = RELATED_LINKS
const finalCta = FINAL_CTA

// The original-PDF alternative, shown with #25's real captures and their own
// alt text: the editor that places fields on the pages, and the signer's phone.
const pdfShots = [SIGNATURE_SCREENSHOTS.pdfEditor, SIGNATURE_SCREENSHOTS.pdfRespondentPhone]

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))

// The converter a visitor can try without an account, open only once the
// go-live sets `guest_ai.enabled` (api GuestAiAvailability). Closed - which it
// is until then - the page keeps saying there is no such converter, in the
// FAQ and its structured data alike.
const guestOpen = computed(() => useFeatureFlag('guest_ai.enabled', false) === true)
const guestConverter = GUEST_CONVERTER
const hasMounted = ref(false)
onMounted(() => { hasMounted.value = true })
const faqItems = computed(() => guestAwareFaq(guestOpen.value))
const notSupported = computed(() => guestAwareNotSupported(guestOpen.value))

// While the converter is closed the way in is a real signup, which lands on
// the create screen with its "יש לי טופס קיים" row.
const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref } }, label: 'העלאת טופס קיים' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה למערכת' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'פתיחת חשבון והעלאת טופס' }
}
const primaryCta = computed(() => ctaFor('features_paper_form'))
const primaryCtaFinal = computed(() => ctaFor('features_paper_form_final'))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)

// The same Person node every guide's byline emits, so this page joins the
// site's graph for its author instead of describing him again.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

useOpnSeoMeta({
  title: seoTitle,
  description: PAGE.description,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: PAGE.breadcrumb, url: PAPER_FORM_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: seoTitle.value,
      headline: PAGE.heading,
      description: PAGE.description,
      inLanguage: 'he-IL',
      datePublished: PAPER_FORM_PUBLISHED_AT,
      dateModified: PAPER_FORM_VERIFIED_AT,
      author: authorJsonLd.value,
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
          }
        : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      '@id': `${canonicalUrl.value}#howto`,
      name: 'איך הופכים טופס נייר, PDF או Word לטופס דיגיטלי ב-Formy',
      inLanguage: 'he-IL',
      step: SETUP_STEPS.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
        url: `${canonicalUrl.value}#how-step-${index + 1}`,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${canonicalUrl.value}#faq`,
      inLanguage: 'he-IL',
      mainEntity: faqItems.value.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ]),
})
</script>
