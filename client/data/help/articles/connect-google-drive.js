/**
 * /help/connect-google-drive: copying the files a form collects into a
 * Google Drive folder.
 *
 * The how-to owner for Drive (docs/seo/integration-intent-ownership.md: no
 * /integrations guide for Drive; the buyer page is
 * /features/google-drive-integration). Sources: the manifest entry
 * google-drive, client/data/seo/google-drive-integration.js (labels and
 * limits pinned by its page test to GoogleDriveIntegration.php, FolderPath and
 * config/google_drive.php), api/config/plans.php (file_upload Lite+,
 * drive_folder_routing Basic+, file_size_bytes). Verified copies and retries
 * are on in production (SEO #22, 2026-10-17). What never reaches Drive (the
 * signed document, later signatures in a round) and partial responses: the
 * page's WHAT_ROWS. Checked 2026-10-17.
 */

import { planRows } from '../../../lib/help/plans.js'

const megabytes = (bytes) => `${Math.round(bytes / 1_000_000)}MB`

export default {
  intro: [
    'ב-Formy מחברים טופס ל-Google Drive כדי שכל קובץ שמועלה בטופס, וגם חתימה שצוירה בו, יועתק לתיקייה ב-Drive שלכם אחרי שהתגובה נשמרת. מי שממלא את הטופס לא צריך חשבון Google.',
    'החיבור זמין ממסלול Lite, כמו העלאת קבצים. חלוקה לתיקיות משנה לפי התשובות, למשל תיקייה לכל לקוח, זמינה ממסלול Basic. שניהם כלולים גם בימי הניסיון.',
  ],
  before: [
    'בטופס יש שדה [[block.files]] או שדה [[block.signature]]. החיבור מעתיק רק קבצים: לא את התשובות ולא את ה-PDF של התגובה.',
    'יש לכם חשבון Google עם מקום פנוי באחסון.',
    'אם אתם רוצים תיקייה לכל לקוח, החליטו מראש לפי איזה שדה למיין, למשל שם הלקוח ושנת המס.',
  ],
  steps: [
    {
      title: 'פותחים את החיבורים של הטופס',
      text: 'בעמוד הטופס עוברים ללשונית [[forms.show.nav.integrations]], לוחצים [[forms.integrations.add_button]] ובוחרים Google Drive, בקבוצה [[ui:integrations.databases]].',
    },
    {
      title: 'מחברים חשבון Google',
      text: 'תחת [[integrations.google_drive.account]] לוחצים [[integrations.google_account.connect]] ומאשרים ב-Google את הגישה. Formy מבקשת גישה רק לקבצים שהיא עצמה יוצרת, לא לשאר הקבצים ב-Drive שלכם.',
      note: 'חשבון שחובר רק כדי להיכנס ל-Formy מופיע עם [[integrations.google_account.reconnect_title]]. לוחצים [[integrations.google_account.reconnect_action]] ומאשרים את ההרשאה החסרה.',
    },
    {
      title: 'נותנים שם לתיקייה הראשית',
      text: 'בשדה [[integrations.google_drive.root_folder]] כותבים את שם התיקייה ש-Formy תיצור ב-Drive. אם משאירים אותו ריק, התיקייה תיקרא כמו הטופס. אי אפשר לבחור תיקייה קיימת.',
      note: 'התיקייה נוצרת כשמגיע הקובץ הראשון, לא ברגע השמירה.',
    },
    {
      title: 'מחלקים לתיקיות משנה לפי תשובות (ממסלול Basic)',
      figure: 'driveSettings',
      text: 'בשדה [[integrations.google_drive.folder_path]] לוחצים [[integrations.google_drive.add_field]] ובוחרים שדה, כותבים `/`, ובוחרים את השדה של הרמה הבאה. השורה [[integrations.google_drive.folder_preview]] מראה איך ייראו התיקיות. בשדה תאריך אפשר לבחור [[mention.date_part_year]] או [[mention.date_part_month]] במקום תיקייה לכל יום.',
      note: 'למשל `{שם הלקוח}/{שנת המס}` שולח את המסמכים של דנה לוי לשנת 2025 לתיקייה "דנה לוי", ובתוכה "2025".',
    },
    {
      title: 'שומרים',
      text: 'לוחצים [[common.save]]. מהרגע הזה כל תגובה חדשה עם קובץ נשלחת ל-Drive. תגובות שהגיעו לפני השמירה לא מועתקות.',
    },
    {
      title: 'שולחים תגובת בדיקה עם קובץ',
      text: 'ממלאים את הטופס ומצרפים קובץ לדוגמה. אחרי כמה רגעים פותחים בכרטיס החיבור את [[integrations.card.events]] ובודקים שהשורה האחרונה היא [[integrations.events.status_success]].',
    },
  ],
  check: [
    'ב[[integrations.card.events]] של החיבור מופיעה שורה לכל תגובה. בשורה מוצלחת כתובה גם התיקייה שאליה הגיעו הקבצים. תגובה חלקית, שנשמרה באמצע המילוי, מועתקת רק כשהיא נשלחת במלואה.',
    'ב-Drive, בתיקייה הראשית, מופיעים הקבצים בשמם המקורי ואחריו קוד קצר שמונע כפילויות. חתימה שצוירה בטופס נשמרת כקובץ תמונה.',
    'Formy בודקת ב-Drive שכל קובץ הגיע שלם ובתיקייה הנכונה לפני שהיא רושמת שהוא נשמר. בתקלה זמנית אצל Google היא מנסה שוב אחרי דקה, אחרי 5 דקות ואחרי 30 דקות.',
  ],
  problems: [
    {
      problem: 'בחלון החיבור מופיע [[integrations.google_drive.needs_file_field_title]]',
      fix: 'בטופס אין שדה שאוסף קבצים. הוסיפו שדה [[block.files]] או [[block.signature]], שמרו את הטופס וחזרו לחיבור.',
    },
    {
      problem: 'הקבצים מגיעים רק לתיקייה הראשית',
      fix: 'בשורה כתוב: [[integrations.events.reasons.drive_folder_routing_unavailable]] כלומר המסלול לא כולל תיקיות משנה, שזמינות ממסלול Basic. בינתיים הקבצים לא הולכים לאיבוד.',
    },
    {
      problem: 'השורה מסומנת [[integrations.events.status_skipped]]',
      fix: 'בתגובה לא צורף קובץ ([[integrations.events.reasons.no_files_submitted]]), או שהתגובה לא עמדה בתנאי שקבעתם ב[[integrations.logic.heading]]. זה תקין.',
    },
    {
      problem: 'השורה מסומנת [[integrations.events.status_error]]',
      fix: 'Google סירבה לקבל את הקובץ, למשל כי האחסון מלא או כי הגישה של Formy הוסרה, או שהניסיונות החוזרים נגמרו. התגובה והקבצים נשארים ב-Formy. אין כפתור ששולח שוב ל-Drive, אז מורידים את הקובץ מהתגובה, או את כל הקבצים יחד בייצוא [[editor.export.formats.attachments_zip]].',
    },
    {
      problem: 'שיניתי את השם של תיקיית משנה ב-Drive, ונוצרה תיקייה חדשה',
      fix: 'Formy מזהה תיקיות משנה לפי השם, ולכן תיקייה ששמה שונה תיווצר שוב. את התיקייה הראשית אפשר לשנות ולהזיז בחופשיות, והקבצים ימשיכו להגיע אליה.',
    },
    {
      problem: 'מחקתי תגובה ב-Formy, והקבצים עדיין ב-Drive',
      fix: 'Formy לא מוחקת ולא משנה שום דבר ב-Drive. את העותקים מוחקים ב-Drive עצמו.',
    },
  ],
  limits: {
    caption: 'Google Drive לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'קבצים ל-Drive', 'תיקיות משנה לפי תשובות', 'גודל קובץ בטופס'],
    rows: planRows([
      (tier) => (tier.features.file_upload ? 'כלול' : 'לא כלול'),
      (tier) => (tier.features.drive_folder_routing ? 'כלול' : 'לא כלול'),
      (tier) => (tier.features.file_upload ? (tier.limits.file_size_bytes === null ? 'ללא הגבלה' : `עד ${megabytes(tier.limits.file_size_bytes)}`) : 'אין העלאת קבצים'),
    ]),
  },
  limitNotes: [
    'שם התיקייה הראשית עד 100 תווים. נתיב תיקיות המשנה עד 255 תווים ו-5 רמות, וכל רמה עד 100 תווים. תשובה ריקה הופכת לתיקייה בשם "ללא ערך".',
    'אחרי מעבר למסלול בלי תיקיות משנה, הקבצים ממשיכים להגיע, לתיקייה הראשית בלבד.',
  ],
  cannot: [
    'לשמור בתיקייה קיימת ב-Drive. Formy שומרת רק בתיקייה שהיא יוצרת.',
    'להעתיק את התשובות עצמן או את ה-PDF של התגובה. לתשובות יש את [מדריך החיבור ל-Google Sheets](/integrations/how-to-integrate-google-sheets-with-your-form).',
    'להעתיק תגובות שהגיעו לפני שהחיבור נשמר.',
    'להעתיק את המסמך החתום, או חתימות שמשתתפים מוסיפים אחר כך בסבב חתימות. ל-Drive עובר מה שהיה בתגובה כשנשלחה.',
    'למחוק מ-Drive כשמוחקים תגובה או טופס ב-Formy.',
  ],
  related: [
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
    { to: '/help/add-item-rows', label: 'איך מוסיפים לטופס רשימת פריטים' },
  ],
}
