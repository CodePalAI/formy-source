<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-hero-heading"
    >
      <div class="pointer-events-none absolute inset-x-0 -top-24 h-64 bg-brand-gradient opacity-[0.06] blur-3xl" aria-hidden="true" />
      <div class="relative mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'templates' }" class="hover:text-brand-700">תבניות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">מאגר טפסים ממשלתיים</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            מאגר טפסים ממשלתיים · רשות המסים והביטוח הלאומי
          </p>
          <h1
            id="gov-hero-heading"
            class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            מאגר טפסים ממשלתיים נפוצים: מה כל טופס, מי מגיש וקישור למקור הרשמי
          </h1>
          <p class="mt-6 max-w-2xl text-pretty text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            ריכזנו {{ governmentForms.length }} טפסים נפוצים של רשות המסים והביטוח הלאומי, מ<NuxtLink to="/templates/form-101" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">טופס 101</NuxtLink> שכל עובד ממלא ועד דוח 126 של המעסיק ותביעה לדמי אבטלה. לכל טופס כתבנו למה הוא משמש, מי מגיש ומתי, וקישור לעמוד שלו באתר הרשמי. בכל כרטיס מופיע התאריך שבו בדקנו אותו מול המקור, ולטופס שיש לו מהדורה מודפסת גם גרסת הטופס שקראנו. אם יש פער בין הכרטיס לבין המקור הרשמי, המקור הרשמי קובע.
          </p>
          <!-- TLDR answer-first block (GEO/AI Overviews lift these first lines) -->
          <div
            id="tldr"
            class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
            aria-label="תקציר מהיר"
          >
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">תקציר מהיר</p>
            <p class="mt-2">
              <strong class="font-semibold text-ink-900">מאגר טפסים ממשלתיים בישראל</strong> כולל את הטפסים הנפוצים של רשות המסים (101, 106, 116, 119, 135, 1345, 1346, 5329, 2542, 2279א לרישום מייצג, 161, 126 ו-1301) ושל הביטוח הלאומי (250, 501, 102, קובץ 100, 1514 ותביעה לדמי אבטלה). הם נדרשים בקליטת עובד, בתיאום מס ובהחזר מס, בפרישה מעבודה, בדיווחי המעסיק ובתביעות מהביטוח הלאומי. בכל אחד מ-{{ governmentForms.length }} הכרטיסים כתוב למה הטופס משמש, מי מגיש ומתי, ויש קישור למקור הרשמי עם גרסת הטופס ותאריך הבדיקה. לחלק מהטפסים יש מדריך או עמוד משלים ב-{{ appName }}, ואת הטופס הרשמי עצמו מגישים בדרך שהרשות קבעה.
            </p>
          </div>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="primaryCta.to"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ primaryCta.label }}
              <span class="iconify i-lucide:arrow-left h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <a
              href="#forms"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70"
            >
              לרשימת הטפסים
            </a>
          </div>
          <ul class="mt-8 flex flex-wrap gap-2" aria-label="הוכחות אמינות">
            <li
              v-for="proof in heroProof"
              :key="proof"
              class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
            >
              {{ proof }}
            </li>
          </ul>
          <p class="mt-6 max-w-2xl text-xs leading-5 text-ink-500">
            <strong class="font-semibold text-ink-600">חשוב לדעת:</strong>
            Formy אינה שירות ממשלתי ואינה תחליף לרשות המסים או לביטוח הלאומי, אינה קשורה לגופים האלה ואינה מאושרת על ידם. המידע באתר הוא כללי בלבד, ולכל טופס ממשלתי מצורף קישור למקור הרשמי לבדיקה לפני הגשה (לטפסי הביטוח הלאומי: <a href="https://www.btl.gov.il/" target="_blank" rel="noopener nofollow" class="underline underline-offset-2 hover:text-brand-700">btl.gov.il</a>). טופס 135 ב-Formy הוא שאלון הכנה בלבד; בחירת הטופס הרשמי לשנת המס והגשת הבקשה נעשות בנפרד אצל רשות המסים.
          </p>
        </div>
        <div class="lg:col-span-5">
          <PageImageFigure
            v-if="heroFigure"
            :figure="heroFigure"
            frame="hero"
            eager
          />
          <figure v-else class="overflow-hidden rounded-lg border border-ink-100 bg-white shadow-pop">
            <!-- object-cover crops the 1554×978 capture to the 4:3 frame, so it shows about 1.19 times the column's width. -->
            <picture>
              <CaptureSources
                :jpg="heroImage"
                sizes="(min-width: 1360px) 597px, (min-width: 1024px) calc(50vw - 78px), calc(120vw - 47px)"
              />
              <img
                :src="publicAssetUrl(heroImage)"
                :alt="heroImageAlt"
                width="1554"
                height="978"
                class="aspect-[4/3] w-full object-cover"
                loading="eager"
                decoding="async"
                fetchpriority="high"
              >
            </picture>
          </figure>
        </div>
      </div>
    </section>

    <!-- Quick stats strip -->
    <section
      aria-label="נתונים מהירים על מאגר הטפסים"
      class="border-b border-ink-100 bg-white px-5 py-6 sm:px-6 lg:px-10"
    >
      <dl class="mx-auto grid max-w-7xl gap-4 sm:grid-cols-2">
        <div
          v-for="stat in quickStats"
          :key="stat.label"
          class="flex items-baseline gap-3 rounded-lg bg-surface-sunken/40 p-4"
        >
          <dt class="text-2xl font-bold text-brand-700 sm:text-3xl">{{ stat.value }}</dt>
          <dd class="text-sm leading-5 text-ink-700">{{ stat.label }}</dd>
        </div>
      </dl>
    </section>

    <!-- In-page nav -->
    <nav
      aria-label="ניווט פנים-עמוד"
      class="sticky top-[var(--site-navbar-height)] z-10 border-b border-ink-100 bg-white/85 backdrop-blur px-5 py-3 sm:px-6 lg:px-10"
    >
      <ol class="mx-auto flex max-w-7xl flex-wrap items-center gap-x-5 gap-y-2 text-sm font-medium text-ink-600">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="hover:text-brand-700">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <!-- What the repository holds -->
    <section
      id="overview"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-overview-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">מה יש במאגר</p>
          <h2 id="gov-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טפסים ממשלתיים: מה אפשר למלא בדיגיטל ומה נשאר בטופס הרשמי
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-700">
            חלק מהטפסים במאגר כבר מוגשים במערכות מקוונות של הרשויות, כמו תיאום המס והבקשה להחזר מס, וחלקם עדיין טופס PDF שמדפיסים, חותמים ומוסרים. את הטופס הממשלתי עצמו מגישים רק בדרך שהרשות קבעה, וכל כרטיס מפנה אליה. מה ש-{{ appName }} כן נותנת הוא כלי לבנות טפסים דיגיטליים משלכם בעברית, לתהליכים שסביב הטפסים: קליטת עובד, איסוף מסמכים מלקוח לפני הגשה, או בקשה פנימית בארגון.
          </p>
        </div>
        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="prop in valueProps"
            :key="prop.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-lg', prop.accentClass]">
              <span :class="['iconify h-5 w-5', prop.icon]" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-900">
              {{ prop.title }}
            </h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">
              {{ prop.description }}
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- Form catalog -->
    <section
      id="forms"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-forms-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-700">מאגר הטפסים</p>
            <h2 id="gov-forms-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
              טפסים ממשלתיים נפוצים בישראל
            </h2>
            <p class="mt-3 text-base leading-7 text-ink-700">
              לכל טופס: למה הוא משמש, מי צריך אותו ומתי, וקישור לעמוד שלו באתר הרשמי. בתחתית הכרטיס מופיע התאריך שבו בדקנו אותו מול המקור, ולטופס עם מהדורה מודפסת גם גרסת הטופס. לחלק מהטפסים יש עמוד משלים ב-Formy: הסבר, ולחלקם תבנית או ערכה. את טופס 101 עצמו ממלאים בטופס הרשמי או במערכת שאושרה לכך.
            </p>
          </div>
          <p class="text-xs leading-5 text-ink-500 sm:text-end">
            {{ governmentForms.length }} טפסים במאגר · עודכן {{ lastUpdatedDisplay }}
          </p>
        </div>

        <ol class="mt-10 grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          <li
            v-for="(form, index) in governmentForms"
            :id="form.anchorId"
            :key="form.anchorId"
            class="group flex h-full scroll-mt-32 flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs t-fast hover:border-brand-200 hover:shadow-pop"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <p v-if="form.code" class="text-xs font-semibold uppercase tracking-wider text-brand-700">
                  {{ form.code }}
                </p>
                <h3 class="mt-1 text-lg font-bold leading-snug text-ink-900">
                  {{ form.title }}
                </h3>
              </div>
              <span class="rounded-full bg-ink-50 px-2 py-1 text-[11px] font-semibold text-ink-600">
                #{{ index + 1 }}
              </span>
            </div>
            <p class="mt-2 text-xs font-medium text-ink-500">
              {{ form.authority }}
            </p>
            <p class="mt-3 grow text-sm leading-6 text-ink-700">
              {{ form.summary }}
            </p>
            <dl class="mt-4 grid grid-cols-1 gap-2 text-xs text-ink-600 sm:grid-cols-2">
              <div class="rounded-md border border-ink-100 bg-surface-sunken/40 px-3 py-2">
                <dt class="font-semibold text-ink-500">מי צריך</dt>
                <dd class="mt-1 leading-5">
                  {{ form.audience }}
                </dd>
              </div>
              <div class="rounded-md border border-ink-100 bg-surface-sunken/40 px-3 py-2">
                <dt class="font-semibold text-ink-500">מתי</dt>
                <dd class="mt-1 leading-5">
                  {{ form.when }}
                </dd>
              </div>
            </dl>
            <div class="mt-5 flex flex-wrap items-center gap-2">
              <NuxtLink
                v-if="form.formyTo"
                :to="form.formyTo"
                class="inline-flex min-h-9 items-center justify-center rounded-md bg-brand-600 px-3 py-1.5 text-xs font-bold text-white t-fast hover:bg-brand-700"
              >
                {{ form.formyLabel || 'לעמוד הטופס ב-Formy' }}
                <span class="iconify i-lucide:arrow-left ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </NuxtLink>
              <NuxtLink
                v-if="form.guideTo"
                :to="form.guideTo"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-brand-200 bg-brand-50/60 px-3 py-1.5 text-xs font-semibold text-brand-800 t-fast hover:border-brand-300 hover:bg-brand-100/70"
              >
                <span class="iconify i-lucide:book-open me-1 h-3.5 w-3.5" aria-hidden="true" />
                מדריך {{ form.code }}
              </NuxtLink>
              <NuxtLink
                v-if="form.calc"
                :to="form.calc.to"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-800 t-fast hover:border-emerald-300 hover:bg-emerald-100/70"
              >
                <span class="iconify i-lucide:calculator me-1 h-3.5 w-3.5" aria-hidden="true" />
                {{ form.calc.label }}
              </NuxtLink>
              <a
                v-if="form.officialUrl"
                :href="form.officialUrl"
                target="_blank"
                rel="noopener nofollow"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 t-fast hover:border-brand-300 hover:text-brand-700"
              >
                למקור הרשמי
                <span class="iconify i-lucide:external-link ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <p v-if="form.checkLine" class="mt-3 text-xs leading-5 text-ink-500">
              {{ form.checkLine }}
            </p>
          </li>
        </ol>

        <p class="mt-6 text-xs leading-5 text-ink-500">
          הקישורים למקור הרשמי מובילים לעמודי רשות המסים באתר gov.il ולאתר הביטוח הלאומי, btl.gov.il. המידע באתר אינו ייעוץ משפטי או ייעוץ מס, ויש לאמת את הגרסה העדכנית של הטופס וההנחיות מול הרשות לפני הגשה.
        </p>
      </div>
    </section>

    <!-- Forms grouped by authority: entity coverage by government body -->
    <section
      id="by-authority"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-authority-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">לפי רשות</p>
          <h2 id="gov-authority-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טפסים ממשלתיים לפי הרשות שמנהלת אותם
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            אותם טפסים, מסודרים לפי הגוף שמנפיק ומקבל אותם: רשות המסים והביטוח הלאומי. כל טופס מקשר לכרטיס שלו במאגר, ושם נמצאים ההסבר והקישור למקור הרשמי.
          </p>
        </div>
        <div class="mt-10 space-y-8">
          <article
            v-for="group in formsByAuthority"
            :key="group.key"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs sm:p-8"
          >
            <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div class="flex items-start gap-4">
                <div :class="['inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', group.accentClass]">
                  <span :class="['iconify h-6 w-6', group.icon]" aria-hidden="true" />
                </div>
                <div>
                  <h3 class="text-xl font-bold text-ink-900 sm:text-2xl">{{ group.name }}</h3>
                  <p class="mt-1 text-sm leading-6 text-ink-600">{{ group.description }}</p>
                </div>
              </div>
              <a
                :href="group.homepage"
                target="_blank"
                rel="noopener nofollow"
                class="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 t-fast hover:border-brand-300 hover:text-brand-700"
              >
                לאתר הרשמי
                <span class="iconify i-lucide:external-link ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </header>
            <ul class="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <li v-for="form in group.forms" :key="form.anchorId">
                <a
                  :href="`#${form.anchorId}`"
                  class="flex h-full flex-col rounded-lg border border-ink-100 bg-surface-sunken/40 px-4 py-3 t-fast hover:border-brand-200 hover:bg-white"
                >
                  <span class="text-xs font-semibold uppercase tracking-wider text-brand-700">{{ form.code }}</span>
                  <span class="mt-1 text-sm font-semibold leading-snug text-ink-900">{{ form.title }}</span>
                </a>
              </li>
            </ul>
          </article>
        </div>
      </div>
    </section>

    <!-- Explainer guides: links every gov-form how-to/explained guide (hub <-> blog reciprocal) -->
    <section
      id="guides"
      class="border-y border-ink-100 bg-white px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-guides-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">מדריכים</p>
          <h2 id="gov-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מדריכים לטפסים הממשלתיים: איך ממלאים ומה חשוב לדעת
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            לחלק מהטפסים כתבנו מדריך בעברית: מה הטופס, מי צריך אותו, איך ממלאים אותו ומה כדאי לבדוק לפני ההגשה. כל מדריך מפנה למקור הרשמי, וכרטיס הטופס במאגר מקשר אליו.
          </p>
        </div>
        <div class="mt-10 grid gap-6 lg:grid-cols-2">
          <article
            v-for="group in explainerGuides"
            :key="group.key"
            class="rounded-xl border border-ink-100 bg-surface-sunken/40 p-6 shadow-xs sm:p-8"
          >
            <header class="flex items-start gap-4">
              <div :class="['inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', group.accentClass]">
                <span :class="['iconify h-6 w-6', group.icon]" aria-hidden="true" />
              </div>
              <div>
                <h3 class="text-xl font-bold text-ink-900">{{ group.name }}</h3>
                <p class="mt-1 text-sm leading-6 text-ink-600">{{ group.description }}</p>
              </div>
            </header>
            <ul class="mt-5 space-y-3">
              <li v-for="guide in group.guides" :key="guide.to">
                <NuxtLink
                  :to="guide.to"
                  class="flex flex-col rounded-lg border border-ink-100 bg-white px-4 py-3 t-fast hover:border-brand-200 hover:shadow-pop"
                >
                  <span class="flex items-center gap-2 text-sm font-bold text-ink-900">
                    <span class="iconify i-lucide:book-open h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                    {{ guide.title }}
                  </span>
                  <span class="mt-1 text-xs leading-5 text-ink-600">{{ guide.description }}</span>
                </NuxtLink>
              </li>
            </ul>
          </article>
        </div>
        <p class="mt-6 text-xs leading-5 text-ink-500">
          המדריכים נכתבים בסיוע כלי בינה מלאכותית ומתפרסמים בשמו ובאישורו של <NuxtLink to="/authors/tomer-gal" rel="author" class="underline underline-offset-2 hover:text-brand-700">תומר גל</NuxtLink>, {{ TOMER_GAL.role }}, למטרת מידע כללי בלבד, ואינם מהווים ייעוץ מס או ייעוץ משפטי. לנוסח העדכני של כל טופס ולדרך ההגשה יש לפנות למקור הרשמי המופיע בכרטיס הטופס במאגר. <NuxtLink to="/editorial-policy" class="underline underline-offset-2 hover:text-brand-700">איך אנחנו כותבים את התוכן</NuxtLink>.
        </p>
      </div>
    </section>

    <!-- Comparison: a printable PDF vs a form you build in Formy -->
    <section
      id="compare"
      class="border-y border-ink-100 bg-white px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-compare-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">השוואה</p>
          <h2 id="gov-compare-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טופס PDF להדפסה מול טופס דיגיטלי משלכם: מה ההבדל?
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            ההשוואה נוגעת לטפסים שאתם בונים לתהליכים שלכם, כמו טופס קליטה לעובד או רשימת מסמכים ללקוח. את הטופס הממשלתי עצמו מגישים בדרך שהרשות קבעה, ו-Formy לא מחליפה אותו.
          </p>
        </div>
        <div class="mt-8 overflow-x-auto rounded-xl border border-ink-100 bg-white" tabindex="0">
          <table class="min-w-full divide-y divide-ink-100 text-sm">
            <thead class="bg-surface-sunken/60 text-ink-700">
              <tr>
                <th scope="col" class="px-4 py-3 text-start font-semibold">יכולת</th>
                <th scope="col" class="px-4 py-3 text-start font-semibold">PDF להדפסה</th>
                <th scope="col" class="bg-brand-50/60 px-4 py-3 text-start font-semibold text-brand-800">טופס דיגיטלי ב-Formy</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in comparisonRows" :key="row.feature" class="align-top">
                <th scope="row" class="px-4 py-3 text-start font-semibold text-ink-900">{{ row.feature }}</th>
                <td class="px-4 py-3 leading-6">{{ row.pdf }}</td>
                <td class="bg-brand-50/30 px-4 py-3 font-medium leading-6 text-ink-900">{{ row.formy }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-4 text-xs text-ink-500">
          ההשוואה לצורכי מידע בלבד.
        </p>
      </div>
    </section>

    <!-- Spotlight: 101 -->
    <section
      id="form-101-guide"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-101-heading"
    >
      <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12">
        <div class="lg:col-span-7">
          <p class="text-sm font-semibold text-brand-700">הטופס המבוקש ביותר</p>
          <h2 id="gov-101-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טופס 101: ה-PDF הרשמי, ומה עוד צריך עובד חדש
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-700">
            טופס 101 (כרטיס עובד) הוא טופס של רשות המסים שעובד שכיר ממלא כשהוא מתחיל לעבוד ומגיש מחדש בתחילת כל שנת מס; מקבלי קצבה מגישים אותו לגוף המשלם. ממלאים אותו ב-PDF הרשמי, או במערכת שהמעסיק בחר ושקיבלה אישור של רשות המסים לטופס 101 אלקטרוני. Formy אינה מערכת כזו ואינה מציעה תבנית שמחליפה את טופס 101. בעמוד טופס 101 יש קישור ישיר ל-PDF הרשמי, הסבר על חלקי הטופס וערכת קליטה למעסיקים.
          </p>
          <ul class="mt-6 space-y-3 text-sm leading-6 text-ink-700">
            <li v-for="bullet in form101Bullets" :key="bullet" class="flex items-start gap-3">
              <span class="iconify i-lucide:check mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span>{{ bullet }}</span>
            </li>
          </ul>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              to="/templates/form-101"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-5 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              לטופס 101 להדפסה ולערכת הקליטה
              <span class="iconify i-lucide:arrow-left ms-2 h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <a
              href="https://www.gov.il/he/service/itc101"
              target="_blank"
              rel="noopener nofollow"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-5 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:text-brand-700"
            >
              דף טופס 101 באתר gov.il
            </a>
          </div>
        </div>
        <div class="lg:col-span-5">
          <div class="rounded-xl border border-brand-100 bg-brand-50/40 p-6">
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">טופס 101 בקצרה</p>
            <dl class="mt-4 grid gap-4 sm:grid-cols-2">
              <div v-for="fact in form101QuickFacts" :key="fact.label" class="border-s-2 border-brand-200 ps-4">
                <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">
                  {{ fact.label }}
                </dt>
                <dd class="mt-2 text-sm leading-6 text-ink-700">
                  {{ fact.value }}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </section>

    <!-- How it works -->
    <section
      id="how"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-how-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
          <h2 id="gov-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            ארבעה שלבים לטופס דיגיטלי משלכם
          </h2>
        </div>
        <ol class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in workflowSteps"
            :key="step.title"
            class="relative rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-inset ring-brand-200">
              {{ index + 1 }}
            </div>
            <h3 class="mt-4 text-base font-bold leading-tight text-ink-900">
              {{ step.title }}
            </h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">
              {{ step.description }}
            </p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Use cases -->
    <section
      id="use-cases"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-cases-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למי זה מתאים</p>
          <h2 id="gov-cases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            למי המאגר מתאים
          </h2>
        </div>
        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="useCase in useCases"
            :key="useCase.label"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <h3 class="text-base font-bold text-ink-900">
              {{ useCase.label }}
            </h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">
              {{ useCase.description }}
            </p>
          </article>
        </div>
      </div>
    </section>

    <!-- Related templates and features: internal linking hub -->
    <section
      id="related"
      class="border-y border-ink-100 bg-white px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-related-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">תבניות וכלים קשורים</p>
          <h2 id="gov-related-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            תבניות וכלים לתהליכים שסביב הטפסים
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            ב-{{ appName }} יש תבניות וכלים לתהליכים שסביב הטפסים הממשלתיים: קליטת עובדים, איסוף מסמכים מלקוח, איסוף חתימות והפצת מסמכים.
          </p>
        </div>
        <ul class="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="item in relatedTemplates"
            :key="item.to"
          >
            <NuxtLink
              :to="item.to"
              class="flex h-full flex-col rounded-xl border border-ink-100 bg-surface-sunken/40 p-5 t-fast hover:border-brand-200 hover:bg-white hover:shadow-pop"
            >
              <span :class="['inline-flex h-9 w-9 items-center justify-center rounded-lg', item.accentClass || 'bg-brand-50 text-brand-700 ring-1 ring-brand-100']">
                <span :class="['iconify h-4 w-4', item.icon]" aria-hidden="true" />
              </span>
              <span class="mt-3 text-sm font-bold text-ink-900">{{ item.title }}</span>
              <span class="mt-1 text-xs leading-5 text-ink-600">{{ item.description }}</span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-faq-heading"
    >
      <div class="mx-auto max-w-4xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
          <h2 id="gov-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות על טפסים ממשלתיים דיגיטליים
          </h2>
        </div>
        <div class="mt-10 space-y-6">
          <details
            v-for="(item, index) in faqItems"
            :key="item.question"
            class="group rounded-xl border border-ink-100 bg-white p-5 open:shadow-pop"
            :open="index === 0"
          >
            <summary class="flex cursor-pointer items-center justify-between gap-4 text-base font-semibold text-ink-900">
              <span>{{ item.question }}</span>
              <span class="iconify i-lucide:chevron-down h-4 w-4 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div class="mt-3 text-sm leading-7 text-ink-700">
              {{ item.answer }}
            </div>
          </details>
        </div>
      </div>
    </section>

    <!-- Glossary: entity coverage for SEO/GEO -->
    <section
      id="glossary"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-glossary-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">מילון מונחים</p>
          <h2 id="gov-glossary-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מילון מונחים לטפסים ממשלתיים: מס, שכר ופרישה
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            המונחים שחוזרים בטפסים שבמאגר, בהגדרה קצרה ולפי הנוסח של רשות המסים והביטוח הלאומי: תיאום מס, נקודות זיכוי, ייצוג מול רשות המסים, החזר מס, פרישה מעבודה ודיווחים מיוחדים.
          </p>
        </div>
        <dl class="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="term in glossaryTerms"
            :key="term.term"
            class="rounded-xl border border-ink-100 bg-white p-5 shadow-xs"
          >
            <dt class="text-base font-bold text-ink-900">{{ term.term }}</dt>
            <dd class="mt-2 text-sm leading-6 text-ink-700">{{ term.definition }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- People also ask: long-tail SERP coverage -->
    <section
      id="paa"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-paa-heading"
    >
      <div class="mx-auto max-w-4xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">אנשים גם שואלים</p>
          <h2 id="gov-paa-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות נפוצות נוספות על טפסים ממשלתיים בישראל
          </h2>
        </div>
        <div class="mt-10 space-y-3">
          <details
            v-for="item in peopleAlsoAsk"
            :key="item.question"
            class="group rounded-lg border border-ink-100 bg-white p-4"
          >
            <summary class="flex cursor-pointer items-center justify-between gap-3 text-base font-semibold text-ink-900">
              <span>{{ item.question }}</span>
              <span class="iconify i-lucide:chevron-down h-4 w-4 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <div class="mt-2 text-sm leading-7 text-ink-700">{{ item.answer }}</div>
          </details>
        </div>
      </div>
    </section>

    <!-- E-E-A-T: editorial + reviewer transparency -->
    <section
      id="editorial"
      class="px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
      aria-labelledby="gov-editorial-heading"
    >
      <div class="mx-auto max-w-5xl rounded-2xl border border-ink-100 bg-white p-6 shadow-xs sm:p-8">
        <div class="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div class="max-w-2xl">
            <p class="text-sm font-semibold text-brand-700">איך המאגר נערך</p>
            <h2 id="gov-editorial-heading" class="mt-2 text-2xl font-bold text-ink-950 sm:text-3xl">
              עריכה ובדיקת מקורות
            </h2>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              {{ appName }} מתחזקת את המאגר, ואת המדריכים בו כותב
              <span class="whitespace-nowrap"><picture class="me-2 inline-flex shrink-0 align-middle">
                <source :srcset="publicAssetUrl(TOMER_GAL.photo.avatarWebp)" type="image/webp">
                <img
                  :src="publicAssetUrl(TOMER_GAL.photo.avatarJpg)"
                  alt=""
                  width="24"
                  height="24"
                  class="h-6 w-6 rounded-full object-cover"
                  decoding="async"
                  loading="lazy"
                  fetchpriority="low"
                >
              </picture><NuxtLink to="/authors/tomer-gal" rel="author" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">תומר גל</NuxtLink></span>, {{ TOMER_GAL.role }}, בסיוע כלי בינה מלאכותית. כל כרטיס במאגר מקשר לעמוד הטופס באתר רשות המסים ב-gov.il או באתר הביטוח הלאומי, ומציין את גרסת הטופס, כשיש לו מהדורה, ואת התאריך שבו בדקנו אותו מול המקור. אם יש פער בין הכרטיס לבין המקור הרשמי, המקור הרשמי קובע. אנחנו לא נותנים ייעוץ מס. <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">מדיניות התוכן שלנו</NuxtLink> מסבירה מי כותב את התוכן ואיך.
            </p>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              העמוד עודכן לאחרונה ב-{{ lastUpdatedDisplay }}. לקבלת עדכונים ותיקונים אפשר לפנות אלינו מכל עמוד באתר.
            </p>
            <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
          </div>
          <ul class="rounded-xl bg-surface-sunken/40 p-5 text-sm text-ink-700 sm:max-w-xs">
            <li class="flex items-start gap-2">
              <span class="iconify i-lucide:calendar-check mt-0.5 h-4 w-4 text-brand-700" aria-hidden="true" />
              <span>פורסם: {{ datePublishedDisplay }}</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <span class="iconify i-lucide:refresh-ccw mt-0.5 h-4 w-4 text-brand-700" aria-hidden="true" />
              <span>עודכן: {{ lastUpdatedDisplay }}</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <span class="iconify i-lucide:scale mt-0.5 h-4 w-4 text-brand-700" aria-hidden="true" />
              <span>אינו מהווה ייעוץ מס או ייעוץ משפטי</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <span class="iconify i-lucide:link mt-0.5 h-4 w-4 text-brand-700" aria-hidden="true" />
              <span>קישור למקור הרשמי, גרסת הטופס ותאריך בדיקה בכל כרטיס</span>
            </li>
          </ul>
        </div>
        <div class="mt-6 grid gap-4 border-t border-ink-100 pt-6 sm:grid-cols-2">
          <div>
            <h3 class="text-sm font-bold text-ink-900">מקורות רשמיים</h3>
            <ul class="mt-2 space-y-1 text-sm leading-6 text-ink-600">
              <li><a href="https://www.gov.il/he/departments/israel_tax_authority" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">רשות המסים בישראל</a></li>
              <li><a href="https://www.btl.gov.il/טפסים%20ואישורים/Pages/default.aspx" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">טפסי הביטוח הלאומי</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law00/84255.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">פקודת מס הכנסה [נוסח חדש] (נבו)</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law01/255_163.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה) (נבו)</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law00/72042.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">חוק חתימה אלקטרונית, התשס"א-2001 (נבו)</a></li>
            </ul>
          </div>
          <div>
            <h3 class="text-sm font-bold text-ink-900">קישורים פנימיים שימושיים</h3>
            <ul class="mt-2 space-y-1 text-sm leading-6 text-ink-600">
              <li><NuxtLink to="/templates/form-101" class="hover:text-brand-700">טופס 101 להדפסה: PDF רשמי</NuxtLink></li>
              <li><NuxtLink to="/templates/form-501" class="hover:text-brand-700">תבנית טופס 501: החזר תגמולי מילואים</NuxtLink></li>
              <li><NuxtLink to="/features/hebrew-rtl-forms" class="hover:text-brand-700">טפסים בעברית מלאה</NuxtLink></li>
              <li><NuxtLink to="/features/digital-signature" class="hover:text-brand-700">חתימה דיגיטלית בטפסים</NuxtLink></li>
              <li><NuxtLink to="/features/pdf-export" class="hover:text-brand-700">ייצוא PDF מטפסים</NuxtLink></li>
              <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים חינמיים</NuxtLink></li>
              <li><NuxtLink :to="{ name: 'templates' }" class="hover:text-brand-700">מאגר התבניות המלא</NuxtLink></li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- Final CTA -->
    <section
      id="cta"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-cta-heading"
    >
      <div class="mx-auto max-w-5xl rounded-2xl border border-brand-100 bg-gradient-to-bl from-brand-50 to-white p-8 text-center shadow-pop sm:p-12">
        <h2 id="gov-cta-heading" class="text-balance text-3xl font-bold text-ink-950 sm:text-4xl">
          בונים טופס דיגיטלי משלכם בעברית
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-700">
          התחילו בחינם, בלי כרטיס אשראי. בחרו תבנית שמתאימה לתהליך שלכם, כמו קליטת עובד או איסוף מסמכים מלקוח, התאימו אותה לארגון, ושלחו קישור למילוי מהנייד עם חתימה על המסך. את הטפסים הממשלתיים עצמם מגישים בדרך שהרשות קבעה: בטופס הרשמי, במערכת המקוונת של הרשות, ולטופס 101 גם במערכת שרשות המסים אישרה.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCtaFinal.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCtaFinal.label }}
            <span class="iconify i-lucide:arrow-left h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'templates', state: { ref: 'israeli_government_forms_final' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70"
          >
            לכל התבניות
          </NuxtLink>
        </div>
        <p class="mt-6 text-xs text-ink-500">
          Formy אינה גוף ממשלתי ואינה מחליפה ייעוץ מס, ייעוץ משפטי או הנחיות של רשות המסים או של הביטוח הלאומי.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { NuxtLink } from '#components'
import { computed } from 'vue'
import { ogCardPath } from '~/data/seo/og-cards.js'
import { GOV_FORM_HUB_CHECKS } from '~/data/seo/gov-form-sources.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { PAGE_HEROES } from '~/data/seo/page-heroes.generated.js'
import { pageFigureImageObject, pageHeroFigure } from '~/lib/seo/page-images.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import PageImageFigure from '~/components/pages/PageImageFigure.vue'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value
  ? `${seoOrigin.value}/templates/israeli-government-forms`
  : '/templates/israeli-government-forms'))
const ogImage = computed(() => {
  const cardPath = ogCardPath('gov-forms')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const heroImage = '/img/product/form-editor-he.jpg'
const heroImageAlt = 'עורך הטפסים של Formy בעברית: טופס הצטרפות ללקוח חדש עם שדות שם, טלפון, אימייל, בחירת שירות, אישור תנאים וחתימה דיגיטלית'
// The hub's own hero (docs/seo/images/README.md, "Heroes"): Formy's templates
// of three of its forms, on phones. Without it, or while it is older than
// those templates, the hub shows the editor capture above.
const heroFigure = pageHeroFigure(PAGE_HEROES, '/templates/israeli-government-forms', runtimeConfig.public?.pageImagesStale)
// The hero at its real size, as the hero's img element gives it: the image
// the page's JSON-LD names, rather than the share card it never shows.
const heroImageObject = computed(() => (heroFigure
  ? pageFigureImageObject(heroFigure, { assetUrl: publicAssetUrl, origin: seoOrigin.value, id: `${canonicalUrl.value}#hero` })
  : {
      '@type': 'ImageObject',
      url: absoluteAsset(heroImage),
      width: 1554,
      height: 978,
    }))

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false),
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return {
      to: { name: 'forms-create', query: { ref: 'israeli_government_forms' } },
      label: 'יצירת טופס דיגיטלי בעברית',
    }
  }
  if (isSelfHosted.value) {
    return {
      to: { name: 'login', query: { ref: 'israeli_government_forms' } },
      label: 'כניסה ליצירת טופס',
    }
  }
  return {
    to: { name: 'register', query: { ref: 'israeli_government_forms' } },
    label: 'התחלה בחינם',
  }
})

const primaryCtaFinal = computed(() => {
  const base = primaryCta.value
  const to = typeof base.to === 'string'
    ? { path: base.to, query: { ref: 'israeli_government_forms_final' } }
    : { ...base.to, query: { ...(base.to.query || {}), ref: 'israeli_government_forms_final' } }
  return { to, label: base.label }
})

const datePublishedIso = '2026-05-29'
const sitemapDates = Object.values(import.meta.glob('../../data/seo/lastmod.generated.json', {
  eager: true,
  import: 'default',
}))[0]
const lastUpdatedIso = sitemapDates?.pages?.['/templates/israeli-government-forms'] || '2026-06-28'
const lastUpdatedDisplay = new Intl.DateTimeFormat('he-IL', {
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jerusalem',
}).format(new Date(lastUpdatedIso))
const datePublishedDisplay = 'מאי 2026'

const seoTitle = computed(() => `מאגר טפסים ממשלתיים: טופס 101, 106, 116, 119 ועוד | ${appName.value}`)
const seoDescription = computed(() => 'מאגר טפסים נפוצים של רשות המסים והביטוח הלאומי: טופס 101, 106, 116, 119, 135, 161, 1301 ועוד. מה כל טופס, מי מגיש ומתי, וקישור למקור הרשמי עם תאריך בדיקה.')
const seoKeywords = 'מאגר טפסים ממשלתיים, טפסים ממשלתיים, טפסים ממשלתיים בעברית, טפסים ממשלתיים למילוי מהנייד, כל הטפסים הממשלתיים, טפסים של רשות המסים, רשות המיסים טפסים, טפסי מס הכנסה, טפסי ביטוח לאומי, gov.il טפסים, טופס 101, טופס 101 PDF, טופס 106, אישור שנתי לעובד, טופס 116, תיאום מס, טופס 119, נקודות זיכוי לתואר, טופס 135, החזר מס לשכיר, טופס 161, הודעה על פרישה, טופס 250, טופס בל/250, טיפול רפואי לנפגע בעבודה, טופס 501, תגמולי מילואים, טופס 100, טופס 102, טופס 126, טופס 1301, טופס 1345, טופס 1346, טופס 1514, טופס 2542, פטור מניכוי במקור, טופס 5329, ייפוי כוח למייצג, טופס 2279א, דמי אבטלה, Formy טפסים ממשלתיים'

const heroProof = [
  'קישור למקור הרשמי בכל כרטיס',
  'גרסת הטופס ותאריך בדיקה',
  'מי מגיש, מתי ואיך',
]

const sectionNav = [
  { id: 'overview', label: 'מה במאגר' },
  { id: 'forms', label: 'מאגר הטפסים' },
  { id: 'by-authority', label: 'לפי רשות' },
  { id: 'guides', label: 'מדריכים' },
  { id: 'compare', label: 'השוואה' },
  { id: 'form-101-guide', label: 'טופס 101' },
  { id: 'how', label: 'איך זה עובד' },
  { id: 'use-cases', label: 'למי זה מתאים' },
  { id: 'related', label: 'תבניות קשורות' },
  { id: 'faq', label: 'שאלות נפוצות' },
  { id: 'glossary', label: 'מילון מונחים' },
  { id: 'paa', label: 'אנשים גם שואלים' },
]

const valueProps = [
  {
    icon: 'i-lucide:smartphone',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    title: 'מילוי מהנייד, בלי הדפסה',
    description: 'טופס שבונים ב-Formy נפתח בדפדפן ומתאים את עצמו למסך הנייד, עם מקלדת מספרים בשדות המספריים, בלי להדפיס, לחתום ביד ולסרוק.',
  },
  {
    icon: 'i-lucide:signature',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    title: 'חתימה על המסך כחלק מהטופס',
    description: 'הממלא חותם על המסך באצבע או בעכבר, והחתימה נשמרת ב-PDF של ההגשה, עם מועד השליחה לפי שעון השרת.',
  },
  {
    icon: 'i-lucide:mail-check',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    title: 'שליחה אוטומטית במייל',
    description: 'מנהל הטופס מקבל התראה במייל על כל הגשה, ומ-Lite אפשר לשלוח גם לממלא עותק. את ההגשות אפשר להעביר ל-Google Sheets, ל-Webhook או ל-Make, ומ-Basic גם ל-Slack.',
  },
  {
    icon: 'i-lucide:shield-check',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
    title: 'פרטיות וניהול הרשאות',
    description: 'הנתונים מוצפנים במעבר ובמנוחה, יש בקרת הרשאות, מחיקה לפי בקשת הממלא ומצב שאלון מוגן שמונע העברת תשובות ליעדים חיצוניים. יומן הפעולות מוחזק אצל Formy לצורכי תמיכה ואינו מסך שניתן לצפייה או לייצוא עצמי.',
  },
  {
    icon: 'i-lucide:accessibility',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
    title: 'בסיס נגישות לטפסים בעברית',
    description: 'RTL, תוויות לשדות, הודעות שגיאה בטקסט וניווט במקלדת ברכיבי הליבה, בלי תוספי צד שלישי. זה בסיס ולא אישור עמידה בתקן: את הטופס הסופי בודקים לפני פרסום.',
  },
]

// Per-form deep links: explainer guide (blog) + standalone calculator (/tools).
// Keyed by the computed anchorId so new cards inherit their links automatically
// and the catalog grid + ItemList JSON-LD stay in sync.
const guideByAnchor = {
  'form-101': '/blog/form-101-explained',
  'form-106': '/blog/form-106-explained',
  'form-116': '/blog/form-116-explained',
  'form-119': '/blog/form-119-explained',
  'form-501': '/blog/form-501-explained',
  'form-161': '/blog/form-161-explained',
  'form-100': '/blog/form-100-explained',
  'form-1514': '/blog/form-1514-explained',
  'form-unemployment-claim': '/blog/form-1500-explained',
}
const calcByAnchor = {
  'form-101': { to: '/tools/tax-credit-points-calculator', label: 'מחשבון נקודות זיכוי' },
}

const formatCheckDate = (iso) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day}.${month}.${year}`
}

// The line under each card: the edition that was read and the day the card was
// compared with its official source.
const checkLineFor = (check) => {
  if (!check) return null
  const checked = `נבדק מול המקור הרשמי ב-${formatCheckDate(check.checkedOn)}`
  if (!check.edition) return checked
  const taxYear = check.editionYear ? `, לשנת המס ${check.editionYear}` : ''
  return `גרסת הטופס: ${check.edition}${taxYear} · ${checked}`
}

// Each card's official link, edition and check date come from GOV_FORM_HUB_CHECKS
// (data/seo/gov-form-sources.js), keyed by the card's anchor id, so the page and
// its tests read one record. Change a card's summary, audience or timing only
// after comparing it with that source again, and move its checkedOn with it.
const governmentForms = [
  {
    code: 'טופס 101',
    title: 'כרטיס עובד ובקשה להקלה ולתיאום מס',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'העובד מצהיר בו למעסיק על פרטים אישיים, ילדים, הכנסות נוספות ובקשות להקלה במס ולתיאום מס, והמעסיק מחשב לפיו את המס שהוא מנכה מהמשכורת. פרט שמשתנה מעדכנים תוך שבוע. ממלאים אותו בטופס הרשמי, או במערכת שהמעסיק בחר ושרשות המסים אישרה לטופס 101 אלקטרוני.',
    audience: 'כל עובד שכיר, אצל כל מעסיק, וגם מקבלי קצבה מול הגוף המשלם',
    when: 'תוך 7 ימים מתחילת העבודה, ומחדש בתחילת כל שנת מס',
    formyTo: '/templates/form-101',
    formyLabel: 'PDF רשמי וערכת קליטה',
    aliases: ['101', 'כרטיס עובד', 'tofes 101', 'form 101'],
  },
  {
    code: 'טופס 106',
    title: 'אישור שנתי על משכורת ועל ניכויי מס',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'האישור השנתי שהמעסיק נותן לעובד על המשכורת ששילם לו ועל המס שניכה ממנה בשנת המס, כולל חודשי העבודה, ההפקדות לקצבה ונקודות הזיכוי. העובד משתמש בו כאישור על ההכנסות, למשל בבקשה להחזר מס.',
    audience: 'מעסיקים, שנותנים אותו, ועובדים שכירים, שמקבלים אותו',
    when: 'עד 31 במרס שאחרי שנת המס, וגם ביום שבו העובד מפסיק לעבוד אצל המעסיק',
    formyTo: null,
    aliases: ['106', 'אישור שנתי', 'טופס 106', 'form 106'],
  },
  {
    code: 'טופס 116',
    title: 'בקשה להקלה ולתיאום בחישוב ניכויי המס',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'בקשה מרשות המסים לתאם את המס שמנוכה במקור כשיש יותר ממקור הכנסה אחד, או להקלה בחישוב המס. את התיאום עורכים במערכת המקוונת של רשות המסים, לשנת המס הנוכחית בלבד, ואת האישורים שהיא מפיקה נותנים למעסיקים או למשלמים. מס שנוכה ביתר מבקשים בחזרה בבקשה להחזר מס, עד שש שנים אחורה.',
    audience: 'שכירים עם יותר ממעסיק אחד, שכירים שמבקשים הקלה במס ובעלי עסק זעיר',
    when: 'במהלך שנת המס, כשמתחילים לקבל הכנסה נוספת או כשנוצרת זכאות להקלה',
    formyTo: '/templates/form-116',
    aliases: ['116', 'תיאום מס'],
  },
  {
    code: 'טופס 119',
    title: 'בקשה להטבה במס לזכאים לתואר אקדמי או לתעודת מקצוע',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'בקשה לנקודות זיכוי על סיום תואר במוסד מוכר, או על לימודי מקצוע של 1,700 שעות לפחות. למי שסיים מ-2023: על תואר ראשון נקודה אחת עד 3 שנים, על תואר שני חצי נקודה עד שנתיים, ועל תואר שלישי ישיר או רפואה נקודה ל-3 שנים וחצי נקודה לשנתיים שאחריהן. את ההטבה מקבלים בצירוף הטופס לטופס 101 או בתיאום מס.',
    audience: 'מי שסיים תואר במוסד מוכר להשכלה גבוהה, או לימודי מקצוע של 1,700 שעות לפחות',
    when: 'משנת המס שאחרי סיום הלימודים, בבקשה נפרדת לכל שנה',
    formyTo: '/templates/form-119',
    aliases: ['119', 'נקודות זיכוי לתואר אקדמי', 'תעודת מקצוע'],
  },
  {
    code: 'טופס 135',
    title: 'בקשה להחזר מס ליחיד שאינו חייב בדוח שנתי',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'דוח מקוצר שבו יחיד שאין לו עסק ושאינו חייב בדוח שנתי מבקש בחזרה מס ששילם ביתר. מאז שנת המס 2019 אפשר להגיש את הבקשה ואת המסמכים באופן מקוון מלא; אפשר גם להדפיס את טופס 135 של אותה שנה ולהגיש אותו דרך מערכת פניות הציבור או במשרד של מס הכנסה. מצרפים, בין השאר, טופסי 106 מכל מקומות העבודה ומהפנסיה.',
    audience: 'שכירים ויחידים שאין להם עסק ושאינם חייבים בדוח שנתי',
    when: 'עד שש שנים אחרי שנת המס (בשנת 2026: על השנים 2020 עד 2025)',
    formyTo: '/templates/form-135',
    formyLabel: 'מדריך ושאלון הכנה',
    aliases: ['135', 'החזר מס', 'דוח מקוצר', 'form 135'],
  },
  {
    code: 'טופס בל/250',
    title: 'מתן טיפול רפואי לנפגע בעבודה (שכיר)',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הפניה שהמעסיק ממלא, חותם עליה ונותן לעובד שכיר שנפגע בעבודה, גם בדרך הישירה לעבודה או ממנה. עם הטופס העובד פונה לקופת החולים שלו ומקבל טיפול על חשבון הביטוח הלאומי; לחדר מיון או לרופא הקרוב פונים רק לעזרה ראשונה דחופה. הטופס אינו תביעה לדמי פגיעה ואינו הכרה בפגיעה כפגיעה בעבודה.',
    audience: 'מעסיקים של עובד שנפגע בעבודה, והעובד',
    when: 'כשעובד נפגע בעבודה, ולא במקרה של מחלה רגילה',
    formyTo: '/templates/form-250',
    aliases: ['250', 'בל/250', 'BL250', 'BL/250', 'תאונת עבודה', 'טופס תאונת עבודה', 'הפניה לרופא', 'מתן טיפול רפואי', 'נפגע בעבודה', 'פגיעה בעבודה'],
  },
  {
    code: 'טופס 501',
    title: 'תביעת מעסיק להחזרת תגמולי מילואים',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'מעסיק ששילם לעובד את השכר בתקופת שירות המילואים תובע מהביטוח הלאומי את החזר תגמולי המילואים. מצרפים אישור של צה"ל על השירות: טופס 3010, או טופס 3021 שהעובד מקבל אצל קצין העיר.',
    audience: 'מעסיקים של עובדים ששירתו במילואים',
    when: 'אחרי שהמעסיק שילם לעובד את השכר על ימי המילואים',
    formyTo: '/templates/form-501',
    aliases: ['501', 'בל 501', 'תגמולי מילואים', 'החזר מילואים למעסיק'],
  },
  {
    code: 'טופס 1345',
    title: 'דיווח בעקבות חוות דעת של מומחה מס',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'דיווח לפי סעיף 131ד לפקודת מס הכנסה על חוות דעת כתובה וחתומה של מומחה מס, על חישוב המס, הפחתתו או מועד תשלומו, כשמתקיים בה אחד התנאים: שכר הטרחה תלוי ביתרון המס, או שזו חוות דעת בתוכן אחיד שניתנה לשלושה לפחות בתוך שנתיים, או שהוצעה בחובת סודיות. מדפיסים את הטופס, ממלאים ומצרפים לדוח השנתי המקוון.',
    audience: 'נישומים עם הכנסה של יותר מ-3 מיליון ₪ בשנת המס, בלי רווח הון, או עם רווח הון של יותר מ-1.5 מיליון ₪ כשחוות הדעת ניתנה בקשר אליו, ועוסקים שמחזור העסקאות שלהם מעל 3 מיליון ₪',
    when: 'עם הדוח השנתי. על חוות דעת שהתקבלה אחרי הגשת הדוח מדווחים תוך 60 יום מיום קבלתה, ובמע"מ, במכס ובמס קנייה תוך 60 יום מתום שנת המס',
    formyTo: '/templates/form-1345',
    aliases: ['1345', 'חוות דעת מומחה במס', 'סעיף 131ד'],
  },
  {
    code: 'טופס 1346',
    title: 'דיווח על נקיטת עמדה החייבת בדיווח',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'דיווח לפי סעיף 131ה לפקודת מס הכנסה על עמדה שסותרת עמדה שרשות המסים פרסמה, כשהיתרון ממנה עובר את הסף. במס הכנסה: יותר מ-5 מיליון ₪ בשנת מס, או יותר מ-10 מיליון ₪ בארבע שנות מס. במע"מ, במכס ובבלו: יותר מ-2 מיליון ₪ בשנה, או יותר מ-5 מיליון ₪ בארבע שנים.',
    audience: 'נישומים ועוסקים שנקטו עמדה שסותרת עמדה שפרסמה רשות המסים',
    when: 'במס הכנסה: עם הדוח השנתי המקוון או תוך 60 יום מהגשתו. במע"מ ובמכס: תוך 60 יום מתום שנת המס',
    formyTo: '/templates/form-1346',
    aliases: ['1346', 'עמדה חייבת בדיווח', 'סעיף 131ה'],
  },
  {
    code: 'טופס 5329',
    title: 'דוח פרטים אישיים והצהרה על מקורות הכנסה',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'דוח שבו מוסרים לרשות המסים פרטים אישיים ומצהירים על מקורות ההכנסה. מגישים אותו מי שרשות המסים דרשה ממנו, אחרי שנשלחה אליו מעטפת החזר, ומי שפותח תיק כדי לדווח על הכנסה כעצמאי, על העסקת עובדים או על השכרת נכס. מצרפים צילום דרכון, טופס 106, טופס 857 לשתי שנות המס האחרונות, ולפי המצב גם טופס 4435 או 4440. את הטופס המודפס מגישים בפנייה במערכת פניות הציבור, דרך מייצג מקושר, או בסניף בתור מראש.',
    audience: 'מי שפותח תיק במס הכנסה, ומי שרשות המסים דרשה ממנו להגיש',
    when: 'כשפותחים תיק, או אחרי שרשות המסים שלחה מעטפת החזר',
    formyTo: '/templates/form-5329',
    aliases: ['5329', 'דוח פרטים אישיים', 'פתיחת תיק במס הכנסה'],
  },
  {
    code: 'טופס 2542',
    title: 'בקשה לפטור מניכוי מס במקור או להקטנתו',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'בקשה לפטור מניכוי מס במקור, או להקטנתו, בתשלומים שבעל תיק במס הכנסה מקבל: למשל על שירותים ונכסים, עבודות בנייה, הרצאות או עמלות ביטוח. את הטופס מגישים מלא וחתום במשרד מס הכנסה שבו מתנהל התיק, בתור מראש. ההחלטה נקלטת במערכת אישורי ניכוי במקור, ואת האישור רואים ומדפיסים באתר רשות המסים: הוא לא נשלח בדואר.',
    audience: 'בעלי תיק במס הכנסה שחייבים בדוח שנתי, בעיקר עצמאים ובעלי עסקים',
    when: 'כשרוצים שהמשלמים ינכו פחות מס במקור, או לא ינכו בכלל. מבקשים את האישור לשנת מס מסוימת',
    formyTo: null,
    aliases: ['2542', 'פטור מניכוי במקור', 'אישור ניכוי במקור'],
  },
  {
    code: 'ייפוי כוח',
    title: 'בקשה לרישום מייצג מול רשות המסים (טופס 2279א)',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'ייפוי כוח שבו לקוח מסמיך מייצג, רואה חשבון, יועץ מס או עורך דין, לייצג אותו מול רשות המסים, כמייצג ראשי או נוסף. מייצג שמקושר למחשב רשות המסים מזין את הבקשה ביישום ייעודי. מייצג שאינו מקושר, אזרח או תאגיד מוסרים את הטופס חתום בחתימות מקור באחד ממשרדי הרשות.',
    audience: 'נישומים ומייצגים: רואי חשבון, יועצי מס ועורכי דין',
    when: 'כשמתחילים לעבוד עם מייצג חדש, או מוסיפים מייצג',
    formyTo: null,
    aliases: ['ייפוי כוח למייצג', '2279א', 'רישום ייצוג'],
  },
  {
    code: 'טופס 161',
    title: 'הודעה על פרישה מעבודה',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'הודעת המעסיק לרשות המסים על עובד שפרש, עם הסכומים והזכויות שהעמיד לו. מאז 1.1.2024 מדווחים בטופס 161 החדש, בשלושה חלקים: בחלק א המעסיק מודיע על הפרישה, בחלק ב העובד ממלא את הבחירות שלו לגבי מענקי הפרישה, ובחלק ג המעסיק מחשב, נותן הנחיות לקופות הגמל ודגשים לעובד. את הטופס המלא המעסיק מוסר לפקיד השומה ולעובד. אפשר לדווח גם במערכת הדיגיטלית לעזיבת מקום עבודה.',
    audience: 'מעסיקים של עובד שפרש, והעובד שממלא את חלק ב',
    when: 'כשהעובד פורש מהעבודה',
    formyTo: null,
    aliases: ['161', 'הודעה על פרישה', 'מענק פרישה', 'פיצויי פיטורים'],
  },
  {
    code: 'טופס 102',
    title: 'דיווח חודשי של מעסיק ותשלום דמי ביטוח לעובדים',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הדיווח הכללי החודשי של מעסיק לביטוח הלאומי על העובדים שלו, יחד עם תשלום דמי הביטוח בעבורם. מאז התיקון לסעיף 355 לחוק הביטוח הלאומי מדווחים באופן מקוון בלבד: באתר התשלומים של הביטוח הלאומי, מתוכנת השכר או דרך מייצג. טופס 102 מנייר משמש רק לתשלום, עם קוד דיווח 12.',
    audience: 'כל מעסיק של עובדים שכירים',
    when: 'עד ה-15 בכל חודש, על החודש הקודם',
    formyTo: null,
    aliases: ['102', 'דיווח חודשי מעסיק', 'דמי ביטוח לאומי'],
  },
  {
    code: 'טופס 126',
    title: 'דוח שנתי של מעסיק על משכורות ועל ניכויי מס',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'הדוח השנתי של מעסיק על המשכורות ששילם לעובדים ועל המס שניכה מהן, לפי סעיף 166(ב) לפקודת מס הכנסה. מגישים אותו באופן מקוון בלבד, באינטרנט או בפורטל המייצגים, ומאשרים את השידור במערכת אישור ההגשה של רשות המסים.',
    audience: 'כל מעסיק של עובדים שכירים',
    when: 'עד 30 באפריל שאחרי שנת המס',
    formyTo: null,
    aliases: ['126', 'דוח 126', 'דוח שנתי של מעסיק'],
  },
  {
    code: 'טופס 1301',
    title: 'דוח שנתי למס הכנסה ליחיד',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'הדוח השנתי למס הכנסה של יחיד. מגישים אותו בעלי תיק במס הכנסה, בעלי עסק שאינו חברה, שכירים שחייבים בדוח (למשל בגלל שכר גבוה) ומי שמבקש החזר מס ויש לו תיק. את הדוח מגישים באופן מקוון, ומי שפטור מדוח מקוון יכול להגיש את הטופס דרך מערכת פניות הציבור. שכיר שאינו חייב בדוח ומבקש החזר מס מגיש טופס 135.',
    audience: 'בעלי עסק, שכירים שחייבים בדוח ובעלי תיק במס הכנסה',
    when: 'במועד שרשות המסים מפרסמת לכל שנת מס. על שנת 2025: עד 29.5.2026 בדוח שאינו מקוון, ועד 30.6.2026 בדוח מקוון',
    formyTo: null,
    aliases: ['1301', 'דוח שנתי', 'דוח מס שנתי', 'דוח עצמאי'],
  },
  {
    code: 'טופס 100',
    title: 'דיווח פרטני חודשי של מעסיק על השכר של כל עובד',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הדיווח החודשי שבו המעסיק מפרט לביטוח הלאומי את השכר של כל עובד (קובץ 100 חודשי). מכינים אותו במערכת השכר ומשדרים אותו באופן מקוון, יחד עם הדיווח הכללי בטופס 102. הביטוח הלאומי נעזר בנתונים האלה בתביעות של העובד: למשל, בתביעה לדמי אבטלה, אם המעסיק לא שידר את טופס 100, העובד מצרף אישור מעסיק או תלושי שכר.',
    audience: 'כל מעסיק של עובדים שכירים, ומשלמי פנסיה מוקדמת',
    when: 'עד ה-15 בכל חודש, על החודש הקודם',
    formyTo: null,
    aliases: ['100', 'קובץ 100', 'דיווח פרטני חודשי', 'שידור טופס 100'],
  },
  {
    code: 'טופס 1514',
    title: 'אישור המעסיק על תקופת ההעסקה והשכר',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'אישור שבו המעסיק מציין את תקופת העבודה, את הסיבה להפסקת העבודה ואת השכר של עובד שהגיש תביעה, למשל לדמי אבטלה. הביטוח הלאומי שולח אותו למעסיק בעקבות התביעה, ואפשר גם להוריד אותו מאתר הביטוח הלאומי.',
    audience: 'מעסיקים של עובד שהגיש תביעה לביטוח הלאומי',
    when: 'כשהביטוח הלאומי מבקש אותו בעקבות תביעה של העובד',
    formyTo: null,
    aliases: ['1514', 'בל/1514', 'אישור מעסיק לאבטלה', 'form 1514'],
  },
  {
    code: 'תביעה לדמי אבטלה',
    title: 'תביעה לדמי אבטלה (בל/1500)',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'התביעה לדמי אבטלה מהביטוח הלאומי. רישום והתייצבות בשירות התעסוקה הם תנאי לקבלת דמי אבטלה, ומי שעוד לא נרשם יכול להירשם ולתבוע בטופס מקוון אחד. מצרפים תלושי שכר של 6 חודשי העבודה האחרונים ואישור מהמעסיק עם הסיבה להפסקת העבודה ותאריכה. אם המעסיק לא שידר את טופס 100, מצרפים גם אישור מעסיק על תקופת ההעסקה והשכר, או תלושי שכר של 12 מתוך 18 החודשים האחרונים.',
    audience: 'מי שהפסיק לעבוד כשכיר ונרשם בשירות התעסוקה',
    when: 'תוך 12 חודשים מהיום שבו התייצבו לראשונה בשירות התעסוקה',
    formyTo: null,
    aliases: ['בל/1500', 'אבטלה', 'דמי אבטלה'],
  },
].map((form, index) => {
  // Stable anchor IDs for in-page deep links and the JSON-LD ItemList URLs
  const numeric = form.code ? String(form.code).match(/\d+[א-ת]?/) : null
  const slugMap = {
    'ייפוי כוח': 'form-poa-representative',
    'תביעה לדמי אבטלה': 'form-unemployment-claim',
  }
  const fallback = slugMap[String(form.code || '').trim()] || `gov-form-${index + 1}`
  const anchorId = numeric ? `form-${numeric[0]}` : fallback
  const check = GOV_FORM_HUB_CHECKS[anchorId] || null
  return {
    ...form,
    anchorId,
    officialUrl: check?.officialUrl || null,
    checkLine: checkLineFor(check),
    guideTo: form.guideTo || guideByAnchor[anchorId] || null,
    calc: form.calc || calcByAnchor[anchorId] || null,
  }
})

const quickStats = [
  { value: governmentForms.length, label: 'טפסים נפוצים של רשות המסים והביטוח הלאומי, בכל כרטיס קישור למקור הרשמי ותאריך בדיקה' },
  { value: governmentForms.filter((form) => form.formyTo).length, label: 'מהם עם עמוד משלים ב-Formy: הסבר, ולחלקם תבנית או ערכה' },
]

// Group forms by authority for the "by authority" section (entity coverage)
const authorityMeta = {
  tax: {
    name: 'רשות המסים בישראל',
    description: 'טפסי מס הכנסה: כרטיס עובד (101), אישור שנתי על משכורת (106), תיאום מס (116), נקודות זיכוי לתואר (119), בקשה להחזר מס (135), דיווחים לפי סעיפים 131ד ו-131ה (1345, 1346), דוח פרטים אישיים (5329), פטור מניכוי במקור (2542), רישום מייצג (2279א), הודעה על פרישה (161), דוח שנתי של מעסיק (126) ודוח שנתי ליחיד (1301).',
    homepage: 'https://www.gov.il/he/departments/israel_tax_authority',
    icon: 'i-lucide:landmark',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
  },
  btl: {
    name: 'הביטוח הלאומי',
    description: 'טפסים של הביטוח הלאומי: הפניה לטיפול רפואי לנפגע בעבודה (בל/250), תביעת מעסיק להחזרת תגמולי מילואים (501), הדיווח החודשי של המעסיק (102 ו-100), אישור מעסיק על תקופת ההעסקה והשכר (1514) ותביעה לדמי אבטלה (בל/1500).',
    homepage: 'https://www.btl.gov.il/',
    icon: 'i-lucide:heart-pulse',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
  },
}

const formsByAuthority = computed(() => {
  const order = ['tax', 'btl']
  return order
    .map((key) => {
      const meta = authorityMeta[key]
      const forms = governmentForms.filter((f) => f.authorityKey === key)
      return forms.length ? { key, ...meta, forms } : null
    })
    .filter(Boolean)
})

// Explainer guides: every gov-form how-to/explained guide, linked from the hub
// (completes the hub <-> blog reciprocal).
const explainerGuides = [
  {
    key: 'tax',
    name: 'מדריכי מס הכנסה ושכר',
    description: 'מדריכים לטפסים של רשות המסים: כרטיס עובד, תיאום מס, נקודות זיכוי ופרישה מעבודה.',
    icon: 'i-lucide:landmark',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    guides: [
      { to: '/blog/form-101-explained', title: 'מה זה טופס 101', description: 'מי ממלא את כרטיס העובד ומתי, כמה שווה נקודת זיכוי ב-2026 ומה ההבדל מטופס 106.' },
      { to: '/blog/form-106-explained', title: 'טופס 106: אישור שנתי לעובד', description: 'מה כתוב בטופס 106, מתי המעסיק נותן אותו ולמה צריך אותו בבקשה להחזר מס.' },
      { to: '/blog/form-116-explained', title: 'טופס 116 ותיאום מס', description: 'מתי צריך תיאום מס, ההבדל בין 116 ל-101 ומה עושים כשיש כמה מקורות הכנסה.' },
      { to: '/blog/form-119-explained', title: 'טופס 119: נקודות זיכוי לתואר', description: 'נקודות זיכוי על תואר אקדמי או על לימודי מקצוע: מי זכאי, כמה נקודות ולכמה שנים, ואיך מבקשים.' },
      { to: '/tools/tax-credit-points-calculator', title: 'מחשבון נקודות זיכוי', description: 'כמה נקודות זיכוי מגיעות לכם לפי טופס 101, ומה השווי שלהן בשקלים.' },
      { to: '/blog/form-161-explained', title: 'טופס 161: הודעה על פרישה מעבודה', description: 'מה המעסיק מדווח כשעובד פורש, ומה העובד ממלא בטופס לגבי מענקי הפרישה.' },
    ],
  },
  {
    key: 'btl',
    name: 'מדריכי ביטוח לאומי ותעסוקה',
    description: 'מדריכים לטפסים של הביטוח הלאומי: הדיווח החודשי של המעסיק, מילואים ודמי אבטלה.',
    icon: 'i-lucide:heart-pulse',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    guides: [
      { to: '/blog/form-100-explained', title: 'טופס 100: הדיווח הפרטני של המעסיק', description: 'הדיווח החודשי שבו המעסיק מפרט לביטוח הלאומי את השכר של כל עובד, ולמה הוא חשוב בתביעות של העובד.' },
      { to: '/blog/form-501-explained', title: 'טופס 501: תגמולי מילואים', description: 'תביעת המעסיק להחזר תגמולי מילואים מהביטוח הלאומי: מי מגיש, מה מצרפים ואיך.' },
      { to: '/blog/form-1514-explained', title: 'טופס 1514: אישור מעסיק על תקופת ההעסקה והשכר', description: 'האישור שהביטוח הלאומי מבקש מהמעסיק אחרי שעובד הגיש תביעה: מה ממלאים בו ומתי.' },
      { to: '/blog/form-1500-explained', title: 'טופס 1500: תביעה לדמי אבטלה', description: 'איך מגישים את התביעה לדמי אבטלה: בטופס המקוון, בטופס המשולב שהוא גם רישום ראשוני לשירות התעסוקה או בטופס ידני, ואילו מסמכים מצרפים אליה.' },
    ],
  },
]

// Comparison table: a printable PDF vs a form you build in Formy for your own process.
// Formy cells must stay verifiable in code; no unnamed-competitor column.
const comparisonRows = [
  {
    feature: 'מילוי מהנייד בעברית מלאה',
    pdf: 'דורש הדפסה, חתימה ביד וסריקה, ולא נוח בנייד',
    formy: 'מילוי מהנייד עם RTL מלא, מקלדת מספרים לשדות מספריים וולידציה בעברית',
  },
  {
    feature: 'התאמה אישית של הטופס (לוגו, שדות, לוגיקה)',
    pdf: 'אין, הטופס קבוע',
    formy: 'מוסיפים שדות, לוגו, מיתוג ותנאי הצגה (Conditional Logic)',
  },
  {
    feature: 'חתימה',
    pdf: 'חתימה ביד על נייר',
    formy: 'חתימה על המסך באצבע או בעכבר, שנשמרת ב-PDF של ההגשה עם מועד השליחה לפי שעון השרת',
  },
  {
    feature: 'הפקת PDF בעברית מסודר',
    pdf: 'הטופס המקורי כפי שהוא',
    formy: 'PDF בעברית מכל הגשה, עם לוגו הארגון',
  },
  {
    feature: 'חיבור ל-Google Sheets, ל-Slack ולמערכות אחרות',
    pdf: 'אין',
    formy: 'Google Sheets, Webhooks ו-Make בכל מסלול, Slack מ-Basic; Notion דרך Webhook או מערכת מתווכת',
  },
  {
    feature: 'שמירת תיק לקוח ודוחות',
    pdf: 'תיוק ידני של קובצי PDF במחשב או במייל',
    formy: 'כל ההגשות במקום אחד, עם סינון וייצוא ל-CSV',
  },
  {
    feature: 'נגישות',
    pdf: 'תלוי בקובץ ובתיוג שלו',
    formy: 'בסיס נגישות: RTL, תוויות לשדות וניווט במקלדת. את הטופס הסופי בודקים לפני פרסום',
  },
  {
    feature: 'מחיר',
    pdf: '0₪ אבל דורש הדפסה, סריקה ותיוק ידני',
    formy: 'יש מסלול Free; המסלולים בתשלום מחויבים בשקלים',
  },
]

// Glossary: entity coverage for AEO / GEO (AI Overviews)
const glossaryTerms = [
  { term: 'תיאום מס', definition: 'בקשה מרשות המסים לקבוע את המס שכל מעסיק או משלם מנכה כשיש יותר ממקור הכנסה אחד, או להקלה בחישוב המס. עורכים אותו במערכת המקוונת לתיאום מס, ואת האישורים נותנים למעסיקים או למשלמים.' },
  { term: 'נקודות זיכוי', definition: 'נקודות שמפחיתות את המס שמשלמים. חלקן ניתנות לכל תושב ישראל, וחלקן לפי מצב אישי: ילדים, עלייה לישראל, שחרור משירות צבאי או לאומי, או סיום תואר אקדמי או לימודי מקצוע (טופס 119). מבקשים אותן בטופס 101 או בתיאום מס.' },
  { term: 'ייפוי כוח למייצג', definition: 'הסמכה של רואה חשבון, יועץ מס או עורך דין לייצג נישום מול רשות המסים, כמייצג ראשי או נוסף. מייצג מקושר מזין את הבקשה ביישום ייעודי; אחרים מוסרים במשרד של הרשות את טופס 2279א חתום בחתימות מקור.' },
  { term: 'החזר מס לשכיר', definition: 'החזר של מס שנוכה ביתר. שכיר שאינו חייב בדוח שנתי מבקש אותו בטופס 135, באופן מקוון או בטופס מודפס, עד שש שנים אחורה. מי שחייב בדוח שנתי מבקש אותו בדוח עצמו, בטופס 1301.' },
  { term: 'פיצויי פיטורים ומענקי פרישה', definition: 'הסכומים שעובד מקבל כשהוא פורש מעבודה. המעסיק מדווח עליהם בטופס 161: הוא ממלא את חלקים א ו-ג, והעובד ממלא בחלק ב את הבחירות שלו לגבי המענקים.' },
  { term: 'דמי אבטלה', definition: 'גמלה מהביטוח הלאומי למי שהפסיק לעבוד כשכיר. רישום והתייצבות בשירות התעסוקה הם תנאי לקבלתה, ואת התביעה מגישים תוך 12 חודשים מההתייצבות הראשונה.' },
  { term: 'חוות דעת של מומחה מס', definition: 'חוות דעת כתובה וחתומה של מומחה מס על חישוב המס, הפחתתו או מועד תשלומו. כשמתקיים בה אחד התנאים שבסעיף 131ד לפקודת מס הכנסה, למשל שכר טרחה שתלוי ביתרון המס, ומי שקיבל אותה עובר את הספים, מדווחים עליה בטופס 1345.' },
  { term: 'עמדה חייבת בדיווח', definition: 'עמדה שנישום נוקט בניגוד לעמדה שרשות המסים פרסמה. לפי סעיף 131ה לפקודת מס הכנסה מדווחים עליה בטופס 1346 כשהיתרון ממנה עובר את הסף: במס הכנסה, יותר מ-5 מיליון ₪ בשנת מס או יותר מ-10 מיליון ₪ בארבע שנות מס.' },
  { term: 'ניכוי מס במקור', definition: 'מס שהמשלם מנכה מהתשלום ומעביר לרשות המסים. בעל תיק שחייב בדוח שנתי יכול לבקש פטור מהניכוי או הקטנה שלו בטופס 2542.' },
  { term: 'תקן ישראלי 5568', definition: 'תקן הנגישות הישראלי לתכנים באינטרנט, המבוסס על הנחיות WCAG ברמה AA.' },
  { term: 'gov.il', definition: 'אתר הממשלה הרשמי של מדינת ישראל, שבו מתפרסמים עמודי השירות והטפסים של רשות המסים. את הטפסים של הביטוח הלאומי מפרסם אתר הביטוח הלאומי, btl.gov.il. כל קישור "למקור הרשמי" במאגר מוביל לאחד משני האתרים.' },
]

// People Also Ask: long-tail SERP coverage in Hebrew
const peopleAlsoAsk = [
  {
    question: 'איפה אפשר להוריד טופס 101 חדש לשנה הנוכחית?',
    answer: 'הטופס הרשמי זמין באתר רשות המסים: gov.il/he/service/itc101. בעמוד טופס 101 של Formy יש קישור ישיר ל-PDF הרשמי, בחינם וללא הרשמה. על הקובץ לא מודפסת שנת מס, ואת השנה רושמים בטופס. Formy אינה מערכת מאושרת לטופס 101 אלקטרוני; אם המעסיק עובד עם מערכת כזו, הוא ישלח קישור ממנה.',
  },
  {
    question: 'מה ההבדל בין טופס 101 לטופס 116?',
    answer: 'טופס 101 (כרטיס עובד) הוא הצהרה שנתית של עובד למעסיק על פרטים אישיים והכנסות לצורך ניכוי מס במקור. טופס 116 הוא בקשה לרשות המסים להקלה ולתיאום בחישוב ניכויי המס, למי שיש לו יותר ממקור הכנסה אחד או זכאות להקלה. את התיאום אפשר לערוך גם במערכת המקוונת של רשות המסים, ואת אישורי התיאום שמתקבלים מוסרים למעסיקים או למשלמים.',
  },
  {
    question: 'איך מבקשים החזר מס לשכיר?',
    answer: 'שכיר שאינו חייב בדוח שנתי מבקש החזר מס בטופס 135. מאז שנת המס 2019 אפשר להגיש את הבקשה ואת המסמכים באופן מקוון מלא; אפשר גם להדפיס את טופס 135 של אותה שנה ולהגיש אותו דרך מערכת פניות הציבור או במשרד של מס הכנסה. מבקשים עד שש שנים אחורה, ומצרפים טופסי 106 מכל מקומות העבודה ומהפנסיה ואת האישורים על הזיכויים שמבקשים. מי שחייב בדוח שנתי מבקש את ההחזר בדוח עצמו, בטופס 1301.',
  },
  {
    question: 'מה זה טופס 161 ולמה צריך אותו?',
    answer: 'טופס 161 הוא ההודעה של המעסיק לרשות המסים על עובד שפרש מעבודה, עם הסכומים והזכויות שהעמיד לו. מאז 1.1.2024 יש טופס 161 חדש בשלושה חלקים: בחלק א המעסיק מודיע על הפרישה, בחלק ב העובד ממלא את הבחירות שלו לגבי מענקי הפרישה, ובחלק ג המעסיק מחשב, נותן הנחיות לקופות הגמל ודגשים לעובד. את הטופס המלא המעסיק מוסר לפקיד השומה ולעובד.',
  },
  {
    question: 'איך פותחים תיק במס הכנסה בלי להגיע לסניף?',
    answer: 'מי שפותח תיק כדי לדווח על הכנסה כעצמאי, על העסקת עובדים או על השכרת נכס מגיש דוח פרטים אישיים, טופס 5329. אפשר להדפיס את הטופס, למלא אותו ולצרף אותו לפנייה במערכת פניות הציבור של רשות המסים, או להגיש אותו דרך מייצג מקושר: רואה חשבון, עורך דין או יועץ מס. אפשר גם להגיש אותו בסניף שבו מתנהל התיק, בתור מראש.',
  },
  {
    question: 'האם חתימה דיגיטלית בטופס מתקבלת ברשויות?',
    answer: 'זה תלוי בחיקוק שדורש את החתימה ובגוף המקבל. לפי סעיף 2 לחוק חתימה אלקטרונית, התשס"א-2001, כשחיקוק דורש חתימה על מסמך, אפשר לקיים את הדרישה במסמך אלקטרוני בחתימה אלקטרונית מאושרת, או בחתימה אלקטרונית אחרת אם מתקיימות בה, ברמת ודאות מספקת, התכליות של דרישת החתימה. לסוגי המסמכים שבתוספת הראשונה לחוק יש כללים מיוחדים, ולחלקם חתימה אלקטרונית לא מספיקה. חתימה אלקטרונית מאושרת דורשת תעודה מגורם מאשר רשום, ו-Formy לא מנפיקה תעודה כזו. ולטפסים שבמאגר יש דרך הגשה משלהם: למשל, את טופס 2279א לרישום מייצג מוסרים במשרד של רשות המסים בחתימות מקור.',
  },
  {
    question: 'איך ממלאים טופס 119 (תואר אקדמי) ומקבלים זיכוי?',
    answer: 'ממלאים את טופס 119 ומצרפים את האישור על הזכאות לתואר או על סיום לימודי המקצוע. את ההטבה מקבלים בצירוף הטופס לטופס 101 אצל המעסיק, או בתיאום מס במערכת המקוונת. מי שסיים מ-2023 מקבל על תואר ראשון נקודה אחת עד 3 שנים, ועל תואר שני חצי נקודה עד שנתיים. ההטבה מתחילה בשנת המס שאחרי סיום הלימודים, ומבקשים אותה בנפרד לכל שנה. על שנים קודמות אפשר לבקש החזר מס, עד שש שנים אחורה.',
  },
]

const form101Bullets = [
  'קישור ישיר ל-PDF הרשמי של רשות המסים, בחינם וללא הרשמה.',
  'הסבר על חלקי הטופס, המסמכים לצירוף ומועדי ההגשה, עם הפניה למקור הרשמי.',
  'על ה-PDF לא מודפסת שנת מס: החותמת 11.2025 היא מהדורת הקובץ, ואת השנה רושמים בטופס.',
  'Formy אינה מערכת מאושרת לטופס 101 אלקטרוני, אינה ממירה אותו לטופס דיגיטלי ואינה שולחת אותו לרשות המסים.',
  'למעסיקים: פרטי עובד חדש, הסכם עבודה, אישור נהלים ומסירת ציוד, כל אחד כטופס נפרד ב-Formy.',
]

const form101QuickFacts = [
  { label: 'מספר רשמי', value: 'טופס 101: כרטיס עובד של רשות המסים' },
  { label: 'מי מגיש', value: 'כל שכיר או מקבל פנסיה בישראל מול הגוף המשלם' },
  { label: 'מתי', value: 'תוך 7 ימים מתחילת העבודה, ומחדש בתחילת כל שנת מס' },
  { label: 'מקור רשמי', value: 'gov.il / רשות המסים בישראל' },
]

const workflowSteps = [
  {
    title: 'בוחרים תבנית או מתחילים מאפס',
    description: 'מתחילים מתבנית קיימת, למשל קליטת עובד חדש או איסוף מסמכים מלקוח, או בונים טופס חדש. אפשר להעלות לוגו ולהתאים את המיתוג של הארגון.',
  },
  {
    title: 'מתאימים לארגון שלכם',
    description: 'מוסיפים שדות, מסירים שדות שלא רלוונטיים ומגדירים תנאי הצגה (Conditional Logic), כדי שהממלא יראה רק את מה שנוגע אליו.',
  },
  {
    title: 'משתפים בקישור או מטמיעים',
    description: 'שולחים לעובד או ללקוח קישור קצר בוואטסאפ או במייל, או מטמיעים את הטופס באתר של הארגון, ב-WordPress, ב-Wix או ב-Shopify.',
  },
  {
    title: 'מקבלים את ההגשות',
    description: 'הממלא חותם על המסך ושולח. אתם רואים את ההגשות ב-Formy, מפיקים PDF מכל הגשה ומעבירים את הנתונים ל-Google Sheets או ל-Webhook.',
  },
]

const useCases = [
  {
    label: 'מחלקות שכר ומשאבי אנוש',
    description: 'טפסי קליטה לעובד חדש, הסכמי עבודה ואישורי נהלים בעברית, ובמאגר הסבר על הטפסים שהמעסיק מגיש: 102, 126, 161 ו-501. את טופס 101 עצמו ממלאים בטופס הרשמי או במערכת שרשות המסים אישרה.',
  },
  {
    label: 'רואי חשבון ויועצי מס',
    description: 'המאגר מסביר מה כל טופס ומקשר למקור הרשמי. ב-Formy אפשר לבנות שאלון שאוסף מהלקוח פרטים ומסמכים לפני תיאום מס, בקשה להחזר מס או דוח שנתי. את הטופס הרשמי מגישים בדרך שהרשות קבעה.',
  },
  {
    label: 'משרדי עורכי דין',
    description: 'שאלוני קליטה, הסכמי שכר טרחה והצהרות שהלקוח ממלא וחותם עליהם מהנייד. ייפוי כוח למייצג מול רשות המסים נרשם בדרך שהרשות קבעה, בטופס 2279א.',
  },
  {
    label: 'מנהלי תפעול בעסקים קטנים ובינוניים',
    description: 'טפסים לאיסוף מידע ומסמכים מספקים, מלקוחות ומעובדים, בעברית ובלי נייר.',
  },
  {
    label: 'עמותות ומלכ"רים',
    description: 'איסוף טפסים מתורמים, מתנדבים ומקבלי שירות, כולל הצהרות והסכמות לפי חוק הגנת הפרטיות.',
  },
  {
    label: 'עובדים ויחידים',
    description: 'מי שצריך להבין טופס לפני שהוא ממלא אותו: מה הטופס, מי מגיש ומתי, וקישור לעמוד הרשמי שבו ממלאים או מורידים אותו.',
  },
]

const relatedTemplates = [
  {
    to: '/templates/form-101',
    title: 'טופס 101 להדפסה: PDF רשמי',
    description: 'קישור ל-PDF הרשמי של רשות המסים, הסבר על חלקי הטופס וערכת קליטה למעסיקים. Formy אינה מערכת 101 מאושרת.',
    icon: 'i-lucide:id-card',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
  },
  {
    to: '/templates/form-119',
    title: 'תבנית טופס 119: נקודות זיכוי לתואר',
    description: 'בקשה לנקודות זיכוי לבעלי תואר אקדמי או תעודת מקצוע, שמצרפים לטופס 101 או לתיאום מס.',
    icon: 'i-lucide:graduation-cap',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
  },
  {
    to: '/templates/form-250',
    title: 'תבנית בל/250: נפגע בעבודה',
    description: 'הפניה לטיפול רפואי לעובד שכיר שנפגע בעבודה, שהמעסיק ממלא וחותם עליה.',
    icon: 'i-lucide:hard-hat',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
  },
  {
    to: '/templates/form-1345',
    title: 'תבנית טופס 1345: חוות דעת מומחה',
    description: 'דיווח לרשות המסים לפי סעיף 131ד על הסתמכות על חוות דעת של מומחה מס.',
    icon: 'i-lucide:file-check',
    accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
  },
  {
    to: '/templates/form-1346',
    title: 'תבנית טופס 1346: עמדה חייבת בדיווח',
    description: 'דיווח לפי סעיף 131ה על נקיטת עמדה שסותרת עמדה שפרסמה רשות המסים.',
    icon: 'i-lucide:file-warning',
    accentClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100',
  },
  {
    to: '/templates/form-501',
    title: 'תבנית טופס 501: החזר תגמולי מילואים',
    description: 'תביעת מעסיק להחזר תגמולי מילואים מהביטוח הלאומי, עם אישור צה"ל על השירות (טופס 3010 או 3021).',
    icon: 'i-lucide:shield-check',
    accentClass: 'bg-teal-50 text-teal-700 ring-1 ring-teal-100',
  },
  {
    to: '/templates/form-116',
    title: 'תבנית טופס 116: בקשה לתיאום מס',
    description: 'בקשה לתיאום והקלה בניכוי מס במקור למי שיש לו יותר ממקור הכנסה אחד.',
    icon: 'i-lucide:calculator',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
  },
  {
    to: '/templates/form-5329',
    title: 'תבנית טופס 5329: דוח פרטים אישיים',
    description: 'דוח פרטים אישיים והצהרה על מקורות הכנסה, למי שפותח תיק במס הכנסה או שרשות המסים דרשה ממנו.',
    icon: 'i-lucide:clipboard-list',
    accentClass: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100',
  },
  {
    to: '/features/hebrew-rtl-forms',
    title: 'טפסים בעברית מלאה (RTL)',
    description: 'יישור מימין לשמאל, ולידציה לישראל ומקלדת מספרים, בלי תוספים.',
    icon: 'i-lucide:languages',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
  },
  {
    to: '/features/digital-signature',
    title: 'חתימה דיגיטלית בטפסים',
    description: 'חתימה על המסך באצבע או בעכבר. לצד כל חתימה נשמרים המועד לפי שעון השרת, כתובת ה-IP והדפדפן.',
    icon: 'i-lucide:signature',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
  },
  {
    to: '/features/pdf-export',
    title: 'ייצוא PDF מטפסים',
    description: 'הפקת PDF מסודר בעברית מכל הגשה, עם לוגו הארגון.',
    icon: 'i-lucide:file-text',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
  },
  {
    to: '/features/conditional-logic',
    title: 'תנאי הצגה (Conditional Logic)',
    description: 'מציגים לממלא רק את השדות שרלוונטיים לפי התשובות שלו, והטופס מתקצר.',
    icon: 'i-lucide:git-branch',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
  },
  {
    to: '/features/google-sheets-integration',
    title: 'אינטגרציה ל-Google Sheets',
    description: 'כל הגשה נשלחת אוטומטית לגיליון Google Sheets שלכם.',
    icon: 'i-lucide:sheet',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
  },
  {
    to: '/features/accessibility',
    title: 'נגישות טפסים ותקן 5568',
    description: 'מה Formy נותנת כבסיס, ומה בודקים בטופס הסופי לפני פרסום.',
    icon: 'i-lucide:accessibility',
    accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
  },
  {
    to: '/features/privacy-compliance',
    title: 'פרטיות לפי חוק הישראלי ו-GDPR',
    description: 'הצפנה, ניהול הרשאות, יומן פעולות פנימי ומחיקה לפי בקשת ממלא.',
    icon: 'i-lucide:shield-check',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
  },
  {
    to: { name: 'templates', state: { ref: 'israeli_government_forms_related' } },
    title: 'לכל מאגר התבניות',
    description: 'תבניות לטפסים, סקרים, רישומים ותהליכים בעברית, לשימוש בחינם.',
    icon: 'i-lucide:layout-grid',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
  },
]

const faqItems = [
  {
    question: 'האם Formy היא אתר ממשלתי או חלק מרשות המסים?',
    answer: 'לא. Formy היא מערכת פרטית ליצירת טפסים דיגיטליים, ולא גוף ממשלתי. במאגר ריכזנו טפסים נפוצים של רשות המסים והביטוח הלאומי, עם קישור לעמוד של כל טופס באתר הרשמי. לבדיקת זכאות, לנוסח העדכני של הטופס ולדרך ההגשה פונים למקור הרשמי או לאיש מקצוע.',
  },
  {
    question: 'אפשר לבנות ב-Formy טופס שמבוסס על טופס ממשלתי?',
    answer: 'אפשר לבנות ב-Formy טופס משלכם שאוסף את אותם פרטים, למשל שאלון הכנה ללקוח לפני שממלאים איתו טופס רשמי: מוסיפים שדות, ולידציה לתעודת זהות, לטלפון ולמייל, ושדה חתימה, ומגדירים מי מקבל את ההגשות. טופס כזה לא מחליף את הטופס הממשלתי: את הטופס הרשמי מגישים בדרך שהרשות קבעה, ואת טופס 101 ממלאים רק בטופס הרשמי או במערכת שרשות המסים אישרה.',
  },
  {
    question: 'האם החתימה בטופס של Formy נחשבת חתימה קבילה?',
    answer: 'בטופס של Formy הממלא חותם על המסך באצבע או בעכבר, והחתימה נשמרת בהגשה יחד עם כתובת ה-IP, הדפדפן והמועד לפי שעון השרת, שאינו חותמת זמן של רשות חותמות זמן. סעיף 3(א) לחוק חתימה אלקטרונית, התשס"א-2001, קובע שקבילותה של חתימה לא תישלל רק משום שהיא אלקטרונית. כשחיקוק דורש חתימה, סעיף 2 לחוק קובע מתי חתימה אלקטרונית מספיקה: חתימה אלקטרונית מאושרת, שדורשת תעודה מגורם מאשר רשום, או חתימה אחרת אם מתקיימות בה תכליות דרישת החתימה ברמת ודאות מספקת. לחלק מסוגי המסמכים יש כללים מיוחדים בתוספת הראשונה לחוק. Formy לא מנפיקה תעודה אלקטרונית, ולכן כשנדרשת חתימה מאושרת, או כשהרשות קבעה דרך הגשה משלה, החתימה ב-Formy לא תחליף אותה.',
  },
  {
    question: 'איפה אפשר למצוא את הטופס הרשמי באתר הממשלה?',
    answer: 'בכל כרטיס במאגר יש כפתור "למקור הרשמי", שמוביל לעמוד הטופס באתר רשות המסים ב-gov.il או באתר הביטוח הלאומי. מתחת לכפתורים מופיעים גרסת הטופס, כשיש לו מהדורה מודפסת, והתאריך שבו בדקנו את הכרטיס מול המקור. אם הרשות עדכנה את הטופס מאז, ההנחיה שלה גוברת.',
  },
  {
    question: 'מה עם נגישות הטופס לפי החוק הישראלי?',
    answer: 'Formy נותנת בסיס נגישות: RTL, תוויות לשדות, הודעות שגיאה בטקסט וניווט במקלדת ברכיבי הליבה. זה לא אישור עמידה בתקן ישראלי 5568: את הטופס הסופי, עם התוכן, הצבעים וההטמעה שלו, בודקים לפני פרסום. אפשר להוסיף לטופס קישור להצהרת הנגישות של הארגון ולשנות צבעים וגודל טקסט.',
  },
  {
    question: 'מי רואה את הנתונים שמולאו בטופס?',
    answer: 'הנתונים נשלחים מוצפנים לשרתי Formy ונגישים רק למי שיצר את הטופס ולמי שקיבל הרשאה במרחב העבודה. אפשר להגדיר מי מקבל התראה במייל, להפנות את ההגשות ל-Google Sheets פרטי, לחבר אוטומציה ב-Make או ל-Webhook של המערכת הפנימית של הארגון. מ-Lite אפשר לשלוח גם לממלא עותק של ההגשה במייל.',
  },
  {
    question: 'האם אפשר למחוק נתונים של ממלא לפי בקשתו?',
    answer: 'כן. במסך ההגשות אפשר למחוק הגשה ספציפית או לייצא את כל הנתונים של אדם שביקש זאת, בהתאם לזכויות לפי חוק הגנת הפרטיות הישראלי ו-GDPR.',
  },
  {
    question: 'אפשר להשתמש בזה בחינם?',
    answer: 'כן. אפשר להתחיל בחינם וליצור טפסים בעברית מלאה. לייט מגדיל את מכסת המסמכים החתומים ומסיר מיתוג, בייסיק מוסיף מעקב IP, חיבור ל-Slack והזמנת חברי צוות, ופרו מוסיף סביבות עבודה מרובות. החיוב בשקלים.',
  },
]

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  keywords: seoKeywords,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: () => `${appName.value}: מאגר טפסים ממשלתיים נפוצים עם קישור למקור הרשמי`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'תבניות', url: '/templates' },
    { name: 'מאגר טפסים ממשלתיים', url: '/templates/israeli-government-forms' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'gov-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription.value,
        headline: 'מאגר טפסים ממשלתיים נפוצים: מה כל טופס, מי מגיש וקישור למקור הרשמי',
        inLanguage: 'he-IL',
        datePublished: datePublishedIso,
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: heroImageObject.value,
        about: [
          { '@type': 'Thing', name: 'טפסים ממשלתיים' },
          { '@type': 'Thing', name: 'טופס 101' },
          { '@type': 'Thing', name: 'רשות המסים' },
          { '@type': 'Thing', name: 'ביטוח לאומי' },
        ],
        mentions: [
          {
            '@type': 'GovernmentOrganization',
            name: 'רשות המסים בישראל',
            url: 'https://www.gov.il/he/departments/israel_tax_authority',
          },
          {
            '@type': 'GovernmentOrganization',
            name: 'הביטוח הלאומי',
            alternateName: 'המוסד לביטוח לאומי',
            url: 'https://www.btl.gov.il/',
          },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#forms-list` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-article-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Article',
        '@id': `${canonicalUrl.value}#article`,
        headline: 'מאגר טפסים ממשלתיים נפוצים בישראל: רשות המסים והביטוח הלאומי',
        description: seoDescription.value,
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
        image: heroImageObject.value,
        datePublished: datePublishedIso,
        dateModified: lastUpdatedIso,
        articleSection: 'טפסים ממשלתיים',
        keywords: seoKeywords,
        author: authorPersonJsonLd(TOMER_GAL, seoOrigin.value, { image: 'avatar' }),
        publisher: seoOrigin.value
          ? { '@id': `${seoOrigin.value}/#organization` }
          : { '@type': 'Organization', name: appName.value },
        isPartOf: { '@id': `${canonicalUrl.value}#webpage` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-softwareapp-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': `${seoOrigin.value || canonicalUrl.value}#software`,
        name: appName.value,
        url: seoOrigin.value || canonicalUrl.value,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: ['he-IL', 'en'],
        description: `${appName.value}: מערכת בעברית ליצירת טפסים דיגיטליים, עם חתימה על המסך וייצוא PDF.`,
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
        },
        featureList: [
          'טפסים בעברית מלאה (RTL)',
          'חתימה דיגיטלית',
          'ייצוא PDF',
          'אינטגרציה ל-Google Sheets',
          'תנאי הצגה (Conditional Logic)',
          'בסיס נגישות לטפסים בעברית',
        ],
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#forms-list`,
        name: 'מאגר טפסים ממשלתיים נפוצים',
        itemListOrder: 'https://schema.org/ItemListOrderAscending',
        numberOfItems: governmentForms.length,
        itemListElement: governmentForms.map((form, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: `${form.code}: ${form.title}`,
          description: form.summary,
          url: form.formyTo
            ? (seoOrigin.value ? `${seoOrigin.value}${form.formyTo}` : form.formyTo)
            : `${canonicalUrl.value}#${form.anchorId}`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-guides-jsonld',
      innerHTML: computed(() => {
        const guides = explainerGuides.flatMap((group) => group.guides)
        return JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          '@id': `${canonicalUrl.value}#guides-list`,
          name: 'מדריכים לטפסים ממשלתיים בישראל',
          inLanguage: 'he-IL',
          itemListOrder: 'https://schema.org/ItemListOrderAscending',
          numberOfItems: guides.length,
          itemListElement: guides.map((guide, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: guide.title,
            description: guide.description,
            url: seoOrigin.value ? `${seoOrigin.value}${guide.to}` : guide.to,
          })),
        })
      }),
    },
    {
      type: 'application/ld+json',
      key: 'gov-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: `איך בונים טופס דיגיטלי משלכם ב-${appName.value}`,
        description: 'ארבעה שלבים לבניית טופס דיגיטלי בעברית לתהליכים שלכם, עם חתימה על המסך ושליחת ההגשות. את הטפסים הממשלתיים עצמם מגישים בדרך שהרשות קבעה.',
        inLanguage: 'he-IL',
        tool: [{ '@type': 'HowToTool', name: appName.value }],
        step: workflowSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.description,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: [...faqItems, ...peopleAlsoAsk].map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'gov-glossary-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'DefinedTermSet',
        '@id': `${canonicalUrl.value}#glossary`,
        name: 'מילון מונחים לטפסים ממשלתיים בישראל',
        inLanguage: 'he-IL',
        url: `${canonicalUrl.value}#glossary`,
        hasDefinedTerm: glossaryTerms.map((term, index) => ({
          '@type': 'DefinedTerm',
          '@id': `${canonicalUrl.value}#glossary-term-${index + 1}`,
          name: term.term,
          description: term.definition,
          inDefinedTermSet: `${canonicalUrl.value}#glossary`,
        })),
      })),
    },
  ],
})
</script>

<style scoped>
details > summary::-webkit-details-marker {
  display: none;
}
</style>
