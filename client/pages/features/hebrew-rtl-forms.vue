<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-white px-5 py-14 sm:px-6 sm:py-20 lg:px-10" aria-labelledby="he-hero-heading">
      <div class="mx-auto grid max-w-7xl items-start gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="lg:col-span-7">
          <nav aria-label="פירורי לחם" class="mb-6 text-sm text-ink-600">
            <ol class="flex flex-wrap items-center gap-2">
              <li><NuxtLink to="/" class="underline underline-offset-4">בית</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li><NuxtLink :to="{ name: 'features' }" class="underline underline-offset-4">יכולות</NuxtLink></li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">טפסים בעברית ו-RTL</li>
            </ol>
          </nav>
          <p class="text-sm font-semibold text-brand-700">Formy · סביבת עבודה בעברית</p>
          <h1 id="he-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ pageHeading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
            אוספים פניות עם שמות בעברית, כתובות אימייל ושמות פרויקטים באנגלית? ב-Formy אפשר להתחיל מתבנית פניית לקוח, להתאים אותה בעורך העברי ולבדוק את מסלול המילוי. המבחן הוא לא רק יישור לימין: חשוב שהלקוח יבין את השאלות, ושהצוות יוכל לקרוא את התשובה ואת הפלט.
          </p>
          <div class="mt-8 flex flex-wrap gap-3">
            <NuxtLink
              :to="primaryCta.to"
              data-testid="hebrew-rtl-start"
              class="inline-flex min-h-12 items-center justify-center rounded-lg bg-brand-gradient-strong px-6 py-3 font-bold text-white hover:brightness-105"
            >
              {{ primaryCta.label }}
            </NuxtLink>
            <NuxtLink
              :to="templatePreview"
              data-testid="hebrew-rtl-preview"
              class="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink-200 px-6 py-3 font-semibold text-ink-800 hover:bg-brand-50"
            >
              צפייה בתבנית לפני שמתחילים
            </NuxtLink>
          </div>
          <p class="mt-4 text-sm leading-7 text-ink-600">
            ב-Free טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה. אם התהליך דורש חתימה, Free כולל 5 מסמכים חתומים בחודש קלנדרי. אין צורך להוסיף חתימה לפניית שירות רגילה.
          </p>
          <OwnerReviewNote class="mt-4 max-w-2xl text-sm leading-6 text-ink-600" />
        </div>
        <aside id="bidi" class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="he-bidi-heading">
          <p class="text-sm font-semibold text-brand-700">דוגמאות לבדיקה, לא צילום מוצר</p>
          <h2 id="he-bidi-heading" class="mt-3 text-2xl font-bold text-ink-950">אותה פנייה, שתי שפות</h2>
          <dl class="mt-5 divide-y divide-ink-200">
            <div v-for="sample in sampleValues" :key="sample.label" class="py-3">
              <dt class="text-sm text-ink-600">{{ sample.label }}</dt>
              <dd class="mt-1 break-words text-base font-medium text-ink-900"><bdi :dir="sample.dir">{{ sample.value }}</bdi></dd>
            </div>
          </dl>
          <p class="mt-4 text-sm leading-7 text-ink-600">
            אלה נתונים בדויים שאפשר להקליד בבדיקה. התצוגה כאן אינה טופס פעיל ואינה הוכחה לאופן שבו ייראו הגשה, מייל או PDF.
          </p>
        </aside>
      </div>
    </section>

    <nav aria-label="ניווט פנים-עמוד" class="border-b border-ink-100 bg-white px-5 py-4 sm:px-6 lg:px-10">
      <ol class="mx-auto flex max-w-7xl flex-wrap gap-x-6 gap-y-3 text-sm">
        <li v-for="item in sectionNav" :key="item.id">
          <a :href="`#${item.id}`" class="font-semibold text-brand-700 underline underline-offset-4">{{ item.label }}</a>
        </li>
      </ol>
    </nav>

    <section id="overview" class="px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-overview-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-overview-heading" class="text-3xl font-bold text-ink-950">RTL הוא נקודת התחלה, לא תוצאת בדיקה</h2>
        <p class="mt-4 text-base leading-8 text-ink-700">
          RTL הוא כיוון כתיבה מימין לשמאל. טופס עברי יכול לכלול גם מקטעים משמאל לימין, למשל אימייל או מספר טלפון. לכן לא נכון לדרוש שכל רכיב יתהפך: בודקים את המשמעות, סדר הקריאה, הבחירה והניווט בפועל.
        </p>
        <div id="capabilities" class="mt-8 grid gap-8 md:grid-cols-2">
          <div>
            <h3 class="text-xl font-bold text-ink-950">למפעיל הטופס</h3>
            <p class="mt-3 leading-7 text-ink-700">
              העורך של Formy פועל בעברית, וטפסים חדשים מתחילים בעברית וב-RTL. התאימו שאלות, אפשרויות ותוכן לעסק, ואז בדקו גם את התצוגה המקדימה וגם את הקישור שפורסם.
            </p>
          </div>
          <div id="israeli">
            <h3 class="text-xl font-bold text-ink-950">למי שממלא</h3>
            <p class="mt-3 leading-7 text-ink-700">
              בדקו תוויות, הודעות שגיאה, טלפון מקומי ותאריך לפי השדות שבחרתם. תוכן עברי ואנגלי באותו שדה אינו מצב מוצר מלא באנגלית או בערבית, ואינו מבטיח שכל הודעה או פלט יתאימו לכל שילוב טקסט.
            </p>
          </div>
        </div>
        <p id="use-cases" class="mt-8 border-s-4 border-brand-300 ps-5 leading-8 text-ink-700">
          הדוגמה מתאימה לצוות שירות, לסטודיו או ליועץ שמקבלים פניות חוזרות. אם הכלי הקיים כבר מתאים לעורך, ללקוחות ולפלט שאתם צריכים, עצם התמיכה בעברית אינה סיבה לעבור.
        </p>
      </div>
    </section>

    <section id="templates" class="border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-templates-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-templates-heading" class="text-3xl font-bold text-ink-950">מתחילים מהתבנית הקיימת של פניית לקוח</h2>
        <p class="mt-4 leading-8 text-ink-700">
          פתחו את תבנית פניית הלקוח ובקשת השירות, עברו על השדות הזמינים בה ונסו את ההדגמה עם נתונים בדויים. זו תבנית בעברית שאפשר להתאים לתוכן מעורב, לא תבנית חדשה עם ממשק דו-לשוני מלא.
        </p>
        <p class="mt-3 leading-8 text-ink-700">
          ההדגמה אינה הגשה לעסק: היא לא שולחת ולא שומרת פנייה אמיתית. כדי לקבל פניות צריך ליצור טופס בחשבון, לבדוק אותו ולפרסם קישור. אם נדרש שדה נוסף, כגון טלפון או בחירה מרובה, הוסיפו אותו בעורך ובדקו אותו בנפרד.
        </p>
        <NuxtLink :to="templatePreview" class="mt-5 inline-flex min-h-12 items-center font-semibold text-brand-700 underline underline-offset-4">
          לפתיחת ההדגמה של טופס פניית לקוח ובקשת שירות
        </NuxtLink>
        <ol id="workflow" class="mt-8 grid gap-6 border-t border-ink-200 pt-8 sm:grid-cols-2">
          <li v-for="(step, index) in workflowSteps" :key="step.title">
            <h3 class="text-lg font-bold text-ink-950">{{ index + 1 }}. {{ step.title }}</h3>
            <p class="mt-2 text-sm leading-7 text-ink-700">{{ step.description }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section id="selftest" class="px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-selftest-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-selftest-heading" class="text-3xl font-bold text-ink-950">בדיקה אחת לאורך מסלול העבודה</h2>
        <p class="mt-4 leading-8 text-ink-700">
          הרשימה היא הוראות לבדיקה שלכם, לא דוח הצלחה של Formy או של מתחרה. הפעילו את אותן בדיקות בכל כלי שאתם שוקלים. שמרו צילום של התוצאה בפועל וציינו מכשיר, דפדפן ותאריך; יישור CSS או תצוגת הדגמה אינם מספיקים.
        </p>
        <ol class="mt-8 divide-y divide-ink-200">
          <li v-for="check in workflowChecks" :key="check.title" class="py-6 first:pt-0">
            <h3 class="text-xl font-bold text-ink-950">{{ check.title }}</h3>
            <p class="mt-3 leading-7 text-ink-700"><strong>מה לעשות:</strong> {{ check.action }}</p>
            <p class="mt-2 leading-7 text-ink-700"><strong>מה לבדוק:</strong> {{ check.expected }}</p>
          </li>
        </ol>
        <div id="rtl-details" class="mt-6 rounded-lg border border-ink-200 bg-white p-6">
          <h3 class="text-xl font-bold text-ink-950">מה עדיין דורש בדיקה נפרדת</h3>
          <p class="mt-3 leading-8 text-ink-700">
            עמוד זה אינו מציג בדיקת קצה לקצה מאומתת של שתי הגשות ו-PDF שהורד מכל אחת. גם מסירת מייל לנמען והתצוגה שלו ביישומי דואר לא הוכחו כאן. לפני שמסתמכים על התהליך, בדקו את הפלט האמיתי שלכם; אם נמצאה תקלה, אל תניחו שהיא נפתרה רק כי התצוגה בעורך תקינה.
          </p>
          <p class="mt-3 leading-8 text-ink-700">
            פנייה רגילה אינה דורשת חתימה. אם יש צורך עסקי נפרד באישור חתום, בדקו גם את מסך החתימה ואת המסמך שהופק, כשהלקוח עצמו הוא החותם. חתימת בעל העסק אינה אישור של הלקוח.
          </p>
          <NuxtLink to="/features/send-for-signature" class="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
            לתהליך נפרד של איסוף אישורי לקוחות
          </NuxtLink>
        </div>
      </div>
    </section>

    <section id="comparison" class="border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-comparison-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-comparison-heading" class="text-3xl font-bold text-ink-950">גם כלים אחרים תומכים בעברית וב-RTL</h2>
        <p class="mt-4 leading-8 text-ink-700">
          מקורות רשמיים שנקראו ב-<time :datetime="lastUpdatedIso">5 בספטמבר 2026</time>. אלה סיכומי תיעוד, לא תוצאות של ניסוי השוואתי בחשבונות המתחרים. אין כאן דירוג של איכות PDF, מייל או מובייל.
        </p>
        <ul class="mt-8 divide-y divide-ink-200">
          <li v-for="alternative in alternatives" :key="alternative.name" class="py-6 first:pt-0">
            <h3 class="text-xl font-bold text-ink-950"><bdi dir="ltr">{{ alternative.name }}</bdi></h3>
            <p class="mt-3 leading-8 text-ink-700">{{ alternative.observation }}</p>
            <a :href="alternative.url" class="mt-3 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ alternative.linkLabel }}
            </a>
            <NuxtLink v-if="alternative.compare" :to="alternative.compare.to" class="mt-3 ms-6 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ alternative.compare.label }}
            </NuxtLink>
          </li>
        </ul>
        <p class="mt-4 leading-8 text-ink-700">
          ההבדל שכדאי לבחון ב-Formy הוא התאמה לעבודה של מפעיל דובר עברית לצד חוויית הלקוחות. הוא אינו מוכיח יתרון אוטומטי בכל רכיב, ואינו מחליף בדיקה מול האפשרויות של הכלי הקיים.
        </p>
      </div>
    </section>

    <section id="faq" class="px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="he-faq-heading" class="text-3xl font-bold text-ink-950">שאלות לפני שמפרסמים טופס בעברית</h2>
        <div class="mt-8 space-y-3">
          <details v-for="item in faqItems" :key="item.question" class="rounded-lg border border-ink-200 bg-white p-5">
            <summary class="cursor-pointer text-base font-bold text-ink-950">{{ item.question }}</summary>
            <p class="mt-3 text-sm leading-8 text-ink-700">{{ item.answer }}</p>
          </details>
        </div>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 lg:px-10" aria-labelledby="he-related-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-related-heading" class="text-2xl font-bold text-ink-950">להמשך ההגדרה והבדיקה</h2>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <li v-for="related in relatedLinks" :key="related.to">
            <NuxtLink :to="related.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ related.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-14 text-white sm:px-6 lg:px-10" aria-labelledby="he-final-heading">
      <div class="mx-auto flex max-w-5xl flex-col items-start gap-6">
        <h2 id="he-final-heading" class="text-3xl font-bold text-white">קודם בודקים פנייה אחת. אחר כך מפרסמים ללקוחות.</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          התחילו מתבנית פניית לקוח והתאימו אותה לעסק. עברית אינה תוספת בתשלום. הסרת מיתוג (מ-Lite), עבודה בצוות (מ-Basic) ומכסות חתימה הן צרכים נפרדים שכדאי לבדוק בעמוד המחירים, רק אם אתם צריכים אותם.
        </p>
        <div class="flex flex-wrap gap-3">
          <NuxtLink :to="primaryCta.to" data-testid="hebrew-rtl-start-final" class="inline-flex min-h-12 items-center justify-center rounded-lg bg-white px-6 py-3 font-bold text-ink-950 hover:bg-brand-50">
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink :to="{ name: 'pricing' }" class="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/50 px-6 py-3 font-bold text-white hover:bg-white/10">
            מחירים ומה כלול בכל מסלול
          </NuxtLink>
        </div>
      </div>
    </section>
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
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => seoOrigin.value ? `${seoOrigin.value}/features/hebrew-rtl-forms` : '/features/hebrew-rtl-forms')
const inquiryTemplate = 'client-inquiry-service-request-form-template'
const templatePreview = `/templates/${inquiryTemplate}`
const pageHeading = 'טפסים בעברית ו-RTL — מהעורך עד לתשובת הלקוח'
const lastUpdatedIso = '2026-09-05'

const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const primaryCta = computed(() => {
  const query = { template: inquiryTemplate }
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query }, label: 'פתיחת תבנית פניית לקוח' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query }, label: 'כניסה לפתיחת תבנית פניית לקוח' }
  }
  return { to: { name: 'register', query }, label: 'התחלה מתבנית פניית לקוח בחינם' }
})

const seoTitle = computed(() => `טפסים בעברית ו-RTL — בדיקת מסלול העבודה | ${appName.value}`)
const seoDescription = computed(() => `טפסים בעברית ו-RTL לעסק: מתחילים מתבנית פניית לקוח ובודקים עריכה, מילוי בנייד ופלט PDF עם תוכן עברי ואנגלי. מדריך בדיקה עם גבולות ברורים ומקורות להשוואה.`)

const sampleValues = [
  { label: 'שם העסק', value: 'סטודיו Atlas 2', dir: 'auto' },
  { label: 'כתובת אימייל בדויה', value: 'alpha@example.test', dir: 'ltr' },
  { label: 'סכום בתיאור הבקשה', value: '1,250.50 USD', dir: 'ltr' },
  { label: 'תוכן מעורב בתיאור', value: 'פרויקט Atlas 2 — גרסה 3.5 (בדיקה)?', dir: 'auto' },
]

const sectionNav = [
  { id: 'overview', label: 'מה בודקים' },
  { id: 'templates', label: 'התבנית וההדגמה' },
  { id: 'selftest', label: 'רשימת בדיקה' },
  { id: 'comparison', label: 'מקורות להשוואה' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const workflowSteps = [
  { title: 'בודקים את ההדגמה', description: 'קוראים את השאלות בתבנית ומנסים תוכן בדוי בעברית ובאנגלית. לא מכניסים מידע של לקוחות להדגמה.' },
  { title: 'יוצרים עותק לעסק', description: 'פותחים את התבנית בחשבון, בודקים את השדות וההגדרות ומתאימים את השאלות ואת הודעת הסיום. בחירת התבנית נשמרת בקישור ההרשמה או הכניסה.' },
  { title: 'מפרסמים קישור לבדיקה', description: 'פותחים את הקישור שפורסם בדפדפן נפרד, ולא מסתפקים בתצוגה של בעל הטופס. בודקים גם בטלפון שבו הלקוחות משתמשים.' },
  { title: 'משווים שתי הגשות ופלטים', description: 'ממלאים פנייה בדויה נוספת בחלון פרטי חדש. מוודאים שהרשומות נפרדות ובודקים את ה-PDF שהורד מכל הגשה לפני שימוש בעבודה אמיתית.' },
]

const workflowChecks = [
  {
    title: '1. עריכה ותצוגה מקדימה',
    action: 'שנו תווית לשילוב עברית ואנגלית, למשל שם הפרויקט / Project name, ופתחו את התצוגה המקדימה.',
    expected: 'התווית המעודכנת, אפשרויות הבחירה וסדר השדות תואמים למה ששמרתם. אין טקסט או תשובה ישנים שמוצגים בטעות.',
  },
  {
    title: '2. שדות חובה, בחירה וניווט בנייד',
    action: 'פתחו את הקישור שפורסם בנייד, השאירו שדה חובה ריק ונסו לשלוח. בדקו גם רדיו ותיבות סימון אם הוספתם אותם, ומעבר בין עמודים אם הטופס מחולק.',
    expected: 'השגיאה מובנת ומשויכת לשדה הנכון; אפשר לבחור ולתקן בלי חיתוך או גלילה אופקית. סדר המעבר במקלדת, מוקד הפעולה והכפתורים מתאימים לרצף השאלות.',
  },
  {
    title: '3. טקסט מעורב, מספרים ותאריך',
    action: 'הקלידו את הדוגמאות שבראש העמוד. בחרו תאריך התחלה ובדקו את היום והחודש. אם הוספתם טלפון, בדקו מספר מקומי וגם קידומת בינלאומית.',
    expected: 'אותיות, מקפים, סוגריים, נקודה וסימן שאלה נשארים במשמעות ובסדר הרצויים. סכום ומטבע לא מתחלפים, והשדה מקבל את הפורמט שהגדרתם.',
  },
  {
    title: '4. שתי פניות עצמאיות',
    action: 'שלחו פנייה בדויה אחת. פתחו חלון פרטי חדש ומלאו פנייה אחרת, עם שם עסק וכתובת אימייל שונים.',
    expected: 'אין פרטים או חתימה מהפנייה הראשונה במילוי השני. בעל הטופס רואה שתי רשומות נפרדות, וכל אחת מכילה רק את התשובות של אותו מילוי.',
  },
  {
    title: '5. ה-PDF שהורד, לא רק התצוגה בעורך',
    action: 'הורידו PDF מכל אחת משתי ההגשות ופתחו את הקבצים. בדקו גם תשובה ארוכה שממשיכה לשורה נוספת או לעמוד נוסף.',
    expected: 'העברית קריאה, הטקסט המעורב שומר על משמעותו, הסכומים והתאריכים תואמים להגשה, ואין חיתוך או תוכן של הפנייה השנייה. אם זה לא מתקיים, אין עדיין הוכחה שהפלט מתאים לעבודה שלכם.',
  },
  {
    title: '6. מייל ונגישות הם בדיקות נפרדות',
    action: 'אם הגדרתם הודעת אישור, בדקו מסירה לתיבת בדיקה שבשליטתכם ואת התצוגה ביישום הדואר הרלוונטי. בדקו גם ניווט מקלדת וקורא מסך לפי צורכי הקהל.',
    expected: 'הנמען הנכון מקבל את המידע הנכון באופן קריא. תצוגת HTML מקומית אינה הוכחת מסירה או בדיקת יישום דואר; זו אינה הצהרת עמידה של הטופס הסופי בתקן נגישות.',
  },
]

const alternatives = [
  {
    name: 'Fillout',
    observation: 'התיעוד כולל עברית ומציג מתג Right to left תחת הגדרות השפה, ולאחריו פרסום הטופס. בהליך המתועד אין צורך ב-CSS מותאם. זהו תיעוד של הגדרה, לא הוכחה לאיכות של כל פלט.',
    url: 'https://www.fillout.com/help/right-to-left-forms',
    linkLabel: 'הגדרת RTL בתיעוד הרשמי של Fillout',
    compare: { to: '/compare/fillout', label: 'השוואה מלאה: Formy מול Fillout' },
  },
  {
    name: 'Typeform',
    observation: 'התיעוד כולל עברית בטקסטי מערכת, עזרה והודעות שגיאה, ומציין תמיכה ב-RTL בעברית ובערבית. את תוכן השאלות והאפשרויות צריך לתרגם בנפרד. ממשק הבנייה עצמו זמין באנגלית ובספרדית לפי אותו מקור.',
    url: 'https://help.typeform.com/hc/en-us/articles/360050914231-Change-your-form-language',
    linkLabel: 'שפות טופס וממשק בתיעוד הרשמי של Typeform',
    compare: { to: '/compare/typeform', label: 'השוואה מלאה: Formy מול Typeform' },
  },
  {
    name: 'Jotform',
    observation: 'מדריך ה-RTL כולל עברית ומתאר הוספת CSS. הוא מסייג שהקוד מכסה רכיבים בסיסיים וחלק מהווידג׳טים, ומפנה לתמיכה עבור אחרים. אין בכך קביעה שכל מוצר או תבנית של Jotform דורשים אותה התאמה.',
    url: 'https://www.jotform.com/help/how-to-align-your-forms-to-a-right-to-left-direction/',
    linkLabel: 'מדריך ה-RTL הרשמי של Jotform',
    compare: { to: '/compare/jotform', label: 'השוואה מלאה: Formy מול Jotform' },
  },
  {
    name: 'Google Forms',
    observation: 'ל-Google Forms יש עמוד מוצר רשמי בעברית. אין כאן בסיס לטענה גורפת שהממשק או הטפסים שלו בנויים רק משמאל לימין. בדקו את הטופס שלכם ואת ההגדרות הזמינות לפני שמחליטים על מעבר.',
    url: 'https://workspace.google.com/intl/he/products/forms/',
    linkLabel: 'עמוד Google Forms הרשמי בעברית',
    compare: { to: '/compare/google-forms', label: 'השוואה מלאה: Formy מול Google Forms' },
  },
]

const faqItems = [
  { question: 'האם רק Formy תומכת בטפסים בעברית וב-RTL?', answer: 'לא. גם Fillout ו-Typeform מתעדים תמיכה בעברית וב-RTL, ול-Jotform יש מדריך התאמה. כדאי לבחור לפי העבודה של המפעיל, חוויית הממלאים והפלט הדרוש, ולא לפי עצם קיומה של עברית.' },
  { question: 'האם הדוגמה היא טופס דו-לשוני מלא?', answer: 'לא. נקודת ההתחלה היא תבנית פניית לקוח קיימת בעברית. אפשר להתאים תוויות ולהקליד תוכן מעורב, אבל זה אינו מצב מוצר מלא באנגלית או בערבית. הדוגמאות בעמוד אינן הגשות ואינן מוכיחות את איכות הפלט.' },
  { question: 'האם ה-PDF והמייל כבר נבדקו עבור כל שילוב של עברית ואנגלית?', answer: 'לא. העמוד אינו דוח בדיקה של כל הפלטים, הדפדפנים או יישומי הדואר. צריך לבדוק שתי הגשות עצמאיות ואת קובצי ה-PDF שהורדו מהן. אם משתמשים במייל, בודקים מסירה ותצוגה בנפרד.' },
  { question: 'מה אפשר לעשות בחינם?', answer: 'ב-Free טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה, ובנפרד כלולים 5 מסמכים חתומים בחודש קלנדרי. מגבלות אחרות, כגון שדות ואחסון, מפורטות במחירים. פנייה רגילה אינה צריכה חתימה או שדרוג רק משום שהיא בעברית.' },
  { question: 'האם עברית ו-RTL מבטיחים נגישות?', answer: 'לא. זו אינה הצהרת עמידה של הטופס הסופי בתקן. יש לבדוק את התוכן, הניגודיות, התוויות, הודעות השגיאה והניווט במקלדת ובקורא מסך בהתאם לקהל ולדרישות החלות על הארגון.' },
]

const relatedLinks = [
  { label: 'כל יכולות Formy', to: '/features' },
  { label: 'חתימה כחלק מטופס', to: '/features/digital-signature' },
  { label: 'יצירת טופס בעזרת AI', to: '/features/ai-form-builder' },
  { label: 'עבודה עם תבניות', to: '/features/form-templates' },
  { label: 'טפסים מרובי עמודים', to: '/features/multi-step-forms' },
  { label: 'נגישות: יכולות וגבולות', to: '/features/accessibility' },
  { label: 'אינטגרציות', to: '/integrations' },
  { label: 'כל התבניות', to: '/templates' },
  { label: 'מחירים ומגבלות מסלולים', to: '/pricing' },
  { label: 'מדריך Google Forms בעברית ו-RTL', to: '/blog/google-forms-rtl-guide' },
  { label: 'בחינת חלופה ל-Google Forms', to: '/solutions/google-forms-alternative' },
]

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'יכולות', url: '/features' },
    { name: 'טפסים בעברית ו-RTL', url: '/features/hebrew-rtl-forms' },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      '@id': `${canonicalUrl.value}#webpage`,
      url: canonicalUrl.value,
      name: seoTitle.value,
      headline: pageHeading,
      description: seoDescription.value,
      inLanguage: 'he-IL',
      datePublished: '2026-05-24',
      dateModified: lastUpdatedIso,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `${canonicalUrl.value}#faq`,
      inLanguage: 'he-IL',
      mainEntity: faqItems.map(item => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: { '@type': 'Answer', text: item.answer },
      })),
    },
  ]),
})
</script>
