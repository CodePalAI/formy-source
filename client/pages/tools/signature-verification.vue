<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <!-- Hero -->
    <section
      class="relative overflow-hidden border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-14 sm:px-6 sm:py-18 lg:px-10"
      aria-labelledby="verify-hero-heading"
    >
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-500">
          <ol class="flex flex-wrap items-center gap-2">
            <li><NuxtLink to="/" class="hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/tools" class="hover:text-brand-700">כלים ומחשבונים</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">בדיקת חתימה דיגיטלית</li>
          </ol>
        </nav>

        <p class="text-sm font-semibold text-brand-700">בדיקת חתימה דיגיטלית · כלי חינמי של Formy</p>
        <h1
          id="verify-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          בדיקת חתימה דיגיטלית — זיהוי ראשוני של קובץ
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          קיבלתם מסמך חתום או קובץ <span dir="ltr" class="font-semibold">.signed</span>? הכלי מחפש סימנים אפשריים לחתימה וקורא פרטים זמינים ישירות <span class="font-semibold">בדפדפן שלכם</span>, בלי העלאת הקובץ ובלי הרשמה. זו בדיקה ראשונית בלבד: היא אינה מאמתת שהמסמך לא שונה, מי חתם, את אמון התעודה או ביטולה, או את מועד החתימה. להשלמת הבדיקה נפנה אתכם לכלי המתאים לפורמט ולספק החתימה.
        </p>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#verify-tool"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            בדיקת קובץ עכשיו
            <UIcon name="i-lucide-arrow-down" class="h-4 w-4" aria-hidden="true" />
          </a>
          <NuxtLink
            to="/features/digital-signature"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            החתמה מתועדת בתוך טופס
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
      </div>
    </section>

    <!-- The tool -->
    <section class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10" aria-labelledby="verify-tool-heading">
      <div id="verify-tool" class="mx-auto max-w-4xl scroll-mt-24">
        <h2 id="verify-tool-heading" class="sr-only">כלי בדיקת החתימה</h2>
        <ToolsSignatureVerifier />
        <p class="mx-auto mt-4 max-w-2xl text-center text-xs leading-6 text-ink-500">
          סימן בקובץ, שם או תאריך אינם הוכחה לחתימה תקינה. גם היעדר סימן אינו מוכיח שאין חתימה. אין כאן קביעה של תוקף משפטי או ייעוץ משפטי.
        </p>
        <p class="mx-auto mt-4 max-w-2xl text-center text-sm leading-7 text-ink-600">
          יש לכם מזהה מתעודת השלמה של Formy?
          <NuxtLink to="/verify" class="font-semibold text-brand-700 underline underline-offset-4">עברו לבדיקת הרשומה השמורה ב-Formy</NuxtLink>.
          זו בדיקה נפרדת מול נתוני ההגשה השמורים בשרת. אפשר לצרף אליה גם את קובץ ה-PDF שקיבלתם: הקובץ נשאר בדפדפן, רק טביעת ה-SHA-256 שלו נשלחת, ו-Formy משווה אותה לעותק ה-PDF שנשמר בארכיון לאותה רשומה, כשנשמר עותק כזה. כך יודעים אם זה אותו קובץ בדיוק; זו אינה בדיקה של חתימה דיגיטלית בתוך הקובץ.
          שלב אחר שלב, ומה כל תוצאה אומרת:
          <NuxtLink to="/help/check-signed-document" class="font-semibold text-brand-700 underline underline-offset-4">איך בודקים מסמך שנחתם ב-Formy</NuxtLink>.
        </p>
      </div>
    </section>

    <!-- What the tool reads -->
    <section
      id="what-it-reads"
      class="scroll-mt-24 border-t border-ink-100 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-reads-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">לפני שסומכים על התוצאה</p>
        <h2 id="verify-reads-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מה הכלי בודק בפועל
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          הכלי קורא את הקובץ בדפדפן ומחפש בו רצפים קבועים של תווים. הוא לא מפענח את מבנה הקובץ, לא מחשב את החתימה ולא בודק את התעודה. זה כל מה שהוא מחפש:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="verify-reads-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">הקובץ</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה הכלי מחפש</th>
                <th scope="col" class="py-3 text-start font-semibold">מה הוא מציג</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 align-top leading-6 text-ink-700">
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">PDF</th>
                <td class="py-3 pe-4">
                  את הסמנים <code dir="ltr" class="text-ink-900">/ByteRange</code> ו-<code dir="ltr" class="text-ink-900">/Type /Sig</code>, בכל הקובץ.
                </td>
                <td class="py-3">
                  אם נמצא אחד מהם: כמה סמנים נמצאו, שאינו מספר החותמים, ואת הערך הראשון שנמצא בקובץ בשדות <code dir="ltr" class="text-ink-900">/Name</code> (שם), <code dir="ltr" class="text-ink-900">/M</code> (מועד), <code dir="ltr" class="text-ink-900">/Reason</code> (סיבה), <code dir="ltr" class="text-ink-900">/Location</code> (מיקום) ו-<code dir="ltr" class="text-ink-900">/SubFilter</code> (סוג החתימה). הערכים מסומנים כלא מאומתים, והכלי לא קושר אותם לחתימה מסוימת.
                </td>
              </tr>
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">PKCS#7 / CMS</th>
                <td class="py-3 pe-4">
                  כותרת PEM (<code dir="ltr" class="text-ink-900">-----BEGIN PKCS7</code> או <code dir="ltr" class="text-ink-900">-----BEGIN CMS</code>) ב-64 הבייטים הראשונים, או קובץ בינרי (DER) שב-200 הבייטים הראשונים שלו מופיע המזהה של SignedData.
                </td>
                <td class="py-3">
                  שנמצא סמן של מיכל חתימה. תוכן המיכל לא מפוענח: לא החותם, לא התעודה ולא המסמך.
                </td>
              </tr>
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">XML</th>
                <td class="py-3 pe-4">
                  את הכתובת של התקן XML-DSig ב-8 KiB הראשונים:
                  <code dir="ltr" class="my-1 block break-all text-end text-ink-900">http://www.w3.org/2000/09/xmldsig#</code>
                  ואת XAdES אם מופיע שם גם <code dir="ltr" class="text-ink-900">XAdES</code> או <code dir="ltr" class="text-ink-900">etsi.org/01903</code>.
                </td>
                <td class="py-3">
                  שנמצא אזכור של התקן. הכלי לא בודק אם יש בקובץ חתימה ואם היא תקינה.
                </td>
              </tr>
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">Word, Excel ו-PowerPoint</th>
                <td class="py-3 pe-4">
                  רק שהקובץ מתחיל ב-<code dir="ltr" class="text-ink-900">PK</code>, כלומר שהוא קובץ דחוס, ושהסיומת היא <span dir="ltr">.docx</span>, <span dir="ltr">.xlsx</span> או <span dir="ltr">.pptx</span>.
                </td>
                <td class="py-3">
                  שזה מסמך Office, ואיך בודקים בו חתימה בתוכנה עצמה. חתימות בתוך המסמך לא נבדקות.
                </td>
              </tr>
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">סיומת בלבד</th>
                <td class="py-3 pe-4">
                  את הסיומת, כשהתוכן לא זוהה:
                  <span dir="ltr">.signed</span>, <span dir="ltr">.sgn</span>, <span dir="ltr">.p7s</span>, <span dir="ltr">.p7m</span>, <span dir="ltr">.p7b</span>, <span dir="ltr">.cms</span>, <span dir="ltr">.pkcs7</span>
                  או <span dir="ltr">.der</span>.
                </td>
                <td class="py-3">
                  שהתוכן לא זוהה, ואיך ממשיכים לפי הסיומת.
                </td>
              </tr>
              <tr>
                <th scope="row" class="py-3 pe-4 text-start font-semibold text-ink-900">קובץ גדול מ-20 MiB</th>
                <td class="py-3 pe-4">
                  ב-PDF רק את 5 ה-MiB הראשונים ואת 5 ה-MiB האחרונים. בכל קובץ אחר רק את 5 ה-MiB הראשונים.
                </td>
                <td class="py-3">
                  הודעה שהקריאה הייתה חלקית. מה שלא נקרא לא נבדק.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          כל קובץ אחר מקבל את התוצאה "פורמט לא נתמך או לא מזוהה". הכלי לא אומר בשום מקרה שהחתימה תקינה, כי סמן לבדו לא מוכיח שיש חתימה: בבדיקות שלנו הוא הציג קובץ שהוספנו לו רק את המילים האלה כמו קובץ חתום.
        </p>
      </div>
    </section>

    <!-- What "checking a signature" means -->
    <section
      id="what"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-what-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">מה בודקים בעצם</p>
        <h2 id="verify-what-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שלוש שאלות שהסריקה כאן אינה יכולה להכריע
        </h2>
        <p class="mt-5 max-w-3xl text-base leading-8 text-ink-700 sm:text-lg">
          הסריקה המקומית עוזרת לבחור את הצעד הבא. אימות קריפטוגרפי דורש בדיקות נוספות של התוכן, החתימה והתעודה; קביעת תוקף משפטי היא שאלה נפרדת שתלויה בנסיבות ובדין החל.
        </p>
        <ul class="mt-10 grid gap-5 sm:grid-cols-3">
          <li
            v-for="question in checkQuestions"
            :key="question.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="question.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ question.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ question.text }}</p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Evidence is not a legal classification -->
    <section
      id="tiers"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-tiers-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">סוגי תיעוד שונים</p>
        <h2 id="verify-tiers-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          תמונת חתימה, תיעוד ותעודה דיגיטלית אינם אותו דבר
        </h2>
        <p class="mt-5 max-w-3xl text-base leading-8 text-ink-700 sm:text-lg">
          המראה של החתימה או סיומת הקובץ אינם קובעים את רמתה המשפטית. הכלי אינו מסווג חתימה כמאובטחת או מאושרת, ואינו קובע אם היא מתאימה למסמך או להליך מסוים.
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[36rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">סוג התיעוד</th>
                <th class="py-3 pe-4 text-start font-semibold">מה היא כוללת</th>
                <th class="py-3 text-start font-semibold">איך מאמתים</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="tier in tiers" :key="tier.name">
                <td class="py-3 pe-4 font-semibold text-ink-900">{{ tier.name }}</td>
                <td class="py-3 pe-4">{{ tier.includes }}</td>
                <td class="py-3">{{ tier.verify }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          רוצים את ההסבר המלא על ההבדל בין הרמות? קראו את המדריך
          <NuxtLink to="/blog/approved-vs-regular-digital-signature" class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800">חתימה מאושרת לעומת חתימה רגילה</NuxtLink>.
        </p>
      </div>
    </section>

    <!-- Verify by file type -->
    <section
      id="by-type"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-bytype-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">לפי סוג הקובץ</p>
        <h2 id="verify-bytype-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך מאמתים חתימה &mdash; לפי סוג הקובץ שקיבלתם
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          לפי הסימנים שנמצאו או לפי הסיומת, הכלי מציע לאן להמשיך. התאמת הפורמט והתעודות לכלי האימות עדיין דורשת בדיקה:
        </p>
        <ul class="mt-10 grid gap-5 sm:grid-cols-2">
          <li
            v-for="guide in fileTypeGuides"
            :key="guide.title"
            class="rounded-xl border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="flex items-center gap-3">
              <span class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
                <UIcon :name="guide.icon" class="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 class="text-lg font-bold text-ink-950">{{ guide.title }}</h3>
            </div>
            <p class="mt-3 text-sm leading-7 text-ink-600">{{ guide.text }}</p>
            <p v-if="guide.source" class="mt-3 text-xs leading-6 text-ink-500">
              המקור:
              <a
                :href="guide.source.url"
                target="_blank"
                rel="noopener"
                class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
              >{{ guide.source.title }}</a>.
              {{ guide.source.note }}
            </p>
          </li>
        </ul>
      </div>
    </section>

    <!-- Valid vs problem -->
    <section
      id="signals"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-signals-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך מזהים את התוצאה</p>
        <h2 id="verify-signals-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מה לברר בכלי האימות הייעודי
        </h2>
        <div class="mt-8 grid gap-6 lg:grid-cols-2">
          <div class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-6">
            <h3 class="flex items-start gap-2 text-lg font-bold text-emerald-900">
              <UIcon name="i-lucide-list-checks" class="mt-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
              בדיקות שיש להשלים — לא תוצאות של הכלי כאן
            </h3>
            <ul class="mt-4 space-y-3">
              <li v-for="point in validSignals" :key="point" class="flex items-start gap-2 text-sm leading-6 text-emerald-900">
                <span class="flex h-6 w-4 shrink-0 items-center justify-center" aria-hidden="true">
                  <span class="h-1.5 w-1.5 rounded-full bg-emerald-600 forced-colors:bg-[CanvasText]" />
                </span>
                <span>{{ point }}</span>
              </li>
            </ul>
          </div>
          <div class="rounded-xl border border-amber-200 bg-amber-50/60 p-6">
            <h3 class="flex items-start gap-2 text-lg font-bold text-amber-900">
              <UIcon name="i-lucide-triangle-alert" class="mt-1.5 h-5 w-5 shrink-0" aria-hidden="true" />
              סימני אזהרה לבדיקה
            </h3>
            <ul class="mt-4 space-y-3">
              <li v-for="point in problemSignals" :key="point" class="flex items-start gap-2 text-sm leading-6 text-amber-900">
                <UIcon name="i-lucide-x" class="mt-1 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>{{ point }}</span>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <!-- How it works -->
    <section
      id="how"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך זה עובד</p>
        <h2 id="verify-how-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          ארבעה שלבים מקובץ שהתקבל לצעד הבא
        </h2>
        <ol class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <li
            v-for="(step, index) in howToSteps"
            :key="step.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <span class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-base font-bold text-brand-700">{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-bold text-ink-950">{{ step.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ step.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <!-- Privacy -->
    <section
      id="privacy"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-privacy-heading"
    >
      <div class="mx-auto max-w-5xl grid gap-8 lg:grid-cols-2 lg:items-center">
        <div>
          <p class="text-sm font-semibold text-brand-700">פרטיות</p>
          <h2 id="verify-privacy-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            הקובץ נבדק אצלכם בדפדפן &mdash; לא עולה לשום שרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            מסמכים חתומים הם לרוב רגישים &mdash; חוזים, אישורים, מסמכים משפטיים. לכן הבדיקה כולה מתבצעת מקומית במכשיר שלכם: הקובץ נקרא בזיכרון הדפדפן בלבד, ואנחנו לא מעלים, לא שומרים ולא רואים אותו.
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

    <!-- How we checked -->
    <section
      id="how-we-checked"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-checked-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">איך בדקנו</p>
        <h2 id="verify-checked-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          איך בדקנו את הכלי
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          ב-<time :datetime="verifiedAt">5 בנובמבר 2026</time> הפעלנו את הכלי בעמוד הזה, באתר עצמו, בדפדפן Chromium 145: במסך מחשב ובמסך בגודל של טלפון, פעם אחרי שאישרנו את כל העוגיות ופעם בלי לאשר אותן. הכנו לבדיקה חמישה קבצים. את שני קובצי ה-PDF החתומים ואת קובץ ה-‎.p7s‎ חתמנו בתעודת בדיקה שהנפקנו לעצמנו, בשם "Test Signer (Formy check)", ובדקנו בשלושה כלים אחרים (pyHanko, ‏pdfsig ו-OpenSSL) שהחתימות תקינות. אלה המקרים שבדקנו:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="verify-checked-heading">
          <table class="w-full min-w-[40rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה בדקנו</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה ציפינו</th>
                <th scope="col" class="py-3 text-start font-semibold">מה יצא</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 align-top text-ink-700">
              <tr v-for="row in checkedCases" :key="row.check">
                <th scope="row" class="py-3 pe-4 text-start font-medium text-ink-900">{{ row.check }}</th>
                <td class="py-3 pe-4">{{ row.expected }}</td>
                <td class="py-3 leading-6">{{ row.result }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p class="mt-10 max-w-3xl text-base leading-7 text-ink-600">
          כך נראות התוצאות באותם קבצים אחרי התיקונים:
        </p>
        <div class="mt-6 grid gap-8 sm:grid-cols-2 sm:items-start">
          <figure v-for="capture in checkCaptures" :key="capture.key">
            <picture>
              <CaptureSources
                :jpg="capture.jpg"
                :webp="capture.webp"
                :sizes="CHECK_CAPTURE_SIZES"
              />
              <img
                :src="publicAssetUrl(capture.jpg)"
                :alt="capture.alt"
                :width="capture.width"
                :height="capture.height"
                class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
                loading="lazy"
                decoding="async"
              >
            </picture>
            <figcaption class="mt-3 text-sm leading-6 text-ink-600">{{ capture.caption }}</figcaption>
          </figure>
        </div>

        <h3 class="mt-12 text-xl font-bold text-ink-950">מה עוד לא בדקנו</h3>
        <p class="mt-3 max-w-3xl text-base leading-7 text-ink-600">
          לא בדקנו קובץ ‎.signed‎ שנוצר בתוכנת Sign&amp;Verify, כי לא היה לנו קובץ כזה, ולא בדקנו קובצי XML או מסמכי Office חתומים. גם לא בדקנו בטלפון אמיתי: המסך בגודל של טלפון היה דפדפן מחשב שמדמה אותו. את מה שהעמוד אומר על בדיקת הרשומה ב-Formy בדקנו באתר רק עם מזהה שלא שייך לאף רשומה; את ההשוואה לרשומה קיימת קראנו בקוד של השרת.
        </p>

        <h3 class="mt-10 text-xl font-bold text-ink-950">הבדיקות שרצות לפני כל עדכון של האתר</h3>
        <ul class="mt-3 max-w-3xl list-disc space-y-3 ps-5 text-base leading-7 text-ink-600">
          <li>
            <code dir="ltr" class="text-sm text-ink-800">test/nuxt/signature-verifier.spec.ts</code>
            מריצה את הכלי על קבצים קטנים שנבנים בתוך הבדיקה. בין השאר: PDF שיש בו רק המילים של חתימה בלי חתימה אמיתית, שהתוצאה שלו חייבת להישאר "סימנים אפשריים" עם פרטים לא מאומתים; קובץ ששמו מסתיים ב-‎.signed‎ בלי תוכן מוכר, שמקבל תוצאה לפי הסיומת בלבד; שם ומועד שנכתבו בקידוד, שחייבים להופיע כטקסט רגיל; וקריאה שלא שולחת את הקובץ לשום מקום ולא שומרת אותו בדפדפן.
          </li>
          <li>
            <code dir="ltr" class="text-sm text-ink-800">test/browser/signature-verification-layout.test.ts</code>
            פותחת את דף בדיקת הרשומה בדפדפן אמיתי ובודקת את הפריסה שלו.
          </li>
        </ul>
      </div>
    </section>

    <!-- Bridge to Formy -->
    <section
      id="collect"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-collect-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">צריכים להחתים, לא רק לבדוק?</p>
        <h2 id="verify-collect-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          כשאתם אלה שמחתימים &mdash; אספו חתימה עם תיעוד מסודר
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          אם <strong>אתם</strong> צריכים לאסוף תשובות וחתימות מלקוח, עובד או ספק, אפשר להוסיף שדה חתימה לטופס Formy ולשלוח קישור למילוי. ההגשה והחתימה נשמרות, וניתן להפיק PDF עם התיעוד הזמין. זהו תהליך נפרד מבדיקת קובץ שהתקבל: ציור חתימה, רישום זמן ותיעוד הסכמה אינם תעודה דיגיטלית מאושרת או חותמת זמן של צד שלישי. השימוש בכלי הבדיקה כאן נשאר חינמי ואינו דורש פתיחת חשבון.
        </p>
        <div class="mt-8 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in collectValue"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <UIcon :name="item.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 class="mt-4 text-base font-bold text-ink-950">{{ item.title }}</h3>
            <p class="mt-2 text-sm leading-6 text-ink-600">{{ item.text }}</p>
          </div>
        </div>
        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
            <UIcon name="i-lucide-arrow-left" class="h-4 w-4" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            to="/features/digital-signature"
            class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-300 hover:bg-brand-50/70 hover:no-underline"
          >
            על שדה החתימה הדיגיטלית
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- Evidence chain: what Formy records behind every signature -->
    <section
      id="evidence"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-evidence-heading"
    >
      <div class="mx-auto max-w-5xl">
        <div class="max-w-3xl">
          <p class="text-sm font-semibold text-brand-700">שובל הראיות</p>
          <h2 id="verify-evidence-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            מה אפשר לבדוק בתיעוד שנשמר ב-Formy
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            תיעוד ההגשה יכול לכלול הסכמה, אימות כתובת מייל ויומן פעולות, בהתאם להגדרות הטופס ולנתונים שנקלטו. לא בכל רשומה קיימות כל השכבות. בדיקת המזהה משווה את תוכן ההגשה השמור לגיבוב שלו, ובודקת את שרשרת האירועים אם היא קיימת. אם צירפתם קובץ PDF, היא משווה גם את טביעת ה-SHA-256 שלו לעותק שנשמר בארכיון, כשיש עותק כזה. היא אינה מאמתת את זהות האדם.
          </p>
        </div>
        <div class="mt-10 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[36rem] border-collapse text-start text-sm">
            <caption class="sr-only">תיעוד אפשרי ומגבלות הבדיקה ברשומת חתימה</caption>
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th scope="col" class="py-3 pe-4 text-start font-semibold">שכבה</th>
                <th scope="col" class="py-3 pe-4 text-start font-semibold">מה נרשם</th>
                <th scope="col" class="py-3 text-start font-semibold">למה זה משנה</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="layer in evidenceLayers" :key="layer.layer" class="border-b border-ink-100 align-top">
                <th scope="row" class="py-4 pe-4 text-start font-semibold text-ink-900">{{ layer.layer }}</th>
                <td class="py-4 pe-4 leading-6 text-ink-700">{{ layer.recorded }}</td>
                <td class="py-4 leading-6 text-ink-700">{{ layer.why }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-8 rounded-lg border border-ink-200 bg-white p-6 sm:p-8">
          <h3 class="text-lg font-bold text-ink-950">מה בדיקת הגיבובים יכולה — ולא יכולה — להראות</h3>
          <p class="mt-3 text-sm leading-7 text-ink-700">
            בבדיקת הרשומה מחושב מחדש גיבוב SHA-256 של התוכן השמור. אם קיים יומן פעולות, מחושבת גם השרשרת שבה כל אירוע קשור לגיבוב הקודם, והתוצאה מושווית לגיבובים השמורים. אי-התאמה מדווחת ככישלון. התאמה אינה מוכיחה שהתיעוד בלתי ניתן לשינוי: מי שיכול לשנות גם נתונים וגם גיבובים יכול ליצור רשומה עקבית מחדש. זו אינה הוכחה עצמאית של צד שלישי.
          </p>
          <p class="mt-4 text-sm leading-7 text-ink-700">
            אימות כתובת מייל, אם בוצע, אינו אימות זהות משפטית. זמני הדפדפן הם דיווחים מהלקוח, וזמן השרת אינו חותמת זמן מאושרת של צד שלישי. אין כאן הבטחה לתוקף משפטי או למניעת הכחשה. לרקע נוסף קראו את המדריך
            <NuxtLink to="/blog/approved-vs-regular-digital-signature" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              חתימה מאושרת לעומת חתימה רגילה
            </NuxtLink>.
          </p>
        </div>
      </div>
    </section>

    <!-- Comparison -->
    <section
      id="comparison"
      class="scroll-mt-24 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-comparison-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">בדיקה מול החתמה</p>
        <h2 id="verify-comparison-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          בדיקת קובץ חתום מול החתמה מתועדת ב-Formy
        </h2>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מה משווים</th>
                <th class="py-3 pe-4 text-start font-semibold">בדיקת חתימה (הכלי הזה)</th>
                <th class="py-3 text-start font-semibold">החתמה בטופס Formy</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in comparisonRows" :key="row.label">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.label }}</td>
                <td class="py-3 pe-4">{{ row.verify }}</td>
                <td class="py-3">{{ row.form }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>

    <!-- Related guides -->
    <section
      id="guides"
      class="scroll-mt-24 bg-surface-sunken/50 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="verify-guides-heading"
    >
      <div class="mx-auto max-w-5xl">
        <p class="text-sm font-semibold text-brand-700">להעמקה</p>
        <h2 id="verify-guides-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          מדריכים וכלים קשורים על חתימה דיגיטלית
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
      aria-labelledby="verify-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
        <h2 id="verify-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
          שאלות נפוצות על בדיקת חתימה דיגיטלית
        </h2>
        <dl class="mt-8 divide-y divide-ink-100">
          <div v-for="item in faqItems" :key="item.question" class="py-5">
            <dt class="text-lg font-semibold text-ink-950">{{ item.question }}</dt>
            <dd class="mt-2 text-base leading-8 text-ink-600">
              {{ item.answer }}
              <span v-for="source in item.sources || []" :key="source.url" class="mt-2 block text-sm leading-6 text-ink-500">
                המקור:
                <a
                  :href="source.url"
                  target="_blank"
                  rel="noopener"
                  class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
                >{{ source.title }}</a>.
                {{ source.note }}
              </span>
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <section id="about-page" class="scroll-mt-24 border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="verify-about-heading">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-surface-muted p-6">
        <h2 id="verify-about-heading" class="text-lg font-bold text-ink-950">מי כתב את העמוד ואיך הוא נבדק</h2>
        <p class="mt-3 text-sm leading-7 text-ink-700">
          <picture class="me-2 inline-flex shrink-0 align-middle">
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
          נכתב על ידי
          <NuxtLink
            v-if="authorPath"
            :to="authorPath"
            rel="author"
            class="font-semibold text-brand-700 underline"
          >{{ author.name }}</NuxtLink>
          <span v-else class="font-semibold">{{ author.name }}</span>,
          {{ author.role }}. את הכלי בדקנו באתר ב-5 בנובמבר 2026, כמו שמתואר בפרק "איך בדקנו", ובאותו יום קראנו את דפי gov.il שהעמוד מפנה אליהם. העמוד אינו ייעוץ משפטי.
        </p>
        <ContentProvenanceNote class="mt-3 text-ink-700" :last-verified="verifiedAt" />
        <p class="mt-3 text-sm leading-7 text-ink-700">
          מצאתם משהו שכבר לא נכון? כתבו ל-<a href="mailto:support@formy.co.il" class="font-semibold text-brand-700 underline" dir="ltr">support@formy.co.il</a>.
        </p>
      </div>
    </section>
  </div>
</template>

<script setup>
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { ogCardPath } from '~/data/seo/og-cards.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import {
  ELECTRONIC_SIGNATURE_LAW_DEFINITIONS_SOURCE,
  GOV_IL_SIGNED_PDF_SOURCE,
  SIGN_AND_VERIFY_SOURCE,
  SIGNATURE_VERIFICATION_VERIFIED_AT,
} from '~/data/seo/signature-tools.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '~/lib/seo/indexability-contract.js'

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
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/tools/signature-verification` : '/tools/signature-verification'))
const ogImage = computed(() => {
  const cardPath = ogCardPath('signature-verification')
  return seoOrigin.value ? `${seoOrigin.value}${cardPath}` : cardPath
})

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const publicAssetUrl = usePublicAssetUrl()
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}

const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'tools_signature_verification' } }, label: 'יצירת טופס עם חתימה' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'tools_signature_verification' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'tools_signature_verification' } }, label: 'התחלה בחינם' }
})

const lastUpdatedIso = '2026-11-05'
const verifiedAt = SIGNATURE_VERIFICATION_VERIFIED_AT
const lawSource = ELECTRONIC_SIGNATURE_LAW_DEFINITIONS_SOURCE

const author = TOMER_GAL
const authorPath = INDEXABLE_STATIC_MARKETING_PATHS.includes(author.path) ? author.path : null
const authorJsonLd = computed(() => (authorPath
  ? authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })
  : { '@type': 'Person', name: author.name, alternateName: author.alternateName, jobTitle: author.jobTitle }))

const seoTitle = computed(() => `בדיקת חתימה דיגיטלית בקובץ PDF/signed: זיהוי ראשוני | ${appName.value}`)
const seoDescription = 'בדיקת חתימה דיגיטלית חינם: זיהוי ראשוני של סימנים ב-PDF ובקובצי .signed, מקומית וללא הרשמה. לא אימות תקינות או זהות; קבלו הנחיות להמשך הבדיקה.'
const seoKeywords = 'בדיקת חתימה דיגיטלית, בדיקת קובץ PDF, פתיחת קובץ signed, PKCS7, XML, תיעוד חתימה, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'רץ בדפדפן — בלי העלאה לשרת',
  'PDF · ‎.signed‎ · ‎.p7s‎ · XML · Office',
  'פרטים מתוך הקובץ — לא מאומתים',
  'הנחיות להמשך הבדיקה',
]

const checkQuestions = [
  { icon: 'i-lucide:user-search', title: 'מי חתם?', text: 'שם שנמצא בקובץ הוא מידע שנרשם בו, לא הוכחת זהות. נדרשות בדיקת חתימה ותעודה והבנת תהליך הזיהוי של הספק.' },
  { icon: 'i-lucide:file-lock', title: 'איזה תוכן נחתם?', text: 'צריך לבדוק את התוכן המכוסה בחתימה ואת השינויים שבוצעו במסמך. סריקת טקסט אינה מחשבת או מאמתת את החתימה.' },
  { icon: 'i-lucide:scale', title: 'מה מקור האמון והזמן?', text: 'יש לבדוק שרשרת תעודות, תוקף וביטול, ובנפרד את מקור הזמן. תאריך בקובץ אינו חותמת זמן מהימנה.' },
]

const tiers = [
  { name: 'תמונת חתימה', includes: 'ציור או תמונה שמופיעים במסמך.', verify: 'המראה לבדו אינו מאפשר בדיקת חתימה קריפטוגרפית. בודקים את ההקשר והתיעוד הנלווה.' },
  { name: 'תיעוד תהליך חתימה', includes: 'רשומות כגון הסכמה, כתובת מייל, זמנים וגיבובי תוכן, כאשר נאספו.', verify: 'בודקים אילו נתונים קיימים ומה נבדק בפועל. היעדר תיעוד אינו בדיקה שעברה בהצלחה.' },
  { name: 'חתימה מבוססת תעודה', includes: 'נתוני חתימה קריפטוגרפית ותעודה נלווית, בהתאם לפורמט.', verify: 'נדרש כלי שתומך בפורמט ובבדיקת התוכן ושרשרת האמון. אין בכך לבדו קביעה משפטית.' },
]

const fileTypeGuides = [
  {
    icon: 'i-lucide:file-text',
    title: 'PDF',
    text: 'פתחו ב-Adobe Acrobat Reader ובדקו את חלונית החתימות. קראו בנפרד את תוצאות בדיקת התוכן, פרטי התעודה והאמון, ומקור הזמן; אל תסתמכו רק על שם או סמל. על PDF שנחתם בטופס מקוון של הממשלה, gov.il מנחה לשמור את הקובץ במחשב ולאמת את החתימה בקורא ה-PDF. אם Acrobat Reader מציג שהתעודה אינה מוכרת (Unknown), מתקינים בו את התעודות לפי ההנחיות שמצורפות לדף.',
    source: GOV_IL_SIGNED_PDF_SOURCE,
  },
  {
    icon: 'i-lucide:file-badge',
    title: 'קובץ ‎.signed‎ / ‎.sgn‎ / ‎.p7s‎',
    text: 'בסיומות ‎.p7s‎ ו-‎.p7m‎ נשמרים בדרך כלל מיכלי PKCS#7/CMS, אבל הסיומת לא מוכיחה מה יש בקובץ. במדריך של תוכנת Sign&Verify, שמופיע באתר gov.il, הקובץ החתום נשמר בסיומת ‎.signed‎, והמדריך מנחה לחתום בפרופיל XmlDSig. אם לא ידוע באיזו תוכנה נוצר הקובץ, שאלו את השולח. חתימה נפרדת דורשת גם את המסמך המקורי; לא כל מיכל כולל אותו או חתימה.',
    source: SIGN_AND_VERIFY_SOURCE,
  },
  { icon: 'i-lucide:file-archive', title: 'מסמך Office', text: 'הכלי כאן אינו פותח את המיכל הדחוס או בודק חתימות בתוכו. פתחו בתוכנת Office המתאימה ובדקו את חלונית החתימות ופרטי תוצאת האימות.' },
  { icon: 'i-lucide:file-code', title: 'XML / XAdES', text: 'אזכור מרחב שמות אינו הוכחה לחתימה. בקשו מהמערכת שהפיקה את הקובץ הנחיות לכלי שתומך בפורמט ובתעודות שלה; הסריקה כאן מוגבלת לתחילת הקובץ.' },
]

const validSignals = [
  'אילו חלקים וגרסאות של המסמך מכוסים בחתימה, ומה תוצאת בדיקת התוכן.',
  'מה נבדק לגבי התעודה, שרשרת האמון ותהליך זיהוי החותם.',
  'האם נבדקו תוקף וביטול התעודה, ולאיזה מועד מתייחסת הבדיקה.',
  'האם הזמן הוא נתון שנרשם או חותמת זמן ממקור שנבדק.',
  'אילו בדיקות נכשלו או לא הושלמו, ואילו ראיות נוספות נדרשות.',
]

const problemSignals = [
  'הודעה כמו "המסמך שונה לאחר החתימה" — סימן שהתוכן נערך.',
  'אזהרה שהתעודה אינה מהימנה, פגה או בוטלה.',
  'זהות החותם אינה ידועה או אינה תואמת למצופה.',
  'לא נמצאו סימנים בסריקה — ייתכן שמדובר בתמונה, בפורמט לא נתמך או בפרטים שלא נסרקו.',
  'הכלי לא מצליח לאמת כי חסר המסמך המקורי (בחתימה נפרדת).',
]

const howToSteps = [
  { title: 'גררו את הקובץ', text: 'גררו את הקובץ החתום לכלי, או בחרו אותו מהמכשיר — PDF, ‎.signed‎, ‎.p7s‎, XML או Office.' },
  { title: 'הכלי קורא בדפדפן', text: 'הקובץ נקרא מקומית ומחפשים בו סמנים או סיומת מוכרת. אין אימות קריפטוגרפי.' },
  { title: 'ראו מה נצפה', text: 'מוצגים סימנים ופרטים שנמצאו, אם ישנם, ומגבלות הסריקה. אלה נתונים לא מאומתים.' },
  { title: 'המשיכו לכלי מתאים', text: 'ל-PDF בדקו את הנחיות Adobe; לפורמטים אחרים פנו לשולח או לספק. חתימה נפרדת דורשת גם את המסמך המקורי.' },
]

const privacyPoints = [
  'הקריאה והזיהוי מתבצעים בדפדפן — הקובץ לא מועלה לשרת.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים ולא רואים את המסמך שבדקתם.',
  'אפשר לבדוק קבצים נוספים בזה אחר זה, ללא הגבלה.',
]

// The production check of 2026-11-05 (data/seo/signature-tools.js; the method and
// the results are in docs/seo/decision-log/2026-11-05-helpful-content-signature-tools.md).
const checkedCases = [
  {
    check: 'PDF חתום, עם שם, סיבה ומיקום באנגלית',
    expected: 'הסימן והפרטים שבקובץ, כולל המועד',
    result: 'הכלי מצא את הסימן והציג את השם, הסיבה, המיקום וסוג החתימה, אבל לא את המועד: התוכנה שחתמה כתבה את הנקודתיים שבתאריך בקידוד, והכלי לא פענח אותו. תיקנו, ועכשיו המועד מוצג.',
  },
  {
    check: 'PDF חתום, עם שם, סיבה ומיקום בעברית',
    expected: 'אותם פרטים, באותיות עבריות',
    result: 'במקום אותיות הופיעו רצפים של קודים מספריים, וגם כאן בלי מועד. תיקנו: עכשיו מוצגים "ישראל ישראלי", "אישור לדוגמה", "תל אביב" והמועד. השם הוא מה שנכתב בשדה השם של החתימה ולא השם שבתעודה, "Test Signer (Formy check)", כי הכלי לא קורא את התעודה.',
  },
  {
    check: 'קובץ ‎.p7s‎, חתימה נפרדת של אותו PDF',
    expected: 'זיהוי של מיכל PKCS#7, וקישור להמשך הבדיקה',
    result: 'הכלי זיהה את המיכל. הקישור שלו נקרא "חתימה דיגיטלית ותוכנת Sign&Verify", אבל הוביל לדף ב-gov.il שלא מזכיר את התוכנה. תיקנו: הקישור מוביל עכשיו לדף שהמדריך של Sign&Verify מצורף אליו.',
  },
  {
    check: 'PDF בלי חתימה',
    expected: 'שלא נמצאו סימנים, בלי לקבוע שהקובץ לא חתום',
    result: 'כך יצא: "לא נצפו סמני חתימה בסריקת ה-PDF", עם ההסבר שאין בכך הוכחה שהקובץ אינו חתום.',
  },
  {
    check: 'אותו PDF בלי חתימה, שהוספנו לסופו רק את המילים של חתימה, שם ותאריך',
    expected: 'שהכלי לא יציג אותו כקובץ שנחתם',
    result: 'הכלי הציג "נמצאו סימנים אפשריים לחתימה" עם השם "Not A Signer" והתאריך 01/01/2020, בדיוק כמו בקובץ חתום. זו מגבלה של הכלי ולא תקלה שתיקנו, ובגללה הכלי אף פעם לא אומר שחתימה תקינה, וכל פרט שהוא מציג מסומן כלא מאומת.',
  },
  {
    check: 'כל הבקשות שהדף שלח אחרי שנטען, מבחירת הקובץ ועד "בדיקת קובץ נוסף"',
    expected: 'הקובץ ומה שבתוכו לא יוצאים מהמכשיר',
    result: 'אף בקשה לא הכילה את הקובץ, את שמו או פרט שנמצא בו. חיפשנו אותם כבייטים, כ-base64, כ-hex וכטקסט. בלי אישור עוגיות לא יצאה אף בקשה, וגם עם אישור לכל העוגיות לא יצאה אף בקשה במסך מחשב. במסך הטלפון, עם אישור לכל העוגיות, נשלחו ל-Meta הודעות על לחיצות על כפתור, עם הטקסט שלו: "בדיקת קובץ נוסף".',
  },
  {
    check: 'בדיקת רשומה ב-Formy, עם מזהה אקראי ו-PDF',
    expected: 'שנשלחים רק המזהה וטביעת האצבע של הקובץ',
    result: 'נשלחה בקשה אחת, עם המזהה ועם גיבוב SHA-256 של הקובץ, זהה לגיבוב שחישבנו בעצמנו. הקובץ עצמו לא נשלח. המזהה לא שייך לאף רשומה, ולכן התשובה הייתה "לא נמצאה חתימה".',
  },
]

// Each capture's box in the "how we checked" grid: two columns 32px apart from
// sm, in a max-w-5xl (1024px) column inside the section's px-5/sm:px-6/lg:px-10
// padding.
const CHECK_CAPTURE_SIZES = '(min-width: 1104px) 496px, (min-width: 640px) calc(50vw - 40px), calc(100vw - 2.5rem)'
const checkCaptures = [
  {
    key: 'signed-pdf',
    webp: '/img/tools/signature-verification-signed-pdf-he.webp',
    jpg: '/img/tools/signature-verification-signed-pdf-he.jpg',
    width: 1200,
    height: 1319,
    alt: 'תוצאת הבדיקה של PDF חתום: "נמצאו סימנים אפשריים לחתימה", ופרטים שנמצאו בקובץ ומסומנים כלא מאומתים: סמן חתימה אחד, השם "ישראל ישראלי", המועד 05/11/2026 09:18, הסיבה "אישור לדוגמה", המיקום "תל אביב" וסוג החתימה adbe.pkcs7.detached.',
    caption: 'PDF שחתמנו בתעודת בדיקה, עם פרטים בעברית. אחרי התיקון השם, המועד, הסיבה והמיקום מוצגים כטקסט רגיל. צילום מסך של הכלי אחרי התיקונים, 5 בנובמבר 2026.',
  },
  {
    key: 'markers-only',
    webp: '/img/tools/signature-verification-markers-only-he.webp',
    jpg: '/img/tools/signature-verification-markers-only-he.jpg',
    width: 1200,
    height: 1160,
    alt: 'תוצאת הבדיקה של PDF לא חתום שהוספנו לו רק את המילים של חתימה: אותה כותרת, "נמצאו סימנים אפשריים לחתימה", עם השם "Not A Signer" והמועד 01/01/2020 12:00, שניהם מסומנים כלא מאומתים.',
    caption: 'PDF בלי חתימה, שהוספנו לו רק את המילים. התוצאה זהה לזו של קובץ חתום, ולכן היא אומרת "סימנים אפשריים" ולא "חתימה תקינה". צילום מסך של הכלי אחרי התיקונים, 5 בנובמבר 2026.',
  },
  {
    key: 'p7s',
    webp: '/img/tools/signature-verification-p7s-he.webp',
    jpg: '/img/tools/signature-verification-p7s-he.jpg',
    width: 1200,
    height: 1092,
    alt: 'תוצאת הבדיקה של קובץ ‎.p7s‎: "סימנים אפשריים ל-PKCS#7 / CMS", בסיס הזיהוי "סמן SignedData בבייטים הראשונים", ההסבר שתוכן המיכל לא נבדק, ושלבים להמשך עם קישור למדריך של Sign&Verify באתר gov.il.',
    caption: 'חתימה נפרדת בקובץ ‎.p7s‎. הקישור בתחתית מוביל עכשיו לדף שהמדריך של Sign&Verify מצורף אליו. צילום מסך של הכלי אחרי התיקונים, 5 בנובמבר 2026.',
  },
  {
    key: 'unsigned-pdf',
    webp: '/img/tools/signature-verification-unsigned-pdf-he.webp',
    jpg: '/img/tools/signature-verification-unsigned-pdf-he.jpg',
    width: 1200,
    height: 814,
    alt: 'תוצאת הבדיקה של PDF בלי חתימה: "לא נצפו סמני חתימה בסריקת ה-PDF", עם ההסבר שאין בכך הוכחה שהקובץ אינו חתום, ושלושה שלבים להמשך.',
    caption: 'PDF בלי חתימה: הכלי לא קובע שהקובץ לא חתום. צילום מסך של הכלי אחרי התיקונים, 5 בנובמבר 2026.',
  },
]

const collectValue = [
  { icon: 'i-lucide:users', title: 'כל אחד חותם בעצמו', text: 'הלקוח, העובד או הספק מציירים את החתימה ישירות בטופס מהנייד או מהמחשב.' },
  { icon: 'i-lucide:file-check', title: 'PDF של ההגשה', text: 'אפשר להפיק PDF הכולל את החתימה שנאספה ואת התיעוד הזמין, לשמירה ולשיתוף.' },
  { icon: 'i-lucide:clock', title: 'תיעוד בהתאם לתהליך', text: 'רישום זמן, הסכמה ואימות מייל תלויים בנתונים שנאספו ובהגדרות. אין בכך חותמת זמן של צד שלישי.' },
]

const evidenceLayers = [
  {
    layer: 'הסכמה מודעת',
    recorded: 'כאשר נשלח אישור הסכמה: הגרסה ונתוני נוסח ההסכמה שנקלטו, זמן הלקוח וזמן הקליטה בשרת, ככל שהם זמינים.',
    why: 'רשומת הסכמה יכולה לתמוך בבירור התהליך; שדות חסרים אינם הוכחה שהסכמה תועדה.',
  },
  {
    layer: 'אימות כתובת מייל',
    recorded: 'כאשר בוצע אימות בקוד במייל ונשמרה אסמכתה תקינה: כתובת המייל, שיטת האימות ומועדו. הבדיקה הציבורית מציגה כתובת מוסתרת חלקית.',
    why: 'מתעד אימות גישה למייל במסגרת התהליך, לא זיהוי משפטי של אדם. האימות אינו קיים בכל רשומה.',
  },
  {
    layer: 'שרשרת אירועים',
    recorded: 'אירועים מוכרים שדווחו מהדפדפן ונקלטו בשרת, עם גיבובים מקושרים. אירועים שלא נשלחו אינם מופיעים.',
    why: 'מאפשר לבדוק התאמה בתוך הרצף שנשמר; אינו מוכיח שכל פעולה התרחשה או שכל האירועים נאספו.',
  },
]

const comparisonRows = [
  { label: 'מתי משתמשים', verify: 'כשקיבלתם מסמך חתום ורוצים לבדוק אותו', form: 'כשאתם צריכים להחתים מישהו אחר' },
  { label: 'מה מקבלים', verify: 'סימנים ראשוניים והנחיות להמשך, לא אישור תקינות', form: 'הגשה עם חתימה ואפשרות להפקת PDF' },
  { label: 'תיעוד מי ומתי', verify: 'פרטים לא מאומתים, אם נמצאו בקובץ', form: 'רישומים בהתאם להגדרות ולנתונים שנאספו' },
  { label: 'התקנת תוכנה', verify: 'אימות מלא דורש תוכנה שתומכת בפורמט, כמו Acrobat Reader ל-PDF או Sign&Verify לקובץ ‎.signed‎ שנוצר בה', form: 'הכול בדפדפן, בלי התקנות לאף צד' },
  { label: 'חתימה מרחוק', verify: 'לא רלוונטי — רק בדיקה', form: 'שולחים קישור והחותם ממלא מכל מקום' },
]

const relatedGuides = [
  { to: '/features/digital-signature', title: 'חתימה דיגיטלית ב-Formy — סקירה מלאה', text: 'איך עובדת חתימה בתוך טופס, התוקף המשפטי בישראל ומתי כל רמה מתאימה.' },
  { to: '/blog/approved-vs-regular-digital-signature', title: 'חתימה מאושרת לעומת חתימה רגילה', text: 'ההבדל בין הרמות, ומה המשמעות שלו לאימות ולתוקף המשפטי.' },
  { to: '/tools/signature-maker', title: 'מחולל חתימה גרפית', text: 'ציירו או הקלידו חתימה והורידו אותה כתמונת PNG. זו תמונה של חתימה, לא חתימה דיגיטלית.' },
  { to: '/blog/how-to-sign-a-pdf', title: 'איך לחתום על מסמך PDF בחינם', text: 'במחשב, באייפון, באנדרואיד ואונליין, צעד אחר צעד.' },
  { to: '/blog/digital-signature-complete-guide', title: 'חתימה דיגיטלית על מסמך: איך חותמים, סוגי החתימה והתוקף המשפטי בישראל', text: 'הדרך לחתום לפי סוג הקובץ, רמות החתימה בחוק ואיך מפיקים מסמך חתום.' },
]

const faqItems = [
  {
    question: 'איך בודקים אם מסמך חתום דיגיטלית?',
    answer: 'בחרו קובץ כדי לחפש סימנים אפשריים לחתימה. הסריקה אינה מוכיחה שקיימת חתימה תקינה, ואינה בודקת אם התוכן שונה. גם שם ותאריך שנמצאו אינם מאומתים. לבדיקת התוכן והתעודה נדרש כלי מתאים, כגון Adobe Acrobat ל-PDF או כלי שעליו ממליץ ספק החתימה.',
  },
  {
    question: 'איך פותחים קובץ ‎.signed‎?',
    answer: 'במדריך של תוכנת Sign&Verify, שמופיע באתר gov.il, הקובץ החתום נשמר בסיומת ‎.signed‎. לפי המדריך התוכנה עובדת ב-Windows 10 וב-Windows 11, ובמסך הראשי שלה יש כפתור "העלאת קבצים" ואפשרות "אימות של קבצים", שבודקת את החתימה על הקבצים שנבחרו. הסיומת לבדה לא מוכיחה שהקובץ נוצר ב-Sign&Verify, ולכן אם לא ידוע מאיפה הוא הגיע, שאלו את השולח באיזו תוכנה הוא נחתם. בחתימה נפרדת נדרש גם המסמך המקורי. הכלי כאן לא מחלץ את המסמך מתוך הקובץ.',
    sources: [SIGN_AND_VERIFY_SOURCE],
  },
  {
    question: 'האם הבדיקה כאן מאמתת שהחתימה תקפה מבחינה משפטית?',
    answer: 'לא. הכלי מחפש סמנים בלבד. הוא אינו מאמת שלמות תוכן, זהות, שרשרת תעודות, ביטול תעודה או חותמת זמן. גם תוצאה חיובית בכלי קריפטוגרפי ייעודי אינה כשלעצמה חוות דעת על התוקף המשפטי של המסמך. לשאלה משפטית נדרש ייעוץ מתאים.',
  },
  {
    question: 'האם הקובץ שלי נשלח לשרת שלכם?',
    answer: 'לא. כל הקריאה והזיהוי מתבצעים מקומית בדפדפן שלכם. הקובץ לא מועלה, לא נשמר ולא נצפה על ידינו — חשוב במיוחד כשמדובר במסמכים חתומים ורגישים.',
  },
  {
    question: 'איך מאמתים חתימה דיגיטלית ב-PDF?',
    answer: 'פתחו ב-Adobe Acrobat Reader את חלונית החתימות ועיינו בתוצאת האימות ובמאפייני החתימה. בדקו את התוכן המכוסה בחתימה, השינויים במסמך, התעודה ושרשרת האמון ומקור הזמן. שם או סמל לבדם אינם מספיקים, ובדיקה שנכשלה או שלא הושלמה אינה הצלחה. על PDF שנחתם בטופס מקוון של הממשלה, gov.il מנחה לשמור את הקובץ במחשב ולאמת את החתימה בקורא ה-PDF, ואם Acrobat Reader מציג שהתעודה אינה מוכרת (Unknown), להתקין בו את התעודות לפי ההנחיות שמצורפות לדף.',
    sources: [GOV_IL_SIGNED_PDF_SOURCE],
  },
  {
    question: 'איך אני רואה מי חתם על המסמך?',
    answer: 'בסריקת PDF ייתכן שיופיע שם שנמצא בטקסט הגולמי. הוא אינו מקושר כאן לתעודה מאומתת או לחותם מסוים, ויכול להיות חסר או שגוי. בקובצי CMS, XML ו-Office הכלי אינו מחלץ פרטי חותמים. לבירור מי חתם נדרש תהליך בדיקה מתאים.',
  },
  {
    question: 'מה המשמעות של "המסמך שונה לאחר החתימה"?',
    answer: 'יש לבדוק בכלי האימות איזה תוכן מכוסה בחתימה, איזו גרסה נחתמה ואילו שינויים נמצאו. אל תתייחסו לאזהרה כאישור תקינות. הסריקה המקומית כאן אינה מבצעת השוואת גיבובים או אימות חתימה, ולכן גם קובץ ששונה עשוי להציג אותם סמנים.',
  },
  {
    question: 'האם אפשר לבדוק חתימה בנייד?',
    answer: 'אפשר לבחור קובץ בטלפון לצורך הסריקה המקומית. אין בכך אימות מלא. להמשך פעלו לפי דרישות כלי האימות של ספק המסמך; יכולות האימות עשויות להיות שונות בין גרסאות מחשב ונייד. למשל, לפי המדריך של תוכנת Sign&Verify היא עובדת ב-Windows 10 וב-Windows 11, כלומר במחשב.',
  },
  {
    question: 'מה ההבדל בין חתימה מאובטחת לחתימה מאושרת?',
    answer: 'לפי חוק חתימה אלקטרונית, התשס"א-2001 (סעיף 1), חתימה אלקטרונית מאובטחת היא, בין השאר, חתימה שהופקה באמצעי שבשליטתו הבלעדית של החותם ושמאפשרת לזהות שינוי שנעשה במסמך אחרי החתימה. חתימה אלקטרונית מאושרת היא חתימה מאובטחת שגורם מאשר הנפיק לה תעודה. הכלי כאן לא בודק אף אחד מהתנאים האלה: לא את התעודה, לא את מי שהנפיק אותה ולא אם המסמך השתנה. סיומת, תמונת חתימה או גיבוב אינם מספיקים לסיווג משפטי. לרקע קראו את המדריך "חתימה מאושרת לעומת רגילה"; התאמה למקרה מסוים דורשת בדיקת התהליך וייעוץ מתאים.',
    sources: [lawSource],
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
  ogImageAlt: () => `${appName.value} — בדיקת חתימה דיגיטלית ראשונית`,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  twitterImage: ogImage,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'כלים ומחשבונים', url: '/tools' },
    { name: 'בדיקת חתימה דיגיטלית', url: '/tools/signature-verification' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'signature-verification-webpage-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: seoTitle.value,
        description: seoDescription,
        headline: 'בדיקת חתימה דיגיטלית — זיהוי ראשוני של קובץ',
        inLanguage: 'he-IL',
        datePublished: '2026-06-28',
        dateModified: lastUpdatedIso,
        author: authorJsonLd.value,
        citation: [GOV_IL_SIGNED_PDF_SOURCE.url, SIGN_AND_VERIFY_SOURCE.url, lawSource.url],
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        // The first capture from "how we checked": the tool's result for a
        // signed PDF.
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absoluteAsset(checkCaptures[0].jpg),
          width: checkCaptures[0].width,
          height: checkCaptures[0].height,
          caption: checkCaptures[0].caption,
        },
        about: [
          { '@type': 'Thing', name: 'בדיקת חתימה דיגיטלית' },
          { '@type': 'Thing', name: 'זיהוי ראשוני של קובץ' },
          { '@type': 'Thing', name: 'פתיחת קובץ signed' },
          { '@type': 'Thing', name: 'חתימה דיגיטלית' },
        ],
        mainEntity: { '@id': `${canonicalUrl.value}#app` },
      })),
    },
    {
      type: 'application/ld+json',
      key: 'signature-verification-app-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': `${canonicalUrl.value}#app`,
        name: 'כלי בדיקת חתימה דיגיטלית של Formy',
        applicationCategory: 'SecurityApplication',
        applicationSubCategory: 'Signature Format Inspection',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript. Runs in any modern browser.',
        inLanguage: 'he-IL',
        url: canonicalUrl.value,
        description: seoDescription,
        featureList: [
          'חיפוש סמנים אפשריים לחתימה בטקסט גולמי של PDF',
          'זיהוי סמני מיכל או סיומות נפוצות — ללא פענוח או אימות',
          'חיפוש סמני XML-DSig ו-XAdES בתחילת הקובץ',
          'הצגת פרטים לא מאומתים שנמצאו ב-PDF, אם זמינים',
          'עיבוד מקומי בדפדפן ללא העלאה לשרת',
          'הפניה לכלי האימות המלא המתאים לכל סוג קובץ',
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
      key: 'signature-verification-howto-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': `${canonicalUrl.value}#howto`,
        name: 'איך בודקים חתימה דיגיטלית במסמך',
        description: 'סריקה מקומית של סימנים אפשריים בקובץ והנחיות להמשך בדיקה בכלי מתאים. ללא אימות זהות או תקינות.',
        inLanguage: 'he-IL',
        totalTime: 'PT2M',
        tool: [{ '@type': 'HowToTool', name: 'כלי בדיקת החתימה של Formy' }],
        step: howToSteps.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.text,
          url: `${canonicalUrl.value}#how`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'signature-verification-faq-jsonld',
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
