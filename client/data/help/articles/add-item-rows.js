/**
 * /help/add-item-rows: adding an item list (רשימת פריטים) that respondents
 * extend themselves, one item per participant, product or expense line.
 *
 * Sources: client/data/seo/repeatable-items.js (labels pinned by its page
 * test to he.json; RepeaterSchema limits), api/app/Service/Forms/RepeaterSchema.php
 * (ALLOWED_CHILD_TYPES, 10 fields per item, 100 items, default 20, 1,000
 * cells, 1MB), api/config/plans.php (repeatable_groups: Basic and above), the
 * manifest entries repeatable-group and item-rows, and the live flag
 * repeatable_groups (true on 2026-10-17). Checked 2026-10-17.
 */

import { planRows } from '../../../lib/help/plans.js'

export default {
  intro: [
    'ב-Formy רשימת פריטים היא שדה שהמשיב מוסיף לו פריטים בעצמו, אחד אחרי השני: משתתפים ברישום קבוצתי, מוצרים בהזמנה או סעיפים בדוח הוצאות. כל פריט כולל את אותם שדות, והמשיב לוחץ על כפתור כדי להוסיף עוד אחד.',
    'רשימת פריטים זמינה ממסלול Basic: עד 10 שדות בכל פריט ועד 100 פריטים בתגובה אחת. ב-Google Sheets אפשר לקבל שורה נפרדת לכל פריט.',
  ],
  before: [
    'המסלול הוא Basic או גבוה ממנו. ב-Free וב-Lite הבלוק מופיע בעורך עם התג [[plan_limits.plan_labels.basic]].',
    'החליטו מה יופיע בכל פריט. בדוגמה של המדריך, רישום קבוצתי לסדנה, לכל משתתף יש שם מלא, אימייל ובחירת ארוחה.',
    'בתוך פריט אפשר שדות טקסט, מספר, בחירה מרשימה, תאריך, אימייל, טלפון, תיבת סימון, קישור וערך מחושב. העלאת קובץ, חתימה ורשימה בתוך רשימה לא נתמכות בתוך פריט.',
  ],
  steps: [
    {
      title: 'מוסיפים את הבלוק',
      text: 'בעורך לוחצים [[editor.field_panel.add_field]] ובוחרים [[block.repeater]].',
    },
    {
      title: 'בוחרים נקודת התחלה',
      text: 'תחת [[editor.field_options.repeater.starter_prompt]] בוחרים [[editor.field_options.repeater.starter.participants]], שמוסיף שם מלא ואימייל. יש גם [[editor.field_options.repeater.starter.category_amount]] לדוח הוצאות ו[[editor.field_options.repeater.starter.blank]]. אפשר לשנות או למחוק כל שדה שנוסף.',
    },
    {
      title: 'מוסיפים שדות לכל פריט',
      text: 'תחת [[editor.field_options.repeater.fields_title]] לוחצים [[editor.field_options.repeater.add_field]] ומוסיפים, למשל, שדה בחירה "ארוחה" עם האפשרויות רגילה, צמחונית וטבעונית. לכל שדה אפשר לסמן [[editor.field_options.repeater.child_required]].',
      note: 'מחיר כפול כמות בכל שורה? מוסיפים לפריט [[editor.field_options.repeater.child_types.computed]], כמו ב[מדריך לשדה מחושב](/help/add-calculated-field).',
    },
    {
      title: 'קובעים כמה פריטים אפשר להוסיף',
      text: 'תחת [[editor.field_options.repeater.limits_title]] קובעים [[editor.field_options.repeater.min_entries]] ו[[editor.field_options.repeater.max_entries]]. ברירת המחדל היא עד 20 פריטים, ואפשר להעלות עד 100.',
      note: 'המינימום חל רק אם מילאו לפחות פריט אחד, אלא אם הרשימה מסומנת כחובה.',
    },
    {
      title: 'כותבים את הכפתורים בשפה של הטופס',
      figure: 'itemsEditor',
      text: 'בשדות [[editor.field_options.repeater.add_label]] ו[[editor.field_options.repeater.entry_label]] כותבים למשל "הוספת משתתף" ו"משתתף", במקום ברירת המחדל [[forms.repeaterInput.add]] ו[[forms.repeaterInput.entry]].',
    },
    {
      title: 'אם צריך סכום, מפעילים סיכום',
      text: 'בטופס עם סכומים, [[editor.field_options.repeater.totals_enabled]] מציג למשיב סכום מתעדכן של שדה מספר בפריטים. [[editor.field_options.repeater.total_must_equal]] חוסם את השליחה עד שסכום הפריטים שווה לשדה אחר בטופס, למשל סכום החשבונית.',
    },
    {
      title: 'בודקים בתצוגה המקדימה ומפרסמים',
      text: 'בתצוגה המקדימה של העורך מוסיפים שני פריטים, מוחקים אחד ומחזירים אותו עם [[forms.repeaterInput.undo]]. אם הכול עובד, שומרים ומפרסמים.',
    },
  ],
  check: [
    'המשיב רואה את הפריט הראשון ואת הכפתור שכתבתם להוספת פריט. כשמגיעים למקסימום, כפתור ההוספה מושבת ומופיעה ההודעה "הגעת למספר הפריטים המרבי" ולצדה המספר.',
    'בטבלת התגובות, במייל, ב-PDF ובייצוא, כל הפריטים של תגובה מופיעים יחד.',
    'כדי לקבל שורה לכל משתתף ב-Google Sheets, יוצרים חיבור חדש ובוחרים בשאלה [[integrations.google_sheets.row_mode_label]] את [[integrations.google_sheets.row_mode_items]]. גם בייצוא ל-Excel או ל-CSV אפשר לבחור תחת [[editor.export.rows_summary]] שורה לכל פריט.',
  ],
  checkFigures: ['itemsRespondent'],
  problems: [
    {
      problem: 'בחירה בבלוק פותחת את [[plan_limits.scenarios.repeatable_groups.title]]',
      fix: 'המסלול שלכם הוא Free או Lite. רשימת פריטים זמינה ממסלול Basic. רשימה שכבר נמצאת בטופס ממשיכה לקבל תגובות גם אחרי מעבר למסלול נמוך יותר, אבל אי אפשר להוסיף רשימה חדשה.',
    },
    {
      problem: 'אי אפשר להוסיף עוד שדה לפריט',
      fix: 'הגעתם ל-10 שדות בפריט. פצלו את הרשימה לשתיים, או העבירו שדות שלא משתנים מפריט לפריט אל מחוץ לרשימה.',
    },
    {
      problem: 'אין אפשרות להוסיף לפריט העלאת קובץ או חתימה',
      fix: 'שדות כאלה לא נתמכים בתוך פריט. הוסיפו אותם לטופס מחוץ לרשימה, למשל העלאה אחת של כל המסמכים.',
    },
    {
      problem: 'הגיליון מקבל שורה אחת לכל תגובה, ולא לכל פריט',
      fix: 'את המבנה בוחרים כשיוצרים את החיבור ל-Google Sheets, ואי אפשר לשנות אותו אחר כך. צרו חיבור חדש עם [[integrations.google_sheets.row_mode_items]]. הוא כותב ללשונית חדשה בגיליון.',
    },
    {
      problem: 'המשיב לא מצליח לשלוח, והסיכום מציג כמה נשאר לחלוקה',
      fix: 'הפעלתם [[editor.field_options.repeater.total_must_equal]], וסכום הפריטים עדיין לא שווה לשדה שבחרתם. המשיב צריך לתקן את הסכומים, או שתכבו את האפשרות.',
    },
  ],
  limits: {
    caption: 'רשימת פריטים לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'רשימת פריטים'],
    rows: planRows([(tier) => (tier.features.repeatable_groups ? 'כלולה' : 'לא כלולה')]),
  },
  limitNotes: [
    'בכל המסלולים שכוללים אותה: עד 10 שדות בפריט, עד 100 פריטים בתגובה (ברירת המחדל 20), ועד 1,000 תאים ו-1MB לכל הרשימות בתגובה אחת.',
  ],
  cannot: [
    'להוסיף לפריט העלאת קובץ, חתימה או תשלום.',
    'לשים רשימה בתוך רשימה.',
    'לשנות את מבנה השורות בחיבור Google Sheets קיים.',
    'לחשב בשדה רגיל בטופס ערך מתוך פריט מסוים. החישוב נעשה בתוך כל פריט, והסיכום של כל הפריטים מוצג ברשימה עצמה.',
  ],
  related: [
    { to: '/help/add-calculated-field', label: 'איך מוסיפים שדה מחושב לטופס' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
    { to: '/help/connect-google-drive', label: 'איך מחברים טופס ל-Google Drive' },
    { to: '/help/form-password-and-closing-date', label: 'איך מגדירים לטופס סיסמה ותאריך סגירה' },
  ],
}
