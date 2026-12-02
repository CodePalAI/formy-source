/**
 * /help/save-and-continue-later: letting respondents save a long form and
 * finish it later, on any device, from a link sent by email, and what the
 * owner sees of the drafts they save.
 *
 * Sources: docs/features/save-and-continue.mdx; client/lib/forms/
 * save-for-later.js (a long form: more than one page or 10+ questions, or 5+
 * in the focused style, not counting hidden, computed or layout blocks; the
 * preview shows the action and sends nothing), components/open/forms/
 * save-for-later/SaveForLaterAction.vue and ResumeLinkNotice.vue (what the
 * respondent sees), OpenCompleteForm.vue (on the form's public page and the
 * owner's preview only: not on an edit link, a personal fill link or a bulk
 * send invitation), FormSubmissionSettings.vue (the switch, and why it is
 * locked), api/app/Service/Forms/SaveForLater/ResumeLinks.php (30 days from
 * the last save; one live link per draft; the mail limits; the address
 * deleted once the form is sent; a draft kept only for its link deleted a day
 * after its last link stops), api/app/Mail/Forms/ResumeLinkMail.php (sent
 * from Formy's address with no reply-to), StoreFormSubmissionJob.php (a draft
 * sends no notification and reaches no integration until it is sent, and the
 * sent form completes the same row), FormSummary.vue and
 * SubmissionExportWriter.php (the status in the summary and the export), the
 * migration 2026_11_10_130000_add_save_for_later_to_forms.php (on by default,
 * existing forms too) and api/config/plans.php (`partial_submissions`: Basic
 * and up; `editable_submissions`: Basic and up). Checked 2026-11-10 against
 * the code on branch galtomer-continue-later-and-signed-copies, before it
 * shipped.
 */

import { includedCell, lowestPlanName, planRows } from '../../../lib/help/plans.js'

const plan = lowestPlanName('partial_submissions')
const editPlan = lowestPlanName('editable_submissions')

export default {
  intro: [
    'בטופס ארוך לא תמיד כל הפרטים בהישג יד. משיב שלוחץ [[forms.save_for_later.action]] כותב את המייל שלו ומקבל קישור שפותח את הטופס בכל מכשיר, עם מה שכבר מילא ובשלב שבו עצר. הקישור עובד 30 יום מהשמירה האחרונה, או עד שהטופס נשלח.',
    `האפשרות כלולה ממסלול ${plan}, והיא פועלת מראש בכל טופס ארוך, גם בטפסים שנוצרו לפני שנוספה. טיוטות שמשיבים שומרים מופיעות אצלכם בתגובות, עם הסטטוס [[forms.submissions.status.partial]]. [[editor.form_settings.submission.auto_save]] היא דבר אחר: היא פועלת בכל המסלולים, אבל שומרת רק בדפדפן של המשיב, באותו מכשיר.`,
  ],
  before: [
    `סביבת העבודה במסלול ${plan} ומעלה. במסלול נמוך יותר המתג מופיע כבוי, ולחיצה עליו מציעה לשדרג.`,
    'הטופס ארוך: יש בו יותר מעמוד אחד, או 10 שאלות ומעלה בעמוד אחד, או 5 שאלות ומעלה בטופס [[editor.presentation.focused_label]], שמציג שאלה אחת בכל שלב. שדות מוסתרים, שדות מחושבים ובלוקים של טקסט ועיצוב לא נספרים.',
    'בטופס לא פעילים [[editor.form_settings.privacy.preset_protected_title]], [[editor.form_settings.submission.action_update]] או תיעוד מוגן של החתימה. כל אחד מהם מכבה את האפשרות, ומתחת למתג כתוב למה.',
  ],
  steps: [
    {
      title: 'פותחים את הגדרות השליחה',
      figure: 'saveForLaterSettings',
      text: 'בעורך הטופס לוחצים [[editor.settings_button]] ועוברים ללשונית [[editor.settings_modal.submission]]. בחלק [[editor.form_settings.submission.buttons_section]], מתחת ל[[editor.form_settings.submission.auto_save]], נמצא המתג [[editor.form_settings.submission.save_for_later]].',
    },
    {
      title: 'משאירים את המתג פועל, או מכבים אותו',
      text: 'המתג פועל מראש. אם בטופס מסוים לא רוצים להציע את האפשרות, מכבים אותו ושומרים את הטופס.',
      note: 'אחרי שמכבים, הפעולה נעלמת מהטופס. משיב שפותח קישור שכבר קיבל רואה [[forms.resume_link.unavailable_title]], ויכול למלא את הטופס מחדש. כך זה גם כשהמסלול יורד מתחת ל-' + plan + '.',
    },
    {
      title: 'בודקים בתצוגה המקדימה',
      text: 'בתצוגה המקדימה בעורך עונים על שאלה אחת. מתחת לכפתורי הטופס מופיע [[forms.save_for_later.action]]. אפשר לפתוח אותו, לכתוב מייל וללחוץ [[forms.save_for_later.send]]: מופיעה ההודעה [[forms.save_for_later.preview_title]], ולא נשלח שום מייל.',
    },
    {
      title: 'שולחים לעצמכם קישור מהטופס החי',
      text: 'פותחים את הקישור הציבורי של הטופס, עונים על כמה שאלות, לוחצים [[forms.save_for_later.action]] ואז [[forms.save_for_later.send]]. אם עניתם קודם על שאלת מייל בטופס, הכתובת כבר מופיעה בחלון. המייל מגיע מהכתובת של Formy, עם שם הטופס בנושא וכפתור שפותח את הטופס איפה שעצרתם.',
      note: 'השמירה הזו יוצרת טיוטה אמיתית בתגובות של הטופס, כמו של כל משיב.',
    },
    {
      title: 'מוצאים את הטיוטה בתגובות',
      text: 'בלשונית [[forms.show.nav.submissions]] מופיעה עמודת [[forms.submissions.columns.status]]. טיוטה שנשמרה מסומנת [[forms.submissions.status.partial]], ותגובה שנשלחה מסומנת [[forms.submissions.status.completed]]. העמודה והסינון לפיה מופיעים ברגע שנשמרה טיוטה, גם כש[[editor.form_settings.submission.collect_partial]] כבוי.',
      note: 'כשהמשיב חוזר ושולח, הטיוטה הופכת לתגובה שנשלחה באותה שורה, ולא נוספת שורה חדשה.',
    },
    {
      title: 'רואים את הטיוטות גם בסיכום ובייצוא',
      text: 'בלשונית [[forms.show.nav.summary]] הסיכום מציג מראש רק תגובות ש[[forms.stats.summary.status_completed]]. כדי לכלול טיוטות בוחרים [[forms.stats.summary.status_partial]] או [[forms.stats.summary.status_all]]. בייצוא אפשר לכלול עמודת [[editor.export.status]], ובה כל טיוטה מסומנת [[forms.submissions.status.partial]].',
    },
  ],
  check: [
    'פתחו את הקישור מהמייל במכשיר אחר, למשל בטלפון. הטופס נפתח עם ההודעה [[forms.resume_link.open_title]], עם מה שמילאתם ובשלב שבו עצרתם.',
    'שמרו שוב, לאותה כתובת. הכפתור בחלון הוא [[forms.save_for_later.update]], והקישור שכבר נשלח פותח עכשיו את מה שמילאתם עד כה, בלי מייל נוסף.',
    'שלחו את הטופס ופתחו את הקישור שוב: מופיעה ההודעה [[forms.resume_link.completed_title]], ובתגובות השורה מסומנת [[forms.submissions.status.completed]].',
  ],
  sections: [
    {
      title: 'מה המשיב רואה',
      paragraphs: [
        'הפעולה [[forms.save_for_later.action]] מופיעה מתחת לכפתורי הטופס, ולא לצידם, כבר מהשלב הראשון. כדי לשמור צריך למלא לפחות שאלה אחת. חתימה לבדה לא נחשבת, כי היא לא נשמרת בטיוטה.',
      ],
      list: [
        'בחלון [[forms.save_for_later.title]] המשיב כותב מייל. אם כבר ענה על שאלת מייל בטופס, הכתובת שם מראש.',
        'בחלון כתוב שבעלי הטופס יוכלו לראות את מה שנשמר עוד לפני השליחה. בטופס עם העלאת קבצים כתוב שהקבצים נשמרים עם הטיוטה, ובטופס עם חתימה כתוב שהחתימה לא נשמרת.',
        'אחרי השליחה מופיע [[forms.save_for_later.sent_title]], עם הכתובת ועם התאריך שעד אליו הקישור עובד.',
        '[[forms.save_for_later.resend]] שולח קישור חדש, והקישור מהמייל הקודם מפסיק לעבוד.',
        '[[forms.save_for_later.not_my_address]] מבטל מיד את הקישור שנשלח, ואפשר לכתוב כתובת אחרת.',
        'אחרי השמירה הקישור ממשיך להתעדכן: כשהמשיב עובר שלב, יוצא מהדף או עוצר להקליד, גם השינויים נשמרים בטיוטה שבקישור, בלי מייל נוסף. מתחת לפעולה כתוב מתי הטיוטה נשמרה בפעם האחרונה.',
        'אם קובץ עדיין עולה, אפשר לשמור רק אחרי שההעלאה מסתיימת.',
        'במייל כתוב שהקישור אישי: כל מי שפותח אותו יכול לראות ולשנות את מה שנשמר, ולכן לא כדאי להעביר אותו הלאה.',
      ],
    },
    {
      title: 'מה נשמר בטיוטה ומה לא',
      table: {
        caption: 'מה הקישור מחזיר כשהמשיב חוזר',
        headers: ['מה', 'נשמר בטיוטה?'],
        rows: [
          ['מה שהמשיב מילא בשאלות', 'כן'],
          ['קבצים שהועלו', 'כן, עם הטיוטה'],
          ['השלב או העמוד שבו עצר', 'כן. אם מאז השמירה הוספתם, מחקתם או הזזתם שדות או עמודים, המילוי מתחיל מהעמוד הראשון, עם מה שכבר מולא'],
          ['חתימה', 'לא. המשיב חותם שוב לפני השליחה, וכך כתוב לו בחלון, במייל ובטופס שנפתח מהקישור'],
          ['חותמת שהוצבה יחד עם חתימה', 'לא, כמו החתימה'],
        ],
      },
    },
    {
      title: 'מה הקישור מראה בכל מצב',
      paragraphs: [
        'קישור להמשך פותח רק את הטיוטה שלו. אלה ההודעות שהמשיב יכול לראות כשהוא פותח אותו:',
      ],
      table: {
        caption: 'מצבי הקישור, וההודעה שהמשיב רואה בכל אחד',
        headers: ['מצב', 'מה המשיב רואה'],
        rows: [
          ['הקישור פותח את הטיוטה', '[[forms.resume_link.open_title]], עם מה שנשמר ובשלב שבו עצר'],
          ['במכשיר שבו פותחים יש מילוי חדש יותר של אותו טופס', 'מה שמולא במכשיר נשאר, ואפשר לבחור [[forms.resume_link.use_link]]'],
          ['עברו 30 יום מהשמירה האחרונה', '[[forms.resume_link.expired_title]]. אפשר למלא את הטופס מחדש'],
          ['נשלח קישור חדש יותר לאותה טיוטה', '[[forms.resume_link.replaced_title]]. הקישור מהמייל האחרון עובד'],
          ['המשיב לחץ [[forms.save_for_later.not_my_address]]', '[[forms.resume_link.revoked_title]]'],
          ['הטופס כבר נשלח', '[[forms.resume_link.completed_title]]'],
          ['כיביתם את האפשרות, הפעלתם הגדרה שמכבה אותה, או שהמסלול כבר לא כולל אותה', '[[forms.resume_link.unavailable_title]]. אפשר למלא את הטופס מחדש'],
        ],
      },
    },
    {
      title: 'במה זה שונה משמירה אוטומטית ומעריכה אחרי השליחה',
      paragraphs: [
        'שלוש הגדרות נוגעות בטופס שלא נגמר בבת אחת. אפשר להפעיל את כולן יחד:',
      ],
      table: {
        caption: 'שלוש דרכים לחזור לטופס, ומתי כל אחת עוזרת',
        headers: ['הגדרה', 'מתי היא עוזרת', 'איפה ממשיכים', 'מסלול'],
        rows: [
          ['[[editor.form_settings.submission.save_for_later]]', 'לפני השליחה, כשהמשיב רוצה לעצור ולחזור', 'בכל מכשיר, מהקישור במייל, עד 30 יום מהשמירה האחרונה', `מ-${plan}`],
          ['[[editor.form_settings.submission.auto_save]]', 'לפני השליחה, כשהדף נסגר או נטען מחדש', 'רק באותו מכשיר ובאותו דפדפן', 'כל המסלולים'],
          ['[[editor.form_settings.submission.editable_submissions]]', 'אחרי השליחה, כדי לתקן תגובה שכבר נשלחה', 'מקישור עריכה אישי', `מ-${editPlan}`],
        ],
      },
      notes: [
        'טיוטה לא שולחת התראות ולא עוברת לחיבורים, כמו Google Sheets או Google Drive, עד שהמשיב שולח את הטופס. אז היא נשלחת כמו כל תגובה.',
        'כש[[editor.form_settings.submission.collect_partial]] פועל, Formy שומרת גם מילוי שהמשיב לא שמר בעצמו. טיוטות שמשיבים שמרו להמשך מופיעות בתגובות גם כשהוא כבוי.',
      ],
    },
  ],
  problems: [
    {
      problem: 'המשיבים לא רואים את [[forms.save_for_later.action]]',
      fix: 'הפעולה מופיעה רק בטופס ארוך, כמו שמתואר בתחילת המדריך. היא מופיעה בקישור הציבורי של הטופס, ולא בקישור עריכה, בקישור אישי למילוי ששלחתם מ-Fireberry או בהזמנה משליחה מרוכזת. בדקו גם שהמתג [[editor.form_settings.submission.save_for_later]] פועל. [קישור עם מילוי מראש](/help/personal-prefilled-link) הוא הקישור הציבורי של הטופס, והפעולה מופיעה בו כרגיל.',
    },
    {
      problem: 'המתג כבוי ואי אפשר להפעיל אותו',
      fix: `מתחת למתג כתוב למה. [[editor.form_settings.privacy.preset_protected_title]], [[editor.form_settings.submission.action_update]] ותיעוד מוגן של החתימה מכבים אותו כל עוד הם פעילים. במסלול נמוך מ-${plan} לחיצה על המתג מציעה לשדרג.`,
    },
    {
      problem: 'משיב אומר שהמייל עם הקישור לא הגיע',
      fix: 'כדאי שיבדוק בתיקיית הספאם, כמו שכתוב לו בחלון. אם הכתובת שגויה, [[forms.save_for_later.not_my_address]] מבטל את הקישור ואפשר לכתוב כתובת אחרת. שמירה חוזרת לאותה כתובת לא שולחת מייל נוסף, ו[[forms.save_for_later.resend]] שולח קישור חדש.',
    },
    {
      problem: 'משיב פתח את הקישור והחתימה ריקה',
      fix: 'חתימה לא נשמרת בטיוטה, בכוונה, וגם לא חותמת שהוצבה יחד איתה. המשיב חותם שוב לפני השליחה. זה כתוב לו בחלון השמירה, במייל ובטופס שנפתח מהקישור.',
    },
    {
      problem: 'הקישור פתח את הטופס מהעמוד הראשון',
      fix: 'אחרי שהמשיב שמר, הוספתם, מחקתם או הזזתם שדות או עמודים בטופס. מה שהוא מילא נשאר, והמילוי מתחיל מהעמוד הראשון, כי השלב שבו עצר אולי זז. שינוי בנוסח של שאלה לא משפיע על זה.',
    },
    {
      problem: 'בסיכום לא רואים את הטיוטות',
      fix: 'הסיכום מציג מראש רק תגובות ש[[forms.stats.summary.status_completed]]. בחרו [[forms.stats.summary.status_partial]] או [[forms.stats.summary.status_all]].',
    },
    {
      problem: 'טיוטה שהייתה בתגובות נעלמה',
      fix: 'כש[[editor.form_settings.submission.collect_partial]] כבוי, טיוטה נשמרת בשביל הקישור שלה בלבד. יום אחרי שהקישור האחרון שלה הפסיק לעבוד, כי פג, בוטל או שהטופס כבר לא מציע את האפשרות, היא נמחקת. כדי לשמור גם טיוטות שלא הושלמו, הפעילו [[editor.form_settings.submission.collect_partial]].',
    },
  ],
  limits: {
    caption: 'שמירה והמשך לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'שמירה והמשך אחר כך', 'שמירה אוטומטית באותו מכשיר'],
    rows: planRows([includedCell('partial_submissions', { yes: 'כלולה', no: 'לא כלולה' }), () => 'כלולה']),
  },
  limitNotes: [
    'הקישור עובד 30 יום מהשמירה האחרונה. כל שמירה מזיזה את התאריך, ושליחת הטופס עוצרת את הקישור.',
    'לטיוטה יש קישור פעיל אחד. קישור חדש, לכתובת אחרת או מ[[forms.save_for_later.resend]], מחליף את הקודם.',
    'כדי שטופס ציבורי לא ישמש לשליחת מיילים, Formy שולחת עד 5 קישורים בשעה לאותה כתובת, עד 60 בשעה מאותה כתובת רשת ועד 300 בשעה לטופס אחד. שמירה חוזרת לאותה כתובת לא שולחת מייל ולא נספרת.',
    'כשהטופס נשלח, Formy מוחקת את כתובת המייל שנשמרה בשביל הקישור. כתובת שהמשיב כתב בשאלה בטופס נשארת בתגובה.',
  ],
  cannot: [
    'לשלוח את הקישור ב-SMS או בוואטסאפ. הוא נשלח במייל בלבד.',
    'לשנות את נוסח המייל או לשלוח אותו מהכתובת שלכם. הוא יוצא מהכתובת של Formy, בלי כתובת לתשובה, כך שהכתובת שלכם לא נחשפת בטופס ציבורי.',
    'לשמור חתימה בטיוטה. משיב שחתם לפני ששמר חותם שוב לפני השליחה.',
    'להציע את האפשרות בקישור עריכה, בקישור אישי למילוי ששלחתם מ-Fireberry או בהזמנה משליחה מרוכזת. בקישורים האלה הטופס כבר יודע של מי התגובה.',
    'להפעיל אותה לצד [[editor.form_settings.privacy.preset_protected_title]], [[editor.form_settings.submission.action_update]] או תיעוד מוגן של החתימה.',
    'להציע אותה בטופס קצר: עמוד אחד עם פחות מ-10 שאלות, או טופס [[editor.presentation.focused_label]] עם פחות מ-5.',
    `לערוך תגובה אחרי שהיא נשלחה. בשביל זה יש [[editor.form_settings.submission.editable_submissions]], ממסלול ${editPlan}.`,
  ],
  related: [
    { to: '/help/summary-totals-and-breakdown', label: 'איך רואים סכום ופילוח בסיכום' },
    { to: '/help/export-responses-to-excel', label: 'איך מייצאים תשובות לאקסל' },
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/connect-google-drive', label: 'איך מחברים טופס ל-Google Drive' },
  ],
}
