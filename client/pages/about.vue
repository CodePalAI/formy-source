<template>
  <div>
    <article class="mt-6 flex flex-col">
      <div class="w-full md:max-w-4xl md:mx-auto px-4 md:pt-16 pb-16">
        <header class="mb-8 max-w-3xl">
          <h1 class="text-balance sm:text-5xl">
            {{ pageHeading }}
          </h1>
          <p class="mt-6 text-pretty text-base leading-7 text-ink-700">
            {{ formyDescription }} כאן מרוכזות העובדות שאנשים ועוזרי AI שואלים
            עליהן: מי עומד מאחורי השירות, מחירים, מכסות, סוג החתימה, איפה נשמר המידע ואיך יוצרים קשר.
          </p>
          <p class="mt-3 text-sm text-ink-600">
            העמוד עודכן ב-<time :datetime="pageUpdatedIso">{{ pageUpdatedDisplay }}</time>.
            העובדות על השירות נבדקו לאחרונה ב-<time :datetime="reviewedAt">{{ reviewedAtLabel }}</time>,
            והמחירים והמכסות בעמוד נטענים מהגדרות המסלולים של השירות.
          </p>
        </header>

        <nav
          aria-labelledby="about-toc-title"
          class="mb-10 max-w-3xl rounded-xl border border-ink-100 bg-surface-sunken/60 p-5"
        >
          <h2 id="about-toc-title" class="mb-3 text-sm font-semibold text-ink-700">
            בעמוד הזה
          </h2>
          <ul class="grid gap-2 text-sm sm:grid-cols-2">
            <li v-for="item in tableOfContents" :key="item.id">
              <a
                :href="`#${item.id}`"
                class="inline-flex min-h-6 items-center gap-2 text-brand-600 hover:text-brand-800"
              >
                {{ item.label }}
                <UIcon name="i-lucide-chevron-left" class="h-4 w-4 shrink-0 ltr-only:rotate-180" aria-hidden="true" />
              </a>
            </li>
          </ul>
        </nav>

        <section id="summary" class="max-w-3xl scroll-mt-24" aria-labelledby="summary-title">
          <h2 id="summary-title" class="text-2xl font-semibold text-ink-900">Formy בקצרה</h2>
          <dl class="mt-4 divide-y divide-ink-100 border-y border-ink-100">
            <div
              v-for="fact in summaryFacts"
              :key="fact.term"
              class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6"
            >
              <dt class="font-semibold text-ink-900">{{ fact.term }}</dt>
              <dd class="text-pretty leading-7 text-ink-700">
                {{ fact.detail }}
                <NuxtLink v-if="fact.to" :to="fact.to" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">{{ fact.linkLabel }}</NuxtLink>
              </dd>
            </div>
          </dl>
        </section>

        <section id="team" class="mt-12 max-w-3xl scroll-mt-24 space-y-4" aria-labelledby="team-title">
          <h2 id="team-title" class="text-2xl font-semibold text-ink-900">מי אנחנו</h2>
          <p class="text-pretty leading-7 text-ink-700">
            את Formy הקימו תומר גל ואדוה בר, והיא נבנית היום בידי צוות קטן.
          </p>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="rounded-2xl border border-ink-100 bg-white p-5" data-testid="about-founder">
              <picture class="block">
                <source :srcset="publicAssetUrl(tomer.photo.webp)" type="image/webp">
                <img
                  :src="publicAssetUrl(tomer.photo.jpg)"
                  :alt="tomer.photo.alt"
                  :width="tomer.photo.size"
                  :height="tomer.photo.size"
                  class="h-20 w-20 rounded-full object-cover ring-1 ring-ink-100"
                  loading="lazy"
                  decoding="async"
                  data-testid="about-founder-photo"
                >
              </picture>
              <h3 class="mt-3 text-lg font-semibold text-ink-900">{{ tomer.name }}</h3>
              <p class="mt-2 text-pretty leading-7 text-ink-700">
                {{ tomer.summary }} הוא גם שותף מייסד של CodePal ושל Glim.
              </p>
              <p class="mt-3">
                <NuxtLink :to="tomer.path" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">עוד על תומר גל</NuxtLink>
              </p>
              <p class="mt-2">
                <a
                  :href="tomer.linkedin"
                  target="_blank"
                  rel="noopener"
                  class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
                  data-testid="about-founder-linkedin"
                >הפרופיל של תומר גל ב-LinkedIn<span class="sr-only"> (נפתח בחלון חדש)</span></a>
              </p>
            </div>
            <div :id="adva.anchor" class="scroll-mt-24 rounded-2xl border border-ink-100 bg-white p-5" data-testid="about-founder">
              <h3 class="text-lg font-semibold text-ink-900">{{ adva.name }}</h3>
              <p class="mt-2 text-pretty leading-7 text-ink-700">
                {{ adva.bio }}
              </p>
              <p class="mt-3">
                <a
                  :href="adva.linkedin"
                  target="_blank"
                  rel="noopener"
                  class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800"
                >הפרופיל של אדוה בר ב-LinkedIn<span class="sr-only"> (נפתח בחלון חדש)</span></a>
              </p>
            </div>
          </div>
        </section>

        <section id="story" class="mt-12 max-w-3xl scroll-mt-24 space-y-4" aria-labelledby="story-title">
          <h2 id="story-title" class="text-2xl font-semibold text-ink-900">איך Formy התחילה</h2>
          <figure class="rounded-2xl border border-ink-100 bg-white p-6" data-testid="about-story">
            <blockquote class="space-y-4 text-pretty leading-8 text-ink-800">
              <p>
                התחלתי לבנות את Formy באפריל 2026. כשניהלתי את CodePal ואת Glim, וגם כמפתח פרילנסר בזמני
                הפנוי, טיפלתי בעצמי בחוזים, בקליטת לקוחות ובאישורים חתומים. הלקוחות נאלצו להדפיס, לחתום, לסרוק
                ולשלוח בחזרה, ובכנות, לא הצלחתי לעמוד בקצב של כל סוגי הטפסים והחוזים. הכלים שניסיתי לא התאימו:
                הם נשברו על עברית מימין לשמאל, על מספרי תעודת זהות, על מספרי טלפון ישראליים, על תאריכים ועל שעון
                24 השעות, התמיכה שלהם בעברית הייתה חלשה, וקובצי ה-PDF יצאו עם עברית משובשת. אז בניתי את זה כמו
                שצריך. במקום להתחיל מאפס, התחלתי מכלי קוד פתוח לבניית טפסים, ובניתי עליו את Formy לעסקים בישראל.
              </p>
              <p>
                המשתמשים האמיתיים הראשונים היו חברות ביטוח, רופאים, עורכי דין ואנשים פרטיים. המשוב שלהם הוביל
                אותי לשפר את המערכת ולשלב AI לעומק ב-Formy. היום אפשר לבנות טופס עם AI: מעלים טיוטה כתובה,
                קובץ PDF או קובץ אחר, ו-Formy בונה ממנו את הטופס.
              </p>
              <p>
                ב-AppsFlyer תכננתי תשתיות למידע רגיש בהיקפים גדולים, והניסיון הזה מנחה את האופן שבו Formy
                מטפלת בחתימות ובמידע אישי.
              </p>
            </blockquote>
            <figcaption class="mt-4 text-sm leading-6 text-ink-600">
              תומר גל, שותף מייסד ו-CTO של Formy, בריאיון ב-<time :datetime="interviewIso">{{ interviewDisplay }}</time>.
              כלי AI עזרו לנסח את הטקסט מדבריו, והוא אישר אותו לפרסום.
            </figcaption>
          </figure>
          <dl class="divide-y divide-ink-100 border-y border-ink-100" data-testid="about-history">
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">התחלה</dt>
              <dd class="leading-7 text-ink-700">
                <time :datetime="foundingDate">{{ foundingDisplay }}</time>
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">הבסיס הטכני</dt>
              <dd class="text-pretty leading-7 text-ink-700">
                Formy נבנתה על בסיס כלי קוד פתוח לבניית טפסים, וחלקים מהתוכנה שמפעילה את השירות מופצים
                תחת רישיון קוד פתוח. הפרטים
                <NuxtLink to="/terms-conditions#ip-license" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">בסעיף 9 של תנאי השימוש</NuxtLink>,
                וזכויות היוצרים, הרישיון וקוד המקור
                <NuxtLink to="/open-source" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">בעמוד הרישיון והקוד הפתוח</NuxtLink>.
              </dd>
            </div>
            <div class="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt class="font-semibold text-ink-900">המשתמשים הראשונים</dt>
              <dd class="leading-7 text-ink-700">חברות ביטוח, רופאים, עורכי דין ואנשים פרטיים.</dd>
            </div>
          </dl>
        </section>

        <section id="plans" class="mt-12 scroll-mt-24" aria-labelledby="plans-title">
          <h2 id="plans-title" class="text-2xl font-semibold text-ink-900">מסלולים, מחירים ומכסות</h2>
          <p class="mt-3 max-w-3xl text-pretty leading-7 text-ink-700">
            המחירים בשקלים. משלמים לפי מסמכים חתומים: טפסים ותגובות שאינן דורשות חתימה אינם מוגבלים
            בשום מסלול.
          </p>
          <div
            class="facts-table-scroll mt-5 overflow-x-auto rounded-xl border border-ink-100 bg-white"
            role="region"
            aria-labelledby="plans-table-caption"
            tabindex="0"
          >
            <table class="w-full min-w-[40rem] border-collapse text-sm">
              <caption id="plans-table-caption" class="px-4 pt-4 pb-2 text-start font-semibold text-ink-900">
                השוואת המסלולים של Formy
              </caption>
              <thead>
                <tr class="border-b border-ink-100 bg-surface-muted">
                  <th scope="col" class="facts-sticky bg-surface-muted px-3 py-3 sm:px-4 text-start font-semibold text-ink-700">
                    מה כלול
                  </th>
                  <th
                    v-for="column in planTable.columns"
                    :key="column.key"
                    scope="col"
                    class="px-2.5 py-3 text-start font-semibold text-ink-900 sm:px-3"
                  >
                    {{ column.name }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in planTable.rows"
                  :key="row.key"
                  class="border-b border-ink-100 last:border-b-0"
                >
                  <th scope="row" class="facts-sticky bg-white px-3 py-3 sm:px-4 text-start align-top font-medium text-ink-900">
                    {{ row.label }}
                  </th>
                  <td
                    v-for="(value, index) in row.cells"
                    :key="planTable.columns[index].key"
                    class="px-2.5 py-3 align-top tabular-nums leading-6 text-ink-700 sm:px-3"
                  >
                    {{ value }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul class="mt-5 max-w-3xl list-disc space-y-2 ps-6 leading-7 text-ink-700">
            <li v-for="note in planNotes" :key="note">{{ note }}</li>
          </ul>
          <p class="mt-4 max-w-3xl text-sm text-ink-600">
            <NuxtLink to="/pricing" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              כל היכולות לפי מסלול בעמוד המחירים
            </NuxtLink>
            ·
            <NuxtLink to="/refund-policy" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              מדיניות החזר כספי
            </NuxtLink>
          </p>
        </section>

        <section id="signed-documents" class="mt-12 max-w-3xl scroll-mt-24 space-y-3" aria-labelledby="signed-documents-title">
          <h2 id="signed-documents-title" class="text-2xl font-semibold text-ink-900">מה נספר במכסה</h2>
          <p class="text-pretty leading-7 text-ink-700">{{ signedDocumentsAnswer }}</p>
          <p class="text-pretty leading-7 text-ink-700">{{ signingStepsAnswer }}</p>
        </section>

        <section id="signature" class="mt-12 max-w-3xl scroll-mt-24 space-y-3" aria-labelledby="signature-title">
          <h2 id="signature-title" class="text-2xl font-semibold text-ink-900">חתימה: מה Formy עושה ומה לא</h2>
          <ul class="list-disc space-y-2 ps-6 leading-7 text-ink-700">
            <li v-for="item in signatureFacts" :key="item">{{ item }}</li>
          </ul>
          <p class="text-sm text-ink-600">
            <NuxtLink to="/features/digital-signature#signature-evidence" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              מה תיעוד החתימה כולל
            </NuxtLink>
            ·
            <NuxtLink to="/blog/approved-vs-regular-digital-signature" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              ההבדל בין חתימה מאושרת לחתימה רגילה
            </NuxtLink>
          </p>
        </section>

        <section id="data" class="mt-12 max-w-3xl scroll-mt-24 space-y-3" aria-labelledby="data-title">
          <h2 id="data-title" class="text-2xl font-semibold text-ink-900">מידע, אחסון ואבטחה</h2>
          <ul class="list-disc space-y-2 ps-6 leading-7 text-ink-700">
            <li v-for="item in dataFacts" :key="item">{{ item }}</li>
          </ul>
          <p class="text-sm text-ink-600">
            <NuxtLink to="/privacy-policy" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              מדיניות הפרטיות
            </NuxtLink>
            ·
            <NuxtLink to="/security-policy" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              מדיניות האבטחה
            </NuxtLink>
          </p>
        </section>

        <section id="languages-accessibility" class="mt-12 max-w-3xl scroll-mt-24 space-y-3" aria-labelledby="languages-accessibility-title">
          <h2 id="languages-accessibility-title" class="text-2xl font-semibold text-ink-900">שפות ונגישות</h2>
          <ul class="list-disc space-y-2 ps-6 leading-7 text-ink-700">
            <li v-for="item in languageFacts" :key="item">{{ item }}</li>
          </ul>
          <p class="text-sm text-ink-600">
            <NuxtLink to="/accessibility-statement" class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800">
              הצהרת הנגישות
            </NuxtLink>
          </p>
        </section>

        <section id="company" class="mt-12 max-w-3xl scroll-mt-24 space-y-3" aria-labelledby="company-title">
          <h2 id="company-title" class="text-2xl font-semibold text-ink-900">החברה ויצירת קשר</h2>
          <p class="text-pretty leading-7 text-ink-700">
            Formy היא מוצר של <a :href="operatorUrl" rel="noopener" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">CodePal</a>,
            עוסק מורשה בישראל שמפעיל את השירות.
          </p>
          <p class="text-pretty leading-7 text-ink-700" data-testid="about-operator-disclosure">
            פרטי העוסק: {{ operatorDisclosure }}.
          </p>
          <p class="text-pretty leading-7 text-ink-700">
            <NuxtLink to="/authors/tomer-gal" rel="author" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">תומר גל</NuxtLink>,
            שותף מייסד ו-CTO של Formy, אחראי לעמודים שחתומים בשמו, וכלי AI עוזרים לו בטיוטות ובמחקר.
            עמודי התוכן שלנו שאינם חתומים בשם של אדם נכתבים בסיוע כלי AI, וכשבדקנו אותם מול המוצר, כתוב בהם מתי. איך התוכן נכתב ומתוקן
            מוסבר
            <NuxtLink to="/editorial-policy" class="text-brand-700 underline underline-offset-4 hover:text-brand-800">במדיניות התוכן</NuxtLink>.
          </p>
          <ul class="list-disc space-y-2 ps-6 leading-7 text-ink-700">
            <li>
              תמיכה:
              <a href="mailto:support@formy.co.il" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>support@formy.co.il</bdi></a>
            </li>
            <li>
              מכירות ושיתופי פעולה:
              <a href="mailto:sales@formy.co.il" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>sales@formy.co.il</bdi></a>
            </li>
            <li>
              טעות באתר:
              <a :href="`mailto:${tomer.email}`" class="text-brand-700 underline underline-offset-4 hover:text-brand-800"><bdi>{{ tomer.email }}</bdi></a>
            </li>
            <li v-if="whatsappUrl">
              <a
                :href="whatsappUrl"
                target="_blank"
                rel="noopener"
                class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
              >שיחה איתנו בוואטסאפ<span class="sr-only"> (נפתח בחלון חדש)</span></a>
            </li>
            <li>
              הפרופילים הרשמיים של Formy:
              <template v-for="(profile, index) in socialProfiles" :key="profile.key">
                <a
                  :href="profile.url"
                  target="_blank"
                  rel="noopener"
                  class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
                >{{ profile.label }}<span class="sr-only"> (נפתח בחלון חדש)</span></a><span v-if="index < socialProfiles.length - 1" aria-hidden="true"> · </span>
              </template>
            </li>
          </ul>
          <div class="flex flex-wrap gap-3 pt-3">
            <NuxtLink
              :to="{ name: 'register', query: { ref: 'about_facts' } }"
              class="inline-flex h-11 items-center justify-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white t-fast hover:bg-brand-700"
            >
              פתיחת חשבון
            </NuxtLink>
            <NuxtLink
              :to="{ name: 'templates' }"
              class="inline-flex h-11 items-center justify-center rounded-full border border-brand-200 bg-white px-5 text-sm font-medium text-brand-700 t-fast hover:border-brand-300 hover:bg-brand-50"
            >
              עיון בתבניות
            </NuxtLink>
          </div>
        </section>
      </div>
    </article>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { ADVA_BAR, TOMER_GAL } from '~/data/authors'
import { FORMY_DESCRIPTION_HE, FORMY_FOUNDING_DATE, FORMY_OPERATOR_DISCLOSURE_HE, FORMY_OPERATOR_URL } from '~/data/formy-entity.js'
import { SOCIAL_PROFILES } from '~/data/social-profiles.js'
import { checkoutTrialRule, pricingTrialPromise } from '~/lib/billing/checkout-trial'
import { formatBulletList } from '~/lib/billing/plan-marketing'
import {
  FORMY_FACTS_REVIEWED_AT,
  buildFactsPlanTable,
  buildFactsSoftwareApplication,
  entryPaidPrices,
} from '~/lib/seo/formy-facts.js'
import { whatsappContactUrl } from '~/lib/support/whatsapp.js'

const { t } = useI18n()
const runtimeConfig = useRuntimeConfig()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/about` : '/about'))
const appName = computed(() => runtimeConfig.public.appName || 'Formy')

// The entity's one-line description: the same sentence as the Organization
// and SoftwareApplication JSON-LD and the site footer (data/formy-entity.js).
const formyDescription = FORMY_DESCRIPTION_HE
const socialProfiles = SOCIAL_PROFILES
// The operator's own site, the one Meta verified CodePal with; the site
// footer links it too (data/formy-entity.js).
const operatorUrl = FORMY_OPERATOR_URL
const operatorDisclosure = FORMY_OPERATOR_DISCLOSURE_HE

const pageHeading = 'השירות בעובדות: מי עומד מאחוריו, מה הוא עושה וכמה הוא עולה'
// /about stays off the bare brand query, which the homepage owns
// (seo-definitional-answer-contract): no brand in the title, H1 or description.
const seoTitle = 'אודות: מי עומד מאחורי השירות, מחירים, מכסות ואבטחה'
const seoDescription = 'מי הקים את השירות ומי מפעיל אותו, איך הוא התחיל, ומה הוא עולה: מחירים, מכסות מסמכים חתומים, סוג החתימה, אחסון הנתונים ונגישות, עם תאריך בדיקה.'

// The day this page's words last changed. The facts below keep their own
// check date (FORMY_FACTS_REVIEWED_AT).
const pageUpdatedIso = '2026-12-02'
const pageUpdatedDisplay = '2 בדצמבר 2026'

// The founders and the story, as Tomer Gal supplied and approved them in an
// interview on 2026-11-04 (data/authors.js, docs/seo/entity-facts.md). The
// Organization markup names the same two people as its founders.
const tomer = TOMER_GAL
const publicAssetUrl = usePublicAssetUrl()
const adva = ADVA_BAR
const interviewIso = '2026-11-04'
const interviewDisplay = '4 בנובמבר 2026'
const foundingDate = FORMY_FOUNDING_DATE
const foundingDisplay = 'אפריל 2026'

const reviewedAt = FORMY_FACTS_REVIEWED_AT
const reviewedAtLabel = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Asia/Jerusalem',
}).format(new Date(`${FORMY_FACTS_REVIEWED_AT}T12:00:00Z`))

// Prices and quotas come from the same plan matrix the pricing page renders.
const { tiers, matrix, extraSeatPrice, formatPlanPrice } = usePlanMatrix()
const formatCount = (value) => Number(value).toLocaleString('en-US')
const tierName = (key) => t(`pricing.plans.tiers.${key}.name`)

const planTable = computed(() => buildFactsPlanTable({
  tiers: tiers.value,
  tierName,
  formatPrice: formatPlanPrice,
  formatCount,
}))

const entryPrices = computed(() => entryPaidPrices(tiers.value))
const priceSummary = computed(() => {
  const entry = entryPrices.value
  const paid = entry
    ? ` מסלולים בתשלום מ-${formatPlanPrice(entry.yearly)} לחודש בחיוב שנתי, או מ-${formatPlanPrice(entry.monthly)} בחיוב חודשי.`
    : ''
  return `יש מסלול חינמי ללא הגבלת זמן.${paid} התשלום נקבע לפי מספר המסמכים החתומים.`
})

const summaryFacts = computed(() => [
  {
    term: 'מה זה',
    detail: 'מערכת לבניית טפסים דיגיטליים בעברית. בונים טופס בעורך או מתיאור ב-AI, שולחים קישור, והטופס ממולא מהנייד או מהמחשב ויכול לכלול חתימה. אפשר גם לשלוח מסמך לחתימה של כמה משתתפים ולעקוב מי חתם.',
  },
  {
    term: 'למי זה מתאים',
    detail: 'עסקים, עצמאים, עמותות ומוסדות בישראל שאוספים פרטים, אישורים וחתימות מלקוחות, מעובדים ומהורים.',
  },
  { term: 'כמה זה עולה', detail: priceSummary.value },
  {
    term: 'סוג החתימה',
    detail: 'חתימה אלקטרונית עם תיעוד של תהליך החתימה. Formy אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת.',
  },
  { term: 'איפה פועלים היישום ומסד הנתונים', detail: 'בענן Amazon Web Services, באזור us-east-1 בארצות הברית. מיקומם אינו מעיד על מיקום עותקים שנשלחים לשירותים נוספים.' },
  { term: 'מי הקים את השירות', detail: 'תומר גל ואדוה בר, באפריל 2026.' },
  { term: 'מי מפעיל את השירות', detail: 'CodePal, עוסק מורשה בישראל.' },
  {
    term: 'סטודיו מסמכים',
    detail: 'נכון ל-16 באוקטובר 2026: פיילוט לארגונים, בתיאום מראש ובלי מחיר מפורסם. הסטודיו מנהל ספרייה של טפסים להדפסה, קובצי PDF וקובצי Word, ומבצע שינוי בכל הטפסים לפי בקשה בעברית, עם תצוגה מקדימה, ציון לכל קובץ וחזרה לכל גרסה.',
    to: '/features/document-studio',
    linkLabel: 'על סטודיו מסמכים',
  },
  {
    term: 'מה חדש',
    detail: 'השינויים במוצר שעלו לאוויר מאוגוסט 2026, כל אחד עם היום שבו עלה, מה הוא נותן ובאיזה מסלול הוא זמין היום.',
    to: '/changelog',
    linkLabel: 'יומן השינויים',
  },
])

const teamTierName = computed(() => {
  const tier = tiers.value.find((candidate) => candidate.features?.team_invites)
  return tier ? tierName(tier.key) : null
})

// The same standing rule the pricing FAQ states, from the same live matrix:
// the checkout trial when one is configured, else the no-card plan trial an
// account starts itself, else none.
const trialNote = computed(() => {
  const rule = checkoutTrialRule({ matrix: matrix.value })
  if (rule) {
    const plans = rule.families.length === 3
      ? t('pricing.promise.all_paid_plans')
      : t('pricing.promise.some_paid_plans', { plans: formatBulletList(rule.families.map(tierName)) })
    const cycle = rule.intervals.length === 1 ? t(`pricing.faq.items.trial.cycle_${rule.intervals[0]}`) : ''
    return t('pricing.faq.items.trial.checkout_answer', { days: rule.days, plans, cycle })
  }
  const plan = pricingTrialPromise({ matrix: { ...matrix.value, trial: null } })
  if (plan?.kind === 'plan') {
    const items = plan.withheld.map((key) => t(`dashboard.plan_trial.offer.withheld_items.${key}`))
    const except = items.length ? t('pricing.faq.items.trial.plan_answer_except', { items: formatBulletList(items) }) : ''
    return t('pricing.faq.items.trial.plan_answer', { days: plan.days, plan: tierName(plan.tier), except })
  }
  return t('pricing.faq.items.trial.none_answer')
})

const discountNote = computed(() => {
  const answer = t('pricing.faq.items.discount.answer')
  const first = answer.split(/(?<=\.)\s/)[0]
  return first || answer
})

const planNotes = computed(() => [
  t('pricing.vat_note'),
  'בחיוב שנתי משלמים מראש על שנה, ומכסת המסמכים החתומים של כל השנה זמינה מהיום הראשון. בחיוב חודשי המכסה מתחדשת בכל חודש.',
  teamTierName.value
    ? `הזמנת חברי צוות נפתחת במסלול ${teamTierName.value}. חבר נוסף מעבר לכלול: ${formatPlanPrice(extraSeatPrice.value.yearly)} לחודש בחיוב שנתי, או ${formatPlanPrice(extraSeatPrice.value.monthly)} בחיוב חודשי.`
    : null,
  trialNote.value,
  discountNote.value,
  'מסלול בתשלום אפשר לבטל בכל עת. הביטול נכנס לתוקף בסוף תקופת החיוב ששולמה, ובתוך 14 ימים מהחיוב הראשון אפשר לבקש החזר מלא.',
  'התשלום מעובד על ידי Paddle, שמשמשת כמשווקת (Merchant of Record). החשבונית היא של Paddle בשקלים, ואינה חשבונית מס ישראלית.',
].filter(Boolean))

const signedDocumentsAnswer = computed(() => t('pricing.faq.items.signed_docs.answer'))
const signingStepsAnswer = computed(() => t('pricing.signing_steps.answer'))

const signatureFacts = [
  'אפשר להוסיף שדה חתימה לכל טופס, ולשלוח מסמך לחתימה של משתתפים נוספים, אחד אחרי השני לפי הסדר שקבעתם, עם מעקב לפי נמען, תזכורות אוטומטיות ואפשרות לדחות עם נימוק.',
  'Formy אינה גורם מאשר ואינה מנפיקה תעודות. מי שהמסמך שלו דורש חתימה אלקטרונית מאושרת צריך גורם מאשר רשום.',
  'קוד האימות החד-פעמי נשלח כשהאפשרות מופעלת: במייל, או ב-SMS (ממסלול Lite) כשהשלב בסבב נשלח ב-SMS ולמספר יש הרשאה לקבל SMS. הוא מאמת גישה לתיבת הדואר או לטלפון, לא זהות אזרחית ולא הרשאה לחתום בשם אדם אחר או ארגון.',
  'לכל תהליך חתימה נשמרת שרשרת ראיות עם בדיקת עקביות ציבורית. היא בודקת את הרשומה השמורה, ואפשר להשוות אליה גם קובץ PDF לפי טביעת SHA-256 מול העותק שנשמר. היא אינה אימות של תעודה דיגיטלית ואינה הבטחה שאי אפשר לשנות מידע.',
  'תעודת השלמה נכללת בקובץ ה-PDF כברירת מחדל בטפסים חדשים, ואפשר לכבות אותה.',
  'הזמנות לחתימה ותזכורות נשלחות תמיד במייל. ממסלול Lite אפשר להוסיף לשלב בסבב גם SMS, למספר שיש לו הרשאה לקבל SMS, מתוך מכסת ההודעות החודשית. Formy לא שולחת הודעות וואטסאפ, אבל אפשר להעתיק את קישור החתימה ולשתף אותו בעצמכם.',
  'Formy אינה מבטיחה תוקף משפטי או קבלה של מסמך אצל רשות או גורם מסוים. את הדרישות של מסמך מסוים כדאי לבדוק עם גורם מוסמך.',
]

const dataFacts = [
  'יישום Formy ומסד הנתונים שלו פועלים בענן Amazon Web Services, באזור us-east-1 בארצות הברית. אין כרגע אפשרות לבחור עבורם אחסון בישראל או באיחוד האירופי. מידע שמועבר לשירותים נוספים מעובד לפי התצורה והמדיניות שלהם.',
  'התעבורה בין הדפדפן ל-Formy מוצפנת ב-TLS 1.2 ומעלה, הנתונים מוצפנים גם במאגרים, וגיבויים אוטומטיים מוצפנים נשמרים 7 ימים.',
  'בדיקות חדירה על ידי צד שלישי אינן מבוצעות כרגע.',
]

const languageFacts = [
  'ממשק הניהול של Formy בעברית. אפשר לבנות טופס בעברית, מימין לשמאל, או באנגלית, משמאל לימין, והמשיבים רואים אותו בשפה של הטופס.',
  'יעד הנגישות ההנדסי הוא WCAG 2.1 ברמה AA, לצד ת״י 5568. בדיקת עמידה מקיפה טרם הושלמה, והפרטים בהצהרת הנגישות.',
]

const whatsappUrl = whatsappContactUrl('היי, יש לי שאלה על Formy')

const tableOfContents = [
  { id: 'summary', label: 'Formy בקצרה' },
  { id: 'team', label: 'מי אנחנו' },
  { id: 'story', label: 'איך Formy התחילה' },
  { id: 'plans', label: 'מסלולים, מחירים ומכסות' },
  { id: 'signed-documents', label: 'מה נספר במכסה' },
  { id: 'signature', label: 'חתימה: מה Formy עושה ומה לא' },
  { id: 'data', label: 'מידע, אחסון ואבטחה' },
  { id: 'languages-accessibility', label: 'שפות ונגישות' },
  { id: 'company', label: 'החברה ויצירת קשר' },
]

useOpnSeoMeta({
  title: seoTitle,
  titleTemplate: (titleChunk) => titleChunk,
  description: seoDescription,
  breadcrumbs: [
    { name: 'אודות החברה', url: '/about' },
  ],
})

const softwareApplication = computed(() => (seoOrigin.value
  ? buildFactsSoftwareApplication({
    origin: seoOrigin.value,
    appName: appName.value,
    tiers: tiers.value,
    tierName,
  })
  : null))

useHead({
  script: [
    {
      type: 'application/ld+json',
      key: 'about-page-jsonld',
      innerHTML: computed(() => JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'AboutPage',
            '@id': `${canonicalUrl.value}#webpage`,
            url: canonicalUrl.value,
            name: seoTitle,
            description: seoDescription,
            inLanguage: 'he-IL',
            dateModified: pageUpdatedIso,
            // Bind the page to the canonical Organization + WebSite nodes emitted
            // site-wide from app.vue, instead of declaring a thinner duplicate.
            ...(seoOrigin.value
              ? {
                  about: { '@id': `${seoOrigin.value}/#organization` },
                  isPartOf: { '@id': `${seoOrigin.value}/#website` },
                  publisher: { '@id': `${seoOrigin.value}/#organization` },
                  mainEntity: { '@id': softwareApplication.value?.['@id'] },
                }
              : {}),
          },
          ...(softwareApplication.value ? [softwareApplication.value] : []),
        ],
      })),
    },
  ],
})

defineRouteRules({
  swr: 3600
})
</script>

<style scoped>
/* The first column names the row; it stays in view while a phone scrolls
 * the plan columns sideways. */
.facts-sticky {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  min-width: 8rem;
  box-shadow: inset -1px 0 0 var(--color-ink-100, #ededf2);
}

.facts-sticky:dir(rtl) {
  box-shadow: inset 1px 0 0 var(--color-ink-100, #ededf2);
}
</style>
