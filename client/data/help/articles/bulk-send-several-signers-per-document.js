/**
 * /help/bulk-send-several-signers-per-document: sending, from one list, one
 * document per group of rows, each signed by several people in row order.
 *
 * Sources: pages/bulk-send.vue and components/bulk-send/BulkSendImportPanel.vue
 * (grouping is offered for a signing send of a pasted or uploaded list with a
 * header row and an email column; contacts and groups stay one document per
 * person), BulkSendRowCheck.vue (statuses, filters, "first problem", the fix
 * file) and BulkSendBatchModal.vue (what the history shows),
 * lib/bulk-send/recipients.js (group values compared without case or extra
 * spaces; the fix file's columns), api/app/Services/BulkSend/
 * BulkSendDocumentBuilder.php, BulkSendPreflight.php and BulkSendService.php
 * (row order is signing order; one signed-document unit per document; a
 * document the list made unsendable is not sent and not counted),
 * BulkSendController.php (5,000 rows), SigningFlowService::initiate() (an
 * optional step whose address is blank is skipped), SignerIdentityVerifier.php
 * and Messaging/RecipientConsent.php (a code for a signer who shares a mailbox
 * goes by SMS only to their own mobile with a recorded permission, otherwise
 * to the mailbox) and api/config/plans.php (bulk_send, phone_delivery,
 * max_signing_steps, signed_submissions_limit). Checked 2026-10-23 against a
 * local run of the branch.
 */

import { formatCount, includedCell, lowestPlanName, planRows } from '../../../lib/help/plans.js'

const bulkPlan = lowestPlanName('bulk_send')
const smsPlan = lowestPlanName('phone_delivery')

const steps = (tier) => (tier.limits.max_signing_steps === null ? 'ללא תקרה למסלול (עד 20 משתתפים בסבב שנשמר)' : String(tier.limits.max_signing_steps))
const signed = (tier, key) => {
  const limit = tier.limits.signed_submissions_limit
  if (limit === null) return 'ללא הגבלה'
  return key === 'free' ? `${formatCount(limit)} בחודש קלנדרי` : `${formatCount(limit)} בחודש (במנוי שנתי: מכסה שנתית משותפת)`
}

export default {
  intro: [
    'יש מסמכים שכמה אנשים חותמים עליהם: כל הבעלים של דירה, הקונים בעסקה, שני ההורים של תלמיד או השותפים בעסק. ב[[bulk_send.title]] אפשר לשלוח מרשימה אחת מסמך נפרד לכל דירה, עסקה או תלמיד, וכל מסמך ייחתם על ידי האנשים שלו. כל חותם הוא שורה ברשימה, ובוחרים עמודה שמקבצת את השורות: שורות עם אותו ערך בה הופכות למסמך אחד, וסדר השורות הוא סדר החתימה.',
    `שליחה מרוכזת זמינה ממסלול ${bulkPlan}, לא בתקופת הניסיון. לפני שמשהו יוצא, [[bulk_send.row_check.title]] מראה כל מסמך שייווצר, מי חותם עליו, ומה לא יישלח ולמה. כל מסמך נספר פעם אחת במכסת המסמכים החתומים, לא משנה כמה אנשים חותמים עליו.`,
  ],
  before: [
    'טופס שמור עם סבב חתימות, ובו שלב חתימה לכל חותם אפשרי. אם לדירה יכולים להיות עד שלושה בעלים, צריך שלושה שלבים. כמה שלבים אפשר להוסיף לסבב: עד 5 ב-Lite ועד 10 ב-Basic. מ-Pro אין מגבלת שלבים, רק תקרה של 20 משתתפים בסבב. הפירוט בטבלה בהמשך.',
    'שדה מייל בטופס לכל חותם, למשל "מייל בעלים 2". השדות האלה רק מחזיקים את הכתובות, ואפשר להסתיר אותם ממי שרואה את הטופס: בהגדרות של השדה, תחת [[editor.field_state.label]], בוחרים [[editor.field_state.hidden]]. את החותם הראשון אפשר גם לשלוח לנמען של השליחה, בלי שדה (ראו בשלב 2).',
    'רשימה עם שורת כותרות ועמודת מייל, שורה לכל חותם. עמודה אחת מסמנת לאיזה מסמך שייכת כל שורה, למשל "דירה", "תיק" או "כיתה". אפשר להוסיף עמודת שם ועמודת טלפון. מדביקים את הרשימה מגיליון או מעלים קובץ CSV.',
  ],
  steps: [
    {
      title: 'מכינים בטופס שלב לכל חותם',
      text: 'בעורך לוחצים על [[editor.settings_button]], עוברים ללשונית [[editor.settings_modal.submission]] וגוללים עד [[editor.signing.title]]. לכל חותם לוחצים [[editor.signing.add_step]]. ברשימה [[editor.signing.step_action]] בוחרים [[editor.signing.action_sign]], תחת [[editor.signing.recipient_source]] בוחרים [[editor.signing.mode_from_field]], ובוחרים ברשימה [[editor.signing.recipient_field]] את שדה המייל של אותו חותם. בשלבים של החותם השני והלאה מפעילים את המתג [[editor.signing.optional_step]], ובסוף לוחצים [[editor.signing.save]].',
      note: 'שלב רשות מדלג על החותם כשאין לו כתובת, ולכן אותו טופס מתאים גם למסמך עם חותם אחד וגם למסמך עם שלושה. שלב חדש נפתח כ[[editor.signing.action_approve]], אז חשוב להחליף ל[[editor.signing.action_sign]].',
    },
    {
      title: 'בוחרים שליחה לחתימה ואת הטופס',
      text: 'בתפריט הצד לוחצים על [[bulk_send.title]], בוחרים [[bulk_send.mode.sign]], ובשלב [[bulk_send.steps.form]] בוחרים את הטופס.',
      note: 'טופס בלי סבב חתימות מופיע ברשימת הטפסים שעוד לא מוכנים, ולידו הכפתור [[bulk_send.add_recipient_step]]. הכפתור מפעיל בטופס סבב עם שלב חתימה אחד שנשלח לנמען, ובשליחה עם קיבוץ זה החותם הראשון בכל מסמך. את שאר החותמים מוסיפים אחר כך בעורך, כמו בשלב 1.',
    },
    {
      title: 'מדביקים את הרשימה או מעלים קובץ',
      text: 'בשלב [[bulk_send.steps.recipients]] עוברים ללשונית [[bulk_send.step_recipients.tab_import]], ומדביקים את הרשימה מהגיליון או מעלים קובץ CSV. השורה הראשונה היא שמות העמודות, ואחת מהן היא עמודת המייל, למשל "מייל" או `email`. כל שורה אחריה היא חותם אחד.',
      note: 'עמודה שהכותרת שלה היא שם של שדה בטופס ממלאת את השדה הזה במסמך. במסמך של כמה שורות מספיק למלא את הערך פעם אחת: נלקח הערך מהשורה הראשונה שבה הוא מופיע.',
    },
    {
      title: 'בוחרים לפי מה לקבץ',
      figure: 'bulkSendGrouping',
      text: 'מתחת לרשימה מופיע [[bulk_send.import.grouping.title]]. ברשימה [[bulk_send.import.grouping.label]] בוחרים את העמודה שמסמנת את המסמך, למשל "דירה". שורות עם אותו ערך בעמודה הופכות למסמך אחד, וסדר השורות הוא סדר החתימה: השורה הראשונה בקבוצה חותמת בשלב הראשון, השנייה בשלב השני, וכן הלאה. כשיש עמודה שהערכים בה חוזרים, Formy מציעה לקבץ לפיה, ואפשר ללחוץ [[bulk_send.import.grouping.suggest_accept]].',
      note: 'ברירת המחדל היא [[bulk_send.import.grouping.none]]. ערכים נחשבים זהים גם כשהם שונים באותיות גדולות וקטנות או ברווחים מיותרים. בראש החלק כתוב לכמה חותמים במסמך הטופס מוגדר, ומתחת לבחירה כתוב כמה מסמכים וחותמים יש ברשימה, עם [[bulk_send.import.grouping.preview_label]].',
    },
    {
      title: 'קוראים את בדיקת השורות',
      figure: 'bulkSendRowCheck',
      text: 'בשלב [[bulk_send.steps.review]] מופיעה [[bulk_send.row_check.title]]: כל מסמך שייווצר, השורות שמהן נבנה והחותמים שלו לפי סדר החתימה, עם שם ומייל. שלבים שהכתובת שלהם קבועה בטופס מסומנים [[bulk_send.row_check.fixed]], ושלב רשות שאין לו חותם מסומן [[signing.timeline.detail.skipped]]. כל מסמך מסומן [[bulk_send.row_check.status.ready]], [[bulk_send.row_check.status.warning]] או [[bulk_send.row_check.status.error]], וההערות שלו מסבירות למה.',
      note: 'הכפתורים [[bulk_send.row_check.chip.ready]], [[bulk_send.row_check.chip.warning]] ו[[bulk_send.row_check.chip.error]] מסננים את הרשימה, וליד כל אחד מהם מספר המסמכים. ברשימה ארוכה יש גם תיבת חיפוש, [[bulk_send.step_review.filter]].',
    },
    {
      title: 'מתקנים את מה שלא יישלח',
      text: '[[bulk_send.row_check.first_problem]] מעביר למסמך הראשון שלא יישלח. [[bulk_send.row_check.download]] מוריד את הקובץ [[bulk_send.row_check.download_file]] עם כל שורה שיש בה שגיאה או הערה: מספר השורה והבעיה, ואחריהם העמודות המקוריות. מתקנים את השורות, חוזרים לשלב [[bulk_send.steps.recipients]], מדביקים שוב את הרשימה וממשיכים לבדיקה.',
      note: 'מספרי השורות הם כמו בגיליון: שורת הכותרות היא שורה 1. הערה לא עוצרת מסמך, ומסמך שמסומן [[bulk_send.row_check.status.error]] לא עוצר את האחרים: הם יישלחו בלעדיו.',
    },
    {
      title: 'שולחים',
      text: 'על כפתור השליחה כתוב כמה מסמכים יישלחו, ובסוגריים כמה לא יישלחו. בחלון [[bulk_send.confirm_title]] מופיע כמה מסמכים יישלחו, לכמה חותמים בסך הכול וכמה מסמכים ינוצלו מהמכסה. לוחצים [[bulk_send.confirm_send]]. בכל מסמך הבקשה יוצאת קודם לחותם הראשון, וכשהוא חותם היא עוברת לבא בתור.',
      note: 'אי אפשר לבטל משלוח שכבר יצא. מסמך שסומן [[bulk_send.row_check.status.error]] בגלל שורה ברשימה לא נשלח ולא נספר במכסה.',
    },
  ],
  check: [
    'המשלוח מופיע ב[[bulk_send.history]] בעמוד [[bulk_send.title]], ולידו כמה מסמכים לא נשלחו, אם יש כאלה. כשפותחים אותו, כל מסמך מקובץ מופיע לפי העמודה והערך, למשל "דירה: 1", עם החותמים שלו לפי הסדר והמצב של כל אחד.',
    'מסמך שלא נשלח מסומן [[bulk_send.detail.status.skipped]], עם הסיבה שבדיקת השורות נתנה. הסינון [[bulk_send.detail.filter.skipped]] מציג רק אותם, ו[[bulk_send.detail.export]] מוריד את המעקב לקובץ.',
    'כל מסמך הוא תגובה בטופס. בלשונית [[forms.show.nav.submissions]] פותחים אותה ורואים את [[signing.timeline.title]]: שלב רשות שדולג מסומן [[signing.timeline.detail.skipped]], וחותמים שמשתמשים באותה כתובת מסומנים [[signing.timeline.shared_email]].',
    'כשכל החותמים סיימו, הסבב מסומן [[signing.status.completed]]. אם ה-PDF החתום כולל [[editor.preview.pdf.certificate.title]] (בטפסים חדשים זו ברירת המחדל), שלבים שדולגו מופיעים בו תחת [[editor.preview.pdf.certificate.chain.skipped_title]]. האישור הוא מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר. כדי לבדוק את המסמך בהמשך, ראו [איך בודקים מסמך שנחתם ב-Formy](/help/check-signed-document).',
  ],
  sections: [
    {
      title: 'דוגמה: ועד בית שאוסף חתימות של בעלי הדירות',
      paragraphs: [
        'זו הרשימה שבצילומים למעלה. הטופס מקבל עד שלושה חותמים: השלב הראשון נשלח לנמען, ושני השלבים הבאים הם שלבי רשות על שדות מייל מוסתרים. מקבצים לפי "דירה".',
      ],
      table: {
        caption: 'רשימה לדוגמה: שורה לכל בעלים, לפי סדר החתימה',
        headers: ['דירה', 'שם', 'מייל'],
        rows: [
          ['1', 'דנה לוי', '`dana.levi@example.com`'],
          ['1', 'יואב כהן', '`yoav.cohen@example.com`'],
          ['2', 'רונית אברהם', '`avraham.home@example.com`'],
          ['2', 'אבי אברהם', '`avraham.home@example.com`'],
          ['3', 'מיכל גבאי', '`michal.gabay.example.com`'],
          ['4', 'שירה מזרחי', '`shira.m@example.com`'],
          ['4', 'עומר מזרחי', '`omer.m@example.com`'],
          ['4', 'נועה מזרחי', '`noa.m@example.com`'],
        ],
      },
      notes: [
        'דירה 1: מסמך אחד. דנה לוי חותמת ראשונה ויואב כהן שני, והשלב השלישי ידולג.',
        'דירה 2: שני החותמים משתמשים באותו מייל. המסמך יישלח עם הערה, וכל אחד מהם יקבל קישור משלו ויאשר את שמו לפני החתימה.',
        'דירה 3: בכתובת חסר @, ולכן המסמך לא יישלח עד שמתקנים אותה.',
        'דירה 4: שלושה חותמים, לפי הסדר ברשימה. השמות והכתובות בדויים.',
      ],
    },
    {
      title: 'מה בודקת בדיקת השורות',
      paragraphs: [
        'כל ממצא מופיע מתחת למסמך שלו, וליד כל מסמך כתוב מאילו שורות ברשימה הוא נבנה. אלה הממצאים, ומה קורה למסמך בכל אחד מהם:',
      ],
      table: {
        caption: 'ממצאים בבדיקת השורות ומה קורה למסמך',
        headers: ['מה נמצא', 'מה קורה למסמך'],
        rows: [
          ['כתובת מייל חסרה או לא תקינה באחת השורות של המסמך', 'לא יישלח'],
          ['אותה כתובת בשתי שורות נפרדות, ברשימה בלי קיבוץ', 'השורה המאוחרת לא תישלח'],
          ['בקבוצה אין שורה לשלב שאינו שלב רשות', 'לא יישלח'],
          ['בקבוצה יש יותר שורות משלבי החתימה בטופס', 'לא יישלח'],
          ['בשורה אין ערך בעמודת הקיבוץ', 'השורה לא תישלח'],
          ['אין למי לשלוח את אחד השלבים, למשל כי הכתובת הקבועה בטופס לא תקינה', 'זו בעיה בטופס ולא ברשימה: אי אפשר לשלוח עד שמתקנים את הסבב בעורך'],
          ['כמה חותמים במסמך משתמשים באותו מייל', 'יישלח עם הערה. כל אחד מהם יקבל קישור משלו ויאשר את שמו לפני החתימה'],
          ['אותו חותם מופיע במסמך פעמיים', 'יישלח עם הערה, והחותם יתבקש לחתום פעמיים'],
          ['שורות של אותו מסמך ממלאות שדה בערכים שונים', 'יישלח עם הערה, עם הערך מהשורה הראשונה'],
          ['בשלב שנשלח ב-SMS חסר מספר טלפון, או שהמספר לא תקין', 'יישלח עם הערה, והקישור יישלח במייל'],
          ['לשלב רשות אין חותם', 'יישלח, והשלב ידולג'],
          ['מייל משותף, השלב דורש קוד ובשורה של החותם יש מספר נייד', 'יישלח, והקוד יישלח לחותם ב-SMS (בתנאים שבסעיף הבא)'],
        ],
      },
    },
    {
      title: 'כשכמה חותמים משתמשים באותו מייל',
      paragraphs: [
        'בני זוג, הורים או שותפים משתמשים לפעמים בתיבת מייל אחת. המסמך נשלח גם כך: כל חותם מקבל קישור אישי משלו, ואם בשלב מופעלת [[editor.signing.require_otp]], גם קוד משלו. הקוד, ההמתנה לפני שליחת קוד נוסף ומספר הניסיונות להקליד אותו נפרדים לכל חותם, כך שקוד של אחד לא משפיע על השני.',
        'בדף החתימה כל אחד מהם ממלא את [[signing.statement.heading]]: מקליד את השם ב[[signing.statement.name_label]] ומסמן [[signing.statement.declare]]. שם שונה מהשם שבשורה שלו לא חוסם את החתימה, אבל ההבדל נרשם. בתעודת ההשלמה נרשמים התיבה המשותפת, השם שהוקלד, אם הוא תואם, ולאן נשלח הקוד.',
        'אם השלב דורש קוד ויש מספר נייד של החותם עצמו, הקוד נשלח אליו ב-SMS. בשליחה מרוכזת זה המספר מעמודת הטלפון בשורה שלו, ובסבב של טופס זה המספר של שלב שערוץ השליחה שלו הוא SMS. אחרת הקוד נשלח לתיבה המשותפת, ובדף כתוב [[signing.verify.shared_mailbox_note]]',
      ],
      notes: [
        `SMS זמין ממסלול ${smsPlan}, לא בתקופת הניסיון, מנצל קרדיט הודעות, ומגיע רק למספר שיש עליו אישור רשום לקבלת הודעות בסביבת העבודה שלכם. כשה-SMS לא יוצא, הקוד נשלח במייל.`,
        'השם שהחותם מקליד הוא הצהרה שלו, לא הוכחה למי חתם. קוד שנשלח לתיבה שכמה אנשים משתמשים בה לא מראה מי מהם חתם, וקוד ב-SMS מראה רק גישה לטלפון.',
      ],
    },
  ],
  problems: [
    {
      problem: 'החלק [[bulk_send.import.grouping.title]] לא מופיע',
      fix: 'הוא מופיע רק אחרי שבוחרים [[bulk_send.mode.sign]] ומדביקים רשימה או מעלים קובץ בלשונית [[bulk_send.step_recipients.tab_import]]. ברשימה בלי שורת כותרות, כשהטופס מקבל חותם אחד בלבד, הוא לא מופיע. נמענים מקבוצות או מאנשי הקשר לא מקובצים: כל איש קשר מקבל מסמך משלו.',
    },
    {
      problem: 'אי אפשר לבחור עמודה לקיבוץ',
      fix: 'אם כתוב [[bulk_send.import.grouping.needs_header]] הוסיפו בראש הרשימה שורת כותרות עם עמודת מייל. אם כתוב [[bulk_send.import.grouping.no_slots]] כל השלבים בסבב הם [[editor.signing.mode_fixed]]: הוסיפו לטופס שלב [[editor.signing.mode_from_field]] לכל חותם מהרשימה, כמו בשלב 1.',
    },
    {
      problem: 'מסמך לא יישלח כי יש בו יותר חותמים ממה שהטופס מקבל',
      fix: 'בטופס צריך שלב חתימה לכל חותם. ליד ההערה יש קישור [[bulk_send.step_form.configure_chain]], שפותח את הטופס בעורך בלשונית חדשה. הוסיפו שדה מייל ושלב לכל חותם נוסף, והפעילו בו [[editor.signing.optional_step]] כדי שמסמכים עם פחות חותמים ידלגו עליו. כמה שלבים אפשר להוסיף: עד 5 ב-Lite ועד 10 ב-Basic. מ-Pro אין מגבלת שלבים, רק תקרה של 20 משתתפים בסבב.',
    },
    {
      problem: 'מסמך שלם לא יישלח בגלל כתובת אחת',
      fix: 'כשהכתובת של אחד החותמים חסרה או לא תקינה, המסמך כולו לא יישלח, כדי שלא ייצא מסמך בלי אחד מהחותמים שלו. תקנו את הכתובת והדביקו שוב. שלב רשות מדלג רק כשאין בקבוצה שורה לחותם שלו, לא כשיש שורה עם כתובת לא תקינה.',
    },
    {
      problem: 'בבדיקה כתוב שחסר חותם לשלב',
      fix: 'בקבוצה יש פחות שורות מהשלבים שאינם שלבי רשות, ולכן המסמך לא יישלח. הוסיפו שורה לחותם החסר, או הפעילו בשלב [[editor.signing.optional_step]] אם לא תמיד יש לו חותם.',
    },
    {
      problem: 'בראש הבדיקה כתוב [[bulk_send.row_check.issue.same_address_all_steps]]',
      fix: 'הרשימה לא מקובצת, ולכן כל השלבים בטופס יוצאים לאדם שבשורה. חזרו לשלב [[bulk_send.steps.recipients]] ובחרו עמודה ב[[bulk_send.import.grouping.label]].',
    },
    {
      problem: 'שורה לא תישלח כי הכתובת שלה כבר מופיעה בשורה אחרת',
      fix: 'בלי קיבוץ, כל כתובת מקבלת מסמך אחד, והשורה המאוחרת יותר לא נשלחת. אם שני האנשים צריכים לחתום על אותו מסמך, קבצו את השורות לפי עמודה. אם כל אחד צריך מסמך משלו, תנו לכל אחד כתובת משלו.',
    },
    {
      problem: 'חותם עם מייל משותף קיבל את הקוד לתיבה המשותפת ולא ב-SMS',
      fix: `הקוד יוצא ב-SMS רק כשהשלב דורש קוד ובשורה של החותם יש מספר נייד, ואז בדיקת השורות כותבת זאת ליד המסמך. גם אז ה-SMS יוצא רק ממסלול ${smsPlan}, לא בתקופת הניסיון, כשיש קרדיט הודעות ויש אישור רשום למספר. אחרת הקוד נשלח לתיבה המשותפת, והתעודה מתעדת לאן הוא נשלח.`,
    },
  ],
  limits: {
    caption: 'שליחה מרוכזת עם כמה חותמים לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'שליחה מרוכזת', 'שלבים בסבב', 'מסמכים חתומים'],
    rows: planRows([includedCell('bulk_send', { yes: 'כלולה', no: 'לא כלולה' }), steps, signed]),
  },
  limitNotes: [
    'שליחה מרוכזת לא זמינה בתקופת הניסיון.',
    'עד 5,000 שורות ברשימה אחת. כל שורה היא חותם, כך שמסמך של שלושה בעלים תופס שלוש שורות.',
    'כל חותם צריך שלב משלו בסבב, ולכן מספר השלבים בסבב הוא גם התקרה למספר החותמים במסמך.',
    'מסמך נספר פעם אחת במכסה, לא משנה כמה אנשים חותמים עליו. אם היתרה לא מספיקה לכל המסמכים שיישלחו, לא נשלח דבר.',
  ],
  cannot: [
    'להחתים כמה אנשים על אותו מסמך באותו זמן. במסמך אחד החותמים חותמים אחד אחרי השני, לפי סדר השורות.',
    'לקבץ נמענים שבחרתם מקבוצות או מאנשי הקשר. הקיבוץ עובד רק על רשימה שמדביקים או מעלים.',
    'לקרוא קובץ Excel ישירות. מעתיקים את הטבלה מהגיליון ומדביקים, או שומרים אותה כקובץ CSV.',
    'לבטל משלוח שכבר יצא. את הסבב של מסמך מסוים אפשר לעצור מתוך התגובה, ב[[signing.timeline.cancel]].',
    'להוכיח מי חתם כשכמה חותמים משתמשים באותו מייל. השם שמוקלד הוא הצהרה של החותם, והקוד מראה רק גישה לתיבה או לטלפון.',
    'לספק חתימה אלקטרונית מאושרת. החתימה ב-Formy היא חתימה אלקטרונית רגילה עם תיעוד ראיות.',
  ],
  related: [
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/help/check-signed-document', label: 'איך בודקים מסמך שנחתם ב-Formy' },
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/batch-fill-from-a-list', label: 'איך יוצרים תגובה לכל שורה ברשימה במילוי מרוכז' },
  ],
}
