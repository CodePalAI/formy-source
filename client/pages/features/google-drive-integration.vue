<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="gd-hero-heading">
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
          <h1 id="gd-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="google-drive-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="google-drive-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="google-drive-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_google_drive_integration_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומה כלול בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="google-drive-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="gd-facts-heading">
          <h2 id="gd-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">{{ fact.detail }}</dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים, הקוד וההגדרות של Formy בשירות.
          </p>
        </aside>
      </div>

      <figure class="mx-auto mt-12 max-w-2xl" data-testid="google-drive-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.settings.jpg"
            :webp="screenshots.settings.webp"
            sizes="(min-width: 720px) 672px, calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(screenshots.settings.jpg)"
            :alt="screenshots.settings.alt"
            :width="screenshots.settings.width"
            :height="screenshots.settings.height"
            class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
            loading="eager"
            decoding="async"
            fetchpriority="high"
          >
        </picture>
        <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.settings.caption }}</figcaption>
      </figure>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-what-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
        <div class="min-w-0 lg:col-span-8">
          <h2 id="gd-what-heading" class="text-3xl font-bold text-ink-950">מה מגיע ל-Drive, ומה נשאר רק ב-Formy</h2>
          <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ whatIntro }}</p>
          <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה מגיע ל-Google Drive">
            <table class="w-full min-w-[40rem] text-sm">
              <caption class="sr-only">מה מתגובה בטופס של Formy מגיע ל-Google Drive ומה לא, ולאן הולך מה שלא מגיע</caption>
              <thead>
                <tr class="border-b border-ink-200 bg-surface-sunken/60">
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה יש בתגובה</th>
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">מגיע ל-Drive?</th>
                  <th scope="col" class="p-4 text-start font-semibold text-ink-800">פרטים</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in whatRows" :key="row.item" class="border-b border-ink-100 last:border-0">
                  <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.item }}</th>
                  <td class="p-4 align-top font-semibold leading-6 text-ink-800">{{ row.drive }}</td>
                  <td class="p-4 align-top leading-6 text-ink-700">{{ row.detail }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-6 max-w-3xl leading-8 text-ink-700">
            איך מגדירים את שדה הקבצים עצמו, סוגי קבצים, גודל ומצלמה בטלפון:
            <NuxtLink to="/features/file-upload" class="font-semibold text-brand-700 underline underline-offset-4">שדה העלאת קבצים בטופס</NuxtLink>.
          </p>
        </div>
        <figure class="mx-auto w-full min-w-0 max-w-xs lg:col-span-4" data-testid="google-drive-phone-figure">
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
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="gd-howto-heading" class="text-3xl font-bold text-ink-950">איך מחברים טופס ל-Google Drive</h2>
        <p class="mt-4 leading-8 text-ink-700">
          בקצרה, בארבעה שלבים ובשמות שמופיעים במסך. החיבור עצמו זמין ממסלול {{ deliveryPlan }}, ותת-התיקיות ממסלול {{ routingPlan }}. ההדרכה המלאה, עם כל כפתור ומה בודקים כשקובץ לא מגיע, נמצאת במרכז העזרה.
        </p>
        <ol class="mt-8 space-y-6">
          <li v-for="(step, index) in setupSteps" :id="`howto-step-${index + 1}`" :key="step.name" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.name }}</h3>
            <p class="mt-2 leading-7 text-ink-700">{{ step.text }}</p>
          </li>
        </ol>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in setupNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <HelpArticleCallout to="/help/connect-google-drive" />
      </div>
    </section>

    <section id="folders" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-folders-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="gd-folders-heading" class="text-3xl font-bold text-ink-950">תיקייה לכל לקוח: איך התשובות הופכות לתיקיות</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ foldersIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="דוגמאות לנתיבים ולתיקיות שנוצרות מהם">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">ארבע דוגמאות: הטופס, תיקיית השורש, הנתיב שכותבים מהשדות, התשובות של תגובה אחת והתיקייה שבה נשמרים הקבצים שלה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">למי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הנתיב מהשדות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תגובה לדוגמה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">התיקייה ב-Drive</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="example in folderExamples" :key="example.id" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ example.who }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">
                  <NuxtLink v-if="example.template" :to="`/templates/${example.template}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ example.form }}</NuxtLink>
                  <span v-else>{{ example.form }}</span>
                </td>
                <td class="p-4 align-top leading-6 text-ink-700"><bdi>{{ pathText(example.path) }}</bdi></td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ example.answers }}</td>
                <td class="p-4 align-top font-semibold leading-6 text-ink-900"><bdi>{{ example.result }}</bdi></td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 class="mt-10 text-xl font-bold text-ink-950">הכללים שקובעים את שם התיקייה</h3>
        <ul class="mt-4 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="rule in folderRules" :key="rule" class="leading-7 text-ink-700">{{ rule }}</li>
        </ul>
        <p class="mt-6 max-w-4xl leading-8 text-ink-700">
          שם לקוח או מספר תיק שמגיעים מוכנים בקישור, בשדה מוסתר, ואז קובעים את התיקייה:
          <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור אישי לכל לקוח, עם פרטים מוכנים</NuxtLink>.
        </p>
      </div>
    </section>

    <section v-if="showSheetsSection" id="sheets" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-sheets-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12">
        <div class="lg:col-span-7">
          <h2 id="gd-sheets-heading" class="text-3xl font-bold text-ink-950">Drive יחד עם Google Sheets: קישור בגיליון לקובץ ב-Drive</h2>
          <p class="mt-4 leading-8 text-ink-700">{{ sheetsIntro }}</p>
          <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
            <li v-for="point in sheetsPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
          </ul>
          <p class="mt-6 leading-8 text-ink-700">
            מה עוד החיבור לגיליון עושה, ומה נכתב בכל שורה:
            <NuxtLink to="/features/google-sheets-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טופס ל-Google Sheets</NuxtLink>.
            שורה נפרדת לכל פריט מרשימה בטופס (ממסלול בייסיק):
            <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס</NuxtLink>.
          </p>
        </div>
        <figure class="lg:col-span-5" data-testid="google-drive-sheets-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.sheets.jpg"
              :webp="screenshots.sheets.webp"
              sizes="(min-width: 1360px) 510px, (min-width: 1024px) calc(41.67vw - 56px), calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.sheets.jpg)"
              :alt="screenshots.sheets.alt"
              :width="screenshots.sheets.width"
              :height="screenshots.sheets.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.sheets.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <section id="after" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-after-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="gd-after-heading" class="text-3xl font-bold text-ink-950">מה קורה אחרי כל תגובה, ומה קורה כשמשהו נכשל</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ afterIntro }}</p>
        <ul class="mt-6 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in afterPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <h3 class="mt-10 text-xl font-bold text-ink-950">מה כתוב בכרטיס החיבור, ב״אירועים קודמים״</h3>
        <div class="mt-6 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="ההודעות בהיסטוריה של חיבור Google Drive">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">הסטטוס וההודעה שמופיעים בהיסטוריה של חיבור Google Drive ב-Formy, ומתי כל אחד מופיע</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">ההודעה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סטטוס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתי</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in historyRows" :key="row.message" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.message }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.status }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.when }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 max-w-4xl leading-8 text-ink-700">
          להוריד את כל הקבצים של הטופס בבת אחת, עם תיקייה לכל תגובה, או את התגובות כגיליון:
          <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ייצוא תגובות וקובץ ZIP של כל הקבצים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="privacy" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-privacy-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="gd-privacy-heading" class="text-3xl font-bold text-ink-950">מה Formy יכולה לראות ב-Drive שלכם, ולמי שייכים הקבצים</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ privacyIntro }}</p>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in privacyPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <h3 class="mt-8 text-lg font-bold text-ink-950">המקורות של Google</h3>
        <ul class="mt-3 space-y-2 text-sm leading-7">
          <li v-for="source in googleSourceList" :key="source.url">
            <a :href="source.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4">{{ source.label }}</a>
            <span v-if="source.edition" class="text-ink-600"> ({{ source.edition }})</span>
          </li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כמה זמן התגובות נשמרות ב-Formy, ושמירת כתובות IP:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות ושמירת מידע בטפסים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="uses" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-uses-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="gd-uses-heading" class="text-3xl font-bold text-ink-950">ארבעה שימושים, ואיפה כל אחד נעצר</h2>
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
          כשהמסמך צריך גם חתימה של הלקוח, ומה נשמר מהחתימה:
          <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-700 underline underline-offset-4">חתימה דיגיטלית בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <CapabilityTemplates
      capability="file-upload"
      :title="templatesTitle"
      :intro="templatesIntro"
      :exclude="useCaseTemplates"
    />

    <section id="limits" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="gd-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="חיבור Google Drive לפי מסלול">
          <table class="w-full min-w-[44rem] text-sm">
            <caption class="sr-only">חיבור Google Drive, תת-תיקיות לפי תשובות, גודל קובץ מרבי ונפח האחסון ב-Formy בכל מסלול</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שמירת קבצים ב-Drive</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תת-תיקיות לפי תשובות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">גודל קובץ מרבי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">נפח האחסון ב-Formy</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.delivery }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.routing }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.fileSize }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.storage }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 leading-8 text-ink-700">{{ trialNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של חיבור Google Drive">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של חיבור Google Drive ב-Formy: תיקיות, שמות, גודל קובץ וניסיונות חוזרים</caption>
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
          כל מה שכלול בכל מסלול, כולל המכסות:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="gd-not-heading" class="text-3xl font-bold text-ink-950">מה החיבור ל-Drive לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          חיבורים אחרים, למשל Make או Webhook כשצריך יעד אחר, ומה כל אחד מהם עושה:
          <NuxtLink to="/integrations" class="font-semibold text-brand-700 underline underline-offset-4">כל החיבורים של Formy</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="gd-compare-heading" class="text-3xl font-bold text-ink-950">קבצים מטופס ל-Drive ב-Google Forms, ב-Jotform ובכלים אחרים</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[72rem] text-sm">
            <caption class="sr-only">שמירת קבצים מטופס ב-Google Drive: חשבון למי שממלא, לאן הקבצים נשמרים, תיקיות לפי תשובות ו-PDF של התגובה, ב-Formy ובכלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מי שממלא צריך חשבון?</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">לאן הקבצים נשמרים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תיקייה לכל תגובה או לפי תשובות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">PDF של התגובה ל-Drive</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.respondents }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.destination }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.folders }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.pdf }}</td>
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

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="gd-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="gd-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על שמירת קבצים מטופס ב-Google Drive</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="gd-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="gd-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. שמות ההגדרות, ההודעות, המגבלות והמסלולים בעמוד נלקחו מהקוד של Formy, מהגדרות המסלולים ומההגדרות שבהן השירות רץ ב-formy.co.il. צילומי המסך צולמו בהרצה מקומית של Formy, עם נתונים בדויים ובלי חשבון Google אמיתי. המידע על Google ועל כלים אחרים לקוח מהתיעוד שלהם, כפי שנקרא ב-{{ verifiedLabel }}.
        </p>
        <ContentProvenanceNote byline :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="gd-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="gd-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="gd-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="gd-final-heading" class="text-3xl font-bold text-white">כל קובץ מהטופס, בתיקייה של הלקוח שלו</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          בונים טופס עם שדה קבצים, ובלשונית ״אינטגרציות״ מחברים את Google Drive ובוחרים איך לחלק לתיקיות. החיבור זמין ממסלול {{ deliveryPlan }}, ותת-התיקיות ממסלול {{ routingPlan }}.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="google-drive-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_google_drive_integration_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  AFTER_INTRO,
  AFTER_POINTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DELIVERY_TIER,
  FAQ_ITEMS,
  FOLDER_EXAMPLES,
  FOLDER_RULES,
  FOLDERS_INTRO,
  GOOGLE_DRIVE_PATH,
  GOOGLE_DRIVE_PUBLISHED_AT,
  GOOGLE_DRIVE_VERIFIED_AT,
  GOOGLE_DRIVE_VERIFIED_LABEL,
  HISTORY_ROWS,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  PAGE,
  PLAN_ROWS,
  PRIVACY_INTRO,
  PRIVACY_POINTS,
  PRIVACY_SOURCES,
  QUICK_FACTS,
  RELATED_LINKS,
  ROUTING_TIER,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  SHEETS_INTRO,
  SHOW_SHEETS_SECTION,
  SHEETS_POINTS,
  TEMPLATES_INTRO,
  TEMPLATES_TITLE,
  TIER_NAMES,
  TRIAL_NOTE,
  USE_CASE_TEMPLATES,
  USE_CASES,
  WHAT_INTRO,
  WHAT_ROWS,
  pathText,
} from '~/data/seo/google-drive-integration.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${GOOGLE_DRIVE_PATH}` : GOOGLE_DRIVE_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = GOOGLE_DRIVE_VERIFIED_AT
const verifiedLabel = GOOGLE_DRIVE_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const deliveryPlan = TIER_NAMES[DELIVERY_TIER]
const routingPlan = TIER_NAMES[ROUTING_TIER]
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatIntro = WHAT_INTRO
const whatRows = WHAT_ROWS
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const foldersIntro = FOLDERS_INTRO
const folderExamples = FOLDER_EXAMPLES
const folderRules = FOLDER_RULES
const showSheetsSection = SHOW_SHEETS_SECTION
const sheetsIntro = SHEETS_INTRO
const sheetsPoints = SHEETS_POINTS
const afterIntro = AFTER_INTRO
const afterPoints = AFTER_POINTS
const historyRows = HISTORY_ROWS
const privacyIntro = PRIVACY_INTRO
const privacyPoints = PRIVACY_POINTS
const googleSourceList = PRIVACY_SOURCES
const useCases = USE_CASES
const useCaseTemplates = [...USE_CASE_TEMPLATES]
const templatesTitle = TEMPLATES_TITLE
const templatesIntro = TEMPLATES_INTRO
const planRows = PLAN_ROWS
const trialNote = TRIAL_NOTE
const limitRows = LIMIT_ROWS
const notSupported = NOT_SUPPORTED
const comparisonNote = COMPARISON_NOTE
const comparisonRows = COMPARISON_ROWS
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS
const screenshots = SCREENSHOTS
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
const primaryCta = computed(() => ctaFor('features_google_drive_integration'))
const finalCta = computed(() => ctaFor('features_google_drive_integration_final'))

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
    { name: PAGE.breadcrumb, url: GOOGLE_DRIVE_PATH },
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
      datePublished: GOOGLE_DRIVE_PUBLISHED_AT,
      dateModified: GOOGLE_DRIVE_VERIFIED_AT,
      author: authorJsonLd.value,
      // The hero screenshot readers see first.
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.settings.jpg),
        width: SCREENSHOTS.settings.width,
        height: SCREENSHOTS.settings.height,
        caption: SCREENSHOTS.settings.caption,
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
      name: 'איך מחברים טופס ב-Formy ל-Google Drive, עם תיקייה לכל לקוח',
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
