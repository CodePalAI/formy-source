<template>
  <div
    id="severance-calculator"
    class="rounded-2xl border border-brand-200 bg-brand-50/40 p-5 text-start sm:p-7"
  >
    <h2
      id="severance-calculator-title"
      class="text-xl font-bold text-neutral-900 sm:text-2xl"
    >
      מחשבון פיצויי פיטורים ותקרת הפטור ממס (טופס 161)
    </h2>
    <p class="mt-2 text-sm leading-6 text-neutral-700">
      הזינו את השכר החודשי הקובע ואת הוותק, וקבלו אומדן של סך פיצויי הפיטורים, החלק
      הפטור ממס והחלק החייב במס — בדיוק הנתונים שמדווחים ובוחרים לגביהם בטופס 161.
      המחשבון להמחשה בלבד ואינו מהווה ייעוץ מס או פנסיוני.
    </p>

    <div class="mt-5 grid gap-4 sm:grid-cols-2">
      <div>
        <label
          for="severance-salary"
          class="block text-sm font-semibold text-neutral-900"
        >
          שכר חודשי קובע (₪)
        </label>
        <input
          id="severance-salary"
          v-model.number="monthlySalary"
          type="number"
          dir="ltr"
          inputmode="numeric"
          min="0"
          step="500"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
        <p class="mt-1 text-xs text-neutral-500">
          השכר הקובע לפיצויים — לרוב שכר הבסיס האחרון ברוטו, ללא רכיבים משתנים.
        </p>
      </div>
      <div>
        <label
          for="severance-ceiling"
          class="block text-sm font-semibold text-neutral-900"
        >
          תקרת הפטור לכל שנת עבודה (₪)
        </label>
        <input
          id="severance-ceiling"
          v-model.number="exemptCeiling"
          type="number"
          dir="ltr"
          inputmode="numeric"
          min="0"
          step="50"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
        <p class="mt-1 text-xs text-neutral-500">
          ברירת המחדל היא {{ fmt(DEFAULT_CEILING_2024) }} ₪ לכל שנת עבודה, התקרה בשנים 2024 עד 2027. אפשר לשנות את הסכום.
        </p>
      </div>
    </div>

    <fieldset class="mt-4">
      <legend class="block text-sm font-semibold text-neutral-900">
        ותק (תקופת העבודה)
      </legend>
      <div class="mt-2 grid gap-4 sm:grid-cols-2">
        <div>
          <label
            for="severance-years"
            class="block text-xs font-medium text-neutral-600"
          >
            שנים מלאות
          </label>
          <input
            id="severance-years"
            v-model.number="years"
            type="number"
            dir="ltr"
            inputmode="numeric"
            min="0"
            max="60"
            step="1"
            class="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
        </div>
        <div>
          <label
            for="severance-months"
            class="block text-xs font-medium text-neutral-600"
          >
            חודשים נוספים
          </label>
          <input
            id="severance-months"
            v-model.number="months"
            type="number"
            dir="ltr"
            inputmode="numeric"
            min="0"
            max="11"
            step="1"
            class="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
          >
          <p class="mt-1 text-xs text-neutral-500">
            חלק יחסי של שנה מזכה בחלק יחסי מהפיצויים.
          </p>
        </div>
      </div>
    </fieldset>

    <dl
      class="mt-6 grid gap-3 sm:grid-cols-3"
      aria-live="polite"
    >
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          סך פיצויי הפיטורים
        </dt>
        <dd class="mt-1 text-2xl font-bold text-neutral-900">
          ₪{{ fmt(totalSeverance) }}
        </dd>
        <dd class="mt-1 text-xs text-neutral-500">
          חודש שכר לכל שנת עבודה ({{ fmtYears(seniority) }} שנים).
        </dd>
      </div>
      <div class="rounded-xl border border-brand-300 bg-brand-50 p-4">
        <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">
          חלק פטור ממס
        </dt>
        <dd class="mt-1 text-2xl font-bold text-brand-800">
          ₪{{ fmt(exemptPortion) }}
        </dd>
        <dd class="mt-1 text-xs text-brand-700">
          עד ₪{{ fmt(exemptCeiling) }} לכל שנת עבודה.
        </dd>
      </div>
      <div
        class="rounded-xl border p-4"
        :class="taxablePortion > 0 ? 'border-amber-300 bg-amber-50' : 'border-neutral-200 bg-white'"
      >
        <dt
          class="text-xs font-semibold uppercase tracking-wider"
          :class="taxablePortion > 0 ? 'text-amber-700' : 'text-neutral-500'"
        >
          חלק חייב במס
        </dt>
        <dd
          class="mt-1 text-2xl font-bold"
          :class="taxablePortion > 0 ? 'text-amber-800' : 'text-neutral-900'"
        >
          ₪{{ fmt(taxablePortion) }}
        </dd>
        <dd
          class="mt-1 text-xs"
          :class="taxablePortion > 0 ? 'text-amber-700' : 'text-neutral-500'"
        >
          הסכום שמעבר לתקרת הפטור.
        </dd>
      </div>
    </dl>

    <p class="mt-4 text-sm font-semibold text-neutral-900">
      {{ verdict }}
    </p>

    <p class="mt-3 text-xs leading-5 text-neutral-500">
      אומדן בלבד: פיצויי פיטורים מלאים מחושבים כחודש שכר קובע לכל שנת עבודה (כולל חלק יחסי
      לחודשים), והפטור ממס ניתן עד תקרה לכל שנת עבודה. ברירת המחדל, {{ fmt(DEFAULT_CEILING_2024) }} ₪, היא
      הסכום שנקבע לשנת 2024, כפי שמופיע בהערה ל<a
        :href="ORDINANCE_SECTION_9_URL"
        target="_blank"
        rel="noopener nofollow"
        class="text-brand-700 underline"
      >סעיף 9(7א) בנוסח המשולב של פקודת מס הכנסה בוויקיטקסט</a> (נוסח לא רשמי, נבדק ב-12.11.2026).
      <a
        :href="ORDINANCE_SECTION_120B_URL"
        target="_blank"
        rel="noopener nofollow"
        class="text-brand-700 underline"
      >סעיף 120ב(ה)(1)</a> לפקודה קובע שהסכום לא מתואם ב-1 בינואר 2025, 2026 ו-2027. אפשר לשנות את
      התקרה בשדה. על החלק שמעבר לתקרה חל מס שולי, וניתן לעיתים להקטינו באמצעות פריסת מס, רצף
      פיצויים או רצף קצבה. את הבחירות האלה מסמנים בטופס 161 (<a
        :href="TAX_AUTHORITY_FORM_161_URL"
        target="_blank"
        rel="noopener nofollow"
        class="text-brand-700 underline"
      >עמוד טופס 161 באתר רשות המסים</a>). ייתכנו רכיבי שכר, הסכמי עבודה והפרשות לפי סעיף 14
      שמשפיעים על הסכום בפועל. החישוב המדויק וחבות המס נקבעים על ידי רשות המסים או יועץ מקצועי.
      Formy אינה שירות ממשלתי והמידע חינוכי בלבד.
    </p>
  </div>
</template>

<script setup>
// טופס 161 — severance-pay (פיצויי פיטורים) + tax-exemption-ceiling estimator.
// Formula (verified against kolzchut "חישוב פיצויי פיטורים" + רשות המסים severance-tax rules):
//   Full severance = determining monthly salary × years of seniority (partial year pro-rata).
//   Tax exemption  = per-year ceiling × seniority; the excess is taxed at the marginal rate.
//   Default exemption ceiling: ₪13,750 per year of work, the amount set for 2024, as given in
//   the note on s.9(7א) in Wikisource's consolidated text of the Income Tax Ordinance (read
//   2026-11-12; an unofficial text). s.120ב(ה)(1) says the amounts are not indexed on 1 January
//   2025, 2026 or 2027; s.120ב(ה)(2) indexes them again on 1 January 2028. The input stays
//   editable.
const DEFAULT_CEILING_2024 = 13750
const ORDINANCE_SECTION_9_URL = 'https://he.wikisource.org/wiki/פקודת_מס_הכנסה#סעיף_9'
const ORDINANCE_SECTION_120B_URL = 'https://he.wikisource.org/wiki/פקודת_מס_הכנסה#סעיף_120ב'
const TAX_AUTHORITY_FORM_161_URL = 'https://www.gov.il/he/service/itc161'

// Deterministic defaults so SSR and client render identically and the taxable
// sliver is visible (₪15,000 × 6 yrs = ₪90,000; exempt 13,750×6 = ₪82,500; taxable ₪7,500).
const monthlySalary = ref(15000)
const years = ref(6)
const months = ref(0)
const exemptCeiling = ref(DEFAULT_CEILING_2024)

const safe = (value, min = 0, max = Number.POSITIVE_INFINITY) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return min
  return Math.min(Math.max(n, min), max)
}

const seniority = computed(() => safe(years.value, 0, 60) + safe(months.value, 0, 11) / 12)
const salary = computed(() => safe(monthlySalary.value, 0))
const ceiling = computed(() => safe(exemptCeiling.value, 0))

const totalSeverance = computed(() => salary.value * seniority.value)
const exemptCeilingTotal = computed(() => ceiling.value * seniority.value)
const exemptPortion = computed(() => Math.min(totalSeverance.value, exemptCeilingTotal.value))
const taxablePortion = computed(() => Math.max(0, totalSeverance.value - exemptCeilingTotal.value))

const verdict = computed(() => {
  if (seniority.value <= 0 || salary.value <= 0) {
    return 'הזינו שכר חודשי קובע וותק כדי לחשב את הפיצויים ואת חלוקת המס.'
  }
  const base = `על שכר קובע של כ-₪${fmt(salary.value)} ו-${fmtYears(seniority.value)} שנות ותק, פיצויי הפיטורים המלאים הם כ-₪${fmt(totalSeverance.value)}.`
  if (taxablePortion.value <= 0) {
    return `${base} בהזנה הזו מלוא הסכום פטור ממס (השכר אינו עולה על תקרת הפטור לשנה). את המסלול (משיכה, רצף פיצויים או רצף קצבה) בוחרים בטופס 161.`
  }
  return `${base} מתוכם כ-₪${fmt(exemptPortion.value)} פטורים ממס וכ-₪${fmt(taxablePortion.value)} חייבים במס שולי. אפשר לעיתים להקטין את המס בפריסה או ברצף, ואת הבחירה מסמנים בטופס 161.`
})

// Deterministic thousands separator (avoids SSR/client ICU differences).
function fmt(value) {
  return Math.round(Number(value) || 0)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

// Deterministic seniority formatter (keeps one decimal for partial years).
function fmtYears(value) {
  const n = Number(value) || 0
  return n % 1 === 0 ? String(n) : n.toFixed(1)
}
</script>
