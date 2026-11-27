<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="aa-hero-heading">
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
          <h1 id="aa-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ page.heading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700" data-testid="ai-assistants-answer">
            {{ page.answer }}
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-800" data-testid="ai-assistants-statement">
            {{ page.statement }}
            לבניית טופס שלם מתיאור בעברית יש
            <NuxtLink to="/features/ai-form-builder" class="font-semibold text-brand-700 underline underline-offset-4">בנאי טפסים מבוסס AI בתוך Formy</NuxtLink>,
            ולשינוי טופס שכבר פורסם יש
            <NuxtLink to="/features/ai-form-assistant" class="font-semibold text-brand-700 underline underline-offset-4">עוזר AI בעורך הטפסים</NuxtLink>.
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="ai-assistants-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <a
              href="#assistants"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              השלבים בכל עוזר
            </a>
          </div>
          <p class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm leading-7 text-ink-600" data-testid="ai-assistants-byline">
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
            <span>עודכן לאחרונה: <time :datetime="updatedAt">{{ updatedLabel }}</time></span>
          </p>
        </div>

        <aside class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="aa-facts-heading">
          <h2 id="aa-facts-heading" class="text-xl font-bold text-ink-950">בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-200">
            <div v-for="fact in quickFacts" :key="fact.term" class="grid gap-1 py-3 sm:grid-cols-3 sm:gap-4">
              <dt class="text-sm font-semibold text-ink-700">{{ fact.term }}</dt>
              <dd class="text-sm leading-6 text-ink-900 sm:col-span-2">
                <bdi v-if="fact.ltr" dir="ltr" class="font-mono">{{ fact.detail }}</bdi>
                <template v-else>{{ fact.detail }}</template>
              </dd>
            </div>
          </dl>
          <p class="mt-4 text-xs leading-6 text-ink-600">
            נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי מה ששרת ה-MCP של Formy מציג בייצור ולפי הקוד שלו.
          </p>
        </aside>
      </div>

      <figure class="mx-auto mt-12 max-w-3xl" data-testid="ai-assistants-hero-figure">
        <picture>
          <CaptureSources
            :jpg="screenshots.guide.jpg"
            :webp="screenshots.guide.webp"
            sizes="(min-width: 816px) 768px, calc(100vw - 2.5rem)"
          />
          <img
            :src="publicAssetUrl(screenshots.guide.jpg)"
            :alt="screenshots.guide.alt"
            :width="screenshots.guide.width"
            :height="screenshots.guide.height"
            class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
            loading="eager"
            decoding="async"
            fetchpriority="high"
          >
        </picture>
        <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.guide.caption }}</figcaption>
      </figure>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="what" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-what-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-what-heading" class="text-3xl font-bold text-ink-950">מה עוזר AI יכול לעשות עם הטפסים שלכם</h2>
        <p class="mt-4 leading-8 text-ink-700">
          אלה הבקשות ששרת ה-MCP של Formy עונה עליהן נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>.
          לצד כל בקשה מופיעה הבחירה בחלון האישור של Formy שמאפשרת אותה, וההרשאות שהיא כוללת. בלי ההרשאה, העוזר פשוט לא מקבל את המידע ולא יכול לבצע את הפעולה.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="מה העוזר יכול לבקש מ-Formy">
          <table class="w-full min-w-[44rem] text-sm">
            <caption class="sr-only">בקשות לדוגמה, מה העוזר מקבל מ-Formy, וההרשאות שצריך</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה מבקשים מהעוזר</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מה העוזר מקבל מ-Formy</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">הבחירה בחלון האישור</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in capabilityRows" :key="row.ask" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start align-top font-semibold leading-6 text-ink-900">״{{ row.ask }}״</th>
                <td class="p-4 align-top leading-6 text-ink-700">{{ row.gets }}</td>
                <td class="p-4 align-top leading-6 text-ink-700">
                  <p class="font-semibold text-ink-900">
                    <template v-if="row.choice === 'advanced'">ב</template>״{{ consentChoices[row.choice] }}״:
                  </p>
                  <ul class="mt-1 space-y-1">
                    <li v-for="grant in row.grants" :key="grant">״{{ grant }}״</li>
                  </ul>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          העוזר יוצר ועורך רק טיוטות, ורק אם נתתם לו את ההרשאה לכך. טופס שכבר פורסם הוא לא עורך, ופרסום או החזרה לטיוטה מחכים לאישור שלכם ב-Formy. הרשימה המלאה של מה שהוא לא עושה נמצאת
          <a href="#not-supported" class="font-semibold text-brand-700 underline underline-offset-4">בהמשך העמוד</a>.
        </p>
      </div>
    </section>

    <section id="mcp" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-mcp-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-mcp-heading" class="text-3xl font-bold text-ink-950">מה זה MCP, בשתי פסקאות</h2>
        <p v-for="paragraph in mcpDefinition" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-howto-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-howto-heading" class="text-3xl font-bold text-ink-950">איך מחברים עוזר AI ל-Formy</h2>
        <p class="mt-4 leading-8 text-ink-700">
          חמישה שלבים, בערך שלוש דקות. השמות במרכאות הם הכיתובים שמופיעים במסך של Formy.
        </p>
        <ol class="mt-8 space-y-6">
          <li v-for="(step, index) in setupSteps" :id="`howto-step-${index + 1}`" :key="step.name" class="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-4 scroll-mt-24">
            <span class="flex size-10 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700" aria-hidden="true">{{ index + 1 }}</span>
            <div class="min-w-0">
              <h3 class="text-lg font-bold text-ink-950">{{ step.name }}</h3>
              <p class="mt-2 leading-8 text-ink-700">
                <template v-for="(part, p) in step.parts" :key="p">
                  <template v-if="typeof part === 'string'">{{ part }}</template>
                  <span v-else-if="part.formy" class="font-semibold text-ink-900">״{{ part.formy }}״</span>
                  <bdi v-else-if="part.ui" dir="ltr" lang="en" class="font-semibold text-ink-900">{{ part.ui }}</bdi>
                  <code v-else dir="ltr" class="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ part.code }}</code>
                </template>
              </p>
            </div>
          </li>
        </ol>
        <ul class="mt-8 space-y-3 rounded-lg border border-ink-200 bg-white p-5">
          <li v-for="note in setupNotes" :key="note" class="leading-7 text-ink-700">{{ note }}</li>
        </ul>
        <div class="mt-10 grid items-start gap-8 md:grid-cols-2">
          <figure class="w-full" data-testid="ai-assistants-consent-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.consent.jpg"
                :webp="screenshots.consent.webp"
                sizes="(min-width: 1104px) 496px, (min-width: 768px) calc(50vw - 40px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.consent.jpg)"
                :alt="screenshots.consent.alt"
                :width="screenshots.consent.width"
                :height="screenshots.consent.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.consent.caption }}</figcaption>
          </figure>
          <figure class="w-full" data-testid="ai-assistants-scope-figure">
            <picture>
              <CaptureSources
                :jpg="screenshots.scope.jpg"
                :webp="screenshots.scope.webp"
                sizes="(min-width: 1104px) 496px, (min-width: 768px) calc(50vw - 40px), calc(100vw - 2.5rem)"
              />
              <img
                :src="publicAssetUrl(screenshots.scope.jpg)"
                :alt="screenshots.scope.alt"
                :width="screenshots.scope.width"
                :height="screenshots.scope.height"
                class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.scope.caption }}</figcaption>
          </figure>
        </div>
        <HelpArticleCallout to="/help/connect-chatgpt-or-claude" />
      </div>
    </section>

    <section id="assistants" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-assistants-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-assistants-heading" class="text-3xl font-bold text-ink-950">השלבים בכל עוזר: Claude,‏ ChatGPT,‏ Cursor,‏ VS Code ו-Claude Code</h2>
        <p class="mt-4 leading-8 text-ink-700">
          כאן מופיע מה לוחצים בתוך העוזר עצמו, לפי התיעוד של כל יצרן כפי שנקרא ב-<time :datetime="vendorSourcesReadAt">{{ vendorSourcesReadLabel }}</time>.
          המסכים של העוזרים משתנים לעיתים קרובות, ולכן לכל עוזר מצורף קישור לתיעוד המקורי. הכיתובים באנגלית הם השמות שמופיעים בעוזר.
        </p>
        <div class="mt-8 space-y-8">
          <article
            v-for="guide in assistantGuides"
            :id="`assistant-${guide.vendor}`"
            :key="guide.vendor"
            class="scroll-mt-24 rounded-lg border border-ink-200 bg-white p-5 sm:p-7"
            :aria-labelledby="`aa-assistant-${guide.vendor}`"
          >
            <h3 :id="`aa-assistant-${guide.vendor}`" class="text-2xl font-bold text-ink-950">חיבור Formy ל-<bdi>{{ guide.name }}</bdi></h3>
            <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt class="font-semibold text-ink-700">איפה</dt>
                <dd class="mt-1 leading-6 text-ink-800">{{ guide.where }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-700">מה צריך</dt>
                <dd class="mt-1 leading-6 text-ink-800">{{ guide.requirement }}</dd>
              </div>
            </dl>
            <ol class="mt-6 list-decimal space-y-3 ps-6 leading-7 text-ink-800 marker:font-semibold marker:text-brand-700">
              <li v-for="(step, index) in guide.steps" :key="index">
                <template v-for="(part, p) in step" :key="p">
                  <template v-if="typeof part === 'string'">{{ part }}</template>
                  <span v-else-if="part.formy" class="font-semibold text-ink-950">״{{ part.formy }}״</span>
                  <bdi v-else-if="part.ui" dir="ltr" lang="en" class="font-semibold text-ink-950">{{ part.ui }}</bdi>
                  <code v-else dir="ltr" class="break-all rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ part.code }}</code>
                </template>
              </li>
            </ol>
            <p v-if="guide.note" class="mt-5 text-sm leading-7 text-ink-700">
              <template v-for="(part, p) in guide.note" :key="p">
                <template v-if="typeof part === 'string'">{{ part }}</template>
                <bdi v-else-if="part.ui" dir="ltr" lang="en" class="font-semibold text-ink-900">{{ part.ui }}</bdi>
                <code v-else-if="part.code" dir="ltr" class="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ part.code }}</code>
              </template>
            </p>
            <figure v-if="guide.fallback" class="mt-5">
              <figcaption class="text-sm leading-7 text-ink-700">
                <template v-for="(part, p) in guide.fallback.intro" :key="p">
                  <template v-if="typeof part === 'string'">{{ part }}</template>
                  <code v-else dir="ltr" class="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ part.code }}</code>
                </template>
              </figcaption>
              <pre dir="ltr" class="mt-2 overflow-x-auto rounded-lg bg-ink-950 p-4 text-start text-sm leading-6 text-white"><code>{{ guide.fallback.code }}</code></pre>
            </figure>
            <figure v-if="guide.screenshot" class="mx-auto mt-6 max-w-2xl" :data-testid="`ai-assistants-${guide.vendor}-figure`">
              <picture>
                <CaptureSources
                  :jpg="screenshots[guide.screenshot].jpg"
                  :webp="screenshots[guide.screenshot].webp"
                  sizes="(min-width: 778px) 672px, calc(100vw - 82px)"
                />
                <img
                  :src="publicAssetUrl(screenshots[guide.screenshot].jpg)"
                  :alt="screenshots[guide.screenshot].alt"
                  :width="screenshots[guide.screenshot].width"
                  :height="screenshots[guide.screenshot].height"
                  class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
                  loading="lazy"
                  decoding="async"
                >
              </picture>
              <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots[guide.screenshot].caption }}</figcaption>
            </figure>
            <p class="mt-5 text-sm leading-6 text-ink-600">
              המקור:
              <a :href="vendorSources[guide.source].url" target="_blank" rel="noopener" class="font-semibold text-brand-700 underline underline-offset-4" dir="ltr" lang="en">{{ vendorSources[guide.source].label }}<span class="sr-only" dir="rtl" lang="he"> (נפתח בכרטיסייה חדשה)</span></a>
              (נקרא ב-{{ vendorSourcesReadLabel }}).
            </p>
          </article>
        </div>
      </div>
    </section>

    <section id="access" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-access-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-access-heading" class="text-3xl font-bold text-ink-950">מה העוזר רשאי לקרוא ולשנות, ואיך מצמצמים או מנתקים</h2>
        <dl class="mt-8 space-y-6">
          <div v-for="point in accessPoints" :key="point.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <dt class="text-lg font-bold text-ink-950">{{ point.title }}</dt>
            <dd class="mt-2 leading-8 text-ink-700">{{ point.text }}</dd>
          </div>
        </dl>
        <figure class="mx-auto mt-10 max-w-3xl" data-testid="ai-assistants-connection-figure">
          <picture>
            <CaptureSources
              :jpg="screenshots.connection.jpg"
              :webp="screenshots.connection.webp"
              sizes="(min-width: 816px) 768px, calc(100vw - 2.5rem)"
            />
            <img
              :src="publicAssetUrl(screenshots.connection.jpg)"
              :alt="screenshots.connection.alt"
              :width="screenshots.connection.width"
              :height="screenshots.connection.height"
              class="h-auto w-full rounded-lg border border-ink-200 shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ screenshots.connection.caption }}</figcaption>
        </figure>
        <p class="mt-6 leading-8 text-ink-700">
          את כל החיבורים רואים ומנהלים בדף
          <NuxtLink :to="settingsPath" class="font-semibold text-brand-700 underline underline-offset-4">חיבורי ה-AI בחשבון Formy</NuxtLink>
          (צריך להיות מחוברים).
        </p>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-limits-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-limits-heading" class="text-3xl font-bold text-ink-950">מגבלות ומסלולים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>, לפי הגדרות המסלולים ושרת ה-MCP של Formy.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="חיבורי AI לפי מסלול">
          <table class="w-full min-w-[24rem] text-sm">
            <caption class="sr-only">חיבור עוזרי AI בכל מסלול של Formy</caption>
            <thead>
              <tr class="border-b border-ink-200 bg-surface-sunken/60">
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">מסלול ב-Formy</th>
                <th scope="col" class="p-4 text-start font-semibold text-ink-800">חיבור עוזרי AI</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in planRows" :key="row.plan" class="border-b border-ink-100 last:border-0">
                <th scope="row" class="p-4 text-start font-semibold text-ink-900">{{ row.plan }}</th>
                <td class="p-4 font-semibold text-ink-900">{{ row.available }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 leading-8 text-ink-700">
          {{ planNote }}
          כל מה שכלול בכל מסלול:
          <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4">מחירים ומסלולים</NuxtLink>.
        </p>
        <div class="mt-8 overflow-x-auto rounded-lg border border-ink-200 bg-white" tabindex="0" role="region" aria-label="המגבלות של חיבורי AI">
          <table class="w-full min-w-[32rem] text-sm">
            <caption class="sr-only">המגבלות של חיבור עוזר AI ל-Formy</caption>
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

        <h3 id="not-supported" class="mt-12 scroll-mt-24 text-2xl font-bold text-ink-950">מה החיבור לא עושה</h3>
        <ul class="mt-5 list-disc space-y-3 ps-6 leading-8 text-ink-700 marker:text-ink-400">
          <li v-for="item in notSupported" :key="item">{{ item }}</li>
        </ul>
      </div>
    </section>

    <section id="examples" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-examples-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-examples-heading" class="text-3xl font-bold text-ink-950">שלוש דוגמאות, עם הגישה הצרה ביותר שמספיקה</h2>
        <div class="mt-8 grid gap-6 md:grid-cols-3">
          <article v-for="example in examples" :key="example.title" class="rounded-lg border border-ink-200 bg-white p-5">
            <h3 class="text-lg font-bold text-ink-950">{{ example.title }}</h3>
            <p class="mt-3 leading-7 text-ink-800">״{{ example.ask }}״</p>
            <p class="mt-3 text-sm leading-7 text-ink-700"><span class="font-semibold text-ink-900">מה לאשר: </span>{{ example.grant }}</p>
          </article>
        </div>
        <p class="mt-6 text-sm leading-7 text-ink-600">{{ examplesNote }}</p>
      </div>
    </section>

    <section id="data" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-data-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-data-heading" class="text-3xl font-bold text-ink-950">מה קורה למידע שהעוזר קורא</h2>
        <p v-for="paragraph in dataPoints" :key="paragraph" class="mt-4 leading-8 text-ink-700">{{ paragraph }}</p>
        <p class="mt-4 leading-8 text-ink-700">
          על הכלים של Formy לצמצום ולהגנה על מידע אישי בטפסים:
          <NuxtLink to="/features/privacy-compliance" class="font-semibold text-brand-700 underline underline-offset-4">פרטיות בטפסים</NuxtLink>.
        </p>
        <h3 class="mt-10 text-2xl font-bold text-ink-950">עוזר AI או אוטומציה?</h3>
        <p class="mt-4 leading-8 text-ink-700">
          {{ comparisonNote }}
          המדריך:
          <NuxtLink to="/integrations/how-to-connect-your-form-with-make" class="font-semibold text-brand-700 underline underline-offset-4">חיבור טופס ל-Make</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="developers" class="scroll-mt-24 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-dev-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-dev-heading" class="text-2xl font-bold text-ink-950">לאנשי IT ולמפתחים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          מה שאפשר לבדוק בעצמכם לפני שמחברים, נכון ל-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>:
        </p>
        <ul class="mt-4 list-disc space-y-3 ps-6 leading-8 text-ink-700 marker:text-ink-400">
          <li>
            השרת מקבל בקשות POST בכתובת <code dir="ltr" class="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ serverUrl }}</code>.
            בקשה בלי אסימון מקבלת תשובה 401 עם כותרת <code dir="ltr" class="rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">WWW-Authenticate</code> שמפנה למסמך המשאב המוגן.
          </li>
          <li>
            מסמך המשאב המוגן:
            <code dir="ltr" class="break-all rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ discovery.protectedResource }}</code>.
            מסמך שרת ההרשאות:
            <code dir="ltr" class="break-all rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-900">{{ discovery.authorizationServer }}</code>.
          </li>
          <li>
            ההתחברות היא OAuth עם PKCE ‏(S256). Formy מזהה את Claude,‏ Claude Code ו-ChatGPT לפי מסמכי הזיהוי שהיצרנים מפרסמים, ומאפשרת רישום אוטומטי רק לכתובות החזרה הידועות של העוזרים שבעמוד הזה.
          </li>
          <li>אסימון גישה תקף 5 דקות, והעוזר מחדש אותו בעצמו בגבולות ההסכמה.</li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          כל הפרטים הטכניים, כולל ההרשאות (scopes), הכלים שזמינים היום, תוקף האסימונים, המגבלות והשגיאות, נמצאים ב<NuxtLink to="/developers/mcp" class="font-semibold text-brand-700 underline underline-offset-4">תיעוד שרת ה-MCP למפתחים</NuxtLink> (באנגלית).
        </p>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="aa-faq-heading">
      <div class="mx-auto max-w-4xl">
        <h2 id="aa-faq-heading" class="text-3xl font-bold text-ink-950">שאלות נפוצות על חיבור ChatGPT ו-Claude ל-Formy</h2>
        <div class="mt-6 divide-y divide-ink-200">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <h3 class="text-lg font-bold text-ink-950">{{ item.question }}</h3>
            <p class="mt-2 leading-8 text-ink-700">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="aa-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="aa-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. מה שהשרת מציג, ההרשאות, המגבלות ושמות המסכים בעמוד נבדקו מול הקוד של Formy ומול השרת שרץ ב-formy.co.il ב-{{ verifiedLabel }}, והשלבים בתוך כל עוזר נלקחו מהתיעוד של היצרן ב-{{ vendorSourcesReadLabel }}. צילומי המסך צולמו ב-{{ screenshotsLabel }} בהתקנה מקומית של Formy, עם נתונים בדויים ויישום הדגמה, בלי חשבון Claude או ChatGPT. כלי AI עזרו בטיוטה ובמחקר, ו{{ author.name }} ערך ואישר את העמוד.
        </p>
        <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          איך אנחנו כותבים ובודקים תוכן:
          <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline">מדיניות התוכן</NuxtLink>.
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="aa-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="aa-related-heading" class="text-2xl font-bold text-ink-950">להמשך</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
            <p class="text-sm leading-6 text-ink-600">{{ related.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="aa-final-heading">
      <div class="mx-auto max-w-4xl text-center">
        <h2 id="aa-final-heading" class="text-3xl font-bold text-white">שואלים את העוזר שלכם על הטפסים</h2>
        <p class="mx-auto mt-4 max-w-2xl leading-8 text-ink-200">
          בכל מסלול של Formy, גם בחינמי. בוחרים טופס אחד ושדות מעטים, ומרחיבים רק אם צריך.
        </p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink :to="finalCta.to" data-testid="ai-assistants-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ finalCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing', state: { ref: 'features_ai_assistants_final' } }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומסלולים
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import {
  ACCESS_POINTS,
  AI_ASSISTANTS_PATH,
  AI_ASSISTANTS_PUBLISHED_AT,
  AI_ASSISTANTS_UPDATED_AT,
  AI_ASSISTANTS_UPDATED_LABEL,
  AI_ASSISTANTS_VERIFIED_AT,
  AI_ASSISTANTS_VERIFIED_LABEL,
  ASSISTANT_GUIDES,
  CAPABILITY_ROWS,
  COMPARISON_NOTE,
  CONSENT_CHOICES,
  DATA_POINTS,
  EXAMPLES,
  EXAMPLES_NOTE,
  FAQ_ITEMS,
  LIMIT_ROWS,
  MCP_DEFINITION,
  MCP_DISCOVERY,
  MCP_SERVER_URL,
  MCP_SETTINGS_PATH,
  NOT_SUPPORTED,
  PAGE,
  PLAN_NOTE,
  PLAN_ROWS,
  QUICK_FACTS,
  RELATED_LINKS,
  SCREENSHOTS,
  SCREENSHOTS_CAPTURED_LABEL,
  SECTION_NAV,
  SETUP_NOTES,
  SETUP_STEPS,
  VENDOR_SOURCES,
  VENDOR_SOURCES_READ_AT,
  VENDOR_SOURCES_READ_LABEL,
  partsToText,
} from '~/data/seo/ai-assistants.js'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${AI_ASSISTANTS_PATH}` : AI_ASSISTANTS_PATH))

const publicAssetUrl = usePublicAssetUrl()

// The byline's person is the site's one author record (data/authors.js). The
// author page is linked, here and in the Person node, only while it is live.
const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null

const page = PAGE
const verifiedAt = AI_ASSISTANTS_VERIFIED_AT
const verifiedLabel = AI_ASSISTANTS_VERIFIED_LABEL
const updatedAt = AI_ASSISTANTS_UPDATED_AT
const updatedLabel = AI_ASSISTANTS_UPDATED_LABEL
const screenshots = SCREENSHOTS
const screenshotsLabel = SCREENSHOTS_CAPTURED_LABEL
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const quickFacts = QUICK_FACTS
const sectionNav = SECTION_NAV
const capabilityRows = CAPABILITY_ROWS
const consentChoices = CONSENT_CHOICES
const mcpDefinition = MCP_DEFINITION
const setupSteps = SETUP_STEPS
const setupNotes = SETUP_NOTES
const assistantGuides = ASSISTANT_GUIDES
const vendorSources = VENDOR_SOURCES
const vendorSourcesReadAt = VENDOR_SOURCES_READ_AT
const vendorSourcesReadLabel = VENDOR_SOURCES_READ_LABEL
const accessPoints = ACCESS_POINTS
const planRows = PLAN_ROWS
const planNote = PLAN_NOTE
const limitRows = LIMIT_ROWS
const notSupported = NOT_SUPPORTED
const examples = EXAMPLES
const examplesNote = EXAMPLES_NOTE
const dataPoints = DATA_POINTS
const comparisonNote = COMPARISON_NOTE
const faqItems = FAQ_ITEMS
const relatedLinks = RELATED_LINKS
const serverUrl = MCP_SERVER_URL
const discovery = MCP_DISCOVERY
const settingsPath = MCP_SETTINGS_PATH

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
// Signed in, the next step is the connections page itself; otherwise an
// account comes first.
const ctaFor = (ref) => {
  if (shouldGoDashboard.value) {
    return { to: MCP_SETTINGS_PATH, label: 'לדף חיבורי ה-AI שלכם' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref } }, label: 'כניסה לחשבון' }
  }
  return { to: { name: 'register', query: { ref } }, label: 'פתיחת חשבון בחינם' }
}
const primaryCta = computed(() => ctaFor('features_ai_assistants'))
const finalCta = computed(() => ctaFor('features_ai_assistants_final'))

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
    { name: PAGE.breadcrumb, url: AI_ASSISTANTS_PATH },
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
      datePublished: AI_ASSISTANTS_PUBLISHED_AT,
      dateModified: AI_ASSISTANTS_UPDATED_AT,
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: absoluteAsset(SCREENSHOTS.guide.jpg),
        width: SCREENSHOTS.guide.width,
        height: SCREENSHOTS.guide.height,
        caption: SCREENSHOTS.guide.caption,
      },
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
      name: 'איך מחברים עוזר AI ל-Formy',
      inLanguage: 'he-IL',
      step: SETUP_STEPS.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: partsToText(step.parts),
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
