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
          <p class="text-sm font-semibold text-brand-700">Formy · נבנתה בעברית מהיום הראשון</p>
          <h1 id="he-hero-heading" class="mt-4 text-3xl font-bold leading-tight text-ink-950 sm:text-5xl">
            {{ pageHeading }}
          </h1>
          <p class="mt-6 max-w-2xl text-lg leading-8 text-ink-700">
            Formy התחילה מהטפסים שלנו. כשתומר טיפל בעצמו בחוזים, בקליטת לקוחות ובאישורים חתומים, הכלים שניסינו נשברו על עברית מימין לשמאל, על מספרי תעודת זהות, על מספרי טלפון ישראליים, על תאריכים ועל שעון 24 השעות. קובצי ה-PDF יצאו עם עברית משובשת. אז בנינו כלי שבו כל אלה עובדים מההתחלה, בלי הגדרה מיוחדת.
          </p>
          <p class="mt-4 max-w-2xl text-base leading-8 text-ink-700">
            בעמוד הזה תמצאו מה בדיוק בנינו אחרת: איך הטופס בוחר כיוון, מה קורה כשממלאים 050 עם מקף, איך נכתב תאריך, ואיך עברית ואנגלית באותה תשובה יוצאות ב-PDF.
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
            עברית כלולה בכל מסלול. ב-Free טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה, ואם התהליך דורש חתימה, Free כולל 5 מסמכים חתומים בחודש קלנדרי.
          </p>
          <OwnerReviewNote class="mt-4 max-w-2xl text-sm leading-6 text-ink-600" />
          <PageUpdatedNote :date="lastUpdatedIso" class="mt-4 text-sm leading-6 text-ink-500" />
        </div>
        <aside id="bidi" class="rounded-lg border border-ink-200 bg-surface-sunken/50 p-6 lg:col-span-5" aria-labelledby="he-bidi-heading">
          <p class="text-sm font-semibold text-brand-700">ערכים לדוגמה, לא צילום מסך</p>
          <h2 id="he-bidi-heading" class="mt-3 text-2xl font-bold text-ink-950">תשובה אחת, שני כיווני כתיבה</h2>
          <dl class="mt-5 divide-y divide-ink-200">
            <div v-for="sample in sampleValues" :key="sample.label" class="py-3">
              <dt class="text-sm text-ink-600">{{ sample.label }}</dt>
              <dd class="mt-1 break-words text-base font-medium text-ink-900"><bdi :dir="sample.dir">{{ sample.value }}</bdi></dd>
            </div>
          </dl>
          <p class="mt-4 text-sm leading-7 text-ink-600">
            אלה ערכים שכדאי להקליד בטופס בדיקה. אימייל, טלפון, תאריך ושעה נשארים משמאל לימין גם בתוך שורה בעברית, והתיאור המעורב מקבל את הכיוון של המילה הראשונה בו.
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
        <h2 id="he-overview-heading" class="text-3xl font-bold text-ink-950">מה בנינו אחרת בשביל טפסים בעברית</h2>
        <p class="mt-4 text-base leading-8 text-ink-700">
          RTL הוא כיוון כתיבה מימין לשמאל, אבל טופס עברי אמיתי מלא באיים של כיוון הפוך: כתובת אימייל, מספר טלפון, שם מוצר באנגלית. לכן לא הפכנו את הכל לימין. כל רכיב מקבל את הכיוון שמתאים לתוכן שלו.
        </p>
        <div id="capabilities" class="mt-8 grid gap-x-10 gap-y-10 md:grid-cols-2">
          <div v-for="item in capabilityItems" :id="item.id" :key="item.title">
            <h3 class="text-xl font-bold text-ink-950">{{ item.title }}</h3>
            <p v-for="paragraph in item.paragraphs" :key="paragraph" class="mt-3 leading-7 text-ink-700">{{ paragraph }}</p>
          </div>
        </div>
        <p id="use-cases" class="mt-10 border-s-4 border-brand-300 ps-5 leading-8 text-ink-700">
          המשתמשים האמיתיים הראשונים של Formy היו חברות ביטוח, רופאים, עורכי דין ואנשים פרטיים. אצל כולם הטופס מגיע בסוף לתיק, למייל או ל-PDF שמישהו קורא, ולכן השקענו בפלט לא פחות מאשר בטופס עצמו.
        </p>
      </div>
    </section>

    <section id="templates" class="border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-templates-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-templates-heading" class="text-3xl font-bold text-ink-950">מתחילים מהתבנית של פניית לקוח</h2>
        <p class="mt-4 leading-8 text-ink-700">
          תבנית פניית הלקוח ובקשת השירות כתובה בעברית ומוכנה לתוכן מעורב. בעמוד התבנית אפשר לנסות את הטופס עם נתונים לדוגמה, וההדגמה שם לא שולחת ולא שומרת פנייה. כדי לקבל פניות אמיתיות יוצרים עותק בחשבון, מתאימים אותו ומפרסמים קישור.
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
        <h2 id="he-selftest-heading" class="text-3xl font-bold text-ink-950">חמש בדיקות לטופס בעברית לפני שמפרסמים</h2>
        <p class="mt-4 leading-8 text-ink-700">
          חמש בדיקות קצרות מראות אם טופס בעברית באמת עובד, ב-Formy או בכל כלי אחר. שמרו צילום של התוצאה, עם המכשיר, הדפדפן והתאריך.
        </p>
        <ol class="mt-8 divide-y divide-ink-200">
          <li v-for="check in workflowChecks" :key="check.title" class="py-6 first:pt-0">
            <h3 class="text-xl font-bold text-ink-950">{{ check.title }}</h3>
            <p class="mt-3 leading-7 text-ink-700"><strong>מה עושים:</strong> {{ check.action }}</p>
            <p class="mt-2 leading-7 text-ink-700"><strong>מה אמור לקרות:</strong> {{ check.expected }}</p>
          </li>
        </ol>
        <div id="rtl-details" class="mt-6 rounded-lg border border-ink-200 bg-white p-6">
          <h3 class="text-xl font-bold text-ink-950">מה Formy עוד לא עושה בשבילכם</h3>
          <ul class="mt-3 list-disc space-y-2 ps-5 leading-8 text-ink-700">
            <li>שדה מספר זהות לא חוסם שליחה של מספר שספרת הביקורת שלו לא מתאימה. הממלא רואה הערה מתחת לשדה, ויכול לתקן או להמשיך.</li>
            <li>עברית ו-RTL הם בסיס טוב לנגישות, אבל זו אינה הצהרת עמידה של הטופס הסופי בתקן. התוכן, הניגודיות והתוויות שאתם כותבים קובעים את התוצאה.</li>
            <li>מסירת מייל ואופן התצוגה שלו תלויים גם ביישום הדואר של הנמען, ולכן כדאי לשלוח מייל בדיקה לתיבה שלכם.</li>
          </ul>
          <p class="mt-4 leading-8 text-ink-700">
            פנייה רגילה לא צריכה חתימה. אם אתם צריכים אישור חתום, הלקוח עצמו חותם עליו, לא בעל העסק.
          </p>
          <NuxtLink to="/features/send-for-signature" class="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
            לתהליך נפרד של איסוף אישורי לקוחות
          </NuxtLink>
        </div>
      </div>
    </section>

    <section id="comparison" class="border-y border-ink-100 bg-surface-sunken/50 px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-comparison-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="he-comparison-heading" class="text-3xl font-bold text-ink-950">איך משווים לכלי אחר</h2>
        <p class="mt-4 leading-8 text-ink-700">
          הריצו את חמש הבדיקות על הכלי שאתם שוקלים, על טופס שפורסם ולא בתצוגה המקדימה. תיעוד מתאר הגדרה, לא תוצאה. ההבדלים מתגלים בדרך כלל בשני מקומות: במספר הטלפון שנשמר אחרי שהקלדתם 050 עם מקף, וב-PDF של תשובה שמערבבת עברית ואנגלית.
        </p>
        <ul class="mt-4 flex flex-wrap gap-x-6">
          <li v-for="link in comparisonLinks" :key="link.to">
            <NuxtLink :to="link.to" class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline underline-offset-4">
              {{ link.label }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section id="faq" class="px-5 py-14 sm:px-6 lg:px-10" aria-labelledby="he-faq-heading">
      <div class="mx-auto max-w-3xl">
        <h2 id="he-faq-heading" class="text-3xl font-bold text-ink-950">שאלות על טפסים בעברית ב-Formy</h2>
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
        <h2 id="he-final-heading" class="text-3xl font-bold text-white">פותחים את התבנית, ממלאים פנייה אחת, מורידים את ה-PDF.</h2>
        <p class="max-w-3xl leading-8 text-white/85">
          עברית אינה תוספת בתשלום. הסרת מיתוג (מ-Lite), עבודה בצוות (מ-Basic) ומכסות חתימה מפורטות בעמוד המחירים, ותצטרכו אותן רק אם התהליך שלכם דורש אותן.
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
const pageHeading = 'טפסים בעברית ו-RTL: מהעורך ועד ה-PDF'
const lastUpdatedIso = '2026-11-26'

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

const seoTitle = computed(() => `טפסים בעברית ו-RTL: מהעורך ועד ה-PDF, המייל והנייד | ${appName.value}`)
const seoDescription = computed(() => 'בנינו את Formy אחרי שכלים אחרים נשברו לנו על עברית: טופס מימין לשמאל, טלפון ישראלי, תאריך לפי יום וחודש, שעון 24 שעות ו-PDF שבו עברית ואנגלית נקראות נכון.')

const sampleValues = [
  { label: 'טלפון נייד, כמו שמקלידים אותו', value: '050-1234567', dir: 'ltr' },
  { label: 'אימייל', value: 'office@example.test', dir: 'ltr' },
  { label: 'תאריך ושעה', value: '06/08/2026 14:30', dir: 'ltr' },
  { label: 'תיאור מעורב', value: 'פגישה ב-Zoom על גרסה 3.5 (לפני ה-launch)?', dir: 'auto' },
]

const sectionNav = [
  { id: 'overview', label: 'מה בנינו אחרת' },
  { id: 'templates', label: 'התבנית וההדגמה' },
  { id: 'selftest', label: 'חמש בדיקות' },
  { id: 'comparison', label: 'השוואה לכלי אחר' },
  { id: 'faq', label: 'שאלות נפוצות' },
]

const capabilityItems = [
  {
    id: 'direction',
    title: 'הטופס בוחר כיוון לפי השפה שלו',
    paragraphs: [
      'העורך ולוח הבקרה של Formy בעברית, וטופס חדש מתחיל בעברית ומימין לשמאל. Formy קוראת את הטקסט של הטופס עצמו: כשרוב האותיות בשאלות ובכותרות לועזיות, הטופס מוצג משמאל לימין, וכשרובן עבריות, מימין לשמאל. ככה אותו חשבון מחזיק גם טופס באנגלית בלי להפוך אותו.',
    ],
  },
  {
    id: 'israeli',
    title: 'טלפון ישראלי, כמו שכותבים אותו',
    paragraphs: [
      'בטופס בעברית שדה הטלפון נפתח על ישראל, ‎+972. מי שממלא יכול להקליד 050-1234567: המקפים והרווחים יורדים, האפס שבהתחלה נשמט, והמספר נשמר בפורמט בינלאומי מלא, +972501234567, כך שאפשר להעביר אותו הלאה בלי לתקן ידנית.',
      'השרת בודק שהאורך אפשרי למדינה שנבחרה, ואם המספר קצר או ארוך מדי, הממלא רואה הודעה בעברית. אם אתם צריכים לשמור בדיוק את מה שהוקלד, אפשר להגדיר את השדה כקלט טקסט פשוט.',
    ],
  },
  {
    id: 'dates',
    title: 'תאריך לפי יום, חודש ושנה. שעון של 24 שעות',
    paragraphs: [
      'כל תאריך ב-Formy נכתב יום/חודש/שנה, 06/08/2026, בטופס, בטבלת התגובות וב-PDF. פעם היה בשדה התאריך גם סדר אמריקאי, חודש לפני יום, ובחלק מהמסכים הסדר נקבע לפי שפת הדפדפן. הסרנו את שניהם, כי ממלא עם מחשב באנגלית ראה 08/06 בזמן שבעל הטופס ראה 06/08 על אותה תשובה.',
      'שדה עם שעה מציג כברירת מחדל שעון של 24 שעות, 14:30. שעון של 12 שעות הוא בחירה של שדה מסוים. חותמות זמן ב-PDF מודפסות עם אזור הזמן, כי קובץ נקרא גם הרבה אחרי שנוצר.',
    ],
  },
  {
    id: 'id-number',
    title: 'מספר זהות מזוהה לפי ספרת הביקורת',
    paragraphs: [
      'Formy מזהה מספר זהות ישראלי לפי ספרת הביקורת שלו, ולא רק לפי תשע ספרות, כי גם מחיר יכול להיות באורך הזה. כשאתם מדביקים רשימה למילוי מרוכז (במסלול Lite ומעלה), או מבקשים מהעוזר קישור עם ערכים ממולאים, ערך כזה מקבל אזהרה לפני שהוא נשמר ברשימה או נכנס לקישור: מי שרואה את הקישור רואה גם את המספר.',
      'גם בטופס עצמו: בשדה טקסט ששמו מספר זהות, תעודת זהות או ת"ז, או שיש לו תבנית הקלט של מספר זהות, מי שממלא תשע ספרות שספרת הביקורת שלהן לא מתאימה רואה מתחת לשדה הערה שכדאי לבדוק שוב. ההערה לא חוסמת את השליחה.',
      'באותן רשימות Formy קוראת גם 050-1234567 כמספר ישראלי, 13,000 ₪ כמספר, ותאריך כמו 1/9/2026 כיום ראשון בספטמבר.',
    ],
  },
  {
    id: 'pdf',
    title: 'PDF שבו עברית ואנגלית נקראות נכון',
    paragraphs: [
      'את ה-PDF של תגובה אנחנו בונים כדף HTML מאותם נתונים שמהם הטופס מצויר, ומדפיסים אותו בדפדפן Chromium בשרת. כך את העברית מסדר מנוע של דפדפן, לפי אלגוריתם הכיוון של Unicode, ולא ספריית PDF.',
      'כל תשובה, וכל שורה בתשובה ארוכה, מקבלת כיוון לפי האות החזקה הראשונה שלה. תשובה באנגלית בתוך טופס עברי לא נגררת לימין, והסוגריים וסימני הפיסוק נשארים במקום. אימייל, קישור, טלפון ומספר מודפסים תמיד משמאל לימין.',
      'הגופנים מוטמעים בקובץ: Rubik לטקסט בעברית ובאנגלית, Heebo ו-Inter כגיבוי, והגופן שבחרתם לטופס, למשל David Libre, Frank Ruhl Libre או Assistant. כל קובץ גופן נבדק מול טביעת SHA-256 לפני שהוא נכנס ל-PDF. אם הקובץ לא תואם, ההפקה נכשלת במקום להדפיס בגופן חלופי.',
    ],
  },
  {
    id: 'email',
    title: 'מיילים ותצוגה בעברית',
    paragraphs: [
      'הודעות המייל של Formy נשלחות בעברית, מימין לשמאל ומיושרות לימין. בהודעה על תגובה חדשה, כל שם שדה וכל תשובה מקבלים כיוון לפי הטקסט שלהם, כך שתשובה באנגלית נשארת קריאה בתוך מייל בעברית. גם הודעות השגיאה שהממלא רואה בטופס כתובות בעברית.',
    ],
  },
]

const workflowSteps = [
  { title: 'צופים בהדגמה', description: 'קוראים את השאלות בתבנית ומקלידים ערכים לדוגמה בעברית ובאנגלית. מידע של לקוחות אמיתיים נכנס רק לטופס שפורסם.' },
  { title: 'יוצרים עותק לעסק', description: 'פותחים את התבנית בחשבון ומתאימים את השאלות ואת הודעת הסיום. בחירת התבנית נשמרת גם אם נרשמים או נכנסים באמצע.' },
  { title: 'מפרסמים ובודקים בטלפון', description: 'פותחים את הקישור שפורסם בדפדפן נפרד ובטלפון שבו הלקוחות משתמשים, ולא רק בתצוגה של בעל הטופס.' },
  { title: 'שולחים שתי פניות ומורידים PDF', description: 'ממלאים שתי פניות לדוגמה, השנייה בחלון פרטי, ומורידים PDF מכל אחת לפני שמשתמשים בטופס בעבודה אמיתית.' },
]

const workflowChecks = [
  {
    title: '1. תווית בשתי שפות',
    action: 'שנו תווית לשילוב של עברית ואנגלית, למשל "שם הפרויקט / Project name", ופתחו את התצוגה המקדימה.',
    expected: 'התווית, האפשרויות וסדר השדות זהים למה ששמרתם, והחלק באנגלית קריא בתוך השורה העברית.',
  },
  {
    title: '2. שדה חובה בנייד',
    action: 'פתחו את הקישור שפורסם בטלפון, השאירו שדה חובה ריק ונסו לשלוח. אם יש בטופס כמה עמודים, עברו ביניהם.',
    expected: 'הודעת השגיאה בעברית ומופיעה ליד השדה הנכון. אפשר לתקן ולהמשיך בלי גלילה הצידה.',
  },
  {
    title: '3. טלפון, תאריך וטקסט מעורב',
    action: 'הקלידו את הערכים שבראש העמוד: 050-1234567, תאריך ושעה, והתיאור המעורב.',
    expected: 'הטלפון נשמר עם ‎+972, התאריך נקרא יום/חודש/שנה, השעה בשעון של 24 שעות, והסוגריים וסימן השאלה בתיאור נשארים במקום.',
  },
  {
    title: '4. שתי פניות נפרדות',
    action: 'שלחו פנייה אחת. בחלון פרטי חדש מלאו פנייה שנייה, עם שם עסק ואימייל אחרים.',
    expected: 'בטופס השני אין פרטים או חתימה מהפנייה הראשונה, ובתגובות מופיעות שתי רשומות, כל אחת עם התשובות שלה.',
  },
  {
    title: '5. ה-PDF שהורד',
    action: 'הורידו PDF מכל אחת משתי ההגשות ופתחו את הקבצים. כדאי שאחת התשובות תהיה ארוכה ותעבור לשורה או לעמוד נוסף.',
    expected: 'העברית קריאה, התשובה באנגלית נקראת משמאל לימין, והתאריכים והסכומים זהים להגשה.',
  },
]

const comparisonLinks = [
  { to: '/compare/jotform', label: 'Formy מול Jotform' },
  { to: '/compare/google-forms', label: 'Formy מול Google Forms' },
]

const faqItems = [
  { question: 'האם הממשק של Formy בעברית?', answer: 'כן. העורך, לוח הבקרה והודעות השגיאה שהממלאים רואים כתובים בעברית, וטופס חדש מתחיל בעברית ומימין לשמאל. טופס שכתבתם באנגלית מוצג משמאל לימין.' },
  { question: 'מה קורה כשממלאים מספר טלפון ישראלי עם אפס ומקף?', answer: 'בטופס בעברית שדה הטלפון נפתח על ישראל. מקפים ורווחים יורדים, האפס שבהתחלה נשמט, והמספר נשמר כ-‎+972 ואחריו המספר. אם המספר קצר או ארוך מדי למדינה שנבחרה, הממלא רואה הודעה בעברית.' },
  { question: 'באיזה פורמט מוצגים תאריכים ושעות?', answer: 'תאריך מוצג תמיד יום/חודש/שנה, בטופס, בתגובות וב-PDF. שעה מוצגת כברירת מחדל בשעון של 24 שעות, ואפשר לבחור שעון של 12 שעות בשדה מסוים.' },
  { question: 'איך נראית תשובה בעברית ובאנגלית ב-PDF?', answer: 'ה-PDF נבנה כדף HTML מנתוני הטופס ומודפס בדפדפן Chromium בשרת. כל תשובה, וכל שורה בתשובה ארוכה, מקבלת כיוון לפי האות הראשונה שלה, ואימייל, קישור, טלפון ומספר מודפסים משמאל לימין. הגופנים מוטמעים בקובץ.' },
  { question: 'האם Formy בודקת ספרת ביקורת של תעודת זהות?', answer: 'כשמדביקים רשימה למילוי מרוכז או יוצרים קישור עם ערכים ממולאים דרך העוזר, Formy מזהה מספר זהות לפי ספרת הביקורת ומזהירה לפני שהוא נשמר. בטופס עצמו, שדה מספר זהות מציג הערה מתחת לשדה כשתשע הספרות שהוזנו לא עוברות את בדיקת ספרת הביקורת, בלי לחסום את השליחה.' },
  { question: 'מה אפשר לעשות בחינם?', answer: 'ב-Free טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה, ובנפרד כלולים 5 מסמכים חתומים בחודש קלנדרי. מגבלות אחרות, כגון שדות ואחסון, מפורטות בעמוד המחירים. עברית ו-RTL כלולים בכל מסלול.' },
]

const relatedLinks = [
  { label: 'כל יכולות Formy', to: '/features' },
  { label: 'חתימה כחלק מטופס', to: '/features/digital-signature' },
  { label: 'יצירת טופס בעזרת AI', to: '/features/ai-form-builder' },
  { label: 'טפסים מרובי עמודים', to: '/features/multi-step-forms' },
  { label: 'נגישות: יכולות וגבולות', to: '/features/accessibility' },
  { label: 'אינטגרציות', to: '/integrations' },
  { label: 'כל התבניות', to: '/templates' },
  { label: 'מחירים ומגבלות מסלולים', to: '/pricing' },
  { label: 'מדריך Google Forms בעברית ו-RTL', to: '/blog/google-forms-rtl-guide' },
  { label: 'בחינת חלופה ל-Google Forms', to: '/compare/google-forms' },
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
