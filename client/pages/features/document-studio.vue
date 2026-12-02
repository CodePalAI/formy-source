<template>
  <div dir="rtl" class="studio-feature-page min-h-full bg-surface text-ink-800">
    <section
      class="border-b border-ink-100 bg-white px-5 pb-14 pt-10 sm:px-6 sm:pb-20 sm:pt-14 lg:px-10"
      aria-labelledby="studio-hero-heading"
    >
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm hover:text-brand-700">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm hover:text-brand-700">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page" class="font-semibold text-ink-700">סטודיו מסמכים</li>
            </ol>
          </nav>

          <h1 id="studio-hero-heading" class="text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight">
            סטודיו מסמכים: שינוי אחד בכל טפסי ההדפסה של הארגון, ובדיקה לכל קובץ
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9">
            סטודיו מסמכים (<span lang="en" dir="ltr">Document Studio</span>) של Formy מנהל את ספריית הטפסים להדפסה של ארגון: קובצי PDF וקובצי Word בפורמט DOC או DOCX.
            מבקשים בעברית פשוטה שינוי בכל הטפסים, כמו שם חדש לארגון, מספר טלפון אחר, שורת וואטסאפ או הסרה של הפקס.
            בודקים מתווה ותצוגה מקדימה, מריצים על מאות קבצים, וכל קובץ מקבל ציון: אומת, לבדיקה או נכשל.
            קובץ המקור אף פעם לא נדרס, ואפשר לחזור לכל גרסה.
          </p>
          <p class="mt-4 max-w-2xl text-base leading-7 text-ink-600">
            הסטודיו פתוח כרגע כפיילוט לארגונים, בתיאום מראש. הוא אינו חלק מהמסלולים שנרכשים באתר, ואין לו מחיר מפורסם.
          </p>
          <p class="mt-3 text-sm text-ink-600">
            עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ lastUpdatedLabel }}</time>
          </p>
          <OwnerReviewNote class="mt-2 max-w-2xl text-sm leading-6 text-ink-600" />
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#contact"
              class="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-base font-semibold text-white shadow-glow-brand t-fast hover:brightness-105 hover:no-underline sm:w-auto"
            >
              <span>בקשת הדגמה לארגון</span>
              <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
            </a>
            <NuxtLink
              :to="guidePath"
              class="inline-flex min-h-12 w-full items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline sm:w-auto"
            >
              המדריך: עדכון שם, טלפון ולוגו במאות טפסים
            </NuxtLink>
          </div>
        </div>

        <div class="lg:col-span-5">
          <section class="rounded-lg border border-ink-100 bg-surface-muted p-6" aria-labelledby="studio-facts-heading">
            <h2 id="studio-facts-heading" class="text-lg font-bold text-ink-950">בקצרה</h2>
            <dl class="mt-4 divide-y divide-ink-100">
              <div v-for="fact in keyFacts" :key="fact.term" class="grid gap-1 py-3">
                <dt class="text-sm font-semibold text-ink-900">{{ fact.term }}</dt>
                <dd class="text-sm leading-6 text-ink-700"><Kept :text="fact.detail" /></dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </section>

    <nav aria-labelledby="studio-toc-heading" class="px-5 pt-10 sm:px-6 lg:px-10">
      <div class="mx-auto max-w-7xl rounded-lg border border-ink-100 bg-surface-sunken/60 p-5">
        <h2 id="studio-toc-heading" class="text-sm font-semibold text-ink-700">בעמוד הזה</h2>
        <ul class="mt-3 grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="item in sectionNav" :key="item.id">
            <a :href="`#${item.id}`" class="inline-flex min-h-11 items-center text-sm text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline"><span><Kept :text="item.label" /></span></a>
          </li>
        </ul>
      </div>
    </nav>

    <section id="who" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-who-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="studio-who-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">למי זה מתאים</h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            לארגונים שמפרסמים טפסים להדפסה, למילוי ביד או במחשב, ומחזיקים מהם עשרות או מאות. שינוי אחד, בשם, בכתובת או בטלפון, צריך להגיע לכולם, והנוסח המשפטי צריך להישאר כמו שהוא.
          </p>
        </div>
        <dl class="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
          <div v-for="need in needs" :key="need.title" class="border-t border-ink-100 pt-5">
            <dt class="text-base font-bold text-ink-950">{{ need.title }}</dt>
            <dd class="mt-2 text-sm leading-6 text-ink-600">{{ need.description }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section id="requests" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-requests-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="studio-requests-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">מה אפשר לבקש בכל הטפסים בבת אחת</h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            כותבים את הבקשה כמו שהייתם מבקשים מעמית. בדוגמאות מופיע שם בדוי של ארגון, "המרכז לשירותי תושבים".
          </p>
        </div>
        <ul class="mt-10 grid gap-5 md:grid-cols-2">
          <li v-for="example in requestExamples" :key="example.request" class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
            <p class="text-base font-bold leading-7 text-ink-950">"{{ example.request }}"</p>
            <p class="mt-3 text-sm leading-6 text-ink-600"><Kept :text="example.result" /></p>
          </li>
        </ul>
      </div>
    </section>

    <section id="howto" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-howto-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="studio-howto-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">
            איך עובד שינוי גורף בטפסי PDF <span class="whitespace-nowrap">ו-Word</span>
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            שום דבר לא נכנס לספרייה לפני שאדם רואה מה עומד להשתנות ומאשר את התוצאה.
          </p>
        </div>
        <ol class="mt-10 grid gap-5 md:grid-cols-2">
          <li v-for="(step, index) in howItWorks" :key="step.title" class="flex gap-4 rounded-lg border border-ink-100 bg-white p-6 shadow-sm">
            <span class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-base font-bold text-brand-700 ring-1 ring-brand-100" aria-hidden="true">{{ index + 1 }}</span>
            <div class="min-w-0">
              <h3 class="text-lg font-bold text-ink-950">{{ step.title }}</h3>
              <p class="mt-2 text-sm leading-6 text-ink-600"><Kept :text="step.description" /></p>
            </div>
          </li>
        </ol>

        <section class="mt-12 rounded-lg border border-ink-100 bg-surface-muted p-6 sm:p-8" aria-labelledby="studio-grades-heading">
          <h3 id="studio-grades-heading" class="text-xl font-bold text-ink-950">מה אומר הציון של כל קובץ</h3>
          <dl class="mt-5 grid gap-4 sm:grid-cols-2">
            <div v-for="grade in grades" :key="grade.label" class="rounded-lg border border-ink-100 bg-white p-4">
              <dt class="flex items-center gap-2 text-base font-bold text-ink-950">
                <span :class="['h-3 w-3 shrink-0 rounded-full', grade.dotClass]" aria-hidden="true" />
                {{ grade.label }}
              </dt>
              <dd class="mt-1 text-sm leading-6 text-ink-700">{{ grade.description }}</dd>
            </div>
          </dl>
          <p class="mt-5 text-sm leading-6 text-ink-600">
            "אומת" אומר שכל הבדיקות האוטומטיות עברו. הוא לא אומר שאדם קרא את הטופס.
          </p>
        </section>
      </div>
    </section>

    <section id="control" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-control-heading">
      <div class="mx-auto max-w-7xl">
        <div class="grid gap-10 lg:grid-cols-12 lg:gap-14">
          <div class="lg:col-span-5">
            <h2 id="studio-control-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">מי מחליט מה: המודל, המנוע ואתם</h2>
            <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
              הבינה המלאכותית מבינה את הבקשה ומציעה החלטות במקרים לא חד-משמעיים. היא לא עורכת קבצים, ולא קובעת מספרים.
            </p>
          </div>
          <ul class="space-y-4 lg:col-span-7">
            <li v-for="rule in controlRules" :key="rule" class="flex items-start gap-3 text-base leading-7 text-ink-700">
              <span class="flex h-7 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
              </span>
              <span><Kept :text="rule" /></span>
            </li>
          </ul>
        </div>

        <div class="mt-12 grid gap-5 md:grid-cols-2">
          <section class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm" aria-labelledby="studio-pdf-checks-heading">
            <h3 id="studio-pdf-checks-heading" class="text-lg font-bold text-ink-950">הבדיקות האוטומטיות בקובצי PDF</h3>
            <ul class="mt-4 space-y-3">
              <li v-for="check in pdfChecks" :key="check" class="flex items-start gap-3 text-sm leading-6 text-ink-700">
                <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" aria-hidden="true" />
                <span><Kept :text="check" /></span>
              </li>
            </ul>
          </section>
          <section class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm" aria-labelledby="studio-word-checks-heading">
            <h3 id="studio-word-checks-heading" class="text-lg font-bold text-ink-950">הבדיקות האוטומטיות בקובצי Word</h3>
            <ul class="mt-4 space-y-3">
              <li v-for="check in wordChecks" :key="check" class="flex items-start gap-3 text-sm leading-6 text-ink-700">
                <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" aria-hidden="true" />
                <span><Kept :text="check" /></span>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </section>

    <section id="questions" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-questions-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="studio-questions-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">שאלות על הספרייה, עם ציטוטים מהטפסים</h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            לפני שמשנים משהו, כדאי לדעת מה יש. אפשר לשאול על הספרייה כולה, או על טופס אחד או שניים.
          </p>
        </div>
        <div class="mt-10 grid gap-5 md:grid-cols-2">
          <section class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm" aria-labelledby="studio-library-q-heading">
            <h3 id="studio-library-q-heading" class="text-lg font-bold text-ink-950">על כל הספרייה</h3>
            <ul class="mt-4 space-y-2">
              <li v-for="question in libraryQuestions" :key="question" class="text-sm leading-6 text-ink-700">"{{ question }}"</li>
            </ul>
            <p class="mt-4 text-sm leading-6 text-ink-600">
              התשובה היא ספירה שמחושבת בקוד, עם רשימת הטפסים, והם מסומנים במפת הספרייה. שאלה שחוזרים אליה אפשר לשמור, והספירה שלה מתעדכנת אחרי כל שינוי.
            </p>
          </section>
          <section class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm" aria-labelledby="studio-form-q-heading">
            <h3 id="studio-form-q-heading" class="text-lg font-bold text-ink-950">על טופס אחד או שניים</h3>
            <ul class="mt-4 space-y-2">
              <li v-for="question in formQuestions" :key="question" class="text-sm leading-6 text-ink-700">"{{ question }}"</li>
            </ul>
            <p class="mt-4 text-sm leading-6 text-ink-600">
              התשובה מגיעה עם ציטוטים ממוספרים, וכל ציטוט נבדק מול הטקסט של הטופס לפני שהוא מוצג. ציטוט שלא נמצא בטופס יורד מהתשובה, וכך גם משפט עם מספר שלא מופיע באף ציטוט שנבדק. לחיצה על ציטוט פותחת את העמוד בטופס, עם הקטע מסומן.
            </p>
          </section>
        </div>
      </div>
    </section>

    <section id="new-forms" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-new-heading">
      <div class="mx-auto grid max-w-7xl gap-10 lg:grid-cols-2 lg:gap-14">
        <div>
          <h2 id="studio-new-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">טופס חדש מתבנית הבית, בשיחה</h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            טופס חדש לא צריך להתחיל מקובץ ריק. בוחרים את תבנית הבית של הארגון: שם הארגון, הלוגו, שורות המחלקה, ההצהרה, הערת הלשון והתחתית. מתארים בעברית מה הטופס צריך לכלול, ורואים אותו נבנה בתצוגה חיה.
          </p>
        </div>
        <ul class="space-y-4">
          <li v-for="item in newFormPoints" :key="item" class="flex items-start gap-3 text-base leading-7 text-ink-700">
            <span class="flex h-7 w-4 shrink-0 items-center justify-center" aria-hidden="true">
              <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
            </span>
            <span><Kept :text="item" /></span>
          </li>
        </ul>
      </div>
    </section>

    <section id="online" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-online-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="studio-online-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">מטופס להדפסה לטופס מקוון</h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          כשמגיע הזמן להפסיק להדפיס, בוחרים טופס בספרייה, או עד 20 טפסים יחד, ומייבאים אותם כטיוטה של טופס מקוון <span class="whitespace-nowrap">ב-Formy.</span>
          הקריאה נעשית בעזרת בינה מלאכותית, כמו
          <NuxtLink to="/features/paper-form-to-digital" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">העלאה של טופס מודפס</NuxtLink>,
          ונספרת במכסת הבקשות לבינה מלאכותית של המסלול. התוצאה היא טיוטה לבדיקה ולעריכה, לא העתק של הקובץ: העמודים והעיצוב של המקור לא נשמרים בה.
        </p>
      </div>
    </section>

    <section id="hebrew" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-hebrew-heading">
      <div class="mx-auto max-w-7xl">
        <div class="max-w-3xl">
          <h2 id="studio-hebrew-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">
            מה למדנו מכ-580 טפסים ציבוריים: עברית, ערבית <span class="whitespace-nowrap">ו-PDF</span>
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            בדקנו את הסטודיו על ספרייה ציבורית של כ-580 טפסים ממשלתיים. כמעט כולם קובצי PDF, ומיעוטם קובצי DOC. הם כתובים בעברית, וחלקם גם בערבית. אלה הבעיות שחזרו, ומה הסטודיו עושה עם כל אחת.
          </p>
          <p class="mt-4 text-base leading-7 text-ink-600">
            את אותן בעיות, עם השוואה בין שיטות עבודה ורשימת בדיקה שמתאימה לכל כלי, פירטנו
            <NuxtLink :to="guidePath" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">במדריך לעדכון שם, טלפון ולוגו במאות טפסים להדפסה</NuxtLink>.
          </p>
        </div>

        <figure class="mt-10 max-w-4xl">
          <div class="overflow-x-auto rounded-lg border border-ink-100 bg-white" role="region" aria-labelledby="studio-example-caption" tabindex="0">
            <table class="w-full min-w-[34rem] border-collapse text-sm">
              <caption id="studio-example-caption" class="px-4 pb-2 pt-4 text-start text-base font-bold text-ink-950">
                החלפת השם "המרכז לשירותי תושבים" בשם "המוקד לשירות התושב" (שמות בדויים)
              </caption>
              <thead>
                <tr class="border-b border-ink-100 bg-surface-muted">
                  <th scope="col" class="px-4 py-3 text-start font-semibold text-ink-900">המשפט בטופס</th>
                  <th scope="col" class="px-4 py-3 text-start font-semibold text-ink-900">מה הסטודיו עושה</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in morphologyExample" :key="row.before" class="border-b border-ink-100 align-top last:border-b-0">
                  <td class="px-4 py-3 leading-6 text-ink-800">{{ row.before }}</td>
                  <td class="px-4 py-3 leading-6 text-ink-700">{{ row.after }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <figcaption class="mt-3 text-sm leading-6 text-ink-600">
            בעמודה "מה הסטודיו עושה": הפלט של רכיב הדקדוק במנוע הסטודיו על משפטי הדוגמה, נכון ל-16 באוקטובר 2026. את צורת השם אחרי כל תחילית מחשב המנוע, לא המודל.
          </figcaption>
        </figure>
        <p class="mt-6 max-w-3xl text-base leading-7 text-ink-700">
          מי מחליט במקרים שהמנוע לא משנה לבד? המודל מסווג כל מקרה לפי ההקשר ומציע החלטה, וההצעה חלה אם לא החלטתם אחרת. ציטוט של חוק נשאר תמיד. שם בתוך טקסט משפטי פועל לפי ההחלטה שקיבלתם לפני ההרצה, וברירת המחדל היא להשאיר אותו ולסמן את הטופס לבדיקה. את המקרים בטקסט משפטי ואת ההפניות הקצרות שהפעלתם אפשר לראות ברשימה ולהכריע בכל אחד לפני ההרצה.
        </p>

        <dl class="mt-12 grid gap-x-8 gap-y-8 md:grid-cols-2">
          <div v-for="lesson in lessons" :key="lesson.title" class="border-t border-ink-100 pt-5">
            <dt class="text-lg font-bold text-ink-950">{{ lesson.title }}</dt>
            <dd class="mt-2 text-sm leading-7 text-ink-700"><Kept :text="lesson.description" /></dd>
          </div>
        </dl>
      </div>
    </section>

    <section id="limits" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-limits-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="studio-limits-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">מה הסטודיו לא עושה</h2>
        <ul class="mt-6 space-y-4">
          <li v-for="limit in limits" :key="limit" class="flex items-start gap-3 text-base leading-7 text-ink-700">
            <UIcon name="i-lucide-minus" class="mt-1.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
            <span><Kept :text="limit" /></span>
          </li>
        </ul>
      </div>
    </section>

    <section id="data" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-data-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="studio-data-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">איפה נשמר המידע, ומה רואה הבינה המלאכותית</h2>
        <p class="mt-4 text-base leading-7 text-ink-700">
          יישום Formy ומסד הנתונים שלו פועלים ב-AWS באזור us-east-1 בארצות הברית, ואין כרגע אפשרות לבחור עבורם אחסון בישראל או באיחוד האירופי. אין בכך הבטחה שכל עותק או שירות נוסף פועלים באותו אזור. מנוע העריכה רץ ברשת הפנימית של השירות, בלי כתובת ציבורית, ואינו משתמש בבינה מלאכותית.
        </p>
        <p class="mt-4 text-base leading-7 text-ink-700">
          בקשות שעוברות דרך בינה מלאכותית מעובדות אצל OpenAI. זה מה שהמודל מקבל בכל שלב:
        </p>
        <ul class="mt-4 space-y-3">
          <li v-for="item in aiInputs" :key="item.stage" class="rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700">
            <strong class="font-semibold text-ink-950">{{ item.stage }}:</strong> <Kept :text="item.input" />
          </li>
        </ul>
        <p class="mt-6 text-sm leading-6 text-ink-600">
          שמירת המידע אצל OpenAI ואימון מודלים עליו כפופים למדיניות של OpenAI, ו-Formy אינה מבטיחה שלא נשאר שם עותק. הפרטים המלאים
          <NuxtLink to="/privacy-policy#ai" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">במדיניות הפרטיות</NuxtLink>
          <NuxtLink to="/about#data" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">ובעמוד העובדות על השירות</NuxtLink>.
        </p>
      </div>
    </section>

    <section id="availability" class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-availability-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="studio-availability-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">זמינות</h2>
        <p class="mt-4 text-base leading-7 text-ink-700">
          הסטודיו פתוח כרגע כפיילוט לארגונים, בתיאום מראש, בסביבת העבודה של הארגון <span class="whitespace-nowrap">ב-Formy.</span> אין לו מחיר מפורסם, והוא אינו נפתח ברכישת מסלול באתר.
        </p>
        <p class="mt-4 text-base leading-7 text-ink-700">לשיחה הראשונה כדאי להגיע עם התשובות לארבע שאלות:</p>
        <ol class="mt-4 list-decimal space-y-2 ps-6 text-base leading-7 text-ink-700">
          <li v-for="question in prepQuestions" :key="question"><Kept :text="question" /></li>
        </ol>
      </div>
    </section>

    <section id="faq" class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="studio-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="studio-faq-heading" class="text-3xl font-bold text-ink-950 sm:text-4xl">שאלות נפוצות על סטודיו מסמכים</h2>
        <div class="mt-8 space-y-3">
          <details
            v-for="(item, index) in faqItems"
            :key="item.question"
            class="group rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
            :open="index === 0"
          >
            <summary class="flex min-h-11 cursor-pointer list-none items-start justify-between gap-4 rounded-sm text-base font-bold text-ink-950">
              <span>{{ item.question }}</span>
              <UIcon name="i-lucide-chevron-down" class="mt-1 h-5 w-5 shrink-0 text-ink-500 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p class="mt-3 text-sm leading-7 text-ink-700"><Kept :text="item.answer" /></p>
          </details>
        </div>
      </div>
    </section>

    <LandingContact
      :app-name="appName"
      :primary-cta="onlineFormsCta"
      :cta-with-ref="onlineFormsCtaTarget"
      :subject="contactSubject"
    />
  </div>
</template>

<script setup>
import { h } from 'vue'
import LandingContact from '~/components/landing/LandingContact.vue'
import { splitHebrewPrefixedLatin } from '~/lib/bidi.js'
import { ogCardPath } from '~/data/seo/og-cards.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

// A hyphenated Hebrew prefix stays on the line of its Latin word ("ב-PDF").
const Kept = (props) => splitHebrewPrefixedLatin(props.text).map((part) => (
  part.keep ? h('span', { class: 'whitespace-nowrap' }, part.text) : part.text
))
Kept.props = ['text']

const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalPath = '/features/document-studio'
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${canonicalPath}` : canonicalPath))
const ogImage = computed(() => {
  const cardPath = ogCardPath('document-studio')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})

const guidePath = '/blog/bulk-update-pdf-word-forms'

// The contact section's closing link: readers who would rather fill forms
// online than print them.
const onlineFormsPath = '/features/paper-form-to-digital'
const onlineFormsCta = { label: 'מטופס להדפסה לטופס מקוון', to: onlineFormsPath }
const onlineFormsCtaTarget = () => onlineFormsPath
const contactSubject = 'סטודיו מסמכים – בקשה להדגמה'

const lastUpdatedIso = '2026-11-20'
const lastUpdatedLabel = '20 בנובמבר 2026'
const seoTitle = computed(() => `סטודיו מסמכים: עדכון גורף של טפסי PDF ו-Word שלכם | ${appName.value}`)
const seoDescription = 'מעלים את ספריית הטפסים להדפסה ומבקשים בעברית שינוי בכולם: שם, טלפון, שורת וואטסאפ או הסרת פקס. בודקים מתווה ותצוגה מקדימה, וכל קובץ מקבל ציון. פיילוט לארגונים.'
const seoKeywords = 'סטודיו מסמכים, עדכון טפסים להדפסה, החלפת שם הארגון בכל הטפסים, החלפת טקסט בכמה קבצי PDF, עדכון גורף של קובצי Word, ניהול ספריית טפסים, Document Studio'

const keyFacts = [
  { term: 'קבצים', detail: 'קובצי PDF וקובצי Word בפורמט DOC או DOCX, עד 25MB ועד 80 עמודים לקובץ. תיקייה שלמה עולה עם מבנה התיקיות שלה.' },
  { term: 'היקף', detail: 'עד 2,000 טפסים בבקשה אחת.' },
  { term: 'בקרה', detail: 'מתווה ותצוגה מקדימה לפני ההרצה, וציון לכל קובץ אחריה. המקור נשמר, וכל שינוי הוא גרסה חדשה.' },
  { term: 'זמינות', detail: 'פיילוט לארגונים, בתיאום מראש. אין מחיר מפורסם.' },
]

const sectionNav = [
  { id: 'who', label: 'למי זה מתאים' },
  { id: 'requests', label: 'מה אפשר לבקש' },
  { id: 'howto', label: 'איך זה עובד' },
  { id: 'control', label: 'מי מחליט מה' },
  { id: 'questions', label: 'שאלות על הספרייה' },
  { id: 'new-forms', label: 'טופס חדש מתבנית הבית' },
  { id: 'hebrew', label: 'עברית, ערבית ו-PDF' },
  { id: 'limits', label: 'מה הסטודיו לא עושה' },
  { id: 'data', label: 'מידע ובינה מלאכותית' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const needs = [
  {
    title: 'גופים ציבוריים ורשויות מקומיות',
    description: 'ספריית טפסים לציבור, שכל שינוי בשם של יחידה, בכתובת או בטלפון צריך להגיע לכולה, ולפעמים גם לנוסח בערבית.',
  },
  {
    title: 'בריאות',
    description: 'טופסי הסכמה, הפניות והצהרות שהנוסח המשפטי שלהם נשאר כמו שהוא, גם כשקווי הפנייה משתנים.',
  },
  {
    title: 'ביטוח ופיננסים',
    description: 'טופסי תביעה, הרשאות לחיוב ובקשות, ששם החברה מופיע בהם גם בכותרת וגם בתוך סעיפים משפטיים.',
  },
  {
    title: 'חינוך',
    description: 'טופסי רישום, אישורים והצהרות של הורים, שמתעדכנים מדי שנה בתאריכים ובפרטי הקשר.',
  },
  {
    title: 'מעסיקים גדולים',
    description: 'טופסי משאבי אנוש ורווחה שעוברים בין מחלקות. שינוי במבנה הארגוני או בכתובת מחייב לעדכן את כולם.',
  },
]

const requestExamples = [
  {
    request: 'החליפו את "המרכז לשירותי תושבים" ב"המוקד לשירות התושב" בכל הטפסים',
    result: 'הסטודיו מוצא את השם בכל הצורות שלו, כמו "במרכז…", "למרכז…" ו"מהמרכז…", ומראה במתווה לאיזו צורה של השם החדש כל אחת תהפוך. לפני ההרצה מחליטים מה קורה בטקסטים משפטיים.',
  },
  {
    request: 'עדכנו את מספר הטלפון בכל הטפסים',
    result: 'כשבטפסים מופיעים כמה מספרים, הסטודיו שואל לאיזה מהם הכוונה, ומראה כמה טפסים מדפיסים כל אחד. מספר נמצא גם כשהוא כתוב עם רווחים, מקפים או סוגריים.',
  },
  {
    request: 'הוסיפו בתחתית הטפסים: "אפשר לפנות אלינו גם בוואטסאפ"',
    result: 'בקובץ PDF השורה נכנסת למקום פנוי בתחתית העמוד האחרון, בגודל של הטקסט שלידה, בלי להוסיף עמוד. בקובץ Word היא נכנסת לכותרת התחתונה של המסמך. טופס שכבר כתוב בו וואטסאפ לא מקבל אותה שוב.',
  },
  {
    request: 'הסירו את "בפקס" מהוראות המשלוח',
    result: 'רשימה כמו "בדואר, בפקס או ביד" הופכת ל"בדואר או ביד". משפטים אחרים שבהם מופיע פקס לא משתנים אוטומטית, אלא מופיעים בנפרד לבדיקה.',
  },
  {
    request: 'החליפו את "דואר רגיל" ב"דואר רשום"',
    result: 'גם "בדואר רגיל" הופך ל"בדואר רשום": התחילית נשמרת, והטקסט מוחלף רק כשהוא מופיע כמילים שלמות.',
  },
]

const howItWorks = [
  {
    title: 'מעלים את הספרייה',
    description: 'גוררים קבצים או תיקיות שלמות. כל קובץ מזוהה לפי התוכן שלו ולא לפי הסיומת, נשמר כגרסה 1, והטקסט שלו נקרא כדי שאפשר יהיה לחפש בו ולספור.',
  },
  {
    title: 'מבקשים במילים פשוטות',
    description: 'כותבים בעברית מה לשנות. הסטודיו מוצא את כל הצורות שבהן הטקסט מופיע בספרייה, וסופר אותן לפני שמשהו משתנה.',
  },
  {
    title: 'בודקים את המתווה',
    description: 'המתווה מפרט כל שינוי ובכמה טפסים הוא יעשה, אילו ביטויים יישארו כמו שהם, ומה אי אפשר לעשות אוטומטית. בהחלפת שם מחליטים מראש מה קורה בטקסטים משפטיים.',
  },
  {
    title: 'רואים תצוגה מקדימה',
    description: 'המתווה רץ על עד שלושה טפסים לדוגמה, ומוצגים לפני ואחרי, עם המקומות שהשתנו מסומנים. שום מסמך לא נשמר בשלב הזה.',
  },
  {
    title: 'מריצים',
    description: 'כל טופס מטופל בנפרד, כך שטופס שנכשל לא עוצר את האחרים. כל טופס מקבל את הציון שלו תוך כדי ההרצה.',
  },
  {
    title: 'מאשרים או מבטלים',
    description: 'מאשרים כל טופס בנפרד, או את כל הטפסים שאומתו בבת אחת. אפשר גם לבטל את כל הבקשה. הגרסאות לא נמחקות, ואפשר לחזור לכל גרסה של כל טופס.',
  },
  {
    title: 'מורידים',
    description: 'מורידים את הגרסה הנוכחית או את המקור כקובץ ZIP, עם מבנה התיקיות ועם הדוח report.csv, שנפתח באקסל ומפרט מה השתנה בכל מסמך.',
  },
]

const grades = [
  { label: 'אומת', description: 'הקובץ עבר את כל הבדיקות האוטומטיות.', dotClass: 'bg-green-600' },
  { label: 'לבדיקה', description: 'יש בקובץ מקום שצריך עין אנושית: טקסט משפטי שסומן, שורה בערבית, הפניה לא חד-משמעית, או נוסח חדש שלא נכנס לשורה ולכן לא נכתב.', dotClass: 'bg-amber-500' },
  { label: 'נכשל', description: 'הקובץ לא שונה. המקור נשמר, והסיבה מוצגת.', dotClass: 'bg-red-600' },
  { label: 'ללא שינוי', description: 'לא נמצא בקובץ מה לשנות.', dotClass: 'bg-ink-300' },
]

const controlRules = [
  'המודל מתרגם את הבקשה למתווה. הוא לא עורך אף קובץ.',
  'מנוע עריכה נפרד, שאינו משתמש בבינה מלאכותית, מבצע את המתווה שאושר, באותו אופן בכל פעם, ובודק כל קובץ שיוצא ממנו.',
  'את הצורה של שם חדש אחרי כל תחילית מחשב המנוע לפי כללי הדקדוק, לא המודל.',
  'במקרים שהמנוע לא משנה לבד, כמו הפניה קצרה או שם בתוך טקסט משפטי, המודל מסווג כל מקרה לפי ההקשר ומציע החלטה. ההצעה חלה אם לא החלטתם אחרת, ואת המקרים שברשימת הבדיקה אפשר להכריע בעצמכם לפני ההרצה.',
  'כל מספר, ספירה ורשימת טפסים שמופיעים בתשובה מחושבים בקוד.',
  'קובץ המקור אף פעם לא נדרס. כל שינוי נשמר כגרסה חדשה, וחזרה לגרסה קודמת לא מוחקת דבר.',
  'העלאות, הורדות, החזרות לגרסה קודמת, בקשות ואישורים נרשמים ביומן הביקורת של סביבת העבודה.',
]

const pdfChecks = [
  'כל שורה ששונתה נקראת מחדש ומושווית, מילה במילה, למה שהמתווה ביקש.',
  'הטקסט נקרא גם בשני כלי חילוץ נפרדים, ומושווה שורה אחר שורה.',
  'בעמודים שלא השתנו, התוכן נשאר זהה בייט לבייט למקור.',
  'מחוץ לאזורים שהשתנו לא משתנה אף פיקסל, מעבר להבדלי החלקה זעירים בקצוות האותיות (בבדיקה ברזולוציה של 110 dpi).',
  'טקסט חלופי כתוב בגופן ובגודל של הטקסט שהחליף, ולא עולה על טקסט אחר.',
  'מבנה הקובץ תקין, וטקסט שהיה מתויג נשאר מתויג.',
  'הרצה חוזרת של המתווה לא מוצאת מה עוד לשנות, מלבד מה שסומן במפורש לבדיקה.',
]

const wordChecks = [
  'כל חלקי הקובץ השמור נקראים מחדש, כדי לוודא שמבנה הקובץ לא נפגע.',
  'הקובץ השמור נקרא מחדש, וכל פסקה מושווית, לפי הסדר, למה שהמתווה ביקש.',
  'הקובץ מוצג מחדש, ומספר העמודים לפני השינוי ואחריו מושווה.',
  'הרצה חוזרת של המתווה לא מוצאת מה עוד לשנות.',
  'חלקי הקובץ שהעריכה לא נגעה בהם נשמרים זהים בייט לבייט למקור.',
]

const libraryQuestions = [
  'אילו טפסים מזכירים פקס ולא מזכירים וואטסאפ?',
  'כמה טפסים יש בכל תיקייה?',
  'באילו ניסוחים מופיע "מספר זהות"?',
  'אילו טפסים עדיין מזכירים "דואר רגיל"?',
]

const formQuestions = [
  'מה צריך לצרף לטופס הזה?',
  'איפה חותמים, ומי?',
  'מה ההבדל בין שני הטפסים האלה?',
]

const newFormPoints = [
  'אפשר להעלות קובץ Word של הארגון כבסיס: הכותרת, התחתית והסגנונות שלו נשמרים, ורק גוף הטופס נבנה.',
  'בקשות המשך משנות רק את מה שביקשתם, והסטודיו מפרט אחרי כל בקשה אילו סעיפים ושדות נוספו, השתנו או הוסרו.',
  'שדות לפי סוג: טקסט, מספר, סכום, תאריך, תעודת זהות עם ספרת ביקורת, טלפון, אימייל, בחירה ותיבות סימון, וחתימות בסוף הטופס.',
  'בסוף מורידים DOCX ו-PDF, או שומרים את הטופס בספרייה עם שאר הטפסים.',
  'ה-PDF של טופס חדש נוצר עם תגי מבנה (Tagged PDF). זה בסיס לנגישות, לא אישור עמידה בתקן.',
]

// The second column is the docs engine's own output for these sentences
// (services/docs-engine/app/morph.py, engine 0.5.3.1, run on 2026-10-16). The
// command that reproduces it is in
// docs/seo/decision-log/2026-10-16-document-studio-seo-geo.md.
const morphologyExample = [
  { before: 'פנייה אל המרכז לשירותי תושבים', after: 'פנייה אל המוקד לשירות התושב' },
  { before: 'הגשת הבקשה במרכז לשירותי תושבים', after: 'הגשת הבקשה במוקד לשירות התושב' },
  { before: 'יש לשלוח את הטופס למרכז לשירותי תושבים', after: 'יש לשלוח את הטופס למוקד לשירות התושב' },
  { before: 'קיבלתי מכתב מהמרכז לשירותי תושבים', after: 'קיבלתי מכתב מהמוקד לשירות התושב' },
  { before: 'כשהמרכז לשירותי תושבים יאשר', after: 'כשהמוקד לשירות התושב יאשר' },
  { before: 'המרכז יודיע לך על ההחלטה', after: 'לא משתנה לבד: "המרכז" לבדו יכול להיות גוף אחר. בסטודיו הפניות קצרות כבויות עד שמפעילים אותן.' },
  { before: 'מרכז לשירותי תושבים פועל בכל עיר', after: 'לא משתנה לבד: השם מופיע בלי ה\' הידיעה, והמקרה עובר להחלטה.' },
  { before: 'לפי סעיף 4 לחוק, המרכז לשירותי תושבים רשאי…', after: 'לא משתנה לבד: השם מופיע אחרי הפניה לחוק, והמקרה עובר להחלטה.' },
]

const lessons = [
  {
    title: 'התחיליות וה\' הידיעה',
    description: 'שם הארגון כמעט אף פעם לא מופיע לבד: במרכז, למרכז, מהמרכז, שהמרכז. אחרי ב, ל או כ ה\' הידיעה נבלעת, ואחרי מה, ש או ו היא נשארת. לכן הסטודיו מחפש ומחליף את צורת השם, לא מחרוזת אחת.',
  },
  {
    title: 'הפניות קצרות',
    description: 'המילה "המרכז" לבדה יכולה להיות הארגון, אבל גם מרכז אחר לגמרי. לכן הפניות קצרות כבויות עד שמפעילים אותן. אחרי שמפעילים, הן מוצגות ברשימה עם ההקשר והצעה של המודל, ואפשר להכריע בכל אחת. צורה בלי ה\' הידיעה, כמו "מרכז", לא מוצעת להחלפה, אבל אפשר להחליף אותה ידנית ברשימה.',
  },
  {
    title: 'שם משפטי בתוך טקסט משפטי',
    description: 'כשארגון משנה שם, השם שמופיע בחוק או בתקנות לא משתנה איתו. המודל מסווג כל מופע בטקסט משפטי לפי ההקשר. מופע שמזוהה כציטוט של חוק נשאר תמיד כמו שהוא. בטקסטים משפטיים אחרים, כמו ויתור על סודיות או הוראה לבנק, הארגון מחליט: להשאיר, להחליף או לסמן לבדיקה, וזו ברירת המחדל. את המופעים האלה אפשר לראות ברשימה ולהכריע בכל אחד לפני ההרצה.',
  },
  {
    title: 'סדר הטקסט בקובצי PDF',
    description: 'ב-PDF עברית יכולה להישמר בסדר שבו היא מצוירת על הדף, ולא בסדר שבו קוראים אותה, וכלי חילוץ שונים קוראים את אותה שורה הפוך זה מזה. המנוע בונה את סדר הקריאה מחדש מהתווים עצמם, ובודק כל שורה ששונתה בשני כלי חילוץ נפרדים.',
  },
  {
    title: 'גופנים חלקיים',
    description: 'בכמעט כל הקבצים שבדקנו הגופנים מוטמעים רק בחלקם: רק האותיות שהיו בטופס המקורי. הסטודיו כותב טקסט חלופי רק באותיות של הגופן שכבר בקובץ. כשחסרה אות, המילה לא נכתבת בגופן אחר, והטופס מסומן לבדיקה.',
  },
  {
    title: 'נוסח ארוך יותר',
    description: 'כשהנוסח החדש ארוך מהישן, המנוע מצמצם את הרווחים בין המילים שלפניו, עד 35%, כמו בשורה מיושרת לשני הצדדים. בשורת מילוי עם קו תחתון, הקו מתקצר במקום. כשגם זה לא מספיק, השורה נשארת כמו שהיא והטופס מסומן לבדיקה.',
  },
  {
    title: 'סוגריים בטקסט מימין לשמאל',
    description: 'סוגריים בטקסט עברי מצוירים הפוכים, ותוכנות שונות שומרות אותם בקובץ בדרכים שונות. המנוע לומד מהקובץ עצמו איך הוא שומר סוגריים, כדי ש"(סריקה)" לא יהפוך ל")סריקה(".',
  },
  {
    title: 'ערבית',
    description: 'שורות בערבית לא משתנות אוטומטית. הן מסומנות לבדיקה, כי את הצורה הרשמית של השם בערבית צריך לקבל מהארגון, לא לנחש.',
  },
  {
    title: 'DOC מול DOCX',
    description: 'קובץ DOC ישן מומר ל-DOCX כשהוא משתנה, והגרסה החדשה נשמרת כ-DOCX. ב-Word מילה אחת יכולה להתפצל בין כמה קטעי עיצוב, ושם הארגון יושב לא פעם בכותרת העליונה, בתחתית או בתיבת טקסט. המנוע עובר על כל חלקי הקובץ, ומשנה רק את מה שצריך.',
  },
]

const limits = [
  'הוא עורך את הטפסים עצמם. הוא לא ממלא טפסים בשם אנשים, לא שולח אותם ולא מתרגם אותם.',
  'הוא לא משנה עימוד: לא מזיז סעיפים, לא מוסיף עמודים ולא מעצב את הטופס מחדש.',
  'הוא לא קורא טקסט מתוך תמונה. עמוד סרוק בלי שכבת טקסט לא נערך.',
  'שורות בערבית ושורות שנכתבות משמאל לימין לא נערכות אוטומטית, ומסומנות לבדיקה.',
  'החלפת לוגו ועדכון תאריך הגרסה שליד מספר הטופס עובדים כרגע רק עם לוגו ועם פורמט של מספר טופס שהמנוע כבר מכיר. בספרייה של ארגון אחר צריך להוסיף אותם למנוע לפני שאפשר לבקש אותם.',
  'כשהשם החדש לא מתחיל ב-ה\' הידיעה, למשל "מוקד העירייה", הסטודיו עדיין לא מטה אותו נכון בכל הצורות, ועלול לכתוב "המוקד העירייה" או "מהמוקד העירייה". בשם כזה בודקים את טבלת הצורות במתווה, ומבקשים את הצורות האלה כהחלפות נפרדות.',
  'בקובצי Word שורה חדשה נכנסת לכותרת התחתונה של המסמך, ולכן מופיעה בכל עמוד. בקובץ Word בלי כותרת תחתונה השורה לא נוספת, ולכן כדאי לבדוק קובצי Word אחרי בקשה כזו.',
  'עד 25MB ועד 80 עמודים לקובץ, ועד 2,000 טפסים בבקשה אחת.',
  'הוא אינו ייעוץ משפטי. מה עושים בשם המשפטי ובנוסח של הסכמות, הארגון מחליט.',
  'הוא אינו בודק ואינו מאשר נגישות לפי ת״י 5568 או WCAG. כשהוא עורך PDF מתויג, הטקסט החדש נשאר בתוך התגים.',
]

const aiInputs = [
  { stage: 'הבנת בקשה', input: 'הבקשה, השיחה וקטלוג הספרייה: שמות התיקיות והשאלות השמורות. לא הטקסט של הטפסים.' },
  { stage: 'הכנת מתווה לשינוי', input: 'קטעי הטקסט שבהם נמצא הנוסח שהבקשה עוסקת בו, כדי לבחור בין הצורות שלו.' },
  { stage: 'הפניה לא חד-משמעית או טקסט משפטי', input: 'עד 12 מילים מכל צד של כל מופע, כדי להציע אם לשנות אותו.' },
  { stage: 'שאלה על טופס אחד או שניים', input: 'הטקסט השמור של הטופס, עד 24,000 תווים לטופס.' },
  { stage: 'טופס חדש מתבנית הבית', input: 'השיחה, הגדרות התבנית והטופס שנבנה. לא טפסים מהספרייה.' },
  { stage: 'ייבוא כטופס מקוון', input: 'קובץ ה-PDF עצמו, או הטקסט שנקרא מקובץ Word.' },
]

const prepQuestions = [
  'כמה טפסים יש בספרייה, ובאילו פורמטים: PDF בלבד, או גם קובצי Word?',
  'איפה נשמרים קובצי המקור, ומי מעדכן אותם היום?',
  'באילו שפות הטפסים, והאם הנוסח בערבית צריך להשתנות יחד עם העברית?',
  'מי מחליט אצלכם על נוסח משפטי ועל השם הרשמי?',
]

const faqItems = [
  {
    question: 'מה זה סטודיו מסמכים?',
    answer: 'סטודיו מסמכים הוא אזור ב-Formy לניהול ספריית הטפסים להדפסה של ארגון: קובצי PDF וקובצי Word. מבקשים בעברית שינוי בכל הטפסים, בודקים מתווה ותצוגה מקדימה, מריצים, וכל קובץ מקבל ציון. קובץ המקור נשמר, ואפשר לחזור לכל גרסה.',
  },
  {
    question: 'האם הבינה המלאכותית משנה את הקבצים?',
    answer: 'לא. המודל מתרגם את הבקשה למתווה, ואדם בודק אותו לפני ההרצה. מנוע עריכה נפרד, שאינו משתמש בבינה מלאכותית, מבצע את המתווה ובודק כל קובץ. במקרים לא חד-משמעיים, כמו הפניה קצרה או שם בתוך טקסט משפטי, המודל מציע החלטה לפי ההקשר, וההצעה חלה אם לא החלטתם אחרת. מספרים, ספירות ורשימות טפסים מחושבים בקוד, ולא נכתבים על ידי המודל.',
  },
  {
    question: 'מה קורה לשם הארגון בטקסטים משפטיים?',
    answer: 'לפני הרצה של החלפת שם מחליטים מה קורה בטקסטים משפטיים: להשאיר את השם הקודם, להחליף או לסמן לבדיקה, וזו ברירת המחדל. מופע שמזוהה כציטוט של חוק נשאר תמיד כמו שהוא. הסטודיו לא קובע מה נכון משפטית; ההחלטה של הארגון.',
  },
  {
    question: 'אילו קבצים אפשר להעלות?',
    answer: 'קובצי PDF וקובצי Word בפורמט DOC או DOCX, עד 25MB ועד 80 עמודים לקובץ. כל קובץ מזוהה לפי התוכן שלו. קובץ DOC שמשתנה נשמר כ-DOCX. עמוד סרוק בלי שכבת טקסט לא נערך.',
  },
  {
    question: 'אפשר להחליף את הלוגו בכל הטפסים?',
    answer: 'כרגע רק עם לוגו שהמנוע כבר מכיר: המנוע מזהה את הלוגו הישן לפי השוואה לתמונה שלו. לוגו של ארגון אחר צריך להתווסף למנוע לפני שאפשר לבקש להחליף אותו. טופס שעדיין מופיע בו הלוגו הישן לא מקבל את הציון "אומת".',
  },
  {
    question: 'מה ההבדל בין "אומת" ל"לבדיקה"?',
    answer: 'אומת: הקובץ עבר את כל הבדיקות האוטומטיות. לבדיקה: יש בקובץ מקום שצריך עין אנושית, למשל טקסט משפטי שסומן, שורה בערבית, הפניה לא חד-משמעית, או נוסח חדש שלא נכנס לשורה. נכשל: הקובץ לא שונה, המקור נשמר והסיבה מוצגת. אומת לא אומר שאדם קרא את הטופס.',
  },
  {
    question: 'איפה נשמרים הקבצים, ומה נשלח לבינה המלאכותית?',
    answer: 'יישום Formy ומסד הנתונים שלו פועלים ב-AWS בארצות הברית. מנוע העריכה אינו משתמש בבינה מלאכותית. בקשות שעוברות דרך בינה מלאכותית מעובדות אצל OpenAI: הבנת בקשה רואה את הבקשה ואת שמות התיקיות, לא טקסט של טפסים. הכנת מתווה רואה את קטעי הטקסט הרלוונטיים, ושאלה על טופס רואה את הטקסט של אותו טופס. מקום העיבוד והשמירה אצל ספק נוסף תלוי בתצורה ובמדיניות שלו.',
  },
  {
    question: 'האם הסטודיו בודק נגישות?',
    answer: 'לא. כשהוא עורך PDF מתויג, הטקסט החדש נשאר בתוך התגים, וטופס חדש נוצר כ-PDF עם תגי מבנה. אבל הסטודיו אינו בודק ואינו מאשר עמידה בת״י 5568 או ב-WCAG, ובדיקת הנגישות של המסמכים נשארת באחריות הארגון.',
  },
  {
    question: 'כמה זה עולה ואיך מצטרפים?',
    answer: 'הסטודיו פתוח כרגע כפיילוט לארגונים, בתיאום מראש. הוא אינו חלק מהמסלולים שנרכשים באתר, ואין לו מחיר מפורסם. כדי לבדוק התאמה, השאירו פרטים בטופס בתחתית העמוד.',
  },
]

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  keywords: seoKeywords,
  canonical: canonicalUrl,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  ogImage,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: 'סטודיו מסמכים: שינוי אחד בכל טפסי ההדפסה של הארגון',
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: 'סטודיו מסמכים', url: canonicalPath },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'studio-feature-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        inLanguage: 'he-IL',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        about: { '@id': `${canonicalUrl.value}#service` },
        mainEntity: { '@id': `${canonicalUrl.value}#service` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'studio-feature-service-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Service',
        '@id': `${canonicalUrl.value}#service`,
        name: 'סטודיו מסמכים',
        alternateName: 'Document Studio',
        serviceType: 'ניהול ספריית טפסים להדפסה ושינויים גורפים בקובצי PDF ו-Word',
        description: seoDescription,
        url: canonicalUrl.value,
        mainEntityOfPage: { '@id': `${canonicalUrl.value}#webpage` },
        areaServed: { '@type': 'Country', name: 'IL' },
        audience: { '@type': 'BusinessAudience', audienceType: 'ארגונים עם ספריית טפסים להדפסה' },
        provider: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
      })),
    },
    {
      type: 'application/ld+json',
      key: 'studio-feature-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך עובד שינוי גורף בטפסי PDF ו-Word',
        description: 'מעלים את הספרייה, מבקשים שינוי בעברית, בודקים מתווה ותצוגה מקדימה, מריצים, מאשרים או מבטלים, ומורידים ZIP עם דוח.',
        inLanguage: 'he-IL',
        step: howItWorks.map((item, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: item.title,
          text: item.description,
          url: `${canonicalUrl.value}#howto`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'studio-feature-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        '@id': `${canonicalUrl.value}#faq`,
        inLanguage: 'he-IL',
        mainEntity: faqItems.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      })),
    },
  ],
})
</script>

<style scoped>
.studio-feature-page summary::-webkit-details-marker {
  display: none;
}

.studio-feature-page :where(h1, h2, h3) {
  text-wrap: balance;
}

.studio-feature-page :where(p, li, dd) {
  text-wrap: pretty;
}
</style>
