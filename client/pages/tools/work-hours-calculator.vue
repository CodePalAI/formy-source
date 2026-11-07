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

        <p class="text-sm font-semibold text-brand-700">כלי חינמי של {{ appName }} · מחשבון שעות עבודה ושעות נוספות 2026</p>
        <h1
          id="wh-hero-heading"
          class="mt-4 text-3xl font-bold text-ink-950 sm:text-5xl lg:leading-tight"
        >
          מחשבון שעות עבודה ושעות נוספות &mdash; חישוב מהיר בעברית
        </h1>
        <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
          הזינו שעת כניסה, שעת יציאה וזמן הפסקה, וקבלו תוך שנייה את <span class="font-semibold">סך שעות העבודה נטו</span>, פירוט <span class="font-semibold">שעות נוספות (125% / 150%)</span> וערך השכר ליום. אפשר גם לבנות דוח נוכחות שבועי או חודשי, לסכם שעות ושכר ולהוריד או להדפיס אותו. חינם, בעברית, בלי הרשמה &mdash; והכול רץ בדפדפן שלכם.
        </p>

        <!-- TLDR answer-first block (GEO / AI Overviews) -->
        <div
          id="tldr"
          class="mt-6 max-w-2xl rounded-lg border border-brand-100 bg-brand-50/40 p-4 text-sm leading-6 text-ink-800"
          aria-label="תקציר מהיר"
        >
          <p class="text-xs font-semibold uppercase tracking-wider text-brand-700">בקצרה</p>
          <p class="mt-2">
            כדי לחשב שעות עבודה מפחיתים את <strong class="font-semibold text-ink-900">זמן ההפסקה</strong> מתוך הפער בין שעת הכניסה ליציאה, ומקבלים את <strong class="font-semibold text-ink-900">השעות נטו</strong>. כל שעה מעבר לתקן היומי (8.6 ש' בשבוע של 5 ימים) היא <strong class="font-semibold text-ink-900">שעה נוספת</strong>: 2 הראשונות מזכות ב-125% והשאר ב-150%. במנוחה שבועית ובחג התעריפים גבוהים יותר (175% / 200%).
          </p>
        </div>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <a
            href="#calculator"
            class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-6 py-3 text-base font-bold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            חישוב השעות שלי
            <span class="iconify i-lucide:arrow-down h-4 w-4" aria-hidden="true" />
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
        <OwnerReviewNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" />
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
          <span class="font-semibold">שעה נוספת</span> היא כל שעת עבודה שמעבר לתקן יום העבודה הרגיל. בשבוע עבודה של 5 ימים במגזר הפרטי תקן היום הוא <span class="font-semibold">8.6 שעות</span> (8 שעות ו-36 דקות) נטו, ללא הפסקה. הספירה נעשית <span class="font-semibold">קודם כל ברמה היומית</span> ולאחר מכן ברמה השבועית (מעבר ל-42 שעות). חשוב: סופרים שעות נטו &mdash; זמן ההפסקה לא נחשב חלק משעות העבודה.
        </p>
        <div class="mt-10 grid gap-5 sm:grid-cols-3">
          <div
            v-for="item in whatPoints"
            :key="item.title"
            class="rounded-lg border border-ink-100 bg-white p-6 shadow-sm"
          >
            <div class="inline-flex h-10 w-10 items-center justify-center rounded-md bg-brand-50 text-brand-700 ring-1 ring-brand-100" aria-hidden="true">
              <span :class="['iconify', item.icon, 'h-5 w-5']" />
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
          גמול השעות הנוספות נקבע בחוק שעות עבודה ומנוחה ואי אפשר להסכים על פחות ממנו. אלה התעריפים לפי סוג היום:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מתי</th>
                <th class="py-3 pe-4 text-start font-semibold">2 השעות הנוספות הראשונות</th>
                <th class="py-3 text-start font-semibold">מהשעה השלישית והלאה</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in ratesTable" :key="row.when">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.when }}</td>
                <td class="py-3 pe-4">{{ row.tier1 }}</td>
                <td class="py-3">{{ row.tier2 }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          התעריפים מחושבים מערך <span class="font-medium">שעת העבודה הרגילה</span>. במנוחה שבועית ובחג כבר השעות ה"רגילות" משולמות ב-150%, ולכן השעות הנוספות שמעבר לתקן מגיעות ל-175% ול-200%. במשמרת לילה תקן היום מתקצר ל-7 שעות.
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
          מאז קיצור שבוע העבודה, שבוע עבודה מלא במגזר הפרטי עומד על <span class="font-semibold">42 שעות</span>. אופן חלוקת השעות תלוי במספר ימי העבודה בשבוע:
        </p>
        <div class="mt-8 overflow-x-auto" tabindex="0">
          <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
            <thead>
              <tr class="border-b border-ink-200 text-ink-500">
                <th class="py-3 pe-4 text-start font-semibold">מתכונת</th>
                <th class="py-3 pe-4 text-start font-semibold">תקן יום</th>
                <th class="py-3 text-start font-semibold">תקן שבוע</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-ink-100 text-ink-700">
              <tr v-for="row in standardTable" :key="row.mode">
                <td class="py-3 pe-4 font-medium text-ink-900">{{ row.mode }}</td>
                <td class="py-3 pe-4">{{ row.day }}</td>
                <td class="py-3">{{ row.week }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-5 max-w-3xl text-sm leading-7 text-ink-500">
          בשבוע של 5 ימים נהוג שיום אחד יהיה "יום מקוצר" של 7.6 שעות, כך שסך השבוע מגיע ל-42 שעות. במחשבון אפשר לבחור את תקן היום המתאים לכם.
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
          מחישוב השעות לסכום נטו &mdash; שלב אחר שלב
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
            <span class="iconify i-lucide:arrow-left h-4 w-4" aria-hidden="true" />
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
          חישוב השעות הנוספות לפי החוק נעשה בשני שלבים. <span class="font-semibold">קודם ברמה היומית</span>: כל שעה מעבר לתקן היום (למשל 8.6 ש') היא שעה נוספת באותו יום. <span class="font-semibold">אחר כך ברמה השבועית</span>: שעות רגילות שהצטברו מעבר ל-42 שעות בשבוע נחשבות אף הן נוספות, גם אם בכל יום בנפרד לא חרגתם מהתקן. המחשבון מציג את הפירוט היומי המדויק, והסיכום השבועי עוזר לזהות חריגה שבועית.
        </p>
        <div class="mt-8 rounded-xl border border-ink-100 bg-white p-6 shadow-sm">
          <p class="text-sm font-semibold text-ink-900">דוגמה</p>
          <p class="mt-2 text-sm leading-7 text-ink-600">
            עובד בשבוע של 5 ימים עבד 8.6 שעות בכל אחד מימים א'–ה' (סה"כ 43 שעות), וביום שישי עבד עוד שעתיים. בימים א'–ה' לא הייתה חריגה יומית, אבל סך השבוע (43 ש') כבר עבר את ה-42, ולכן השעה ה-43 היא שעה נוספת ברמה השבועית. שעתיים העבודה ביום שישי הן שעות נוספות במלואן, מאחר שהתקן השבועי כבר הושלם.
          </p>
        </div>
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
            החישוב נעשה אצלכם בדפדפן &mdash; שום נתון לא נשלח לשרת
          </h2>
          <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
            השעות, השכר ושמות העובדים שאתם מזינים נשארים במכשיר שלכם. אנחנו לא שומרים את הנתונים, לא דורשים הרשמה ולא מבקשים אימייל. ההורדה וההדפסה מתבצעות מקומית. סגרתם את הדף &mdash; לא נשאר ממנו זכר אצלנו.
          </p>
        </div>
        <ul class="grid gap-3">
          <li
            v-for="point in privacyPoints"
            :key="point"
            class="flex items-start gap-3 rounded-lg border border-ink-100 bg-white p-4 text-sm leading-6 text-ink-700"
          >
            <span class="iconify i-lucide:shield-check mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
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
              <span class="iconify i-lucide:arrow-up-left mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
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

const lastUpdatedIso = '2026-06-29'

const seoTitle = computed(() => `מחשבון שעות עבודה ושעות נוספות 2026 — חינם בעברית | ${appName.value}`)
const seoDescription = 'מחשבון שעות עבודה חינם בעברית: הזינו כניסה, יציאה והפסקה וקבלו סך שעות נטו, שעות נוספות (125%/150%) וערך שכר. כולל דוח נוכחות להורדה. בלי הרשמה, בדפדפן.'
const seoKeywords = 'מחשבון שעות עבודה, מחשבון שעות נוספות, חישוב שעות עבודה, חישוב שעות נוספות, מחשבון שעות עבודה חודשי, מחשבון שכר לפי שעה, חישוב שכר לפי שעות, מחשבון נוכחות, חישוב הפרש שעות, מחשבון הפרש שעות, כמה שעות עבדתי, שעות נוספות 125 150, דוח שעות עבודה, Formy'

const heroProof = [
  'חינם, בלי הרשמה',
  'שעות נוספות 125% / 150%',
  'דוח שבועי וחודשי',
  'הורדה והדפסה ל-PDF',
  'רץ בדפדפן — בלי שליחה לשרת',
]

const whatPoints = [
  { icon: 'i-lucide:timer', title: 'נטו, בלי הפסקה', text: 'סופרים את הזמן בין הכניסה ליציאה ומפחיתים את ההפסקה. רק שעות העבודה בפועל נספרות.' },
  { icon: 'i-lucide:sun', title: 'מעל התקן היומי', text: 'כל שעה מעבר לתקן היום (8.6 שעות בשבוע של 5 ימים) היא שעה נוספת באותו יום — בתעריף מוגדל.' },
  { icon: 'i-lucide:calendar-range', title: 'וגם מעל התקן השבועי', text: 'שעות רגילות שהצטברו מעבר ל-42 שעות בשבוע נחשבות נוספות אף הן, גם בלי חריגה יומית.' },
]

const ratesTable = [
  { when: 'יום חול', tier1: '125%', tier2: '150%' },
  { when: 'מנוחה שבועית / חג', tier1: '175%', tier2: '200%' },
]

const standardTable = [
  { mode: 'שבוע 5 ימים (מגזר פרטי)', day: '8.6 שעות (יום מקוצר 7.6)', week: '42 שעות' },
  { mode: 'שבוע 6 ימים (מגזר פרטי)', day: '8 שעות (שישי 7 שעות)', week: '42 שעות' },
  { mode: 'משמרת לילה', day: '7 שעות', week: 'עד 58 שעות כולל נוספות' },
]

const howSteps = [
  { title: 'מזינים שעות', text: 'שעת כניסה, שעת יציאה וזמן ההפסקה בדקות. המחשבון תומך גם במשמרת שחוצה חצות.' },
  { title: 'מחשבים נטו', text: 'הפער בין הכניסה ליציאה פחות ההפסקה נותן את סך שעות העבודה נטו ביום.' },
  { title: 'מפרידים נוספות', text: 'מה שמעבר לתקן היום מסומן כשעות נוספות, ומחולק ל-125% (שתי הראשונות) ול-150%.' },
  { title: 'מסכמים תקופה', text: 'מוסיפים שורה לכל יום, מקבלים סיכום שעות ושכר, ומורידים או מדפיסים דוח נוכחות.' },
]

const privacyPoints = [
  'החישוב מתבצע בדפדפן שלכם — שום נתון אינו נשלח לשרת.',
  'אין הרשמה, אין מסירת אימייל ואין התקנת תוכנה.',
  'אנחנו לא שומרים את השעות, השכר או שמות העובדים שהזנתם.',
  'הורדת הקובץ וההדפסה מתבצעות מקומית במכשיר.',
]

const relatedGuides = [
  { to: '/templates/work-log-form-template', title: 'תבנית יומן עבודה דיגיטלי', text: 'מילוי מהנייד בשטח, סיכום אוטומטי וייצוא PDF — הופכים את חישוב השעות לדיווח מסודר שנשמר לכל יום.' },
  { to: '/tools', title: 'כל הכלים והמחשבונים', text: 'מחשבון שעות, נקודות זיכוי, חתימה דיגיטלית ועוד — חינם, בעברית.' },
]

const faqItems = [
  {
    question: 'איך מחשבים שעות עבודה?',
    answer: 'מחשבים את הפער בין שעת הכניסה לשעת היציאה, ומפחיתים ממנו את זמן ההפסקה. התוצאה היא סך שעות העבודה נטו. לדוגמה: כניסה ב-08:00, יציאה ב-18:00 והפסקה של 30 דקות = 9.5 שעות נטו. הזינו את הנתונים במחשבון למעלה כדי לקבל את החישוב המדויק כולל פירוט שעות נוספות.',
  },
  {
    question: 'איך מחשבים שעות נוספות?',
    answer: 'כל שעה מעבר לתקן יום העבודה (8.6 שעות בשבוע של 5 ימים) נחשבת שעה נוספת. 2 השעות הנוספות הראשונות ביום מזכות בתשלום של 125% משכר שעה רגילה, וכל שעה נוספת מעבר להן ב-150%. הספירה נעשית קודם ברמה היומית ואחר כך ברמה השבועית (מעבר ל-42 שעות).',
  },
  {
    question: 'האם ההפסקה נחשבת שעת עבודה?',
    answer: 'לא. לפי חוק שעות עבודה ומנוחה, זמן ההפסקה אינו נחשב חלק משעות העבודה ואינו משולם (אלא אם נדרשתם להישאר במקום העבודה בזמן ההפסקה). לכן המחשבון מפחית את דקות ההפסקה מסך השעות, וסופר רק שעות עבודה נטו.',
  },
  {
    question: 'כמה שעות זה יום עבודה מלא?',
    answer: 'בשבוע עבודה של 5 ימים במגזר הפרטי, יום עבודה מלא הוא 8.6 שעות (8 שעות ו-36 דקות) נטו, כשיום אחד בשבוע הוא יום מקוצר של 7.6 שעות — סך הכול 42 שעות שבועיות. בשבוע של 6 ימים תקן היום הוא 8 שעות (7 ביום שישי). במגזר הציבורי שבוע העבודה הוא 40 שעות.',
  },
  {
    question: 'מה התעריף לשעות נוספות בשבת ובחג?',
    answer: 'עבודה במנוחה השבועית או בחג משולמת לכל הפחות ב-150%. השעות הנוספות שמעבר לתקן היום מגיעות ל-175% עבור שתי השעות הראשונות ול-200% מהשעה השלישית והלאה. במחשבון אפשר לבחור "מנוחה שבועית / חג" כדי לראות את החישוב המתאים.',
  },
  {
    question: 'איך מחשבים שכר לפי שעות?',
    answer: 'מכפילים את שעות העבודה בשכר לשעה, כשהשעות הנוספות מקבלות משקל גבוה יותר (125% או 150%). המחשבון מחשב "שעות ערך" — סכום השעות המשוקלל לפי התעריפים — ומכפיל בשכר לשעה שהזנתם, כך שמקבלים אומדן של ערך השכר ליום ולכל התקופה.',
  },
  {
    question: 'אפשר להפיק דוח נוכחות חודשי?',
    answer: 'כן. בחלק "דוח נוכחות" אפשר להוסיף שורה לכל יום עבודה (תאריך, כניסה, יציאה והפסקה), והכלי מסכם את השעות והשכר לכל התקופה. אפשר להוריד את הדוח כקובץ CSV (נפתח באקסל) או להדפיס אותו ולשמור כ-PDF — נוח להגשה למעסיק או לחשב השכר.',
  },
  {
    question: 'האם המחשבון מדויק כמו תלוש השכר?',
    answer: 'המחשבון נותן אומדן קרוב לפי חוק שעות עבודה ומנוחה, אך אינו מחליף תלוש שכר. הוא אינו כולל הסכמים קיבוציים או צווי הרחבה ענפיים, גמול גלובלי, תוספות משמרת או החרגות לתפקידי אמון אישי וניהול. החישוב המחייב נעשה בתלוש על ידי המעסיק. כדאי לאמת מול כל-זכות ומשרד העבודה.',
  },
  {
    question: 'האם הכלי בחינם?',
    answer: `כן. מחשבון שעות העבודה של ${appName.value} חינמי לחלוטין, בלי הרשמה ובלי הגבלת שימוש. כל החישוב רץ בדפדפן שלכם והנתונים אינם נשלחים לשרת ואינם נשמרים.`,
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
  ogImageAlt: () => `${appName.value} — מחשבון שעות עבודה ושעות נוספות בעברית`,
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
        headline: 'מחשבון שעות עבודה ושעות נוספות — חישוב מהיר בעברית',
        inLanguage: 'he-IL',
        datePublished: '2026-06-29',
        dateModified: lastUpdatedIso,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: ogImage.value,
          width: 1200,
          height: 630,
        },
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
