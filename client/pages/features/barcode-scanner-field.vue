<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="bsf-hero-heading">
      <div class="mx-auto grid max-w-7xl items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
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
          <h1 id="bsf-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="barcode-scanner-field-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="barcode-scanner-field-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="barcode-scanner-field-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="`/templates/${warehouseTemplate.slug}`"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              תבנית קליטת מלאי עם סריקה
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="barcode-scanner-field-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="bsf-facts-heading">
          <h2 id="bsf-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">{{ fact.detail }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הקוד של Formy, הגדרות המסלולים ובדיקה בהרצה מקומית של המוצר.
          </p>
        </aside>
      </div>

      <div class="mx-auto mt-12 grid max-w-5xl items-start gap-8 sm:grid-cols-3" data-testid="barcode-scanner-field-hero-figures">
        <figure v-for="key in heroShots" :key="key" class="mx-auto w-full max-w-xs" :data-testid="`barcode-scanner-field-${key}-figure`">
          <picture>
            <CaptureSources
              :jpg="screenshots[key].jpg"
              :webp="screenshots[key].webp"
              sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots[key].jpg)"
              :alt="screenshots[key].alt"
              :width="screenshots[key].width"
              :height="screenshots[key].height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              :loading="key === 'idle' ? 'eager' : 'lazy'"
              decoding="async"
              :fetchpriority="key === 'idle' ? 'high' : undefined"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots[key].caption }}</figcaption>
        </figure>
      </div>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-what-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-what-heading" class="text-3xl font-bold text-ink-950">מה שדה הסריקה עושה, ובמה הוא שונה מקוד QR לטופס</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ whatIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="שני תפקידים שונים של קוד QR בטופס">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">סריקה לתוך שדה בטופס לעומת קוד QR שפותח את הטופס: מי סורק, מה קורה ואיפה מגדירים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">התפקיד</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מי סורק</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה קורה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איפה מגדירים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in qrJobs" :key="row.job" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.job }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.who }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.what }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.where }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 max-w-3xl leading-8 text-ink-700">
          קוד QR שמדביקים על שלט ופותח את הטופס, איך מעתיקים אותו ואיך מדפיסים:
          <NuxtLink to="/features/qr-code-forms" class="font-semibold text-brand-700 underline underline-offset-4">קוד QR לטופס דיגיטלי</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="formats" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-formats-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-formats-heading" class="text-3xl font-bold text-ink-950">אילו ברקודים השדה קורא</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">
          כל סוג שמופיע ברשימה בהגדרות השדה, ומה קרה כשהצגנו למצלמה ברקוד מכל סוג, בבדיקה של <time :datetime="verifiedAt">{{ verifiedLabel }}</time>. הקודים בטבלה בדויים.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="סוגי הברקוד שהשדה קורא">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">סוגי הברקוד ברשימת המפענחים של שדה הסריקה ב-Formy: איך מזהים כל אחד, הקוד שנבדק ומה השדה קרא</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוג</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">השם בהגדרות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך מזהים אותו</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הקוד שבדקנו</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תוצאה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in formatRows" :key="row.name" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.name }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.label }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.looks }}</td>
                <td class="p-4 align-top leading-6 text-ink-700"><bdi dir="ltr">{{ row.example }}</bdi></td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.result }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in formatNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="bsf-howto-heading" class="text-3xl font-bold text-ink-950">איך מוסיפים לטופס שדה סריקת ברקוד</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך הטופס, עם השמות שמופיעים במסך. השדה זמין בכל המסלולים, כולל Free.
        </p>
        <ol class="mt-8 space-y-6">
          <li v-for="(step, index) in setupSteps" :id="`howto-step-${index + 1}`" :key="step.name" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.name }}</h3>
            <p class="mt-2 leading-7 text-ink-700">{{ step.text }}</p>
          </li>
        </ol>
        <figure class="mt-10" data-testid="barcode-scanner-field-editor-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.editor.jpg"
              :webp="screenshots.editor.webp"
              sizes="(min-width: 1104px) 1024px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.editor.jpg)"
              :alt="screenshots.editor.alt"
              :width="screenshots.editor.width"
              :height="screenshots.editor.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.editor.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <section id="respondent" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-respondent-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="bsf-respondent-heading" class="text-3xl font-bold text-ink-950">מה רואה מי שסורק, בכל מצב של השדה</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ respondentIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מצבי שדה הסריקה">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">מצבי שדה הסריקה ב-Formy: מה מופיע בשדה ומה עושים בכל מצב</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מצב</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מופיע בשדה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה עושים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in stateRows" :key="row.state" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.state }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.sees }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.next }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <figure class="mx-auto mt-10 w-full max-w-xs" data-testid="barcode-scanner-field-denied-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.denied.jpg"
              :webp="screenshots.denied.webp"
              sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.denied.jpg)"
              :alt="screenshots.denied.alt"
              :width="screenshots.denied.width"
              :height="screenshots.denied.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.denied.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <section id="camera" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-camera-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="bsf-camera-heading" class="text-3xl font-bold text-ink-950">מצלמה, HTTPS והרשאות: מה צריך כדי שהסריקה תעבוד</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in cameraPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <div class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6" data-testid="barcode-scanner-field-embed-note">
          <h3 class="text-xl font-bold text-ink-950">{{ embedNote.title }}</h3>
          <p class="mt-3 leading-8 text-ink-800">{{ embedNote.text }}</p>
          <p class="mt-3 leading-8 text-ink-700">
            טפסים בלי שדה סריקה מוטמעים כרגיל:
            <NuxtLink to="/features/embed-forms" class="font-semibold text-brand-700 underline underline-offset-4">הטמעת טופס באתר</NuxtLink>.
          </p>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          עבודה בשטח עם קליטה חלשה, ומה לעשות כשהשליחה נכשלה:
          <NuxtLink to="/solutions/field-service-forms" class="font-semibold text-brand-700 underline underline-offset-4">טפסים לבעלי מקצוע ולשירות בשטח</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="data" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-data-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-data-heading" class="text-3xl font-bold text-ink-950">מה נשמר, ואיפה רואים את הקודים</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ dataIntro }}</p>
        <ul class="mt-6 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in dataPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <figure class="mt-10" data-testid="barcode-scanner-field-responses-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.responses.jpg"
              :webp="screenshots.responses.webp"
              sizes="(min-width: 1232px) 1152px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.responses.jpg)"
              :alt="screenshots.responses.alt"
              :width="screenshots.responses.width"
              :height="screenshots.responses.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.responses.caption }}</figcaption>
        </figure>
        <p class="mt-8 leading-8 text-ink-700">
          הטבלה, הסינון וכל קובצי הייצוא:
          <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">טבלת התגובות וייצוא לאקסל</NuxtLink>.
          שורה בגיליון לכל סריקה:
          <NuxtLink to="/features/google-sheets-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טופס ל-Google Sheets</NuxtLink>.
          קישור שמביא את הקוד מוכן:
          <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">טופס ממולא מראש</NuxtLink>.
          תנאים לפי הקוד:
          <NuxtLink to="/features/conditional-logic" class="font-semibold text-brand-700 underline underline-offset-4">לוגיקה מותנית בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="uses" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-uses-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-uses-heading" class="text-3xl font-bold text-ink-950">ספירת מלאי, ציוד, שירות בשטח וכניסה לאירוע</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ usesIntro }}</p>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <article v-for="useCase in useCases" :id="`use-${useCase.id}`" :key="useCase.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ useCase.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ useCase.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה מגדירים</dt>
                <dd class="text-ink-700">{{ useCase.setup }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">איפה זה נעצר</dt>
                <dd class="text-ink-700">{{ useCase.limits }}</dd>
              </div>
            </dl>
          </article>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          חתימה של העובד או הלקוח בתוך אותו טופס:
          <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-700 underline underline-offset-4">חתימה דיגיטלית בטופס</NuxtLink>.
          תמונות מהשטח לצד הקוד, מ-Lite:
          <NuxtLink to="/features/file-upload" class="font-semibold text-brand-700 underline underline-offset-4">העלאת תמונות וקבצים בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="templates" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-templates-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-templates-heading" class="text-3xl font-bold text-ink-950">תבניות שאפשר להתחיל מהן</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ templatesIntro }}</p>
        <ul class="mt-8 grid gap-6 md:grid-cols-3">
          <li v-for="item in templateItems" :key="item.slug" class="rounded-lg border border-ink-200 bg-white p-5">
            <NuxtLink :to="`/templates/${item.slug}`" class="text-lg font-bold text-brand-700 underline underline-offset-4">{{ item.label }}</NuxtLink>
            <p class="mt-2 text-sm font-semibold text-ink-800">{{ item.scan ? 'שדה הסריקה כבר בתבנית' : 'מוסיפים את שדה הסריקה' }}</p>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ item.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <CapabilityTemplates
      capability="barcode-scanner"
      section-id="more-templates"
      title="עוד תבניות עם שדה סריקה"
      :exclude="templateItems.map((item) => item.slug)"
    />

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="bsf-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="שדה הסריקה והיכולות שלצידו לפי מסלול">
          <table class="w-full min-w-[52rem] text-sm">
            <caption class="sr-only">שדה הסריקה, מספר השדות בטופס, עדכון רשומה קיימת, העלאת קבצים ומסמכים חתומים בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שדה סריקה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שדות בטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עדכון רשומה קיימת</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">העלאת קבצים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסמכים חתומים בחודש</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.field }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.fields }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.updateExisting }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.upload }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.signed }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 leading-8 text-ink-700">{{ trialNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של שדה הסריקה">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של שדה סריקת הברקוד ב-Formy</caption>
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
        <p class="mt-6 leading-8 text-ink-700">
          כל מה שכלול בכל מסלול:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="bsf-not-heading" class="text-3xl font-bold text-ink-950">מה שדה הסריקה לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כמה פריטים בתגובה אחת, כשמקלידים אותם (מ-Basic):
          <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="bsf-compare-heading" class="text-3xl font-bold text-ink-950">סריקת ברקוד ב-Google Forms, ב-Jotform ובכלים אחרים</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[76rem] text-sm">
            <caption class="sr-only">סריקת ברקוד בטופס: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סריקה בטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוגי ברקוד</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הקלדה ידנית</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כמה קודים בתגובה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.browser }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.formats }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.manual }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.many }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.plan }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">
                  <ul v-if="row.sources.length" class="space-y-1">
                    <li v-for="source in row.sources" :key="source.url">
                      <a :href="source.url" rel="noopener" class="text-brand-700 underline underline-offset-4">{{ source.label }}</a>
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

    <section id="faq" class="scroll-mt-24 border-t border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="bsf-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="bsf-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על סריקת ברקוד בטופס</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="bsf-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="bsf-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. שמות ההגדרות וההודעות בעמוד נלקחו מהקוד של Formy, והמסלולים מהגדרות המסלולים ב-formy.co.il. את הסריקה בדקנו ב-{{ verifiedLabel }} בהרצה מקומית של המוצר, בדפדפן כרומיום במסך בגודל של טלפון ובמסך של מחשב, עם מצלמה מדומה שהציגה ברקודים שנוצרו במחשב. המידע על כלים אחרים נלקח מהתיעוד שלהם, כפי שנקרא באותו יום.
        </p>
        <ContentProvenanceNote byline :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <h3 class="mt-5 text-sm font-bold text-ink-950">מקורות על דפדפנים וברקודים</h3>
        <ul class="mt-2 space-y-1 text-sm leading-7">
          <li v-for="source in officialSources" :key="source.url">
            <a :href="source.url" rel="noopener" class="text-brand-700 underline underline-offset-4">{{ source.label }}</a>
          </li>
        </ul>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="bsf-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="bsf-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="bsf-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="bsf-final-heading" class="text-3xl font-bold text-white">טופס שקורא את הברקוד במקומכם</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          בונים טופס, מוסיפים שדה ״קורא ברקוד״, בוחרים את סוגי הברקוד ושולחים את הקישור לטלפון. זה זמין בכל המסלולים, כולל Free.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="barcode-scanner-field-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_barcode_scanner_field_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  BARCODE_SCANNER_FIELD_PATH,
  BARCODE_SCANNER_FIELD_PUBLISHED_AT,
  BARCODE_SCANNER_FIELD_VERIFIED_AT,
  BARCODE_SCANNER_FIELD_VERIFIED_LABEL,
  CAMERA_POINTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DATA_INTRO,
  DATA_POINTS,
  EMBED_NOTE,
  FAQ_ITEMS,
  FORMAT_NOTES,
  FORMAT_ROWS,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  OFFICIAL_SOURCES,
  PAGE,
  PLAN_ROWS,
  QR_JOBS,
  QUICK_FACTS,
  RELATED_LINKS,
  RESPONDENT_INTRO,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_STEPS,
  STATE_ROWS,
  TEMPLATE_ITEMS,
  TEMPLATES_INTRO,
  TRIAL_NOTE,
  USE_CASES,
  USES_INTRO,
  WAREHOUSE_TEMPLATE,
  WHAT_INTRO,
} from '~/data/seo/barcode-scanner-field.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${BARCODE_SCANNER_FIELD_PATH}` : BARCODE_SCANNER_FIELD_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = BARCODE_SCANNER_FIELD_VERIFIED_AT
const verifiedLabel = BARCODE_SCANNER_FIELD_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatIntro = WHAT_INTRO
const qrJobs = QR_JOBS
const formatRows = FORMAT_ROWS
const formatNotes = FORMAT_NOTES
const setupSteps = SETUP_STEPS
const respondentIntro = RESPONDENT_INTRO
const stateRows = STATE_ROWS
const cameraPoints = CAMERA_POINTS
const embedNote = EMBED_NOTE
const dataIntro = DATA_INTRO
const dataPoints = DATA_POINTS
const usesIntro = USES_INTRO
const useCases = USE_CASES
const templatesIntro = TEMPLATES_INTRO
const templateItems = TEMPLATE_ITEMS
const warehouseTemplate = WAREHOUSE_TEMPLATE
const planRows = PLAN_ROWS
const trialNote = TRIAL_NOTE
const limitRows = LIMIT_ROWS
const notSupported = NOT_SUPPORTED
const comparisonNote = COMPARISON_NOTE
const comparisonRows = COMPARISON_ROWS
const faqItems = FAQ_ITEMS
const officialSources = OFFICIAL_SOURCES
const relatedLinks = RELATED_LINKS
const screenshots = SCREENSHOTS
const heroShots = ['idle', 'scanning', 'scanned']
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref } }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'פתיחת חשבון ובניית טופס' }
}
const primaryCta = computed(() => ctaFor('features_barcode_scanner_field'))
const finalCta = computed(() => ctaFor('features_barcode_scanner_field_final'))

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
    { name: PAGE.breadcrumb, url: BARCODE_SCANNER_FIELD_PATH },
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
      datePublished: BARCODE_SCANNER_FIELD_PUBLISHED_AT,
      dateModified: BARCODE_SCANNER_FIELD_VERIFIED_AT,
      author: authorJsonLd.value,
      // The screenshot that shows the job done: the code read into the field.
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.scanned.jpg),
        width: SCREENSHOTS.scanned.width,
        height: SCREENSHOTS.scanned.height,
        caption: SCREENSHOTS.scanned.caption,
      },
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
      name: 'איך מוסיפים לטופס שדה סריקת ברקוד ב-Formy',
      inLanguage: 'he-IL',
      step: SETUP_STEPS.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
        url: `${canonicalUrl.value}#howto-step-${index + 1}`,
      })),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${canonicalUrl.value}#faq`,
      inLanguage: 'he-IL',
      mainEntity: FAQ_ITEMS.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ]),
})
</script>
