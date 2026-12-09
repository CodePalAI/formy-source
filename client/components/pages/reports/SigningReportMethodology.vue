<template>
  <section id="methodology" class="mt-16 scroll-mt-24" aria-labelledby="methodology-heading">
    <h2 id="methodology-heading" class="text-balance text-2xl font-semibold leading-9 text-ink-950">
      שיטה: איך נאספו הנתונים
    </h2>
    <p class="mt-4 text-base leading-8 text-ink-700">
      כל המספרים בעמוד הזה הם סיכומים שחושבו מרשומות המערכת של Formy (formy.co.il), בתקופה
      שבין {{ fromLabel }} ל-{{ toLabel }} לפי שעון ישראל. השליפה רצה ב-{{ generatedLabel }}, בשאילתת קריאה
      בלבד שמחשבת סיכומים ולא מוציאה אף רשומה בודדת. לא נעשתה הערכה, השלמה או אקסטרפולציה: נתון שלא
      עמד בכללי הפרסום מוסתר, ולא מוחלף במספר אחר.
    </p>

    <h3 class="mt-8 text-lg font-semibold text-ink-900">
      הגדרות
    </h3>
    <dl class="mt-3 space-y-4 text-base leading-8 text-ink-700">
      <div>
        <dt class="font-semibold text-ink-900">חתימה בתוך טופס</dt>
        <dd>תשובה שהושלמה ונשמרה כחתומה: מי שמילא את הטופס חתם בשדה החתימה שבו. המועד הוא זמן השרת שבו נרשמה החתימה, וכל חתימה נספרת בתקופה שבה נחתמה, גם אם הטופס התחיל להתמלא לפניה.</dd>
      </div>
      <div>
        <dt class="font-semibold text-ink-900">חתימה בסבב חתימות</dt>
        <dd>משתתף בשלב מסוג "חתימה" בסבב חתימות, שאישר וחתם. המועד הוא זמן השרת של ההחלטה. שלבי אישור, אישור קריאה והעתק לא נספרים כחתימה.</dd>
      </div>
      <div>
        <dt class="font-semibold text-ink-900">מכשיר</dt>
        <dd>
          סיווג של מזהה הדפדפן (User-Agent) שנשמר עם החתימה, באותו מסווג שבו Formy מציגה לבעלי טפסים את
          סטטיסטיקת הצפיות שלהם. המזהה סווג בזיכרון ולא נשמר בתוצאות. Safari באייפד מציג את עצמו בדרך
          כלל כמחשב Mac, ולכן אין בדוח עמודה נפרדת לטאבלטים.
        </dd>
      </div>
      <div>
        <dt class="font-semibold text-ink-900">זמן עד חתימה</dt>
        <dd>
          בסבבי חתימות בלבד: מהרגע שבו נשלחה ההזמנה לשלב ועד החתימה. "מפתיחה לחתימה" נמדד מהפתיחה
          הראשונה של הקישור. "משך סבב" נמדד מתחילת הסבב ועד שהושלם השלב האחרון בו, בסבבים שהושלמו;
          השלב האחרון יכול להיות גם אישור או אישור קריאה. רבעונים: 25% מהחתימות נחתמו מהר יותר מהרבעון
          התחתון, ו-75% מהר יותר מהרבעון העליון.
        </dd>
      </div>
      <div>
        <dt class="font-semibold text-ink-900">טפסים ותבניות</dt>
        <dd>
          טפסים שנוצרו בתקופה, ושנרשם בעת היצירה אם התחילו מתבנית ציבורית של Formy. הרישום הזה קיים
          מ-5 בספטמבר 2026, ונספר רק טופס שיצר בעל סביבת העבודה בעצמו. בטבלת התבניות נספרות סביבות
          עבודה, לא טפסים, ומופיעות בה רק תבניות שעדיין ציבוריות; תבנית שהוסרה מאז נספרת רק בשורה
          "התחילו מתבנית ציבורית של Formy".
        </dd>
      </div>
    </dl>

    <h3 class="mt-8 text-lg font-semibold text-ink-900">
      מי נכלל ומי לא
    </h3>
    <ul class="mt-3 list-disc space-y-2 ps-6 text-base leading-8 text-ink-700">
      <li>לא נכללו סביבות עבודה של צוות Formy, של חשבונות חסומים ושל דומיינים פנימיים ודומייני דוגמה.</li>
      <li>
        לא נכללו טפסים שבפח, טפסים במצב "שאלון מוגן", שבעליהם ביקשו לצמצם את איסוף המידע, וטפסים שהמצב הזה
        הופעל או בוטל בהם אי פעם לפי יומן הפעילות (שנשמר שנה), כדי שתשובות מתקופה מוגנת לא ייספרו.
      </li>
      <li>תשובות שנמחקו, בידי בעל הטופס או במחיקה האוטומטית לפי תקופת השמירה שהגדיר, כבר אינן במערכת ולכן אינן בנתונים.</li>
      <li>אין דרך להבחין בין חתימת ניסיון של בעל טופס לבין חתימה של לקוח שלו, ולכן שתיהן נספרות.</li>
      <li>חתימות מלפני שהמערכת התחילה לשמור את מזהה הדפדפן (חתימה בתוך טופס: יוני 2026; סבבי חתימות: אוגוסט 2026) מופיעות כ"לא ידוע".</li>
    </ul>

    <h3 class="mt-8 text-lg font-semibold text-ink-900">
      כללי פרסום
    </h3>
    <p class="mt-3 text-base leading-8 text-ink-700">
      כל תא שמתפרסם בדוח מבוסס על {{ rules.minWorkspaces }} סביבות עבודה לפחות ועל {{ rules.minEvents }} אירועים לפחות, ואף סביבת
      עבודה אחת לא תורמת לו יותר מ-{{ rules.maxShare }}. תא שלא עומד בכללים מוסתר. כשאפשר היה לחשב תא מוסתר
      בחיסור מהסך הכול, הוסתר גם התא הקטן הבא, והסכום של שניהם מוצג יחד בשורה "אחר, מאוחד". טבלאות המכשיר לפי סוג
      החתימה מתפרסמות רק יחד ורק כשאף אחת מהן לא מסתירה תא, כי יחד עם טבלת כל החתימות אפשר היה לחשב בחיסור את מה
      שהוסתר.
      {{ suppressedSentence }}
    </p>
    <details v-if="suppressed.length" class="mt-3 rounded-xl border border-ink-100 bg-white p-4 text-sm text-ink-700">
      <summary class="cursor-pointer font-semibold text-ink-900">
        רשימת התאים שהוסתרו
      </summary>
      <ul class="mt-3 space-y-1">
        <li v-for="(entry, index) in suppressed" :key="index">
          {{ entryLabel(entry) }}: {{ reasonLabel(entry.reason) }}<template v-if="entry.cells"> ({{ formatCount(entry.cells) }} שורות)</template>
        </li>
      </ul>
    </details>

    <h3 class="mt-8 text-lg font-semibold text-ink-900">
      מגבלות
    </h3>
    <ul class="mt-3 list-disc space-y-2 ps-6 text-base leading-8 text-ink-700">
      <li>
        הנתונים מתארים את מי שמשתמש ב-Formy, לא את כלל העסקים בישראל. הממשק של Formy בעברית בלבד והיא נמכרת
        בישראל, אבל המערכת לא שומרת היכן העסק נמצא.
      </li>
      <li>"עסק" בדוח הוא סביבת עבודה ב-Formy. עסק אחד יכול להחזיק יותר מסביבת עבודה אחת.</li>
      <li>המכשיר נגזר ממזהה הדפדפן, שהדפדפן עצמו קובע ושאפשר לשנות. זה סיווג, לא מדידה של המסך.</li>
      <li>השיעורים מעוגלים לעשירית האחוז, ולכן סכום של טבלה יכול לצאת מעט מעל 100% או מתחתיו.</li>
    </ul>

    <h3 class="mt-8 text-lg font-semibold text-ink-900">
      פרטיות
    </h3>
    <p class="mt-3 text-base leading-8 text-ink-700">
      חושבו רק סיכומים. לא נקראו תשובות, חתימות, שמות, כתובות מייל, מספרי טלפון, כתובות IP, כתובות של
      טפסים או שמות של טפסים, ואין בדוח שום פירוט לפי עסק. מזהה הדפדפן של כל חתימה נקרא רק כדי לסווג את סוג
      המכשיר, בתוך השליפה עצמה; הוא לא נשמר ולא פורסם. {{ privacyBasis }}
      הפרטים המלאים במדיניות הפרטיות:
      <NuxtLink to="/privacy-policy" class="text-brand-700 underline-offset-4 hover:underline">מדיניות הפרטיות של Formy</NuxtLink>.
    </p>
  </section>
</template>

<script setup>
// The methodology of a signing data report: definitions, inclusion and
// exclusion, the publication rules and the suppressed cells, the limits and
// the privacy basis. Everything dated or counted comes from the dataset or
// its registry entry (data/reports/index.js); docs/reports/signing-report-methodology.md
// is the same text for reviewers.
import { computed } from 'vue'
import { METRIC_TITLES, SUPPRESSION_REASON_LABELS, cellLabel, formatCount, formatDay, lastDayOf } from '~/lib/reports/signing-report.js'

const props = defineProps({
  dataset: { type: Object, required: true },
  privacyBasis: { type: String, required: true },
})

const fromLabel = computed(() => formatDay(props.dataset.period.from))
const toLabel = computed(() => formatDay(lastDayOf(props.dataset.period)))
const generatedLabel = computed(() => formatDay(props.dataset.generated_at.slice(0, 10)))
const rules = computed(() => ({
  minWorkspaces: formatCount(props.dataset.cohort_rules.min_workspaces),
  minEvents: formatCount(props.dataset.cohort_rules.min_events),
  maxShare: `${Math.round(props.dataset.cohort_rules.max_workspace_share * 100)}%`,
}))
const suppressed = computed(() => props.dataset.suppressed || [])
// A template table's hidden rows are one entry with their count.
const suppressedSentence = computed(() => {
  const count = suppressed.value.reduce((sum, entry) => sum + (entry.cells ?? 1), 0)
  if (count === 0) return 'בתקופה הזו לא הוסתר אף תא.'
  if (count === 1) return 'בתקופה הזו הוסתר תא אחד.'
  return `בתקופה הזו הוסתרו ${formatCount(count)} תאים.`
})
const reasonLabel = (reason) => SUPPRESSION_REASON_LABELS[reason] ?? reason
// "כל החתימות לפי מכשיר: מכשיר אחר", or the whole table; hidden template rows
// are counted, never named.
const entryLabel = (entry) => {
  const title = METRIC_TITLES[entry.metric] ?? entry.metric
  if (entry.key === '*') return `${title} (כל הטבלה)`
  if (entry.key === 'other') return `${title}: שורות שלא הוצגו`
  return `${title}: ${cellLabel(entry.metric, entry.key)}`
}
</script>
