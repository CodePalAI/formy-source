/**
 * /help/form-password-and-closing-date: protecting a form with a password,
 * closing it at a date and time or after a number of responses, and closing
 * it by hand.
 *
 * Sources: client/data/seo/form-access-controls.js (labels and component
 * labels pinned by its page test; facts from FormSecurityAccess.vue,
 * OpenCompleteForm.vue, FormPolicy and PublicFormController), the manifest
 * entries form-password, close-form and publish-form (the closing time is the
 * owner's own clock), and api/config/plans.php (no plan gate; the protected
 * preset is a separate Basic+ setting). Checked 2026-10-17.
 */

export default {
  intro: [
    'ב-Formy מגבילים טופס בשלוש דרכים, ואפשר לשלב ביניהן: סיסמה אחת שכל מי שממלא צריך להקליד, תאריך ושעה שבהם הטופס נסגר, ומספר תגובות שאחריו הוא נסגר. אפשר גם לסגור את הטופס ידנית, ברגע שמחליטים.',
    'כל האפשרויות זמינות בכל המסלולים, כולל Free, ונמצאות בלשונית אחת בהגדרות הטופס.',
  ],
  before: [
    'הסיסמה משותפת לכל הממלאים. היא לא מזהה מי מילא, ואי אפשר לבטל אותה לאדם אחד.',
    'אין ב-Formy פתיחה מתוזמנת. טופס פתוח מהרגע שמפרסמים אותו, אז אם הוא צריך להיפתח במועד מסוים, משאירים אותו כטיוטה ומפרסמים אותו כשמגיע המועד.',
    'אם יש בטופס תגובות בדיקה, הן נספרות במגבלת התגובות. מחקו אותן לפני שמפרסמים.',
  ],
  steps: [
    {
      title: 'פותחים את לשונית האבטחה',
      text: 'בעורך לוחצים [[editor.settings_button]] ועוברים ללשונית [[editor.settings_modal.security]]. יש בה שני חלקים: [[editor.form_settings.security.access_section]] ו[[editor.form_settings.security.availability_section]].',
    },
    {
      title: 'קובעים סיסמה',
      text: 'בחלק [[editor.form_settings.security.access_section]] כותבים את הסיסמה בשדה [[editor.form_settings.security.form_password]]. ליד כותרת החלק מופיע [[editor.form_settings.security.status_protected]].',
      note: 'כדי להסיר את הסיסמה, מוחקים אותה מהשדה.',
    },
    {
      title: 'קובעים תאריך ושעת סגירה',
      text: 'בחלק [[editor.form_settings.security.availability_section]] בוחרים בשדה [[editor.form_settings.security.closing_date]] תאריך ושעה. מתחת נפתח השדה [[editor.form_settings.security.closed_form_text]], ובו כותבים מה יקרא מי שמגיע אחרי הסגירה.',
      note: 'השעה נשמרת לפי השעון של הדפדפן שבו בחרתם אותה. מי שקובע מישראל קובע לפי שעון ישראל.',
    },
    {
      title: 'קובעים מספר תגובות מרבי',
      figure: 'accessSettings',
      text: 'באותו חלק כותבים מספר בשדה [[editor.form_settings.security.max_submissions]]. מתחת נפתח השדה [[editor.form_settings.security.max_reached_text]], להודעה שתוצג כשהטופס מתמלא. שדה ריק פירושו שאין מגבלה.',
    },
    {
      title: 'סוגרים עכשיו, אם צריך',
      text: 'כדי לסגור מיד, בלי תאריך, עוברים ללשונית [[editor.settings_modal.general]], ובחלק [[editor.form_settings.information.visibility_section]] בוחרים בשדה [[editor.form_settings.information.visibility]] את [[editor.form_settings.information.closed_label]].',
    },
    {
      title: 'בודקים כמו ממלא',
      text: 'העורך שומר את ההגדרות בעצמו. פותחים את הקישור של הטופס בחלון גלישה בסתר, כי כשאתם מחוברים לחשבון הטופס נפתח לכם בלי סיסמה, ולא תראו את מה שממלא רואה.',
    },
  ],
  check: [
    'בטופס עם סיסמה, הממלא רואה קודם [[forms.password_protected]] ושדה [[forms.password_label]]. שאלות הטופס לא נשלחות לדפדפן עד שהסיסמה נכונה, ואחרי סיסמה נכונה הדפדפן זוכר אותה 7 שעות.',
    'בטופס שנסגר, הממלא רואה את הטקסט שכתבתם. אם השארתם אותו ריק: [[forms.closed_default]]',
    'ברשימת הטפסים מופיע ליד הטופס [[ui:forms.badge_time_limited]] או [[ui:forms.badge_count_limited]], ואחרי שהוא נסגר [[ui:forms.badge_closed]].',
  ],
  checkFigures: ['accessPassword', 'accessClosed'],
  problems: [
    {
      problem: 'ממלאים מקבלים [[forms.invalid_password]]',
      fix: 'הסיסמה צריכה להתאים בדיוק, כולל אותיות גדולות וקטנות באנגלית ורווחים. אם החלפתם סיסמה, גם מי שכבר נכנס יתבקש להקליד את החדשה.',
    },
    {
      problem: 'הטופס נסגר מוקדם ממה שציפיתי',
      fix: 'בדקו את המגבלה: היא סופרת את כל התגובות שבטופס, גם כאלה שהגיעו לפני שקבעתם אותה וגם תגובות בדיקה. תאריך שכבר עבר, או מגבלה שקטנה ממספר התגובות שכבר יש, סוגרים את הטופס מיד.',
    },
    {
      problem: 'מישהו פתח את הטופס לפני הסגירה ולא הצליח לשלוח אחריה',
      fix: 'Formy בודקת את המועד גם ברגע השליחה, ולכן שליחה אחרי הסגירה נדחית. קבעו את שעת הסגירה כמה דקות אחרי המועד שפרסמתם.',
    },
    {
      problem: 'צריך מקום נוסף אחרי שהטופס התמלא',
      fix: 'מעלים את [[editor.form_settings.security.max_submissions]], או מוחקים תגובה של מי שביטל בטבלת התגובות. מחיקה מפנה מקום, אבל היא סופית, אז ייצאו את התגובה קודם.',
    },
    {
      problem: 'רוצים לפתוח את הטופס מחדש',
      fix: 'מוחקים את [[editor.form_settings.security.closing_date]] או מזיזים אותו קדימה, מעלים או מוחקים את המגבלה, ומחזירים את [[editor.form_settings.information.visibility]] ל[[editor.form_settings.information.published]]. הקישור נשאר אותו קישור.',
    },
    {
      problem: 'אותו אדם שלח כמה תגובות',
      fix: 'ב-Formy אין הגדרה של תגובה אחת לאדם, וגם הסיסמה לא מונעת זאת. כשכל אדם צריך קישור משלו, שלחו [קישורים אישיים](/help/personal-prefilled-link) ובדקו כפילויות בתגובות.',
    },
  ],
  limits: {
    caption: 'הגבלות גישה לטופס',
    headers: ['הגדרה', 'זמינות', 'פרט'],
    rows: [
      ['[[editor.form_settings.security.form_password]]', 'כל המסלולים', 'סיסמה אחת לכולם. נזכרת בדפדפן 7 שעות'],
      ['[[editor.form_settings.security.closing_date]]', 'כל המסלולים', 'תאריך ושעה, לפי השעון של מי שקבע'],
      ['[[editor.form_settings.security.max_submissions]]', 'כל המסלולים', 'סופרת תגובות שהושלמו, גם ישנות וגם בדיקות'],
      ['סגירה ידנית', 'כל המסלולים', 'ב[[editor.settings_modal.general]], בשדה [[editor.form_settings.information.visibility]]'],
    ],
  },
  limitNotes: [
    'גם אחרי סגירה, התגובות שהגיעו נשארות בטבלת התגובות, ואפשר לצפות בהן ולייצא אותן.',
    '[[editor.form_settings.privacy.preset_protected_title]] בלשונית [[editor.settings_modal.privacy]] הוא הגדרת פרטיות אחרת, ממסלול Basic. הוא לא מוסיף סיסמה.',
  ],
  cannot: [
    'לפתוח טופס במועד מתוזמן.',
    'להגביל כל אדם לתגובה אחת.',
    'לתת סיסמה שונה לכל ממלא, או לבטל גישה לאדם אחד. מחליפים סיסמה ושולחים אותה לכל השאר.',
    'להסתיר את שם הטופס ממי שאין לו סיסמה: השם מופיע בלשונית הדפדפן ובתצוגה המקדימה של הקישור.',
  ],
  related: [
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/embed-form-on-website', label: 'איך מטמיעים טופס באתר' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
  ],
}
