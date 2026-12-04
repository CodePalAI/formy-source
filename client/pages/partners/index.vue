<template>
  <div
    dir="rtl"
    class="min-h-full bg-surface text-ink-800"
  >
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14 lg:px-10 lg:pb-20">
      <div class="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-12 lg:gap-14">
        <div class="min-w-0 lg:col-span-7">
          <h1 class="max-w-3xl text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
            תוכנית השותפים של Formy
          </h1>
          <p class="mt-5 max-w-2xl text-pretty text-base leading-8 text-ink-600 sm:text-lg">
            לאנשי מקצוע שמכינים ללקוחות שלהם טפסים, הצהרות ומסמכים לחתימה, או ממליצים להם על כלי שעושה את זה.
            מקבלים קישור אישי, וכל לקוח חדש שנרשם דרכו נרשם אצלנו כלקוח שהגיע מכם.
          </p>
          <p
            class="mt-6 flex max-w-2xl items-start gap-3 rounded-2xl border border-brand-100 bg-brand-50/70 px-4 py-3 text-sm leading-6 text-brand-900"
            data-testid="partners-terms-summary"
          >
            <LandingIcon
              name="receipt"
              class="mt-0.5 h-5 w-5 shrink-0 text-brand-700"
            />
            <span>
              <strong class="font-semibold">20% מכל תשלום, במשך 24 חודשים.</strong>
              על כל לקוח חדש שנרשם דרך הקישור שלכם מקבלים 20% מכל תשלום שלו ל-Formy, בלי מע״מ ובניכוי החזרים, במשך 24 חודשים מיום ההרשמה שלו.
              <NuxtLink
                :to="{ path: '/partners/terms' }"
                class="whitespace-nowrap font-semibold underline underline-offset-4 hover:text-brand-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                תנאי התוכנית המלאים
              </NuxtLink>
            </span>
          </p>
          <div class="mt-8 flex flex-wrap items-center gap-3">
            <a
              href="#partner-apply"
              class="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-gradient-strong px-6 py-3 text-base font-semibold text-white shadow-glow-brand t-fast hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
              data-testid="partners-apply-cta"
            >
              השאירו פרטים להצטרפות
              <LandingIcon
                name="chevron"
                class="h-4 w-4"
                stroke-width="2.2"
              />
            </a>
            <a
              href="#how"
              class="inline-flex min-h-12 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-base font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
            >
              איך זה עובד
            </a>
          </div>
          <ContentProvenanceNote class="mt-6 max-w-2xl text-sm leading-6 text-ink-600" :last-verified="partnersNoteCheckedAt" />
        </div>

        <figure class="min-w-0 lg:col-span-5">
          <div class="rounded-3xl border border-ink-100 bg-white p-5 shadow-pop sm:p-6">
            <p class="text-sm font-semibold text-ink-900">
              הקישור האישי שלכם, לדוגמה
            </p>
            <p
              dir="ltr"
              class="mt-3 flex items-center gap-2 overflow-hidden rounded-xl border border-ink-100 bg-surface-sunken px-3 py-2.5 text-start font-mono text-[0.8125rem] text-ink-800"
            >
              <LandingIcon
                name="link"
                class="h-4 w-4 shrink-0 text-brand-700"
              />
              <span class="truncate">formy.co.il/?ref=<span class="font-semibold text-brand-700">partner_example</span></span>
            </p>
            <ol class="pjourney mt-5 space-y-4">
              <li
                v-for="(step, index) in journey"
                :key="step.title"
                class="relative flex items-start gap-3"
              >
                <span
                  class="relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                  :class="index === journey.length - 1 ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-700'"
                >
                  <LandingIcon
                    :name="step.icon"
                    class="h-[18px] w-[18px]"
                    stroke-width="1.9"
                  />
                </span>
                <span class="pt-1">
                  <span class="block text-[0.9375rem] font-semibold text-ink-900">{{ step.title }}</span>
                  <span class="mt-0.5 block text-sm leading-6 text-ink-600">{{ step.body }}</span>
                </span>
              </li>
            </ol>
          </div>
          <figcaption class="mt-3 px-1 text-xs leading-5 text-ink-500">
            הקוד בקישור הוא דוגמה. כל שותף מקבל קוד משלו.
          </figcaption>
        </figure>
      </div>
    </section>

    <section
      aria-labelledby="partners-who"
      class="bg-white px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
    >
      <div class="mx-auto max-w-7xl">
        <h2
          id="partners-who"
          class="max-w-2xl text-balance text-2xl font-bold text-ink-950 sm:text-3xl"
        >
          למי התוכנית מתאימה
        </h2>
        <p class="mt-3 max-w-2xl text-pretty text-base leading-7 text-ink-600">
          למי שהלקוחות שלו ממלאים, שולחים או חותמים על משהו, ומי שהם שואלים איזה כלי כדאי להם.
        </p>
        <ul class="mt-8 grid grid-cols-1 gap-x-10 gap-y-7 md:grid-cols-2">
          <li
            v-for="audience in audiences"
            :key="audience.title"
            class="flex items-start gap-4"
          >
            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <LandingIcon
                :name="audience.icon"
                class="h-5 w-5"
                stroke-width="1.8"
              />
            </span>
            <span>
              <span class="block text-lg font-semibold text-ink-900">{{ audience.title }}</span>
              <span class="mt-1 block max-w-prose text-[0.9375rem] leading-7 text-ink-600">{{ audience.body }}</span>
            </span>
          </li>
        </ul>
      </div>
    </section>

    <section
      id="how"
      tabindex="-1"
      aria-labelledby="partners-how"
      class="scroll-mt-24 border-y border-ink-100 bg-surface-sunken/60 px-5 py-12 focus:outline-none sm:px-6 sm:py-16 lg:px-10"
    >
      <div class="mx-auto max-w-7xl">
        <h2
          id="partners-how"
          class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl"
        >
          איך זה עובד
        </h2>
        <ol class="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
          <li
            v-for="(step, index) in steps"
            :key="step.title"
          >
            <span
              class="flex h-10 w-10 items-center justify-center rounded-full border border-brand-200 bg-white text-base font-bold tabular-nums text-brand-700"
              aria-hidden="true"
            >{{ index + 1 }}</span>
            <h3 class="mt-4 text-lg font-semibold text-ink-900">
              {{ step.title }}
            </h3>
            <p class="mt-2 max-w-prose text-[0.9375rem] leading-7 text-ink-600">
              {{ step.body }}
            </p>
          </li>
        </ol>
      </div>
    </section>

    <section
      id="terms"
      tabindex="-1"
      aria-labelledby="partners-terms"
      class="scroll-mt-24 bg-white px-5 py-12 focus:outline-none sm:px-6 sm:py-16 lg:px-10"
      data-testid="partners-terms"
    >
      <div class="mx-auto max-w-7xl">
        <h2
          id="partners-terms"
          class="max-w-2xl text-balance text-2xl font-bold text-ink-950 sm:text-3xl"
        >
          התנאים בקצרה
        </h2>
        <p class="mt-3 max-w-2xl text-pretty text-base leading-7 text-ink-600">
          התנאים חלים על כל השותפים, בתוקף מ-{{ PARTNER_TERMS_EFFECTIVE_LABEL }}. הנוסח המלא נמצא
          <NuxtLink
            :to="{ path: '/partners/terms' }"
            class="rounded-md font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            בעמוד תנאי תוכנית השותפים</NuxtLink>.
        </p>
        <dl class="mt-8 grid grid-cols-1 gap-x-10 gap-y-7 md:grid-cols-2">
          <div
            v-for="term in terms"
            :key="term.title"
            class="flex items-start gap-4"
          >
            <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <LandingIcon
                :name="term.icon"
                class="h-5 w-5"
                stroke-width="1.8"
              />
            </span>
            <div>
              <dt class="text-lg font-semibold text-ink-900">
                {{ term.title }}
              </dt>
              <dd class="mt-1 max-w-prose text-[0.9375rem] leading-7 text-ink-600">
                {{ term.body }}
              </dd>
            </div>
          </div>
        </dl>
      </div>
    </section>

    <section
      aria-labelledby="partners-clients"
      class="border-t border-ink-100 bg-white px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
    >
      <div class="mx-auto grid max-w-7xl gap-8 lg:grid-cols-12 lg:gap-14">
        <div class="min-w-0 lg:col-span-5">
          <h2
            id="partners-clients"
            class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl"
          >
            מה הלקוחות שלכם מקבלים
          </h2>
          <p class="mt-3 text-pretty text-base leading-7 text-ink-600">
            הלקוח פותח חשבון משלו ומשלם על המסלול שלו ישירות ל-Formy.
            <template v-if="litePrice">
              מסלולים בתשלום מתחילים ב-{{ litePrice }} לחודש.
            </template>
          </p>
          <NuxtLink
            :to="{ path: '/pricing' }"
            class="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-md text-base font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            כל המסלולים והמחירים
          </NuxtLink>
        </div>
        <ul class="min-w-0 divide-y divide-ink-100 border-y border-ink-100 lg:col-span-7">
          <li
            v-for="item in clientValue"
            :key="item"
            class="flex items-start gap-3 py-4 text-[0.9375rem] leading-7 text-ink-800"
          >
            <span class="mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <LandingIcon
                name="check"
                class="h-3 w-3"
                stroke-width="2.6"
              />
            </span>
            {{ item }}
          </li>
        </ul>
      </div>
    </section>

    <section
      aria-labelledby="partners-faq"
      class="border-t border-ink-100 bg-surface px-5 py-12 sm:px-6 sm:py-16 lg:px-10"
    >
      <div class="mx-auto max-w-3xl">
        <h2
          id="partners-faq"
          class="text-balance text-2xl font-bold text-ink-950 sm:text-3xl"
        >
          שאלות שעולות בדרך כלל
        </h2>
        <div class="mt-6 divide-y divide-ink-100 border-y border-ink-100">
          <details
            v-for="item in faq"
            :key="item.q"
            class="group"
          >
            <summary class="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-semibold text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 [&::-webkit-details-marker]:hidden">
              {{ item.q }}
              <LandingIcon
                name="chevron"
                class="h-5 w-5 shrink-0 text-ink-500 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <p class="pb-5 text-[0.9375rem] leading-7 text-ink-600">
              {{ item.a }}
            </p>
          </details>
        </div>
        <p class="mt-6 text-[0.9375rem] leading-7 text-ink-600">
          כל הפרטים, כולל איך מחושבת העמלה ומה קורה כשלקוח מקבל החזר:
          <NuxtLink
            :to="{ path: '/partners/terms' }"
            class="rounded-md font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            תנאי תוכנית השותפים</NuxtLink>.
        </p>
      </div>
    </section>

    <div class="bg-surface px-5 pb-14 sm:px-6 sm:pb-20 lg:px-10">
      <PricingOrgBand
        v-if="!isSelfHosted"
        class="mx-auto max-w-7xl"
        anchor-id="partner-apply"
        source="partners_apply"
        heading="רוצים להצטרף?"
        intro="השאירו שם וטלפון ונחזור אליכם לשיחה קצרה: אילו לקוחות אתם מלווים, אילו טפסים הם צריכים, ואיך נכון לעבוד יחד."
        company-label="משרד או עסק (לא חובה)"
        subject="בקשה להצטרף לתוכנית השותפים"
        whatsapp-message="היי, אשמח לשמוע על תוכנית השותפים של Formy"
        :fixed-points="applyPoints"
        :brief-to="null"
      />
    </div>
  </div>
</template>

<script setup>
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { PARTNERS_NOTE_CHECKED_AT } from '~/data/seo/hub-note-dates.js'
import PricingOrgBand from '~/components/pricing/PricingOrgBand.vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { PARTNER_TERMS, PARTNER_TERMS_EFFECTIVE_LABEL } from '~/data/partners/terms.js'
import { ltr } from '~/lib/bidi.js'

definePageMeta({
  layout: 'default',
})

// The terms were published on 2026-10-18 (docs/growth/partner-program.md);
// the page and /partners/terms are indexed and in the sitemap since.
useOpnSeoMeta({
  title: 'תוכנית השותפים של Formy: עמלה של 20% ל-24 חודשים',
  titleTemplate: (titleChunk) => titleChunk,
  description: 'לרואי חשבון, סוכנויות ומטמיעים: קישור אישי, ו-20% מכל תשלום של לקוח שהפניתם, בלי מע״מ ובניכוי החזרים, במשך 24 חודשים. דוח חודשי והעברה בנקאית.',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'תוכנית השותפים', url: '/partners' },
  ],
})

const isSelfHosted = useFeatureFlagRef('self_hosted', false)
const { lite, currencySymbol } = usePlanMatrix()
const litePrice = computed(() => {
  const monthly = lite.value?.monthly
  return typeof monthly === 'number' && monthly > 0 ? `${currencySymbol.value}${monthly}` : null
})

const journey = [
  { icon: 'chat', title: 'אתם שולחים את הקישור', body: 'בוואטסאפ, במייל, בניוזלטר או מהאתר שלכם.' },
  { icon: 'people', title: 'הלקוח נרשם', body: 'באימייל או עם Google, גם אחרי שעבר על עמודים נוספים באתר.' },
  { icon: 'check', title: 'ההרשמה נרשמת על שמכם', body: 'ואנחנו יודעים שהלקוח הגיע דרככם.' },
]

const audiences = [
  {
    icon: 'briefcase',
    title: 'משרדי רואי חשבון והנהלת חשבונות',
    body: 'טופס קליטת לקוח, בקשת מסמכים (מ-Lite) ואישורים שהלקוח ממלא ושולח מהנייד, בלי לסרוק ובלי לשלוח קבצים במייל.',
  },
  {
    icon: 'megaphone',
    title: 'סוכנויות דיגיטל ובוני אתרים',
    body: 'טפסי לידים, הרשמה והזמנות שמשתלבים באתרים של הלקוחות, עם הגשות שמגיעות למקום אחד.',
  },
  {
    icon: 'webhook',
    title: 'מטמיעי אוטומציה ומערכות',
    body: 'טפסים שמעבירים כל הגשה ל-Google Sheets, ל-Make או ל-Webhook, כחלק מתהליך שאתם בונים ללקוח.',
  },
  {
    icon: 'people',
    title: 'יועצים ומלווים עסקיים',
    body: 'מי שהלקוחות שואלים אותו באיזה כלי להשתמש לטפסים ולחתימות, ורוצה שההמלצה תירשם.',
  },
]

const steps = [
  {
    title: 'משאירים פרטים',
    body: 'שם וטלפון בטופס בתחתית העמוד. נחזור אליכם לשיחה קצרה על הלקוחות שלכם ועל מה שהם צריכים.',
  },
  {
    title: 'מקבלים קישור אישי',
    body: 'קישור לאתר של Formy עם קוד שמזהה אתכם. שולחים אותו ללקוחות כמו כל קישור אחר.',
  },
  {
    title: 'כל הרשמה דרכו נרשמת על שמכם',
    body: 'גם אם הלקוח עובר קודם על המחירים או על התבניות, וגם אם הוא נרשם עם Google. ב-1 בכל חודש תקבלו דוח עם ההרשמות, התשלומים והעמלה.',
  },
]

const clientValue = [
  'בונים טופס מתבנית מוכנה, מאפס או מתיאור קצר בעזרת AI',
  'שדה חתימה בתוך הטופס, ושליחת מסמך לחתימה של כמה אנשים לפי הסדר',
  'הגשות ללא חתימה ללא הגבלה בכל מסלול, כולל Free',
  'קובץ PDF של כל הגשה, והתראה במייל על כל הגשה חדשה',
]

const faq = [
  {
    q: 'מה מקבלים כשותפים?',
    a: '20% מכל תשלום שלקוח שהפניתם משלם ל-Formy, בלי מע״מ ובניכוי החזרים, במשך 24 חודשים מיום ההרשמה שלו. על חשבון שלא משלם אין עמלה.',
  },
  {
    q: 'מתי ואיך מקבלים את הכסף?',
    a: 'ב-1 בכל חודש תקבלו דוח על החודש הקודם. כשהיתרה לתשלום מגיעה ל-200 ₪ לפחות, היא מועברת אליכם בהעברה בנקאית כנגד חשבונית מס שלכם. סכום קטן יותר עובר לחודש הבא.',
  },
  {
    q: 'הלקוח צריך לעשות משהו מיוחד?',
    a: 'לא. הוא פותח את הקישור ונרשם כרגיל. כדי שההרשמה תירשם על שמכם, היא צריכה לקרות באותה לשונית בדפדפן שבה נפתח הקישור. אם הלקוח סגר אותה וחזר מאוחר יותר, שלחו לו את הקישור שוב.',
  },
  {
    q: 'ומה עם לקוח שכבר יש לו חשבון ב-Formy?',
    a: 'הקישור נוגע רק להרשמות חדשות. חשבון קיים לא משויך מחדש.',
  },
  {
    q: 'מה צריך לשים לב כשממליצים על Formy?',
    a: `לגלות שיש לכם קשר מסחרי עם Formy, ולסמן קישורים באתרים ב-${ltr('rel="sponsored"')}. לא לפרסם מודעות ממומנות על החיפושים "Formy" או "פורמי", ולא להבטיח ללקוחות משהו שלא כתוב באתר formy.co.il. הרשמה שלכם עצמכם לא מזכה בעמלה.`,
  },
  {
    q: 'אפשר להפסיק את השותפות?',
    a: 'כן. כל צד יכול לסיים אותה בהודעה של 30 יום מראש, והעמלה שנצברה עד אז משולמת.',
  },
  {
    q: 'אני משתמש ב-Formy ורוצה להמליץ לחבר. זה בשבילי?',
    a: 'כן. השאירו פרטים, ונחזור אליכם גם עם קישור הפניה אישי.',
  },
]

const terms = PARTNER_TERMS

const applyPoints = [
  'קישור אישי שמזהה אתכם',
  'הרשמה דרכו נרשמת על שמכם, גם עם Google',
  '20% מהתשלומים של לקוחות שהפניתם, במשך 24 חודשים',
]

const partnersNoteCheckedAt = PARTNERS_NOTE_CHECKED_AT
</script>

<style scoped>
/* The connector between the example journey's steps: a hairline behind the
   icon wells, drawn on the reading side so it follows RTL. */
.pjourney > li:not(:last-child)::before {
  content: '';
  position: absolute;
  inset-inline-start: calc(1.125rem - 0.5px);
  top: 2.25rem;
  bottom: -1rem;
  width: 1px;
  background: var(--color-brand-100);
}
</style>
