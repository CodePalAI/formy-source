<template>
  <section
    id="cite"
    class="mt-16 scroll-mt-24"
    aria-labelledby="cite-heading"
  >
    <h2
      id="cite-heading"
      class="text-balance text-2xl font-semibold leading-9 text-ink-950"
    >
      איך לצטט ואיפה הנתונים
    </h2>
    <p class="mt-4 max-w-[68ch] text-base leading-8 text-ink-700">
      מותר לצטט כל מספר מהדוח ולהשתמש בקבצים, עם קישור לעמוד הזה{{ licenseSentence }}
      לכל ממצא בראש העמוד יש קישור משלו, כך שאפשר להפנות בדיוק למשפט שמצטטים.
    </p>

    <div class="mt-6 grid gap-4 lg:grid-cols-2">
      <div
        v-for="citation in citations"
        :key="citation.lang"
        class="rounded-lg border border-ink-100 bg-white p-4"
      >
        <h3 class="text-sm font-semibold text-ink-900">
          {{ citation.title }}
        </h3>
        <p
          :lang="citation.lang"
          :dir="citation.dir"
          class="mt-2 break-words text-start text-sm leading-7 text-ink-800"
          :data-testid="`report-citation-${citation.lang}`"
        >
          {{ citation.text }}
        </p>
        <button
          type="button"
          class="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-ink-200 bg-white px-4 text-sm font-medium text-ink-800 transition-colors hover:border-brand-300 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          @click="copy(citation)"
        >
          <UIcon
            :name="copied === citation.lang ? 'i-lucide-check' : 'i-lucide-copy'"
            class="size-4"
            aria-hidden="true"
          />
          {{ copied === citation.lang ? 'הועתק' : citation.copyLabel }}
        </button>
      </div>
    </div>
    <p
      class="sr-only"
      aria-live="polite"
    >
      {{ copyStatus }}
    </p>

    <h3 class="mt-10 text-lg font-semibold text-ink-900">
      הנתונים המלאים
    </h3>
    <p class="mt-2 max-w-[68ch] text-base leading-8 text-ink-700">
      הקבצים מכילים בדיוק את מה שמוצג בעמוד: ספירות, שיעורים ורבעונים, ולצד כל נתון שהוסתר הסיבה, בלי מספר.
      קובץ ה-JSON הוא הקובץ שהפיקה השליפה, בלי שום עריכה, ואפשר לוודא זאת בעזרת טביעת ה-SHA-256 שלו.
    </p>
    <ul class="mt-4 flex flex-wrap gap-3">
      <li
        v-for="file in files"
        :key="file.format"
      >
        <a
          :href="file.href"
          :download="file.name"
          class="inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          :data-testid="`report-download-${file.format}`"
        >
          <UIcon
            name="i-lucide-download"
            class="size-4"
            aria-hidden="true"
          />
          {{ file.label }}
        </a>
      </li>
    </ul>
    <dl class="mt-6 grid gap-x-8 gap-y-3 text-sm leading-6 sm:grid-cols-[auto_1fr]">
      <dt class="font-semibold text-ink-900">
        תקופה
      </dt>
      <dd class="text-ink-700">
        {{ periodLabelText }}, לפי שעון ישראל
      </dd>
      <dt class="font-semibold text-ink-900">
        הנתונים נשלפו
      </dt>
      <dd class="text-ink-700">
        <time :datetime="report.dataset.generated_at">{{ generatedLabel }}</time>, בשאילתת קריאה בלבד על מסד הנתונים של Formy
      </dd>
      <dt class="font-semibold text-ink-900">
        פורסם
      </dt>
      <dd class="text-ink-700">
        <time :datetime="report.publishedAt">{{ publishedLabel }}</time><template v-if="modifiedLabel">
          , עודכן ב-<time :datetime="report.modifiedAt">{{ modifiedLabel }}</time>
        </template>
      </dd>
      <dt class="font-semibold text-ink-900">
        מחבר
      </dt>
      <dd class="text-ink-700">
        <NuxtLink
          :to="author.path"
          rel="author"
          class="font-medium text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
        >{{ author.name }}</NuxtLink>, {{ author.role }}, שגם אישר את פרסום הנתונים ב-<time :datetime="report.dataApproval.date">{{ approvalLabel }}</time>
      </dd>
      <template v-if="report.license">
        <dt class="font-semibold text-ink-900">
          רישיון
        </dt>
        <dd class="text-ink-700">
          <a
            :href="report.license"
            rel="license noopener"
            target="_blank"
            class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
          >{{ licenseName }}</a>
        </dd>
      </template>
      <dt class="font-semibold text-ink-900">
        SHA-256 של קובץ ה-JSON
      </dt>
      <dd
        class="break-all font-mono text-xs leading-6 text-ink-700"
        dir="ltr"
        translate="no"
      >
        {{ report.dataApproval.sha256 }}
      </dd>
    </dl>
  </section>
</template>

<script setup>
// How to cite a data report, its downloadable files and the record of who
// made it and when. The citation text and the files come from the registry
// entry and its dataset (lib/reports/signing-report.js), nothing else.
import { computed, ref } from 'vue'
import {
  formatDay,
  periodLabel,
  reportCitation,
  reportDownloadPath,
} from '~/lib/reports/signing-report.js'

const props = defineProps({
  report: { type: Object, required: true },
  author: { type: Object, required: true },
  origin: { type: String, required: true },
})

const KNOWN_LICENSES = {
  'https://creativecommons.org/licenses/by/4.0/': 'Creative Commons ייחוס 4.0 (CC BY 4.0)',
}
const licenseName = computed(() => KNOWN_LICENSES[props.report.license] ?? props.report.license)
const licenseSentence = computed(() => (props.report.license ? `, לפי רישיון ${licenseName.value}.` : '.'))

const citations = computed(() => {
  const { he, en } = reportCitation(props.report, props.origin)
  return [
    { lang: 'he', dir: 'rtl', title: 'ציטוט בעברית', text: he, copyLabel: 'העתקת הציטוט' },
    { lang: 'en', dir: 'ltr', title: 'ציטוט באנגלית', text: en, copyLabel: 'העתקת הציטוט באנגלית' },
  ]
})

const slug = computed(() => props.report.dataset.slug)
const files = computed(() => [
  { format: 'csv', href: reportDownloadPath(slug.value, 'csv'), name: `formy-${slug.value}.csv`, label: 'הורדת הנתונים (CSV)' },
  { format: 'json', href: reportDownloadPath(slug.value, 'json'), name: `formy-${slug.value}.json`, label: 'הורדת הנתונים (JSON)' },
])

const periodLabelText = computed(() => periodLabel(props.report.dataset.period))
const generatedLabel = computed(() => formatDay(props.report.dataset.generated_at.slice(0, 10)))
const publishedLabel = computed(() => formatDay(props.report.publishedAt))
const modifiedLabel = computed(() => (props.report.modifiedAt && props.report.modifiedAt !== props.report.publishedAt ? formatDay(props.report.modifiedAt) : null))
const approvalLabel = computed(() => formatDay(props.report.dataApproval.date))

const copied = ref(null)
const copyStatus = ref('')
let resetTimer = null
const copy = (citation) => {
  if (!navigator?.clipboard?.writeText) {
    copyStatus.value = 'הדפדפן לא מאפשר העתקה אוטומטית. אפשר לסמן את הטקסט ולהעתיק אותו.'
    return
  }
  navigator.clipboard.writeText(citation.text)
    .then(() => {
      copied.value = citation.lang
      copyStatus.value = 'הציטוט הועתק.'
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => { copied.value = null }, 2500)
    })
    .catch(() => {
      copyStatus.value = 'ההעתקה לא הצליחה. אפשר לסמן את הטקסט ולהעתיק אותו.'
    })
}
</script>
