/**
 * /help/export-responses-to-excel: downloading a form's responses as an
 * Excel (XLSX) or CSV file, and opening it so Hebrew, phone numbers and
 * times come out right.
 *
 * Sources: client/data/seo/responses-and-exports.js (labels pinned by its page
 * test; FormExportService 1,000-response threshold, ExportFormSubmissionsJob
 * 15 minutes, SubmissionExportWriter: BOM, RTL sheet, frozen header,
 * autoFilter, 250,000 cells, UTC times, file links valid 24 hours), the
 * manifest entries responses-view and responses-export, and
 * api/config/plans.php (export on every plan). Checked 2026-10-17.
 */

export default {
  intro: [
    'ב-Formy מייצאים תשובות לאקסל מלשונית התגובות של הטופס: בוחרים אילו תגובות ואילו שדות, ומקבלים קובץ Excel מימין לשמאל, עם שורת כותרות קבועה וסינון בכל עמודה. אותו חלון מייצא גם CSV, JSON, וקובצי ZIP עם PDF לכל תגובה או עם הקבצים שהועלו.',
    'הייצוא זמין בכל המסלולים, כולל Free. עד 1,000 תגובות הקובץ יורד מיד, ומעבר לזה הוא מוכן ברקע.',
  ],
  before: [
    'יש לכם גישה לטופס בסביבת העבודה.',
    'אם צריך רק חלק מהתגובות, כדאי לחפש או לסנן בטבלה לפני הייצוא.',
    'השעות בקובץ כתובות בשעון UTC, לא בשעון ישראל. פרטים בהמשך.',
  ],
  steps: [
    {
      title: 'פותחים את התגובות',
      text: 'ברשימת הטפסים פותחים את הטופס ועוברים ללשונית [[forms.show.nav.submissions]].',
    },
    {
      title: 'פותחים את חלון הייצוא',
      figure: 'responsesTable',
      text: 'לוחצים [[editor.export.button]] מעל הטבלה. כדי לייצא רק שורות מסוימות, מסמנים אותן ולוחצים [[forms.submissions.export_selected]] בפס שמופיע. נפתח החלון [[editor.export.title]].',
    },
    {
      title: 'בוחרים אילו תגובות',
      text: 'תחת [[editor.export.scope]] בוחרים [[editor.export.scope_all]], ואם חיפשתם, סיננתם או סימנתם שורות, גם [[editor.export.scope_filtered]] או [[editor.export.scope_selected]]. ליד כל אפשרות כתוב כמה תגובות היא כוללת.',
    },
    {
      title: 'בוחרים Excel',
      text: 'תחת [[editor.export.format]] משאירים את ברירת המחדל, [[editor.export.formats.xlsx]]. [[editor.export.formats.csv]] מתאימה בעיקר לייבוא למערכת אחרת.',
    },
    {
      title: 'בוחרים שדות',
      figure: 'exportDialog',
      text: 'תחת [[editor.export.columns_summary]] בוחרים [[editor.export.columns_all]], [[editor.export.columns_visible]] או [[editor.export.columns_custom]]. בטופס עם רשימת פריטים בוחרים גם [[editor.export.rows_summary]]: [[editor.export.rows_response]] או שורה לכל פריט ברשימה.',
    },
    {
      title: 'מורידים',
      text: 'לוחצים על הכפתור בתחתית החלון, שכתוב בו כמה תגובות ייכללו. בייצוא גדול החלון מציג אחוזים, וכשמופיע [[editor.export.completed_title]] ההורדה מתחילה לבד. אם לא, לוחצים [[editor.export.download_again]].',
      note: 'בייצוא גדול כתוב בחלון: [[editor.export.background_help]] הקובץ לא נשלח במייל.',
    },
  ],
  check: [
    'הקובץ נפתח ב-Excel מימין לשמאל, עם עמודה לכל שדה ושורה לכל תגובה. העמודה הראשונה, `id`, היא מזהה קצר של התגובה.',
    'מספרים, דירוגים וסקאלות נכתבים כמספרים, אז אפשר לסכם עמודה. טלפון, מספר זהות וכל מספר שמתחיל באפס נשארים טקסט, עם האפס.',
    'קבצים וחתימות מופיעים כקישורים להורדה, שפגים אחרי 24 שעות כברירת מחדל. את הקבצים עצמם מורידים באותו חלון, ב[[editor.export.formats.attachments_zip]].',
  ],
  problems: [
    {
      problem: 'השעות בקובץ לא תואמות למה שרואים ב-Formy',
      fix: 'בקובץ השעה כתובה בשעון UTC, שמקדים את שעון ישראל בשעתיים בחורף ובשלוש שעות בקיץ. בטבלה ב-Formy אותה תגובה מוצגת בשעון של המחשב שלכם. ב-Excel אפשר להוסיף עמודה שמוסיפה את ההפרש.',
    },
    {
      problem: 'בקובץ CSV העברית מופיעה כג׳יבריש',
      fix: 'הקובץ נשמר ב-UTF-8 עם סימן BOM בהתחלה, ו-Excel מזהה אותו כשפותחים בלחיצה כפולה. אם העברית בכל זאת משובשת, למשל בתוכנה אחרת או אחרי שמירה מחדש, ייבאו את הקובץ ובחרו בקידוד UTF-8, או ייצאו כ-XLSX.',
    },
    {
      problem: 'בקובץ CSV מספרי טלפון מופיעים כמו 9.72501E+11, או שהאפס בהתחלה נעלם',
      fix: 'כך Excel פותח CSV בלחיצה כפולה. ייצאו כ-XLSX, שבו הטלפונים נשמרים כטקסט, או ייבאו את ה-CSV ובחרו סוג טקסט לעמודה. טלפון משדה עם בחירת מדינה נשמר בפורמט בינלאומי, `+972…` בלי האפס.',
    },
    {
      problem: 'מופיעה הודעה שהייצוא חורג ממגבלת הגודל של Excel, או [[editor.export.failed_xlsx]]',
      fix: 'גיליון Excel מוגבל ל-250,000 תאים, כולל שורת הכותרות, ול-32MB של טקסט בקובץ כולו, ו-Formy לא חותכת אותו בשקט. בחרו פחות תגובות או פחות שדות, או ייצאו כ-CSV, שאין בו מגבלת תאים.',
    },
    {
      problem: 'הייצוא נעצר באמצע',
      fix: 'ייצוא שמוכן ברקע נמשך כל עוד נשארים בעמוד, והכנה שלוקחת יותר מ-15 דקות נכשלת. אם תגובה שנבחרה נמחקה בזמן ההכנה, הייצוא נכשל במקום ליצור קובץ חסר. התחילו שוב.',
    },
    {
      problem: 'קישור לקובץ מתוך הגיליון כבר לא נפתח',
      fix: 'קישורים לקבצים בייצוא פגים אחרי 24 שעות כברירת מחדל. ייצאו שוב, או הורידו את הקבצים עצמם ב[[editor.export.formats.attachments_zip]].',
    },
  ],
  limits: {
    caption: 'ייצוא תשובות, בכל המסלולים',
    headers: ['מה', 'מגבלה'],
    rows: [
      ['מסלולים', 'כל המסלולים, כולל Free'],
      ['הורדה מיידית', 'עד 1,000 תגובות. מעבר לזה הקובץ מוכן ברקע'],
      ['זמן הכנה', 'עד 15 דקות'],
      ['גיליון Excel', 'עד 250,000 תאים, עד 32,767 תווים בתא ועד 32MB של טקסט בקובץ כולו'],
      ['סימון ידני של שורות', 'בתוך העמוד שמוצג, עד 100 תגובות. לחלק גדול יותר מסננים'],
      ['קישורים לקבצים בקובץ', 'פגים אחרי 24 שעות כברירת מחדל'],
    ],
  },
  cannot: [
    'לייצא כמה טפסים יחד. כל ייצוא הוא של טופס אחד.',
    'לקבל את השעות בשעון ישראל. הן תמיד ב-UTC.',
    'לקבל את הקובץ במייל, או לתזמן ייצוא קבוע. לעדכון שוטף יש את [מדריך החיבור ל-Google Sheets](/integrations/how-to-integrate-google-sheets-with-your-form).',
    'לייצא כתובות IP. הן מופיעות רק בטבלה, בטופס שרושם אותן (ממסלול Basic).',
  ],
  related: [
    { to: '/help/connect-google-drive', label: 'איך מחברים טופס ל-Google Drive' },
    { to: '/help/add-item-rows', label: 'איך מוסיפים לטופס רשימת פריטים' },
    { to: '/help/check-signed-document', label: 'איך בודקים מסמך שנחתם ב-Formy' },
    { to: '/help/connect-chatgpt-or-claude', label: 'איך מחברים את ChatGPT או Claude ל-Formy' },
    { to: '/help/save-and-continue-later', label: 'איך מאפשרים למשיבים לשמור ולהמשיך אחר כך' },
  ],
}
