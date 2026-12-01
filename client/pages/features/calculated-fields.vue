<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="cf-hero-heading">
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
          <h1 id="cf-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="calculated-fields-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="calculated-fields-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="calculated-fields-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              to="/templates/price-quote-form-template"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              תבנית הצעת מחיר עם מע״מ מחושב
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="calculated-fields-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="cf-facts-heading">
          <h2 id="cf-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure class="mx-auto mt-12 max-w-7xl" data-testid="calculated-fields-hero-figure">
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

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-what-heading" class="text-3xl font-bold text-ink-950">מה שדה מחושב עושה</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-7">
            <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first:mt-0">
              {{ paragraph }}
            </p>
          </div>
          <figure class="mx-auto w-full max-w-xs lg:col-span-5" data-testid="calculated-fields-respondent-figure">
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

        <figure class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6" aria-labelledby="cf-example-caption">
          <figcaption id="cf-example-caption" class="text-base font-bold text-ink-950">
            {{ orderExample.caption }}
            <span class="mt-1 block text-sm font-normal text-ink-600">נתונים בדויים להמחשה. זה לא צילום מסך של המוצר.</span>
          </figcaption>
          <div class="mt-6 overflow-x-auto" tabindex="0" role="region" aria-label="השדות והנוסחאות בהזמנה לדוגמה">
            <table class="w-full min-w-[40rem] border-collapse text-sm">
              <caption class="sr-only">השדות של טופס הזמנה עם מע״מ, הנוסחה של כל שדה מחושב והתוצאה</caption>
              <thead>
                <tr class="bg-surface-sunken/60">
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">שדה</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">סוג</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">נוסחה</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">מה המשיב רואה</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in orderExample.rows" :key="row.field">
                  <th scope="row" class="border border-ink-200 px-3 py-2 text-start font-semibold">{{ row.field }}</th>
                  <td class="border border-ink-200 px-3 py-2">{{ row.kind }}</td>
                  <td class="border border-ink-200 px-3 py-2">
                    <code v-if="row.formula" dir="ltr" class="whitespace-nowrap font-mono text-xs text-ink-900">{{ row.formula }}</code>
                    <span v-else>ממלא המשיב</span>
                  </td>
                  <td class="border border-ink-200 px-3 py-2"><bdi>{{ row.shown || row.value }}</bdi></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-5 text-sm leading-7 text-ink-700">{{ orderExample.note }}</p>
        </figure>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-howto-heading" class="text-3xl font-bold text-ink-950">איך מוסיפים שדה מחושב לטופס</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך של Formy, עם השמות שמופיעים במסך. זה עובד בכל המסלולים.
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
        <HelpArticleCallout to="/help/add-calculated-field" />
      </div>
    </section>

    <section id="formulas" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-formulas-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-formulas-heading" class="text-3xl font-bold text-ink-950">מה אפשר לכתוב בנוסחה</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נוסחה ב-Formy היא חשבון בלבד. אלה כל הפעולות והפונקציות שהיא מקבלת, נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>. כל דוגמה בטבלאות נבדקת מול מנוע הנוסחאות של Formy עצמו.
        </p>

        <h3 class="mt-10 text-2xl font-bold text-ink-950">פעולות חשבון</h3>
        <div class="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="פעולות החשבון בנוסחה">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">פעולות החשבון שנוסחה של שדה מחושב מקבלת, עם דוגמה ותוצאה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סימן</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה הוא עושה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דוגמה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תוצאה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="operator in formulaOperators" :key="operator.symbol" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-mono font-semibold text-ink-900"><bdi>{{ operator.symbol }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ operator.meaning }}</td>
                <td class="p-4 align-top"><code dir="ltr" class="whitespace-nowrap font-mono text-xs text-ink-900">{{ operator.example }}</code></td>
                <td class="p-4 align-top"><bdi>{{ operator.result }}</bdi></td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 class="mt-10 text-2xl font-bold text-ink-950">תשע הפונקציות</h3>
        <div class="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הפונקציות בנוסחה">
          <table class="w-full min-w-[44rem] text-sm">
            <caption class="sr-only">כל הפונקציות שנוסחה של שדה מחושב מקבלת, עם דוגמה ותוצאה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פונקציה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה היא עושה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דוגמה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תוצאה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="fn in formulaFunctions" :key="fn.name" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">
                  <code dir="ltr" class="whitespace-nowrap font-mono text-xs">{{ fn.signature }}</code>
                </th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ fn.meaning }}</td>
                <td class="p-4 align-top">
                  <code v-if="!fn.date" dir="ltr" class="whitespace-nowrap font-mono text-xs text-ink-900">{{ fn.example }}</code>
                  <span v-else>תאריך שהוזן: {{ fn.example }}</span>
                </td>
                <td class="p-4 align-top"><bdi>{{ fn.result }}</bdi></td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 class="mt-10 text-2xl font-bold text-ink-950">מה אין בנוסחה, ומה עושים במקום</h3>
        <div class="mt-4 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה אין בנוסחה">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">מה נוסחה של שדה מחושב לא מקבלת, ומה משתמשים במקומו</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אין בנוסחה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">במקום זה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="item in notInFormulas" :key="item.what" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ item.what }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ item.instead }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="vat" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-vat-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-vat-heading" class="text-3xl font-bold text-ink-950">מע״מ בטופס: להוסיף, להוציא ולבחור שיעור</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ vatIntro }}</p>
        <p class="mt-3 text-sm leading-7 text-ink-700" data-testid="calculated-fields-vat-sources">
          מקורות, נקראו ב-<time :datetime="vatSourcesReadAt">{{ verifiedLabel }}</time>:
          <template v-for="(source, index) in vatSources" :key="source.url">
            <a :href="source.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4">{{ source.publisher }}, {{ source.title }}</a>
            (עודכן {{ source.updated }}){{ index === vatSources.length - 1 ? '.' : '; ' }}
          </template>
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="נוסחאות מע״מ">
          <table class="w-full min-w-[40rem] text-sm">
            <caption class="sr-only">נוסחאות לחישוב מע״מ בשדה מחושב, עם דוגמה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה רוצים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">נוסחה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דוגמה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="recipe in vatRecipes" :key="recipe.goal" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ recipe.goal }}</th>
                <td class="p-4 align-top"><code dir="ltr" class="whitespace-nowrap font-mono text-xs text-ink-900">{{ recipe.formula }}</code></td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ recipeExample(recipe) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in vatNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-4 text-sm leading-7 text-ink-700">
          על עוסק פטור:
          <a :href="exemptDealerSource.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4">{{ exemptDealerSource.publisher }}, {{ exemptDealerSource.title }}</a>
          (עודכן {{ exemptDealerSource.updated }}).
        </p>
        <p class="mt-6 leading-8 text-ink-700">
          לחישוב חד-פעמי, בלי טופס:
          <NuxtLink to="/tools/price-quote-generator#vat" class="font-semibold text-brand-700 underline underline-offset-4">מחולל הצעת המחיר</NuxtLink>
          מוסיף מע״מ למחיר או מחלץ אותו ממנו.
        </p>
      </div>
    </section>

    <section id="examples" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-examples-heading" class="text-3xl font-bold text-ink-950">תבניות שבהן החישוב כבר בנוי</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ templatesIntro }}</p>
        <div class="mt-8 grid gap-6">
          <article v-for="example in templateExamples" :id="`example-${example.id}`" :key="example.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ example.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">השדות</dt>
                <dd class="text-ink-700">{{ example.fields }}</dd>
              </div>
              <div v-for="formula in example.formulas" :key="formula.field">
                <dt class="font-semibold text-ink-800">{{ formula.field }}</dt>
                <dd class="break-words"><code dir="ltr" class="font-mono text-xs text-ink-900">{{ formula.formula }}</code></dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">למה זה עובד</dt>
                <dd class="text-ink-700">{{ example.why }}</dd>
              </div>
              <div v-if="example.cases.length">
                <dt class="font-semibold text-ink-800">לדוגמה</dt>
                <dd class="text-ink-700">
                  <ul class="space-y-1">
                    <li v-for="item in example.cases" :key="item.label">{{ caseText(example, item) }}</li>
                  </ul>
                </dd>
              </div>
            </dl>
            <p class="mt-4">
              <NuxtLink :to="example.to" class="font-semibold text-brand-700 underline underline-offset-4">{{ example.label }}</NuxtLink>
            </p>
          </article>
        </div>

        <div class="mt-10 grid gap-6 md:grid-cols-2">
          <div class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ timeRecipe.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ timeRecipe.text }}</p>
          </div>
          <div class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">ציון בבוחן או בשאלון</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ scoreNote }}</p>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              המדריך המלא:
              <NuxtLink to="/features/quiz-builder" class="font-semibold text-brand-700 underline underline-offset-4">בוחן ושאלון עם ניקוד</NuxtLink>.
            </p>
          </div>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          כמה פריטים בהזמנה אחת, כל אחד עם כמות ומחיר (מ-Basic):
          <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רשימת פריטים בטופס</NuxtLink>.
          הצגת שאלה לפי התוצאה:
          <NuxtLink to="/features/conditional-logic" class="font-semibold text-brand-700 underline underline-offset-4">לוגיקה מותנית</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-limits-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות ומנוע החישוב.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="שדות מחושבים לפי מסלול">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">שדות מחושבים וכתיבת נוסחה עם AI בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שדות מחושבים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כתיבת נוסחה עם AI</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-900">{{ row.availability }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.ai }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm leading-7 text-ink-700">{{ aiNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מגבלות של שדה מחושב">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של שדה מחושב</caption>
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

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-not-heading" class="text-3xl font-bold text-ink-950">מה שדה מחושב לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-compare-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="cf-compare-heading" class="text-3xl font-bold text-ink-950">חישוב בתוך הטופס: Google Forms וכלים אחרים</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">חישוב בתוך הטופס: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">חישוב בתוך הטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תנאים בחישוב</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול, לפי הספק</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.calculation }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.conditions }}</td>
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

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="cf-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="cf-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על שדה מחושב</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="cf-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="cf-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. המגבלות, הפונקציות, המסלולים ושמות ההגדרות בעמוד נבדקו מול הקוד של Formy ומול formy.co.il ב-{{ verifiedLabel }}, הדוגמאות חושבו במנוע הנוסחאות של Formy, שיעור המע״מ נלקח מרשות המסים והמידע על כלים אחרים מהתיעוד שלהם באותו יום. כלי AI עזרו בטיוטה ובמחקר, ו{{ author.name }} ערך ואישר את העמוד.
        </p>
        <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          איך אנחנו כותבים ובודקים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline">מדיניות התוכן</NuxtLink>.
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="cf-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="cf-related-heading" class="text-2xl font-bold text-ink-950">להמשך הבנייה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="cf-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="cf-final-heading" class="text-3xl font-bold text-white">בונים טופס שמחשב לבד</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים טופס חדש, מוסיפים {{ blockLabel }} ובוחרים מה לחשב. זה זמין בכל המסלולים, כולל Free.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="calculated-fields-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_calculated_fields_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  AI_NOTE,
  BLOCK_TITLE,
  CALCULATED_FIELDS_PATH,
  CALCULATED_FIELDS_MODIFIED_AT,
  CALCULATED_FIELDS_PUBLISHED_AT,
  CALCULATED_FIELDS_VERIFIED_AT,
  CALCULATED_FIELDS_VERIFIED_LABEL,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  FAQ_ITEMS,
  FORMULA_FUNCTIONS,
  FORMULA_OPERATORS,
  LIMIT_ROWS,
  NOT_IN_FORMULAS,
  NOT_SUPPORTED,
  ORDER_EXAMPLE,
  PAGE,
  PLAN_ROWS,
  QUICK_FACTS,
  RELATED_LINKS,
  SCORE_NOTE,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  TEMPLATE_EXAMPLES,
  TEMPLATES_INTRO,
  TIME_RECIPE,
  VAT_INTRO,
  VAT_NOTES,
  VAT_RECIPES,
  VAT_SOURCES,
  VAT_SOURCES_READ_AT,
  EXEMPT_DEALER_SOURCE,
  WHAT_PARAGRAPHS,
} from '~/data/seo/calculated-fields.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${CALCULATED_FIELDS_PATH}` : CALCULATED_FIELDS_PATH))

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const publicAssetUrl = usePublicAssetUrl()

const page = PAGE
const blockLabel = `״${BLOCK_TITLE}״`
const verifiedAt = CALCULATED_FIELDS_VERIFIED_AT
const verifiedLabel = CALCULATED_FIELDS_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatParagraphs = WHAT_PARAGRAPHS
const orderExample = ORDER_EXAMPLE
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const formulaOperators = FORMULA_OPERATORS
const formulaFunctions = FORMULA_FUNCTIONS
const notInFormulas = NOT_IN_FORMULAS
const vatIntro = VAT_INTRO
const vatSources = VAT_SOURCES
const vatSourcesReadAt = VAT_SOURCES_READ_AT
const exemptDealerSource = EXEMPT_DEALER_SOURCE
const vatRecipes = VAT_RECIPES
const vatNotes = VAT_NOTES
const templatesIntro = TEMPLATES_INTRO
const templateExamples = TEMPLATE_EXAMPLES
const timeRecipe = TIME_RECIPE
const scoreNote = SCORE_NOTE
const planRows = PLAN_ROWS
const aiNote = AI_NOTE
const limitRows = LIMIT_ROWS
const notSupported = NOT_SUPPORTED
const comparisonRows = COMPARISON_ROWS
const comparisonNote = COMPARISON_NOTE
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS
const screenshots = SCREENSHOTS
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const amount = (value) => new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(value)
const recipeExample = (recipe) => {
  const inputs = Object.entries(recipe.inputs).map(([name, value]) => `${name} ${amount(value)}`).join(', ')
  return `${inputs}: ${amount(recipe.result)}`
}
const caseText = (example, item) => `${item.label}: ${example.formulas.map((formula, index) => `${formula.field} ${amount(item.results[index])}`).join(', ')}`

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
const primaryCta = computed(() => ctaFor('features_calculated_fields'))
const finalCta = computed(() => ctaFor('features_calculated_fields_final'))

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
    { name: PAGE.breadcrumb, url: CALCULATED_FIELDS_PATH },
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
      datePublished: CALCULATED_FIELDS_PUBLISHED_AT,
      dateModified: CALCULATED_FIELDS_MODIFIED_AT,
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
      name: 'איך מוסיפים שדה מחושב לטופס ב-Formy',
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
