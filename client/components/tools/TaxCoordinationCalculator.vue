<template>
  <div
    id="form-116-calculator"
    class="rounded-2xl border border-brand-200 bg-brand-50/40 p-5 text-start sm:p-7"
  >
    <h2
      id="form-116-calculator-title"
      class="text-xl font-bold text-neutral-900 sm:text-2xl"
    >
      מחשבון: ניכוי מס מהכנסה נוספת, עם תיאום ובלי
    </h2>
    <p class="mt-2 text-sm leading-6 text-neutral-700">
      הזינו את ההכנסה החודשית ברוטו מהמעסיק העיקרי ומהמקור הנוסף, וקבלו אומדן של הניכוי
      החודשי מההכנסה הנוספת עם תיאום מס ובלעדיו, לפי מדרגות המס לשנת 2026. המחשבון להמחשה
      בלבד ואינו ייעוץ מס.
    </p>

    <div class="mt-5 grid gap-4 sm:grid-cols-2">
      <div>
        <label
          for="form-116-calc-main"
          class="block text-sm font-semibold text-neutral-900"
        >
          הכנסה חודשית מהמעסיק העיקרי (₪ ברוטו)
        </label>
        <input
          id="form-116-calc-main"
          v-model.number="mainMonthly"
          type="number"
          dir="ltr"
          inputmode="numeric"
          min="0"
          step="100"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
      </div>
      <div>
        <label
          for="form-116-calc-extra"
          class="block text-sm font-semibold text-neutral-900"
        >
          הכנסה חודשית ממקור נוסף (₪ ברוטו)
        </label>
        <input
          id="form-116-calc-extra"
          v-model.number="extraMonthly"
          type="number"
          dir="ltr"
          inputmode="numeric"
          min="0"
          step="100"
          class="mt-2 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
        >
        <p class="mt-1 text-xs text-neutral-500">
          משכורת ממעסיק נוסף או קצבת פנסיה. לא כולל שכר דירה, ריבית ודיבידנד, שממוסים במסלולים משלהם.
        </p>
      </div>
    </div>

    <dl
      class="mt-6 grid gap-3 sm:grid-cols-3"
      aria-live="polite"
    >
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          ניכוי חודשי ללא תיאום מס
        </dt>
        <dd class="mt-1 text-2xl font-bold text-neutral-900">
          ₪{{ fmt(estimate.withoutCoordination) }}
        </dd>
        <dd class="mt-1 text-xs text-neutral-500">
          47%, השיעור המרבי, מההכנסה הנוספת.
        </dd>
      </div>
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <dt class="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          ניכוי חודשי עם תיאום מס
        </dt>
        <dd class="mt-1 text-2xl font-bold text-neutral-900">
          ₪{{ fmt(estimate.withCoordination) }}
        </dd>
        <dd class="mt-1 text-xs text-neutral-500">
          לפי המדרגות, מעל ההכנסה העיקרית.
        </dd>
      </div>
      <div class="rounded-xl border border-brand-300 bg-brand-50 p-4">
        <dt class="text-xs font-semibold uppercase tracking-wider text-brand-700">
          הפרש חודשי בניכוי
        </dt>
        <dd class="mt-1 text-2xl font-bold text-brand-800">
          ₪{{ fmt(differenceMonthly) }}
        </dd>
        <dd class="mt-1 text-xs text-brand-700">
          כ-₪{{ fmt(differenceMonthly * 12) }} בשנה.
        </dd>
      </div>
    </dl>

    <p class="mt-4 text-sm font-semibold text-neutral-900">
      {{ verdict }}
    </p>

    <p
      id="form-116-calculator-method"
      class="mt-3 text-xs leading-5 text-neutral-500"
    >
      איך זה מחושב: בלי תיאום, המשלם הנוסף מנכה 47%, השיעור המרבי
      (<a
        :href="sources.guide"
        target="_blank"
        rel="noopener"
        class="underline underline-offset-2"
      >המדריך של רשות המסים לתיאום מס</a>, פרק 1). עם תיאום, ההכנסה הנוספת ממוסה כאילו
      נוספה מעל ההכנסה העיקרית, לפי המדרגות החודשיות ב<a
        :href="sources.booklet"
        target="_blank"
        rel="noopener"
        class="underline underline-offset-2"
      >לוח העזר של רשות המסים לשנת 2026</a> (מעודכן לאפריל 2026), כולל מס יסף של 3% על
      הכנסה חודשית שמעל 60,130 ש"ח. בלי נקודות זיכוי והקלות, ובלי ביטוח לאומי ומס בריאות.
      את שיעור הניכוי בפועל קובעת רשות המסים באישור התיאום. המקורות נבדקו ב-5.11.2026.
      Formy אינה שירות ממשלתי.
    </p>
  </div>
</template>

<script setup>
import {
  TAX_COORDINATION_SOURCES,
  estimateTaxCoordination,
} from '~/lib/tools/tax-coordination.js'

const sources = TAX_COORDINATION_SOURCES

// The default scenario is the worked example on the form-116 page (12,000 main
// + 4,000 additional), so SSR and the client render the same numbers.
const mainMonthly = ref(12000)
const extraMonthly = ref(4000)

const estimate = computed(() => estimateTaxCoordination({
  mainMonthly: mainMonthly.value,
  extraMonthly: extraMonthly.value,
}))

const differenceMonthly = computed(() => Math.max(0, estimate.value.difference))

const verdict = computed(() => {
  if (!(Number(extraMonthly.value) > 0)) {
    return 'הזינו הכנסה ממקור נוסף כדי לראות את ההפרש בניכוי.'
  }
  if (differenceMonthly.value >= 50) {
    return `במצב שהזנתם, עם תיאום מס הניכוי מההכנסה הנוספת צפוי לרדת בכ-₪${fmt(differenceMonthly.value)} בחודש (כ-₪${fmt(differenceMonthly.value * 12)} בשנה).`
  }
  return 'במצב שהזנתם, ההפרש בניכוי קטן, כי ההכנסה הכוללת מגיעה למדרגת מס גבוהה.'
})

// Deterministic thousands separator (avoids locale/ICU differences between
// SSR and client that could cause hydration mismatches).
function fmt(value) {
  return Math.round(Number(value) || 0)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
</script>
