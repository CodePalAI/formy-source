<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">{{ breadcrumbLabel }}</li>
          </ol>
        </nav>

        <p class="mt-3 text-sm font-semibold text-brand-700">
          דוח נתונים של Formy
        </p>
        <h1 class="mt-2 text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          {{ heading }}
        </h1>
        <p class="mt-5 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg">
          {{ lead }}
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-600">
          <span class="inline-flex items-center gap-2" data-testid="report-byline">
            <picture class="flex shrink-0">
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
            <span>
              מאת
              <NuxtLink
                :to="author.path"
                rel="author"
                class="font-semibold text-ink-700 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ author.name }}</NuxtLink>, {{ author.role }}
            </span>
          </span>
          <span aria-hidden="true">•</span>
          <span>פורסם ב-<time :datetime="report.publishedAt">{{ publishedLabel }}</time></span>
          <span aria-hidden="true">•</span>
          <span>הנתונים נשלפו ב-<time :datetime="dataset.generated_at">{{ generatedLabel }}</time></span>
        </div>

        <dl class="mt-8 grid gap-4 sm:grid-cols-2" data-testid="report-key-figures">
          <div
            v-for="figure in keyFigures"
            :key="figure.label"
            class="rounded-2xl border border-ink-100 bg-white p-5"
          >
            <dt class="text-sm text-ink-600">
              {{ figure.label }}
            </dt>
            <dd class="mt-1 text-2xl font-bold tabular-nums text-ink-950">
              {{ figure.value }}
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <article class="px-5 py-10 sm:px-6 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <nav aria-label="בעמוד הזה" class="rounded-2xl border border-ink-100 bg-surface-sunken/60 p-5">
          <p class="text-sm font-semibold text-ink-700">
            בעמוד הזה
          </p>
          <ul class="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            <li v-for="item in contents" :key="item.id">
              <a :href="`#${item.id}`" class="text-brand-700 underline-offset-4 hover:underline">{{ item.label }}</a>
            </li>
          </ul>
        </nav>

        <section id="device" class="mt-12 scroll-mt-24" aria-labelledby="device-heading">
          <h2 id="device-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            נייד או מחשב: מאיפה חותמים
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            המכשיר שממנו נחתם כל טופס, לפי מזהה הדפדפן שנשמר עם החתימה. הטבלה הראשונה מסכמת את כל החתימות, והשתיים
            שאחריה מפרידות בין חתימה בתוך טופס לבין חתימה בסבב חתימות, שבו כל חותם מקבל קישור אישי לחתימה.
          </p>
          <ReportShareTable :metric="metrics.device" caption="כל החתימות לפי מכשיר" key-heading="מכשיר" :labels="DEVICE_LABELS" count-heading="חתימות" />
          <ReportShareTable :metric="metrics.device_in_form" caption="חתימה בתוך טופס, לפי מכשיר" key-heading="מכשיר" :labels="DEVICE_LABELS" count-heading="חתימות" />
          <ReportShareTable :metric="metrics.device_signing_round" caption="חתימה בסבב חתימות, לפי מכשיר" key-heading="מכשיר" :labels="DEVICE_LABELS" count-heading="חתימות" />
        </section>

        <section id="when" class="mt-12 scroll-mt-24" aria-labelledby="when-heading">
          <h2 id="when-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            באילו ימים ושעות חותמים
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            מועד החתימה לפי שעון ישראל, בכל סוגי החתימה יחד.
          </p>
          <ReportShareTable :metric="metrics.weekday" caption="חתימות לפי יום בשבוע" key-heading="יום" :labels="WEEKDAY_LABELS" count-heading="חתימות" />
          <ReportShareTable :metric="metrics.hour" caption="חתימות לפי שעה ביום" key-heading="שעה עגולה" :label-for="hourLabel" count-heading="חתימות" />
        </section>

        <section id="time-to-sign" class="mt-12 scroll-mt-24" aria-labelledby="time-heading">
          <h2 id="time-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            כמה זמן לוקח לחתום
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            בסבבי חתימות יש לכל משתתף מועד הזמנה, מועד פתיחה ומועד חתימה, ולכן אפשר למדוד את הזמן ביניהם.
            בחתימה בתוך טופס אין מועד הזמנה, ולכן היא לא נמדדת כאן.
          </p>
          <div class="mt-5 grid gap-4 sm:grid-cols-3">
            <div
              v-for="duration in durations"
              :key="duration.key"
              class="rounded-2xl border border-ink-100 bg-white p-5"
            >
              <h3 class="text-sm font-semibold text-ink-900">
                {{ duration.title }}
              </h3>
              <dl v-if="duration.metric?.status === 'published'" class="mt-3 space-y-1 text-sm text-ink-700">
                <div class="flex justify-between gap-3">
                  <dt>רבעון תחתון</dt><dd class="tabular-nums">{{ formatMinutes(duration.metric.minutes.p25) }}</dd>
                </div>
                <div class="flex justify-between gap-3 font-semibold text-ink-950">
                  <dt>חציון</dt><dd class="tabular-nums">{{ formatMinutes(duration.metric.minutes.median) }}</dd>
                </div>
                <div class="flex justify-between gap-3">
                  <dt>רבעון עליון</dt><dd class="tabular-nums">{{ formatMinutes(duration.metric.minutes.p75) }}</dd>
                </div>
                <div class="flex justify-between gap-3 text-ink-600">
                  <dt>מתוך</dt><dd class="tabular-nums">{{ formatCount(duration.metric.n) }}</dd>
                </div>
              </dl>
              <p v-else class="mt-3 text-sm leading-7 text-ink-600">
                הנתון לא פורסם ({{ reasonLabel(duration.metric?.reason) }}).
              </p>
            </div>
          </div>
          <ReportShareTable :metric="metrics.invite_to_sign_buckets" caption="הזמן מהזמנה לחתימה, בסבבי חתימות" key-heading="זמן" :labels="DURATION_BUCKET_LABELS" count-heading="חתימות" />
          <ReportShareTable :metric="metrics.round_duration_buckets" caption="משך סבב חתימות שהושלם" key-heading="משך" :labels="DURATION_BUCKET_LABELS" count-heading="סבבים" />
        </section>

        <section id="signature-input" class="mt-12 scroll-mt-24" aria-labelledby="input-heading">
          <h2 id="input-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            מציירים חתימה או מקלידים שם
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            בסבב חתימות אפשר לצייר את החתימה או להקליד את השם, למשל למי שחותם במקלדת או עם קורא מסך. הנתון קיים
            רק לסבבי חתימות.
          </p>
          <ReportShareTable :metric="metrics.signature_input" caption="אופן החתימה בסבבי חתימות" key-heading="אופן" :labels="SIGNATURE_INPUT_LABELS" count-heading="חתימות" />
        </section>

        <section id="forms" class="mt-12 scroll-mt-24" aria-labelledby="forms-heading">
          <h2 id="forms-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            אילו טפסים עוברים לדיגיטל
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            טפסים חדשים שנוצרו בתקופה, ומאיזו תבנית של Formy התחילו. בטבלת התבניות נספרות סביבות עבודה, כך שעסק
            אחד שיצר עשרה טפסים מאותה תבנית נספר פעם אחת.
          </p>
          <ReportShareTable :metric="metrics.form_origin" caption="טפסים חדשים לפי נקודת ההתחלה" key-heading="נקודת התחלה" :labels="FORM_ORIGIN_LABELS" count-heading="טפסים" />
          <ReportShareTable :metric="metrics.form_templates" caption="התבניות שהכי הרבה עסקים התחילו מהן" key-heading="תבנית" :label-for="templateLabel" :link-for="templateLink" count-heading="סביבות עבודה" share-heading="מתוך העסקים שהתחילו מתבנית" :min-workspaces="dataset.cohort_rules.min_workspaces" />
          <ReportShareTable :metric="metrics.form_template_types" caption="סוגי הטפסים שהכי הרבה עסקים התחילו מהם" key-heading="סוג טופס" :label-for="typeLabel" count-heading="סביבות עבודה" share-heading="מתוך העסקים שהתחילו מתבנית" :min-workspaces="dataset.cohort_rules.min_workspaces" />
        </section>

        <SigningReportMethodology :dataset="dataset" :privacy-basis="report.privacyBasis" />

        <section id="data" class="mt-14 scroll-mt-24" aria-labelledby="data-heading">
          <h2 id="data-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            הנתונים המלאים
          </h2>
          <p class="mt-4 text-base leading-8 text-ink-700">
            קובץ הנתונים שהעמוד הזה מוצג ממנו, בדיוק כפי שהפיקה השליפה. מותר לצטט ממנו עם קישור לעמוד הזה.
          </p>
          <details class="mt-4 rounded-2xl border border-ink-100 bg-white p-4">
            <summary class="cursor-pointer text-sm font-semibold text-ink-900">
              הצגת הנתונים (JSON)
            </summary>
            <pre dir="ltr" class="mt-3 max-h-[28rem] overflow-auto whitespace-pre-wrap break-all text-start text-xs leading-5 text-ink-700">{{ datasetJson }}</pre>
          </details>
        </section>

        <section class="mt-14 rounded-2xl border border-ink-100 bg-white p-6" aria-labelledby="next-heading">
          <h2 id="next-heading" class="text-xl font-bold text-ink-950">
            לקרוא עוד
          </h2>
          <ul class="mt-4 space-y-2 text-base leading-8">
            <li><NuxtLink to="/features/digital-signature" class="text-brand-700 underline-offset-4 hover:underline">חתימה דיגיטלית בתוך טופס ב-Formy</NuxtLink></li>
            <li><NuxtLink to="/features/send-for-signature" class="text-brand-700 underline-offset-4 hover:underline">שליחת מסמך לחתימה בסבב חתימות</NuxtLink></li>
            <li><NuxtLink to="/templates" class="text-brand-700 underline-offset-4 hover:underline">כל התבניות של Formy</NuxtLink></li>
            <li><NuxtLink to="/editorial-policy" class="text-brand-700 underline-offset-4 hover:underline">איך אנחנו כותבים את התוכן באתר</NuxtLink></li>
          </ul>
        </section>

        <ContentProvenanceNote class="mt-10" :last-verified="report.provenance?.lastVerified ?? null" />
      </div>
    </article>
  </div>
</template>

<script setup>
// An original data report (SEO + GEO plan item #39): /reports/<slug>, rendered
// only from a committed production dataset listed in data/reports/index.js.
// Any slug without one is a 404, so no report page exists before the owner
// approves a production run (docs/reports/README.md). Every sentence with a
// number is built from a published cell; a suppressed figure says so instead.
import { computed } from 'vue'
import ReportShareTable from '~/components/pages/reports/ReportShareTable.vue'
import SigningReportMethodology from '~/components/pages/reports/SigningReportMethodology.vue'
import templateMetaHe from '~/data/forms/templates/meta.he.js'
import { getAuthor, authorPersonJsonLd } from '~/data/authors.js'
import { getReport } from '~/data/reports/index.js'
import {
  DEVICE_LABELS,
  DURATION_BUCKET_LABELS,
  FORM_ORIGIN_LABELS,
  SIGNATURE_INPUT_LABELS,
  SUPPRESSION_REASON_LABELS,
  WEEKDAY_LABELS,
  formatCount,
  formatDay,
  formatMinutes,
  formatShare,
  hourLabel,
  lastDayOf,
  reportPath,
  reportPeriodText,
  reportShortTitle,
} from '~/lib/reports/signing-report.js'
import { loadTemplateCardIndex } from '~/lib/templates/template-card-index.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()

const slug = String(Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug || '')
const report = getReport(slug)

if (!report) {
  throw createError({ statusCode: 404, statusMessage: 'הדוח לא נמצא' })
}

const dataset = report.dataset
const metrics = dataset.metrics
const author = getAuthor(report.provenance?.author ?? 'tomer-gal')

const { from } = dataset.period
const periodText = reportPeriodText(dataset.period)
const heading = `איך עסקים חותמים על טפסים ב-Formy: נתוני ${periodText}`
const breadcrumbLabel = reportShortTitle(dataset)
const publishedLabel = formatDay(report.publishedAt)
const generatedLabel = formatDay(dataset.generated_at.slice(0, 10))

const share = (metric, key) => (metric?.status === 'published' ? metric.cells.find((cell) => cell.key === key)?.share ?? null : null)

// The largest published cell, only when no suppressed cell could be larger:
// the combined remainder is an upper bound on every cell inside it.
const peak = (metric) => {
  if (metric?.status !== 'published') return null
  const top = [...metric.cells].sort((a, b) => b.n - a.n)[0]
  if (!top || top.n === 0 || (metric.remainder && metric.remainder.n >= top.n)) return null
  return top.key
}

const signatures = metrics.signature_type
const mobileShare = share(metrics.device, 'mobile')
const desktopShare = share(metrics.device, 'desktop')
const unknownShare = share(metrics.device, 'unknown')
const medianInvite = metrics.invite_to_sign?.status === 'published' ? metrics.invite_to_sign.minutes.median : null
const peakDay = peak(metrics.weekday)
const peakHour = peak(metrics.hour)

const lead = [
  `בין ${formatDay(from)} ל-${formatDay(lastDayOf(dataset.period))} נחתמו ב-Formy ${formatCount(signatures.n)} חתימות, ב-${formatCount(signatures.workspaces)} סביבות עבודה של עסקים וארגונים.`,
  mobileShare !== null && desktopShare !== null
    ? `${formatShare(mobileShare)} מהן נחתמו בטלפון נייד ו-${formatShare(desktopShare)} במחשב.${unknownShare ? ` ב-${formatShare(unknownShare)} מהחתימות המכשיר לא ידוע.` : ''}`
    : '',
  medianInvite !== null ? `בסבבי חתימות, מחצית מהחתימות נחתמו תוך ${formatMinutes(medianInvite)} מרגע ההזמנה לחתום.` : '',
  `הנתונים מסוכמים בלבד, וכל נתון שעומדות מאחוריו פחות מ-${formatCount(dataset.cohort_rules.min_workspaces)} סביבות עבודה מוסתר.`,
].filter(Boolean).join(' ')

const keyFigures = [
  { label: 'חתימות בתקופה', value: formatCount(signatures.n) },
  { label: 'סביבות עבודה שחתמו בהן', value: formatCount(signatures.workspaces) },
  ...(mobileShare !== null ? [{ label: 'נחתמו בטלפון נייד', value: formatShare(mobileShare) }] : []),
  ...(medianInvite !== null ? [{ label: 'חציון הזמן מהזמנה לחתימה', value: formatMinutes(medianInvite) }] : []),
  ...(peakDay ? [{ label: 'היום עם הכי הרבה חתימות', value: `יום ${WEEKDAY_LABELS[peakDay]}` }] : []),
  ...(peakHour ? [{ label: 'השעה עם הכי הרבה חתימות', value: hourLabel(peakHour) }] : []),
]

const durations = [
  { key: 'invite_to_sign', title: 'מהזמנה לחתימה', metric: metrics.invite_to_sign },
  { key: 'open_to_sign', title: 'מפתיחת הקישור לחתימה', metric: metrics.open_to_sign },
  { key: 'round_duration', title: 'משך סבב חתימות שהושלם', metric: metrics.round_duration },
]

const contents = [
  { id: 'device', label: 'נייד או מחשב' },
  { id: 'when', label: 'ימים ושעות' },
  { id: 'time-to-sign', label: 'כמה זמן לוקח לחתום' },
  { id: 'signature-input', label: 'ציור או הקלדה' },
  { id: 'forms', label: 'אילו טפסים עוברים לדיגיטל' },
  { id: 'methodology', label: 'שיטה ומגבלות' },
  { id: 'data', label: 'הנתונים המלאים' },
]

const reasonLabel = (reason) => SUPPRESSION_REASON_LABELS[reason] ?? 'לא עמד בכללי הפרסום'

const { data: templateNames } = await useAsyncData(
  `report-template-names-${slug}`,
  () => loadTemplateCardIndex().then((index) => Object.fromEntries(
    (metrics.form_templates?.cells || []).map((cell) => [cell.key, index.ownHe?.[cell.key]?.name || null]),
  )),
  { default: () => ({}) },
)
const templateLabel = (key) => templateNames.value?.[key] || key
const templateLink = (key) => `/templates/${key}`
const typeLabel = (key) => templateMetaHe[key]?.name || key

const datasetJson = JSON.stringify(dataset, null, 2)

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => `${seoOrigin.value}${reportPath(dataset.slug)}`)
const seoTitle = computed(() => `${heading} | ${appName.value}`)
const seoDescription = `נתוני ${periodText} מ-Formy: ${formatCount(signatures.n)} חתימות${mobileShare !== null ? `, ${formatShare(mobileShare)} מהן בטלפון נייד` : ''}. ימים, שעות, זמן עד חתימה והתבניות שעסקים מתחילים מהן, עם השיטה המלאה.`
const temporalCoverage = `${from}/${lastDayOf(dataset.period)}`

const articleJsonLd = computed(() => ({
  '@type': 'Article',
  '@id': `${canonicalUrl.value}#article`,
  headline: heading,
  description: seoDescription,
  inLanguage: 'he-IL',
  url: canonicalUrl.value,
  datePublished: report.publishedAt,
  dateModified: report.publishedAt,
  temporalCoverage,
  author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
  publisher: { '@id': `${seoOrigin.value}/#organization` },
  isPartOf: { '@id': `${seoOrigin.value}/#website` },
  mainEntityOfPage: canonicalUrl.value,
}))

const datasetJsonLd = computed(() => ({
  '@type': 'Dataset',
  '@id': `${canonicalUrl.value}#dataset`,
  name: heading,
  description: seoDescription,
  inLanguage: 'he-IL',
  url: canonicalUrl.value,
  temporalCoverage,
  creator: { '@id': `${seoOrigin.value}/#organization` },
  isAccessibleForFree: true,
  measurementTechnique: `סיכומים משאילתת קריאה בלבד על רשומות המערכת של Formy, עם הסתרה של כל תא מתחת ל-${formatCount(dataset.cohort_rules.min_workspaces)} סביבות עבודה או ${formatCount(dataset.cohort_rules.min_events)} אירועים`,
  variableMeasured: ['מכשיר החתימה', 'יום ושעה של החתימה', 'הזמן מהזמנה לחתימה', 'משך סבב חתימות', 'אופן החתימה', 'התבנית שממנה התחיל הטופס'],
}))

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  articlePublishedTime: report.publishedAt,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: breadcrumbLabel, url: reportPath(dataset.slug) },
  ],
  extraJsonLd: [articleJsonLd, datasetJsonLd],
})
</script>
