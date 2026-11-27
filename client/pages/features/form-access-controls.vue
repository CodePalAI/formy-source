<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="fac-hero-heading">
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
          <h1 id="fac-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="form-access-controls-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="form-access-controls-statement">
            {{ page.statement }}
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="form-access-controls-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'pricing', state: { ref: 'features_form_access_controls_pricing' } }"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              מחירים ומה כלול בכל מסלול
            </NuxtLink>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="form-access-controls-byline">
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

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="fac-facts-heading">
          <h2 id="fac-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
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

      <figure class="mx-auto mt-12 max-w-2xl" data-testid="form-access-controls-hero-figure">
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

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-what-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="fac-what-heading" class="text-3xl font-bold text-ink-950">שלוש הגדרות, ולכל אחת תפקיד אחר</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ whatIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="ההגדרות שקובעות מי ממלא ועד מתי">
          <table class="w-full min-w-[56rem] text-sm">
            <caption class="sr-only">סיסמה, תאריך סגירה, מגבלת תגובות וסגירה ידנית ב-Formy: מה כל אחת עושה, למה היא מתאימה ומה היא לא עושה</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הגדרה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה היא עושה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מתאימה ל</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה היא לא עושה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in controlRows" :key="row.setting" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.setting }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.does }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.fits }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.not }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-howto-heading" class="text-3xl font-bold text-ink-950">איך מגדירים סיסמה, תאריך סגירה ומגבלת תגובות</h2>
        <p class="mt-4 leading-8 text-ink-700">
          השלבים בעורך הטופס, עם השמות שמופיעים במסך. כל ההגדרות האלה זמינות בכל המסלולים, כולל Free.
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
        <HelpArticleCallout to="/help/form-password-and-closing-date" />
      </div>
    </section>

    <section id="states" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-states-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="fac-states-heading" class="text-3xl font-bold text-ink-950">מה רואה מי שפותח את הקישור, בכל מצב</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ statesIntro }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה הממלא רואה בכל מצב של הטופס">
          <table class="w-full min-w-[60rem] text-sm">
            <caption class="sr-only">מצבי הטופס ב-Formy: מה מופיע למי שפותח את הקישור, אם אפשר לשלוח, ואיך יוצאים מהמצב</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מצב הטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה הממלא רואה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">אפשר לשלוח?</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">איך יוצאים מהמצב</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in stateRows" :key="row.state" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900">{{ row.state }}</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.sees }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.send }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.exit }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-10 grid items-start gap-8 sm:grid-cols-2 lg:max-w-4xl">
          <figure v-for="key in ['password', 'closed']" :key="key" class="mx-auto w-full max-w-xs" :data-testid="`form-access-controls-${key}-figure`">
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
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots[key].caption }}</figcaption>
          </figure>
        </div>
        <ul class="mt-8 max-w-4xl list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="note in stateNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
      </div>
    </section>

    <section id="password" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-password-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-password-heading" class="text-3xl font-bold text-ink-950">סיסמה לטופס: מה היא מסתירה, ומה לא</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="fact in passwordFacts" :key="fact" class="leading-7 text-ink-700">{{ fact }}</li>
        </ul>
        <div class="mt-10 rounded-lg border border-ink-200 bg-white p-5 sm:p-6">
          <h3 class="text-xl font-bold text-ink-950">מה הסיסמה לא עושה</h3>
          <ul class="mt-4 list-disc space-y-3 ps-6 marker:text-ink-400">
            <li v-for="caveat in passwordCaveats" :key="caveat" class="leading-7 text-ink-800">{{ caveat }}</li>
          </ul>
        </div>
        <h3 class="mt-10 text-xl font-bold text-ink-950">סיסמה ושאלון מוגן הם שני דברים</h3>
        <p class="mt-4 leading-8 text-ink-700">{{ presetNote }}</p>
        <p class="mt-4 leading-8 text-ink-700">
          מה בדיוק הפריסט מכבה, ושמירת כתובות IP בטפסים:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
          בוטים וספאם עוצרים בכלי אחר:
          <NuxtLink to="/features/anti-spam-captcha" class="font-semibold text-brand-700 underline underline-offset-4">הגנה מבוטים בטפסים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="deadline" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-deadline-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-deadline-heading" class="text-3xl font-bold text-ink-950">סגירה בתאריך ובשעה</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in deadlinePoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
      </div>
    </section>

    <section id="limit" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-limit-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-limit-heading" class="text-3xl font-bold text-ink-950">מגבלת מספר נרשמים: מה נספר, ומה לא</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in limitPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          כמה משתתפים בהרשמה אחת, ואיך כל אחד מגיע לשורה משלו בגיליון:
          <NuxtLink to="/features/repeatable-items" class="font-semibold text-brand-700 underline underline-offset-4">רישום קבוצתי בטופס אחד</NuxtLink>.
          המגבלה הזו היא שלכם. מכסות המסלול הן נושא אחר:
          <NuxtLink to="/features/unlimited-responses" class="font-semibold text-brand-700 underline underline-offset-4">טפסים ללא הגבלת תגובות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="once" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-once-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="fac-once-heading" class="text-3xl font-bold text-ink-950">תגובה אחת לכל אדם: מה יש ב-Formy, ומה אין</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ onceIntro }}</p>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ refillNote }}</p>
        <div class="mt-8 grid gap-6 md:grid-cols-3">
          <article v-for="option in onceOptions" :key="option.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ option.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ option.text }}</p>
            <p class="mt-3 text-sm font-semibold text-ink-800">מסלול: {{ option.plan }}</p>
          </article>
        </div>
        <p class="mt-8 leading-8 text-ink-700">
          איך שולחים קישור אישי לכל אחד ברשימה (מ-Lite), ועוקבים מי כבר ענה:
          <NuxtLink to="/features/send-for-signature" class="font-semibold text-brand-700 underline underline-offset-4">שליחה מרוכזת</NuxtLink>.
          קישור שהפרטים של הנמען כבר בתוכו:
          <NuxtLink to="/features/prefilled-links" class="font-semibold text-brand-700 underline underline-offset-4">טופס ממולא מראש</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="ai" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-ai-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-ai-heading" class="text-3xl font-bold text-ink-950">לסגור, לפתוח ולנעול את הטופס מעוזר ה-AI</h2>
        <p class="mt-4 leading-8 text-ink-700">{{ aiIntro }}</p>
        <figure class="mt-6 max-w-3xl rounded-lg border border-ink-200 bg-white p-4">
          <blockquote class="text-base font-semibold text-ink-900">{{ aiExample.prompt }}</blockquote>
          <figcaption class="mt-2 text-sm text-ink-600">בקשה לדוגמה, כפי שכותבים אותה לעוזר בעורך</figcaption>
        </figure>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="point in aiPoints" :key="point" class="leading-7 text-ink-700">{{ point }}</li>
        </ul>
        <p class="mt-6 leading-8 text-ink-700">
          מה עוד העוזר עושה בטופס, ומה מחכה לאישור שלכם מלבד פרסום וסגירה:
          <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4">עוזר ה-AI בעורך</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="uses" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-uses-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="fac-uses-heading" class="text-3xl font-bold text-ink-950">ארבעה שימושים, ואיפה כל אחד נעצר</h2>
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
          הרשמה לסדנאות ולמפגשים, מהטופס ועד רשימת הנרשמים:
          <NuxtLink to="/solutions/event-registration" class="font-semibold text-brand-700 underline underline-offset-4">מערכת רישום לאירועים</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="templates" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-templates-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="fac-templates-heading" class="text-3xl font-bold text-ink-950">תבניות שהודעת הסגירה כבר כתובה בהן</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ templatesIntro }}</p>
        <ul class="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <li v-for="item in templateItems" :key="item.slug" class="rounded-lg border border-ink-200 bg-white p-5">
            <NuxtLink :to="`/templates/${item.slug}`" class="text-lg font-bold text-brand-700 underline underline-offset-4">{{ item.label }}</NuxtLink>
            <p class="mt-2 text-sm font-semibold text-ink-800">{{ item.use }}</p>
            <p class="mt-2 text-sm leading-7 text-ink-700">
              {{ item.message === 'limit' ? 'ההודעה כשהמקומות נגמרים:' : 'ההודעה אחרי הסגירה:' }}
              <q>{{ templateMessages[item.slug] }}</q>
            </p>
          </li>
        </ul>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-limits-heading">
      <div class="mx-auto max-w-6xl">
        <h2 id="fac-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים בשירות.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="הגבלת גישה לטופס לפי מסלול">
          <table class="w-full min-w-[52rem] text-sm">
            <caption class="sr-only">סיסמה, תאריך סגירה ומגבלת תגובות, עדכון במקום תגובה כפולה, שליחה מרוכזת, שאלון מוגן ובקשות AI בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סיסמה, תאריך סגירה ומגבלת תגובות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">עדכון במקום תגובה כפולה</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">שליחה מרוכזת</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פריסט שאלון מוגן</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">בקשות AI בחודש</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.tier" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.name }}</th>
                <td class="p-4 leading-6 text-ink-700">{{ row.controls }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.updateExisting }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.bulkSend }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.protectedPreset }}</td>
                <td class="p-4 leading-6 text-ink-700">{{ row.ai }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 leading-8 text-ink-700">{{ trialNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של סיסמה, סגירה ומגבלת תגובות">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של סיסמה לטופס, תאריך סגירה, מגבלת תגובות ועוזר ה-AI ב-Formy</caption>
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

    <section id="not" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-not-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-not-heading" class="text-3xl font-bold text-ink-950">מה ההגדרות האלה לא עושות</h2>
        <ul class="mt-6 list-disc space-y-3 ps-6 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item" class="leading-7 text-ink-700">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="compare" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-compare-heading">
      <div class="mx-auto max-w-7xl">
        <h2 id="fac-compare-heading" class="text-3xl font-bold text-ink-950">סיסמה, סגירה ומגבלת תגובות ב-Google Forms, ב-Jotform ובכלים אחרים</h2>
        <p class="mt-4 max-w-3xl leading-8 text-ink-700">{{ comparisonNote }}</p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="השוואה בין כלים">
          <table class="w-full min-w-[72rem] text-sm">
            <caption class="sr-only">סיסמה לטופס, סגירה בתאריך, פתיחה מתוזמנת, מגבלת תגובות ותגובה אחת לאדם: Formy מול כלים אחרים, לפי התיעוד שלהם</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">כלי</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סיסמה לטופס</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">סגירה בתאריך</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">פתיחה מתוזמנת</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מגבלת תגובות</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">תגובה אחת לאדם</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מקור, נקרא ב-<time :datetime="comparisonReadAt">{{ verifiedLabel }}</time></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in comparisonRows" :key="row.tool" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold text-ink-900"><bdi>{{ row.tool }}</bdi></th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.password }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.closing }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.opening }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.limit }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.once }}</td>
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

    <section id="faq" class="scroll-mt-24 border-t border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="fac-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="fac-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על סיסמה, סגירה ומגבלת תגובות</h2>
        <div class="mt-8 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="fac-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="fac-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. שמות ההגדרות, ההודעות שהממלאים רואים, המגבלות והמסלולים בעמוד נלקחו מהקוד של Formy ומהגדרות המסלולים ב-formy.co.il, והמידע על כלים אחרים מהתיעוד שלהם, כפי שנקרא ב-{{ verifiedLabel }}.
        </p>
        <ContentProvenanceNote :last-verified="verifiedAt" class="mt-3 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="fac-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="fac-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="fac-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="fac-final-heading" class="text-3xl font-bold text-white">טופס שנפתח למי שצריך, ונסגר בזמן</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          בונים את הטופס, ובלשונית ״אבטחה וגישה״ שבהגדרות קובעים סיסמה, תאריך סגירה או מספר תגובות מרבי. זה זמין בכל המסלולים, כולל Free.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="finalCta.to" data-testid="form-access-controls-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_form_access_controls_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  AI_EXAMPLE,
  AI_INTRO,
  AI_POINTS,
  COMPARISON_NOTE,
  COMPARISON_READ_AT,
  COMPARISON_ROWS,
  CONTROL_ROWS,
  DEADLINE_POINTS,
  FAQ_ITEMS,
  FORM_ACCESS_CONTROLS_PATH,
  FORM_ACCESS_CONTROLS_MODIFIED_AT,
  FORM_ACCESS_CONTROLS_PUBLISHED_AT,
  FORM_ACCESS_CONTROLS_VERIFIED_AT,
  FORM_ACCESS_CONTROLS_VERIFIED_LABEL,
  LIMIT_POINTS,
  LIMIT_ROWS,
  NOT_SUPPORTED,
  ONCE_INTRO,
  ONCE_OPTIONS,
  PAGE,
  PASSWORD_CAVEATS,
  PASSWORD_FACTS,
  PLAN_ROWS,
  PRESET_NOTE,
  QUICK_FACTS,
  REFILL_NOTE,
  RELATED_LINKS,
  SCREENSHOTS,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  STATE_NOTES,
  STATE_ROWS,
  STATES_INTRO,
  TEMPLATE_ITEMS,
  TEMPLATE_MESSAGES,
  TEMPLATES_INTRO,
  TRIAL_NOTE,
  USE_CASES,
  WHAT_INTRO,
} from '~/data/seo/form-access-controls.js'
import HelpArticleCallout from '~/components/pages/help/HelpArticleCallout.vue'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${FORM_ACCESS_CONTROLS_PATH}` : FORM_ACCESS_CONTROLS_PATH))
const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = FORM_ACCESS_CONTROLS_VERIFIED_AT
const verifiedLabel = FORM_ACCESS_CONTROLS_VERIFIED_LABEL
const comparisonReadAt = COMPARISON_READ_AT
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const whatIntro = WHAT_INTRO
const controlRows = CONTROL_ROWS
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const statesIntro = STATES_INTRO
const stateRows = STATE_ROWS
const stateNotes = STATE_NOTES
const passwordFacts = PASSWORD_FACTS
const passwordCaveats = PASSWORD_CAVEATS
const presetNote = PRESET_NOTE
const deadlinePoints = DEADLINE_POINTS
const limitPoints = LIMIT_POINTS
const onceIntro = ONCE_INTRO
const refillNote = REFILL_NOTE
const onceOptions = ONCE_OPTIONS
const aiIntro = AI_INTRO
const aiExample = AI_EXAMPLE
const aiPoints = AI_POINTS
const useCases = USE_CASES
const templatesIntro = TEMPLATES_INTRO
const templateItems = TEMPLATE_ITEMS
const templateMessages = TEMPLATE_MESSAGES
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
const primaryCta = computed(() => ctaFor('features_form_access_controls'))
const finalCta = computed(() => ctaFor('features_form_access_controls_final'))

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
    { name: PAGE.breadcrumb, url: FORM_ACCESS_CONTROLS_PATH },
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
      datePublished: FORM_ACCESS_CONTROLS_PUBLISHED_AT,
      dateModified: FORM_ACCESS_CONTROLS_MODIFIED_AT,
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
      name: 'איך מגדירים סיסמה, תאריך סגירה ומגבלת תגובות לטופס ב-Formy',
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
