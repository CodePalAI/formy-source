/**
 * /help/summary-totals-and-breakdown: reading totals and grouped totals from
 * the form Summary tab.
 *
 * Sources: client/data/capabilities.js (summary-totals), FormSummary.vue,
 * NumericStatsSummary.vue, NumericBreakdown.vue, FormSummaryService.php,
 * api/config/plans.php (`response_summary`: every tier), and
 * docs/features/response-summary.mdx. Checked 2026-10-18.
 *
 * Drafts saved to continue later count as partial responses here:
 * FormSummary.vue shows the status choice when showsDraftResponses()
 * (lib/forms/save-for-later.js) is true, that is when the form collects
 * partial responses or has saved drafts. Checked 2026-11-10 against the code
 * on branch galtomer-continue-later-and-signed-copies, before it shipped.
 */

export default {
  intro: [
    'לשונית [[forms.show.nav.summary]] נותנת תמונת מצב בלי לייצא: כמה תגובות נכנסו, מה ענו בכל שאלה, ומה הסכום בשדות מספריים. בשדות מספר ובשדות מחושבים מספריים רואים [[forms.stats.summary.sum]], ממוצע, מינימום, מקסימום ומספר תגובות, ומתחת אפשר לפתוח [[forms.stats.summary.breakdown_label]] לפי שדה אחר.',
    'הסיכום זמין בכל המסלולים, כולל Free. הוא מתאים לבדיקה מהירה; כשצריך קובץ עבודה, נוסחאות משלכם או יותר פירוט, מייצאים את התגובות.',
  ],
  before: [
    'לטופס יש תגובות שהושלמו. אם אתם אוספים תגובות חלקיות, או שמשיבים שמרו טיוטה כדי להמשיך אחר כך, אפשר לבחור אם לכלול אותן.',
    'בטופס יש שדה מספר או שדה מחושב מספרי, למשל "סכום" או "סכום כולל מע״מ".',
    'אם רוצים פילוח לפי דירה או סוג תשלום, השדות האלה קיימים בטופס כשדה קצר, בחירה, תיבת סימון, מספר או תאריך.',
  ],
  steps: [
    {
      title: 'פותחים את הסיכום',
      text: 'בעמוד הטופס עוברים ללשונית [[forms.show.nav.summary]]. בראש העמוד בוחרים טווח תאריכים. הטווח נספר לפי יום בלוח השנה של מי שצופה במסך; לבעל טופס בישראל זה שעון ישראל.',
    },
    {
      title: 'בודקים את כרטיסי השאלות',
      text: 'בשאלות בחירה רואים כמה בחרו בכל תשובה. בשדה מספר או שדה מחושב מספרי הכרטיס מתחיל ב[[forms.stats.summary.sum]], ואחריו [[forms.stats.summary.average]], [[forms.stats.summary.minimum]], [[forms.stats.summary.maximum]] ו[[forms.stats.summary.answers_count]].',
    },
    {
      title: 'מבינים מה מוצג בסקאלה ובמשך זמן',
      text: 'סקאלה ומחוון מובילים עם [[forms.stats.summary.average]] ולא מציגים סכום. שדה מחושב של משך זמן מוביל עם [[forms.stats.summary.total_time]], כדי לראות את הזמן הכולל שנאסף.',
    },
    {
      title: 'פותחים פילוח לפי שדה אחר',
      figure: 'summaryBreakdown',
      text: 'בכרטיס המספרי פותחים [[forms.stats.summary.breakdown_label]] ובוחרים שדה כמו "מספר דירה", "סוג תשלום" או [[forms.stats.summary.breakdown_month]]. בטופס ועד בית, למשל, אפשר לראות כמה שולם לפי סוג תשלום או לפי דירה.',
    },
    {
      title: 'קוראים את טבלת הפילוח',
      text: 'הטבלה מציגה עד 10 קבוצות מובילות, את הסכום בכל קבוצה, כמה תגובות נכנסו אליה ואת החלק שלה מהסה״כ. קבוצות נוספות מקופלות לשורת [[forms.stats.summary.breakdown_others]], ותגובות בלי ערך נכנסות ל[[forms.stats.summary.breakdown_empty_group]].',
    },
  ],
  check: [
    'המספר העליון בכרטיס המספרי צריך להתאים לסכום התגובות שנכנסות לטווח התאריכים ולסטטוס שבחרתם.',
    'כשמחליפים פילוח, השורה התחתונה [[forms.stats.summary.sum]] נשארת אותו סכום, ורק החלוקה לקבוצות משתנה.',
    'אם בטווח יש יותר מ-10,000 תגובות, Formy מציגה הודעה שהסיכום חושב על 10,000 התגובות האחרונות בטווח.',
  ],
  problems: [
    {
      problem: 'הסכום לא תואם לאקסל',
      fix: 'בדקו שטווח התאריכים והסטטוס זהים. הסיכום נספר לפי יום באזור הזמן של הצופה, ואילו ייצוא תגובות כותב זמנים ב-UTC. לניתוח חשבונאי מדויק לפי נוסחאות משלכם, ייצאו את התגובות.',
    },
    {
      problem: 'שדה לא מופיע כאפשרות פילוח',
      fix: 'אפשר לפלח לפי [[forms.stats.summary.breakdown_month]], בחירה, בחירה מרובה, תיבת סימון, שדה טקסט קצר, מספר או תאריך לפי חודש. טקסט רב-שורות, שדה סודי ושדות מספר רץ לא מופיעים כפילוח.',
    },
    {
      problem: 'בשאלת סקאלה אין [[forms.stats.summary.sum]]',
      fix: 'סקאלה ומחוון מיועדים למדידה כמו שביעות רצון, ולכן הם מובילים עם ממוצע ומציגים מינימום, מקסימום ומספר תגובות, בלי סכום.',
    },
    {
      problem: 'שורת [[forms.stats.summary.breakdown_others]] מסתירה קבוצות קטנות',
      fix: 'הסיכום מציג עד 10 קבוצות מובילות כדי שהכרטיס יישאר קריא. אם אתם צריכים כל קבוצה בנפרד, ייצאו את התגובות לאקסל או ל-CSV וסכמו שם.',
    },
    {
      problem: 'הכרטיס אומר שהנתונים מוגבלים ל-10,000 תגובות',
      fix: 'זה גבול הסיכום בטווח שבחרתם. צמצמו את טווח התאריכים, או ייצאו את התגובות כדי לעבוד על כל השורות בקובץ.',
    },
  ],
  limits: {
    caption: 'סכומים ופילוחים בלשונית הסיכום',
    headers: ['מה', 'מגבלה'],
    rows: [
      ['מסלולים', 'כל המסלולים, כולל Free'],
      ['שדות עם סכום', 'שדות מספר ושדות מחושבים מספריים. משך זמן מוצג כזמן כולל'],
      ['סקאלה ומחוון', 'ממוצע, מינימום, מקסימום ומספר תגובות; בלי סכום'],
      ['פילוחים', 'חודש תגובה, בחירה, בחירה מרובה, תיבת סימון, טקסט קצר, מספר, ותאריך לפי חודש'],
      ['קבוצות מוצגות', 'עד 10 קבוצות מובילות, ואז "אחרים" ו"(ריק)"'],
      ['תגובות בטווח', 'עד 10,000 התגובות האחרונות בטווח. כשיש יותר, מופיעה הודעה'],
    ],
  },
  cannot: [
    'לייצא את הסיכום עצמו כקובץ. מייצאים את התגובות ובונים סיכום באקסל או במערכת אחרת.',
    'להציג כל קבוצת פילוח כשיש יותר מ-10 קבוצות. קבוצות קטנות מתקפלות ל"אחרים".',
    'לחשב NPS אוטומטי או נוסחה בין כמה תגובות. בשביל זה משתמשים בייצוא.',
    'לכלול יותר מ-10,000 תגובות בכרטיסי הסיכום בטווח אחד.',
  ],
  related: [
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
    { to: '/help/add-calculated-field', label: 'איך מוסיפים שדה מחושב לטופס' },
    { to: '/help/continue-receipt-numbering', label: 'איך ממשיכים מספור מפנקס קבלות קיים' },
    { to: '/help/save-and-continue-later', label: 'איך מאפשרים למשיבים לשמור ולהמשיך אחר כך' },
  ],
}
