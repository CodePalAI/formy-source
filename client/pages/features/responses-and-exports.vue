<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="re-hero-heading">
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
          <h1 id="re-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="responses-exports-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="responses-exports-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="responses-exports-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <a
              href="#howto"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              איך מייצאים, צעד אחר צעד
            </a>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="responses-exports-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="re-facts-heading">
          <h2 id="re-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-what-heading" class="text-3xl font-bold text-ink-950">איפה רואים את התגובות לטופס ב-Formy</h2>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הלשוניות של התגובות">
          <table class="w-full min-w-[40rem] text-sm">
            <caption class="sr-only">הלשוניות בעמוד הטופס שעוסקות בתגובות, מה יש בכל אחת ובאיזה מסלול</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">לשונית</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה יש בה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in tabRows" :key="row.tab" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.tab }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">
                  {{ row.what }}<template v-if="row.link">. <NuxtLink :to="row.link.to" class="font-semibold text-brand-700 underline underline-offset-4">{{ row.link.label }}</NuxtLink></template>
                </td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.plan }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-8 grid gap-8 lg:grid-cols-12 lg:items-start">
          <figure class="lg:col-span-8" data-testid="responses-exports-table-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.table.jpg"
                :webp="screenshots.table.webp"
                sizes="(min-width: 1104px) 672px, (min-width: 1024px) calc(66.67vw - 64px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.table.jpg)"
                :alt="screenshots.table.alt"
                :width="screenshots.table.width"
                :height="screenshots.table.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.table.caption }}</figcaption>
          </figure>
          <figure class="mx-auto w-full max-w-xs lg:col-span-4" data-testid="responses-exports-phone-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.phone.jpg"
                :webp="screenshots.phone.webp"
                sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.phone.jpg)"
                :alt="screenshots.phone.alt"
                :width="screenshots.phone.width"
                :height="screenshots.phone.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.phone.caption }}</figcaption>
          </figure>
        </div>
        <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first-of-type:mt-8">
          {{ paragraph }}
        </p>
        <p class="mt-4 text-base leading-8 text-ink-700">
          איך מזמינים חברי צוות ומה כל תפקיד רשאי לעשות:
          <NuxtLink to="/features/team-collaboration" class="font-semibold text-brand-700 underline underline-offset-4">עבודת צוות</NuxtLink>.
        </p>
        <HelpArticleCallout to="/help/batch-fill-from-a-list" lead="כדי ליצור תגובה לכל שורה ברשימה קבועה, כמו קבלה חודשית לכל דירה בבניין, בלי לשלוח קישורים, משתמשים במילוי מרוכז. הוא זמין מ-Lite, לא בתקופת הניסיון, ויש לו מדריך במרכז העזרה:" />
      </div>
    </section>

    <HowToVideoEmbed slug="view-responses-download-pdf" heading="צפו: רואים את התגובות ומורידים PDF חתום" />

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-howto-heading" class="text-3xl font-bold text-ink-950">איך מייצאים תגובות לאקסל, ל-CSV או ל-PDF</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעמוד הטופס, עם השמות שמופיעים במסך. הייצוא זמין בכל המסלולים, גם בחינמי.
        </p>
        <div class="mt-8 grid gap-10 lg:grid-cols-12 lg:items-start">
          <ol class="space-y-6 lg:col-span-7">
            <li v-for="(step, index) in setupSteps" :id="`howto-step-${index + 1}`" :key="step.name" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
              <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.name }}</h3>
              <p class="mt-2 leading-7 text-ink-700">{{ step.text }}</p>
            </li>
          </ol>
          <figure v-if="screenshots.exportDialog" class="mx-auto w-full max-w-md lg:col-span-5" data-testid="responses-exports-dialog-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.exportDialog.jpg"
                :webp="screenshots.exportDialog.webp"
                sizes="(min-width: 1104px) 404px, (min-width: 488px) 448px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.exportDialog.jpg)"
                :alt="screenshots.exportDialog.alt"
                :width="screenshots.exportDialog.width"
                :height="screenshots.exportDialog.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.exportDialog.caption }}</figcaption>
          </figure>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in setupNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <HelpArticleCallout to="/help/export-responses-to-excel" />
        <HelpArticleCallout to="/help/continue-receipt-numbering" class="mt-4" />
      </div>
    </section>

    <section id="formats" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-formats-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="re-formats-heading" class="text-3xl font-bold text-ink-950">הפורמטים לייצוא: מה יש בכל קובץ, ולמה הוא מתאים</h2>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="פורמטים לייצוא">
          <table class="w-full min-w-[64rem] text-sm">
            <caption class="sr-only">הפורמטים שאפשר לייצא אליהם תגובות ב-Formy: מה יש בכל קובץ, למה הוא מתאים ומה כדאי לדעת</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פורמט</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה יש בקובץ</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתאים ל...</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה כדאי לדעת</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in formatRows" :id="`format-${row.id}`" :key="row.id" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.format }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.inside }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.fits }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.know }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-6 max-w-5xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in formatNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-6 max-w-5xl text-sm leading-7 text-ink-700" data-testid="responses-exports-excel-source">
          {{ excelSource.says }}
          מקורות:
          <a :href="excelSource.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4"><bdi>{{ excelSource.publisher }}: {{ excelSource.title }}</bdi></a>
          ו-<a :href="excelSource.formats.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4"><bdi>{{ excelSource.publisher }}: {{ excelSource.formats.title }}</bdi></a>,
          נקראו ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>.
        </p>
        <p class="mt-4 max-w-5xl leading-8 text-ink-700">
          מה נכנס ל-PDF של כל תגובה, איך הוא נראה, ואיך שולחים אותו במייל או מציגים אותו בעמוד התודה:
          <NuxtLink to="/features/pdf-export" class="font-semibold text-brand-700 underline underline-offset-4">ייצוא PDF מכל תגובה</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="columns" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-columns-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-columns-heading" class="text-3xl font-bold text-ink-950">מה יש בעמודות: מזהה, שעה, קבצים ורשימות פריטים</h2>
        <dl class="mt-8 divide-y divide-ink-200">
          <div v-for="item in columnFacts" :key="item.term" class="grid gap-1 py-4 sm:grid-cols-4 sm:gap-4">
            <dt class="font-semibold text-ink-950">{{ item.term }}</dt>
            <dd class="leading-7 text-ink-700 sm:col-span-3">{{ item.detail }}</dd>
          </div>
        </dl>
        <p class="mt-6 leading-8 text-ink-700">
          איך בונים טופס שמוסיפים בו כמה פריטים באותה תגובה (מ-Basic), ואיך הם נכתבים ל-Google Sheets:
          <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס</NuxtLink>.
          ומאיפה מגיעים פרמטרי הקמפיין שנשמרים עם התגובה:
          <NuxtLink to="/features/conversion-tracking" class="font-semibold text-brand-700 underline underline-offset-4">מעקב המרות בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="large" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-large-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-large-heading" class="text-3xl font-bold text-ink-950">ייצוא גדול: מעל {{ syncThresholdLabel }} תגובות, ומגבלת הגיליון</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="fact in largeFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          לטופס שמקבל תגובות כל הזמן, חיבור ל-Google Sheets כותב כל תגובה חדשה כשורה, בלי לייצא שוב. תגובות שהגיעו לפני החיבור לא נכתבות לגיליון, ואותן מורידים בייצוא.
          <NuxtLink to="/features/google-sheets-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טופס ל-Google Sheets</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="summary" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-summary-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-summary-heading" class="text-3xl font-bold text-ink-950">סיכום התשובות לפי שאלה, עם גרפים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          הלשונית {{ summaryTabLabel }} מסכמת את התשובות עצמן, שאלה אחר שאלה, בכל המסלולים, גם בחינמי. בראש הלשונית מופיע מספר התגובות בטווח, ולכל שאלה יש כרטיס עם כמה ענו עליה וכמה דילגו.
        </p>
        <figure class="mt-8 max-w-3xl" data-testid="responses-exports-summary-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.summary.jpg"
              :webp="screenshots.summary.webp"
              sizes="(min-width: 816px) 768px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.summary.jpg)"
              :alt="screenshots.summary.alt"
              :width="screenshots.summary.width"
              :height="screenshots.summary.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.summary.caption }}</figcaption>
        </figure>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה מופיע בסיכום לכל סוג שאלה">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">מה כרטיס הסיכום מציג לכל סוג שאלה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוג השאלה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה רואים בסיכום</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in summaryRows" :key="row.type" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.type }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.shows }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in summaryNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כמה אנשים פתחו את הטופס, כמה סיימו ומאיפה הם הגיעו, זה כבר לא תשובות אלא תנועה (מ-Basic):
          <NuxtLink to="/features/form-analytics" class="font-semibold text-brand-700 underline underline-offset-4">אנליטיקה לטפסים</NuxtLink>.
        </p>
        <HelpArticleCallout to="/help/summary-totals-and-breakdown" />
      </div>
    </section>

    <section id="edit" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-edit-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-edit-heading" class="text-3xl font-bold text-ink-950">עריכת תגובה אחרי השליחה: שלכם, ושל מי שמילא</h2>
        <h3 class="mt-8 text-2xl font-bold text-ink-950">אתם עורכים תגובה</h3>
        <p v-for="paragraph in editOwnerParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <h3 class="mt-10 text-2xl font-bold text-ink-950">מי שמילא מתקן את התגובה שלו, מ-{{ editablePlan }}</h3>
        <ol class="mt-6 list-decimal space-y-3 ps-6 marker:font-semibold marker:text-ink-700">
          <li v-for="step in editSteps" :key="step" class="leading-7 text-ink-700">{{ step }}</li>
        </ol>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in editNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          איך בונים התראת מייל שמגיעה למי שמילא (מ-Lite):
          <NuxtLink to="/features/email-notifications" class="font-semibold text-brand-700 underline underline-offset-4">התראות מייל</NuxtLink>.
          ומה מגיע למערכת שלכם בכל תגובה:
          <NuxtLink to="/features/webhooks" class="font-semibold text-brand-700 underline underline-offset-4">Webhook לכל תגובה</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="partial" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-partial-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-partial-heading" class="text-3xl font-bold text-ink-950">תגובות חלקיות, ועדכון של תגובה קיימת במקום כפילות</h2>
        <h3 class="mt-8 text-2xl font-bold text-ink-950">מי התחיל למלא ולא שלח</h3>
        <p v-for="paragraph in partialParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <p class="mt-4 leading-8 text-ink-700">
          מתי בדיוק מילוי נשמר, ואיך המשיב ממשיך מאותה נקודה, באותו דפדפן או מכל מכשיר:
          <NuxtLink to="/features/save-and-resume" class="font-semibold text-brand-700 underline underline-offset-4">שמירה והמשך מילוי</NuxtLink>.
        </p>
        <h3 class="mt-10 text-2xl font-bold text-ink-950">אותו אדם שולח שוב: עדכון במקום תגובה כפולה, מ-{{ updatePlan }}</h3>
        <p v-for="paragraph in updateParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <p class="mt-4 leading-8 text-ink-700">
          איך סוגרים טופס בתאריך או אחרי מספר תגובות, ולמה אין הגבלה של תגובה אחת לאדם:
          <NuxtLink to="/features/form-access-controls" class="font-semibold text-brand-700 underline underline-offset-4">סיסמה, סגירה ומגבלת תגובות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="delete" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-delete-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-delete-heading" class="text-3xl font-bold text-ink-950">מחיקה, שמירת תגובות ופרטיות</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="fact in deleteFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
        </ul>
        <h3 class="mt-10 text-2xl font-bold text-ink-950">קבצים שיוצאים מ-Formy</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="fact in privacyFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          איפה התגובות נשמרות, מי רואה אותן, ואילו הגדרות פרטיות יש בכל טופס:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
          המידע כאן כללי ואינו ייעוץ משפטי.
        </p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="re-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="תגובות וייצוא לפי מסלול">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">טבלת התגובות, הייצוא והסיכום, עדכון במקום כפילות, עריכה על ידי הממלא, תגובות חלקיות ואיסוף כתובות IP בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מחיר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">טבלה, ייצוא, PDF וסיכום</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עדכון במקום כפילות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עריכה על ידי הממלא</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תגובות חלקיות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איסוף כתובות IP</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.price }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.base }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.update }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.editable }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.partial }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.ip }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm leading-7 text-ink-700">{{ planNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של התגובות והייצוא">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של טבלת התגובות, הייצוא והסיכום, בכל המסלולים</caption>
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
          מה נספר במכסה, ולמה תגובות בלי חתימה לא נספרות:
          <NuxtLink to="/features/unlimited-responses" class="font-semibold text-brand-700 underline underline-offset-4">תגובות ללא הגבלה</NuxtLink>.
          כל מה שכלול בכל מסלול:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="examples" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-examples-heading" class="text-3xl font-bold text-ink-950">דוגמאות: ארבע תבניות, ומה מורידים מכל אחת</h2>
        <p class="mt-4 leading-8 text-ink-700">
          כל דוגמה בנויה על תבנית אמיתית מהגלריה. שמות השדות כתובים כמו שהם מופיעים בטופס.
        </p>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <article v-for="example in examples" :id="`example-${example.id}`" :key="example.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ example.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה מייצאים</dt>
                <dd class="text-ink-700">{{ example.setup }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה מקבלים</dt>
                <dd class="text-ink-700">{{ example.result }}</dd>
              </div>
            </dl>
            <p class="mt-4 text-sm">
              <NuxtLink :to="example.template.to" class="font-semibold text-brand-700 underline underline-offset-4">התבנית: {{ example.template.label }}</NuxtLink>
            </p>
          </article>
        </div>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-not-heading" class="text-3xl font-bold text-ink-950">מה ניהול התגובות ב-Formy לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          לשאול את ChatGPT או Claude מה עולה מהתגובות, דרך חיבור MCP, שקורא את התגובות ולא משנה אותן:
          <NuxtLink to="/features/ai-assistants" class="font-semibold text-brand-700 underline underline-offset-4">חיבור עוזרי AI לטפסים ולתגובות</NuxtLink>.
        </p>
        <p class="mt-4 leading-8 text-ink-700">
          לאילו נתיבים מפתח API כן מגיע, ובאיזו הרשאה כל אחד:
          <NuxtLink to="/developers/api" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד ה-REST API למפתחים</NuxtLink> (באנגלית).
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="re-compare-heading" class="text-3xl font-bold text-ink-950">תגובות וייצוא ב-Google Forms, ב-Microsoft Forms, ב-Jotform, ב-Typeform, ב-Tally וב-Fillout</h2>
        <p class="mt-4 max-w-4xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[80rem] text-sm">
            <caption class="sr-only">צפייה בתגובות, ייצוא, PDF, תגובות חלקיות, עריכה ומגבלות: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איפה רואים תגובות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">ייצוא</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">PDF לתגובה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תגובות חלקיות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עריכה על ידי הממלא</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כמות ומגבלות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.view }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.export }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.pdf }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.partial }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.edit }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.limits }}</td>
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
        <p class="mt-6 max-w-4xl leading-8 text-ink-700">{{ comparisonSummary }}</p>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 border-t border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="re-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="re-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על ניהול וייצוא תגובות</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="re-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6 text-ink-700">
        <h2 id="re-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. הפורמטים, המגבלות, המסלולים ושמות ההגדרות נבדקו מול הקוד של Formy ומול הגדרות המסלולים שהשירות מפרסם, והעובדות על הכלים האחרים מול התיעוד שלהם.
        </p>
        <ContentProvenanceNote class="mt-3" :last-verified="verifiedAt" :extra="provenanceExtra" />
        <p class="mt-3 text-sm leading-7">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="re-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="re-related-heading" class="text-2xl font-bold text-ink-950">להמשך</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="re-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="re-final-heading" class="text-3xl font-bold text-white">בונים טופס, ומקבלים את התגובות בטבלה ובקובץ</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים חשבון בחינם ובונים טופס. טבלת התגובות, הייצוא ל-Excel ול-CSV, ה-PDF לכל תגובה והסיכום לפי שאלה כלולים כבר במסלול החינמי, בלי מגבלה על מספר התגובות.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="responses-exports-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_responses_and_exports_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  COLUMN_FACTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  COMPARISON_SUMMARY,
  DELETE_FACTS,
  EDIT_NOTES,
  EDIT_OWNER_PARAGRAPHS,
  EDIT_STEPS,
  EXAMPLES,
  EXCEL_SOURCE,
  FAQ_ITEMS,
  FORMAT_NOTES,
  FORMAT_ROWS,
  LARGE_FACTS,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  PAGE,
  PARTIAL_PARAGRAPHS,
  PLAN_GATES,
  PLAN_NOTE,
  PLAN_ROWS,
  PRIVACY_FACTS,
  PROVENANCE_EXTRA,
  QUICK_FACTS,
  RELATED_LINKS,
  RESPONSES_AND_EXPORTS_PATH,
  RESPONSES_AND_EXPORTS_PUBLISHED_AT,
  RESPONSES_AND_EXPORTS_VERIFIED_AT,
  RESPONSES_AND_EXPORTS_VERIFIED_LABEL,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  SUMMARY_NOTES,
  SUMMARY_ROWS,
  SYNC_EXPORT_THRESHOLD,
  TAB_ROWS,
  UI_LABELS,
  UPDATE_PARAGRAPHS,
  WHAT_PARAGRAPHS,
} from '~/data/seo/responses-and-exports.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import HowToVideoEmbed from '~/components/pages/videos/HowToVideoEmbed.vue'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${RESPONSES_AND_EXPORTS_PATH}` : RESPONSES_AND_EXPORTS_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = RESPONSES_AND_EXPORTS_VERIFIED_AT
const verifiedLabel = RESPONSES_AND_EXPORTS_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const syncThresholdLabel = new Intl.NumberFormat('he-IL').format(SYNC_EXPORT_THRESHOLD)
const summaryTabLabel = `״${UI_LABELS['forms.show.nav.summary']}״`
const editablePlan = PLAN_GATES.editable
const updatePlan = PLAN_GATES.update
const quickFacts = QUICK_FACTS
// The embedded how-to clip gets its own entry, after the section it follows.
const sectionNav = [
  SECTION_NAV[0],
  { id: 'video-view-responses-download-pdf', label: 'סרטון' },
  ...SECTION_NAV.slice(1),
]
const tabRows = TAB_ROWS
const whatParagraphs = WHAT_PARAGRAPHS
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const formatRows = FORMAT_ROWS
const formatNotes = FORMAT_NOTES
const excelSource = EXCEL_SOURCE
const columnFacts = COLUMN_FACTS
const largeFacts = LARGE_FACTS
const summaryRows = SUMMARY_ROWS
const summaryNotes = SUMMARY_NOTES
const editOwnerParagraphs = EDIT_OWNER_PARAGRAPHS
const editSteps = EDIT_STEPS
const editNotes = EDIT_NOTES
const partialParagraphs = PARTIAL_PARAGRAPHS
const updateParagraphs = UPDATE_PARAGRAPHS
const deleteFacts = DELETE_FACTS
const privacyFacts = PRIVACY_FACTS
const planRows = PLAN_ROWS
const planNote = PLAN_NOTE
const limitRows = LIMIT_ROWS
const examples = EXAMPLES
const notSupported = NOT_SUPPORTED
const comparisonRows = COMPARISON_ROWS
const comparisonNote = COMPARISON_NOTE
const comparisonSummary = COMPARISON_SUMMARY
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS
const provenanceExtra = PROVENANCE_EXTRA
const screenshots = SCREENSHOTS
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

// The CTA opens the real flow and keeps the page's ref through registration,
// the way /features/email-notifications does: no template, because responses
// and exports come with every form rather than with a kind of form.
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  const query = { ref }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'יצירת טופס חדש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה ויצירת טופס' }
  }
  return { to: { name: 'register', query }, label: 'פתיחת חשבון בחינם' }
}
const primaryCta = computed(() => ctaFor('features_responses_and_exports'))
const finalCta = computed(() => ctaFor('features_responses_and_exports_final'))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)

// The same Person node every guide's byline emits, so this page joins the
// site's graph for its author instead of describing him again.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

// The page's representative image: the export dialog, its main job.
// The responses tab is this page's own capture; the export dialog also
// illustrates /features/repeatable-items.
const primaryImage = computed(() => (SCREENSHOTS.table
  ? {
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.table.jpg),
        width: SCREENSHOTS.table.width,
        height: SCREENSHOTS.table.height,
        caption: SCREENSHOTS.table.caption,
      },
    }
  : {}))

useOpnSeoMeta({
  title: seoTitle,
  description: PAGE.description,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: PAGE.breadcrumb, url: RESPONSES_AND_EXPORTS_PATH },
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
      datePublished: RESPONSES_AND_EXPORTS_PUBLISHED_AT,
      dateModified: RESPONSES_AND_EXPORTS_VERIFIED_AT,
      author: authorJsonLd.value,
      ...primaryImage.value,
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
      name: 'איך מייצאים תגובות לטופס ב-Formy לאקסל, ל-CSV או ל-PDF',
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
