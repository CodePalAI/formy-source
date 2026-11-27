/**
 * /help/add-calculated-field: adding a calculated field that works out a
 * total (here: area × price per square metre, plus VAT).
 *
 * Sources: client/data/seo/calculated-fields.js (labels pinned by its page
 * test to he.json; operators and functions run through Formy's evaluator),
 * ComputedFieldOptions.vue (the editor warnings quoted below),
 * ComputedFieldResolver.php (50 per form, 1,024 characters, the server
 * recalculates), the manifest entry calculated-fields, and the live switch
 * computed_fields (true on 2026-10-17). VAT: Israel Tax Authority,
 * https://www.gov.il/he/pages/vat-history (updated 26.12.2024).
 * Checked 2026-10-17.
 */

import { FALLBACK_PLAN_MATRIX } from '../../../lib/billing/plan-matrix.js'

const freeFields = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form

export default {
  intro: [
    'ב-Formy שדה מחושב מחשב מספר מתוך תשובות אחרות בזמן שממלאים את הטופס: מחיר כפול כמות, מע״מ, הנחה, ציון או משך זמן. המשיב רואה את התוצאה מתעדכנת, ו-Formy מחשבת אותה שוב בשרת כשהטופס נשלח, כך שהתוצאה שנשמרת היא זו שחושבה ולא מה שהדפדפן הציג.',
    `שדות מחושבים זמינים בכל המסלולים, עד 50 בטופס. ב-Free הם נספרים במגבלה של ${freeFields} שאלות לטופס.`,
  ],
  before: [
    'בטופס כבר יש שדות מסוג [[block.number]] שהחישוב יקרא מהם, למשל "שטח במ״ר" ו"מחיר למ״ר".',
    'החליטו מה החישוב צריך להחזיר ואם המשיב צריך לראות אותו. אפשר גם להסתיר את התוצאה ולשמור אותה רק בתגובה.',
    'הדוגמה במדריך: הצעת מחיר לניקיון, שבה התוצאה היא שטח כפול מחיר למ״ר, ועוד 18% מע״מ.',
  ],
  steps: [
    {
      title: 'מוסיפים את השדה',
      text: 'בעורך לוחצים [[editor.field_panel.add_field]] ובוחרים [[block.computed]] מתוך [[editor.field_panel.input_fields]]. נותנים לשדה את השם שהמשיב יראה, למשל "סכום לפני מע״מ".',
    },
    {
      title: 'בוחרים את סוג החישוב',
      text: 'ברשימה [[editor.field_options.computed.mode_label]] בוחרים [[editor.field_options.computed.mode_number]]. שתי האפשרויות האחרות מיועדות לתאריכים: [[editor.field_options.computed.mode_time]] ו[[editor.field_options.computed.mode_date_part]].',
    },
    {
      title: 'בוחרים פעולה ושדות',
      figure: 'calcEditor',
      text: 'ברשימה [[editor.field_options.computed.calculation_label]] בוחרים [[editor.field_options.computed.calculation_product]], ואז לוחצים [[editor.field_options.computed.insert_reference]] פעמיים: פעם לשטח ופעם למחיר למ״ר.',
      note: 'סכום, הפרש, ממוצע ומכפלה נבנים כך, בלי לכתוב נוסחה.',
    },
    {
      title: 'מוסיפים שדה שני לסכום הכולל, עם נוסחה',
      text: 'מוסיפים עוד [[block.computed]] בשם "סה״כ כולל מע״מ". פותחים [[editor.field_options.computed.advanced_label]], לוחצים [[editor.field_options.computed.switch_to_formula]], ובשדה [[editor.field_options.computed.formula_label]] כותבים `ROUND({סכום לפני מע״מ} * 1.18, 2)`. את ההפניה לשדה מכניסים עם [[editor.field_options.computed.insert_reference]], והיא מופיעה בנוסחה כמזהה בסוגריים מסולסלים.',
      note: 'בנוסחה אפשר להשתמש ב-+, -, *, /, סוגריים, ובפונקציות ROUND,‏ CEIL,‏ FLOOR,‏ ABS,‏ MIN,‏ MAX,‏ MONTH,‏ YEAR ו-DAY. אפשר גם ללחוץ [[editor.field_options.computed.ai_button]] ולתאר את החישוב במילים.',
    },
    {
      title: 'קובעים איך התוצאה תיראה',
      text: 'בשדה [[editor.field_options.computed.template_label]] כותבים למשל `סה״כ לתשלום: {value} ₪`, וברשימה [[editor.field_options.computed.display_style_label]] בוחרים [[editor.field_options.computed.display_style_text]] או [[editor.field_options.computed.display_style_input]]. כדי שהמשיב לא יראה את החישוב, בוחרים ב[[editor.field_state.label]] את [[editor.field_state.hidden]].',
    },
    {
      title: 'בודקים בתצוגה המקדימה ושומרים',
      text: 'ממלאים את הטופס בתצוגה המקדימה של העורך: 40 מ״ר ו-12 ₪ למ״ר צריכים להחזיר 480 לפני מע״מ ו-566.4 כולל מע״מ. אם התוצאה נכונה, שומרים ומפרסמים.',
    },
  ],
  check: [
    'בטופס עצמו התוצאה מתעדכנת בכל פעם שמשנים מספר. כל עוד אחד השדות שהחישוב קורא ריק, גם התוצאה ריקה.',
    'בכל תגובה נשמרת התוצאה שהשרת חישב. היא מופיעה בטבלת התגובות, במייל, ב-PDF, בייצוא וב-Google Sheets, כמו כל תשובה אחרת.',
    'Formy לא מעצבת מספרים: התוצאה תופיע כ-566.4, בלי מפריד אלפים ובלי אפס בסוף. טקסט כמו ₪ מוסיפים במשפט העוטף.',
  ],
  checkFigures: ['calcRespondent'],
  problems: [
    {
      problem: 'מופיע [[editor.field_options.computed.warning_no_formula]]',
      fix: 'עוד לא נבחרו פעולה ושדות, או שהנוסחה ריקה. השלימו את השלבים 3 או 4.',
    },
    {
      problem: 'מופיע [[editor.field_options.computed.warning_not_evaluable]]',
      fix: 'בנוסחה יש משהו ש-Formy לא מחשבת: IF, השוואה כמו > או =, טקסט, סימן אחוז או פונקציה שלא ברשימה, כמו SUM. במקום 18% כותבים `* 1.18` או `* 0.18`, ובמקום SUM מחברים עם +.',
    },
    {
      problem: 'כתוב שההפניות לא תואמות לאף שדה בטופס',
      fix: 'הנוסחה מפנה לשדה שנמחק או שהמזהה שלו הוקלד ידנית ולא נכון. מחקו את ההפניה והכניסו אותה מחדש עם [[editor.field_options.computed.insert_reference]].',
    },
    {
      problem: 'מופיע [[editor.field_options.computed.warning_self_reference]]',
      fix: 'הנוסחה של השדה כוללת את השדה עצמו. הסירו את ההפניה הזו.',
    },
    {
      problem: 'מופיע [[editor.field_options.computed.warning_cycle]]',
      fix: 'שני שדות מחושבים (או יותר) מפנים זה לזה. החליטו מי מחשב ממי, והסירו את ההפניה שסוגרת את המעגל.',
    },
    {
      problem: 'מופיע [[editor.field_options.computed.error_length]]',
      fix: 'נוסחה מוגבלת ל-1,024 תווים, כולל המזהים של השדות. פצלו את החישוב לכמה שדות מחושבים של חישובי ביניים.',
    },
    {
      problem: 'התוצאה מופיעה עם הרבה ספרות אחרי הנקודה',
      fix: 'עטפו את החישוב ב-`ROUND(…, 2)`, כמו בשלב 4. חילוק באפס, אגב, משאיר את התוצאה ריקה ולא מציג שגיאה.',
    },
  ],
  limits: {
    caption: 'מגבלות של שדה מחושב, בכל המסלולים',
    headers: ['מה', 'מגבלה'],
    rows: [
      ['מסלולים', 'כל המסלולים, כולל Free'],
      ['שדות מחושבים בטופס', 'עד 50, כולל ערכים מחושבים בתוך רשימות פריטים'],
      ['אורך נוסחה', 'עד 1,024 תווים'],
      ['שרשרת חישובים שתלויים זה בזה', 'עד 16 שדות'],
      ['עיגול', 'ROUND עד 10 ספרות אחרי הנקודה'],
      ['שאלות בטופס ב-Free', `עד ${freeFields}, כולל שדות מחושבים`],
    ],
  },
  limitNotes: [
    'שיעור המע״מ בישראל הוא 18% מ-1 בינואר 2025, לפי [רשות המסים](https://www.gov.il/he/pages/vat-history). Formy לא מעדכנת את המספר בנוסחה לבד: אם השיעור ישתנה, מעדכנים את הטופס.',
  ],
  cannot: [
    'תנאים (IF), השוואות וטקסט בתוך נוסחה.',
    'חישוב על פני כמה תגובות, כמו סכום כל ההזמנות. את זה עושים בייצוא או ב-Google Sheets.',
    'חישוב שקורא רשימת פריטים שלמה. בכל פריט אפשר להוסיף ערך מחושב משלו, ואת הסכום של כל הפריטים הרשימה מציגה בעצמה. רשימת פריטים זמינה ממסלול Basic.',
    'לגבות את הסכום בטופס או להפיק חשבונית. הסכום נשמר בתגובה כנתון.',
    'לשמור את הנוסחה בסוד: גם כשהתוצאה מוסתרת, הנוסחה נשלחת לדפדפן עם הטופס.',
  ],
  related: [
    { to: '/help/add-item-rows', label: 'איך מוסיפים לטופס רשימת פריטים' },
    { to: '/help/add-conditional-logic', label: 'איך מוסיפים לוגיקה מותנית לטופס' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
  ],
}
