<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-18 lg:px-10"
      aria-labelledby="wh-hero-heading"
    >
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">מחשבון שעות עבודה</li>
          </ol>
        </nav>

        <p class="text-sm font-semibold text-brand-700">כלי חינמי של {{ appName }} · מחשבון שעות עבודה ושעות נוספות</p>
        <h1
          id="wh-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          מחשבון שעות עבודה ושעות נוספות לדוח נוכחות
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          הזינו שעת כניסה, שעת יציאה וזמן הפסקה, וקבלו את <span class="font-semibold">סך שעות העבודה נטו</span>, את <span class="font-semibold">השעות הנוספות ב-125% וב-150%</span> ואת ערך השכר ליום. בדוח הנוכחות מוסיפים שורה לכל יום, מסמנים את היום המקוצר, ומקבלים סיכום שעות ושכר להורדה או להדפסה. חינם, בלי הרשמה, והחישוב רץ בדפדפן שלכם.
        </p>

        <!-- TLDR answer-first block (GEO / AI Overviews) -->
        <div
          id="tldr"
          class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
          aria-label="תקציר מהיר"
        >
          <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">בקצרה</p>
          <p class="mt-2">
            שעות העבודה <strong class="font-semibold text-ink-900">נטו</strong> הן הזמן שבין הכניסה ליציאה, פחות <strong class="font-semibold text-ink-900">ההפסקה</strong>. בשבוע של 5 ימים במגזר הפרטי התקן הוא 8.6 שעות ביום, 7.6 ביום המקוצר ו-42 שעות בשבוע (לפי צו ההרחבה, כפי שמסבירה כל-זכות). כל שעה מעבר לתקן היום, או מעבר ל-42 השעות של השבוע, היא <strong class="font-semibold text-ink-900">שעה נוספת</strong>. לפי סעיף 16 לחוק שעות עבודה ומנוחה, שתי השעות הנוספות הראשונות בכל יום משולמות ב-125% לפחות, והשאר ב-150% לפחות.
          </p>
        </div>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#calculator"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            חישוב השעות שלי
            <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
          </a>
          <NuxtLink
            to="/templates/work-log-form-template"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            לתבנית יומן עבודה דיגיטלי
          </NuxtLink>
        </div>

        <ul class="mt-8 flex flex-wrap gap-2" aria-label="יתרונות הכלי">
          <li
            v-for="proof in heroProof"
            :key="proof"
            class="rounded-full border border-ink-100 bg-white px-3 py-1.5 text-xs font-medium text-ink-600"
          >
            {{ proof }}
          </li>
        </ul>
        <ContentProvenanceNote class="mt-6 max-w-2xl text-ink-600" :last-verified="checkedAt" />
      </div>
    </section>

    <!-- The tool -->
    <section id="calculator" class="scroll-mt-24 px-5 py-10 sm:px-6 sm:py-12 lg:px-10" aria-labelledby="wh-tool-heading">
      <h2 id="wh-tool-heading" class="sr-only">המחשבון</h2>
      <div class="mx-auto max-w-4xl">
        <ToolsWorkHoursCalculator />
      </div>
    </section>

    <!-- What are overtime hours -->
    <section
      id="what"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-what-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מהן שעות נוספות</p>
        <h2 id="wh-what-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מתי שעה נחשבת שעה נוספת
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          <span class="font-semibold">שעה נוספת</span> היא שעת עבודה שעוברת את תקן יום העבודה או את תקן שבוע העבודה (ההגדרה בסעיף 1 לחוק שעות עבודה ומנוחה). בשבוע של 5 ימים במגזר הפרטי תקן היום הוא <span class="font-semibold">8.6 שעות</span> (8 שעות ו-36 דקות) בארבעה ימים ו-<span class="font-semibold">7.6 שעות</span> ביום המקוצר, ותקן השבוע <span class="font-semibold">42 שעות</span>. סופרים שעות נטו: הפסקה שבה מותר לכם לצאת ממקום העבודה לא נחשבת שעת עבודה.
        </p>
        <div class="mt-10 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in whatPoints"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="item.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </div>
        </div>
      </div>
    </section>

    <!-- Overtime rates table -->
    <section
      id="rates"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-rates-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">תעריפי שעות נוספות</p>
        <h2 id="wh-rates-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          כמה משלמים על שעה נוספת
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          סעיף 16 לחוק שעות עבודה ומנוחה קובע מינימום: שתי השעות הנוספות הראשונות של יום ב-125% לפחות מהשכר הרגיל, וכל שעה נוספת אחריהן ב-150% לפחות. על עבודה בשעות המנוחה השבועית סעיף 17 קובע לפחות 150%. כך המחשבון מחשב כל סוג יום:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מתי</th>
                <th class="py-3 pe-4 text-start font-semibold">השעות הרגילות</th>
                <th class="py-3 pe-4 text-start font-semibold">2 השעות הנוספות הראשונות</th>
                <th class="py-3 text-start font-semibold">מהשעה השלישית והלאה</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in ratesTable" :key="row.when">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.when }}</td>
                <td class="py-3 pe-4">{{ row.base }}</td>
                <td class="py-3 pe-4">{{ row.tier1 }}</td>
                <td class="py-3">{{ row.tier2 }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          האחוזים הם מ<span class="font-medium">השכר הרגיל לשעה</span>. החוק לא קובע תעריף לשעות נוספות במנוחה השבועית. המחשבון מחשב אותן ב-175% וב-200%, ויום חג כמו מנוחה שבועית. מה שחל עליכם תלוי גם בהסכם הקיבוצי, בצו ההרחבה של הענף ובחוזה, ולכן כדאי לבדוק את התלוש מול המעסיק. בעבודת לילה, וביום שלפני המנוחה השבועית או שלפני חג שלא עובדים בו, תקן היום לפי סעיף 2(ב) לחוק הוא 7 שעות.
        </p>
      </div>
    </section>

    <!-- Standard work day / week reference -->
    <section
      id="standard"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-standard-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">תקן יום ושבוע</p>
        <h2 id="wh-standard-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          כמה שעות נחשבות יום עבודה מלא
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          חוק שעות עבודה ומנוחה קובע יום של 8 שעות ושבוע של 45 שעות. צו ההרחבה מ-2017 קיצר את שבוע העבודה במגזר הפרטי ל-<span class="font-semibold">42 שעות</span>. כך מתחלקות השעות, ומאיפה כל מספר:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מתכונת</th>
                <th class="py-3 pe-4 text-start font-semibold">תקן יום</th>
                <th class="py-3 pe-4 text-start font-semibold">תקן שבוע</th>
                <th class="py-3 text-start font-semibold">מקור</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 align-top text-ink-700">
              <tr v-for="row in standardTable" :key="row.mode">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.mode }}</td>
                <td class="py-3 pe-4">{{ row.day }}</td>
                <td class="py-3 pe-4">{{ row.week }}</td>
                <td class="py-3 leading-6 text-ink-500">{{ row.source }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          בשבוע של 5 ימים, ארבעה ימים של 8.6 שעות ויום מקוצר של 7.6 נותנים 42 שעות. בשבוע של 6 ימים 42 השעות מתחלקות אחרת, ואת החלוקה הזו עוד לא בדקנו מול מקור, ולכן בתקן יום של 8 שעות המחשבון סופר רק שעות נוספות יומיות. בחרו במחשבון את תקן היום שחל עליכם.
        </p>
      </div>
    </section>

    <!-- How net hours are calculated -->
    <section
      id="how"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך מחשבים</p>
        <h2 id="wh-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מכניסה ויציאה לשעות נטו ולשעות נוספות, שלב אחר שלב
        </h2>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in howSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.text }}</p>
          </li>
        </ol>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/templates/work-log-form-template"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            ליומן עבודה דיגיטלי למילוי מהשטח
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- Daily vs weekly basis -->
    <section
      id="daily-weekly"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-dw-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">בסיס יומי מול שבועי</p>
        <h2 id="wh-dw-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          קודם סופרים ביום, אחר כך בשבוע
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ההגדרה של שעות נוספות בסעיף 1 לחוק מונה שני תחומים: שעות שעוברות את תקן היום, ושעות שעוברות את תקן השבוע. לכן <span class="font-semibold">קודם סופרים בכל יום</span> את השעות שמעבר לתקן שלו, <span class="font-semibold">ואחר כך בשבוע</span> את השעות הרגילות שמצטברות מעבר ל-42, גם בלי חריגה ביום עצמו. דוח של עד 7 שורות המחשבון מחשב כשבוע אחד, ובו הוא עושה את שני השלבים. בדוח ארוך יותר השורות אינן מתוארכות, ולכן הוא סופר רק את השלב היומי, ואומר את זה ליד התוצאה.
        </p>
        <div class="mt-8 rounded-xl border border-ink-100 bg-white p-6 shadow-sm">
          <p class="text-sm font-semibold text-ink-900">דוגמה שחישבנו במחשבון</p>
          <p class="mt-2 text-sm leading-7 text-ink-600">
            עובד בשבוע של 5 ימים עבד 8.6 שעות בכל אחד מימים א' עד ה', ושעתיים ביום שישי. בארבעה ימים התקן הוא 8.6 שעות, ויום אחד הוא היום המקוצר, שהתקן שלו 7.6 שעות, ולכן באותו יום יש שעה נוספת אחת (125%). בימים א' עד ה' הושלמו 42 השעות הרגילות של השבוע, ולכן שתי השעות של יום שישי הן שעות נוספות (125%).
          </p>
          <p class="mt-3 text-sm leading-7 text-ink-600">
            בסך הכול: <strong class="font-semibold text-ink-900">45 שעות נטו</strong>, מתוכן <strong class="font-semibold text-ink-900">3 שעות נוספות</strong>, ו-<strong class="font-semibold text-ink-900">45.75 שעות ערך</strong> לתשלום (42 רגילות ועוד 3 כפול 1.25). כך יוצא בדוח הנוכחות למעלה כשמסמנים בשורה החמישית "חול, יום מקוצר", ואת המקרה הזה בודקים לפני כל עדכון של האתר (<a href="#how-we-checked" class="font-medium text-brand-700 underline">איך בדקנו</a>).
          </p>
        </div>
      </div>
    </section>

    <!-- How we checked -->
    <section
      id="how-we-checked"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-checked-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך בדקנו</p>
        <h2 id="wh-checked-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך בדקנו את המחשבון
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ב-<time :datetime="checkedAt">{{ checkedLabel }}</time> השווינו את הכללים בעמוד לנוסח של חוק שעות עבודה ומנוחה בוויקיטקסט, שאינו נוסח רשמי: סעיפים 1, 2 ו-3 (תקן היום והשבוע), 16 ו-17 (הגמול), 20 (הפסקות) ו-30 (מי שהחוק לא חל עליו). שבוע של 42 שעות, ימים של 8.6 ו-7.6 שעות והיום המקוצר נקבעו בצו ההרחבה מ-2017. את נוסח הצו לא מצאנו במקור שמותר לנו לקרוא, ולכן הם מבוססים על ההסבר באתר כל-זכות, שקראנו ב-4 בנובמבר 2026. אחר כך מילאנו את דוח הנוכחות במחשבון:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="wh-checked-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה מילאנו</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה ציפינו</th>
                <th scope="col" class="py-3 text-start font-semibold">מה יצא</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 align-top text-ink-700">
              <tr v-for="row in checkedCases" :key="row.check">
                <th scope="row" class="py-3 pe-4 text-start font-medium leading-6 text-ink-900">{{ row.check }}</th>
                <td class="py-3 pe-4 leading-6">{{ row.expected }}</td>
                <td class="py-3 leading-6">{{ row.result }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <figure v-if="exportCapture" class="mt-10 max-w-3xl">
          <picture>
            <CaptureSources
              :jpg="exportCapture.jpg"
              :webp="exportCapture.webp"
              :sizes="exportCapture.sizes"
            />
            <img
              :src="publicAssetUrl(exportCapture.jpg)"
              :alt="exportCapture.alt"
              :width="exportCapture.width"
              :height="exportCapture.height"
              class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
              loading="lazy"
              decoding="async"
            >
          </picture>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ exportCapture.caption }}</figcaption>
        </figure>

        <h3 class="mt-12 text-xl font-bold text-ink-950">מה עוד לא בדקנו, ומה המחשבון לא עושה</h3>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          לא השווינו את הדוח לתלוש שכר אמיתי, ולא בדקנו מול מקור שבוע של 6 ימים, משמרות לילה או את התעריף לשעות נוספות במנוחה השבועית. המחשבון לא מכיר הסכמים קיבוציים, צווי הרחבה של ענף, גמול גלובלי או תוספות משמרת, ולא שומר את הדוח בשבילכם.
        </p>

        <h3 class="mt-10 text-xl font-bold text-ink-950">הבדיקה שרצה לפני כל עדכון של האתר</h3>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          <code dir="ltr" class="text-sm text-ink-800">test/nuxt/work-hours-calculator.spec.ts</code>
          ממלאת את דוח הנוכחות כמו משתמש, בין השאר בשלושת הדוחות שבטבלה. היא בודקת את השעות הנוספות בכל שורה, את הסיכום ואת שעות הערך, ושבדוח של יותר משבוע מופיעה ההערה שנספרות רק שעות נוספות יומיות.
        </p>

        <p class="mt-8 max-w-3xl text-sm leading-7 text-ink-500">
          מקורות: <a :href="HOURS_LAW_WIKISOURCE_URL" target="_blank" rel="noopener" class="font-medium text-brand-700 underline">חוק שעות עבודה ומנוחה, התשי״א-1951</a> בוויקיטקסט (גרסה 3024233, נקרא ב-{{ checkedLabel }}); כל-זכות, <a :href="KOLZCHUT_OVERTIME_URL" target="_blank" rel="noopener nofollow" class="font-medium text-brand-700 underline">גמול עבור שעות נוספות</a> (עודכן 28.7.2026, נקרא ב-4.11.2026). החישוב הוא אומדן ואינו ייעוץ משפטי.
        </p>
      </div>
    </section>

    <!-- Privacy -->
    <section
      id="privacy"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-privacy-heading"
    >
      <div class="mx-auto max-w-5xl grid gap-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p class="text-sm font-semibold text-brand-700">פרטיות</p>
          <h2 id="wh-privacy-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            החישוב נעשה אצלכם בדפדפן, ושום נתון לא נשלח לשרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            השעות, השכר ושמות העובדים שאתם מזינים נשארים במכשיר שלכם. אנחנו לא שומרים את הנתונים, לא דורשים הרשמה ולא מבקשים אימייל. ההורדה וההדפסה מתבצעות מקומית, וכשסוגרים את הדף לא נשאר ממנו דבר אצלנו.
          </p>
        </div>
        <ul class="grid gap-3">
          <li
            v-for="point in privacyPoints"
            :key="point"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <UIcon name="i-lucide-shield-check" class="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>{{ point }}</span>
          </li>
        </ul>
      </div>
    </section>

    <!-- Related guides -->
    <section
      id="guides"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-guides-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">להעמקה</p>
        <h2 id="wh-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          כלים ומדריכים קשורים
        </h2>
        <ul class="mt-8 grid gap-4 sm:grid-cols-2">
          <li v-for="guide in relatedGuides" :key="guide.to">
            <NuxtLink
              :to="guide.to"
              class="flex h-full items-start gap-3 rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-300 hover:no-underline hover:shadow-pop"
            >
              <UIcon name="i-lucide-arrow-up-left" class="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
              <span>
                <span class="block font-semibold text-ink-900">{{ guide.title }}</span>
                <span class="mt-1 block text-sm leading-6 text-ink-500">{{ guide.text }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ -->
    <section
      id="faq"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="wh-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="wh-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על חישוב שעות עבודה
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">{{ item.answer }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <ToolsBusinessNextStep slug="work-hours-calculator" />
  </div>
</template>

<script setup>
import { WORK_HOURS_VERIFIED_AT, WORK_HOURS_VERIFIED_LABEL } from '~/data/seo/tools-pages.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools/work-hours-calculator` : '/tools/work-hours-calculator'))
const ogImage = computed(() => (seoOrigin.value ? `${seoOrigin.value}/img/social-preview.jpg` : '/img/social-preview.jpg'))

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'tools_work_hours' } }, label: 'יצירת יומן עבודה דיגיטלי' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'tools_work_hours' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'tools_work_hours' } }, label: 'התחלה בחינם' }
})

const checkedAt = WORK_HOURS_VERIFIED_AT
const checkedLabel = WORK_HOURS_VERIFIED_LABEL
const lastUpdatedIso = WORK_HOURS_VERIFIED_AT

// Read on 2026-11-21 at revision 3024233 (data/seo/tools-pages.js).
// Linked at that revision, so a later edit there cannot change what the page cites.
const HOURS_LAW_WIKISOURCE_URL = 'https://he.wikisource.org/w/index.php?title=%D7%97%D7%95%D7%A7_%D7%A9%D7%A2%D7%95%D7%AA_%D7%A2%D7%91%D7%95%D7%93%D7%94_%D7%95%D7%9E%D7%A0%D7%95%D7%97%D7%94&oldid=3024233'
// Read on 2026-11-04 by the helpful content audit; Kol Zchut answers agents
// with a challenge since 2026-11-21 (docs/seo/official-forms/hosts.md), so it
// is not read again.
const KOLZCHUT_OVERTIME_URL = 'https://www.kolzchut.org.il/he/%D7%92%D7%9E%D7%95%D7%9C_%D7%A2%D7%91%D7%95%D7%A8_%D7%A9%D7%A2%D7%95%D7%AA_%D7%A0%D7%95%D7%A1%D7%A4%D7%95%D7%AA'

// The timesheet's known answers, as test/nuxt/work-hours-calculator.spec.ts
// checks them.
const checkedCases = [
  {
    check: 'שבוע של 5 ימים: 8.6 שעות בימים א\' עד ה\', השורה החמישית מסומנת "חול, יום מקוצר", ושעתיים ביום שישי',
    expected: '3 שעות נוספות: אחת ביום המקוצר ושתיים ביום שישי, כולן ב-125%; 45.75 שעות ערך',
    result: 'כך יצא: שעה נוספת אחת בשורה החמישית ושתיים בשורת יום שישי, ובסיכום 45 שעות נטו, 3 נוספות ו-45.75 שעות ערך.',
  },
  {
    check: 'שבוע של 5 ימים של 10 שעות נטו, השורה החמישית מסומנת "חול, יום מקוצר"',
    expected: '8 שעות נוספות: 1.4 בכל אחד מארבעת הימים הראשונים ו-2.4 ביום המקוצר, מהן 0.4 ב-150%; 52.1 שעות ערך',
    result: 'כך יצא: 1.4 שעות נוספות בכל אחת מארבע השורות הראשונות ו-2.4 בחמישית, ובסיכום 50 שעות נטו, 8 נוספות ו-52.1 שעות ערך.',
  },
  {
    check: '8 שורות של 8.6 שעות, בלי יום מקוצר',
    expected: '0 שעות נוספות, והערה שבדוח של יותר משבוע נספרות רק שעות נוספות יומיות',
    result: 'כך יצא: 0 שעות נוספות, וההערה מופיעה מתחת לדוח.',
  },
]

// The timesheet export: the page's example week printed to PDF, captured on a
// local run with invented details (scene tool-exports,
// client/data/seo/feature-captures.json).
const exportCapture = {
  webp: '/img/tools/work-hours-timesheet-pdf-he.webp',
  jpg: '/img/tools/work-hours-timesheet-pdf-he.jpg',
  width: 1000,
  height: 681,
  sizes: '(min-width: 832px) 768px, calc(100vw - 2.5rem)',
  alt: 'דוח שעות עבודה שהמחשבון הדפיס, כפי שנשמר כ-PDF: עובד/ת "ישראל ישראלי", תקופה "שבוע לדוגמה", 6 ימים. בימים א׳ עד ד׳ כניסה ב-08:00, יציאה ב-17:06 והפסקה של 30 דקות, 8.6 שעות נטו ו-0 שעות נוספות. ביום ה׳, מסומן "חול, יום מקוצר", אותן שעות ושעה נוספת אחת. ביום ו׳ 08:00 עד 10:00 בלי הפסקה, 2 שעות נטו ו-2 שעות נוספות. בשורת "סך הכול" 45 שעות נטו ו-3 שעות נוספות, ומתחת לטבלה: "השעות הנוספות נספרו מעבר לתקן של כל יום, וגם מעבר ל-42 שעות רגילות בשבוע."',
  caption: 'דוח הנוכחות של הדוגמה, כפי שהדפדפן שומר אותו כ-PDF מחלון ההדפסה. צולם ב-21 בנובמבר 2026 מהרצה מקומית של המחשבון, בנפרד מהבדיקה, עם שם ושעות בדויים.',
}

const seoTitle = computed(() => `מחשבון שעות עבודה ושעות נוספות לדוח נוכחות | ${appName.value}`)
const seoDescription = 'מחשבון שעות עבודה ושעות נוספות: כניסה, יציאה והפסקה, ושעות נטו עם 125% ו-150%. דוח נוכחות שסופר את היום המקוצר ואת שבוע 42 השעות, להורדה ולהדפסה. חינם, בדפדפן.'
const seoKeywords = 'מחשבון שעות עבודה, מחשבון שעות נוספות, חישוב שעות עבודה, חישוב שעות נוספות, מחשבון שעות עבודה חודשי, מחשבון שכר לפי שעה, חישוב שכר לפי שעות, מחשבון נוכחות, חישוב הפרש שעות, מחשבון הפרש שעות, כמה שעות עבדתי, שעות נוספות 125 150, דוח שעות עבודה, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'שעות נוספות 125% / 150%',
  'דוח שבועי וחודשי',
  'הורדה כ-CSV והדפסה ל-PDF',
  'יום מקוצר ושבוע של 42 שעות',
  'רץ בדפדפן, בלי שליחה לשרת',
]

const whatPoints = [
  { icon: 'i-lucide:timer', title: 'נטו, בלי הפסקה', text: 'סופרים את הזמן בין הכניסה ליציאה ומפחיתים את הפסקת האוכל (סעיף 20). הפסקות קצרות להחלפת כוח נחשבות שעות עבודה (סעיף 1), ולכן לא מזינים אותן.' },
  { icon: 'i-lucide:sun', title: 'מעל התקן היומי', text: 'כל שעה מעבר לתקן היום (8.6 שעות, או 7.6 ביום המקוצר) היא שעה נוספת באותו יום, בתעריף מוגדל.' },
  { icon: 'i-lucide:calendar-range', title: 'וגם מעל התקן השבועי', text: 'שעות רגילות שהצטברו מעבר ל-42 שעות בשבוע נחשבות נוספות אף הן, גם בלי חריגה יומית.' },
]

const ratesTable = [
  { when: 'יום חול', base: '100%', tier1: '125% (סעיף 16)', tier2: '150% (סעיף 16)' },
  { when: 'מנוחה שבועית או חג', base: '150% (סעיף 17, למנוחה השבועית; חג במחשבון כמנוחה)', tier1: '175% במחשבון', tier2: '200% במחשבון' },
]

const standardTable = [
  { mode: 'שבוע 5 ימים, מגזר פרטי', day: '8.6 שעות בארבעה ימים, 7.6 ביום המקוצר', week: '42 שעות', source: 'צו ההרחבה מ-2017, לפי כל-זכות (נקרא ב-4.11.2026)' },
  { mode: 'עבודת לילה', day: '7 שעות', week: 'עד 58 שעות כולל שעות נוספות', source: 'סעיף 2(ב) לחוק; 58 השעות לפי כל-זכות (נקרא ב-4.11.2026)' },
  { mode: 'החוק עצמו, בלי צו ההרחבה', day: '8 שעות, 7 ביום שלפני המנוחה השבועית', week: '45 שעות', source: 'סעיפים 2 ו-3 לחוק' },
]

const howSteps = [
  { title: 'מזינים שעות', text: 'שעת כניסה, שעת יציאה וזמן ההפסקה בדקות. המחשבון תומך גם במשמרת שחוצה חצות.' },
  { title: 'מחשבים נטו', text: 'הפער בין הכניסה ליציאה פחות ההפסקה נותן את סך שעות העבודה נטו ביום.' },
  { title: 'מפרידים נוספות', text: 'מה שמעבר לתקן היום, ובדוח של שבוע גם מה שמעבר ל-42 שעות, מסומן כשעות נוספות: שתי הראשונות של כל יום ב-125% והשאר ב-150%.' },
  { title: 'מסכמים תקופה', text: 'מוסיפים שורה לכל יום, מקבלים סיכום שעות ושכר, ומורידים או מדפיסים דוח נוכחות.' },
]

const privacyPoints = [
  'החישוב מתבצע בדפדפן שלכם, ושום נתון אינו נשלח לשרת.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים את השעות, השכר או שמות העובדים שהזנתם.',
  'הורדת הקובץ וההדפסה מתבצעות מקומית במכשיר.',
]

const relatedGuides = [
  { to: '/templates/work-log-form-template', title: 'תבנית יומן עבודה דיגיטלי', text: 'מילוי מהנייד בשטח, סיכום אוטומטי וייצוא PDF: הופכים את חישוב השעות לדיווח מסודר שנשמר לכל יום.' },
  { to: '/tools', title: 'כל הכלים והמחשבונים', text: 'מחולל חתימה, מחולל הצעת מחיר, נקודות זיכוי לטופס 101 ועוד, חינם ובעברית.' },
]

const faqItems = [
  {
    question: 'איך מחשבים שעות עבודה?',
    answer: 'מחשבים את הפער בין שעת הכניסה לשעת היציאה, ומפחיתים ממנו את זמן ההפסקה. התוצאה היא סך שעות העבודה נטו. לדוגמה: כניסה ב-08:00, יציאה ב-18:00 והפסקה של 30 דקות הן 9.5 שעות נטו. הזינו את הנתונים במחשבון למעלה כדי לקבל גם את פירוט השעות הנוספות.',
  },
  {
    question: 'איך מחשבים שעות נוספות?',
    answer: 'כל שעה מעבר לתקן יום העבודה (8.6 שעות בשבוע של 5 ימים, ו-7.6 ביום המקוצר) היא שעה נוספת, וכך גם שעות רגילות שמצטברות מעבר ל-42 בשבוע. לפי סעיף 16 לחוק שעות עבודה ומנוחה, שתי השעות הנוספות הראשונות של יום משולמות ב-125% לפחות מהשכר הרגיל, וכל שעה נוספת אחריהן ב-150% לפחות.',
  },
  {
    question: 'האם ההפסקה נחשבת שעת עבודה?',
    answer: 'בדרך כלל לא. לפי סעיף 20 לחוק שעות עבודה ומנוחה, ביום של 6 שעות ומעלה יש הפסקה של שלושה רבעי שעה לפחות, ובהפסקה של חצי שעה ומעלה מותר לצאת ממקום העבודה. אם המעסיק דורש שתישארו במקום כי הנוכחות שלכם הכרחית לעבודה, זמן ההפסקה נחשב שעות עבודה. המחשבון מפחית את דקות ההפסקה שהזנתם, ולכן אם ההפסקה שלכם נחשבת עבודה, הזינו 0.',
  },
  {
    question: 'כמה שעות זה יום עבודה מלא?',
    answer: 'בשבוע של 5 ימים במגזר הפרטי: 8.6 שעות (8 שעות ו-36 דקות) נטו בארבעה ימים, ו-7.6 שעות ביום המקוצר, סך הכול 42 שעות בשבוע, לפי צו ההרחבה מ-2017, כפי שמסבירה כל-זכות. החוק עצמו קובע יום של 8 שעות, 7 שעות בעבודת לילה וביום שלפני המנוחה השבועית, ושבוע של 45 שעות.',
  },
  {
    question: 'מה זה יום מקוצר, ואיך מסמנים אותו בדוח?',
    answer: 'בשבוע של 5 ימים במגזר הפרטי, יום אחד בשבוע הוא יום מקוצר של 7.6 שעות, וכך ארבעה ימים של 8.6 שעות ועוד יום של 7.6 נותנים 42 שעות. בדוח הנוכחות של המחשבון בוחרים בעמודה "סוג" את "חול, יום מקוצר" בשורה של אותו יום, והשעות שמעבר ל-7.6 בו נספרות כשעות נוספות.',
  },
  {
    question: 'האם המחשבון סופר שעות נוספות שבועיות?',
    answer: 'כן, בדוח של שבוע אחד (עד 7 שורות) עם תקן יום של 8.6 שעות: אחרי 42 שעות רגילות בשבוע, כל שעת עבודה נוספת באותו שבוע נספרת כשעה נוספת, גם בלי חריגה יומית. בדוח ארוך יותר, או בתקן יום אחר, הוא סופר רק שעות נוספות יומיות, ואומר את זה מתחת לדוח.',
  },
  {
    question: 'מה התעריף לשעות נוספות בשבת ובחג?',
    answer: 'לפי סעיף 17 לחוק שעות עבודה ומנוחה, על עבודה בשעות המנוחה השבועית משלמים לפחות 150% מהשכר הרגיל. את התעריף לשעות נוספות במנוחה החוק לא כותב: המחשבון מחשב 175% לשתי הראשונות ו-200% מהשלישית, ויום חג כמו מנוחה שבועית. בחרו "מנוחה/חג" בשורה של אותו יום, ובדקו מול המעסיק מה חל עליכם.',
  },
  {
    question: 'איך מחשבים שכר לפי שעות?',
    answer: 'מכפילים את שעות העבודה בשכר לשעה, כשהשעות הנוספות מקבלות משקל גבוה יותר (125% או 150%). המחשבון מחשב "שעות ערך", סכום השעות המשוקלל לפי התעריפים, ומכפיל אותו בשכר לשעה שהזנתם, כך שמקבלים אומדן של ערך השכר ליום ולכל התקופה.',
  },
  {
    question: 'אפשר להפיק דוח נוכחות חודשי?',
    answer: 'כן. בדוח הנוכחות מוסיפים שורה לכל יום עבודה (יום או תיאור, סוג היום, כניסה, יציאה והפסקה), והכלי מסכם את השעות והשכר לכל התקופה. אפשר להוריד את הדוח כקובץ CSV שנפתח באקסל, או להדפיס אותו ולשמור כ-PDF. בדוח של יותר משבוע המחשבון סופר רק שעות נוספות יומיות, כי השורות אינן מתוארכות.',
  },
  {
    question: 'האם המחשבון מדויק כמו תלוש השכר?',
    answer: 'לא. המחשבון נותן אומדן לפי חוק שעות עבודה ומנוחה ולפי צו ההרחבה לשבוע של 42 שעות, ואינו מחליף תלוש שכר. הוא לא מכיר הסכמים קיבוציים, צווי הרחבה של ענף, גמול גלובלי או תוספות משמרת. לפי סעיף 30 לחוק, החוק לא חל על חלק מהעובדים, למשל בתפקידי הנהלה או בתפקידים שדורשים מידה מיוחדת של אמון אישי. החישוב המחייב נעשה בתלוש, על ידי המעסיק.',
  },
  {
    question: 'האם הכלי בחינם?',
    answer: `כן. מחשבון שעות העבודה של ${appName.value} חינמי לחלוטין, בלי הרשמה ובלי הגבלת שימוש. כל החישוב רץ בדפדפן שלכם, והנתונים אינם נשלחים לשרת ואינם נשמרים.`,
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
  ogImageAlt: () => `${appName.value}: מחשבון שעות עבודה ושעות נוספות לדוח נוכחות`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
    { name: 'מחשבון שעות עבודה', url: '/tools/work-hours-calculator' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'wh-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: 'מחשבון שעות עבודה ושעות נוספות לדוח נוכחות',
        inLanguage: 'he-IL',
        datePublished: '2026-06-29',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        about: [
          { '@type': 'Thing', name: 'שעות עבודה' },
          { '@type': 'Thing', name: 'שעות נוספות' },
          { '@type': 'Thing', name: 'דוח נוכחות' },
          { '@type': 'Thing', name: 'חוק שעות עבודה ומנוחה' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#app` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'wh-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': `${canonicalUrl.value}#app`,
        name: 'מחשבון שעות עבודה ושעות נוספות של Formy',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Work Hours & Overtime Calculator',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript. Runs in any modern browser.',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: [
          'חישוב שעות עבודה נטו לפי כניסה, יציאה והפסקה',
          'פירוט שעות נוספות 125% ו-150% ביום חול',
          'תעריפי מנוחה שבועית וחג 175% ו-200%',
          'חישוב ערך שכר לפי שעה ושעות ערך',
          'דוח נוכחות שבועי או חודשי עם סיכום שעות ושכר',
          'סימון יום מקוצר וספירת שעות מעבר ל-42 בשבוע',
          'הורדת הדוח כקובץ CSV והדפסה ל-PDF',
          'עיבוד מקומי בדפדפן ללא שליחה לשרת',
        ],
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'ILS',
          availability: 'https://schema.org/InStock',
          url: canonicalUrl.value,
        },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'wh-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך מחשבים שעות עבודה ושעות נוספות',
        description: 'חישוב שעות העבודה נטו ופירוט שעות נוספות מתוך שעת כניסה, יציאה והפסקה, בעזרת המחשבון החינמי של Formy.',
        inLanguage: 'he-IL',
        totalTime: 'PT1M',
        tool: [{ '@type': 'HowToTool', name: 'מחשבון שעות עבודה של Formy' }],
        step: howSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.text,
          url: `${canonicalUrl.value}#calculator`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'wh-faq-jsonld',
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
