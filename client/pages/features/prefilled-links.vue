<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="pl-hero-heading">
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
          <h1 id="pl-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="prefilled-links-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="prefilled-links-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="prefilled-links-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_prefilled_links_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומה כלול בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="prefilled-links-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="pl-facts-heading">
          <h2 id="pl-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure class="mx-auto mt-12 max-w-xl" data-testid="prefilled-links-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.share.jpg"
            :webp="screenshots.share.webp"
            sizes="(min-width: 616px) 576px, calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(screenshots.share.jpg)"
            :alt="screenshots.share.alt"
            :width="screenshots.share.width"
            :height="screenshots.share.height"
            class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
            loading="eager"
            decoding="async"
            fetchpriority="high"
          >
        </picture>
        <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.share.caption }}</figcaption>
      </figure>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-what-heading" class="text-3xl font-bold text-ink-950">מה זה קישור עם מילוי מראש</h2>
        <div class="mt-4 grid gap-10 lg:grid-cols-12 lg:items-start">
          <div class="lg:col-span-7">
            <p v-for="paragraph in whatParagraphs" :key="paragraph" class="mt-4 text-base leading-8 text-ink-700 first:mt-0">
              {{ paragraph }}
            </p>
          </div>
          <figure class="mx-auto w-full max-w-xs lg:col-span-5" data-testid="prefilled-links-phone-figure">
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

        <figure class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6" aria-labelledby="pl-example-caption">
          <figcaption id="pl-example-caption" class="text-base font-bold text-ink-950">
            {{ exampleLink.caption }}
            <span class="mt-1 block text-sm font-normal text-ink-600">נתונים בדויים להמחשה. זה לא צילום מסך של המוצר.</span>
          </figcaption>
          <div class="mt-6 overflow-x-auto" tabindex="0" role="region" aria-label="השדות בקישור לדוגמה">
            <table class="w-full min-w-[40rem] border-collapse text-sm">
              <caption class="sr-only">ארבעה שדות בקישור אישי לדוגמה: מה כתוב בקישור ומה הלקוחה רואה</caption>
              <thead>
                <tr class="bg-surface-sunken/60">
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">שדה</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">מזהה השדה</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">הערך בקישור</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">מצב השדה</th>
                  <th scope="col" class="border border-ink-200 px-3 py-2 text-start">מה הלקוחה רואה</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="field in exampleLink.fields" :key="field.id">
                  <th scope="row" class="border border-ink-200 px-3 py-2 text-start font-semibold">{{ field.name }}</th>
                  <td class="border border-ink-200 px-3 py-2"><code dir="ltr" class="break-all font-mono text-xs">{{ field.id }}</code></td>
                  <td class="border border-ink-200 px-3 py-2"><bdi>{{ field.value }}</bdi></td>
                  <td class="border border-ink-200 px-3 py-2">{{ field.state }}</td>
                  <td class="border border-ink-200 px-3 py-2">{{ field.sees }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-5 text-sm font-semibold text-ink-800">הקישור שנוצר:</p>
          <p class="mt-2 rounded-md bg-surface-sunken/60 p-3"><code dir="ltr" class="block break-all font-mono text-xs leading-6 text-ink-900">{{ exampleLink.url }}</code></p>
          <p class="mt-4 text-sm leading-7 text-ink-700">{{ exampleLink.note }}</p>
        </figure>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-howto-heading" class="text-3xl font-bold text-ink-950">איך יוצרים קישור עם מילוי מראש</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בלשונית השיתוף של הטופס, עם השמות שמופיעים במסך. זה זמין בכל המסלולים, כולל Free.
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
        <HelpArticleCallout to="/help/personal-prefilled-link" />
        <p class="mt-6 leading-8 text-ink-700">
          אותם פרמטרים ממלאים גם טופס שמוטמע באתר: כותבים אותם בכתובת שבקוד ההטמעה, או ממלאים שדות מהקוד של האתר עם setField של ה-SDK. איך מטמיעים ומה עוד ה-SDK עושה:
          <NuxtLink to="/features/embed-forms" class="font-semibold text-brand-700 underline underline-offset-4">הטמעת טופס באתר</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="format" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-format-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-format-heading" class="text-3xl font-bold text-ink-950">מזהה השדה, והפורמט של כל ערך בקישור</h2>
        <p class="mt-4 leading-8 text-ink-700">
          כל שדה שאפשר לענות עליו מקבל מזהה, ואותו מזהה הוא שם הפרמטר בקישור. {{ fieldIdNote }}
        </p>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <div v-for="place in fieldIdPlaces" :key="place.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ place.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ place.text }}</p>
          </div>
        </div>
        <div class="mt-10 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה כותבים בקישור לכל סוג שדה">
          <table class="w-full min-w-[44rem] text-sm">
            <caption class="sr-only">מה כותבים בקישור לכל סוג שדה ב-Formy. ID מייצג את מזהה השדה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סוג השדה, בשם שבעורך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה כותבים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דוגמה, ID הוא מזהה השדה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in formatRows" :key="row.kinds + row.example" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.kinds }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.write }}</td>
                <td class="p-4 align-top"><code dir="ltr" class="break-all font-mono text-xs text-ink-900">{{ row.example }}</code></td>
              </tr>
            </tbody>
          </table>
        </div>
        <ul class="mt-8 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in formatNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          בונים את הקישורים בקוד, מתוך CRM או מאתר? הפורמט לכל סוג שדה, סדר העדיפויות כשיש גם טיוטה שמורה, והפרמטרים שאינם שדות מפורטים ב<NuxtLink to="/developers/prefill" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד המילוי מראש למפתחים</NuxtLink> (באנגלית).
        </p>
      </div>
    </section>

    <section id="lock" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-lock-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-lock-heading" class="text-3xl font-bold text-ink-950">ערך שהלקוח רואה ולא יכול לשנות</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ lockIntro }}</p>
        <h3 class="mt-8 text-xl font-bold text-ink-950">איך נועלים שדה שמולא מראש</h3>
        <ol class="mt-4 list-decimal space-y-3 ps-6 marker:font-semibold marker:text-ink-700">
          <li v-for="step in lockSteps" :key="step" class="leading-7 text-ink-700">{{ step }}</li>
        </ol>
        <p class="mt-6 leading-8 text-ink-700">{{ lockAiNote }}</p>
        <figure class="mt-8" data-testid="prefilled-links-editor-figure">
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
        <h3 class="mt-8 text-xl font-bold text-ink-950">מה הנעילה עושה, ומה לא</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="caveat in lockCaveats" :key="caveat" class="leading-7 text-ink-700">{{ caveat }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          איך שולחים מסמך לחתימה, לנמען אחד או לרשימה (מ-Lite):
          <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4">שליחה לחתימה ושליחה מרוכזת</NuxtLink>.
          תבנית שהפרטים בה נעולים:
          <NuxtLink to="/templates/price-quote-form-template" class="font-semibold text-brand-700 underline underline-offset-4">הצעת מחיר</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="hidden" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-hidden-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-hidden-heading" class="text-3xl font-bold text-ink-950">שדה מוסתר: ערך שנשמר בלי שהממלא רואה אותו</h2>
        <p v-for="paragraph in hiddenParagraphs" :key="paragraph" class="mt-4 max-w-3xl leading-8 text-ink-700">
          {{ paragraph }}
        </p>
        <div class="mt-8 grid gap-6 md:grid-cols-2">
          <div v-for="fact in hiddenFacts" :key="fact.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ fact.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ fact.text }}</p>
          </div>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          {{ attributionNote }}
          עוד על המדידה של הטופס:
          <NuxtLink to="/features/form-analytics" class="font-semibold text-brand-700 underline underline-offset-4">אנליטיקה ופרמטרי UTM לטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="per-client" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-client-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="pl-client-heading" class="text-3xl font-bold text-ink-950">קישור אישי לכל לקוח, עם הערכים שלו</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ perClientIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הדרכים לתת לכל לקוח ערכים משלו">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">הדרכים לתת לכל לקוח ערכים משלו ב-Formy, ואיפה עוברים הערכים</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">דרך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מי מכין</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איפה עוברים הערכים</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אפשר לשנות אותם?</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in routeRows" :key="row.route" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.route }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.who }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.travel }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.change }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.plan }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 id="ai-link" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">מעוזר ה-AI: לקוח אחד או כמה, בהודעה אחת</h3>
        <figure class="mt-4 max-w-3xl rounded-lg border border-ink-200 bg-white p-4">
          <blockquote class="text-base font-semibold text-ink-900">{{ aiLinkPrompt }}</blockquote>
          <figcaption class="mt-2 text-sm text-ink-600">בקשה לדוגמה, כפי שכותבים אותה לעוזר בעורך</figcaption>
        </figure>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in aiLinkPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          מה עוד העוזר משנה בטופס, ומה הוא מכין רק לאישור שלכם, כמו סבב חתימות או פרסום:
          <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4">עוזר ה-AI בעורך הטפסים</NuxtLink>.
        </p>

        <h3 id="bulk-send" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">מרשימה: שליחה מרוכזת עם עמודה לכל שדה</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in bulkPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>

        <h3 id="api" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">ממערכת אחרת: מסמך ממולא דרך ה-API</h3>
        <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in apiPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          סבב חתימות, תזכורות ושליחה לרשימה, בפירוט:
          <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4">שליחת מסמך לחתימה</NuxtLink>.
          חיבור ל-CRM שמכין את הערכים:
          <NuxtLink to="/features/crm-integration" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טפסים ל-CRM</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="team" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-team-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-team-heading" class="text-3xl font-bold text-ink-950">קישור אישי לכל איש צוות, או ערך שנזכר במכשיר</h2>
        <p v-for="paragraph in teamParagraphs" :key="paragraph" class="mt-4 max-w-3xl leading-8 text-ink-700">
          {{ paragraph }}
        </p>
      </div>
    </section>

    <section id="uses" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-uses-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="pl-uses-heading" class="text-3xl font-bold text-ink-950">חמישה שימושים בקישור ממולא</h2>
        <div class="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <article v-for="useCase in useCases" :id="`use-${useCase.id}`" :key="useCase.id" class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ useCase.title }}</h3>
            <dl class="mt-3 space-y-3 text-sm leading-7">
              <div>
                <dt class="font-semibold text-ink-800">למי</dt>
                <dd class="text-ink-700">{{ useCase.who }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">מה קורה</dt>
                <dd class="text-ink-700">{{ useCase.what }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-800">איך מגדירים</dt>
                <dd class="text-ink-700">{{ useCase.how }}</dd>
              </div>
            </dl>
          </article>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          קוד QR לטופס, ומה כדאי לדעת לפני שמדפיסים אותו:
          <NuxtLink to="/features/qr-code-forms" class="font-semibold text-brand-700 underline underline-offset-4">טופס עם קוד QR</NuxtLink>.
        </p>
      </div>
    </section>

    <CapabilityTemplates
      capability="read-only-prefill"
      section-id="templates"
      heading-id="pl-templates-heading"
      title="תבניות עם ערך נעול או ערך שנשמר במכשיר"
      intro="בתבנית הקבלה של ועד הבית, השם בשדה ״התקבל על ידי״ נשמר במכשיר ומחכה בקבלה הבאה. בשאר התבניות ברשימה יש שדה שמגיע עם ערך ובמצב ״מושבת״: מי שממלא רואה את הערך ולא יכול לשנות אותו. ליד כל אחת מהן כתובים השדות הנעולים, בשמות שיש להם בטופס."
      :lead-items="templateLeadItems"
    />

    <section id="privacy" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-privacy-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-privacy-heading" class="text-3xl font-bold text-ink-950">פרטיות: מה רואים בקישור, ומה לא לשים בו</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ privacyIntro }}</p>
        <div class="mt-8 grid gap-8 lg:grid-cols-2">
          <div>
            <h3 class="text-xl font-bold text-ink-950">מה קורה לקישור אחרי שהוא יצא</h3>
            <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
              <li v-for="fact in privacyFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
            </ul>
          </div>
          <div>
            <h3 class="text-xl font-bold text-ink-950">מה Formy עושה בעצמה</h3>
            <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
              <li v-for="safeguard in privacySafeguards" :key="safeguard" class="leading-7 text-ink-700">{{ safeguard }}</li>
            </ul>
          </div>
        </div>
        <div class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6">
          <h3 class="text-xl font-bold text-ink-950">מה לא לשים בקישור</h3>
          <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
            <li v-for="advice in privacyAdvice" :key="advice" class="leading-7 text-ink-800">{{ advice }}</li>
          </ul>
        </div>
        <h3 class="mt-10 text-lg font-bold text-ink-950">מקורות</h3>
        <ul class="mt-4 space-y-3 text-sm leading-7 text-ink-700">
          <li v-for="source in privacySources" :key="source.url">
            <a :href="source.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4"><bdi>{{ source.publisher }}: {{ source.title }}</bdi></a>,
            נקרא ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>. {{ source.says }}
          </li>
          <li v-for="warning in vendorWarnings" :key="warning.url">
            <a :href="warning.url" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4"><bdi>{{ warning.tool }}</bdi></a>
            {{ warning.says }}
          </li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          הגדרות הפרטיות של הטופס, כמו שמירת כתובת IP (מ-Basic) ורמת הפרטיות:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
          מה כלי מדידה שחיברתם לטופס מקבלים מהכתובת, ואחרי איזה אישור:
          <NuxtLink to="/features/conversion-tracking" class="font-semibold text-brand-700 underline underline-offset-4">מעקב המרות בטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-limits-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מילוי מראש לפי מסלול">
          <table class="w-full min-w-[44rem] text-sm">
            <caption class="sr-only">מילוי מראש, מזהים אוטומטיים, שליחה מרוכזת ובקשות AI בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מילוי מראש, שדה מושבת ושדה מוסתר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מספר רץ ומזהה ייחודי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שליחה מרוכזת עם עמודות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בקשות AI בחודש</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.prefill }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.generatedIds }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.bulkSend }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.ai }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 leading-8 text-ink-700">{{ trialNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מגבלות של קישורים ממולאים">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של קישורים ממולאים, שליחה מרוכזת וזכירת ערך במכשיר</caption>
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
          כל מה שכלול בכל מסלול, כולל מכסות המסמכים החתומים:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומכסות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="not" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-not-heading" class="text-3xl font-bold text-ink-950">מה קישור ממולא לא עושה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כדי שהטופס עצמו ייסגר בתאריך או אחרי מספר תגובות, או ייפתח רק למי שמקליד סיסמה:
          <NuxtLink to="/features/form-access-controls" class="font-semibold text-brand-700 underline underline-offset-4">סיסמה, תאריך סגירה ומגבלת תגובות לטופס</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="pl-compare-heading" class="text-3xl font-bold text-ink-950">מילוי מראש ב-Google Forms, ב-Jotform ובכלים אחרים</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[64rem] text-sm">
            <caption class="sr-only">קישור ממולא, נעילת ערך, שדה מוסתר וקישור לכל שורה ברשימה: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">קישור ממולא מראש</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">ערך שהממלא לא יכול לשנות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שדה מוסתר מהקישור</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">קישור לכל שורה ברשימה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.link }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.lock }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.hidden }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.list }}</td>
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

    <section id="faq" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="pl-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="pl-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על קישורים ממולאים</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="pl-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="pl-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. המגבלות, המסלולים, שמות ההגדרות ומבנה הקישור בעמוד נלקחו מהקוד של Formy ומהגדרות המסלולים ב-formy.co.il, והמידע על כלים אחרים מהתיעוד שלהם, כפי שנקרא ב-{{ verifiedLabel }}.
        </p>
        <ContentProvenanceNote :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="pl-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="pl-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="pl-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="pl-final-heading" class="text-3xl font-bold text-white">שולחים טופס שהפרטים כבר בו</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          בונים את הטופס, מפרסמים אותו, ובלשונית השיתוף יוצרים את הקישור הממולא הראשון. זה זמין בכל המסלולים, כולל Free.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="prefilled-links-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_prefilled_links_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  AI_LINK_POINTS,
  AI_LINK_PROMPT,
  API_POINTS,
  ATTRIBUTION_NOTE,
  BULK_POINTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  EXAMPLE_LINK,
  FAQ_ITEMS,
  FIELD_ID_NOTE,
  FIELD_ID_PLACES,
  FORMAT_NOTES,
  FORMAT_ROWS,
  HIDDEN_FACTS,
  HIDDEN_PARAGRAPHS,
  LIMIT_ROWS,
  LOCK_AI_NOTE,
  LOCK_CAVEATS,
  LOCK_INTRO,
  LOCK_STEPS,
  NOT_SUPPORTED,
  PAGE,
  PER_CLIENT_INTRO,
  PLAN_ROWS,
  PREFILLED_LINKS_PATH,
  PREFILLED_LINKS_MODIFIED_AT,
  PREFILLED_LINKS_PUBLISHED_AT,
  PREFILLED_LINKS_VERIFIED_AT,
  PREFILLED_LINKS_VERIFIED_LABEL,
  PRIVACY_ADVICE,
  PRIVACY_FACTS,
  PRIVACY_INTRO,
  PRIVACY_SAFEGUARDS,
  PRIVACY_SOURCES,
  QUICK_FACTS,
  RELATED_LINKS,
  ROUTE_ROWS,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  TEAM_PARAGRAPHS,
  TEMPLATE_LEAD_ITEMS,
  TRIAL_NOTE,
  USE_CASES,
  VENDOR_WARNINGS,
  WHAT_PARAGRAPHS,
} from '~/data/seo/prefilled-links.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import CapabilityTemplates from '~/components/pages/templates/CapabilityTemplates.vue'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${PREFILLED_LINKS_PATH}` : PREFILLED_LINKS_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = PREFILLED_LINKS_VERIFIED_AT
const verifiedLabel = PREFILLED_LINKS_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatParagraphs = WHAT_PARAGRAPHS
const exampleLink = EXAMPLE_LINK
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const fieldIdPlaces = FIELD_ID_PLACES
const fieldIdNote = FIELD_ID_NOTE
const formatRows = FORMAT_ROWS
const formatNotes = FORMAT_NOTES
const lockIntro = LOCK_INTRO
const lockSteps = LOCK_STEPS
const lockAiNote = LOCK_AI_NOTE
const lockCaveats = LOCK_CAVEATS
const hiddenParagraphs = HIDDEN_PARAGRAPHS
const hiddenFacts = HIDDEN_FACTS
const attributionNote = ATTRIBUTION_NOTE
const perClientIntro = PER_CLIENT_INTRO
const routeRows = ROUTE_ROWS
const aiLinkPrompt = AI_LINK_PROMPT
const aiLinkPoints = AI_LINK_POINTS
const bulkPoints = BULK_POINTS
const apiPoints = API_POINTS
const teamParagraphs = TEAM_PARAGRAPHS
const useCases = USE_CASES
const templateLeadItems = TEMPLATE_LEAD_ITEMS
const privacyIntro = PRIVACY_INTRO
const privacyFacts = PRIVACY_FACTS
const privacySafeguards = PRIVACY_SAFEGUARDS
const privacyAdvice = PRIVACY_ADVICE
const privacySources = PRIVACY_SOURCES
const vendorWarnings = VENDOR_WARNINGS
const planRows = PLAN_ROWS
const trialNote = TRIAL_NOTE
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
const primaryCta = computed(() => ctaFor('features_prefilled_links'))
const finalCta = computed(() => ctaFor('features_prefilled_links_final'))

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
    { name: PAGE.breadcrumb, url: PREFILLED_LINKS_PATH },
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
      datePublished: PREFILLED_LINKS_PUBLISHED_AT,
      dateModified: PREFILLED_LINKS_MODIFIED_AT,
      author: authorJsonLd.value,
      // The hero screenshot readers see first.
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.share.jpg),
        width: SCREENSHOTS.share.width,
        height: SCREENSHOTS.share.height,
        caption: SCREENSHOTS.share.caption,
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
      name: 'איך יוצרים קישור עם מילוי מראש לטופס ב-Formy',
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
