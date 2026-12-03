<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-8 pt-6 sm:px-6 sm:py-14 lg:px-10 lg:py-20">
      <div class="mx-auto max-w-4xl text-center">
        <NuxtLink to="/" class="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-brand-700 hover:text-brand-800">
          <UIcon name="i-lucide-arrow-right" class="h-4 w-4" aria-hidden="true" />
          Formy
        </NuxtLink>
        <h1 class="mt-1 text-balance text-3xl font-bold leading-tight text-ink-950 sm:mt-4 sm:text-4xl lg:text-5xl">
          Formy מול כלי טפסים וחתימה אחרים: איך בוחרים ומתי להישאר
        </h1>
        <p class="mx-auto mt-4 max-w-2xl text-base leading-7 text-ink-600 sm:mt-5 sm:text-lg sm:leading-8">
          בוחרים לפי העבודה שצריך להשלים: איסוף פניות, חתימה של הלקוח או טיפול ב-PDF קיים. בכל השוואה: עובדות שקראנו באתר הספק, עם תאריך הקריאה, וגם המקרים שבהם עדיף להישאר בכלי הקיים.
        </p>
        <ContentProvenanceNote class="mx-auto mt-3 max-w-2xl text-sm leading-6 text-ink-600" :last-verified="null" />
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

    <section id="method" aria-labelledby="method-heading" class="scroll-mt-20 px-5 pt-10 sm:px-6 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-4xl rounded-lg border border-ink-100 bg-white p-6 shadow-sm sm:p-8">
        <h2 id="method-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">איך אנחנו משווים</h2>
        <p class="mt-4 text-base leading-8 text-ink-700">
          Formy היא אחד הצדדים בכל השוואה כאן, ויש לה עניין מסחרי בבחירה שלכם. לכן כל עמוד מראה על מה ההשוואה נשענת ומתי בדקנו.
        </p>
        <ul class="mt-4 space-y-3 text-base leading-8 text-ink-700">
          <li v-for="point in methodPoints" :key="point" class="flex gap-3">
            <span class="flex h-8 w-4 shrink-0 items-center justify-center" aria-hidden="true">
              <span class="h-1.5 w-1.5 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" />
            </span>
            <span>{{ point }}</span>
          </li>
        </ul>
        <p class="mt-4 text-sm leading-7 text-ink-600">
          ההשוואות נכתבות בסיוע כלי בינה מלאכותית, לפי
          <NuxtLink to="/editorial-policy" class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700">מדיניות התוכן שלנו</NuxtLink>, ובכל השוואה מצוין מי אחראי לה.
          מצאתם טעות?
          <NuxtLink to="/editorial-policy#corrections" class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700">כך מדווחים עליה</NuxtLink>.
          רוצים לבדוק בעצמכם?
          <a href="#how-to-choose" class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800">עשר שאלות לבדיקת כל כלי</a>.
        </p>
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
            <article class="flex w-full flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm t-fast hover:border-brand-200 hover:shadow-pop sm:p-6">
              <h3 class="text-lg font-bold text-ink-950">{{ hubCardTitle(entry) }}</h3>
              <p class="mt-2 grow text-sm leading-7 text-ink-600">{{ entry.subtitle }}</p>
              <p v-if="entry.verifiedOnIso" class="mt-3 text-xs leading-5 text-ink-500">
                נתוני {{ entry.competitor }} נבדקו ב-<time :datetime="entry.verifiedOnIso">{{ entry.verifiedOn }}</time><template v-if="entry.rereadOnIso">, וחלקם נקראו שוב ב-<time :datetime="entry.rereadOnIso">{{ entry.rereadOn }}</time></template><template v-if="entry.hostVerdict === 2">; מאז לא קראנו אותם שוב</template>.
              </p>
              <div class="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-semibold">
                <NuxtLink
                  :to="`/compare/${entry.slug}`"
                  class="group inline-flex items-center gap-1 text-brand-700 hover:text-brand-800"
                >
                  {{ hubCardLink(entry).label }}<span class="sr-only">{{ hubCardLink(entry).context }}</span>
                  <UIcon name="i-lucide-arrow-left" class="h-4 w-4 t-fast motion-safe:group-hover:-translate-x-1" aria-hidden="true" />
                </NuxtLink>
                <NuxtLink
                  v-if="entry.whenCompetitorWins"
                  :to="`/compare/${entry.slug}#when-to-stay`"
                  class="text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
                >
                  מתי להישאר עם {{ entry.competitor }}
                </NuxtLink>
              </div>
            </article>
          </li>
        </ul>
      </div>
    </section>

    <section id="how-to-choose" aria-labelledby="how-to-choose-heading" class="scroll-mt-20 px-5 py-12 sm:px-6 sm:py-14 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <h2 id="how-to-choose-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">איך בוחרים: עשר שאלות לכל כלי</h2>
        <p class="mt-3 text-base leading-8 text-ink-600">
          השאלות מתאימות לכל כלי, גם ל-Formy. בדקו אותן בכלי עצמו, בטופס קצר עם פרטים בדויים, ולא רק בעמוד השיווקי שלו.
        </p>
        <ol class="mt-5 space-y-3">
          <li v-for="(item, index) in choiceQuestions" :key="item.label" class="flex gap-3 text-base leading-8 text-ink-700">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-bold text-brand-700">{{ index + 1 }}</span>
            <span><strong class="font-semibold text-ink-900">{{ item.label }}:</strong> {{ item.question }}</span>
          </li>
        </ol>
        <h3 class="mt-8 text-xl font-bold text-ink-950">גיליון ניקוד</h3>
        <ol class="mt-3 list-decimal space-y-2 ps-6 text-base leading-8 text-ink-700">
          <li v-for="step in scoringSteps" :key="step">{{ step }}</li>
        </ol>
        <h3 class="mt-8 text-xl font-bold text-ink-950">מתי Formy לא מתאימה</h3>
        <ul class="mt-3 space-y-2 text-base leading-8 text-ink-700">
          <li v-for="line in formyMisfits" :key="line" class="flex gap-3">
            <span class="flex h-8 w-4 shrink-0 items-center justify-center" aria-hidden="true">
              <span class="h-1.5 w-1.5 rounded-full bg-ink-400 forced-colors:bg-[CanvasText]" />
            </span>
            <span>{{ line }}</span>
          </li>
        </ul>
        <p class="mt-6 text-base leading-8 text-ink-600">
          ובכל השוואה יש פרק על המקרים שבהם עדיף להישאר בכלי שכבר עובד. הקישור אליו מופיע בכרטיס של הכלי, למעלה.
        </p>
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
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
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
// The card's link and what a screen reader hears after it: the move a switching card's title names
// ("לפרטי המעבר מ-Typeform ל-Formy"), or the comparison ("לפרטי ההשוואה בין Formy ל-Jotform").
const hubCardLink = (entry) => (entry.kind === 'switch'
  ? { label: 'לפרטי המעבר', context: ` ${fromCompetitor(entry.competitor)} ל-Formy` }
  : { label: 'לפרטי ההשוואה', context: ` בין Formy ${toCompetitor(entry.competitor)}` })
// "ל" and "מ" join a Hebrew name directly and take a hyphen before a Latin one ("לטופסי", "ל-Jotform",
// "מטופסי", "מ-Typeform").
const toCompetitor = (name) => (/^[\u0590-\u05FF]/.test(name) ? `ל${name}` : `ל-${name}`)
const fromCompetitor = (name) => (/^[\u0590-\u05FF]/.test(name) ? `מ${name}` : `מ-${name}`)

// The method (helpful content verdict on /compare, fix 1) and the re-read rule it
// states, which docs/seo/content-freshness-cadence.md ("Comparison pages") sets.
const methodPoints = [
  'את הצד של Formy אנחנו בודקים מול המוצר, המסלולים והקוד שלה, ובכל עמוד מופיע התאריך שבו בדקנו.',
  'את הצד השני אנחנו קוראים בעמודים הציבוריים של הספק, כמו המחירון ומרכז העזרה. בכל עמוד השוואה מופיעים התאריך שבו קראנו אותם וקישורים אליהם.',
  'לא בדקנו את הכלים האחרים בחשבון משלנו: מה שכתוב עליהם מבוסס על העמודים הציבוריים של הספקים, לא על שימוש בהם.',
  'מחירים ומגבלות של כלים אחרים נשארים בעמוד לכל היותר 90 יום מהקריאה האחרונה: עד אז אנחנו קוראים אותם שוב, ואם לא הצלחנו, הם יורדים מהעמוד. כשאתר הספק מאפשר לנו לקרוא אותו שוב, אנחנו קוראים אותו גם לפני כל עדכון של ההשוואה עצמה; כשלא, העמוד אומר שמאז לא קראנו שוב.',
  'במדריכי המעבר אין עובדות על הכלי השני: הם עוסקים ב-Formy, ובחלקם גם בחוק, ואת מה שצריך לדעת על החשבון הקיים בודקים בחשבון שלכם.',
]

// Where Formy is the wrong choice, on Formy's own facts (api/config/plans.php and the
// signing posture switchLawLevels.formy states); no claim about another product.
const formyMisfits = [
  'כשהמסמך דורש חתימה אלקטרונית מאושרת: Formy אינה גורם מאשר ואינה מנפיקה חתימה מאושרת, וכדי לחתום על מסמך כזה צריך תעודה אלקטרונית מאושרת מגורם מאשר.',
  'כשצריך יותר מ-5 מסמכים חתומים בחודש בלי לשלם: זו המכסה של המסלול החינמי.',
  'כשהממלאים צריכים לצרף קבצים ואתם רוצים להישאר במסלול החינמי: העלאת קבצים מתחילה במסלול לייט.',
  'כשכמה אנשים צריכים לעבוד יחד על הטפסים בלי לשלם: שיתוף צוות מתחיל במסלול בייסיק.',
]

// The merged guide's ten selection criteria (verdict on /blog/digital-form-systems-comparison,
// fix 2), as questions to check in any tool; no claim about any product.
const choiceQuestions = [
  { label: 'עברית וכיוון', question: 'איך נראים הטופס, הודעות השגיאה, המיילים וה-PDF למי שממלא אותו, במחשב ובטלפון?' },
  { label: 'חתימה', question: 'האם החתימה נמצאת בתוך הטופס או בתהליך נפרד, מה נספר במכסה, וכמה חותמים אפשר לצרף?' },
  { label: 'PDF', question: 'איזה קובץ מתקבל מכל תגובה, ואיך הוא נראה כשיש בו עברית ומספרים?' },
  { label: 'טלפון', question: 'אפשר למלא ולחתום בטלפון בנוחות, בלי להתקין אפליקציה ובלי להירשם?' },
  { label: 'מחיר', question: 'כמה עולה העבודה שלכם בפועל, כולל תגובות, מסמכים חתומים, משתמשים ואחסון, ובאיזו תקופת חיוב?' },
  { label: 'תבניות', question: 'יש תבנית קרובה לטופס שאתם צריכים, ומה צריך לשנות בה?' },
  { label: 'לוגיקה ובדיקות', question: 'אפשר להציג שאלות לפי תשובות, לחייב שדות ולבדוק טלפון, מספר זהות ומייל?' },
  { label: 'חיבורים', question: 'לאן התשובות צריכות להגיע, למשל גיליון, CRM או Webhook, ובאיזה מסלול זה זמין?' },
  { label: 'פרטיות ואבטחה', question: 'איפה נשמרים הנתונים, מי רואה אותם, ואיך מוחקים אותם?' },
  { label: 'תמיכה ונגישות', question: 'יש תמיכה בעברית, והטופס עומד בדרישות הנגישות שחלות עליכם?' },
]

const scoringSteps = [
  'רשמו את עשר השאלות בעמודה אחת, ואת הכלים שאתם שוקלים בשורת הכותרת.',
  'סמנו 3 או 4 שאלות שהן חובה בשבילכם.',
  'תנו לכל תא ציון מ-1 עד 5 לפי בדיקה בכלי עצמו, לא לפי עמוד שיווקי.',
  'הכפילו פי 2 את הציונים של שאלות החובה, וסכמו כל עמודה.',
  'בחרו את הכלי עם הסכום הגבוה ביותר, בתנאי שאף שאלת חובה לא קיבלה בו ציון נמוך.',
]



const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/compare` : '/compare'))
const metaTitle = 'השוואת מערכות טפסים וחתימה דיגיטלית | Formy'
const metaDescription = 'השוואות בעברית בין Formy לטופסי, ל-easy2sign, ל-PowerDoc, ל-Google Forms, ל-Jotform ולמערכות נוספות: עובדות עם תאריך בדיקה, חתימה דיגיטלית ומתי להישאר.'

// Keep visible answers and FAQPage text aligned; this is not a rich-result promise.
const faqs = [
  {
    question: 'מתי כדאי להישאר בכלי הטפסים שכבר משתמשים בו?',
    answer: 'אם הטופס הקיים אוסף את המידע הדרוש, עובד היטב בעברית ובנייד ומתחבר לתהליך שלכם, אין צורך לעבור רק בגלל השפה. Google Forms מציע גם מקטעים, הסתעפות לפי תשובה וחיבור ל-Sheets. בדקו מעבר כשיש דרישה חסרה ומוגדרת, כמו חתימת לקוח כחלק מהטופס, מיתוג או תהליך צוותי, ולא מתוך הנחה שכל כלי אחר חסר עברית או RTL.',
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
    answer: 'הייבוא הנוכחי מקבל JSON של הגדרת הטופס מספק נתמך, ולא קישור שיתוף או קובץ תגובות, ומבצע מיפוי בסיסי של שאלות. ב-Google Forms נדרשת הגדרה מתאימה, למשל דרך API בהרשאה; אין כאן הבטחה לכפתור ייצוא JSON בממשק הרגיל. אין הבטחה לשימור העיצוב, הלוגיקה או האינטגרציות, וחלק מהפריטים אינם ממופים. בנייה ידנית או תבנית הן חלופות. בדקו תהליך קטן ושמרו את המקור לפני החלפת קישורים. את המקור על Google Forms API שמקושר כאן קראנו ב-21 בנובמבר 2026.',
    links: [
      { label: 'מגבלות הייבוא ורשימת בדיקה ל-Google Forms', to: '/compare/google-forms' },
      { label: 'מקור: הגדרת טופס והרשאות ב-Google Forms API', to: 'https://developers.google.com/workspace/forms/api/reference/rest/v1/forms/get' },
    ],
  },
  {
    question: 'איך משווים עלות בלי לשלם על מה שלא צריך?',
    answer: 'משווים את העבודה בפועל: תגובות, מסמכים לחתימה, צוות, אחסון ותקופת חיוב, ולא רק מחיר חלקי מכסה. ב-Formy טפסים ותגובות ללא חתימה וללא המשך לתהליך חתימה אינם מוגבלים גם במסלול החינמי. מכסת החתימה בו היא 5 מסמכים בחודש קלנדרי; מסמך שממתין לחתימה יכול לצרוך יחידה עוד לפני השלמה. אין צורך בשדרוג רק כדי לקבל יותר תגובות ללא חתימה. העלאת קבצים, הסרת מיתוג ושליחה מרוכזת מתחילות במסלול לייט; שיתוף צוות במסלול בייסיק. מחירים, מסים ומכסות בודקים לפי ההצעה ותקופת החיוב של כל ספק.',
    links: [
      { label: 'מסלולי Formy והמכסות לפי תקופת החיוב', to: '/pricing' },
    ],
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
