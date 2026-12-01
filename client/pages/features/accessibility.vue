<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-hero-heading"
    >
      <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="hover:text-brand-700">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">טפסים נגישים</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">
            יכולות Formy &middot; בסיס נגישות לטפסים בעברית
          </p>
          <h1
            id="ax-hero-heading"
            class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
          >
            נגישות בטפסים של Formy: מה מובנה, מה בודקים בעצמכם ומה החוק דורש
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            הטפסים של Formy מוצגים בעברית ומימין לשמאל, עם תוויות לרכיבי הקלט המרכזיים, הודעות שגיאה בטקסט, ניווט במקלדת וכיבוד העדפת הפחתת תנועה. היעד שלנו הוא <span class="font-semibold">WCAG 2.1 ברמה AA</span>, יחד עם התוספות של <span class="font-semibold">תקן ישראלי 5568</span>, כמו כותרות לקטעים. בדף הזה כתוב גם מה בדקנו בפועל, ומה עוד לא.
          </p>
          <p class="mt-4 max-w-2xl text-sm leading-6 text-ink-600">
            חשוב: בסיס נגישות אינו אישור עמידה בתקן. התוכן, צבעי המותג, סדר השדות, אופן ההטמעה והבדיקה של הטופס הסופי נשארים חלק מאחריות המפרסם.
          </p>
          <p class="mt-3 max-w-2xl text-sm leading-6 text-ink-600" data-testid="ax-checked-date">
            נבדק ב-<time :datetime="lastUpdatedIso">{{ checkedOnLabel }}</time>: המקורות המשפטיים שבדף, וטופס אחד שבדקנו בעצמנו (<a href="#tested" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">מה בדקנו</a>).
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <NuxtLink
              :to="primaryCta.to"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
            >
              {{ primaryCta.label }}
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
            </NuxtLink>
            <NuxtLink
              to="/accessibility-statement"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
            >
              הצהרת הנגישות של Formy
            </NuxtLink>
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
          <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
        </div>
        <div class="lg:col-span-5">
          <figure>
          <picture>
          <CaptureSources
          :jpg="heroShot.jpg"
          :webp="heroShot.webp"
          sizes="(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)"
          />
          <img
          :src="publicAssetUrl(heroShot.jpg)"
          :alt="heroShot.alt"
          width="1200"
          height="737"
          class="h-auto w-full rounded-lg border border-ink-100 bg-white shadow-pop"
          loading="eager"
          decoding="async"
          fetchpriority="high"
          >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ heroShot.caption }}</figcaption>
          </figure>
        </div>
      </div>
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

    <!-- Overview / value -->
    <section
      id="overview"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-overview-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למה זה חשוב</p>
          <h2 id="ax-overview-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה מובנה בטפסים של Formy, ומה עדיין בעבודה
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            עסק שמפרסם טופס באתר עשוי להידרש להנגיש אותו לאנשים עם מוגבלות. תוסף ויג&apos;ט מרחף לבדו אינו מתקן סמנטיקה, תוויות או התנהגות מקלדת. Formy מטפלת בחלק מהחסמים ברמת הרכיב, כדי לתת נקודת פתיחה טובה יותר לבדיקה ולהתאמה של הטופס הסופי.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="value in valueProps"
            :key="value.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div :class="['inline-flex h-10 w-10 items-center justify-center rounded-md', value.accentClass]" aria-hidden="true">
              <UIcon :name="value.icon" class="h-5 w-5" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ value.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ value.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- What we tested -->
    <section
      id="tested"
      class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-tested-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">בדיקה מתועדת</p>
          <h2 id="ax-tested-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה בדקנו בטופס של Formy, ומה עוד לא
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            ב-<time :datetime="lastUpdatedIso">{{ checkedOnLabel }}</time> בדקנו טופס אחד שיצרנו מהתבנית
            <NuxtLink
              :to="testedForm.templatePath"
              class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
            >{{ testedForm.templateName }}</NuxtLink>,
            בסגנון הקלאסי ועם נתונים בדויים, ב-{{ testedForm.environment }}. זו בדיקה של טופס אחד ולא ביקורת עמידה של המוצר כולו: טופס עם שדות, צבעים או תוכן אחרים צריך בדיקה משלו.
          </p>
        </div>
        <div class="mt-10 overflow-x-auto rounded-lg border border-ink-100 bg-white shadow-sm">
          <table class="w-full text-sm leading-6" data-testid="ax-tested-table">
            <caption class="sr-only">
              מה בדקנו ב-{{ checkedOnLabel }} בטופס לדוגמה, ומה ראינו
            </caption>
            <thead class="bg-surface-sunken/60 text-ink-950">
              <tr>
                <th scope="col" class="px-4 py-3 text-start font-bold sm:px-6">
                  מה בדקנו
                </th>
                <th scope="col" class="px-4 py-3 text-start font-bold sm:px-6">
                  מה ראינו
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100">
              <tr
                v-for="check in testedChecks"
                :key="check.title"
                class="align-top"
              >
                <th scope="row" class="px-4 py-4 text-start font-semibold text-ink-950 sm:px-6">
                  {{ check.title }}
                  <span
                    :class="[
                      'mt-1 block w-fit rounded-full px-2 py-0.5 text-xs font-bold',
                      check.tested ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900',
                    ]"
                  >{{ check.tested ? 'עבר' : 'לא נבדק' }}</span>
                </th>
                <td class="px-4 py-4 text-ink-700 sm:px-6">
                  {{ check.result }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-6 max-w-3xl text-sm leading-6 text-ink-600">
          חלק מהבדיקות האלה אפשר לעשות גם בעצמכם, על הטופס שבניתם. בסרטון
          <NuxtLink
            to="/videos/accessible-form-keyboard-check"
            class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
          >בדיקת נגישות לטופס לפני שמפרסמים</NuxtLink>
          רואים שלוש מהן: מעבר על הטופס במקלדת בלבד, קריאת הודעות השגיאה וצפייה בטופס בטלפון.
        </p>
      </div>
    </section>

    <!-- Legal context -->
    <section
      id="legal"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-legal-heading"
    >
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-5">
          <p class="text-sm font-semibold text-brand-700">המסגרת בישראל</p>
          <h2 id="ax-legal-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה החוק דורש: התקנות, תקן ישראלי 5568 והצהרת הנגישות
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע&quot;ג-2013, חלות על &quot;שירות אינטרנט&quot;: תכנים &quot;המוצגים למשתמש באמצעות אתרי אינטרנט, מסמכים או יישומים (אפליקציות)&quot;, שנועדו לתת לו שירות ציבורי או מידע על שירות כזה (תקנה 35). שירות ציבורי מוגדר בסעיף 19י לחוק, והוא כולל גם שירותים שעסקים נותנים לציבור, כמו מסחר, בנקאות, בריאות וחינוך (התוספת השנייה לחוק). מי שחלות עליו התקנות מנגיש את השירות לפי תקן ישראלי 5568 ברמה AA (תקנה 35א(א)), ויש פטורים ודרישות מופחתות, למשל בתקנה 35ו.
          </p>
          <p class="mt-4 text-sm leading-6 text-ink-500">
            דף זה תיאורי בלבד ואינו ייעוץ משפטי. אם החובות האלה חלות עליכם תלוי בשירות שאתם נותנים ובארגון שלכם, לא בכלי שבו בניתם את הטופס.
          </p>
          <ul class="mt-6 space-y-2 text-sm leading-6 text-ink-500" data-testid="ax-legal-sources">
            <li v-for="source in legalSources" :key="source.href">
              <a
                :href="source.href"
                target="_blank"
                rel="noopener nofollow"
                class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >{{ source.label }}</a>: {{ source.note }}
            </li>
          </ul>
        </div>
        <div class="lg:col-span-7">
          <dl class="grid gap-4 sm:grid-cols-2">
            <div
              v-for="point in legalPoints"
              :key="point.title"
              class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
            >
              <dt class="text-base font-bold text-ink-950">{{ point.title }}</dt>
              <dd class="mt-2 text-sm leading-6 text-ink-600">{{ point.description }}</dd>
            </div>
          </dl>
          <p class="mt-6 text-sm leading-6 text-ink-600">
            WCAG מחלק את קריטריוני ההצלחה שלו לשלוש רמות, A, AA ו-AAA, וכל קריטריון מוסבר בנוסח המלא של
            <a
              href="https://www.w3.org/TR/WCAG21/"
              target="_blank"
              rel="noopener nofollow"
              class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
            >WCAG 2.1 באתר W3C</a>.
          </p>
        </div>
      </div>
    </section>

    <!-- Capabilities -->
    <section
      id="capabilities"
      class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-capabilities-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">מה מקבלים מובנה</p>
          <h2 id="ax-capabilities-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            תשתית נגישות שמגיעה עם טפסי Formy
          </h2>
        </div>
        <ul class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="capability in capabilities"
            :key="capability.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-lg font-bold text-ink-950">{{ capability.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ capability.description }}</p>
            <ul class="mt-4 space-y-2 text-sm text-ink-700">
              <li
                v-for="bullet in capability.bullets"
                :key="bullet"
                class="flex items-start gap-2"
              >
                <span class="flex h-5 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
                </span>
                <span>{{ bullet }}</span>
              </li>
            </ul>
          </li>
        </ul>
      </div>
    </section>

    <!-- Workflow -->
    <section
      id="workflow"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-workflow-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">איך מנגישים בפועל</p>
          <h2 id="ax-workflow-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            ארבעה שלבים מבסיס המוצר ועד בדיקת הטופס הסופי
          </h2>
        </div>
        <ol class="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in workflowSteps"
            :key="step.title"
            class="relative rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              {{ index + 1 }}
            </span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.description }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Builder checklist -->
    <section
      id="checklist"
      class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-checklist-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">צ&apos;קליסט בעת בניית טופס</p>
          <h2 id="ax-checklist-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה לבדוק בעורך Formy כדי לשפר את נגישות הטופס
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            חלק מתשתית הנגישות מגיע עם רכיבי הטופס, אבל החלטות שנוגעות לתוכן, למיתוג ולסדר השדות נשארות באחריות בעלי הטופס.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="item in builderChecklist"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Use cases -->
    <section
      id="use-cases"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-usecases-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">למי זה קריטי</p>
          <h2 id="ax-usecases-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            ארגונים שצריכים טפסים נגישים, ונקודת ההתחלה שהם מקבלים ב-Formy
          </h2>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="useCase in useCases"
            :key="useCase.label"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <h3 class="text-base font-bold text-ink-950">{{ useCase.label }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ useCase.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Comparison: widget vs built-in -->
    <section
      id="comparison"
      class="bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-compare-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">לא ויג&apos;ט נגישות</p>
          <h2 id="ax-compare-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            למה תוסף מרחף אינו תחליף לתשתית נגישה ולבדיקה
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            תוספי נגישות מרחפים (overlays) משנים סגנון בצד הלקוח, אך אינם מתקנים לבדם סמנטיקה, תוויות שדה או התנהגות מקלדת. Formy מטפלת בחלק מהנושאים ברמת הרכיב; גם כך נדרשת בדיקה של התוכן, ההתאמות וההטמעה הסופית.
          </p>
        </div>
        <div class="mt-10 grid gap-6 md:grid-cols-2">
          <article
            v-for="approach in comparison"
            :key="approach.title"
            :class="['rounded-lg border p-6 shadow-sm', approach.recommended ? 'border-brand-200 bg-white ring-1 ring-brand-100' : 'border-ink-100 bg-white']"
          >
            <h3 class="text-lg font-bold text-ink-950">{{ approach.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ approach.description }}</p>
            <dl class="mt-5 space-y-3 text-sm leading-6">
              <div>
                <dt class="font-semibold text-ink-950">מה באמת קורה</dt>
                <dd class="mt-1 text-ink-600">{{ approach.reality }}</dd>
              </div>
              <div>
                <dt class="font-semibold text-ink-950">השפעה על תקן 5568</dt>
                <dd class="mt-1 text-ink-600">{{ approach.standardImpact }}</dd>
              </div>
            </dl>
          </article>
        </div>
      </div>
    </section>

    <!-- Templates -->
    <section
      id="templates"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-templates-heading"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">תבניות מוכנות</p>
          <h2 id="ax-templates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            תבניות בעברית עם בסיס נגישות להתחלה מהירה
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            התבניות משתמשות באותה תשתית RTL וברכיבי הטופס של Formy. לפני פרסום חשוב לבדוק את התוכן, הצבעים, סדר השדות והתנהגות המקלדת של הטופס שבניתם.
          </p>
        </div>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="template in accessibleTemplates"
            :key="template.label"
            class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <NuxtLink :to="template.to" class="text-base font-bold text-brand-700 hover:text-brand-800">
              {{ template.label }}
            </NuxtLink>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ template.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Related -->
    <section
      class="bg-ink-50/60 px-5 py-14 sm:px-6 lg:px-10"
      aria-labelledby="ax-related-heading"
    >
      <div class="mx-auto max-w-7xl">
        <h2 id="ax-related-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          קריאה משלימה ביכולות Formy
        </h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li
            v-for="related in relatedLinks"
            :key="related.label"
            class="rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          >
            <NuxtLink :to="related.to" class="text-base font-bold text-brand-700 hover:text-brand-800">
              {{ related.label }}
            </NuxtLink>
            <p class="mt-1 text-sm leading-6 text-ink-600">{{ related.description }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="ax-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
          <h2 id="ax-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות נפוצות על נגישות טפסים ב-Formy
          </h2>
        </div>
        <div class="mt-8 space-y-3">
          <details
            v-for="(item, index) in faqItems"
            :key="item.question"
            class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
            :open="index === 0"
          >
            <summary class="flex cursor-pointer list-none items-start justify-between gap-4 text-base font-bold text-ink-950">
              <span>{{ item.question }}</span>
              <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p class="mt-3 text-sm leading-7 text-ink-700">{{ item.answer }}</p>
          </details>
        </div>
      </div>
    </section>

    <!-- Final CTA -->
    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="ax-final-heading">
      <div class="mx-auto flex max-w-7xl flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div class="max-w-2xl">
          <h2 id="ax-final-heading" class="text-3xl font-bold text-white sm:text-4xl">
            מוכנים להתחיל מטופס עם בסיס נגישות מובנה?
          </h2>
          <p class="mt-3 text-base leading-7 text-white/75">
            פותחים חשבון Formy בחינם, בוחרים תבנית ומקבלים את תשתית הנגישות של המוצר. לפני הפרסום משלימים בדיקת תוכן, מיתוג, מקלדת וטכנולוגיה מסייעת לפי הצורך.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="primaryCtaFinal.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50"
          >
            {{ primaryCtaFinal.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            :to="{ name: 'pricing', state: { ref: 'features_accessibility_final' } }"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/25 px-6 py-3 text-base font-bold text-white t-fast hover:border-white/50 hover:bg-white/10 hover:no-underline"
          >
            צפייה במחירים
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { FEATURE_HERO_SCREENSHOTS } from '~/data/seo/feature-hero-screenshots.js'
import CaptureSources from '~/components/pages/CaptureSources.vue'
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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/features/accessibility` : '/features/accessibility'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))
const publicAssetUrl = usePublicAssetUrl()
const heroShot = FEATURE_HERO_SCREENSHOTS['/features/accessibility']
const heroImage = heroShot.jpg
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'features_accessibility' } }, label: 'יצירת טופס נגיש' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'features_accessibility' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'features_accessibility' } }, label: 'התחלה בחינם' }
})

const primaryCtaFinal = computed(() => {
  const base = primaryCta.value
  if (typeof base.to === 'string') return { to: { path: base.to, query: { ref: 'features_accessibility_final' } }, label: base.label }
  return { to: { ...base.to, query: { ...(base.to.query || {}), ref: 'features_accessibility_final' } }, label: base.label }
})

const lastUpdatedIso = '2026-11-06'
const checkedOnLabel = '6 בנובמבר 2026'

const seoTitle = computed(() => `נגישות בטפסים: מה מובנה ומה בודקים לפני פרסום | ${appName.value}`)
const seoDescription = computed(() => `מה מובנה בטפסים של ${appName.value} (עברית ו-RTL, תוויות, מקלדת, שגיאות בטקסט), מה בדקנו בטופס לדוגמה, ומה דורשות התקנות ותקן ישראלי 5568 ברמה AA.`)
const seoKeywords = 'טפסים נגישים, נגישות טפסים, טופס נגיש בעברית, תקן ישראלי 5568, WCAG, WCAG 2.1, WCAG AA, נגישות אתרים בישראל, נגישות אתר, תקנות נגישות, נגישות שירות, התאמות נגישות, ARIA, קורא מסך, NVDA, VoiceOver, ניווט מקלדת, ניגודיות צבעים, RTL נגיש, הצהרת נגישות, נגישות Google Forms, נגישות Jotform, חלופה ל-overlay נגישות, Formy נגישות'

const heroProof = [
  'בדיקה מתועדת על טופס לדוגמה',
  'דפוסי ניווט במקלדת',
  'HTML סמנטי ו-ARIA',
  'כיבוד הפחתת תנועה',
]

const sectionNav = [
  { id: 'overview', label: 'סקירה' },
  { id: 'tested', label: 'מה בדקנו' },
  { id: 'legal', label: 'מה החוק דורש' },
  { id: 'capabilities', label: 'יכולות' },
  { id: 'workflow', label: 'איך מנגישים' },
  { id: 'checklist', label: 'צ׳קליסט' },
  { id: 'comparison', label: 'לא overlay' },
  { id: 'templates', label: 'תבניות' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const valueProps = [
  {
    icon: 'i-lucide-shield-check',
    accentClass: 'bg-brand-50 text-brand-700 ring-1 ring-brand-100',
    title: 'נגישות מובנית ברכיב, לא בתוסף חיצוני',
    description: 'רכיבי הטופס המרכזיים משתמשים בתוויות, HTML סמנטי ותפקידי ARIA לפי הצורך. תוסף מרחף אינו מחליף את העבודה הזו או בדיקה של הטופס הסופי.',
  },
  {
    icon: 'i-lucide-keyboard',
    accentClass: 'bg-violet-50 text-violet-700 ring-1 ring-violet-100',
    title: 'דפוסי ניווט במקלדת',
    description: 'רכיבי ליבה תומכים ב-Tab, Shift+Tab, Enter ורווח. בדיקה שיטתית של כל מסכי העריכה ומצבי המיקוד עדיין בתהליך.',
  },
  {
    icon: 'i-lucide-contrast',
    accentClass: 'bg-amber-50 text-amber-700 ring-1 ring-amber-100',
    title: 'ברירות מחדל עם תשומת לב לניגודיות',
    description: 'צבעי המוצר ומצבי המיקוד נבחרו מתוך תשומת לב לניגודיות. צבעים ותמונות שמוגדרים על ידי בעל הטופס דורשים בדיקה נוספת.',
  },
  {
    icon: 'i-lucide-ear',
    accentClass: 'bg-cyan-50 text-cyan-700 ring-1 ring-cyan-100',
    title: 'תשתית לטכנולוגיות מסייעות',
    description: 'HTML סמנטי ו-ARIA נועדו לתמוך בקוראי מסך. עם קוראי מסך עצמם עוד לא בדקנו את הטפסים.',
  },
  {
    icon: 'i-lucide-alert-circle',
    accentClass: 'bg-rose-50 text-rose-700 ring-1 ring-rose-100',
    title: 'הודעות שגיאה גם בטקסט',
    description: 'שגיאות מוצגות בצבע ובטקסט בעברית. בסגנון הקלאסי, שליחה עם שדה חסר מעבירה את המיקוד לשדה הראשון שדורש תיקון, מסמנת אותו ב-aria-invalid, מקשרת אליו את הודעת השגיאה ב-aria-describedby וכותבת הודעת סטטוס לקוראי מסך. בסגנון הממוקד את זה עוד לא בדקנו.',
  },
]

const testedForm = {
  templatePath: '/templates/childcare-health-and-allergy-form-template',
  templateName: 'טופס מידע רפואי ואלרגיות למעון יום ולמשפחתון',
  environment: 'Chromium 145 (דרך Playwright) על macOS',
}

const testedChecks = [
  {
    title: 'מילוי ושליחה במקלדת בלבד',
    tested: true,
    result: 'מילאנו את הטופס ושלחנו אותו בלי עכבר: Tab למעבר בין הרכיבים, חץ למטה ורווח לבחירה באפשרויות, רווח לתיבת הסימון ו-Enter לשליחה. מסגרת המיקוד נראתה בכל עצירה של המקלדת: בשדות, בכפתור השליחה ובקישורים שמתחת לטופס.',
  },
  {
    title: 'מעבר לשדה הראשון שחסר',
    tested: true,
    result: 'שליחה עם שדות חובה ריקים העבירה את המיקוד לשדה הראשון שחסר. השדה סומן ב-aria-invalid="true", והוא מקושר ב-aria-describedby לטקסט העזרה שלו ולהודעת השגיאה.',
  },
  {
    title: 'הודעת סטטוס לקוראי מסך',
    tested: true,
    result: 'באזור ההודעות שמיועד לקוראי מסך (role="status") נכתב: "8 שדות דורשים תיקון. הועברת לשדה הראשון." איך קוראי מסך מקריאים את ההודעה לא בדקנו.',
  },
  {
    title: 'הודעות שגיאה בטקסט',
    tested: true,
    result: 'ליד כל שדה שחסר הופיעה הודעה כתובה, למשל "השדה שם הילד או הילדה הוא שדה חובה.", ולא רק סימון בצבע.',
  },
  {
    title: 'שפה וכיוון',
    tested: true,
    result: 'הדף מוגדר lang="he" ו-dir="rtl", וגם הטופס עצמו מוצג מימין לשמאל.',
  },
  {
    title: 'הפחתת תנועה',
    tested: true,
    result: 'כשהדפדפן מבקש הפחתת תנועה (prefers-reduced-motion), סמל ההצלחה מופיע בלי אנימציה, וכפתור השליחה משתנה בלי מעבר מונפש.',
  },
  {
    title: 'בדיקה אוטומטית ב-axe-core 4.13',
    tested: true,
    result: 'בכללים של WCAG 2.0 ו-WCAG 2.1 ברמות A ו-AA לא נמצאו הפרות, ברוחב מסך של 1280 פיקסלים וגם של 320 פיקסלים, בלי גלילה לרוחב. בדיקה אוטומטית מוצאת רק חלק מהבעיות.',
  },
  {
    title: 'ניגודיות צבע, במדידה משלנו',
    tested: true,
    result: 'את 34 קטעי הטקסט ש-axe לא הצליח לדרג מדדנו בסקריפט שקורא את צבע הטקסט ואת צבע הרקע כפי שהדפדפן הציג אותם: 27 ביחס ניגודיות של 10.37:1 ו-7 ביחס של 7.81:1, מעל הסף של 4.5:1.',
  },
  {
    title: 'קוראי מסך',
    tested: false,
    result: 'לא בדקנו עם NVDA, JAWS, VoiceOver או TalkBack.',
  },
  {
    title: 'הגדלת טקסט ל-200%',
    tested: false,
    result: 'לא בדקנו הגדלה של הטקסט עצמו. בדקנו רק רוחב מסך צר, של 320 פיקסלים.',
  },
  {
    title: 'הסגנון הממוקד',
    tested: false,
    result: 'בדקנו רק את הסגנון הקלאסי. את הסגנון הממוקד, שבו מוצגת שאלה אחת בכל שלב, לא בדקנו.',
  },
]

const legalSources = [
  {
    label: 'תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע"ג-2013',
    href: 'https://www.nevo.co.il/law_html/law01/500_865.htm',
    note: 'תקנות 35, 35א, 35ה ו-35ו. מאגר נבו, נוסח שהתיקון האחרון בו פורסם במרץ 2022, נקרא ב-6 בנובמבר 2026',
  },
  {
    label: 'חוק שוויון זכויות לאנשים עם מוגבלות, התשנ"ח-1998',
    href: 'https://www.nevo.co.il/law_html/law01/p214m2_001.htm',
    note: 'סעיפים 19י ו-19מב והתוספת השנייה. מאגר נבו, נקרא ב-6 בנובמבר 2026',
  },
  {
    label: 'ת"י 5568 חלק 1, ספטמבר 2023',
    href: 'https://www.sii.org.il/lobby/standardization/standard-page/?id=6751&atch=10407',
    note: 'דף התקן בקטלוג מכון התקנים, פורסם ב-28 בספטמבר 2023. נקרא ב-6 בנובמבר 2026',
  },
  {
    label: 'תקנים רשמיים הפתוחים לציבור, מכון התקנים',
    href: 'https://www.sii.org.il/he/lobby/standardization/puublic-standards',
    note: 'מכאן אפשר לקרוא את נוסח ת"י 5568 חלק 1 עצמו, כולל ההקדמה ונספח ד עם השינויים הישראליים. נקרא ב-6 בנובמבר 2026',
  },
  {
    label: 'WCAG 2.1, W3C',
    href: 'https://www.w3.org/TR/WCAG21/',
    note: 'המלצת W3C, הנוסח מ-6 במאי 2025, כולל הפרק על מה נוסף ב-WCAG 2.1. נקרא ב-6 בנובמבר 2026',
  },
  {
    label: 'Developing an Accessibility Statement, W3C',
    href: 'https://www.w3.org/WAI/planning/statements/',
    note: 'המדריך של W3C לכתיבת הצהרת נגישות, עודכן ב-11 במרץ 2021. נקרא ב-6 בנובמבר 2026',
  },
]

const legalPoints = [
  {
    title: 'תקנה 35א: רמה AA לפי תקן 5568',
    description: 'מי שחלות עליו התקנות מנגיש את שירות האינטרנט שלו לפי תקן ישראלי 5568 ברמה AA. תקנה 35א(ג)(2) מזכירה במפורש טופס שנועד למילוי נתונים ומשמש לקבלת שירות.',
  },
  {
    title: 'תקן ישראלי 5568 חלק 1 (ספטמבר 2023)',
    description: 'התקן אימץ את WCAG 2.0 עם שינויים ותוספות ישראליים, והוא לא חל על מסמכים דיגיטליים, שבהם עוסק חלק 2. למשל, כותרות לקטעים (2.4.10) נדרשות בו כבר ברמה AA, ואילו כתוביות לשידור חי (1.2.4) ותיאור שמע לווידאו (1.2.5) הועברו בו לרמה AAA. היעד שלנו בטפסים של Formy הוא WCAG 2.1 ברמה AA, שמוסיף קריטריונים כמו התאמה למסך צר (1.4.10) והודעות סטטוס (4.1.3), יחד עם התוספות הישראליות.',
  },
  {
    title: 'הצהרת נגישות (תקנה 35ה)',
    description: 'מי שחלות עליו התקנות מציין במקום בולט באתר הצהרת נגישות לפי הנחיות התקן: אילו התאמות ביצע, פרטי רכז הנגישות אם חובה למנות אותו, ודרך ליצור קשר כדי לדווח על בעיה או לבקש הנגשה. ל-Formy יש הצהרה משלה. כלי שמכין הצהרה בשבילכם אין לנו.',
  },
  {
    title: 'רכז נגישות (סעיף 19מב לחוק)',
    description: 'מי שאחראי לשירות ציבורי ומעסיק 25 עובדים לפחות ממנה מבין עובדיו רכז נגישות, שנותן לציבור מידע על נגישות השירות ומייעץ על החובות לפי החוק.',
  },
]

const capabilities = [
  {
    title: 'תוויות וסמנטיקה בעברית',
    description: 'רכיבי קלט מרכזיים מקבלים label שמקושר ב-for/id, ורכיבים מורכבים משתמשים ב-ARIA לפי הצורך.',
    bullets: [
      'label גלוי לרכיבי קלט מרכזיים',
      'שמות נגישים לכפתורי אייקון מרכזיים',
      'aria-live="polite" במצבי שמירה והודעות נבחרות',
    ],
  },
  {
    title: 'מצבי מיקוד ברכיבים מרכזיים',
    description: 'רכיבי ליבה רבים כוללים focus-visible ברור. כיסוי מלא במסכי העריכה ובכל התאמות המותג עדיין נבדק.',
    bullets: [
      'הילה או קו מתאר ברכיבי טופס מרכזיים',
      'מצבי מקלדת נפרדים ממצבי hover',
      'תיקון הדרגתי של רכיבים שמסתירים outline',
    ],
  },
  {
    title: 'מערכת צבעים שניתנת לבדיקה',
    description: 'ברירות המחדל נבחרו מתוך תשומת לב לקריאות, אך אין כרגע אכיפת ניגודיות אוטומטית לכל צבע מותג שהמשתמש בוחר.',
    bullets: [
      'צבעי בסיס עקביים ברחבי המוצר',
      'הודעות שגיאה אדומות עם טקסט מודגש, לא רק צבע',
      'המלצה לבדוק צבעי מותג לפני פרסום',
    ],
  },
  {
    title: 'ולידציה והודעות שגיאה בעברית',
    description: 'הודעות שגיאה מוצגות בצבע ובטקסט. שדה שדורש תיקון מסומן ב-aria-invalid, והודעת השגיאה מקושרת אליו ב-aria-describedby. בסגנון הקלאסי המיקוד עובר לשדה הראשון שחסר.',
    bullets: [
      'טקסט שגיאה בעברית ברורה (לא רק "Field required")',
      'מעבר מיקוד לשדה הראשון שחסר, בסגנון הקלאסי',
      'הודעת סטטוס לקוראי מסך כשהשליחה נעצרת, בסגנון הקלאסי',
    ],
  },
  {
    title: 'מבנה סמנטי ברכיבי הליבה',
    description: 'Formy מעדיפה רכיבי HTML מקוריים כמו label, input ו-button ומשלימה ARIA ברכיבים מותאמים אישית.',
    bullets: [
      'label שמקושר לשדות קלט מרכזיים',
      'button במקום div לחיץ ברכיבי פעולה',
      'בדיקה מתמשכת של היררכיית כותרות וקבוצות שדות',
    ],
  },
  {
    title: 'פריסה רספונסיבית ומגע',
    description: 'הטפסים מותאמים למסכים קטנים ומשתמשים בבקרות שניתנות להפעלה במגע, בלי להסתמך רק על hover.',
    bullets: [
      'פריסה שמסתגלת לרוחב מסך קטן',
      'פעולות מרכזיות שאינן תלויות ב-hover',
      'קוראי מסך במובייל עוד לא נבדקו',
    ],
  },
  {
    title: 'PDF טקסטואלי בעברית',
    description: 'מסמך ה-PDF מופק כטקסט בעברית ולא כתמונה סרוקה. בשלב זה Formy אינה מצהירה על PDF מתויג או על עמידה ב-PDF/UA.',
    bullets: [
      'טקסט אמיתי שניתן לחיפוש ולהעתקה',
      'תמיכה בעברית ובכיוון RTL במסמך',
      'אין עדיין התחייבות לסדר קריאה בקורא מסך',
    ],
  },
  {
    title: 'יכולת התאמה למשתמש',
    description: 'הטופס מכבד העדפות מערכת נבחרות. הגדלת טקסט ל-200% ומצבי ניגודיות מאולצת עוד לא נבדקו.',
    bullets: [
      'prefers-reduced-motion מבטל אנימציות מסיחות',
      'prefers-color-scheme לכיבוד מצב כהה במערכת',
      'הגדלת טקסט ל-200% עוד לא נבדקה',
    ],
  },
]

const workflowSteps = [
  {
    title: 'בוחרים תבנית או טופס בעברית',
    description: 'תבניות Formy מתחילות בעברית וב-RTL ומשתמשות ברכיבי הליבה של המוצר. מתאימים ובודקים את התוכן לפני הפרסום.',
  },
  {
    title: 'בודקים תוויות, הוראות ושדות חובה',
    description: 'מוודאים שלכל שדה יש תווית טקסט בעברית, שהשדות החובה מסומנים בבירור ושההוראות לטופס ברורות.',
  },
  {
    title: 'מתאימים את הגדרות המותג לנגישות',
    description: 'בודקים ניגודיות, פונט קריא ו-RTL אחרי כל שינוי בצבעי המותג, בתמונות וברכיבי התוכן.',
  },
  {
    title: 'מפרסמים ומצרפים להצהרת נגישות',
    description: 'מפרסמים את הטופס בקישור או בהטמעה באתר, ומקשרים אותו מהצהרת הנגישות של האתר שלכם.',
  },
]

const builderChecklist = [
  {
    title: 'תווית טקסט לכל שדה',
    description: 'מעבר ל-placeholder, ודאו שיש לכל שדה תווית טקסט בעברית שמוצגת בעת מילוי הטופס.',
  },
  {
    title: 'הוראות הגשה ברורות בראש הטופס',
    description: 'הסבר קצר בעברית פשוטה על מטרת הטופס, על שדות החובה ועל מה שיקרה אחרי השליחה.',
  },
  {
    title: 'סדר שדות לוגי וצפוי',
    description: 'שמרו על סדר הגיוני (פרטים אישיים, אחריהם פרטי פנייה ובסוף הסכמות) כך שהפוקוס במקלדת זורם בטבעיות.',
  },
  {
    title: 'הסכמות מסומנות כצ׳ק-בוקס נפרד',
    description: 'הסכמה לדיוור, לתנאי שימוש או למדיניות פרטיות צריכה להיות צ׳ק-בוקס עם טקסט מלא, לא תיבה דיפולטית מסומנת מראש.',
  },
  {
    title: 'הודעות שגיאה מנוסחות בעברית פשוטה',
    description: 'במקום "Invalid input" או "שדה חובה", ניסחו "אנא הזינו אימייל תקין" או "יש למלא שם מלא לפני המשך".',
  },
  {
    title: 'בלי תזוזות אוטומטיות',
    description: 'הימנעו מ-scroll אוטומטי אגרסיבי, מאנימציות חוזרות ומ-pop-ups שקופצים תוך כדי מילוי הטופס.',
  },
]

const useCases = [
  {
    label: 'משרדי ממשלה ורשויות מקומיות',
    description: 'טפסי פנייה לציבור, בקשות ורישום לשירותים דורשים בדיקת עמידה בדרישות הנגישות שחלות על הרשות והשירות.',
  },
  {
    label: 'קופות חולים, בתי חולים ומרפאות',
    description: 'הצהרות בריאות, הזמנת תור וטופסי הסכמה מדעת, לציבור מגוון, כולל אנשים עם מוגבלות חושית או מוטורית.',
  },
  {
    label: 'מערכת חינוך, בתי ספר ואקדמיה',
    description: 'אישורי הורים, רישום לחוגים, סקרי הורים וטפסים למרצים ולסטודנטים, שממלאים הורים, תלמידים וסטודנטים עם צרכים שונים.',
  },
  {
    label: 'עמותות וגופי שירות חברתי',
    description: 'הרשמה לתוכניות, בקשות תמיכה ומשוב ממקבלי שירות, שבין ממלאיהם יש גם אנשים עם מוגבלות.',
  },
  {
    label: 'בנקים, ביטוח ושירותים פיננסיים',
    description: 'בקשות שירות, פתיחת חשבון וטפסי עדכון פרטים. בנקאות, אשראי, ביטוח ופנסיה מופיעים ברשימת השירותים הציבוריים שבתוספת השנייה לחוק.',
  },
  {
    label: 'מסחר ושירות לקוחות',
    description: 'טפסי יצירת קשר, החזרים, תלונות ופניות שירות באתר עסקי. אם התקנות חלות על העסק, גם הטפסים האלה הם חלק משירות האינטרנט שצריך להנגיש.',
  },
]

const comparison = [
  {
    title: 'תוסף נגישות מרחף (overlay)',
    description: 'ויג׳ט JavaScript שמתווסף לאתר ומציע למשתמש "כלי נגישות" כמו הגדלת טקסט וניגודיות.',
    reality: 'משנה סגנון בצד הלקוח. לא מתקן תוויות שדה חסרות, לא משנה סמנטיקה, לא מטפל ב-aria-invalid ולא משפיע על קוראי מסך.',
    standardImpact: 'אינו מספק עמידה בתקן 5568 או ב-WCAG מעצם קיומו. אם הטופס שמתחתיו לא נגיש, התוסף לא משנה את זה.',
    recommended: false,
  },
  {
    title: 'נגישות מובנית ב-Formy',
    description: 'רכיבי הליבה משלבים HTML סמנטי, ARIA לפי הצורך, RTL ודפוסי מקלדת כחלק מהמוצר.',
    reality: 'העבודה ברמת הקוד מפחיתה חסמים שתוסף מרחף אינו פותר. עדיין צריך לבדוק את התוכן, המיתוג, ההטמעה והזרימה הסופית.',
    standardImpact: 'מספק בסיס לעבודה לקראת ת״י 5568 ו-WCAG, אך אינו אישור עמידה או תחליף לביקורת של הטופס המפורסם.',
    recommended: true,
  },
]

const accessibleTemplates = [
  {
    label: 'טופס יצירת קשר עם בסיס נגישות',
    description: 'תבנית קלאסית לאתר עסקי, עם תוויות גלויות, הודעות שגיאה בטקסט והודעת תודה ברורה.',
    to: '/templates/client-inquiry-service-request-form-template',
  },
  {
    label: 'טופס הרשמה לאירוע',
    description: 'הרשמה לאירוע, סדנה או כנס, עם מקום להסדרי הנגישות ושדה לבקשת התאמה.',
    to: '/templates/business-event-registration-form-template',
  },
  {
    label: 'בקשת פנייה לשירות לקוחות',
    description: 'טופס פנייה לשירות לקוחות עם קטגוריות פנייה, פרטי לקוח וצירוף קובץ (מ-Lite).',
    to: '/templates/customer-support-and-inquiry-form-template',
  },
  {
    label: 'מאגר תבניות בעברית',
    description: 'עשרות תבניות נוספות בעברית, כולן עם בסיס נגישות זהה.',
    to: { name: 'templates', state: { ref: 'features_accessibility' } },
  },
]

const relatedLinks = [
  {
    label: 'יכולות Formy: סקירה מלאה',
    description: 'כל היכולות של מערכת הטפסים הדיגיטליים בעברית, במקום אחד.',
    to: { name: 'features' },
  },
  {
    label: 'טפסים בעברית ו-RTL מלא',
    description: 'איך נראה RTL אמיתי בטופס דיגיטלי בעברית, ולא תרגום של Google Forms.',
    to: '/features/hebrew-rtl-forms',
  },
  {
    label: 'חתימה דיגיטלית בעברית',
    description: 'איסוף חתימה בתוך טופס בעברית, עם תיעוד ראיות ו-PDF טקסטואלי; נדרשת בדיקת נגישות של הזרימה הסופית.',
    to: '/features/digital-signature',
  },
  {
    label: 'ייצוא PDF טקסטואלי בעברית',
    description: 'מסמך PDF טקסטואלי בעברית שניתן לחיפוש ולהעתקה; אין כרגע הצהרת PDF/UA.',
    to: '/features/pdf-export',
  },
  {
    label: 'הצהרת הנגישות של Formy',
    description: 'יעד הנגישות, מה כבר קיים, המגבלות הידועות ואיך לדווח לנו על בעיית נגישות.',
    to: '/accessibility-statement',
  },
  {
    label: 'מחירים ומסלולים',
    description: 'מסלול חינמי להתחלה ומסלולים בתשלום לעסקים פעילים, עם חיוב בשקלים.',
    to: { name: 'pricing', state: { ref: 'features_accessibility_related' } },
  },
]

const faqItems = [
  {
    question: 'איזו רמת נגישות נדרשת בישראל?',
    answer: 'מי שחלות עליו תקנות נגישות השירות מנגיש את שירות האינטרנט שלו לפי תקן ישראלי 5568 ברמה AA (תקנה 35א(א)). WCAG מחלק את הקריטריונים שלו לשלוש רמות, A, AA ו-AAA, ורמה AA כוללת את הקריטריונים של A ושל AA. חלק 1 של התקן הישראלי, במהדורת ספטמבר 2023, אימץ את WCAG 2.0 עם שינויים: למשל, כותרות לקטעים (2.4.10) נדרשות בו כבר ברמה AA, וכתוביות לשידור חי (1.2.4) הועברו בו לרמה AAA. בתקנה 35ו יש פטורים ודרישות מופחתות. את הטפסים של Formy אנחנו בונים לפי WCAG 2.1 ברמה AA, אבל העמידה נקבעת לפי הטופס הסופי ודורשת בדיקה.',
  },
  {
    question: 'האם טופס Formy עומד בתקן ישראלי 5568 ו-WCAG 2.1 AA?',
    answer: 'אי אפשר לקבוע עמידה בתקן לפי בחירת מערכת בלבד. Formy מספקת בסיס הכולל עברית ו-RTL, סמנטיקה ודפוסי מקלדת, אך טרם הושלמה ביקורת עמידה מלאה לכל רכיבי המוצר. ב-6 בנובמבר 2026 בדקנו טופס אחד, ומה שבדקנו ומה שעוד לא מופיע בטבלה שבדף. התוכן, צבעי המותג, סדר השדות וההטמעה משפיעים על התוצאה ודורשים בדיקה לפני הפרסום.',
  },
  {
    question: 'האם אני עדיין צריך להתקין תוסף נגישות (overlay) באתר שלי?',
    answer: 'תוסף מרחף לבדו אינו מבטיח נגישות ואינו מתקן סמנטיקה, תוויות או התנהגות מקלדת. Formy מטפלת בחלק מהנושאים ברמת הרכיב, אך עדיין חשוב לבדוק את הטופס המפורסם עם מקלדת ועם טכנולוגיות מסייעות רלוונטיות.',
  },
  {
    question: 'אילו קוראי מסך נתמכים?',
    answer: 'את הטפסים עוד לא בדקנו עם קוראי מסך: לא עם NVDA, לא עם JAWS, לא עם VoiceOver ולא עם TalkBack, ואין מטריצת תמיכה לפי קורא מסך, דפדפן ומערכת הפעלה. Formy משתמשת ב-HTML סמנטי וב-ARIA כדי שקוראי מסך יוכלו לקרוא את הטופס, ולכן לפני פרסום כדאי לבדוק את הטופס שלכם עם קורא מסך אחד לפחות.',
  },
  {
    question: 'מה לגבי הצהרת הנגישות באתר שלי?',
    answer: 'לפי תקנה 35ה, מי שחלות עליו התקנות מציין באתר, במקום בולט, הצהרת נגישות: אילו התאמות ביצע, פרטי רכז הנגישות אם חובה למנות אותו, ודרך ליצור קשר כדי לדווח על בעיה או לבקש הנגשה. ההצהרה צריכה לשקף את המצב בפועל. אפשר לציין שהטופס נבנה ב-Formy, אבל אל תצהירו על עמידה ב-WCAG או בת״י 5568 בלי שבדקתם את הטופס וההטמעה הסופיים. כלי שמכין הצהרה אין ב-Formy, והמדריך של W3C שמקושר בדף מפרט מה לכלול בה.',
  },
  {
    question: 'איך אני יודע שהטופס שלי עצמו נגיש?',
    answer: 'מעבר לבסיס שהמערכת מספקת, יש כמה החלטות שתלויות בכם: לתת לכל שדה תווית טקסט ברורה, לסמן שדות חובה, לנסח הודעות שגיאה בעברית פשוטה, להוסיף alt לתמונות ולבדוק את ניגודיות ערכת המותג. השתמשו בצ׳קליסט שבדף ובדקו את הטופס הסופי במקלדת ובטכנולוגיה מסייעת רלוונטית.',
  },
  {
    question: 'האם אפשר להגדיל את הטקסט בטופס בלי לשבור את התצוגה?',
    answer: 'הפריסה רספונסיבית, ובטופס שבדקנו לא הייתה גלילה לרוחב גם ברוחב מסך של 320 פיקסלים. הגדלה של הטקסט עצמו ל-200% עוד לא בדקנו, ולכן כדאי לבדוק את הטופס הסופי בהגדלת דפדפן לפני הפרסום.',
  },
  {
    question: 'האם ה-PDF שנוצר מהטופס נגיש?',
    answer: 'ה-PDF של Formy מופק כטקסט בעברית ולא כתמונה סרוקה, ולכן ניתן לחפש ולהעתיק ממנו טקסט. בשלב זה איננו מצהירים על PDF מתויג, על סדר קריאה מובטח בקורא מסך או על עמידה ב-PDF/UA.',
  },
  {
    question: 'מה קורה כששוכחים למלא שדה חובה?',
    answer: 'בשליחה, שדה חובה שלא מולא מסומן בצבע ובהודעה כתובה בעברית. הוא מסומן גם ב-aria-invalid, והודעת השגיאה מקושרת אליו ב-aria-describedby. בסגנון הקלאסי המיקוד עובר לשדה הראשון שחסר, ובאזור ההודעות לקוראי מסך נכתב כמה שדות דורשים תיקון. בדקנו את זה ב-6 בנובמבר 2026 בטופס אחד. את הסגנון הממוקד עוד לא בדקנו, וגם לא איך קוראי מסך מקריאים את ההודעות.',
  },
  {
    question: 'מה ההבדל בין Formy לבין Google Forms או Jotform בנגישות?',
    answer: 'Formy מותאמת לעברית, עם כיוון RTL ברמת ה-DOM בכל הטופס. זו נקודת פתיחה טובה לטפסים בעברית, אך היא אינה מבטיחה עמידה בתקן בלי בדיקה של הטופס הסופי.',
  },
  {
    question: 'יש מסלול חינמי לנגישות?',
    answer: 'תשתית הנגישות הבסיסית של רכיבי הטופס זמינה גם במסלול החינמי. מסלולים בתשלום מוסיפים יכולות מוצר אחרות, אך בכל מסלול האחריות לבדיקת התוכן, המיתוג וההטמעה הסופיים נשארת אצל מפרסם הטופס.',
  },
  {
    question: 'אפשר לבדוק נגישות של טופס לפני פרסום?',
    answer: 'כן. אפשר לפתוח תצוגה מקדימה של הטופס ולנווט בו רק במקלדת (Tab, Shift+Tab, Enter ורווח), כמו בסרטון בדיקת הנגישות שמקושר בדף. כדאי גם לבדוק עם קורא מסך אחד לפחות, למשל NVDA או VoiceOver, ולוודא שכל תווית מוכרזת נכון ושהודעות השגיאה מוכרזות בשליחה.',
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
  ogImageAlt: () => `${appName.value}: נגישות בטפסים בעברית, מה מובנה ומה בודקים לפני פרסום`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: 'טפסים נגישים', url: '/features/accessibility' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'ax-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription.value,
        headline: 'נגישות בטפסים של Formy: מה מובנה, מה בודקים בעצמכם ומה החוק דורש',
        inLanguage: 'he-IL',
        datePublished: '2026-05-24',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(heroImage),
          width: heroShot.width,
          height: heroShot.height,
          caption: heroShot.caption,
        },
        about: [
          { '@type': 'Thing', name: 'נגישות אתרים' },
          { '@type': 'Thing', name: 'תקן ישראלי 5568' },
          { '@type': 'Thing', name: 'WCAG 2.1 AA' },
          { '@type': 'Thing', name: 'נגישות ברמה AA' },
          { '@type': 'Thing', name: 'תקנות שוויון זכויות לאנשים עם מוגבלות' },
        ],
        mentions: accessibleTemplates
          .filter((template) => typeof template.to === 'string')
          .map((template) => ({
            '@type': 'CreativeWork',
            name: template.label,
            url: seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to,
          })),
        mainEntity: { '@id': `${canonicalUrl.value}#service` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-software-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': `${canonicalUrl.value}#software`,
        name: appName.value,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription.value,
        accessibilityFeature: [
          'readingOrder',
          'structuralNavigation',
          'ARIA',
          'reducedMotion',
        ],
        accessibilityAPI: ['ARIA'],
        featureList: capabilities.flatMap((capability) => [capability.title, ...capability.bullets]),
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#software-application` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-service-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Service',
        '@id': `${canonicalUrl.value}#service`,
        serviceType: 'תשתית לבניית טפסים נגישים בעברית, מכוונת לעקרונות WCAG ות״י 5568',
        name: `טפסים נגישים בעברית ב-${appName.value}`,
        description: seoDescription.value,
        url: canonicalUrl.value,
        inLanguage: 'he-IL',
        availableLanguage: ['he-IL'],
        mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
        areaServed: { '@type': 'Country', name: 'IL' },
        audience: { '@type': 'BusinessAudience', audienceType: 'עסקים, רשויות, מוסדות חינוך וגופי שירות בישראל' },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        category: 'Accessibility',
        serviceOutput: [
          'טופס מקוון בעברית עם בסיס נגישות',
          'תצוגה תואמת RTL',
          'HTML סמנטי ודפוסי ניווט מקלדת',
          'PDF טקסטואלי בעברית',
        ],
        hasOfferCatalog: {
          '@type': 'OfferCatalog',
          name: 'יכולות נגישות',
          itemListElement: capabilities.map((cap) => ({
            '@type': 'Offer',
            itemOffered: {
              '@type': 'Service',
              name: cap.title,
              description: cap.description,
            },
          })),
        },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        termsOfService: seoOrigin.value ? `${seoOrigin.value}/terms-conditions` : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: `איך מפרסמים טופס נגיש בעברית עם ${appName.value}`,
        description: 'תהליך 4 שלבים לשיפור נגישות טופס בעברית: בוחרים תבנית, בודקים תוויות והוראות, מתאימים מיתוג, ובודקים את הטופס הסופי לפני הפרסום.',
        inLanguage: 'he-IL',
        totalTime: 'PT15M',
        tool: [{ '@type': 'HowToTool', name: appName.value }],
        step: workflowSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.description,
          url: `${canonicalUrl.value}#workflow`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#capabilities-list`,
        name: 'יכולות נגישות מובנות ב-Formy',
        itemListOrder: 'https://schema.org/ItemListUnordered',
        numberOfItems: capabilities.length,
        itemListElement: capabilities.map((cap, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: cap.title,
          description: cap.description,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-template-itemlist-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        '@id': `${canonicalUrl.value}#accessible-templates`,
        name: 'תבניות בעברית עם בסיס נגישות',
        itemListOrder: 'https://schema.org/ItemListUnordered',
        numberOfItems: accessibleTemplates.length,
        itemListElement: accessibleTemplates.map((template, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: template.label,
          description: template.description,
          url: typeof template.to === 'string'
            ? (seoOrigin.value ? `${seoOrigin.value}${template.to}` : template.to)
            : (seoOrigin.value ? `${seoOrigin.value}/templates` : '/templates'),
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'ax-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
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
