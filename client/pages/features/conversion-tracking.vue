<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="ct-hero-heading">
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
          <h1 id="ct-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="conversion-tracking-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="conversion-tracking-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="conversion-tracking-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <a
              href="#howto"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              איך מחברים, צעד אחר צעד
            </a>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="conversion-tracking-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="ct-facts-heading">
          <h2 id="ct-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure v-if="screenshots.settings" class="mx-auto mt-12 max-w-7xl" data-testid="conversion-tracking-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.settings.jpg"
            :webp="screenshots.settings.webp"
            sizes="(min-width: 1360px) 1280px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)"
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

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-what-heading" class="text-3xl font-bold text-ink-950">מה זה מעקב המרות בטופס של Formy</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-7">
            <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first:mt-0">
              {{ paragraph }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              העמוד הזה עוסק בכלים שלכם. הספירה ש-Formy עושה בעצמה, בלי שום כלי חיצוני, נמצאת ב<NuxtLink to="/features/form-analytics" class="font-semibold text-brand-700 underline underline-offset-4">אנליטיקה לטפסים</NuxtLink>.
              העברה של כל פנייה, עם פרטי הקמפיין שלה, למערכת אחרת:
              <NuxtLink to="/features/webhooks" class="font-semibold text-brand-700 underline underline-offset-4">Webhook לכל תגובה</NuxtLink>.
            </p>
          </div>
          <div class="rounded-lg border border-ink-200 bg-white p-5 lg:col-span-5" data-testid="conversion-tracking-journey">
            <h3 class="text-lg font-bold text-ink-950">מה קורה בביקור אחד</h3>
            <ol class="mt-4 space-y-4">
              <li v-for="(step, index) in journey" :key="index" class="grid grid-cols-[2rem_1fr] gap-3">
                <span class="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700" aria-hidden="true">{{ index + 1 }}</span>
                <p class="text-sm leading-7 text-ink-700">
                  <span class="font-semibold text-ink-950">{{ step.who }}</span> {{ step.what }}
                </p>
              </li>
            </ol>
          </div>
        </div>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-howto-heading" class="text-3xl font-bold text-ink-950">איך מחברים Google Analytics, פיקסל או Tag Manager לטופס</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך של Formy, עם השמות שמופיעים במסך. החיבור זמין מ-{{ lowestPlan }}, וגם בתקופת הניסיון.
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
        <HelpArticleCallout to="/help/add-meta-pixel-or-ga4" />
      </div>
    </section>

    <section id="events" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-events-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="ct-events-heading" class="text-3xl font-bold text-ink-950">אילו אירועים נשלחים לכל כלי, ומתי</h2>
        <p class="mt-4 leading-8 text-ink-700">
          מה Formy שולחת, לפי הקוד שרץ בטופס, ומה הכלי עשוי להוסיף לפי ההגדרות שלכם אצלו. הכל רק אחרי שהממלא אישר מדידה.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="האירועים לפי כלי">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">האירועים ש-Formy שולחת לכל כלי מדידה, הפרמטרים שלהם ומה הכלי עשוי להוסיף</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כשהכלי נטען</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אחרי שליחה שהשרת קיבל</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פרמטרים מ-Formy</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה הכלי עשוי להוסיף בעצמו</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in eventRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-900"><bdi>{{ row.load }}</bdi></td>
                <td class="p-4 align-top leading-6 text-ink-900"><bdi>{{ row.submit }}</bdi></td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.params }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.more }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in eventNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
      </div>
    </section>

    <section id="consent" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-consent-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-consent-heading" class="text-3xl font-bold text-ink-950">איך הממלא מתבקש להסכים, ומה קורה לתשובה שלו</h2>
        <div class="mt-8 grid gap-10 lg:grid-cols-12 lg:items-start">
          <dl class="divide-y divide-ink-200 lg:col-span-7">
            <div v-for="item in consentFacts" :key="item.term" class="grid gap-1 py-4 sm:grid-cols-4 sm:gap-4">
              <dt class="font-semibold text-ink-950">{{ item.term }}</dt>
              <dd class="leading-7 text-ink-700 sm:col-span-3">{{ item.detail }}</dd>
            </div>
          </dl>
          <div class="lg:col-span-5" data-testid="conversion-tracking-prompt">
            <p class="text-sm font-semibold text-ink-700">מה הממלא קורא כשמחובר פיקסל של מטא</p>
            <blockquote class="mt-3 rounded-lg border border-ink-200 bg-white p-5 shadow-sm">
              <p class="text-sm font-semibold text-ink-950">{{ promptExample.title }}</p>
              <p class="mt-1 text-sm leading-6 text-ink-600">{{ promptExample.description }}</p>
              <p class="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
                <span v-for="button in promptExample.buttons" :key="button" class="rounded-lg border border-ink-300 px-4 py-2 text-ink-800">{{ button }}</span>
              </p>
            </blockquote>
            <p class="mt-3 text-sm leading-6 text-ink-600">
              הנוסח מהטופס עצמו. בכלים האחרים מופיע במקום Meta Pixel השם <bdi>{{ promptProviderNames.google_analytics }}</bdi> או <bdi>{{ promptProviderNames.gtm }}</bdi>.
            </p>
            <figure v-if="screenshots.consentPhone" class="mt-6" data-testid="conversion-tracking-consent-figure">
              <picture>
                <CaptureSources
                  :jpg="screenshots.consentPhone.jpg"
                  :webp="screenshots.consentPhone.webp"
                  sizes="(min-width: 328px) 288px, calc(100vw - 2.5rem)"
                />
                <img
                  :src="publicAssetUrl(screenshots.consentPhone.jpg)"
                  :alt="screenshots.consentPhone.alt"
                  :width="screenshots.consentPhone.width"
                  :height="screenshots.consentPhone.height"
                  class="h-auto w-full max-w-72 rounded-lg border border-ink-200 shadow-sm"
                  loading="lazy"
                  decoding="async"
                >
              </picture>
              <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.consentPhone.caption }}</figcaption>
            </figure>
          </div>
        </div>
        <h3 class="mt-12 text-2xl font-bold text-ink-950">איפה הכלי לא נטען בכלל</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in neverLoads" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="data" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-data-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-data-heading" class="text-3xl font-bold text-ink-950">מה הכלי מקבל: כתובת הטופס, ומה שכתוב בקישור</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="fact in dataFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
        </ul>
        <div class="mt-8 rounded-lg border border-amber-200 bg-amber-50/60 p-5 sm:p-6" data-testid="conversion-tracking-advice">
          <h3 class="text-xl font-bold text-ink-950">מה לא לשלוח לכלי</h3>
          <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
            <li v-for="advice in dataAdvice" :key="advice" class="leading-7 text-ink-800">{{ advice }}</li>
          </ul>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          איך בונים קישור אישי עם ערכים, ומה עוד חשוף בכתובת:
          <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">קישור עם מילוי מראש</NuxtLink>.
        </p>

        <h3 class="mt-12 text-2xl font-bold text-ink-950">פרמטרי קמפיין ומזהי קליק, שמורים עם כל תגובה</h3>
        <p class="mt-4 leading-8 text-ink-700" data-testid="conversion-tracking-attribution">{{ attributionText }}</p>
        <ul class="mt-4 list-disc space-y-2 ps-6 marker:text-ink-400">
          <li v-for="item in attributionWhere" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>

        <h3 class="mt-12 text-lg font-bold text-ink-950">מקורות: Google ומטא</h3>
        <ul class="mt-4 space-y-3 text-sm leading-7 text-ink-700">
          <li v-for="source in platformSources" :key="source.url">
            <a :href="source.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4"><bdi>{{ source.publisher }}: {{ source.title }}</bdi></a>,
            נקרא ב-<time :datetime="sourcesReadAt">{{ sourcesReadLabel }}</time>. {{ source.says }}
          </li>
        </ul>
      </div>
    </section>

    <section id="check" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-check-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-check-heading" class="text-3xl font-bold text-ink-950">איך בודקים שהפיקסל או Google Analytics מקבלים את השליחה</h2>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="בדיקה לפי כלי">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">איך בודקים בכל כלי שהצפייה ואירוע ההמרה מהטופס מגיעים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך בודקים</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in checkRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.how }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in checkNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
      </div>
    </section>

    <section id="embed" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-embed-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-embed-heading" class="text-3xl font-bold text-ink-950">טופס מוטמע באתר: מודדים את השליחה באתר עצמו</h2>
        <p v-for="paragraph in embedParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <pre dir="ltr" class="mt-6 overflow-x-auto rounded-lg bg-ink-950 p-5 text-start text-sm leading-6 text-white" data-testid="conversion-tracking-snippet"><code>{{ embedSnippet }}</code></pre>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in embedNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          איך מטמיעים טופס, בחלון קופץ או בתוך העמוד, ומה עוד ה-SDK יודע לעשות:
          <NuxtLink to="/features/embed-forms" class="font-semibold text-brand-700 underline underline-offset-4">הטמעת טופס באתר</NuxtLink>. כל האירועים של ה-SDK ומה כל אחד מעביר מפורטים ב<NuxtLink to="/developers/embed" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד ה-SDK למפתחים</NuxtLink> (באנגלית).
        </p>
      </div>
    </section>

    <section id="ads" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-ads-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="ct-ads-heading" class="text-3xl font-bold text-ink-950">לספור את השליחה כהמרה ב-Google Ads ובמטא</h2>
        <h3 class="mt-8 text-2xl font-bold text-ink-950">Google Ads: שלוש דרכים</h3>
        <div class="mt-6 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המרה ב-Google Ads">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">שלוש דרכים לספור שליחה של טופס Formy כהמרה ב-Google Ads</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דרך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתאים כש...</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in googleAdsRows" :key="row.way" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.way }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.how }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.who }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <h3 class="mt-10 text-2xl font-bold text-ink-950">מטא: Lead, ובלי Conversions API</h3>
        <p v-for="paragraph in metaParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="ct-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מעקב המרות לפי מסלול">
          <table class="w-full min-w-[48rem] text-sm">
            <caption class="sr-only">חיבור כלי מדידה, מצב שאלון מוגן ופרמטרי קמפיין בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מחיר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי מדידה משלכם</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שאלון מוגן</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פרמטרי קמפיין</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.price }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.tracking }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.preset }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.attribution }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm leading-7 text-ink-700">{{ planNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של מעקב ההמרות">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של חיבור כלי מדידה לטופס, שזמין מ-{{ lowestPlan }}</caption>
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

    <section id="examples" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-examples-heading" class="text-3xl font-bold text-ink-950">דוגמאות: ארבעה מצבים נפוצים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          הבחירה תלויה בשני דברים: איפה הטופס נפתח, בקישור או בתוך האתר, ובאיזה כלי מודדים את הקמפיין.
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
                <dt class="font-semibold text-ink-800">ההגדרה</dt>
                <dd class="text-ink-700">{{ example.setup }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה מקבלים</dt>
                <dd class="text-ink-700">{{ example.result }}</dd>
              </div>
            </dl>
          </article>
        </div>

        <h3 class="mt-12 text-2xl font-bold text-ink-950">תבניות לטפסים שקמפיין מוביל אליהם</h3>
        <ul class="mt-6 grid gap-5 sm:grid-cols-3">
          <li v-for="template in templateLinks" :key="template.to" class="rounded-lg border border-ink-200 bg-white p-5">
            <NuxtLink :to="template.to" class="font-bold text-brand-700 underline underline-offset-4">{{ template.label }}</NuxtLink>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ template.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-not-heading" class="text-3xl font-bold text-ink-950">מה מעקב ההמרות ב-Formy לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="law" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-law-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-law-heading" class="text-3xl font-bold text-ink-950">פרטיות וחוק בישראל: מה השאלה לממלא עושה, ומה נשאר עליכם</h2>
        <p v-for="paragraph in lawParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <h3 class="mt-8 text-lg font-bold text-ink-950">מקורות רשמיים</h3>
        <ul class="mt-4 space-y-3 text-sm leading-7 text-ink-700" data-testid="conversion-tracking-law-sources">
          <li v-for="source in lawSources" :key="source.url">
            <a :href="source.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4">{{ source.publisher }}: {{ source.title }}</a>
            ({{ source.edition }}, נקרא ב-<time :datetime="sourcesReadAt">{{ sourcesReadLabel }}</time>).
          </li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          ההגדרות שבידיכם בטופס, כמו מחיקה אוטומטית של תגובות ומצב שאלון מוגן (מ-Basic):
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
          המידע כאן כללי ואינו ייעוץ משפטי.
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="ct-compare-heading" class="text-3xl font-bold text-ink-950">מעקב המרות ב-Jotform, ב-Typeform, ב-Tally, ב-Fillout וב-Google Forms</h2>
        <p class="mt-4 max-w-4xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[72rem] text-sm">
            <caption class="sr-only">חיבור כלי מדידה לטופס: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מחברים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אירוע השליחה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הסכמת הממלא</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בטופס מוטמע</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול, לפי הספק</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ sourcesReadLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.tools }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.events }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.consent }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.embed }}</td>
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
        <p class="mt-6 max-w-4xl leading-8 text-ink-700">{{ comparisonSummary }}</p>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 border-t border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="ct-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="ct-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על מעקב המרות בטופס</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="ct-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6 text-ink-700">
        <h2 id="ct-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. האירועים, ההסכמה, המסלולים ושמות ההגדרות נבדקו מול הקוד של Formy ומול הגדרות המסלולים שהשירות מפרסם, העובדות על Google ומטא מול התיעוד שלהן, ונוסח החוק מול אתר הכנסת.
        </p>
        <ContentProvenanceNote class="mt-3" :last-verified="verifiedAt" :extra="provenanceExtra" />
        <p class="mt-3 text-sm leading-7">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="ct-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="ct-related-heading" class="text-2xl font-bold text-ink-950">להמשך</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ct-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="ct-final-heading" class="text-3xl font-bold text-white">בונים טופס ומחברים אליו את כלי המדידה שלכם</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים חשבון בחינם ובונים את הטופס. החיבור ל-Google Analytics או לפיקסל של מטא זמין מ-{{ lowestPlan }}, וגם בתקופת הניסיון של {{ trialDays }} יום. פרמטרי הקמפיין נשמרים עם התגובות כבר במסלול החינמי.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="conversion-tracking-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_conversion_tracking_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  ANALYTICS_LOWEST_PLAN,
  ATTRIBUTION_TEXT,
  ATTRIBUTION_WHERE,
  BASIC_TRIAL_DAYS,
  CHECK_NOTES,
  CHECK_ROWS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  COMPARISON_SUMMARY,
  CONSENT_FACTS,
  CONVERSION_TRACKING_PATH,
  CONVERSION_TRACKING_MODIFIED_AT,
  CONVERSION_TRACKING_PUBLISHED_AT,
  CONVERSION_TRACKING_VERIFIED_AT,
  CONVERSION_TRACKING_VERIFIED_LABEL,
  DATA_ADVICE,
  DATA_FACTS,
  EMBED_NOTES,
  EMBED_PARAGRAPHS,
  EMBED_SNIPPET,
  EVENT_NOTES,
  EVENT_ROWS,
  EXAMPLES,
  FAQ_ITEMS,
  FAQ_ITEMS_FOR_SCHEMA,
  GOOGLE_ADS_ROWS,
  JOURNEY,
  LAW_PARAGRAPHS,
  LAW_SOURCES,
  LIMIT_ROWS,
  META_PARAGRAPHS,
  NEVER_LOADS,
  NOT_SUPPORTED,
  PAGE,
  PLAN_NOTE,
  PLAN_ROWS,
  PLATFORM_SOURCES,
  PROMPT_EXAMPLE,
  PROMPT_PROVIDER_NAMES,
  PROVENANCE_EXTRA,
  QUICK_FACTS,
  RELATED_LINKS,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  SETUP_STEPS_FOR_SCHEMA,
  SOURCES_READ_AT,
  SOURCES_READ_LABEL,
  TEMPLATE_LINKS,
  WHAT_PARAGRAPHS,
} from '~/data/seo/conversion-tracking.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${CONVERSION_TRACKING_PATH}` : CONVERSION_TRACKING_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = CONVERSION_TRACKING_VERIFIED_AT
const verifiedLabel = CONVERSION_TRACKING_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const sourcesReadAt = SOURCES_READ_AT
const sourcesReadLabel = SOURCES_READ_LABEL
const lowestPlan = ANALYTICS_LOWEST_PLAN
const trialDays = BASIC_TRIAL_DAYS
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatParagraphs = WHAT_PARAGRAPHS
const journey = JOURNEY
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const eventRows = EVENT_ROWS
const eventNotes = EVENT_NOTES
const consentFacts = CONSENT_FACTS
const promptExample = PROMPT_EXAMPLE
const promptProviderNames = PROMPT_PROVIDER_NAMES
const neverLoads = NEVER_LOADS
const dataFacts = DATA_FACTS
const dataAdvice = DATA_ADVICE
const attributionText = ATTRIBUTION_TEXT
const attributionWhere = ATTRIBUTION_WHERE
const platformSources = PLATFORM_SOURCES
const checkRows = CHECK_ROWS
const checkNotes = CHECK_NOTES
const embedParagraphs = EMBED_PARAGRAPHS
const embedSnippet = EMBED_SNIPPET
const embedNotes = EMBED_NOTES
const googleAdsRows = GOOGLE_ADS_ROWS
const metaParagraphs = META_PARAGRAPHS
const planRows = PLAN_ROWS
const planNote = PLAN_NOTE
const limitRows = LIMIT_ROWS
const examples = EXAMPLES
const templateLinks = TEMPLATE_LINKS
const notSupported = NOT_SUPPORTED
const lawParagraphs = LAW_PARAGRAPHS
const lawSources = LAW_SOURCES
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
// the way /features/email-notifications does: no template, because measurement
// is a setting on any form rather than a kind of form.
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  const query = { ref }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'יצירת טופס וחיבור כלי מדידה' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה ויצירת טופס' }
  }
  return { to: { name: 'register', query }, label: 'פתיחת חשבון בחינם' }
}
const primaryCta = computed(() => ctaFor('features_conversion_tracking'))
const finalCta = computed(() => ctaFor('features_conversion_tracking_final'))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)

// The same Person node every guide's byline emits, so this page joins the
// site's graph for its author instead of describing him again.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

// The image readers see first: the hero screenshot when there is one.
const primaryImage = computed(() => (SCREENSHOTS.settings
  ? {
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.settings.jpg),
        width: SCREENSHOTS.settings.width,
        height: SCREENSHOTS.settings.height,
        caption: SCREENSHOTS.settings.caption,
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
    { name: PAGE.breadcrumb, url: CONVERSION_TRACKING_PATH },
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
      datePublished: CONVERSION_TRACKING_PUBLISHED_AT,
      dateModified: CONVERSION_TRACKING_MODIFIED_AT,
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
      // Structured data states only what a reader can use today: Tag Manager loads nowhere on formy.co.il while
      // connecting a domain is off (the coordinator, 20 Nov 2026, 14:42). The visible heading keeps it.
      name: 'איך מחברים Google Analytics או פיקסל של מטא לטופס ב-Formy',
      inLanguage: 'he-IL',
      step: SETUP_STEPS_FOR_SCHEMA.map((step, index) => ({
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
      mainEntity: FAQ_ITEMS_FOR_SCHEMA.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ]),
})
</script>
