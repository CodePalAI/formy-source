<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-8 pt-6 sm:px-6 sm:py-14 lg:px-10 lg:py-20">
      <div class="mx-auto max-w-4xl text-center">
        <NuxtLink to="/" class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
          <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
          Formy
        </NuxtLink>
        <h1 class="mt-1 text-balance text-3xl font-bold leading-tight text-ink-950 sm:mt-4 sm:text-4xl lg:text-5xl">
          Formy מול הכלים המוכרים
        </h1>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-600 sm:mt-5 sm:text-lg sm:leading-8">
          בוחרים לפי העבודה שצריך להשלים: איסוף פניות, חתימה של הלקוח או טיפול ב-PDF קיים. בכל השוואה: מחירים ומכסות שנבדקו מול אתר הספק, עם תאריך הבדיקה — כולל מקרים שבהם עדיף להישאר בכלי הקיים.
        </p>
        <OwnerReviewNote class="mx-auto mt-3 max-w-2xl text-sm leading-6 text-ink-600" />
        <nav aria-label="קטגוריות השוואה" class="mt-6">
          <ul class="flex flex-wrap justify-center gap-2">
            <li v-for="group in groups" :key="group.id">
              <a
                :href="`#${group.id}`"
                class="inline-flex min-h-11 items-center rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-800 t-fast hover:bg-brand-100"
              >
                {{ group.label }}
              </a>
            </li>
          </ul>
        </nav>
      </div>
    </section>

    <section
      v-for="(group, groupIndex) in groups"
      :id="group.id"
      :key="group.id"
      :aria-labelledby="`${group.id}-heading`"
      class="scroll-mt-20 px-5 sm:px-6 lg:px-10"
      :class="groupIndex === 0 ? 'pb-12 pt-8 sm:pb-14 sm:pt-12 lg:pt-16' : 'py-12 sm:py-14'"
    >
      <div class="mx-auto max-w-7xl">
        <div class="max-w-2xl">
          <h2 :id="`${group.id}-heading`" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            {{ group.title }}
          </h2>
          <p class="mt-2 text-base leading-7 text-ink-600">{{ group.description }}</p>
        </div>
        <ul class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          <li v-for="entry in group.pages" :key="entry.slug" class="flex">
            <NuxtLink
              :to="`/compare/${entry.slug}`"
              class="group flex w-full flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-200 hover:shadow-pop motion-safe:hover:-translate-y-0.5 sm:p-6"
            >
              <h3 class="text-lg font-bold text-ink-950">{{ hubCardTitle(entry) }}</h3>
              <p class="mt-2 grow text-sm leading-7 text-ink-600">{{ entry.subtitle }}</p>
              <p v-if="entry.verifiedOnIso" class="mt-3 text-xs leading-5 text-ink-500">
                נתוני {{ entry.competitor }} נבדקו ב-<time :datetime="entry.verifiedOnIso">{{ entry.verifiedOn }}</time><template v-if="entry.rereadOnIso">, וחלקם נקראו שוב ב-<time :datetime="entry.rereadOnIso">{{ entry.rereadOn }}</time></template><template v-if="entry.hostVerdict === 2">; מאז לא קראנו אותם שוב</template>.
              </p>
              <span class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                לפרטי ההשוואה
                <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast motion-safe:group-hover:-translate-x-1" aria-hidden="true" />
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <!-- FAQ — single source of truth feeds both this section and FAQPage JSON-LD -->
    <section
      class="border-t border-ink-100 bg-surface-sunken/40 px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
      aria-labelledby="compare-faq-heading"
    >
      <div class="mx-auto max-w-3xl">
        <div class="text-center">
          <p class="text-sm font-semibold text-brand-700">שאלות נפוצות</p>
          <h2 id="compare-faq-heading" class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl">
            שאלות נפוצות על בחירת כלי טפסים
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
            <ul v-if="item.links?.length" class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              <li v-for="link in item.links" :key="link.to">
                <NuxtLink :to="link.to" class="font-medium text-brand-700 underline underline-offset-4 hover:text-brand-800">
                  {{ link.label }}
                </NuxtLink>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </section>
    <section class="px-5 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-18 lg:px-10 lg:pb-28 lg:pt-24">
      <div class="mx-auto max-w-5xl rounded-lg border border-ink-100 bg-white px-6 py-10 text-center shadow-sm sm:px-10">
        <h2 class="text-2xl font-bold tracking-tight text-ink-950 sm:text-3xl">
          בדקו תהליך קטן לפני שעוברים
        </h2>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-8 text-ink-600">
          התחילו עם פרטים בדויים בטופס קצר בעברית ובאנגלית. אם העבודה דורשת חתימה, נסו שני נמעני בדיקה נפרדים מתוך יתרת המסלול החינמי ובדקו כל הגשה וה-PDF שלה. חתימת בעל החשבון אינה אישור של הלקוח, וקובץ שנוצר אינו תחליף להשלמת הנמען. אם אין צורך בחתימה, השאירו את הטופס ללא חתימה.
        </p>
        <NuxtLink to="/features/send-for-signature" class="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
          לדוגמת אישור ביצוע עבודה ושני מילויים נפרדים
        </NuxtLink>
        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <NuxtLink
            :to="primaryCta.to"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ primaryCta.label }}
          </NuxtLink>
          <NuxtLink
            to="/pricing"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 t-fast hover:border-brand-200 hover:bg-brand-50/70"
          >
            השוואת מסלולים ומחירים
          </NuxtLink>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { getComparisonPagesByCategory } from '~/data/seo/comparison-pages'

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

// The hub used to end on the FAQ, so a reader who compared every rival had
// nowhere to convert. `ref` keeps hub signups separable in analytics.
const primaryCta = computed(() => {
  if (shouldGoDashboard.value) {
    return { to: { name: 'forms-create', query: { ref: 'compare_hub' } }, label: 'יצירת טופס' }
  }
  if (isSelfHosted.value) {
    return { to: { name: 'login', query: { ref: 'compare_hub' } }, label: 'כניסה ליצירת טופס' }
  }
  return { to: { name: 'register', query: { ref: 'compare_hub' } }, label: 'התחלה בחינם' }
})

const groups = getComparisonPagesByCategory()
// A switching page compares nothing, so its card names the move instead.
const hubCardTitle = (entry) => (entry.kind === 'switch' ? entry.eyebrow : `Formy מול ${entry.competitor}`)

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/compare` : '/compare'))
const metaTitle = 'השוואת מערכות טפסים וחתימה דיגיטלית | Formy'
const metaDescription = 'השוואות בעברית בין Formy לטופסי, ל-easy2sign, ל-PowerDoc, ל-Google Forms, ל-Jotform ולמערכות נוספות: עובדות עם תאריך בדיקה, חתימה דיגיטלית ומתי להישאר.'

// Keep visible answers and FAQPage text aligned; this is not a rich-result promise.
const faqs = [
  {
    question: 'מתי כדאי להישאר בכלי הטפסים שכבר משתמשים בו?',
    answer: 'אם הטופס הקיים אוסף את המידע הדרוש, עובד היטב בעברית ובנייד ומתחבר לתהליך שלכם, אין צורך לעבור רק בגלל השפה. Google Forms מציע גם מקטעים, הסתעפות לפי תשובה וחיבור ל-Sheets. בדקו מעבר כשיש דרישה חסרה ומוגדרת, כמו חתימת לקוח כחלק מהטופס, מיתוג או תהליך צוותי — לא מתוך הנחה שכל כלי אחר חסר עברית או RTL.',
    links: [
      { label: 'יכולות Google Forms ומתי להישאר בו', to: '/compare/google-forms' },
      { label: 'איך בוחרים מערכת טפסים דיגיטליים לעסק: שש שאלות לכל ספק', to: '/solutions/digital-forms#solution-buyer-guide' },
    ],
  },
  {
    question: 'איך בודקים שהטופס וה-PDF מתאימים לעבודה בעברית?',
    answer: 'בודקים את הטופס שיפורסם, לא רק תמונת מסך: שם בעברית, תיאור באנגלית, כתובת דוא״ל ומספרים באותה הגשה. ב-Formy מגדירים RTL, משלימים מילוי בנייד ובמחשב ובודקים גם הודעות שגיאה ואת ה-PDF שהופק. תמיכה בעברית אינה מבטיחה שכל שילוב של שדות, תוכן ופריסה ייראה נכון בלי בדיקה.',
    links: [
      { label: 'עברית וכיווניות בטפסים', to: '/features/hebrew-rtl-forms' },
    ],
  },
  {
    question: 'מה ההבדל בין חתימה בטופס לחתימה על PDF קיים?',
    answer: 'ב-Formy יש שתי דרכים. בטופס אוספים פרטים וחתימה בשדה חתימה ומפיקים PDF חדש מההגשה. כשהמסמך כבר קיים, מעלים PDF שלא נחתם, עד 10MB ו-30 עמודים, ממקמים עליו שדות מהטופס ואוספים חתימה על הדפים המקוריים; קובץ מוצפן או PDF שכבר נושא חתימה דיגיטלית לא נתמכים. בדקו את סוג המסמך והתהליך הדרושים לכם. שדה חתימה או PDF אינם כשלעצמם אישור לזהות החותם או לתוקף משפטי.',
    links: [
      { label: 'איסוף חתימה ותיעוד ב-Formy', to: '/features/digital-signature' },
      { label: 'חתימה על PDF קיים ב-Formy', to: '/blog/how-to-sign-a-pdf' },
    ],
  },
  {
    question: 'מה אפשר להעביר מטופס קיים ל-Formy?',
    answer: 'הייבוא הנוכחי מקבל JSON של הגדרת הטופס מספק נתמך ומבצע מיפוי בסיסי של שאלות — לא קישור שיתוף או קובץ תגובות. ב-Google Forms נדרשת הגדרה מתאימה, למשל דרך API בהרשאה; אין כאן הבטחה לכפתור ייצוא JSON בממשק הרגיל. אין הבטחה לשימור העיצוב, הלוגיקה או האינטגרציות, וחלק מהפריטים אינם ממופים. בנייה ידנית או תבנית הן חלופות. בדקו תהליך קטן ושמרו את המקור לפני החלפת קישורים.',
    links: [
      { label: 'מגבלות הייבוא ורשימת בדיקה ל-Google Forms', to: '/compare/google-forms' },
      { label: 'מקור: הגדרת טופס והרשאות ב-Google Forms API', to: 'https://developers.google.com/workspace/forms/api/reference/rest/v1/forms/get' },
    ],
  },
  {
    question: 'איך משווים עלות בלי לשלם על מה שלא צריך?',
    answer: 'משווים את העבודה בפועל: תגובות, מסמכים לחתימה, צוות, אחסון ותקופת חיוב — לא רק מחיר חלקי מכסה. ב-Formy טפסים ותגובות ללא חתימה וללא המשך לתהליך חתימה אינם מוגבלים גם במסלול החינמי. מכסת החתימה בו היא 5 מסמכים בחודש קלנדרי; מסמך שממתין לחתימה יכול לצרוך יחידה עוד לפני השלמה. אין צורך בשדרוג רק כדי לקבל יותר תגובות ללא חתימה. העלאת קבצים, הסרת מיתוג ושליחה מרוכזת מתחילות במסלול לייט; שיתוף צוות במסלול בייסיק. מחירים, מסים ומכסות בודקים לפי ההצעה ותקופת החיוב של כל ספק.',
    links: [
      { label: 'מסלולי Formy והמכסות לפי תקופת החיוב', to: '/pricing' },
    ],
  },
  {
    question: 'מי מפרסם את ההשוואות ועל מה הן מבוססות?',
    answer: 'Formy מפרסמת את ההשוואות ויש לה עניין מסחרי בבחירה שלכם. כל עמוד השוואה מציג את התאריך שבו קראנו את המקורות הפומביים של הספק, וייתכן שמחירים ותנאים השתנו מאז. אלה מקורות פומביים, לא בדיקה עצמאית בחשבונות המתחרים, ומקור של ספק אינו אישור משפטי או הבטחת התאמה לעסק שלכם. את המקור על Google Forms API שמקושר כאן קראנו ב-17 באוקטובר 2026. אמתו את ההצעה העדכנית ואת התהליך לפני רכישה.',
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
      key: 'compare-index-collection-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': `${canonicalUrl.value}#collection`,
        url: canonicalUrl.value,
        name: metaTitle,
        description: metaDescription,
        inLanguage: 'he-IL',
        isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
        hasPart: groups.flatMap((group) => group.pages).map((entry) => ({
          '@type': 'WebPage',
          name: hubCardTitle(entry),
          url: seoOrigin.value ? `${seoOrigin.value}/compare/${entry.slug}` : `/compare/${entry.slug}`,
        })),
      })),
    },
    {
      type: 'application/ld+json',
      key: 'compare-index-breadcrumb-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        '@id': `${canonicalUrl.value}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: appName.value, item: seoOrigin.value ? `${seoOrigin.value}/` : '/' },
          { '@type': 'ListItem', position: 2, name: 'השוואות', item: canonicalUrl.value },
        ],
      })),
    },
    {
      type: 'application/ld+json',
      key: 'compare-index-faq-jsonld',
      innerHTML: computed(() => JSON.stringify({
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
      })),
    },
  ],
})
</script>
