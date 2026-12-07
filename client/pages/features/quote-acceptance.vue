<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="qa-hero-heading">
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
          <h1 id="qa-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="quote-acceptance-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="quote-acceptance-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="quote-acceptance-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="templatePath"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מה יש בתבנית הצעת המחיר
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="quote-acceptance-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="qa-facts-heading">
          <h2 id="qa-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure v-if="screenshots.round" class="mx-auto mt-12 max-w-4xl" data-testid="quote-acceptance-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.round.jpg"
            :webp="screenshots.round.webp"
            sizes="(min-width: 944px) 896px, calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(screenshots.round.jpg)"
            :alt="screenshots.round.alt"
            :width="screenshots.round.width"
            :height="screenshots.round.height"
            class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
            loading="eager"
            decoding="async"
            fetchpriority="high"
          >
        </picture>
        <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.round.caption }}</figcaption>
      </figure>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-what-heading" class="text-3xl font-bold text-ink-950">מה זה אישור הצעת מחיר ב-Formy</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-7">
            <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first:mt-0">
              {{ paragraph }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              העמוד הזה עוסק בהצעת מחיר. מה שדה חתימה בטופס עושה, ואיזה תיעוד נשמר עם כל חתימה:
              <NuxtLink to="/features/digital-signature" class="font-semibold text-brand-700 underline underline-offset-4">חתימה דיגיטלית בטופס</NuxtLink>.
              שליחה של כל מסמך אחר לחתימה, לנמען אחד או לרשימה:
              <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4">שליחת מסמך לחתימה</NuxtLink>.
            </p>
          </div>
          <div class="rounded-lg border border-ink-200 bg-white p-5 lg:col-span-5" data-testid="quote-acceptance-journey">
            <h3 class="text-lg font-bold text-ink-950">מה קורה להצעה אחת</h3>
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

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-howto-heading" class="text-3xl font-bold text-ink-950">איך מגדירים אישור הצעת מחיר</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך של Formy, עם השמות שמופיעים במסך. את שלבים 1 עד 8 עושים פעם אחת לכל טופס, ואת שלב 9 בכל הצעה. זה עובד בכל המסלולים.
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
        <p class="mt-6 leading-8 text-ink-700">
          מה יש בכל שדה בתבנית, ואיך המע״מ מחושב ללקוח פרטי ולעסק:
          <NuxtLink :to="templatePath" class="font-semibold text-brand-700 underline underline-offset-4">תבנית הצעת המחיר</NuxtLink>.
          הנוסחאות עצמן:
          <NuxtLink to="/features/calculated-fields" class="font-semibold text-brand-700 underline underline-offset-4">שדה מחושב בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="customer" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-customer-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-customer-heading" class="text-3xl font-bold text-ink-950">מה הלקוח רואה ומה הוא יכול לעשות</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <dl class="divide-y divide-ink-200 lg:col-span-7">
            <div v-for="item in customerView" :key="item.term" class="grid gap-1 py-4 sm:grid-cols-4 sm:gap-4">
              <dt class="font-semibold text-ink-950">{{ item.term }}</dt>
              <dd class="leading-7 text-ink-700 sm:col-span-3">{{ item.detail }}</dd>
            </div>
          </dl>
          <figure v-if="screenshots.customer" class="mx-auto w-full max-w-xs lg:col-span-5" data-testid="quote-acceptance-customer-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.customer.jpg"
                :webp="screenshots.customer.webp"
                sizes="(min-width: 360px) 320px, calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.customer.jpg)"
                :alt="screenshots.customer.alt"
                :width="screenshots.customer.width"
                :height="screenshots.customer.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.customer.caption }}</figcaption>
          </figure>
        </div>
      </div>
    </section>

    <section id="after" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-after-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-after-heading" class="text-3xl font-bold text-ink-950">אחרי שהלקוח מחליט: מצב, PDF ותזכורות</h2>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה קורה אחרי ההחלטה">
          <table class="w-full min-w-[36rem] text-sm">
            <caption class="sr-only">איפה רואים את החלטת הלקוח ומה עושים אחריה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">נושא</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה קורה ב-Formy</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in afterRows" :key="row.topic" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.topic }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.how }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 rounded-lg border border-amber-200 bg-amber-50/60 p-5 leading-8 text-ink-800" data-testid="quote-acceptance-validity">
          {{ validityNote }}
        </p>
        <figure v-if="screenshots.timeline" class="mx-auto mt-10 max-w-2xl" data-testid="quote-acceptance-timeline-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.timeline.jpg"
              :webp="screenshots.timeline.webp"
              sizes="(min-width: 720px) 672px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.timeline.jpg)"
              :alt="screenshots.timeline.alt"
              :width="screenshots.timeline.width"
              :height="screenshots.timeline.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.timeline.caption }}</figcaption>
        </figure>

        <h3 class="mt-10 text-2xl font-bold text-ink-950">מה התיעוד נותן לכם, ומה לא</h3>
        <p v-for="paragraph in legalParagraphs" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <p class="mt-4 text-sm leading-7 text-ink-700" data-testid="quote-acceptance-legal-source">
          מקור:
          <a :href="legalSource.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4">{{ legalSource.publisher }}, {{ legalSource.title }}</a>
          ({{ legalSource.edition }}, נקרא ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>).
          הסעיפים מחוק החוזים ומחוק הגנת הצרכן שחלים על הצעת מחיר:
          <NuxtLink :to="`${templatePath}#quote-law`" class="font-semibold text-brand-700 underline underline-offset-4">מתי הצעת מחיר מחייבת</NuxtLink>.
          ההבדל בין סוגי החתימה:
          <NuxtLink to="/blog/approved-vs-regular-digital-signature" class="font-semibold text-brand-700 underline underline-offset-4">חתימה מאושרת או רגילה</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="qa-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות והגדרות סבב החתימות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="אישור הצעת מחיר לפי מסלול">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">אישור הצעת מחיר בכל מסלול של Formy: מחיר, שלבים בסבב, הצעות חתומות, אישורים ומה עוד נפתח</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מחיר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שלבים בסבב</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הצעות חתומות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הצעות שאושרו בלי חתימה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה עוד</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.price }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.steps }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.signed }}</td>
                <td class="p-4 align-top leading-6 text-ink-900">{{ row.approvals }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.extras }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-sm leading-7 text-ink-700">{{ planNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של סבב החתימות">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של סבב החתימות להצעת מחיר, בכל המסלולים</caption>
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

    <section id="examples" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-examples-heading" class="text-3xl font-bold text-ink-950">דוגמאות: שלושה סבבים להצעת מחיר</h2>
        <p class="mt-4 leading-8 text-ink-700">
          שלושה סידורים שאפשר להעתיק לעורך כמו שהם. כל אחד מהם נכנס בשלושת השלבים של מסלול Free.
        </p>
        <div class="mt-8 grid gap-6">
          <article v-for="example in examples" :id="`example-${example.id}`" :key="example.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ example.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">השלבים בסבב, לפי הסדר</dt>
                <dd class="text-ink-700">
                  <ol class="list-decimal space-y-1 ps-5">
                    <li v-for="step in example.steps" :key="step">{{ step }}</li>
                  </ol>
                </dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">במכסה</dt>
                <dd class="text-ink-700">{{ example.cost }}</dd>
              </div>
            </dl>
          </article>
        </div>

        <h3 class="mt-12 text-2xl font-bold text-ink-950">תבניות להצעה ולמה שבא אחריה</h3>
        <ul class="mt-6 grid gap-5 sm:grid-cols-2">
          <li v-for="template in templateLinks" :key="template.to" class="rounded-lg border border-ink-200 bg-white p-5">
            <NuxtLink :to="template.to" class="font-bold text-brand-700 underline underline-offset-4">{{ template.label }}</NuxtLink>
            <p class="mt-2 text-sm leading-6 text-ink-700">{{ template.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <CapabilityTemplates
      capability="calculated-fields"
      section-id="calculated-templates"
      heading-id="qa-calculated-templates-heading"
      eyebrow="תבניות מהגלריה"
      :title="calculatedTemplatesTitle"
      :intro="calculatedTemplatesIntro"
      :exclude="calculatedTemplatesExcluded"
    />

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-not-heading" class="text-3xl font-bold text-ink-950">מה אישור הצעת מחיר ב-Formy לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          להצעה חד-פעמית בלי חשבון:
          <NuxtLink :to="generatorPath" class="font-semibold text-brand-700 underline underline-offset-4">מחולל הצעת מחיר חינם</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-compare-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="qa-compare-heading" class="text-3xl font-bold text-ink-950">אישור הצעת מחיר ב-Morning, ב-PandaDoc ובכלים אחרים</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[64rem] text-sm">
            <caption class="sr-only">אישור הצעת מחיר בידי הלקוח: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך הלקוח מחליט</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אחרי האישור</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול, לפי הספק</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.decide }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.after }}</td>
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

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="qa-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="qa-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על אישור הצעת מחיר</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="qa-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6 text-ink-700">
        <h2 id="qa-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. המסלולים, המגבלות ושמות ההגדרות נבדקו מול הקוד של Formy, מול הגדרות המסלולים שהשירות מפרסם ומול formy.co.il, וסעיף החוק מול הנוסח שלו בנבו.
        </p>
        <ContentProvenanceNote byline class="mt-3" :last-verified="verifiedAt" :extra="provenanceExtra" />
        <p class="mt-3 text-sm leading-7">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="qa-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="qa-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="qa-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="qa-final-heading" class="text-3xl font-bold text-white">מתחילים מתבנית הצעת המחיר</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          פותחים את התבנית, משלימים את פרטי העסק ומוסיפים שלב לקוח לסבב החתימות. שלב אישור זמין בכל המסלולים ולא נספר במכסה, כולל Free.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="quote-acceptance-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_quote_acceptance_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  AFTER_ROWS,
  CALCULATED_TEMPLATES_EXCLUDED,
  CALCULATED_TEMPLATES_INTRO,
  CALCULATED_TEMPLATES_TITLE,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  CUSTOMER_VIEW,
  EXAMPLES,
  FAQ_ITEMS,
  JOURNEY,
  LEGAL_PARAGRAPHS,
  LEGAL_SOURCE,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  PAGE,
  PLAN_NOTE,
  PLAN_ROWS,
  PROVENANCE_EXTRA,
  QUICK_FACTS,
  QUOTE_ACCEPTANCE_PATH,
  QUOTE_ACCEPTANCE_MODIFIED_AT,
  QUOTE_ACCEPTANCE_PUBLISHED_AT,
  QUOTE_ACCEPTANCE_VERIFIED_AT,
  QUOTE_ACCEPTANCE_VERIFIED_LABEL,
  QUOTE_GENERATOR_PATH,
  QUOTE_TEMPLATE_PATH,
  QUOTE_TEMPLATE_SLUG,
  RELATED_LINKS,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  TEMPLATE_LINKS,
  VALIDITY_NOTE,
  WHAT_PARAGRAPHS,
} from '~/data/seo/quote-acceptance.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${QUOTE_ACCEPTANCE_PATH}` : QUOTE_ACCEPTANCE_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = QUOTE_ACCEPTANCE_VERIFIED_AT
const verifiedLabel = QUOTE_ACCEPTANCE_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const templatePath = QUOTE_TEMPLATE_PATH
const generatorPath = QUOTE_GENERATOR_PATH
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatParagraphs = WHAT_PARAGRAPHS
const journey = JOURNEY
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const customerView = CUSTOMER_VIEW
const afterRows = AFTER_ROWS
const validityNote = VALIDITY_NOTE
const legalParagraphs = LEGAL_PARAGRAPHS
const legalSource = LEGAL_SOURCE
const planRows = PLAN_ROWS
const planNote = PLAN_NOTE
const limitRows = LIMIT_ROWS
const examples = EXAMPLES
const templateLinks = TEMPLATE_LINKS
const calculatedTemplatesTitle = CALCULATED_TEMPLATES_TITLE
const calculatedTemplatesIntro = CALCULATED_TEMPLATES_INTRO
const calculatedTemplatesExcluded = CALCULATED_TEMPLATES_EXCLUDED
const notSupported = NOT_SUPPORTED
const comparisonRows = COMPARISON_ROWS
const comparisonNote = COMPARISON_NOTE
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

// The CTA opens the quote template itself, the way /features/send-for-signature
// opens its template, and keeps the page's ref through registration.
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaFor = (ref) => {
  const query = { template: QUOTE_TEMPLATE_SLUG, ref }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'יצירת טופס מתבנית הצעת המחיר' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה ופתיחת תבנית הצעת המחיר' }
  }
  return { to: { name: 'register', query }, label: 'פתיחת חשבון והתחלה מתבנית הצעת המחיר' }
}
const primaryCta = computed(() => ctaFor('features_quote_acceptance'))
const finalCta = computed(() => ctaFor('features_quote_acceptance_final'))

const seoTitle = computed(() => `${PAGE.title} | ${appName.value}`)

// The same Person node every guide's byline emits, so this page joins the
// site's graph for its author instead of describing him again.
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

// The image readers see first: the hero screenshot when there is one.
const primaryImage = computed(() => (SCREENSHOTS.round
  ? {
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.round.jpg),
        width: SCREENSHOTS.round.width,
        height: SCREENSHOTS.round.height,
        caption: SCREENSHOTS.round.caption,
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
    { name: PAGE.breadcrumb, url: QUOTE_ACCEPTANCE_PATH },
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
      datePublished: QUOTE_ACCEPTANCE_PUBLISHED_AT,
      dateModified: QUOTE_ACCEPTANCE_MODIFIED_AT,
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
      name: 'איך מגדירים אישור הצעת מחיר בחתימת הלקוח ב-Formy',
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
