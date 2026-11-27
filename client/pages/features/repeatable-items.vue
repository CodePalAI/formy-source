<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="ri-hero-heading">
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
          <h1 id="ri-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="repeatable-items-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="repeatable-items-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="repeatable-items-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_repeatable_items_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומה כלול בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="repeatable-items-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="ri-facts-heading">
          <h2 id="ri-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure class="mx-auto mt-12 max-w-7xl" data-testid="repeatable-items-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.editor.jpg"
            :webp="screenshots.editor.webp"
            sizes="(min-width: 1360px) 1280px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(screenshots.editor.jpg)"
            :alt="screenshots.editor.alt"
            :width="screenshots.editor.width"
            :height="screenshots.editor.height"
            class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
            loading="eager"
            decoding="async"
            fetchpriority="high"
          >
        </picture>
        <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.editor.caption }}</figcaption>
      </figure>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-what-heading" class="text-3xl font-bold text-ink-950">מה רשימת פריטים עושה</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-7">
            <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first:mt-0">
              {{ paragraph }}
            </p>
          </div>
          <figure class="mx-auto w-full max-w-xs lg:col-span-5" data-testid="repeatable-items-respondent-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.respondent.jpg"
                :webp="screenshots.respondent.webp"
                sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.respondent.jpg)"
                :alt="screenshots.respondent.alt"
                :width="screenshots.respondent.width"
                :height="screenshots.respondent.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.respondent.caption }}</figcaption>
          </figure>
        </div>

        <figure class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6" aria-labelledby="ri-example-caption">
          <figcaption id="ri-example-caption" class="text-base font-bold text-ink-950">
            דוגמה: תגובה אחת עם שלושה משתתפים, והשורות שהיא כותבת בגיליון
            <span class="mt-1 block text-sm font-normal text-ink-600">נתונים בדויים להמחשה. זה לא צילום מסך של המוצר.</span>
          </figcaption>
          <div class="mt-6 grid gap-8 lg:grid-cols-5">
            <div class="lg:col-span-2">
              <h3 class="text-lg font-bold text-ink-950">התגובה</h3>
              <dl class="mt-3 space-y-2 text-sm">
                <div v-for="field in exampleResponse.shared" :key="field.label" class="flex gap-2">
                  <dt class="font-semibold text-ink-700">{{ field.label }}:</dt>
                  <dd class="text-ink-900">{{ field.value }}</dd>
                </div>
              </dl>
              <div class="mt-4 overflow-x-auto" tabindex="0" role="region" aria-label="פריטי הרשימה בתגובה לדוגמה">
                <table class="w-full min-w-[18rem] border-collapse text-sm">
                  <caption class="mb-2 text-start font-semibold text-ink-700">{{ exampleResponse.listName }}</caption>
                  <thead>
                    <tr class="bg-surface-sunken/60">
                      <th scope="col" class="border border-ink-200 px-3 py-2 text-start">#</th>
                      <th v-for="label in exampleResponse.childLabels" :key="label" scope="col" class="border border-ink-200 px-3 py-2 text-start">{{ label }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(item, index) in exampleResponse.items" :key="item[0]">
                      <th scope="row" class="border border-ink-200 px-3 py-2 text-start font-semibold">{{ index + 1 }}</th>
                      <td v-for="(value, column) in item" :key="column" class="border border-ink-200 px-3 py-2"><bdi>{{ value }}</bdi></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <div class="lg:col-span-3">
              <h3 class="text-lg font-bold text-ink-950">בגיליון, בחיבור ״שורה לכל פריט ברשימה״</h3>
              <div class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label="השורות בגיליון לדוגמה">
                <table class="w-full min-w-[40rem] border-collapse text-sm">
                  <caption class="sr-only">שלוש שורות בגיליון מתגובה אחת עם שלושה משתתפים</caption>
                  <thead>
                    <tr class="bg-surface-sunken/60">
                      <th v-for="header in exampleSheet.headers" :key="header" scope="col" class="border border-ink-200 px-3 py-2 text-start">{{ header }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in exampleSheet.rows" :key="row[2]">
                      <td v-for="(value, column) in row" :key="column" class="border border-ink-200 px-3 py-2"><bdi>{{ value }}</bdi></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <p class="mt-5 text-sm leading-7 text-ink-700">{{ exampleSheet.caption }}</p>
        </figure>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-howto-heading" class="text-3xl font-bold text-ink-950">איך מוסיפים רשימת פריטים לטופס</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך של Formy, עם השמות שמופיעים במסך. צריך מסלול Basic ומעלה.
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
        <HelpArticleCallout to="/help/add-item-rows" />
        <p class="mt-6 leading-8 text-ink-700">
          כמות כפול מחיר בכל שורה, או הנחה על שורה, מחשבים בשדה מחושב שבתוך הפריט, ואת הסכום של כל הפריטים מציג הסיכום של הרשימה. הנוסחאות, הפונקציות והמגבלות:
          <NuxtLink to="/features/calculated-fields" class="font-semibold text-brand-700 underline underline-offset-4">שדה מחושב בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="sheets" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-sheets-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-sheets-heading" class="text-3xl font-bold text-ink-950">שורה לכל פריט ב-Google Sheets</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ sheetsIntro }}</p>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <div v-for="point in sheetsPoints" :key="point.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ point.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ point.text }}</p>
          </div>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          איך מחברים טופס לגיליון, מה עושים כשמסירה נכשלת ומה עוד כדאי לדעת על החיבור:
          <NuxtLink to="/features/google-sheets-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טפסים ל-Google Sheets</NuxtLink>
          ו<NuxtLink to="/integrations/how-to-integrate-google-sheets-with-your-form" class="font-semibold text-brand-700 underline underline-offset-4">מדריך החיבור צעד אחר צעד</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="outputs" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-outputs-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-outputs-heading" class="text-3xl font-bold text-ink-950">איפה הפריטים מופיעים אחרי השליחה</h2>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="איפה הפריטים מופיעים">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">איך רשימת פריטים מופיעה בכל מקום שאליו התגובה מגיעה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איפה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך הפריטים מופיעים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in outputRows" :key="row.surface" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.surface }}</th>
                <td class="p-4 align-top leading-7 text-ink-700">{{ row.how }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          על ה-PDF של כל תגובה ועל הגדרותיו:
          <NuxtLink to="/features/pdf-export" class="font-semibold text-brand-700 underline underline-offset-4">PDF לכל תגובה</NuxtLink>.
          על שליחת תגובות למערכות אחרות:
          <NuxtLink to="/features/webhooks" class="font-semibold text-brand-700 underline underline-offset-4">Webhook לטופס</NuxtLink>.
          ועל כל פורמטי הייצוא, מה יש בכל קובץ ומה קורה בייצוא גדול:
          <NuxtLink to="/features/responses-and-exports" class="font-semibold text-brand-700 underline underline-offset-4">ייצוא תגובות לאקסל ול-CSV</NuxtLink>.
        </p>
        <figure class="mx-auto mt-10 w-full max-w-md" data-testid="repeatable-items-export-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.exportRows.jpg"
              :webp="screenshots.exportRows.webp"
              sizes="(min-width: 488px) 448px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.exportRows.jpg)"
              :alt="screenshots.exportRows.alt"
              :width="screenshots.exportRows.width"
              :height="screenshots.exportRows.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.exportRows.caption }}</figcaption>
        </figure>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-limits-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות. המחירים הם הסכום שמחויב, בשקלים.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="רשימת פריטים לפי מסלול">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">רשימת פריטים בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">רשימת פריטים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מחיר</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6" :class="row.included ? 'font-semibold text-ink-900' : 'text-ink-700'">{{ row.availability }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.price }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מגבלות של רשימת פריטים">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של רשימת פריטים</caption>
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
        <p class="mt-6 leading-8 text-ink-700">{{ downgradeNote }}</p>
        <p class="mt-3 leading-8 text-ink-700">
          כל מה שכלול בכל מסלול, כולל מכסות המסמכים החתומים:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="examples" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-examples-heading" class="text-3xl font-bold text-ink-950">ארבע רשימות שאפשר לבנות היום</h2>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <article v-for="example in examples" :id="`example-${example.id}`" :key="example.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ example.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">בכל פריט</dt>
                <dd class="text-ink-700">{{ example.item }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">הגדרות</dt>
                <dd class="text-ink-700">{{ example.setup }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">התוצאה</dt>
                <dd class="text-ink-700">{{ example.result }}</dd>
              </div>
            </dl>
          </article>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          בהרשמה של קבוצה, פרטי הנרשם הראשי ותנאי ההרשמה נשארים מחוץ לרשימה. על בניית טופס הרשמה כולו:
          <NuxtLink to="/solutions/registration-form-builder" class="font-semibold text-brand-700 underline underline-offset-4">טופס הרשמה דיגיטלי</NuxtLink>.
        </p>

        <h3 id="templates" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">תבניות שאפשר להוסיף להן רשימת פריטים</h3>
        <p class="mt-3 leading-8 text-ink-700">{{ templatesIntro }}</p>
        <ul class="mt-6 grid gap-4 md:grid-cols-2">
          <li v-for="template in templateCandidates" :key="template.to" class="rounded-lg border border-ink-200 bg-white p-5">
            <NuxtLink :to="template.to" class="font-semibold text-brand-700 underline underline-offset-4">{{ template.label }}</NuxtLink>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ template.change }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-not-heading" class="text-3xl font-bold text-ink-950">מה רשימת פריטים לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-compare-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="ri-compare-heading" class="text-3xl font-bold text-ink-950">איך כלים אחרים מטפלים בכמה פריטים בתגובה אחת</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[52rem] text-sm">
            <caption class="sr-only">רשימת פריטים ושורה לכל פריט ב-Google Sheets: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">המשיב מוסיף פריטים בעצמו</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שורה לכל פריט ב-Google Sheets</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.addRows }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.sheetRows }}</td>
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

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ri-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="ri-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על רשימת פריטים</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="ri-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="ri-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. המספרים, המגבלות, המסלולים ושמות ההגדרות בעמוד נבדקו מול הקוד של Formy ומול formy.co.il ב-{{ verifiedLabel }}, והמידע על כלים אחרים נלקח מהתיעוד שלהם באותו יום. כלי AI עזרו בטיוטה ובמחקר, ו{{ author.name }} ערך ואישר את העמוד.
        </p>
        <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          איך אנחנו כותבים ובודקים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline">מדיניות התוכן</NuxtLink>.
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="ri-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ri-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ri-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="ri-final-heading" class="text-3xl font-bold text-white">בונים טופס עם רשימת פריטים</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים טופס חדש, מוסיפים ״רשימת פריטים״ ובוחרים מה יש בכל פריט. הבלוק זמין במסלולי {{ plansPhrase }}; בשאר המסלולים הוא מופיע בעורך עם הצעה לשדרג.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="repeatable-items-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_repeatable_items_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  DOWNGRADE_NOTE,
  EXAMPLES,
  EXAMPLE_RESPONSE,
  EXAMPLE_SHEET,
  FAQ_ITEMS,
  ITEM_LIST_PLANS_PHRASE,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  OUTPUT_ROWS,
  PAGE,
  PLAN_ROWS,
  QUICK_FACTS,
  RELATED_LINKS,
  REPEATABLE_ITEMS_PATH,
  REPEATABLE_ITEMS_MODIFIED_AT,
  REPEATABLE_ITEMS_PUBLISHED_AT,
  REPEATABLE_ITEMS_VERIFIED_AT,
  REPEATABLE_ITEMS_VERIFIED_LABEL,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  SHEETS_INTRO,
  SHEETS_POINTS,
  TEMPLATES_INTRO,
  TEMPLATE_CANDIDATES,
  WHAT_PARAGRAPHS,
} from '~/data/seo/repeatable-items.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${REPEATABLE_ITEMS_PATH}` : REPEATABLE_ITEMS_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = REPEATABLE_ITEMS_VERIFIED_AT
const verifiedLabel = REPEATABLE_ITEMS_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatParagraphs = WHAT_PARAGRAPHS
const exampleResponse = EXAMPLE_RESPONSE
const exampleSheet = EXAMPLE_SHEET
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const sheetsIntro = SHEETS_INTRO
const sheetsPoints = SHEETS_POINTS
const outputRows = OUTPUT_ROWS
const planRows = PLAN_ROWS
const limitRows = LIMIT_ROWS
const downgradeNote = DOWNGRADE_NOTE
const examples = EXAMPLES
const templatesIntro = TEMPLATES_INTRO
const templateCandidates = TEMPLATE_CANDIDATES
const notSupported = NOT_SUPPORTED
const comparisonRows = COMPARISON_ROWS
const comparisonNote = COMPARISON_NOTE
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS
const plansPhrase = ITEM_LIST_PLANS_PHRASE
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
const primaryCta = computed(() => ctaFor('features_repeatable_items'))
const finalCta = computed(() => ctaFor('features_repeatable_items_final'))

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
    { name: PAGE.breadcrumb, url: REPEATABLE_ITEMS_PATH },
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
      datePublished: REPEATABLE_ITEMS_PUBLISHED_AT,
      dateModified: REPEATABLE_ITEMS_MODIFIED_AT,
      author: authorJsonLd.value,
      // The hero screenshot readers see first.
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.editor.jpg),
        width: SCREENSHOTS.editor.width,
        height: SCREENSHOTS.editor.height,
        caption: SCREENSHOTS.editor.caption,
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
      name: 'איך מוסיפים רשימת פריטים לטופס ב-Formy',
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
