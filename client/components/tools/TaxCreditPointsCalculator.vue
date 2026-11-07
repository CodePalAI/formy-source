<template>
  <div
    id="tax-credit-points-calculator"
    class="rounded-2xl border border-brand-200 bg-brand-50/40 p-5 text-start sm:p-7"
  >
    <h2
      id="tax-credit-points-calculator-title"
      class="text-xl font-bold text-neutral-900 sm:text-2xl"
    >
      מחשבון נקודות זיכוי לטופס 101, שנת המס {{ CREDIT_POINTS_YEAR }}
    </h2>
    <p class="mt-2 text-sm leading-6 text-neutral-700">
      המחשבון סופר את נקודות הזיכוי של תושב/ת ישראל ואת הנקודות על ילדים, לפי הטבלה של רשות
      המסים, מראה באילו סעיפים בחלק ח של טופס 101 מבקשים אותן וכמה הן שוות. נקודות אחרות הוא
      לא סופר (הרשימה למטה), והוא אינו ייעוץ מס.
    </p>

    <div class="mt-5 space-y-5">
      <fieldset>
        <legend class="text-sm font-semibold text-neutral-900">
          1. מין
        </legend>
        <div class="mt-2 flex flex-wrap gap-2">
          <label
            v-for="option in GENDER_OPTIONS"
            :key="option.value"
            :class="[
              'cursor-pointer rounded-lg border px-4 py-2 text-sm font-medium transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500',
              gender === option.value
                ? 'border-brand-400 bg-brand-100 text-brand-800'
                : 'border-neutral-300 bg-white text-neutral-700 hover:border-brand-300',
            ]"
          >
            <input
              v-model="gender"
              type="radio"
              name="tcp-gender"
              :value="option.value"
              class="sr-only"
            >
            {{ option.label }}
          </label>
        </div>
        <p class="mt-1 text-xs leading-5 text-neutral-500">
          תושב/ת ישראל מקבל/ת 2 נקודות ועוד רבע נקודה בעד נסיעה לעבודה (2.25), ואישה עוד חצי
          נקודה (2.75).
        </p>
      </fieldset>

      <fieldset>
        <legend class="text-sm font-semibold text-neutral-900">
          2. ילדים, לפי הגיל שימלא להם ב-{{ CREDIT_POINTS_YEAR }}
        </legend>
        <div class="mt-2 grid gap-3 sm:grid-cols-3">
          <div
            v-for="band in CHILD_AGE_BANDS"
            :key="band.key"
          >
            <label
              :for="`tcp-${band.key}`"
              class="block text-xs font-medium text-neutral-700"
            >
              {{ band.label }}
            </label>
            <input
              :id="`tcp-${band.key}`"
              v-model.number="children[band.key]"
              type="number"
              dir="ltr"
              inputmode="numeric"
              min="0"
              max="20"
              step="1"
              class="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-start text-base text-neutral-900 shadow-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
          </div>
        </div>
      </fieldset>

      <fieldset
        v-if="result.childCount > 0"
        class="rounded-xl border border-neutral-200 bg-white p-4"
      >
        <legend class="px-1 text-sm font-semibold text-neutral-900">
          3. השורה שלכם בטבלה של רשות המסים
        </legend>
        <div class="mt-1 space-y-2">
          <label
            v-for="option in ROW_OPTIONS"
            :key="option.value"
            class="flex cursor-pointer items-start gap-2 text-sm leading-6 text-neutral-800"
          >
            <input
              v-model="row"
              type="radio"
              name="tcp-row"
              :value="option.value"
              class="mt-1 h-4 w-4 shrink-0 border-neutral-300 text-brand-600 focus:ring-brand-300"
            >
            <span>
              {{ option.label }}
              <span class="text-neutral-500">(טופס 101, {{ option.items }})</span>
            </span>
          </label>
        </div>
        <p class="mt-2 text-xs leading-5 text-neutral-500">
          בני זוג מאותו המין: מי שמקבל/ת את קצבת הילדים בשורה הראשונה, ובן או בת הזוג בשורה
          השנייה.
        </p>

        <label
          v-if="row === 'row1'"
          class="mt-3 flex items-start gap-2 text-sm leading-6 text-neutral-800"
        >
          <input
            v-model="separated"
            type="checkbox"
            class="mt-1 h-4 w-4 shrink-0 rounded border-neutral-300 text-brand-600 focus:ring-brand-300"
          >
          <span>
            אני חי/ה בנפרד, הילדים בחזקתי, אני מקבל/ת עליהם את קצבת הילדים ואין לי משק בית
            משותף עם אדם אחר: עוד נקודה (סעיף 6).
          </span>
        </label>
        <label
          v-else-if="row === 'row2'"
          class="mt-3 flex items-start gap-2 text-sm leading-6 text-neutral-800"
        >
          <input
            v-model="sharesUpkeep"
            type="checkbox"
            class="mt-1 h-4 w-4 shrink-0 rounded border-neutral-300 text-brand-600 focus:ring-brand-300"
          >
          <span>
            אני חי/ה בנפרד ומשתתף/ת בכלכלת הילדים, שאינם בחזקתי: עוד נקודה (סעיף 10, עם פסק דין
            למזונות).
          </span>
        </label>
        <p
          v-else
          class="mt-3 text-sm leading-6 text-neutral-800"
        >
          להורה יחיד מתווספת נקודה (סעיף 9). אלמן או אלמנה שנישאו שוב כבר לא מקבלים את הנקודות של
          השורה הזאת.
        </p>
      </fieldset>
    </div>

    <dl
      class="mt-6 grid gap-3 sm:grid-cols-3"
      aria-live="polite"
    >
      <div class="rounded-xl border border-brand-300 bg-brand-50 p-4">
        <dt class="text-xs font-semibold text-brand-700">
          נקודות זיכוי
        </dt>
        <dd class="mt-1 text-2xl font-bold text-brand-800">
          {{ formatPoints(result.total) }}
        </dd>
      </div>
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <dt class="text-xs font-semibold text-neutral-500">
          שווי בחודש
        </dt>
        <dd class="mt-1 text-2xl font-bold text-neutral-900">
          ₪{{ formatShekels(result.monthlyValue) }}
        </dd>
        <dd class="mt-1 text-xs text-neutral-500">
          ₪{{ formatShekels(CREDIT_POINT_MONTHLY_VALUE) }} לנקודה
        </dd>
      </div>
      <div class="rounded-xl border border-neutral-200 bg-white p-4">
        <dt class="text-xs font-semibold text-neutral-500">
          שווי בשנה
        </dt>
        <dd class="mt-1 text-2xl font-bold text-neutral-900">
          ₪{{ formatShekels(result.annualValue) }}
        </dd>
        <dd class="mt-1 text-xs text-neutral-500">
          ₪{{ formatShekels(CREDIT_POINT_ANNUAL_VALUE) }} לנקודה
        </dd>
      </div>
    </dl>

    <div class="mt-5 overflow-x-auto rounded-xl border border-neutral-200 bg-white">
      <table class="w-full text-start text-sm">
        <caption class="sr-only">
          פירוט נקודות הזיכוי לפי סעיפי טופס 101
        </caption>
        <thead>
          <tr class="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
            <th
              scope="col"
              class="px-4 py-2 text-start font-semibold"
            >
              מה
            </th>
            <th
              scope="col"
              class="px-4 py-2 text-start font-semibold"
            >
              סעיף בחלק ח
            </th>
            <th
              scope="col"
              class="px-4 py-2 text-start font-semibold"
            >
              נקודות
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="line in breakdown"
            :key="line.key"
            class="border-b border-neutral-100 last:border-0"
          >
            <td class="px-4 py-2 text-neutral-800">
              {{ line.label }}
            </td>
            <td class="px-4 py-2 text-neutral-600">
              {{ line.item }}
            </td>
            <td class="px-4 py-2 font-medium text-neutral-900">
              {{ formatPoints(line.points) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="mt-4 text-sm font-semibold leading-6 text-neutral-900">
      {{ summary }}
    </p>
    <p class="mt-1 text-xs leading-5 text-neutral-500">
      הנקודות מקטינות את המס עד אפס ולא מעבר לו: מי שהמס שלו נמוך משווי הנקודות לא מקבל את
      ההפרש.
    </p>

    <div class="mt-5 rounded-xl border border-neutral-200 bg-neutral-50 p-4">
      <p class="text-sm font-semibold text-neutral-900">
        נקודות שהמחשבון לא סופר
      </p>
      <p class="mt-1 text-sm leading-6 text-neutral-700">
        עלייה (סעיף 4), שירות צבאי או לאומי (14), מילואים כלוחם (16), סיום תואר או לימודי מקצוע
        (15, עם <NuxtLink
          to="/templates/form-119#form-119-tax-credit-points"
          class="font-medium text-brand-700 underline"
        >טופס 119</NuxtLink>), ילד עם מוגבלות (11), בן/בת זוג בלי הכנסה (5), מזונות לבן/בת זוג לשעבר (12)
        וגיל 16 עד 18 (13). התנאים שלהן תלויים בתאריכים ובמסמכים, והם כתובים בחלק ח של טופס 101.
        לרשות המסים יש גם <a
          href="https://secapp.taxes.gov.il/srsimulatorNZ/#/simulator"
          target="_blank"
          rel="noopener nofollow"
          class="font-medium text-brand-700 underline"
        >מחשבון נקודות זיכוי</a> משלה.
      </p>
    </div>

    <p class="mt-3 text-xs leading-5 text-neutral-500">
      לפי <a
        :href="CREDIT_POINTS_SOURCES.childrenTable"
        target="_blank"
        rel="noopener nofollow"
        class="text-brand-700 underline"
      >טבלת נקודות הזיכוי על ילדים של רשות המסים לשנים 2024 עד 2026</a> (עודכנה ב-11.5.2026)
      ולפי שווי נקודה ב-{{ CREDIT_POINTS_YEAR }} ב<a
        :href="CREDIT_POINTS_SOURCES.booklet"
        target="_blank"
        rel="noopener nofollow"
        class="text-brand-700 underline"
      >לוח העזר של רשות המסים לחישוב מס הכנסה ממשכורת</a> (מעודכן לאפריל 2026): ₪242 לחודש. חוק
      ההתייעלות הכלכלית קבע שהסכומים הצמודים למדד לא יעודכנו בשנות המס 2025 עד 2027, ולכן השווי
      לא השתנה מאז 2024. נבדק מול המקורות ב-5 בנובמבר 2026. Formy אינה שירות ממשלתי: המעסיק מנכה
      מס לפי טופס 101, ופקיד השומה מכריע כשיש ספק.
    </p>
  </div>
</template>

<script setup>
// The credit points calculator on /tools/tax-credit-points-calculator and in
// /blog/form-101-explained. The rules, their sources and the known-answer
// tests live in lib/tools/tax-credit-points.js and
// test/unit/tax-credit-points-calculator.test.ts.
import {
  CHILD_AGE_BANDS,
  CHILD_POINT_ROWS,
  CREDIT_POINTS_SOURCES,
  CREDIT_POINTS_YEAR,
  CREDIT_POINT_ANNUAL_VALUE,
  CREDIT_POINT_MONTHLY_VALUE,
  RESIDENT_POINTS,
  creditPoints,
  formatPoints,
  formatShekels,
} from '~/lib/tools/tax-credit-points.js'

const GENDER_OPTIONS = [
  { value: 'woman', label: 'אישה' },
  { value: 'man', label: 'גבר' },
]

const itemsLabel = items => (items.length > 1 ? `סעיפים ${items.join(' ו-')}` : `סעיף ${items[0]}`)

const ROW_OPTIONS = [
  { value: 'row1', label: 'אישה נשואה, או הורה החי בנפרד שהילדים בחזקתו ומקבל עליהם את קצבת הילדים' },
  { value: 'row2', label: 'גבר נשוי, או הורה החי בנפרד שהילדים אינם בחזקתו או שאינו מקבל עליהם את קצבת הילדים' },
  { value: 'row3', label: 'הורה יחיד: ההורה השני נפטר, או שהילד רשום במרשם האוכלוסין בלי פרטי ההורה השני' },
].map(option => ({ ...option, items: itemsLabel(CHILD_POINT_ROWS[option.value].form101Items) }))

// A fixed first state, so the server and the browser render the same numbers:
// a woman with one child aged 1 to 2.
const gender = ref('woman')
const chosenRow = ref(null)
const separated = ref(false)
const sharesUpkeep = ref(false)
const children = ref({ born: 0, age1to2: 1, age3: 0, age4to5: 0, age6to17: 0, age18: 0 })

// Until the reader picks a row, it follows the gender: a married woman is in
// row 1 and a married man in row 2.
const row = computed({
  get: () => chosenRow.value ?? (gender.value === 'man' ? 'row2' : 'row1'),
  set: (value) => { chosenRow.value = value },
})

const result = computed(() => creditPoints({
  gender: gender.value,
  row: row.value,
  children: children.value,
  separated: separated.value,
  sharesUpkeep: sharesUpkeep.value,
}))

const childItems = computed(() => result.value.form101Items.join(' ו-'))

const breakdown = computed(() => {
  const lines = [{ key: 'resident', label: 'תושב/ת ישראל: 2 נקודות, ועוד רבע בעד נסיעה לעבודה', item: '1', points: RESIDENT_POINTS.man }]
  if (gender.value === 'woman') {
    lines.push({ key: 'woman', label: 'אישה: חצי נקודה', item: 'לפי המין בחלק ב', points: RESIDENT_POINTS.woman - RESIDENT_POINTS.man })
  }
  for (const line of result.value.childLines) {
    lines.push({
      key: line.key,
      label: `ילדים, ${line.label}: ${line.count} × ${formatPoints(line.perChild)}`,
      item: childItems.value,
      points: line.points,
    })
  }
  if (result.value.extra) {
    lines.push({ key: 'extra', label: result.value.extra.label, item: String(result.value.extra.form101Item), points: result.value.extra.points })
  }
  lines.push({ key: 'total', label: 'סך הכול', item: '', points: result.value.total })
  return lines
})

const hebrewList = (values) => {
  if (values.length < 2) return values.join('')
  return `${values.slice(0, -1).join(', ')} ו-${values[values.length - 1]}`
}

const summary = computed(() => {
  const items = [1, ...(result.value.childCount ? result.value.form101Items : [])]
  if (result.value.extra) items.push(result.value.extra.form101Item)
  const sorted = [...new Set(items)].sort((a, b) => a - b)
  const where = sorted.length > 1 ? `בסעיפים ${hebrewList(sorted)}` : `בסעיף ${sorted[0]}`
  return `לפי מה שסימנתם: ${formatPoints(result.value.total)} נקודות זיכוי, ששוות ₪${formatShekels(result.value.monthlyValue)} בחודש (₪${formatShekels(result.value.annualValue)} בשנה). מבקשים אותן אצל המעסיק בטופס 101, ${where} בחלק ח.`
})
</script>
