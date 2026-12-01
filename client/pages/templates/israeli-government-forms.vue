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
            מאגר טפסים ממשלתיים · רשות המסים, הביטוח הלאומי ושירות התעסוקה
          </p>
          <h1
            id="gov-hero-heading"
            class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-5xl lg:text-6xl lg:leading-tight"
          >
            מאגר טפסים ממשלתיים נפוצים: מה כל טופס, מי מגיש וקישור למקור הרשמי
          </h1>
          <p class="mt-6 max-w-2xl text-pretty text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            ריכזנו {{ governmentForms.length }} טפסים נפוצים של רשות המסים, הביטוח הלאומי ושירות התעסוקה, מ<NuxtLink to="/templates/form-101" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">טופס 101</NuxtLink> שכל עובד ממלא ועד דוח 126 של המעסיק, הטפסים של פגיעה בעבודה ושל הפניית מתנדבים, והתביעה לדמי אבטלה. לכל טופס כתבנו למה הוא משמש, מי מגיש ומתי, וקישור לעמוד שלו באתר הרשמי. בכל כרטיס מופיע התאריך שבו בדקנו אותו מול המקור, ולטופס שיש לו מהדורה מודפסת גם גרסת הטופס שקראנו. אם יש פער בין הכרטיס לבין המקור הרשמי, המקור הרשמי קובע.
          </p>
          <!-- TLDR answer-first block (GEO/AI Overviews lift these first lines) -->
          <div
            id="tldr"
            class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
            aria-label="תקציר מהיר"
          >
            <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">תקציר מהיר</p>
            <p class="mt-2">
              <strong class="font-semibold text-ink-900">מאגר טפסים ממשלתיים בישראל</strong> כולל את הטפסים הנפוצים של רשות המסים (101, 106, 116, 119, 135, 1345, 1346, 5329, 2542, 2279א לרישום מייצג, 161, 126 ו-1301), של הביטוח הלאומי (250, 283, 284, 501, 102, קובץ 100, 126, 1514, תביעה לדמי אבטלה, 676, 699, 754, 6101, 672, 6127, 6124, 6134, 252, 253 וייפוי כוח למייצג) ושל שירות התעסוקה (טופס 53 לפרסום משרה). הם נדרשים בקליטת עובד, בתיאום מס ובהחזר מס, בפרישה מעבודה, בדיווחי המעסיק, בפתיחת תיק עצמאי ובתשלום דמי ביטוח, בפגיעה בעבודה, בהפניית מתנדבים ובתביעות מהביטוח הלאומי. בכל אחד מ-{{ governmentForms.length }} הכרטיסים כתוב למה הטופס משמש, מי מגיש ומתי, ויש קישור למקור הרשמי עם תאריך הבדיקה, ולטופס שיש לו מהדורה מודפסת גם גרסת הטופס. לחלק מהטפסים יש מדריך או עמוד משלים ב-{{ appName }}, ואת הטופס הרשמי עצמו מגישים בדרך שהרשות קבעה.
            </p>
          </div>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="primaryCta.to"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ primaryCta.label }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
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
            Formy אינה שירות ממשלתי ואינה תחליף לרשות המסים, לביטוח הלאומי או לשירות התעסוקה, אינה קשורה לגופים האלה ואינה מאושרת על ידם. המידע באתר הוא כללי בלבד, ולכל טופס ממשלתי מצורף קישור למקור הרשמי לבדיקה לפני הגשה (לטפסי הביטוח הלאומי: <a href="https://www.btl.gov.il/" target="_blank" rel="noopener nofollow" class="underline underline-offset-2 hover:text-brand-700">btl.gov.il</a>; לטופס של שירות התעסוקה: <a href="https://www.taasuka.gov.il/" target="_blank" rel="noopener nofollow" class="underline underline-offset-2 hover:text-brand-700">taasuka.gov.il</a>). טופס 135 ב-Formy הוא שאלון הכנה בלבד; בחירת הטופס הרשמי לשנת המס והגשת הבקשה נעשות בנפרד אצל רשות המסים.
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
            חלק מהטפסים במאגר כבר מוגשים במערכות מקוונות של הרשויות, כמו תיאום המס והבקשה להחזר מס, וחלקם עדיין טופס PDF שמדפיסים, חותמים ומוסרים. את הטופס הממשלתי עצמו מגישים רק בדרך שהרשות קבעה, וכל כרטיס מפנה אליה. מה ש-{{ appName }} כן נותנת הוא כלי לבנות טפסים דיגיטליים משלכם בעברית, לתהליכים שסביב הטפסים: קליטת עובד, איסוף מסמכים מלקוח (העלאת קבצים מ-Lite) לפני הגשה, או בקשה פנימית בארגון.
          </p>
        </div>
        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div
            v-for="prop in valueProps"
            :key="prop.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-lg', prop.accentClass]">
              <UIcon :name="prop.icon" class="h-5 w-5" aria-hidden="true" />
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

    <!-- Forms by task: the forms one job needs, each linked to its card -->
    <section
      id="by-task"
      class="border-t border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-task-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">לפי משימה</p>
          <h2 id="gov-task-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            איזה טופס צריך? הטפסים לפי המשימה
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            בדרך כלל מגיעים לטופס ממשלתי דרך משימה: עובד חדש, דיווח קבוע, עובד שעוזב או פגיעה בעבודה. כאן הטפסים שבמאגר מקובצים לפי משימה, ולכל טופס יש שורה שמסבירה מה תפקידו במשימה. מספר הטופס מוביל לכרטיס שלו, ושם נמצאים הפרטים והקישור למקור הרשמי.
          </p>
        </div>
        <div class="mt-10 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <article
            v-for="task in formsByTask"
            :key="task.key"
            class="flex flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs"
          >
            <h3 class="text-lg font-bold text-ink-900">
              {{ task.title }}
            </h3>
            <ul class="mt-4 space-y-3">
              <li v-for="item in task.items" :key="item.anchorId">
                <p class="text-sm leading-6 text-ink-700">
                  <a
                    :href="`#${item.anchorId}`"
                    class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800"
                  >{{ item.label }}</a>: {{ item.line }}
                </p>
                <NuxtLink
                  v-if="item.formyTo"
                  :to="item.formyTo"
                  class="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-ink-600 underline-offset-2 hover:text-brand-700 hover:underline"
                >
                  {{ item.formyLabel }}
                  <UIcon name="i-lucide-arrow-left" class="h-3 w-3" aria-hidden="true" />
                </NuxtLink>
              </li>
            </ul>
            <NuxtLink
              v-if="task.link"
              :to="task.link.to"
              class="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-brand-700 hover:text-brand-800"
            >
              {{ task.link.label }}
              <UIcon name="i-lucide-arrow-left" class="h-3.5 w-3.5" aria-hidden="true" />
            </NuxtLink>
          </article>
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
              לכל טופס: למה הוא משמש, מי צריך אותו ומתי, וקישור לעמוד שלו באתר הרשמי; לטופס מקוון יש גם קישור לטופס עצמו. בתחתית הכרטיס מופיע התאריך האחרון שבו השווינו אותו למקור, ולטופס עם מהדורה מודפסת גם גרסת הטופס. לחלק מהטפסים יש עמוד משלים ב-Formy: הסבר, ולחלקם תבנית או ערכה. את טופס 101 עצמו ממלאים בטופס הרשמי או במערכת שאושרה לכך.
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
            class="group flex h-full scroll-mt-32 flex-col rounded-xl border border-ink-100 bg-white p-6 shadow-xs t-fast hover:border-brand-200"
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
            <p v-if="form.seeAlso" class="mt-2 text-xs leading-5 text-ink-600">
              {{ form.seeAlso.text }}
              <a
                :href="`#${form.seeAlso.anchorId}`"
                class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800"
              >{{ form.seeAlso.label }}</a>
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
                <UIcon name="i-lucide-arrow-left" class="ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </NuxtLink>
              <NuxtLink
                v-if="form.guideTo"
                :to="form.guideTo"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-brand-200 bg-brand-50/60 px-3 py-1.5 text-xs font-semibold text-brand-800 t-fast hover:border-brand-300 hover:bg-brand-100/70"
              >
                <UIcon name="i-lucide-book-open" class="me-1 h-3.5 w-3.5" aria-hidden="true" />
                מדריך {{ form.code }}
              </NuxtLink>
              <NuxtLink
                v-if="form.calc"
                :to="form.calc.to"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-semibold text-emerald-800 t-fast hover:border-emerald-300 hover:bg-emerald-100/70"
              >
                <UIcon name="i-lucide-calculator" class="me-1 h-3.5 w-3.5" aria-hidden="true" />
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
                <UIcon name="i-lucide-external-link" class="ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                v-if="form.onlineUrl"
                :href="form.onlineUrl"
                target="_blank"
                rel="noopener nofollow"
                class="inline-flex min-h-9 items-center justify-center rounded-md border border-ink-200 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 t-fast hover:border-brand-300 hover:text-brand-700"
              >
                {{ form.onlineLabel || 'לטופס המקוון' }}
                <UIcon name="i-lucide-external-link" class="ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
            <p v-if="form.checkLine" class="mt-3 text-xs leading-5 text-ink-500">
              {{ form.checkLine }}
            </p>
          </li>
        </ol>

        <p class="mt-6 text-xs leading-5 text-ink-500">
          הקישורים למקור הרשמי מובילים לעמודי רשות המסים באתר gov.il, לאתר הביטוח הלאומי, btl.gov.il, ולאתר שירות התעסוקה, taasuka.gov.il. בטופס מקוון של הביטוח הלאומי, המקור הרשמי הוא העמוד באתר הביטוח הלאומי שמפרט אותו, וכפתור נוסף פותח את הטופס המקוון. את הטפסים המקוונים עצמם לא פתחנו, וכל כרטיס כזה מתאר את הטופס לפי העמוד שמפרט אותו. המידע באתר אינו ייעוץ משפטי או ייעוץ מס, ויש לאמת את הגרסה העדכנית של הטופס וההנחיות מול הרשות לפני הגשה.
        </p>
      </div>
    </section>

    <!-- Forms by number, grouped by the authority that issues them: a compact index of the cards -->
    <section
      id="by-number"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-number-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">לפי מספר</p>
          <h2 id="gov-number-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            טפסים ממשלתיים לפי מספר הטופס
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            כאן הטפסים מסודרים לפי מספר, בנפרד לכל רשות, וכל שורה מובילה לכרטיס במאגר. גם לרשות המסים וגם לביטוח הלאומי יש טופס 126, ולכל אחד מהם כרטיס משלו.
          </p>
        </div>
        <div class="mt-10 space-y-8">
          <article
            v-for="group in formsByNumber"
            :key="group.key"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-xs sm:p-8"
          >
            <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div class="flex items-start gap-4">
                <div :class="['inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', group.accentClass]">
                  <UIcon :name="group.icon" class="h-6 w-6" aria-hidden="true" />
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
                <UIcon name="i-lucide-external-link" class="ms-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </header>
            <ul class="mt-5 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
              <li v-for="form in group.forms" :key="form.anchorId" class="border-b border-ink-100">
                <a
                  :href="`#${form.anchorId}`"
                  class="flex items-baseline gap-3 py-2.5 text-sm t-fast hover:text-brand-700"
                >
                  <span class="w-14 shrink-0 font-semibold tabular-nums text-brand-700">{{ form.number }}</span>
                  <span class="leading-snug text-ink-800">{{ form.shortName || form.title }}</span>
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
                <UIcon :name="group.icon" class="h-6 w-6" aria-hidden="true" />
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
                    <UIcon name="i-lucide-book-open" class="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                    {{ guide.title }}
                  </span>
                  <span class="mt-1 text-xs leading-5 text-ink-600">{{ guide.description }}</span>
                </NuxtLink>
              </li>
            </ul>
          </article>
        </div>
        <p class="mt-6 text-xs leading-5 text-ink-500">
          את המדריכים כותב <NuxtLink to="/authors/tomer-gal" rel="author" class="underline underline-offset-2 hover:text-brand-700">תומר גל</NuxtLink>, {{ TOMER_GAL.role }}, וכלי בינה מלאכותית עוזרים בטיוטות ובמחקר. הוא עורך ומאשר כל מדריך. המדריכים הם מידע כללי בלבד, ואינם מהווים ייעוץ מס או ייעוץ משפטי. לנוסח העדכני של כל טופס ולדרך ההגשה יש לפנות למקור הרשמי המופיע בכרטיס הטופס במאגר. <NuxtLink to="/editorial-policy" class="underline underline-offset-2 hover:text-brand-700">איך אנחנו כותבים את התוכן</NuxtLink>.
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
              <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
              </span>
              <span>{{ bullet }}</span>
            </li>
          </ul>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              to="/templates/form-101"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-5 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              לטופס 101 להדפסה ולערכת הקליטה
              <UIcon name="i-lucide-arrow-left" class="ms-2 h-4 w-4" aria-hidden="true" />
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
            ב-{{ appName }} יש תבניות וכלים לתהליכים שסביב הטפסים הממשלתיים: קליטת עובדים, איסוף מסמכים מלקוח (העלאת קבצים מ-Lite), איסוף חתימות והפצת מסמכים.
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
                <UIcon :name="item.icon" class="h-4 w-4" aria-hidden="true" />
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
            <summary class="flex cursor-pointer items-start justify-between gap-4 text-base font-semibold text-ink-900">
              <span>{{ item.question }}</span>
              <UIcon name="i-lucide-chevron-down" class="mt-1 h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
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
            מילון מונחים לטפסים ממשלתיים: מס, שכר וביטוח לאומי
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            המונחים שחוזרים בטפסים שבמאגר, בהגדרה קצרה ולפי הנוסח של רשות המסים והביטוח הלאומי: תיאום מס, נקודות זיכוי, ייצוג מול הרשויות, החזר מס, פרישה מעבודה, דמי אבטלה, פגיעה בעבודה, הפניית מתנדבים ודיווחים מיוחדים.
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

    <!-- Questions about the forms themselves; the FAQ above is about Formy. -->
    <section
      id="paa"
      class="border-y border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="gov-paa-heading"
    >
      <div class="mx-auto max-w-4xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות על הטפסים עצמם</p>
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
            <summary class="flex cursor-pointer items-start justify-between gap-3 text-base font-semibold text-ink-900">
              <span>{{ item.question }}</span>
              <UIcon name="i-lucide-chevron-down" class="mt-1 h-4 w-4 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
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
              </picture><NuxtLink to="/authors/tomer-gal" rel="author" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">תומר גל</NuxtLink></span>, {{ TOMER_GAL.role }}, וכלי בינה מלאכותית עוזרים לו בטיוטות ובמחקר. הוא עורך ומאשר כל מדריך. כל כרטיס במאגר מקשר לעמוד הטופס באתר רשות המסים ב-gov.il, באתר הביטוח הלאומי או באתר שירות התעסוקה, ומציין את גרסת הטופס, כשיש לו מהדורה, ואת התאריך האחרון שבו השווינו אותו למקור. אם יש פער בין הכרטיס לבין המקור הרשמי, המקור הרשמי קובע. אנחנו לא נותנים ייעוץ מס. <NuxtLink to="/editorial-policy" class="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-800">מדיניות התוכן שלנו</NuxtLink> מסבירה מי כותב את התוכן ואיך.
            </p>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              העמוד עודכן לאחרונה ב-{{ lastUpdatedDisplay }}. לקבלת עדכונים ותיקונים אפשר לפנות אלינו מכל עמוד באתר.
            </p>
            <OwnerReviewNote class="mt-3 text-sm leading-7 text-ink-700" />
          </div>
          <ul class="rounded-xl bg-surface-sunken/40 p-5 text-sm text-ink-700 sm:max-w-xs">
            <li class="flex items-start gap-2">
              <UIcon name="i-lucide-calendar-check" class="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>פורסם: {{ datePublishedDisplay }}</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <UIcon name="i-lucide-refresh-ccw" class="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>עודכן: {{ lastUpdatedDisplay }}</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <UIcon name="i-lucide-scale" class="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>אינו מהווה ייעוץ מס או ייעוץ משפטי</span>
            </li>
            <li class="mt-2 flex items-start gap-2">
              <UIcon name="i-lucide-link" class="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span>קישור למקור הרשמי ותאריך בדיקה בכל כרטיס, וגרסת הטופס כשיש לו מהדורה</span>
            </li>
          </ul>
        </div>
        <div class="mt-6 grid gap-4 border-t border-ink-100 pt-6 sm:grid-cols-2">
          <div>
            <h3 class="text-sm font-bold text-ink-900">מקורות רשמיים</h3>
            <ul class="mt-2 space-y-1 text-sm leading-6 text-ink-600">
              <li><a href="https://www.gov.il/he/departments/israel_tax_authority" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">רשות המסים בישראל</a></li>
              <li><a href="https://www.btl.gov.il/טפסים%20ואישורים/Pages/default.aspx" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">טפסי הביטוח הלאומי</a></li>
              <li><a href="https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">הגשת תביעות וטפסים און-ליין (הביטוח הלאומי)</a></li>
              <li><a href="https://www.taasuka.gov.il/about/kaforms/" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">טפסים של שירות התעסוקה</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law00/84255.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">פקודת מס הכנסה [נוסח חדש] (נבו)</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law01/255_163.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה) (נבו)</a></li>
              <li><a href="https://www.nevo.co.il/law_html/law00/72042.htm" target="_blank" rel="noopener nofollow" class="hover:text-brand-700">חוק חתימה אלקטרונית, התשס"א-2001 (נבו)</a></li>
            </ul>
          </div>
          <div>
            <h3 class="text-sm font-bold text-ink-900">קישורים פנימיים שימושיים</h3>
            <ul class="mt-2 space-y-1 text-sm leading-6 text-ink-600">
              <li><NuxtLink to="/templates/form-101" class="hover:text-brand-700">טופס 101 להדפסה: PDF רשמי</NuxtLink></li>
              <li><NuxtLink to="/templates/form-501" class="hover:text-brand-700">טופס 501: תביעת מעסיק להחזרת תגמולי מילואים</NuxtLink></li>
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
          התחילו בחינם, בלי כרטיס אשראי. בחרו תבנית שמתאימה לתהליך שלכם, כמו קליטת עובד או איסוף מסמכים מלקוח (העלאת קבצים מ-Lite), התאימו אותה לארגון, ושלחו קישור למילוי מהנייד עם חתימה על המסך. את הטפסים הממשלתיים עצמם מגישים בדרך שהרשות קבעה: בטופס הרשמי, במערכת המקוונת של הרשות, ולטופס 101 גם במערכת שרשות המסים אישרה.
        </p>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-3">
          <NuxtLink
            :to="primaryCtaFinal.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCtaFinal.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'templates', state: { ref: 'israeli_government_forms_final' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70"
          >
            לכל התבניות
          </NuxtLink>
        </div>
        <p class="mt-6 text-xs text-ink-500">
          Formy אינה גוף ממשלתי ואינה מחליפה ייעוץ מס, ייעוץ משפטי או הנחיות של רשות המסים, של הביטוח הלאומי או של שירות התעסוקה.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import { buildFormySoftwareApplicationCore } from '~/lib/seo/global-jsonld.js'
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
const seoDescription = computed(() => 'מאגר טפסים נפוצים של רשות המסים, הביטוח הלאומי ושירות התעסוקה: 101, 106, 161, 126, 283 ועוד. מה כל טופס, מי מגיש ומתי, וקישור למקור הרשמי עם תאריך בדיקה.')
const seoKeywords = 'מאגר טפסים ממשלתיים, טפסים ממשלתיים, טפסים ממשלתיים בעברית, טפסים ממשלתיים למילוי מהנייד, כל הטפסים הממשלתיים, טפסים של רשות המסים, רשות המיסים טפסים, טפסי מס הכנסה, טפסי ביטוח לאומי, gov.il טפסים, טופס 101, טופס 101 PDF, טופס 106, אישור שנתי לעובד, טופס 116, תיאום מס, טופס 119, נקודות זיכוי לתואר, טופס 135, החזר מס לשכיר, טופס 161, הודעה על פרישה, טופס 250, טופס בל/250, טיפול רפואי לנפגע בעבודה, טופס 283, טופס 284, הצהרת מעסיק, טופס 501, תגמולי מילואים, טופס 100, טופס 102, טופס 126, טופס 126 ביטוח לאומי, טופס 1301, טופס 1345, טופס 1346, טופס 1514, טופס 2542, פטור מניכוי במקור, טופס 5329, ייפוי כוח למייצג, טופס 2279א, ייפוי כוח ביטוח לאומי, טופס 676, שאלון למעסיק, טופס 699, טופס 754, טופס 6101, דין וחשבון רב שנתי, פתיחת תיק עצמאי, טופס 672, תיקון מקדמות, טופס 6127, טופס 6124, טופס 6134, טופס 252, הפניה למתנדב, טופס 253, דמי אבטלה, טופס 53, פרסום משרה בשירות התעסוקה, Formy טפסים ממשלתיים'

const heroProof = [
  'קישור למקור הרשמי בכל כרטיס',
  'תאריך בדיקה, וגרסת הטופס כשיש לו מהדורה',
  'מי מגיש, מתי ואיך',
]

const sectionNav = [
  { id: 'overview', label: 'מה במאגר' },
  { id: 'by-task', label: 'לפי משימה' },
  { id: 'forms', label: 'מאגר הטפסים' },
  { id: 'by-number', label: 'לפי מספר' },
  { id: 'guides', label: 'מדריכים' },
  { id: 'compare', label: 'השוואה' },
  { id: 'form-101-guide', label: 'טופס 101' },
  { id: 'how', label: 'איך זה עובד' },
  { id: 'use-cases', label: 'למי זה מתאים' },
  { id: 'related', label: 'תבניות קשורות' },
  { id: 'faq', label: 'שאלות נפוצות' },
  { id: 'glossary', label: 'מילון מונחים' },
  { id: 'paa', label: 'שאלות על הטפסים' },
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
    description: 'הנתונים מוצפנים באחסון ובדרך מהדפדפן ל-Formy, ואפשר למחוק תגובה לפי בקשת הממלא. מ-Basic יש גם הרשאות לחברי צוות ומצב שאלון מוגן, שמכבה שמירת כתובות IP, שמירה אוטומטית ותגובות חלקיות, ומשאיר את תוכן התשובות מחוץ להתראות. יומן הפעולות מוחזק אצל Formy לצורכי תמיכה ואינו מסך שניתן לצפייה או לייצוא עצמי.',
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
    shortName: 'כרטיס עובד',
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
    shortName: 'אישור שנתי על משכורת ומס',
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
    shortName: 'תיאום מס והקלה במס',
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
    shortName: 'נקודות זיכוי לתואר או למקצוע',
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
    shortName: 'בקשה להחזר מס',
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
    shortName: 'טיפול רפואי לשכיר שנפגע בעבודה',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הפניה לטיפול רפואי ראשוני לעובד שכיר שנפגע בתאונת עבודה. המעסיק, או מי שהוא מינה, ממלא את כל פרטי הטופס, חותם ונותן אותו לעובד, והעובד פונה איתו לקופת החולים שבה הוא חבר; לחדר מיון או לרופא הקרוב פונים רק לעזרה ראשונה דחופה. נותנים את הטופס רק אחרי תאונת עבודה: מעסיק שמסר אותו שלא כדין יחויב לשלם על הטיפול הרפואי. הטופס אינו תביעה לדמי פגיעה (את התביעה מגישים בטופס בל/211), ואינו הכרה בתאונה כפגיעה בעבודה. מורידים אותו כקובץ PDF מעמוד הטופס, ואין לו טופס מקוון.',
    audience: 'מעסיקים של עובד שכיר שנפגע בתאונת עבודה, והעובד שמקבל מהם את הטופס',
    when: 'רק אחרי תאונת עבודה של עובד שכיר. מועד למסירת הטופס לא מצוין בעמוד הטופס ולא בטופס עצמו',
    formyTo: '/templates/form-250',
    aliases: ['250', 'בל/250', 'BL250', 'BL/250', 'תאונת עבודה', 'טופס תאונת עבודה', 'הפניה לרופא', 'מתן טיפול רפואי', 'נפגע בעבודה', 'פגיעה בעבודה'],
  },
  {
    code: 'טופס בל/283',
    title: 'מתן טיפול רפואי לנפגע בעבודה (עצמאי)',
    shortName: 'טיפול רפואי לעצמאי שנפגע בעבודה',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'בקשה לטיפול רפואי ראשוני לעובד עצמאי שנפגע בתאונת עבודה. התנאי הוא שהוא רשום בביטוח הלאומי כעובד עצמאי. העצמאי ממלא בעצמו את כל פרטי הטופס, חותם על ההצהרה שבו ומוסר אותו לקופת החולים שבה הוא חבר, ולא לביטוח הלאומי. לפי ההצהרה, אם הביטוח הלאומי לא יכיר בתביעה, קופת החולים רשאית לחייב אותו בהוצאות הטיפול. מורידים אותו כקובץ PDF מעמוד הטופס, ואין לו טופס מקוון.',
    audience: 'עצמאים שרשומים בביטוח הלאומי כעובדים עצמאיים ונפגעו בתאונת עבודה',
    when: 'אחרי תאונת עבודה, כשפונים לקופת החולים לטיפול הרפואי הראשון',
    formyTo: '/templates/form-250#form-250-self-employed',
    formyLabel: 'ההסבר על 283 ב-Formy',
    aliases: ['283', 'בל/283', 'טופס 283', 'נפגע בעבודה עצמאי', 'תאונת עבודה עצמאי'],
  },
  {
    code: 'טופס בל/284',
    title: 'הצהרת המעסיק על פגיעה בעבודה',
    shortName: 'הצהרת המעסיק על פגיעה בעבודה',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הצהרת מעסיק היא הטופס שבו המעסיק מתאר לביטוח הלאומי פגיעה בעבודה של עובד שכיר (מתי, איפה ואיך העובד נפגע ומתי הפסיק לעבוד) ואת שכרו בארבעת החודשים שלפני הפסקת העבודה, וחותם עליו. מצרפים אותו לתביעה לדמי פגיעה (בל/211) כשהתביעה מוגשת באופן מקוון, או כשחסר מידע בתביעה שהוגשה בנייר. בתביעה של עצמאי ממלא אותו התובע. עמוד הטופס מציע קובץ PDF להורדה, ולא מפרט אם המעסיק שולח אותו לביטוח הלאומי או נותן אותו לעובד.',
    audience: 'מעסיקים של עובד שכיר שנפגע בעבודה, ועצמאים שתובעים דמי פגיעה',
    when: 'עם התביעה לדמי פגיעה: בתביעה מקוונת, או כשחסר מידע בתביעה בנייר',
    formyTo: '/templates/form-250#form-250-employer-declaration',
    formyLabel: 'ההסבר על 284 ב-Formy',
    aliases: ['284', 'בל/284', 'טופס 284', 'הצהרת מעסיק', 'הצהרת המעסיק על פגיעה בעבודה'],
  },
  {
    code: 'טופס 501',
    title: 'תביעת מעסיק להחזרת תגמולי מילואים',
    shortName: 'החזר תגמולי מילואים למעסיק',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'מעסיק ששילם לעובד את תגמולי המילואים תובע מהביטוח הלאומי את ההחזר, ומפרט בטופס את השכר בששת החודשים שקדמו לחודש השירות. בטופס עצמו (מהדורה 04.2023) כתוב שחובה לצרף טופס 3010, אישור צה"ל, או טופס 3021 שהעובד מקבל אצל קצין העיר, אבל לפי עמודי הביטוח הלאומי לתקופת המלחמה כל המעסיקים פטורים מלצרף אישור 3010 לתקופות השירות של עובדיהם בזמן המלחמה. בנייר מגישים את התביעה בסניף שבו מתנהל חשבון דמי הביטוח של המעסיק, ומעסיקים שמערכת השכר שלהם משדרת תביעות ממשיכים לשדר. בתקופת המלחמה יש גם מערכת מקוונת למעסיקים שיש להם עד 10 עובדים במילואים, בכפוף לתנאים נוספים.',
    audience: 'מעסיקים ששילמו לעובד את תגמולי המילואים',
    when: 'אחרי ששילמו לעובד, ומוקדם ככל האפשר. בעמוד הטופס ובטופס עצמו לא מצוין מועד אחרון',
    formyTo: '/templates/form-501',
    aliases: ['501', 'בל 501', 'תגמולי מילואים', 'החזר מילואים למעסיק'],
  },
  {
    code: 'טופס 1345',
    title: 'דיווח בעקבות חוות דעת של מומחה מס',
    shortName: 'דיווח על חוות דעת של מומחה מס',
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
    shortName: 'עמדה חייבת בדיווח',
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
    shortName: 'דוח פרטים אישיים',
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
    shortName: 'פטור מניכוי מס במקור',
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
    shortName: 'רישום מייצג מול רשות המסים',
    number: '2279א',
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
    shortName: 'הודעה על פרישה מעבודה',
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
    shortName: 'דיווח חודשי ותשלום דמי ביטוח',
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
    shortName: 'דוח שנתי של מעסיק למס הכנסה',
    authority: 'רשות המסים בישראל',
    authorityKey: 'tax',
    summary: 'הדוח השנתי של מעסיק על המשכורות ששילם לעובדים ועל המס שניכה מהן, לפי סעיף 166(ב) לפקודת מס הכנסה. מגישים אותו באופן מקוון בלבד, באינטרנט או בפורטל המייצגים, ומאשרים את השידור במערכת אישור ההגשה של רשות המסים.',
    seeAlso: {
      text: 'גם לביטוח הלאומי יש טופס 126, עם מועדים משלו.',
      anchorId: 'form-126-btl',
      label: 'לכרטיס של הביטוח הלאומי',
    },
    audience: 'כל מעסיק של עובדים שכירים',
    when: 'עד 30 באפריל שאחרי שנת המס',
    formyTo: null,
    aliases: ['126', 'דוח 126', 'דוח שנתי של מעסיק'],
  },
  {
    code: 'טופס 126',
    anchorId: 'form-126-btl',
    title: 'דין וחשבון לביטוח הלאומי על שכר עבודה או על פנסיה מוקדמת',
    shortName: 'דיווח שכר חציוני ושנתי',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'מעסיק ומשלם פנסיה מוקדמת חייבים לדווח לביטוח הלאומי בטופס 126 על השכר או על הפנסיה המוקדמת ששילמו. הדיווח נעשה באופן מקוון בלבד. מבנה הקובץ זהה למבנה הקובץ של מס הכנסה, ונוספו לו שדות של תיק הביטוח הלאומי.',
    seeAlso: {
      text: 'גם לרשות המסים יש טופס 126: הדוח השנתי של המעסיק למס הכנסה.',
      anchorId: 'form-126',
      label: 'לכרטיס של רשות המסים',
    },
    audience: 'מעסיקים ומשלמי פנסיה מוקדמת',
    when: 'שלושה מועדים בכל שנה: עד 18 ביולי על ינואר עד יוני של אותה שנה, עד 18 בינואר על כל השנה הקודמת, ועד 30 באפריל על שנת המס הקודמת, בדוח הסופי שתואם לדוח למס הכנסה',
    onlineUrl: 'https://b2b.btl.gov.il/BTL.ILG.Payments/F126Info.aspx',
    onlineLabel: 'לדיווח המקוון',
    formyTo: null,
    aliases: ['126 ביטוח לאומי', 'טופס 126 חציוני', 'דוח 126 לביטוח הלאומי'],
  },
  {
    code: 'טופס 1301',
    title: 'דוח שנתי למס הכנסה ליחיד',
    shortName: 'דוח שנתי ליחיד',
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
    shortName: 'דיווח שכר חודשי לכל עובד',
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
    shortName: 'אישור מעסיק על תקופת העסקה ושכר',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'בטופס הזה המעסיק מאשר לביטוח הלאומי כמה זמן העובד עבד אצלו, למה העבודה הופסקה ומה היה השכר. בטבלת השכר ממלאים לפחות 12 מתוך 18 החודשים שקדמו להפסקת העבודה, כולל חודש העבודה האחרון. עובד שתובע דמי אבטלה, והמעסיק לא שידר עבורו טופס 100, מצרף לתביעה אישור כזה מהמעסיק, או במקומו תלושי שכר. את הטופס אפשר להוריד מאתר הביטוח הלאומי, ואז אין צורך בעמוד 1; את אותו אישור אפשר למלא גם בעמודים 5 ו-6 של טופס התביעה לדמי אבטלה (בל/1500). סניף של הביטוח הלאומי יכול גם לשלוח את הטופס למעסיק בעקבות תביעה של העובד, ואז עמוד 1 הוא מכתב הפנייה של הסניף.',
    audience: 'מעסיקים של עובד שהגיש תביעה לביטוח הלאומי, למשל לדמי אבטלה',
    when: 'כשעובד תובע דמי אבטלה והמעסיק לא שידר עבורו טופס 100, או כשסניף של הביטוח הלאומי מבקש אותו בעקבות תביעה של העובד',
    formyTo: null,
    aliases: ['1514', 'בל/1514', 'אישור מעסיק לאבטלה', 'form 1514'],
  },
  {
    code: 'תביעה לדמי אבטלה',
    number: '1500',
    title: 'תביעה לדמי אבטלה (בל/1500)',
    shortName: 'תביעה לדמי אבטלה',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'התביעה לדמי אבטלה מהביטוח הלאומי. מגישים אותה באופן מקוון, או ממלאים את הטופס ידנית ושולחים אותו בשירות שליחת המסמכים באתר הביטוח הלאומי; לפי דף ההנחיות שבטופס אפשר לשלוח אותו גם בדואר, בפקס או בתיבת השירות בסניף. לפי עמוד ההגשה מצרפים תלושי שכר של 6 חודשי העבודה האחרונים, ואישור מהמעסיק עם הסיבה להפסקת העבודה ותאריכה, חתום ועם חותמת. אם המעסיק לא שידר את טופס 100, מצרפים גם אישור מעסיק על תקופת ההעסקה והשכר (טופס 1514, או עמודים 5 ו-6 בטופס התביעה), או תלושי שכר של 12 מתוך 18 החודשים שלפני ההתייצבות הראשונה בשירות התעסוקה.',
    audience: 'מי שפוטר, הפסיק לעבוד מרצונו או יצא לחל"ת ביוזמת המעסיק. מי שיצא לחל"ת מיוזמתו לא יהיה זכאי לדמי אבטלה',
    when: 'תוך 12 חודשים מהיום שבו התייצבו לראשונה בשירות התעסוקה',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T1500@btl.gov.il',
    onlineLabel: 'לתביעה המקוונת',
    formyTo: null,
    aliases: ['בל/1500', '1500', 'טופס 1500', 'אבטלה', 'דמי אבטלה'],
  },
  {
    code: 'טופס 676',
    title: 'שאלון למעסיק',
    shortName: 'שאלון למעסיק',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'שאלון מקוון שבו מעסיק מעדכן או משלים לביטוח הלאומי את פרטי תיק המפעל או העסק, אחרי שנפתח עבורו תיק ניכויים במס הכנסה ובביטוח הלאומי. ממלאים אותו באופן מקוון, מרשימת הטפסים המקוונים של הביטוח הלאומי.',
    audience: 'מעסיקים שנפתח להם תיק ניכויים',
    when: 'אחרי פתיחת תיק הניכויים, כשצריך לעדכן או להשלים את פרטי התיק',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T676@btl.gov.il',
    formyTo: null,
    aliases: ['676', 'שאלון למעסיק', 'תיק ניכויים'],
  },
  {
    code: 'טופס 699',
    title: 'דיווח על הפסקת העסקת עובדים',
    shortName: 'הפסקת העסקת עובדים',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'טופס מקוון שבו מעסיק מדווח לביטוח הלאומי על הפסקת הפעילות בתיק הניכויים. שם הטופס מדבר על הפסקת העסקת עובדים, ובתיאור שלו ברשימת הטפסים המקוונים כתוב שהוא מיועד למעסיקים "כדי לדווח על הפסקת פעילות בתיק הניכויים". המידע שמזינים בו נקלט אוטומטית בתיק המעסיק בביטוח הלאומי.',
    audience: 'מעסיקים שמפסיקים את הפעילות בתיק הניכויים',
    when: 'כשמפסיקים את הפעילות בתיק הניכויים. הרשימה לא מציינת מועד להגשה',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T699@btl.gov.il',
    formyTo: null,
    aliases: ['699', 'הפסקת העסקת עובדים', 'הפסקת פעילות בתיק ניכויים'],
  },
  {
    code: 'טופס 754',
    title: 'בקשה להפחתת קנסות והצמדה למעסיק',
    shortName: 'הפחתת קנסות והצמדה למעסיק',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'טופס מקוון שבו מעסיק מבקש מהביטוח הלאומי להפחית קנסות והצמדה. ברשימת הטפסים המקוונים אין לטופס תיאור מעבר לשם שלו, ולכן לא ברור ממנה על אילו קנסות מדובר ובאילו תנאים מאשרים את הבקשה.',
    seeAlso: {
      text: 'עובד עצמאי, או מי שאינו עובד, מבקש הפחתה כזו בטופס אחר, 6134.',
      anchorId: 'form-6134',
      label: 'לכרטיס של טופס 6134',
    },
    audience: 'מעסיקים שמבקשים להפחית קנסות והצמדה בביטוח הלאומי',
    when: 'הרשימה לא מפרטת מתי ובאילו תנאים מגישים',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T754@btl.gov.il',
    formyTo: null,
    aliases: ['754', 'הפחתת קנסות', 'הפחתת קנסות והצמדה'],
  },
  {
    code: 'טופס 6101',
    title: 'דין וחשבון רב שנתי',
    shortName: 'פתיחת תיק עצמאי בביטוח הלאומי',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'לפי עמוד הטופס, הוא משמש "לפתיחת תיק גבייה בביטוח הלאומי ולהודעה על שינויים". עובד עצמאי שכבר פתח תיק ברשות המסים, וצריך לפתוח תיק רק בביטוח הלאומי, ממלא אותו באופן מקוון, או ממלא ידנית את קובץ ה-PDF (מהדורה 06.2026) ושולח אותו בשירות שליחת המסמכים באתר הביטוח הלאומי. בעמוד הטופס מוזכר גם משלוח בפקס לסניף, ואז רושמים את מספר תעודת הזהות בכל עמוד של הטופס. מי שעדיין לא פתח תיק עצמאי ברשות המסים יכול, לפי הביטוח הלאומי, לפתוח את שני התיקים בתהליך דיגיטלי אחד באתר רשות המסים. בטופס הזה גם סוגרים את תיק העצמאי, ובני זוג שעובדים בעסק משותף יכולים לבקש בו, או בסניף, לחלק ביניהם את ההכנסות.',
    audience: 'עובדים עצמאיים. לפי רשימת הטפסים המקוונים הוא מיועד גם למי שאינו עובד, כשכיר או כעצמאי, עם הכנסות או בלי',
    when: 'בתחילת העבודה כעצמאי: הביטוח הלאומי מבקש להודיע לו "מיד עם תחילת העבודה", ובעמודים שקראנו ובטופס לא מצוין מספר ימים. שוב כשיש שינוי, ומיד כשמסיימים לעבוד כעצמאי',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T6101@btl.gov.il',
    formyTo: '/templates/form-6101',
    aliases: ['6101', 'בל/6101', 'טופס 6101', 'דין וחשבון רב שנתי', 'דין וחשבון שנתי', 'פתיחת תיק עצמאי', 'פתיחת תיק בביטוח לאומי', 'סגירת תיק עצמאי'],
  },
  {
    code: 'טופס 672',
    title: 'בקשה לתיקון מקדמות',
    shortName: 'תיקון מקדמות דמי הביטוח',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'בקשה לשנות את מקדמות דמי הביטוח שמשלמים בשנה השוטפת, כשההכנסה משתנה. כל מקור של הביטוח הלאומי מנסח את הכלל אחרת: בעמוד "תיקון מקדמות" כתוב שאפשר לבקש פעם ברבעון, ורק אם ההכנסה עלתה או ירדה ב-10% לפחות; בעמוד הטופס כתוב "עד 4 פעמים במהלך השנה"; והטופס עצמו מונה ארבעה מצבים שבהם אפשר לבקש, ושינוי של 10% בהכנסה הוא רק אחד מהם. את הכלל שחל עליכם מבררים מול הביטוח הלאומי או עם רואה החשבון. מצרפים מסמכים שתומכים בבקשה, כמפורט בטופס, ולפי הטופס תיקון המקדמות יכול לשנות גם את הזכאות לגמלה ואת גובהה. מגישים באופן מקוון, בשירות שליחת המסמכים באתר הביטוח הלאומי או בסניף הקרוב למקום המגורים.',
    audience: 'עובדים עצמאיים ובעלי הכנסות שלא מעבודה שמשלמים מקדמות דמי ביטוח',
    when: 'במהלך השנה, כשההכנסה משתנה. לפי הטופס, לא יאוחר מ-31 בדצמבר של אותה שנה',
    onlineUrl: 'https://govforms.gov.il/mw/forms/T672@btl.gov.il',
    formyTo: '/templates/form-6101#form-6101-advances',
    formyLabel: 'ההסבר על 672 ב-Formy',
    aliases: ['672', 'בל/672', 'טופס 672', 'תיקון מקדמות', 'שינוי מקדמות', 'הקטנת מקדמות'],
  },
  {
    code: 'טופס 6127',
    title: 'בקשה להקמת הרשאה לחיוב חשבון בנק',
    shortName: 'הוראת קבע בבנק לדמי הביטוח',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הרשאה לחיוב חשבון הבנק, כדי לשלם את מקדמות דמי הביטוח בהוראת קבע. בניגוד לטופס 6124, את הטופס הזה לא שולחים לביטוח הלאומי: לפי הטופס מוסרים אותו בסניף הבנק שבו מתנהל החשבון, או מגישים את הבקשה באתר האינטרנט של הבנק. לפי עמוד "איך משלמים?" של הביטוח הלאומי, החיוב יורד ב-22 בכל חודש עבור החודש הקודם, והתאריך יכול להשתנות בגלל שבתות וחגים. בהוראת הקבע גובים רק את התשלומים החודשיים, או חובות שנערך עליהם הסכם תשלומים, וחוב לא ייגבה בה בלי הסכמה. את הטופס מורידים כקובץ PDF מעמוד הטופס, ואין לו טופס מקוון.',
    audience: 'מבוטחים שאינם שכירים, כמו עובדים עצמאיים, שמשלמים מקדמות דמי ביטוח',
    when: 'כשבוחרים לשלם את המקדמות בהוראת קבע מחשבון הבנק. לפי הטופס, כשמוסרים אותו בבנק צריך לחכות לפחות 5 ימי עסקים עד שההוראה נקלטת בביטוח הלאומי',
    formyTo: '/templates/form-6101#form-6101-standing-order',
    formyLabel: 'ההסבר על 6127 ב-Formy',
    aliases: ['6127', 'בל/6127', 'טופס 6127', 'הוראת קבע ביטוח לאומי', 'הוראה לחיוב חשבון מבוטח/עצמאי'],
  },
  {
    code: 'טופס 6124',
    title: 'הוראה לחיוב חשבון באמצעות כרטיס אשראי',
    shortName: 'הוראת קבע בכרטיס אשראי לדמי הביטוח',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'לפי עמוד הטופס, הוא "מיועד לתשלום מקדמות דמי הביטוח באמצעות כרטיס אשראי". בניגוד לטופס 6127, שמוסרים בבנק, את הטופס הזה שולחים לביטוח הלאומי: למחלקת הביטוח והגבייה בסניף הקרוב למקום המגורים, או ישירות לסניף דרך אתר הביטוח הלאומי. לפי עמוד "איך משלמים?", החיוב יורד כל חודש במועד שהוסכם עם חברת האשראי, וגם בהוראת קבע כזו גובים רק את התשלומים החודשיים, או חובות שנערך עליהם הסכם תשלומים. את הטופס מורידים כקובץ PDF מעמוד הטופס, ואין לו טופס מקוון.',
    audience: 'מבוטחים שמשלמים מקדמות דמי ביטוח, כמו עובדים עצמאיים',
    when: 'כשבוחרים לשלם את המקדמות בהוראת קבע בכרטיס אשראי',
    formyTo: '/templates/form-6101#form-6101-standing-order',
    formyLabel: 'ההסבר על 6124 ב-Formy',
    aliases: ['6124', 'בל/6124', 'טופס 6124', 'הוראת קבע בכרטיס אשראי', 'תשלום מקדמות בכרטיס אשראי'],
  },
  {
    code: 'טופס 6134',
    title: 'בקשה לביטול/הפחתת קנסות והצמדה',
    shortName: 'הפחתת קנסות והצמדה לעצמאי או למי שאינו עובד',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'לפי עמוד הטופס, הוא "מיועד להפחתת קנסות והצמדה למבוטח שהוא עובד עצמאי או שאינו עובד". לפי עמוד החובות של הביטוח הלאומי, דמי ביטוח שלא שולמו במועד צוברים קנסות והפרשי הצמדה, והביטוח הלאומי רשאי לוותר על כולם או על חלקם כשהבקשה מנומקת ויש לכך סיבות מיוחדות. באותו עמוד כתוב ש"ההפחתה מותנית בתשלום יתרת החוב". בבקשה מנמקים ומצרפים את המסמכים המתאימים. בטופס עצמו אפשר לבקש גם הפחתה של הפרשי שומה, ופריסה של החוב לתשלומים; לפי עמוד החובות, תשלום חוב בתשלומים נושא ריבית. את הבקשה מגישים בטופס הזה, באתר השירות האישי, במוקד הטלפוני 6050* או בסניפים.',
    seeAlso: {
      text: 'מעסיק מבקש הפחתה של קנסות והצמדה בטופס אחר, 754.',
      anchorId: 'form-754',
      label: 'לכרטיס של טופס 754',
    },
    audience: 'עובדים עצמאיים ומי שאינם עובדים, שנוצר להם חוב בדמי ביטוח',
    when: 'כשנוצר חוב בדמי ביטוח ונצברו עליו קנסות והפרשי הצמדה',
    onlineUrl: 'https://govforms.gov.il/mw/forms/t6134@btl.gov.il',
    formyTo: '/templates/form-6101#form-6101-penalties',
    formyLabel: 'ההסבר על 6134 ב-Formy',
    aliases: ['6134', 'בל/6134', 'טופס 6134', 'הפחתת קנסות עצמאי', 'ביטול קנסות ביטוח לאומי', 'הפחתת הצמדה'],
  },
  {
    code: 'ייפוי כוח',
    anchorId: 'form-btl-power-of-attorney',
    title: 'ייפוי כוח למייצג המחובר למערכת ייצוג לקוחות',
    shortName: 'ייפוי כוח למייצג (בלי מספר טופס)',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'אישור מקוון שבו מבוטח או מעסיק מאפשר לרואה החשבון או ליועץ המס שלו, שמחובר למערכת ייצוג הלקוחות של הביטוח הלאומי, לקבל מידע ולטפל בשבילו בתשלומים ובדמי ביטוח. נותנים אותו באופן מקוון, באתר הביטוח הלאומי. ייצוג מול רשות המסים דורש ייפוי כוח נפרד (טופס 2279א).',
    audience: 'מבוטחים ומעסיקים שרואה חשבון או יועץ מס מייצג אותם מול הביטוח הלאומי',
    when: 'כשהמייצג צריך לקבל מידע או לטפל בתשלומים ובדמי ביטוח בשביל הלקוח',
    onlineUrl: 'https://b2b.btl.gov.il/BTL.ILG.Payments/IshurIpuyKoachInfo.aspx',
    onlineLabel: 'לאישור המקוון',
    formyTo: null,
    aliases: ['ייפוי כוח ביטוח לאומי', 'ייפוי כח למייצג', 'מערכת ייצוג לקוחות'],
  },
  {
    code: 'טופס בל/252',
    title: 'הפניה למתנדב',
    shortName: 'הפניה למתנדב',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'הפניה למתנדב היא אישור חתום שגוף מוסמך ממלא לפני שהמתנדב מתחיל להתנדב. לפי הטופס, ההפניה ניתנת לפי פרק י"ג לחוק הביטוח הלאומי, שמבטח מתנדבים כאלה "בדומה לביטוח החל על נפגעי עבודה". הגופים המוסמכים: משרד ממשלתי, הביטוח הלאומי, רשות מקומית, ההסתדרות הציונית, הסוכנות היהודית וגוף ציבורי ששר העבודה אישר. ההפניה תקפה לשנה אחת, או עד מועד מוקדם יותר שנקבע בה. בעקבות המלחמה אין צורך למלא את הטופס: ביטוח המתנדבים נכנס לתוקף מרגע שרכז המתנדבים רשם את המתנדב מראש. העמוד לא מציין לאן שולחים את ההפניה, והביטוח הלאומי ממליץ למתנדב לשמור העתק שלה.',
    audience: 'גופים שמוסמכים להפנות מתנדבים, והמתנדבים שהם מפנים',
    when: 'לפני שהמתנדב מתחיל להתנדב, ושוב כשההפניה מסתיימת, אחרי שנה לכל היותר',
    formyTo: '/templates/volunteer-application-form-template#volunteer-btl-insurance',
    formyLabel: 'ההסבר על 252 ו-253 ב-Formy',
    aliases: ['252', 'בל/252', 'הפניה למתנדב', 'הפנייה למתנדב', 'ביטוח מתנדבים'],
  },
  {
    code: 'טופס בל/253',
    title: 'בקשה לאישור כגוף ציבורי המוסמך להפנות מתנדבים',
    shortName: 'אישור גוף ציבורי להפניית מתנדבים',
    authority: 'הביטוח הלאומי',
    authorityKey: 'btl',
    summary: 'בקשה של גוף ציבורי לקבל אישור כגוף שמוסמך להפנות מתנדבים, לעניין פרק י"ג לחוק הביטוח הלאומי. הביטוח הלאומי מעביר את הבקשה לאישור שר העבודה. התנאים: הגוף אינו למטרות רווח, מפעיל לפחות 250 מתנדבים בשנה, בהנהלה שלו לפחות שלושה בגירים, יש לו תקנון לעבודה עם מתנדבים, והוא פעיל באופן סדיר לפחות 6 חודשים רצופים או מוכר לפי תקנות השירות הלאומי משנת 2002. מצרפים, בין השאר, את התקנון, את רשימת חברי ההנהלה, רשימה עדכנית של המתנדבים ואישור מלכ"ר. את הבקשה והמסמכים שולחים להנהלת אגף נפגעי עבודה במשרד הראשי של הביטוח הלאומי: במייל Mitnadvimbtl@nioi.gov.il, בשירות שליחת המסמכים באתר הביטוח הלאומי או בפקס 02-6709707.',
    audience: 'גופים ציבוריים שאינם למטרות רווח ומפעילים מתנדבים',
    when: 'כשגוף ציבורי רוצה לקבל אישור להפנות מתנדבים בעצמו',
    formyTo: '/templates/volunteer-application-form-template#volunteer-btl-insurance',
    formyLabel: 'ההסבר על 252 ו-253 ב-Formy',
    aliases: ['253', 'בל/253', 'גוף ציבורי מוסמך', 'אישור להפנות מתנדבים'],
  },
  {
    code: 'טופס 53',
    title: 'טופס פרסום משרה בשירות התעסוקה',
    shortName: 'פרסום משרה',
    authority: 'שירות התעסוקה',
    authorityKey: 'employment',
    summary: 'טופס שבו מעסיק מוסר לשירות התעסוקה את פרטי המשרה שהוא רוצה לפרסם: פרטי העסק ואיש הקשר, תיאור התפקיד, הדרישות (השכלה, תעודות, ניסיון ושפות), היקף המשרה ושעות העבודה, מספר המשרות, מועד תחילת העבודה ומקום העבודה. בעמוד הטפסים של שירות התעסוקה הוא מוצע כקובץ PDF וכקובץ Word. על הקובץ עצמו לא מודפסים מספר טופס או תאריך מהדורה (המספר 53 מופיע רק בעמוד הטפסים), ולא בעמוד ולא בטופס כתוב לאן שולחים אותו.',
    audience: 'מעסיקים שמחפשים עובדים דרך שירות התעסוקה',
    when: 'כשרוצים לפרסם משרה בשירות התעסוקה',
    formyTo: null,
    aliases: ['53', 'טופס 53', 'פרסום משרה', 'טופס פרסום משרה'],
  },
].map((form, index) => {
  // Stable anchor IDs for in-page deep links and the JSON-LD ItemList URLs.
  // A card sets its own anchorId when its number is shared (BTL's 126) or it has none.
  const numeric = form.code ? String(form.code).match(/\d+[א-ת]?/) : null
  const slugMap = {
    'ייפוי כוח': 'form-poa-representative',
    'תביעה לדמי אבטלה': 'form-unemployment-claim',
  }
  const fallback = slugMap[String(form.code || '').trim()] || `gov-form-${index + 1}`
  const anchorId = form.anchorId || (numeric ? `form-${numeric[0]}` : fallback)
  const check = GOV_FORM_HUB_CHECKS[anchorId] || null
  return {
    ...form,
    anchorId,
    number: form.number || numeric?.[0] || null,
    officialUrl: check?.officialUrl || null,
    checkLine: checkLineFor(check),
    guideTo: form.guideTo || guideByAnchor[anchorId] || null,
    calc: form.calc || calcByAnchor[anchorId] || null,
  }
})

const quickStats = [
  { value: governmentForms.length, label: 'טפסים נפוצים של רשות המסים, הביטוח הלאומי ושירות התעסוקה, בכל כרטיס קישור למקור הרשמי ותאריך בדיקה' },
  { value: governmentForms.filter((form) => form.formyTo).length, label: 'מהם עם עמוד או פרק משלים ב-Formy: הסבר, ולחלקם תבנית או ערכה' },
]

// The authorities, for the "by number" index
const authorityMeta = {
  tax: {
    name: 'רשות המסים בישראל',
    description: 'טפסים לעובדים, למעסיקים, לעצמאים ולמייצגים. עמודי השירות והטפסים נמצאים באתר gov.il.',
    homepage: 'https://www.gov.il/he/departments/israel_tax_authority',
    icon: 'i-lucide:landmark',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
  },
  btl: {
    name: 'הביטוח הלאומי',
    description: 'טפסים למעסיקים, לעובדים, לעצמאים ולגופים שמפנים מתנדבים. חלקם קובצי PDF באתר btl.gov.il, וחלקם טפסים מקוונים בלבד.',
    homepage: 'https://www.btl.gov.il/',
    icon: 'i-lucide:umbrella',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
  },
  employment: {
    name: 'שירות התעסוקה',
    description: 'במאגר טופס אחד של שירות התעסוקה, לפרסום משרה. שאר הטפסים שלו נמצאים בעמוד הטפסים באתר taasuka.gov.il.',
    homepage: 'https://www.taasuka.gov.il/',
    icon: 'i-lucide:briefcase',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
  },
}

// Each authority's cards in order of form number; a card without a number goes last
const formsByNumber = computed(() => {
  const order = ['tax', 'btl', 'employment']
  const numberOf = (form) => (form.number ? Number.parseInt(form.number, 10) : Number.POSITIVE_INFINITY)
  return order
    .map((key) => {
      const meta = authorityMeta[key]
      const forms = governmentForms
        .filter((form) => form.authorityKey === key)
        .sort((a, b) => numberOf(a) - numberOf(b))
      return forms.length ? { key, ...meta, forms } : null
    })
    .filter(Boolean)
})

// Task groups: the cards an employer or a self-employed person needs for one job,
// in the order they come up. Each item points at a card on this page.
const taskGroups = [
  {
    key: 'hiring',
    title: 'גיוס וקליטה של עובד',
    anchors: ['form-53', 'form-5329', 'form-676', 'form-101'],
  },
  {
    key: 'payroll-reports',
    title: 'דיווחי שכר של מעסיק לביטוח הלאומי',
    anchors: ['form-102', 'form-100', 'form-126-btl'],
  },
  {
    key: 'leaving',
    title: 'כשעובד מסיים לעבוד',
    anchors: ['form-106', 'form-161', 'form-1514', 'form-unemployment-claim', 'form-699'],
    link: { to: '/templates/employee-offboarding-checklist-form-template', label: 'תבנית לצ׳קליסט עזיבת עובד ב-Formy' },
  },
  {
    key: 'work-injury',
    title: 'כשעובד או עצמאי נפגע בעבודה',
    anchors: ['form-250', 'form-283', 'form-284'],
  },
  {
    key: 'volunteers',
    title: 'הפניית מתנדבים וביטוח מתנדבים',
    anchors: ['form-252', 'form-253'],
  },
  {
    key: 'year-end',
    title: 'סוף שנת המס',
    anchors: ['form-106', 'form-126', 'form-1301', 'form-135'],
  },
  {
    key: 'representative',
    title: 'ייפוי כוח לרואה חשבון או ליועץ מס',
    anchors: ['form-poa-representative', 'form-btl-power-of-attorney'],
  },
  {
    key: 'self-employed',
    title: 'עצמאים ובעלי עסק',
    anchors: ['form-6101', 'form-5329', 'form-672', 'form-6127', 'form-1301', 'form-2542', 'form-283'],
  },
]

// A short line per card in a task group, where the card's title alone doesn't say
// what the form is for in that task. Keyed by `${group}:${anchor}`.
const taskLines = {
  'hiring:form-53': 'מוסרים לשירות התעסוקה את פרטי המשרה שרוצים לפרסם.',
  'hiring:form-5329': 'מגישים אותו כשפותחים תיק במס הכנסה, למשל כדי לדווח על העסקת עובדים.',
  'hiring:form-676': 'אחרי פתיחת תיק הניכויים, משלימים לביטוח הלאומי את פרטי התיק.',
  'hiring:form-101': 'העובד ממלא אותו בתחילת העבודה, ומחדש בכל שנת מס.',
  'payroll-reports:form-102': 'הדיווח הכללי והתשלום, עד ה-15 בכל חודש.',
  'payroll-reports:form-100': 'נתוני השכר של כל עובד. משדרים אותו יחד עם טופס 102.',
  'payroll-reports:form-126-btl': 'דיווח שכר חציוני ושנתי לביטוח הלאומי.',
  'leaving:form-106': 'המעסיק נותן אותו ביום שבו העובד מפסיק לעבוד.',
  'leaving:form-161': 'הודעת המעסיק כשעובד פורש, עם הבחירות של העובד לגבי מענקי הפרישה.',
  'leaving:form-1514': 'אישור על תקופת ההעסקה והשכר, לתביעה לדמי אבטלה כשהמעסיק לא שידר טופס 100, או כשסניף מבקש אותו.',
  'leaving:form-unemployment-claim': 'התביעה של העובד, עם תלושי שכר ואישור מהמעסיק על הפסקת העבודה.',
  'leaving:form-699': 'כשמפסיקים את הפעילות בתיק הניכויים.',
  'work-injury:form-250': 'המעסיק נותן לעובד שכיר הפניה לטיפול בקופת החולים.',
  'work-injury:form-283': 'עצמאי ממלא בעצמו בקשה לטיפול בקופת החולים.',
  'work-injury:form-284': 'הצהרת המעסיק, שמצרפים לתביעה לדמי פגיעה.',
  'volunteers:form-252': 'הגוף המוסמך ממלא את ההפניה לפני שהמתנדב מתחיל להתנדב.',
  'volunteers:form-253': 'גוף ציבורי מבקש אישור להפנות מתנדבים בעצמו.',
  'year-end:form-106': 'המעסיק נותן אותו לכל עובד עד 31 במרס שאחרי שנת המס.',
  'year-end:form-126': 'הדוח השנתי של המעסיק למס הכנסה, עד 30 באפריל.',
  'year-end:form-1301': 'הדוח השנתי של יחיד שחייב בדוח.',
  'year-end:form-135': 'החזר מס לשכיר שאינו חייב בדוח שנתי.',
  'representative:form-poa-representative': 'ייפוי כוח שבו הלקוח מסמיך מייצג מול רשות המסים.',
  'representative:form-btl-power-of-attorney': 'אישור מקוון לרואה חשבון או ליועץ מס שמחובר למערכת ייצוג הלקוחות של הביטוח הלאומי.',
  'self-employed:form-6101': 'פתיחת תיק עצמאי בביטוח הלאומי. מי שעדיין לא פתח תיק ברשות המסים יכול לפתוח את שני התיקים בתהליך אחד, באתר רשות המסים.',
  'self-employed:form-5329': 'פתיחת תיק במס הכנסה.',
  'self-employed:form-672': 'שינוי מקדמות דמי הביטוח כשההכנסה עולה או יורדת.',
  'self-employed:form-6127': 'הוראת קבע מחשבון הבנק לתשלום המקדמות. להוראת קבע בכרטיס אשראי יש טופס אחר, 6124.',
  'self-employed:form-1301': 'הדוח השנתי למס הכנסה.',
  'self-employed:form-2542': 'פטור מניכוי מס במקור, או הקטנה שלו.',
  'self-employed:form-283': 'טיפול רפואי אחרי תאונת עבודה.',
}

const formByAnchor = Object.fromEntries(governmentForms.map((form) => [form.anchorId, form]))

const formsByTask = taskGroups.map((group) => {
  const seenFormyLinks = new Set()
  return {
    key: group.key,
    title: group.title,
    link: group.link || null,
    items: group.anchors.map((anchorId) => {
      const form = formByAnchor[anchorId]
      const formyTo = form.formyTo || form.guideTo || null
      const showFormy = Boolean(formyTo) && !seenFormyLinks.has(formyTo)
      if (formyTo) seenFormyLinks.add(formyTo)
      const label = /\d/.test(form.code) ? form.code : (form.number ? `טופס ${form.number}` : form.code)
      return {
        anchorId,
        label,
        line: taskLines[`${group.key}:${anchorId}`] || form.shortName || form.title,
        formyTo: showFormy ? formyTo : null,
        formyLabel: form.formyTo ? (form.formyLabel || `לעמוד ${label} ב-Formy`) : `מדריך ${label}`,
      }
    }),
  }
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
    description: 'מדריכים לטפסים של הביטוח הלאומי: הדיווח החודשי של המעסיק, אישור המעסיק לתביעה ודמי אבטלה.',
    icon: 'i-lucide:umbrella',
    accentClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100',
    guides: [
      { to: '/blog/form-100-explained', title: 'טופס 100: הדיווח הפרטני של המעסיק', description: 'הדיווח החודשי שבו המעסיק מפרט לביטוח הלאומי את השכר של כל עובד, ולמה הוא חשוב בתביעות של העובד.' },
      { to: '/blog/form-1514-explained', title: 'טופס 1514: אישור מעסיק על תקופת ההעסקה והשכר', description: 'מי ממלא את האישור, מתי צריך אותו ומה עוד המעסיק נותן לעובד שתובע דמי אבטלה.' },
      { to: '/blog/form-1500-explained', title: 'טופס 1500: תביעה לדמי אבטלה', description: 'איך מגישים את התביעה לדמי אבטלה, באופן מקוון או בטופס ידני, ואילו מסמכים מצרפים אליה.' },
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
  { term: 'ייפוי כוח למייצג', definition: 'הסמכה של רואה חשבון, יועץ מס או עורך דין לייצג נישום מול רשות המסים, כמייצג ראשי או נוסף. מייצג מקושר מזין את הבקשה ביישום ייעודי; אחרים מוסרים במשרד של הרשות את טופס 2279א חתום בחתימות מקור. מול הביטוח הלאומי יש אישור נפרד: מבוטח או מעסיק מאשר באופן מקוון לרואה חשבון או ליועץ מס שמחובר למערכת ייצוג הלקוחות לקבל מידע ולטפל בתשלומים ובדמי ביטוח.' },
  { term: 'החזר מס לשכיר', definition: 'החזר של מס שנוכה ביתר. שכיר שאינו חייב בדוח שנתי מבקש אותו בטופס 135, באופן מקוון או בטופס מודפס, עד שש שנים אחורה. מי שחייב בדוח שנתי מבקש אותו בדוח עצמו, בטופס 1301.' },
  { term: 'פיצויי פיטורים ומענקי פרישה', definition: 'הסכומים שעובד מקבל כשהוא פורש מעבודה. המעסיק מדווח עליהם בטופס 161: הוא ממלא את חלקים א ו-ג, והעובד ממלא בחלק ב את הבחירות שלו לגבי המענקים.' },
  { term: 'דמי אבטלה', definition: 'גמלה מהביטוח הלאומי למי שהפסיק לעבוד כשכיר. לפי תנאי הזכאות של הביטוח הלאומי, מי שפוטר, הפסיק לעבוד מרצונו או יצא לחל"ת ביוזמת המעסיק עשוי להיות זכאי, ומי שיצא לחל"ת מיוזמתו לא יהיה זכאי. את התביעה מגישים תוך 12 חודשים מהיום שבו התייצבו לראשונה בשירות התעסוקה.' },
  { term: 'הצהרת מעסיק', definition: 'בפגיעה בעבודה: הטופס שבו המעסיק מתאר לביטוח הלאומי את הפגיעה של עובד שכיר ואת השכר שלו בארבעת החודשים שלפני הפסקת העבודה, וחותם עליו (טופס בל/284). מצרפים אותו לתביעה לדמי פגיעה.' },
  { term: 'הפניה למתנדב', definition: 'אישור חתום (טופס בל/252) שממלא גוף שמוסמך להפנות מתנדבים, כמו משרד ממשלתי, רשות מקומית או גוף ציבורי ששר העבודה אישר, לפני שהמתנדב מתחיל להתנדב. לפי הטופס, מתנדב שהופנה כך מבוטח "בדומה לביטוח החל על נפגעי עבודה". ההפניה תקפה לשנה לכל היותר.' },
  { term: 'חוות דעת של מומחה מס', definition: 'חוות דעת כתובה וחתומה של מומחה מס על חישוב המס, הפחתתו או מועד תשלומו. כשמתקיים בה אחד התנאים שבסעיף 131ד לפקודת מס הכנסה, למשל שכר טרחה שתלוי ביתרון המס, ומי שקיבל אותה עובר את הספים, מדווחים עליה בטופס 1345.' },
  { term: 'עמדה חייבת בדיווח', definition: 'עמדה שנישום נוקט בניגוד לעמדה שרשות המסים פרסמה. לפי סעיף 131ה לפקודת מס הכנסה מדווחים עליה בטופס 1346 כשהיתרון ממנה עובר את הסף: במס הכנסה, יותר מ-5 מיליון ₪ בשנת מס או יותר מ-10 מיליון ₪ בארבע שנות מס.' },
  { term: 'ניכוי מס במקור', definition: 'מס שהמשלם מנכה מהתשלום ומעביר לרשות המסים. בעל תיק שחייב בדוח שנתי יכול לבקש פטור מהניכוי או הקטנה שלו בטופס 2542.' },
  { term: 'תקן ישראלי 5568', definition: 'תקן הנגישות הישראלי לתכנים באינטרנט, המבוסס על הנחיות WCAG ברמה AA.' },
  { term: 'gov.il', definition: 'אתר הממשלה הרשמי של מדינת ישראל, שבו מתפרסמים עמודי השירות והטפסים של רשות המסים. את הטפסים של הביטוח הלאומי מפרסם אתר הביטוח הלאומי, btl.gov.il, ואת הטפסים של שירות התעסוקה מפרסם אתר שירות התעסוקה, taasuka.gov.il. כל קישור "למקור הרשמי" במאגר מוביל לאחד משלושת האתרים.' },
]

// Questions about the forms themselves; the FAQ above is about Formy.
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
    description: 'מתחילים מתבנית קיימת, למשל קליטת עובד חדש או איסוף מסמכים מלקוח (העלאת קבצים מ-Lite), או בונים טופס חדש. אפשר להעלות לוגו ולהתאים את המיתוג של הארגון.',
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
    description: 'המאגר מסביר מה כל טופס ומקשר למקור הרשמי. ב-Formy אפשר לבנות שאלון שאוסף מהלקוח פרטים ומסמכים (העלאת קבצים מ-Lite) לפני תיאום מס, בקשה להחזר מס או דוח שנתי. את הטופס הרשמי מגישים בדרך שהרשות קבעה.',
  },
  {
    label: 'משרדי עורכי דין',
    description: 'שאלוני קליטה, הסכמי שכר טרחה והצהרות שהלקוח ממלא וחותם עליהם מהנייד. ייפוי כוח למייצג מול רשות המסים נרשם בדרך שהרשות קבעה, בטופס 2279א.',
  },
  {
    label: 'מנהלי תפעול בעסקים קטנים ובינוניים',
    description: 'טפסים לאיסוף מידע ומסמכים (העלאת קבצים מ-Lite) מספקים, מלקוחות ומעובדים, בעברית ובלי נייר.',
  },
  {
    label: 'עמותות ומלכ"רים',
    description: 'איסוף טפסים מתורמים, מתנדבים ומקבלי שירות, כולל הצהרות והסכמות לפי חוק הגנת הפרטיות. במאגר גם טפסי הביטוח הלאומי להפניית מתנדבים: 252 ו-253.',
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
    title: 'טופס בל/250: הסבר ותבנית לדוח אירוע פנימי',
    description: 'הסבר על הטופס הרשמי של הביטוח הלאומי לעובד שכיר שנפגע בתאונת עבודה, ותבנית ב-Formy שבה המעסיק מתעד את האירוע אצלו. התבנית אינה הטופס הרשמי.',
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
    title: 'טופס 501: הסבר ותבנית לאיסוף פרטי התביעה',
    description: 'תביעת מעסיק להחזרת תגמולי מילואים מהביטוח הלאומי, ותבנית ב-Formy לאיסוף פרטי התביעה. על תקופות שירות בזמן המלחמה מעסיקים פטורים מלצרף לתביעה אישור צבאי 3010.',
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
    to: '/templates/form-6101',
    title: 'טופס 6101: הסבר ושאלון הכנה לתיק עצמאי',
    description: 'פתיחת תיק עצמאי בביטוח הלאומי, עדכון וסגירה: איזו דרך מתאימה ומה בא אחרי הפתיחה, ושאלון ב-Formy שאוסף את הפרטים מראש. השאלון אינו מגיש דבר לביטוח הלאומי.',
    icon: 'i-lucide:briefcase',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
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
    answer: 'לא. Formy היא מערכת פרטית ליצירת טפסים דיגיטליים, ולא גוף ממשלתי. במאגר ריכזנו טפסים נפוצים של רשות המסים, הביטוח הלאומי ושירות התעסוקה, עם קישור לעמוד של כל טופס באתר הרשמי. לבדיקת זכאות, לנוסח העדכני של הטופס ולדרך ההגשה פונים למקור הרשמי או לאיש מקצוע.',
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
    answer: 'בכל כרטיס במאגר יש כפתור "למקור הרשמי", שמוביל לעמוד הטופס באתר רשות המסים ב-gov.il, באתר הביטוח הלאומי או באתר שירות התעסוקה. בטופס מקוון של הביטוח הלאומי, המקור הרשמי הוא העמוד שמפרט אותו, וכפתור נוסף פותח את הטופס המקוון עצמו. מתחת לכפתורים מופיעים גרסת הטופס, כשיש לו מהדורה מודפסת, והתאריך האחרון שבו השווינו את הכרטיס למקור. אם הרשות עדכנה את הטופס מאז, ההנחיה שלה גוברת.',
  },
  {
    question: 'מה עם נגישות הטופס לפי החוק הישראלי?',
    answer: 'Formy נותנת בסיס נגישות: RTL, תוויות לשדות, הודעות שגיאה בטקסט וניווט במקלדת ברכיבי הליבה. זה לא אישור עמידה בתקן ישראלי 5568: את הטופס הסופי, עם התוכן, הצבעים וההטמעה שלו, בודקים לפני פרסום. אפשר להוסיף לטופס קישור להצהרת הנגישות של הארגון ולשנות צבעים וגודל טקסט.',
  },
  {
    question: 'מי רואה את הנתונים שמולאו בטופס?',
    answer: 'הנתונים נשלחים מהדפדפן ל-Formy בחיבור מוצפן ונגישים רק למי שיצר את הטופס ולמי שקיבל הרשאה במרחב העבודה. אפשר לקבל התראה במייל, להפנות את ההגשות ל-Google Sheets פרטי, לחבר אוטומציה ב-Make או ל-Webhook של המערכת הפנימית של הארגון. מ-Lite אפשר גם לבחור מי עוד מקבל את ההתראה ולשלוח לממלא עותק של ההגשה במייל.',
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
          { '@type': 'Thing', name: 'שירות התעסוקה' },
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
          {
            '@type': 'GovernmentOrganization',
            name: 'שירות התעסוקה',
            url: 'https://www.taasuka.gov.il/',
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
        headline: 'מאגר טפסים ממשלתיים נפוצים בישראל: רשות המסים, הביטוח הלאומי ושירות התעסוקה',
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
        // The one Formy product node (`<origin>/#software-application`), with the
        // description every other surface gives it; this page adds what it shows.
        ...buildFormySoftwareApplicationCore({ origin: seoOrigin.value, appName: appName.value }),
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
          // A card whose Formy link is a section of another page (283, 284, 672, 6127,
          // 6124, 6134, 252, 253) is listed by its own card here, so no two items share a URL.
          url: form.formyTo && !form.formyTo.includes('#')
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
