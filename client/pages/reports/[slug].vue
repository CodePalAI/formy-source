<template>
  <div
    dir="rtl"
    class="min-h-full bg-surface text-ink-800"
  >
    <article>
      <header class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-10 lg:px-10">
        <div class="mx-auto max-w-3xl">
          <nav
            aria-label="פירורי לחם"
            class="text-sm text-ink-600"
          >
            <ol class="flex flex-wrap items-center gap-x-2">
              <li>
                <NuxtLink
                  to="/"
                  class="inline-flex min-h-11 items-center hover:text-brand-700"
                >
                  בית
                </NuxtLink>
              </li>
              <li aria-hidden="true">
                /
              </li>
              <li>
                <NuxtLink
                  :to="REPORTS_PATH"
                  class="inline-flex min-h-11 items-center hover:text-brand-700"
                >
                  {{ REPORTS_HUB_NAME }}
                </NuxtLink>
              </li>
              <li aria-hidden="true">
                /
              </li>
              <li
                aria-current="page"
                class="font-semibold text-ink-700"
              >
                {{ breadcrumbLabel }}
              </li>
            </ol>
          </nav>

          <h1 class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-4xl lg:text-[2.75rem]">
            {{ heading }}
          </h1>
          <p
            class="mt-5 text-pretty text-lg leading-8 text-ink-700 sm:text-xl sm:leading-9"
            data-testid="report-lead"
          >
            {{ lead }}
          </p>

          <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
            <span
              class="inline-flex items-center gap-2"
              data-testid="report-byline"
            >
              <picture class="flex shrink-0">
                <source
                  :srcset="publicAssetUrl(author.photo.avatarWebp)"
                  type="image/webp"
                >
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
                  class="font-semibold text-ink-800 underline-offset-4 hover:text-brand-700 hover:underline"
                >{{ author.name }}</NuxtLink>, {{ author.role }}
              </span>
            </span>
            <span aria-hidden="true">•</span>
            <span>פורסם ב-<time :datetime="report.publishedAt">{{ publishedLabel }}</time></span>
            <template v-if="modifiedLabel">
              <span aria-hidden="true">•</span>
              <span>עודכן ב-<time :datetime="report.modifiedAt">{{ modifiedLabel }}</time></span>
            </template>
            <span aria-hidden="true">•</span>
            <span>הנתונים נשלפו ב-<time :datetime="dataset.generated_at">{{ generatedLabel }}</time></span>
          </div>
        </div>
      </header>

      <div class="px-5 py-10 sm:px-6 sm:py-14 lg:px-10">
        <div class="mx-auto max-w-3xl">
          <section
            id="findings"
            class="scroll-mt-24"
            aria-labelledby="findings-heading"
          >
            <h2
              id="findings-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              ממצאים עיקריים
            </h2>
            <ol
              class="mt-5 divide-y divide-ink-100 border-y border-ink-100"
              data-testid="report-key-findings"
            >
              <li
                v-for="finding in leadFindings"
                :id="finding.id"
                :key="finding.id"
                class="group scroll-mt-24 py-5"
              >
                <p class="text-pretty text-lg leading-8 text-ink-800">
                  <template
                    v-for="(part, index) in finding.parts"
                    :key="index"
                  >
                    <strong
                      v-if="part.figure"
                      class="font-semibold text-ink-950 tabular-nums"
                    >{{ part.text }}</strong>
                    <template v-else>
                      {{ part.text }}
                    </template>
                  </template>
                </p>
                <p class="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  <a
                    :href="`#${finding.section}`"
                    class="inline-flex min-h-11 items-center text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700 sm:min-h-0"
                  >לפירוט ולטבלה</a>
                  <a
                    :href="`#${finding.id}`"
                    class="inline-flex min-h-11 items-center gap-1 text-ink-600 underline decoration-ink-300 underline-offset-4 hover:text-brand-700 sm:min-h-0"
                    :aria-label="`קישור קבוע לממצא: ${finding.figureLabel}`"
                  >
                    <UIcon
                      name="i-lucide-link"
                      class="size-3.5"
                      aria-hidden="true"
                    />
                    קישור לממצא
                  </a>
                </p>
              </li>
            </ol>
            <p class="mt-4 text-sm leading-7 text-ink-600">
              הנתונים מתארים עסקים וארגונים שעובדים עם Formy, לא את כלל העסקים בישראל. כל נתון שעומדות מאחוריו
              פחות מ-{{ rules.minWorkspaces }} סביבות עבודה או פחות מ-{{ rules.minEvents }} אירועים הוסתר, ולא הוחלף במספר אחר.
              <a
                href="#methodology"
                class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
              >השיטה והמגבלות</a>
            </p>
          </section>

          <nav
            aria-labelledby="report-toc-title"
            class="mt-10 rounded-lg border border-ink-100 bg-white p-4"
          >
            <h2
              id="report-toc-title"
              class="text-sm font-semibold text-ink-700"
            >
              בעמוד הזה
            </h2>
            <ol class="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <li
                v-for="item in contents"
                :key="item.id"
              >
                <a
                  :href="`#${item.id}`"
                  class="inline-flex min-h-11 items-center text-brand-700 underline-offset-4 hover:underline sm:min-h-8"
                >{{ item.label }}</a>
              </li>
            </ol>
          </nav>

          <section
            id="device"
            class="mt-16 scroll-mt-24"
            aria-labelledby="device-heading"
          >
            <h2
              id="device-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              חותמים בטלפון או במחשב?
            </h2>
            <p
              v-if="sectionAnswer.device"
              class="mt-4 text-lg leading-8 text-ink-900"
            >
              {{ sectionAnswer.device }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              המכשיר שממנו נחתם כל טופס, לפי מזהה הדפדפן שנשמר עם החתימה. הטבלה הראשונה מסכמת את כל החתימות, והשתיים
              שאחריה מפרידות בין חתימה בתוך טופס לבין חתימה בסבב חתימות, שבו כל חותם מקבל קישור אישי לחתימה.
            </p>
            <ReportShareTable
              anchor="figure-device"
              :metric="metrics.device"
              :caption="METRIC_TITLES.device"
              key-heading="מכשיר"
              :labels="DEVICE_LABELS"
              count-heading="חתימות"
            />
            <ReportShareTable
              :metric="metrics.device_in_form"
              :caption="METRIC_TITLES.device_in_form"
              key-heading="מכשיר"
              :labels="DEVICE_LABELS"
              count-heading="חתימות"
            />
            <ReportShareTable
              :metric="metrics.device_signing_round"
              :caption="METRIC_TITLES.device_signing_round"
              key-heading="מכשיר"
              :labels="DEVICE_LABELS"
              count-heading="חתימות"
            />
          </section>

          <section
            id="when"
            class="mt-16 scroll-mt-24"
            aria-labelledby="when-heading"
          >
            <h2
              id="when-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              באילו ימים ושעות חותמים?
            </h2>
            <p
              v-for="answer in sectionAnswers.when"
              :key="answer"
              class="mt-4 text-lg leading-8 text-ink-900"
            >
              {{ answer }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              מועד החתימה לפי שעון ישראל, בכל סוגי החתימה יחד. הנתון מתאר מתי חתמו בפועל, לא מתי נשלחו הטפסים, ולא אומר
              שבשעה אחרת היו חותמים פחות.
            </p>
            <ReportShareTable
              anchor="figure-weekday"
              :metric="metrics.weekday"
              :caption="METRIC_TITLES.weekday"
              key-heading="יום"
              :labels="WEEKDAY_LABELS"
              count-heading="חתימות"
              chart="columns"
              :order="WEEKDAY_ORDER"
            />
            <ReportShareTable
              anchor="figure-hour"
              :metric="metrics.hour"
              :caption="METRIC_TITLES.hour"
              key-heading="שעה עגולה"
              :label-for="hourLabel"
              count-heading="חתימות"
              chart="columns"
              :order="HOUR_ORDER"
              :tick-for="hourTick"
            />
          </section>

          <section
            id="time-to-sign"
            class="mt-16 scroll-mt-24"
            aria-labelledby="time-heading"
          >
            <h2
              id="time-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              כמה זמן לוקח לחתום?
            </h2>
            <p
              v-if="sectionAnswer['time-to-sign']"
              class="mt-4 text-lg leading-8 text-ink-900"
            >
              {{ sectionAnswer['time-to-sign'] }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              בסבבי חתימות יש לכל משתתף מועד הזמנה, מועד פתיחה ומועד חתימה, כולם בזמן השרת, ולכן אפשר למדוד את הזמן ביניהם.
              בחתימה בתוך טופס אין מועד הזמנה, ולכן היא לא נמדדת כאן.
            </p>
            <figure
              id="figure-durations"
              class="mt-10 scroll-mt-24"
              aria-labelledby="durations-caption"
            >
              <figcaption
                id="durations-caption"
                class="text-base font-semibold leading-7 text-ink-950"
              >
                הזמן עד החתימה, ברבעונים
              </figcaption>
              <div
                class="mt-4 overflow-x-auto rounded-lg border border-ink-100 bg-white"
                tabindex="0"
                role="region"
                aria-label="הזמן עד החתימה, ברבעונים: טבלה"
              >
                <table class="w-full min-w-[34rem] border-collapse text-start text-sm">
                  <thead>
                    <tr class="bg-surface-muted text-ink-700">
                      <th
                        scope="col"
                        class="px-4 py-2.5 text-start font-semibold"
                      >
                        מדד
                      </th>
                      <th
                        scope="col"
                        class="px-4 py-2.5 text-start font-semibold"
                      >
                        רבעון תחתון
                      </th>
                      <th
                        scope="col"
                        class="px-4 py-2.5 text-start font-semibold"
                      >
                        חציון
                      </th>
                      <th
                        scope="col"
                        class="px-4 py-2.5 text-start font-semibold"
                      >
                        רבעון עליון
                      </th>
                      <th
                        scope="col"
                        class="px-4 py-2.5 text-start font-semibold"
                      >
                        מתוך
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="duration in durations"
                      :key="duration.key"
                      class="border-t border-ink-100 text-ink-800"
                    >
                      <th
                        scope="row"
                        class="px-4 py-2.5 text-start font-medium"
                      >
                        {{ duration.title }}
                      </th>
                      <template v-if="duration.metric?.status === 'published'">
                        <td class="px-4 py-2.5 tabular-nums">
                          {{ formatMinutes(duration.metric.minutes.p25) }}
                        </td>
                        <td class="px-4 py-2.5 font-semibold tabular-nums text-ink-950">
                          {{ formatMinutes(duration.metric.minutes.median) }}
                        </td>
                        <td class="px-4 py-2.5 tabular-nums">
                          {{ formatMinutes(duration.metric.minutes.p75) }}
                        </td>
                        <td class="px-4 py-2.5 tabular-nums text-ink-600">
                          {{ formatCount(duration.metric.n) }} {{ duration.unit }}
                        </td>
                      </template>
                      <td
                        v-else
                        colspan="4"
                        class="px-4 py-2.5 text-ink-600"
                      >
                        הנתון לא פורסם ({{ reasonLabel(duration.metric?.reason) }})
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p class="mt-2 text-xs leading-5 text-ink-600">
                רבע מהחתימות נחתמו מהר יותר מהרבעון התחתון, מחציתן מהר יותר מהחציון, ושלושה רבעים מהר יותר מהרבעון העליון.
              </p>
            </figure>
            <ReportShareTable
              anchor="figure-invite-buckets"
              :metric="metrics.invite_to_sign_buckets"
              :caption="METRIC_TITLES.invite_to_sign_buckets"
              key-heading="זמן"
              :labels="DURATION_BUCKET_LABELS"
              count-heading="חתימות"
            />
            <ReportShareTable
              :metric="metrics.round_duration_buckets"
              :caption="METRIC_TITLES.round_duration_buckets"
              key-heading="משך"
              :labels="DURATION_BUCKET_LABELS"
              count-heading="סבבים"
            />
          </section>

          <section
            id="signature-input"
            class="mt-16 scroll-mt-24"
            aria-labelledby="input-heading"
          >
            <h2
              id="input-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              מציירים חתימה או מקלידים שם?
            </h2>
            <p
              v-if="sectionAnswer['signature-input']"
              class="mt-4 text-lg leading-8 text-ink-900"
            >
              {{ sectionAnswer['signature-input'] }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              בסבב חתימות החותם יכול לצייר את החתימה או להקליד את שמו, למשל מי שחותם במקלדת או עם קורא מסך. הנתון קיים
              רק לסבבי חתימות: בחתימה בתוך טופס אופן החתימה שמור בתוך התשובה עצמה, שלא נקראה.
            </p>
            <ReportShareTable
              anchor="figure-signature-input"
              :metric="metrics.signature_input"
              :caption="METRIC_TITLES.signature_input"
              key-heading="אופן"
              :labels="SIGNATURE_INPUT_LABELS"
              count-heading="חתימות"
            />
          </section>

          <section
            id="forms"
            class="mt-16 scroll-mt-24"
            aria-labelledby="forms-heading"
          >
            <h2
              id="forms-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              אילו טפסים עוברים לדיגיטל?
            </h2>
            <p
              v-if="sectionAnswer.forms"
              class="mt-4 text-lg leading-8 text-ink-900"
            >
              {{ sectionAnswer.forms }}
            </p>
            <p class="mt-4 text-base leading-8 text-ink-700">
              טפסים חדשים שנוצרו בתקופה, ומאיזו תבנית של Formy התחילו. בטבלת התבניות נספרות סביבות עבודה, כך שעסק
              אחד שיצר עשרה טפסים מאותה תבנית נספר פעם אחת.
            </p>
            <ReportShareTable
              anchor="figure-form-origin"
              :metric="metrics.form_origin"
              :caption="METRIC_TITLES.form_origin"
              key-heading="נקודת התחלה"
              :labels="FORM_ORIGIN_LABELS"
              count-heading="טפסים"
            />
            <ReportShareTable
              anchor="figure-templates"
              :metric="metrics.form_templates"
              :caption="METRIC_TITLES.form_templates"
              key-heading="תבנית"
              :label-for="templateLabel"
              :link-for="templateLink"
              count-heading="סביבות עבודה"
              share-heading="מתוך העסקים שהתחילו מתבנית"
              :min-workspaces="dataset.cohort_rules.min_workspaces"
            />
            <ReportShareTable
              :metric="metrics.form_template_types"
              :caption="METRIC_TITLES.form_template_types"
              key-heading="סוג טופס"
              :label-for="typeLabel"
              count-heading="סביבות עבודה"
              share-heading="מתוך העסקים שהתחילו מתבנית"
              :min-workspaces="dataset.cohort_rules.min_workspaces"
            />
          </section>

          <section
            v-if="takeaways.length"
            id="takeaways"
            class="mt-16 scroll-mt-24"
            aria-labelledby="takeaways-heading"
          >
            <h2
              id="takeaways-heading"
              class="text-balance text-2xl font-semibold leading-9 text-ink-950"
            >
              מה עסק יכול לקחת מזה
            </h2>
            <p class="mt-4 text-base leading-8 text-ink-700">
              הנתונים מתארים מה קרה, לא למה. אלה מסקנות זהירות שאפשר ליישם בלי להניח יותר ממה שהמספרים אומרים.
            </p>
            <ul class="mt-5 space-y-5">
              <li
                v-for="takeaway in takeaways"
                :key="takeaway.id"
                class="border-t border-ink-100 pt-5"
              >
                <h3 class="text-lg font-semibold leading-7 text-ink-950">
                  {{ takeaway.title }}
                </h3>
                <p class="mt-2 text-base leading-8 text-ink-700">
                  {{ takeaway.text }}
                  <NuxtLink
                    :to="takeaway.to"
                    class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
                  >{{ takeaway.link }}</NuxtLink>
                </p>
              </li>
            </ul>
          </section>

          <SigningReportMethodology
            :dataset="dataset"
            :privacy-basis="report.privacyBasis"
          />

          <ReportCiteAndData
            :report="report"
            :author="author"
            :origin="seoOrigin"
          />

          <section
            class="mt-16 border-t border-ink-100 pt-8"
            aria-labelledby="next-heading"
          >
            <h2
              id="next-heading"
              class="text-xl font-semibold text-ink-950"
            >
              לקרוא עוד
            </h2>
            <ul class="mt-4 space-y-2 text-base leading-8">
              <li
                v-for="link in relatedLinks"
                :key="link.to"
              >
                <NuxtLink
                  :to="link.to"
                  class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
                >
                  {{ link.label }}
                </NuxtLink>
              </li>
            </ul>
          </section>

          <ContentProvenanceNote
            class="mt-10 text-ink-500"
            :last-verified="report.provenance?.lastVerified ?? null"
            :author="report.provenance?.author"
          />
        </div>
      </div>
    </article>
  </div>
</template>

<script setup>
// An original data report (SEO + GEO plan item #39): /reports/<slug>, rendered
// only from a committed production dataset listed in data/reports/index.js.
// Any slug without one is a 404, so no report page exists before the owner
// approves a production run (docs/reports/README.md). Every sentence with a
// number is built from a published cell (lib/reports/signing-report.js,
// reportFindings); a suppressed figure says so instead.
import { computed } from 'vue'
import ReportCiteAndData from '~/components/pages/reports/ReportCiteAndData.vue'
import ReportShareTable from '~/components/pages/reports/ReportShareTable.vue'
import SigningReportMethodology from '~/components/pages/reports/SigningReportMethodology.vue'
import templateMetaHe from '~/data/forms/templates/meta.he.js'
import { getAuthor, authorPersonJsonLd } from '~/data/authors.js'
import { getReport } from '~/data/reports/index.js'
import { OG_CARD_IDS, ogCardPath } from '~/data/seo/og-cards.js'
import {
  DEVICE_LABELS,
  DURATION_BUCKET_LABELS,
  FORM_ORIGIN_LABELS,
  METRIC_TITLES,
  REPORTS_HUB_NAME,
  REPORTS_PATH,
  SIGNATURE_INPUT_LABELS,
  SIGNING_REPORT_METRICS,
  SUPPRESSION_REASON_LABELS,
  WEEKDAY_LABELS,
  formatCount,
  formatDay,
  formatMinutes,
  formatShare,
  hourLabel,
  keyFindings,
  lastDayOf,
  periodPhrase,
  reportCitation,
  reportDownloadPath,
  reportFindings,
  reportHeading,
  reportHeadingEn,
  reportOgCardId,
  reportPath,
  reportSeoTitle,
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
const heading = reportHeading(dataset)
const breadcrumbLabel = reportShortTitle(dataset)
const publishedLabel = formatDay(report.publishedAt)
const modifiedLabel = report.modifiedAt && report.modifiedAt !== report.publishedAt ? formatDay(report.modifiedAt) : null
const dateModified = report.modifiedAt ?? report.publishedAt
const generatedLabel = formatDay(dataset.generated_at.slice(0, 10))
const rules = {
  minWorkspaces: formatCount(dataset.cohort_rules.min_workspaces),
  minEvents: formatCount(dataset.cohort_rules.min_events),
}

const WEEKDAY_ORDER = Object.keys(WEEKDAY_LABELS)
const HOUR_ORDER = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
// Every third hour is labelled, so 24 columns stay legible on a phone.
const hourTick = (key, index) => (index % 3 === 0 ? key : '')

// The findings, each split around its figure so the figure can be set bold
// inside the sentence a reader quotes.
const findings = reportFindings(dataset)
const splitFigure = (finding) => {
  const at = finding.text.indexOf(finding.figure)
  if (at < 0) return [{ text: finding.text }]
  return [
    { text: finding.text.slice(0, at) },
    { text: finding.figure, figure: true },
    { text: finding.text.slice(at + finding.figure.length) },
  ].filter((part) => part.text)
}
const leadFindings = keyFindings(dataset).map((finding) => ({ ...finding, parts: splitFigure(finding) }))

// Each section opens with its own finding: the answer first, then the table.
const sectionAnswers = findings.reduce((bySection, finding) => {
  if (finding.id === 'finding-signatures') return bySection
  ;(bySection[finding.section] ||= []).push(finding.text)
  return bySection
}, {})
const sectionAnswer = Object.fromEntries(Object.entries(sectionAnswers).map(([section, texts]) => [section, texts[0]]))
if (!sectionAnswers.when) sectionAnswers.when = []

const signatures = metrics.signature_type
const lead = `${periodPhrase(dataset.period)} נחתמו ${formatCount(signatures.n)} חתימות על טפסים ב-Formy, ב-${formatCount(signatures.workspaces)} סביבות עבודה של עסקים וארגונים. `
  + 'הדוח מסכם מהיכן חתמו, מתי, כמה זמן זה לקח ומאילו תבניות התחילו טפסים חדשים, מתוך רשומות המערכת של Formy בלבד, '
  + 'בלי הערכות ובלי לקרוא אף תשובה.'

const durations = [
  { key: 'invite_to_sign', title: 'מהזמנה לחתימה', metric: metrics.invite_to_sign, unit: 'חתימות' },
  { key: 'open_to_sign', title: 'מפתיחת הקישור לחתימה', metric: metrics.open_to_sign, unit: 'חתימות' },
  { key: 'round_duration', title: 'משך סבב חתימות שהושלם', metric: metrics.round_duration, unit: 'סבבים' },
]

const findingById = (id) => findings.find((finding) => finding.id === id) ?? null
const deviceShare = (key) => metrics.device.cells?.find((cell) => cell.key === key)?.share ?? null
const deviceSplit = () => {
  const desktop = deviceShare('desktop')
  return `${formatShare(deviceShare('mobile'))} מהחתימות נעשו בטלפון נייד${desktop !== null ? ` ו-${formatShare(desktop)} במחשב` : ''}`
}

// Careful, practical readings of published findings only. None claims a
// cause, and none states a product capability the linked page does not.
const takeaways = [
  findingById('finding-mobile') && {
    id: 'device',
    title: 'בדקו את הטופס במכשיר שהחותמים שלכם משתמשים בו',
    text: `${deviceSplit()}. לפני ששולחים טופס לחתימה, כדאי לפתוח אותו גם בטלפון וגם במחשב ולעבור עליו עד שדה החתימה, כולל מסמך PDF שצריך לקרוא לפני שחותמים.`,
    to: '/features/digital-signature',
    link: 'חתימה דיגיטלית בתוך טופס',
  },
  findingById('finding-time-to-sign') && {
    id: 'time',
    title: 'דעו מתי חתימה "מאחרת"',
    text: `מחצית מהחותמים בסבבי חתימות חתמו תוך ${formatMinutes(metrics.invite_to_sign.minutes.median)}, ושלושה רבעים תוך ${formatMinutes(metrics.invite_to_sign.minutes.p75)}. מי שעוד לא חתם אחרי ${formatMinutes(metrics.invite_to_sign.minutes.p75)} איטי יותר משלושה רבעים מהחותמים, וזה זמן סביר לתזכורת.`,
    to: '/features/send-for-signature#reminders',
    link: 'תזכורות ומעקב בסבב חתימות',
  },
  findingById('finding-typed') && {
    id: 'typed',
    title: 'לא כולם מציירים חתימה',
    text: `ב-${formatShare(metrics.signature_input.cells.find((cell) => cell.key === 'typed').share)} מהחתימות בסבבי חתימות החותם הקליד את שמו במקום לצייר. אם אתם מצרפים לחותמים הנחיות, כתבו "חתמו" ולא "ציירו את החתימה": בסבב חתימות אפשר גם להקליד את השם, ומי שחותם במקלדת או עם קורא מסך נשען על זה.`,
    to: '/features/send-for-signature',
    link: 'שליחת מסמך לחתימה',
  },
  findingById('finding-templates') && {
    id: 'templates',
    title: 'אפשר להתחיל מתבנית',
    text: `${formatShare(metrics.form_origin.cells.find((cell) => cell.key === 'template').share)} מהטפסים החדשים התחילו מתבנית ציבורית של Formy. תבנית חוסכת את בניית השדות מאפס, ואפשר לשנות בה כל שדה.`,
    to: '/templates',
    link: 'כל התבניות',
  },
].filter(Boolean)

const contents = [
  { id: 'findings', label: 'ממצאים עיקריים' },
  { id: 'device', label: 'טלפון או מחשב' },
  { id: 'when', label: 'ימים ושעות' },
  { id: 'time-to-sign', label: 'כמה זמן לוקח לחתום' },
  { id: 'signature-input', label: 'ציור או הקלדה' },
  { id: 'forms', label: 'אילו טפסים עוברים לדיגיטל' },
  ...(takeaways.length ? [{ id: 'takeaways', label: 'מה עסק יכול לקחת מזה' }] : []),
  { id: 'methodology', label: 'שיטה ומגבלות' },
  { id: 'cite', label: 'ציטוט והורדת הנתונים' },
]

const relatedLinks = [
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית בתוך טופס ב-Formy' },
  { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה בסבב חתימות' },
  { to: '/templates', label: 'כל התבניות של Formy' },
  { to: '/editorial-policy', label: 'איך אנחנו כותבים את התוכן באתר' },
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

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = String(runtimeConfig.public.appUrl || '').replace(/\/$/, '')
const canonicalUrl = `${seoOrigin}${reportPath(dataset.slug)}`
const absolute = (path) => (seoOrigin ? `${seoOrigin}${path}` : path)
const seoTitle = computed(() => `${reportSeoTitle(dataset)} | ${appName.value}`)
const leadFinding = findings.find((finding) => finding.id !== 'finding-signatures')
const seoDescription = `${leadFinding ? leadFinding.text : findings[0].text} דוח נתונים מקורי של Formy: ימים ושעות, זמן עד חתימה ותבניות, עם השיטה המלאה והנתונים להורדה.`
const temporalCoverage = `${from}/${lastDayOf(dataset.period)}`
const ogCardId = reportOgCardId(dataset.slug)
const ogImage = OG_CARD_IDS.includes(ogCardId) ? absolute(ogCardPath(ogCardId)) : null
const ogImageAlt = leadFinding ? `${breadcrumbLabel}: ${leadFinding.text}` : breadcrumbLabel
const citation = reportCitation(report, seoOrigin)

const authorJsonLd = authorPersonJsonLd(author, seoOrigin, { image: 'avatar' })
const organization = { '@id': `${seoOrigin}/#organization` }
const publishedMetrics = Object.keys(SIGNING_REPORT_METRICS).filter((name) => metrics[name]?.status === 'published')
const UNIT_TEXT = { quartiles: 'דקות', events: 'אחוז מהסך', workspaces: 'סביבות עבודה' }

const articleJsonLd = computed(() => ({
  '@type': ['Article', 'Report'],
  '@id': `${canonicalUrl}#article`,
  headline: heading,
  alternativeHeadline: reportHeadingEn(dataset),
  description: seoDescription,
  inLanguage: 'he-IL',
  url: canonicalUrl,
  ...(ogImage ? { image: ogImage } : {}),
  datePublished: report.publishedAt,
  dateModified,
  temporalCoverage,
  author: authorJsonLd,
  publisher: organization,
  isPartOf: { '@id': `${seoOrigin}/#website` },
  mainEntityOfPage: canonicalUrl,
  about: { '@id': `${canonicalUrl}#dataset` },
  isBasedOn: { '@id': `${canonicalUrl}#dataset` },
  keywords: ['חתימה דיגיטלית', 'חתימה אלקטרונית', 'טפסים דיגיטליים', 'סטטיסטיקה', 'Formy'],
}))

const datasetJsonLd = computed(() => ({
  '@type': 'Dataset',
  '@id': `${canonicalUrl}#dataset`,
  name: heading,
  alternateName: reportHeadingEn(dataset),
  description: `סיכומים של כל החתימות על טפסים ב-Formy ${periodPhrase(dataset.period)}: מכשיר החתימה, יום ושעה לפי שעון ישראל, הזמן מהזמנה לחתימה בסבבי חתימות, אופן החתימה, והתבניות שמהן התחילו טפסים חדשים. נתונים מצטברים בלבד; כל תא שעומדות מאחוריו פחות מ-${rules.minWorkspaces} סביבות עבודה או ${rules.minEvents} אירועים הוסתר.`,
  inLanguage: 'he-IL',
  url: canonicalUrl,
  identifier: `sha256:${report.dataApproval.sha256}`,
  keywords: ['חתימה דיגיטלית', 'חתימה אלקטרונית', 'טפסים דיגיטליים', 'e-signature statistics', 'Israel'],
  temporalCoverage,
  datePublished: report.publishedAt,
  dateModified,
  version: String(dataset.generator.version),
  creator: [authorJsonLd, organization],
  publisher: organization,
  ...(report.license ? { license: report.license } : {}),
  isAccessibleForFree: true,
  creditText: citation.he,
  measurementTechnique: `סיכומים משאילתת קריאה בלבד על רשומות המערכת של Formy, עם הסתרה של כל תא מתחת ל-${rules.minWorkspaces} סביבות עבודה או ${rules.minEvents} אירועים, או שסביבת עבודה אחת תרמה לו יותר מ-${Math.round(dataset.cohort_rules.max_workspace_share * 100)}%`,
  variableMeasured: publishedMetrics.map((name) => ({
    '@type': 'PropertyValue',
    name: METRIC_TITLES[name],
    propertyID: name,
    unitText: UNIT_TEXT[SIGNING_REPORT_METRICS[name]],
  })),
  distribution: [
    { '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: absolute(reportDownloadPath(dataset.slug, 'csv')) },
    { '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: absolute(reportDownloadPath(dataset.slug, 'json')) },
  ],
  includedInDataCatalog: { '@type': 'DataCatalog', name: `${REPORTS_HUB_NAME} של Formy`, url: absolute(REPORTS_PATH) },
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
  ...(ogImage ? { ogImage, ogImageAlt } : {}),
  articlePublishedTime: report.publishedAt,
  articleModifiedTime: dateModified,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: REPORTS_HUB_NAME, url: REPORTS_PATH },
    { name: breadcrumbLabel, url: reportPath(dataset.slug) },
  ],
  extraJsonLd: [articleJsonLd, datasetJsonLd],
})
</script>
