<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 py-12 sm:px-6 sm:py-16 lg:px-10 lg:py-20">
      <div class="mx-auto max-w-4xl text-center">
        <NuxtLink to="/" class="inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700">
          <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
          Formy
        </NuxtLink>
        <h1 class="mt-8 text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          פתרונות Formy לפי תחום ולפי משימה
        </h1>
        <p class="mx-auto mt-5 max-w-2xl text-base leading-8 text-ink-600 sm:text-lg">
          קליניקה, בית ספר, משרד רואי חשבון וצוות שטח לא צריכים את אותו טופס. כאן מרוכזים עמודי הפתרון של Formy — לפי הענף שאתם עובדים בו, ולפי המשימה שאתם מנסים לסגור.
        </p>
        <OwnerReviewNote class="mx-auto mt-3 max-w-2xl text-sm leading-6 text-ink-600" />
      </div>
    </section>

    <section
      v-for="group in groups"
      :key="group.id"
      class="px-5 py-14 sm:px-6 sm:py-18 lg:px-10 lg:py-20"
      :class="group.muted ? 'border-t border-ink-100 bg-surface-sunken/40' : ''"
      :aria-labelledby="`${group.id}-heading`"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <p class="text-sm font-semibold text-brand-700">{{ group.eyebrow }}</p>
          <h2 :id="`${group.id}-heading`" class="mt-3 text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
            {{ group.heading }}
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-600">{{ group.body }}</p>
        </div>

        <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <NuxtLink
            v-for="entry in group.entries"
            :key="entry.slug"
            :to="entry.to || `/solutions/${entry.slug}`"
            class="group flex flex-col rounded-lg border border-ink-100 bg-white p-6 shadow-sm t-fast hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop"
          >
            <p class="text-sm font-semibold text-brand-600">{{ entry.eyebrow }}</p>
            <h3 class="mt-2 text-lg font-bold tracking-tight text-ink-950">{{ entry.name }}</h3>
            <p class="mt-3 grow text-sm leading-7 text-ink-600">{{ entry.blurb }}</p>
            <span class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
              לעמוד הפתרון
              <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast group-hover:-translate-x-1" aria-hidden="true" />
            </span>
          </NuxtLink>
        </div>
      </div>
    </section>

    <!-- FAQ — single source of truth feeds both this section and FAQPage JSON-LD -->
    <section
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="solutions-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
          <h2 id="solutions-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות נפוצות על בחירת פתרון
          </h2>
        </div>
        <div class="mt-8 space-y-3">
          <details
            v-for="(item, index) in faqs"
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
    <section class="px-5 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-18 lg:px-10 lg:pb-28 lg:pt-24">
      <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          לא בטוחים איזה עמוד מתאים לכם? התחילו מטופס אחד
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
          המסלול החינמי מספיק כדי לבנות טופס אמיתי בעברית, לשלוח אותו לחתימה ולראות איך התהליך נראה אצלכם — בלי כרטיס אשראי.
        </p>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink
            to="/templates"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
          >
            עיון בתבניות מוכנות
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { solutionPages } from '~/data/seo/solution-pages'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })

// The hub previously ended on the FAQ, so a reader who got all the way down had
// nowhere to go. Mirrors the feature/solution pages' CTA, including the `ref`
// attribution so signups from the hub are distinguishable in analytics.
const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'solutions_hub' } }, label: 'יצירת טופס' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'solutions_hub' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'solutions_hub' } }, label: 'התחלה בחינם' }
})

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/solutions` : '/solutions'))
// Brand must sit at the END of a title: desktop truncates around 60 chars and a
// mid-title brand means the clip eats the descriptive keywords instead of the
// site name (see auditTitle/hasNonTerminalBrand in lib/seo/serp-appearance.js).
// The head term also leads now, so the query phrase survives the mobile clip.
const metaTitle = 'פתרונות טפסים לפי תחום ולפי משימה | Formy'
const metaDescription =
  'עמודי הפתרון של Formy: טפסים לקליניקות, בתי ספר, עמותות, רואי חשבון, נדל"ן, סוכנויות ושירותי שטח — לצד חתימה דיגיטלית, הרשמה לאירוע וסקרים.'

// Short, hub-specific blurbs. The solution pages' own subtitles are written for a visitor who
// already chose that page; on a hub the reader is still choosing, so each card states who the
// page is for rather than what the product does.
const BLURBS = {
  'forms-for-clinics': 'בחינת פניות מנהליות וגבולות השימוש במידע רפואי — תבנית אינה אישור להתאמה קלינית.',
  'forms-for-schools': 'הרשמה, אישורי הורים, הצהרת בריאות ואישור צילום, בלי לרדוף אחרי דפים בתיק.',
  'forms-for-nonprofits': 'תרומות, מתנדבים, חברי עמותה ובקשות מענק — כולל הסכמת הורים לפעילות.',
  'forms-for-accountants': 'פתיחת תיק לקוח, הסכם שכר טרחה וייפוי כוח, בסבב חתימות אחד.',
  'real-estate-forms': 'הזמנה בכתב, בלעדיות, שאלון בעל הנכס ופרוטוקול מסירה, למשרדי תיווך ולסוכני נדל״ן.',
  'agency-forms': 'הצעות מחיר, הסכמי התקשרות ובריפים ללקוחות — לסוכנויות ולפרילנסרים.',
  'field-service-forms': 'דוח ביקור, אישור ביצוע עבודה, בטיחות וקבלת ציוד — מהנייד, בשטח.',
  'hr-forms-and-recruitment': 'קליטת עובד, הסכם עבודה, אישורי מדיניות ופרטי עובד דיגיטליים.',
  'digital-forms': 'המעבר מטפסי Word ו-PDF סרוקים לטופס דיגיטלי אחד בעברית.',
  'online-form-builder': 'בניית טפסים עם לוגיקה מותנית, התראות וייצוא — בלי קוד.',
  'google-forms-alternative': 'למי שנתקע על RTL, עיצוב או חתימה ב-Google Forms.',
  'registration-form-builder': 'טופסי הרשמה לקורסים, חוגים ותוכניות, כולל אישור והמשך לתשלום חיצוני כשצריך.',
  'event-registration': 'הרשמה לאירוע, אישורי הגעה ורשימת משתתפים במקום אחד.',
  'customer-feedback-survey': 'משוב לקוחות אחרי שירות או רכישה, עם תוצאות שאפשר לנתח.',
  'online-survey-builder': 'סקרים בעברית עם שאלות מותנות ודוחות תוצאות.',
  'lead-generation-forms': 'טופסי לידים שמתחברים ל-CRM ולא מאבדים פניות.',
  'customer-service-forms': 'פניות שירות, תלונות ובקשות החזר בתהליך מסודר.',
}

const VERTICALS = [
  'forms-for-clinics',
  'forms-for-schools',
  'forms-for-nonprofits',
  'forms-for-accountants',
  'real-estate-forms',
  'agency-forms',
  'field-service-forms',
  'hr-forms-and-recruitment',
]

const bySlug = new Map(solutionPages.map((page) => [page.slug, page]))

const toEntry = (slug) => {
  const page = bySlug.get(slug)
  if (!page) return null
  return {
    slug,
    eyebrow: page.eyebrow,
    name: page.eyebrow,
    blurb: BLURBS[slug] || page.subtitle,
  }
}

const verticalEntries = computed(() => VERTICALS.map(toEntry).filter(Boolean))
// /solutions/digital-signature answers 301 to the signing feature page since
// 2026-11-05 (item 10 of the Owner's list), whose #use-cases took its recurring
// processes, so the signing card leads there.
const SIGNING_TASK = {
  slug: 'digital-signature',
  to: '/features/digital-signature#use-cases',
  eyebrow: 'איסוף חתימות מרחוק',
  name: 'איסוף חתימות מרחוק',
  blurb: 'טופס אחד לכל תהליך חתימה שחוזר, הגשה נפרדת לכל חותם ו-PDF מכל הגשה עם תיעוד החתימה.',
}

const taskEntries = computed(() => [
  SIGNING_TASK,
  ...solutionPages.filter((page) => !VERTICALS.includes(page.slug)).map((page) => toEntry(page.slug)).filter(Boolean),
])

const groups = computed(() => [
  {
    id: 'verticals',
    eyebrow: 'לפי ענף',
    heading: 'הפתרון לפי סוג העסק',
    body: 'כל ענף מחתים סט מסמכים אחר וחוזר על אותו סט שוב ושוב. העמודים האלה מתארים את הסט המלא, לא רק טופס בודד.',
    entries: verticalEntries.value,
    muted: false,
  },
  {
    id: 'tasks',
    eyebrow: 'לפי משימה',
    heading: 'הפתרון לפי מה שאתם צריכים לסגור',
    body: 'אם הענף פחות רלוונטי ומה שחשוב הוא המשימה עצמה — להחתים, לרשום, לאסוף לידים או למדוד שביעות רצון — התחילו כאן.',
    entries: taskEntries.value,
    muted: true,
  },
])

const faqs = [
  // Leads with the definitional, self-contained answer and bridges the Latin and
  // Hebrew brand forms (Formy / פורמי) the way the home and about pages do, so
  // answer engines quoting this hub carry one entity across both scripts.
  {
    question: 'מה זה Formy (פורמי)?',
    answer:
      'Formy (פורמי) היא פלטפורמה ישראלית ליצירת טפסים דיגיטליים בעברית מלאה ובתצוגת RTL. בונים בה טופס בעורך גרירה ללא קוד, שולחים אותו בקישור אחד, ומקבלים בחזרה תשובות מסודרות בדשבורד — כולל חתימה דיגיטלית על המסמך, קובץ PDF מסודר ואוטומציות להמשך התהליך.',
  },
  {
    question: 'מה ההבדל בין עמוד פתרון לפי ענף לבין עמוד לפי משימה?',
    answer: 'עמוד ענף מתאר את כל סט המסמכים שעסק מסוג מסוים מחתים — למשל קליניקה שמחתימה קבלת מטופל, הסכמה מדעת והצהרת בריאות. עמוד משימה מתמקד בפעולה אחת, למשל שליחת מסמך לחתימה או בניית טופס הרשמה. אם אתם יודעים באיזה ענף אתם, התחילו משם; אם אתם מחפשים יכולת ספציפית, התחילו מהמשימה.',
  },
  {
    question: 'העסק שלי לא מופיע ברשימה. Formy עדיין מתאים?',
    answer: 'ברוב המקרים כן. עמודי הענף נכתבו לענפים שבהם ראינו ביקוש חוזר, אבל המערכת עצמה אינה מוגבלת לענף. אם אתם אוספים פרטים, מסמכים או חתימות מלקוחות, מעובדים או מספקים, אפשר להתחיל מעמוד הפתרון הכללי לטפסים דיגיטליים או מתבנית קיימת ולהתאים אותה.',
  },
  {
    question: 'האם צריך פתרון נפרד לכל סוג טופס?',
    answer: 'לא. אותו חשבון Formy מריץ את כל הטפסים של העסק. החלוקה לעמודי פתרון נועדה לעזור לכם להבין מה רלוונטי אליכם ואילו תבניות להתחיל מהן, לא לחייב מוצרים שונים.',
  },
  {
    question: 'מה סוג החתימה שנשמר במסמכים?',
    answer: 'Formy מתעדת חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאובטחת או מאושרת. לצדה נשמרים מועד לפי שעון השרתים של Formy, כתובת IP ופרטי ההגשה. אם הופעל קוד חד-פעמי, הוא מתעד גישה למייל או לטלפון, לא את זהות האדם. אין הבטחה לתוקף משפטי או לקבלת המסמך; את סוג החתימה והתהליך הנדרשים בודקים מול הגוף המקבל ובעל מקצוע מתאים.',
  },
  {
    question: 'אפשר להתחיל בלי תשלום?',
    answer: 'כן. יש מסלול חינמי שמאפשר לבנות טופס, לשתף אותו ולקבל תגובות, כך שאפשר לבדוק את התהליך על מקרה אמיתי לפני שמחליטים. בעמוד התמחור מפורט מה כלול בכל מסלול ומהן מגבלות הטפסים והתגובות החתומות.',
  },
]

useOpnSeoMeta({
  title: metaTitle,
  description: metaDescription,
  ogTitle: metaTitle,
  ogDescription: metaDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
})

useHead({
  link: [{ rel: 'canonical', href: canonicalUrl, key: 'canonical' }],
  script: [
    {
      type: 'application/ld+json',
      key: 'solutions-index-collection-jsonld',
      innerHTML: computed(() =>
        JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          '@id': `${canonicalUrl.value}#collection`,
          url: canonicalUrl.value,
          name: metaTitle,
          description: metaDescription,
          inLanguage: 'he-IL',
          isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
          hasPart: solutionPages.map((page) => ({
            '@type': 'WebPage',
            name: page.eyebrow,
            url: seoOrigin.value ? `${seoOrigin.value}/solutions/${page.slug}` : `/solutions/${page.slug}`,
          })),
        })
      ),
    },
    {
      type: 'application/ld+json',
      key: 'solutions-index-breadcrumb-jsonld',
      innerHTML: computed(() =>
        JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          '@id': `${canonicalUrl.value}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: appName.value, item: seoOrigin.value ? `${seoOrigin.value}/` : '/' },
            { '@type': 'ListItem', position: 2, name: 'פתרונות', item: canonicalUrl.value },
          ],
        })
      ),
    },
    {
      type: 'application/ld+json',
      key: 'solutions-index-faq-jsonld',
      innerHTML: computed(() =>
        JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          '@id': `${canonicalUrl.value}#faq`,
          inLanguage: 'he-IL',
          isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
          mainEntity: faqs.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: { '@type': 'Answer', text: item.answer },
          })),
        })
      ),
    },
  ],
})
</script>
