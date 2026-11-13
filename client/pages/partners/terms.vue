<template>
  <div
    dir="rtl"
    class="bg-surface text-ink-800"
  >
    <article class="flex flex-col">
      <div class="mx-auto w-full px-5 pb-16 pt-10 sm:px-6 md:max-w-3xl md:pt-16">
        <nav
          aria-label="מיקום בעמוד"
          class="mb-6 text-sm text-ink-500"
        >
          <NuxtLink
            :to="{ path: '/partners' }"
            class="rounded-md font-medium text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            תוכנית השותפים
          </NuxtLink>
          <span aria-hidden="true"> › </span>
          <span aria-current="page">תנאי התוכנית</span>
        </nav>

        <header class="mb-8">
          <p class="text-sm font-semibold text-ink-500">
            Formy · תוכנית השותפים
          </p>
          <h1 class="mt-3 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-5xl">
            {{ pageHeading }}
          </h1>
          <p class="mt-3 text-sm text-ink-500">
            בתוקף מ-<time :datetime="PARTNER_TERMS_EFFECTIVE_DATE">{{ PARTNER_TERMS_EFFECTIVE_LABEL }}</time>
            · עודכן לאחרונה: <time :datetime="lastUpdatedIso">{{ lastUpdatedDisplay }}</time>
          </p>
          <p class="mt-6 text-base leading-8 text-ink-700">
            אלה התנאים של תוכנית השותפים של Formy, לאנשי מקצוע שממליצים ללקוחות שלהם על Formy
            ושולחים להם קישור אישי. על כל לקוח חדש שנרשם דרך הקישור מקבלים {{ PARTNER_COMMISSION_PERCENT }}% מכל תשלום שלו
            ל-Formy, בלי מע״מ ובניכוי החזרים, במשך {{ PARTNER_COMMISSION_MONTHS }} חודשים מיום ההרשמה. בהמשך העמוד מפורט איך
            לקוח משויך אליכם, איך מחושבת העמלה, מתי היא משולמת ומה מצופה מכם.
          </p>
        </header>

        <nav
          aria-labelledby="partner-terms-toc"
          class="mb-10 rounded-xl border border-ink-100 bg-surface-sunken/60 p-5"
        >
          <p
            id="partner-terms-toc"
            class="mb-3 text-sm font-semibold text-ink-700"
          >
            ניווט מהיר
          </p>
          <ol class="grid gap-2 text-sm sm:grid-cols-2">
            <li
              v-for="(item, index) in tableOfContents"
              :key="item.id"
            >
              <a
                :href="`#${item.id}`"
                class="inline-flex min-h-6 items-center gap-2 rounded-md text-brand-700 underline-offset-4 hover:text-brand-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <span class="tabular-nums text-ink-500">{{ index + 1 }}.</span>
                {{ item.label }}
              </a>
            </li>
          </ol>
        </nav>

        <div class="space-y-12 text-base leading-8 text-ink-700">
          <section
            id="summary"
            aria-labelledby="partner-terms-summary"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-summary"
              class="text-2xl font-semibold text-ink-900"
            >
              1. בקצרה
            </h2>
            <dl class="divide-y divide-ink-100 border-y border-ink-100">
              <div
                v-for="term in PARTNER_TERMS"
                :key="term.title"
                class="grid gap-1 py-4 sm:grid-cols-[9rem_1fr] sm:gap-6"
              >
                <dt class="font-semibold text-ink-900">
                  {{ term.title }}
                </dt>
                <dd>{{ term.body }}</dd>
              </div>
            </dl>
          </section>

          <section
            id="parties"
            aria-labelledby="partner-terms-parties"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-parties"
              class="text-2xl font-semibold text-ink-900"
            >
              2. מי הצדדים
            </h2>
            <p>
              {{ FORMY_DESCRIPTION_HE }} Formy מופעלת על ידי {{ FORMY_OPERATOR_NAME }}, עוסק מורשה בישראל. בעמוד הזה,
              "Formy" ו"אנחנו" הם {{ FORMY_OPERATOR_NAME }}, המפעילה של Formy.
            </p>
            <p>
              <strong class="font-semibold text-ink-900">שותף</strong> הוא מי שביקש להצטרף לתוכנית, אישרנו את הצטרפותו וקיבל
              מאיתנו קוד שותף אישי. <strong class="font-semibold text-ink-900">לקוח שהפניתם</strong> הוא חשבון Formy חדש
              שמשויך לקוד שלכם, כמו שמוסבר בסעיף 3.
            </p>
            <p>
              הלקוח פותח חשבון משלו ומשלם על המסלול שלו ישירות ל-Formy.
            </p>
          </section>

          <section
            id="attribution"
            aria-labelledby="partner-terms-attribution"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-attribution"
              class="text-2xl font-semibold text-ink-900"
            >
              3. הקישור האישי ושיוך לקוחות
            </h2>
            <p>
              כל שותף מקבל קוד, ואיתו קישור לאתר של Formy. אפשר לשלוח אותו בוואטסאפ, במייל, בניוזלטר או מהאתר שלכם,
              ולכוון אותו לכל עמוד באתר, למשל:
            </p>
            <p
              dir="ltr"
              class="overflow-x-auto rounded-lg border border-ink-100 bg-surface-sunken px-3 py-2 text-start font-mono text-sm text-ink-800"
            >
              https://formy.co.il/?ref=partner_example
            </p>
            <ul class="list-disc space-y-2 ps-6">
              <li>
                לקוח משויך אליכם כשההרשמה <strong class="font-semibold text-ink-900">הראשונה</strong> שלו ל-Formy נעשית דרך
                הקישור שלכם, באותה לשונית בדפדפן שבה נפתח הקישור. זה נכון גם אם עבר קודם על עמודים אחרים באתר, וגם
                אם נרשם עם Google.
              </li>
              <li>
                אם הלקוח סגר את הלשונית, עבר למכשיר אחר או פתח את ההרשמה בלשונית חדשה, ההרשמה לא תשויך אליכם. במקרה
                כזה שלחו לו את הקישור שוב, לפני שהוא נרשם.
              </li>
              <li>
                אם באותה לשונית נפתח אחר כך קישור של שותף אחר, ההרשמה משויכת לקישור האחרון שנפתח.
              </li>
              <li>
                חשבון שכבר קיים ב-Formy לא משויך מחדש, גם אם בעליו פותח את הקישור שלכם.
              </li>
              <li>
                שלחו את הקישור כמו שקיבלתם אותו. קישור שנוסף לו בסוף עוגן (החלק שמתחיל ב-#) לא משייך את ההרשמה.
              </li>
            </ul>
            <p>
              השיוך נקבע לפי מה שנרשם אצלנו ברגע ההרשמה, והוא הבסיס לדוח החודשי.
            </p>
          </section>

          <section
            id="commission"
            aria-labelledby="partner-terms-commission"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-commission"
              class="text-2xl font-semibold text-ink-900"
            >
              4. העמלה
            </h2>
            <p>
              על כל לקוח שהפניתם מקבלים <strong class="font-semibold text-ink-900">{{ PARTNER_COMMISSION_PERCENT }}% מכל תשלום שלו
                ל-Formy</strong>, בלי מע״מ ובניכוי החזרים, במשך {{ PARTNER_COMMISSION_MONTHS }} חודשים מיום ההרשמה שלו.
            </p>
            <ul class="list-disc space-y-2 ps-6">
              <li>
                תשלום הוא כל תשלום שהושלם בחשבון של הלקוח, על מסלול או על תוספת לחשבון, דרך ספק התשלומים של Formy
                (Paddle). העמלה מחושבת על הסכום בלי מע״מ.
              </li>
              <li>
                תשלום שבוצע אחרי {{ PARTNER_COMMISSION_MONTHS }} חודשים מיום ההרשמה של הלקוח לא מזכה בעמלה.
              </li>
              <li>
                על חשבון שלא משלם, למשל במסלול Free, אין עמלה, כי אין תשלום.
              </li>
              <li>
                כשתשלום מוחזר ללקוח, במלואו או בחלקו, כולל זיכוי או ביטול עסקה בכרטיס האשראי, העמלה עליו מקוזזת
                בדוח של החודש שבו ההחזר אושר. אם הקיזוז גדול מהעמלה של אותו חודש, ההפרש מקוזז מהעמלות הבאות.
              </li>
            </ul>
            <p class="rounded-xl border border-ink-100 bg-surface-sunken/60 p-4 text-[0.9375rem] leading-7">
              <strong class="font-semibold text-ink-900">דוגמה.</strong>
              לקוח שהפניתם משלם 118 ₪, מתוכם 18 ₪ מע״מ. העמלה שלכם על התשלום הזה היא 20 ₪ ({{ PARTNER_COMMISSION_PERCENT }}% מ-100 ₪).
              כך על כל תשלום שלו, עד שיעברו {{ PARTNER_COMMISSION_MONTHS }} חודשים מיום ההרשמה שלו.
            </p>
          </section>

          <section
            id="statement"
            aria-labelledby="partner-terms-statement"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-statement"
              class="text-2xl font-semibold text-ink-900"
            >
              5. דוח חודשי ותשלום
            </h2>
            <ul class="list-disc space-y-2 ps-6">
              <li>
                ב-1 בכל חודש נשלח לכם דוח על החודש הקודם: כמה לקוחות נרשמו דרככם, כמה מהם משלמים, כמה שילמו בחודש
                ועד סופו, מה העמלה של החודש ומה היתרה שלכם. החודש נקבע לפי שעון ישראל.
              </li>
              <li>
                כשהיתרה לתשלום מגיעה ל-{{ PARTNER_PAYOUT_THRESHOLD_ILS }} ₪ לפחות, אנחנו מעבירים אותה בהעברה בנקאית, כנגד
                חשבונית מס שתוציאו לנו.
              </li>
              <li>
                יתרה של פחות מ-{{ PARTNER_PAYOUT_THRESHOLD_ILS }} ₪ לא הולכת לאיבוד: היא עוברת לחודש הבא ומצטרפת לעמלה שלו.
              </li>
            </ul>
          </section>

          <section
            id="rules"
            aria-labelledby="partner-terms-rules"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-rules"
              class="text-2xl font-semibold text-ink-900"
            >
              6. כללים לשותפים
            </h2>
            <ul class="list-disc space-y-3 ps-6">
              <li>
                <strong class="font-semibold text-ink-900">גילוי נאות.</strong>
                כשאתם ממליצים על Formy, ספרו ללקוחות ולקוראים שיש לכם קשר מסחרי איתנו. למשל: "גילוי נאות: אנחנו
                משתתפים בתוכנית השותפים של Formy."
              </li>
              <li>
                <strong class="font-semibold text-ink-900">קישורים באתרים.</strong>
                קישור ל-Formy מאתר, מבלוג או מדף נחיתה מסמנים ב-<code
                  dir="ltr"
                  class="rounded bg-surface-sunken px-1 font-mono text-sm"
                >rel="sponsored"</code>, למשל:
                <span
                  dir="ltr"
                  class="mt-2 block overflow-x-auto rounded-lg border border-ink-100 bg-surface-sunken px-3 py-2 text-start font-mono text-sm text-ink-800"
                >&lt;a href="https://formy.co.il/?ref=partner_example" rel="sponsored"&gt;Formy&lt;/a&gt;</span>
              </li>
              <li>
                <strong class="font-semibold text-ink-900">בלי פרסום על השם שלנו.</strong>
                אין לפרסם מודעות ממומנות שמתמודדות על מילות החיפוש "Formy" או "פורמי", למשל ב-Google Ads.
              </li>
              <li>
                <strong class="font-semibold text-ink-900">בלי הפניה עצמית.</strong>
                הרשמה שלכם או של העסק שלכם דרך הקישור לא מזכה בעמלה.
              </li>
              <li>
                <strong class="font-semibold text-ink-900">בלי הבטחות מעבר לאתר.</strong>
                אל תבטיחו ללקוחות יכולות, מחירים, הנחות או תנאים שלא כתובים באתר
                <NuxtLink
                  :to="{ path: '/' }"
                  class="rounded-md font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  formy.co.il</NuxtLink>.
              </li>
            </ul>
          </section>

          <section
            id="ending"
            aria-labelledby="partner-terms-ending"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-ending"
              class="text-2xl font-semibold text-ink-900"
            >
              7. סיום השותפות
            </h2>
            <ul class="list-disc space-y-2 ps-6">
              <li>
                כל צד, אתם או אנחנו, יכול לסיים את השותפות בהודעה של {{ PARTNER_NOTICE_DAYS }} יום מראש.
              </li>
              <li>
                העמלה שנצברה עד מועד הסיום משולמת לכם, כולל יתרה שעוד לא הגיעה ל-{{ PARTNER_PAYOUT_THRESHOLD_ILS }} ₪.
                תשלומים שלקוחות משלמים אחרי מועד הסיום לא מזכים בעמלה.
              </li>
            </ul>
          </section>

          <section
            id="contact"
            aria-labelledby="partner-terms-contact"
            class="scroll-mt-24 space-y-3"
          >
            <h2
              id="partner-terms-contact"
              class="text-2xl font-semibold text-ink-900"
            >
              8. שאלות והצטרפות
            </h2>
            <p>
              שאלות על התוכנית, על הדוח או על תשלום:
              <a
                href="mailto:sales@formy.co.il"
                class="rounded-md font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              ><bdi>sales@formy.co.il</bdi></a>.
              רוצים להצטרף? השאירו פרטים
              <NuxtLink
                :to="{ path: '/partners', hash: '#partner-apply' }"
                class="rounded-md font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                בעמוד תוכנית השותפים</NuxtLink>.
            </p>
          </section>
        </div>
      </div>
    </article>
  </div>
</template>

<script setup>
import { FORMY_DESCRIPTION_HE, FORMY_OPERATOR_NAME } from '~/data/formy-entity.js'
import {
  PARTNER_COMMISSION_MONTHS,
  PARTNER_COMMISSION_PERCENT,
  PARTNER_NOTICE_DAYS,
  PARTNER_PAYOUT_THRESHOLD_ILS,
  PARTNER_TERMS,
  PARTNER_TERMS_EFFECTIVE_DATE,
  PARTNER_TERMS_EFFECTIVE_LABEL,
} from '~/data/partners/terms.js'

definePageMeta({
  layout: 'default',
})

const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/partners/terms` : '/partners/terms'))
const pageHeading = 'תנאי תוכנית השותפים של Formy'
const seoTitle = 'תנאי תוכנית השותפים של Formy'
const seoDescription = 'התנאים המלאים של תוכנית השותפים: 20% מכל תשלום של לקוח שהפניתם, בלי מע״מ ובניכוי החזרים, ל-24 חודשים. שיוך, דוח חודשי, תשלום מ-200 ₪, כללים וסיום.'

const lastUpdatedIso = PARTNER_TERMS_EFFECTIVE_DATE
const lastUpdatedDisplay = PARTNER_TERMS_EFFECTIVE_LABEL

const tableOfContents = [
  { id: 'summary', label: 'בקצרה' },
  { id: 'parties', label: 'מי הצדדים' },
  { id: 'attribution', label: 'הקישור האישי ושיוך לקוחות' },
  { id: 'commission', label: 'העמלה' },
  { id: 'statement', label: 'דוח חודשי ותשלום' },
  { id: 'rules', label: 'כללים לשותפים' },
  { id: 'ending', label: 'סיום השותפות' },
  { id: 'contact', label: 'שאלות והצטרפות' },
]

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'תוכנית השותפים', url: '/partners' },
    { name: 'תנאי התוכנית', url: '/partners/terms' },
  ],
})

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'partner-terms-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        '@id': `${canonicalUrl.value}#webpage`,
        url: canonicalUrl.value,
        name: `${seoTitle} | ${appName.value}`,
        description: seoDescription,
        inLanguage: 'he-IL',
        datePublished: PARTNER_TERMS_EFFECTIVE_DATE,
        dateModified: lastUpdatedIso,
        publisher: seoOrigin.value ? { '@id': `${seoOrigin.value}/#organization` } : undefined,
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
      })),
    },
  ],
})

defineRouteRules({
  swr: 3600,
})
</script>
