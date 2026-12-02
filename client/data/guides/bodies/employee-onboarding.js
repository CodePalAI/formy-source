/**
 * /guides/employee-onboarding: onboarding a new employee remotely, from the
 * details payroll needs to a signed employment agreement and the documents,
 * across separate Formy forms.
 *
 * Sources, checked 2026-10-17 against production version 22b720cfb
 * (/api/content/feature-flags) and the code:
 * - the templates' own forms: employee-onboarding-form-template.json (three
 *   pages, bank and pension, a privacy notice, no signature, no file field),
 *   employment-agreement-form-template (the employee signature field, the
 *   sections and the declaration in text blocks, the PDF download on the
 *   thank-you page), hr-policy-acknowledgment (a required checkbox, no
 *   signature, read from /api/templates), employee-equipment-handover
 *   (optional photos and an optional signature);
 * - bulk send: api/app/Services/BulkSend/BulkSendService.php (fill mode links to
 *   the public form with the recipient's values in the URL, reserves no quota,
 *   reminders by hand at most every 24 hours; invites valid 30 days in
 *   api/config/bulk_send.php; sign mode routes a prepared submission to the
 *   recipient as a round participant), bulk_send.* in he.json;
 * - what a round participant sees: ParticipantSigningController::document()
 *   and SigningFlowService::snapshotFieldLabels() list answered fields only, so
 *   a text block is not on the signing page; the pages of an original PDF are
 *   (docs/features/document-signing.mdx);
 * - the completion email goes to the round's participants, the owner and the
 *   respondent (at the email answer chosen under "בסיום הסבב", the first
 *   answered one by default), with the signed PDF attached or a download link
 *   when it is too large (SigningNotifier::announceOutcome, OutcomeRecipients,
 *   DeliverSignedCopiesJob, messages.mail.signing_outcome);
 * - "הורדת כל הגרסאות" downloads every version of the routed document
 *   (SigningArchiveBuilder); new forms include the completion certificate
 *   (Form::booted);
 * - Google Drive copies uploads and drawn signature images only
 *   (client/data/seo/google-drive-integration.js, manifest google-drive);
 * - plans from lib/billing/plan-matrix.js, equal to the live matrix that day.
 * Official sources (read 2026-10-17): the Notice to Employee Law on Nevo
 * (s.1, s.2(ב), s.2(ד); text current to 18-09-2023); the Tax Authority's rules
 * for electronic Form 101 of 12 January 2026 (the 2026 list of approved
 * software houses; the employer's certified electronic signature) and the
 * printable form (revision 11.2025); the pension extension order, s.6(ה)
 * (Yalkut HaPirsumim 6302, 27.9.2011); Privacy Protection Law Amendment 13
 * (Sefer HaChukim 3287, 14.8.2024, in force a year after publication);
 * Electronic Signature Law Amendment 3 (Sefer HaChukim 2696, 28.2.2018,
 * s.3א, the burden of proving a signature).
 * Brief and claims ledger: docs/seo/briefs/guides/_batch-2026-10-17.md.
 */

import { HELP_PLAN_NAMES, formatCount, includedCell, planRows } from '../../../lib/help/plans.js'

const signed = (tier, key) => {
  const limit = tier.limits.signed_submissions_limit
  if (limit === null) return 'ללא הגבלה'
  return key === 'free' ? `${formatCount(limit)} בחודש קלנדרי` : `${formatCount(limit)} בחודש`
}
const price = (tier) => {
  const { monthly, yearly } = tier.price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${formatCount(monthly)} לחודש, או ₪${formatCount(yearly)} לחודש בחיוב שנתי`
}

export default {
  answer: [
    'קליטת עובד חדש מרחוק ב-Formy בנויה משלושה טפסים נפרדים שהעובד מקבל בקישור אישי ופותח בטלפון: טופס פרטים לשכר ולפנסיה, הסכם עבודה שהוא קורא וחותם עליו, ובקשה למסמכים שנשמרים בתיקייה שלו ב-Google Drive. המעסיק מוסיף את החתימה שלו בשלב שני, אחרי העובד, ומוריד PDF חתום עם תעודת השלמה.',
    `טופס הפרטים ואישור הנהלים לא דורשים חתימה, ולכן הם זמינים בכל המסלולים ללא הגבלה. הסכם חתום נספר במכסת המסמכים החתומים: ב-${HELP_PLAN_NAMES.free} עד 5 בחודש. שליחה לכמה עובדים בבת אחת, קבצים מהעובד וחיבור Drive זמינים ממסלול ${HELP_PLAN_NAMES.lite}, ותיקייה לכל עובד ב-Drive מ-${HELP_PLAN_NAMES.basic}. טופס 101 נשאר מחוץ ל-Formy, במערכת שאישרה רשות המסים או בטופס הרשמי.`,
  ],
  facts: [
    { term: 'מה העובד מקבל', detail: 'קישור אישי לכל טופס. בלי חשבון ובלי אפליקציה, בדפדפן של הטלפון.' },
    { term: 'מי חותם', detail: 'העובד קודם, בטופס עצמו, והמעסיק אחריו, בשלב בסבב החתימות.' },
    { term: 'עלות ב-Free', detail: 'טופס פרטים ללא הגבלה, ועד 5 מסמכים חתומים בחודש.' },
    { term: 'מ-Lite', detail: 'שליחה מרוכזת עם ערכים לכל עובד, קבצים מהעובד ו-Google Drive.' },
    { term: 'לא ב-Formy', detail: 'טופס 101, חישוב השכר וההפרשות לקרן הפנסיה.' },
  ],
  chain: {
    title: 'התהליך במבט אחד',
    intro: 'כל שורה היא טופס נפרד ב-Formy, עם התגובות שלו. הסדר המומלץ הוא הסדר בטבלה: קודם הפרטים שהשכר צריך, אחר כך ההסכם, ובסוף המסמכים.',
    table: {
      caption: 'שלבי קליטת עובד חדש ב-Formy: מי פועל, מה קורה ובאיזה מסלול',
      headers: ['שלב', 'מי פועל', 'מה קורה ב-Formy', 'מסלול'],
      rows: [
        ['פרטים לשכר ולפנסיה', 'העובד', 'ממלא את טופס הקליטה מקישור אישי: טלפון, תפקיד, תאריך התחלה, חשבון בנק וקרן פנסיה', 'כל המסלולים'],
        ['הסכם עבודה', 'העובד, ואחריו המעסיק', 'העובד קורא את ההסכם, כשהתנאים כבר כתובים בו ונעולים, וחותם. המעסיק חותם אחריו בקישור משלו', 'כל המסלולים, במכסת המסמכים החתומים'],
        ['אישור קריאת נהלים', 'העובד', 'מסמן שקרא נוהל בגרסה מסוימת. תיבת אישור, לא חתימה', 'כל המסלולים'],
        ['מסמכים', 'העובד', 'מעלה קבצים לטופס, והם מועתקים לתיקייה שלו ב-Google Drive', `${HELP_PLAN_NAMES.lite} ומעלה. תיקייה לכל עובד מ-${HELP_PLAN_NAMES.basic}`],
        ['מעקב ותיוק', 'המעסיק', 'רואה מי השלים מה, שולח תזכורת, מוריד PDF חתום ומייצא את הפרטים ל-Excel', 'כל המסלולים'],
        ['טופס 101 ופנסיה', 'העובד ומחלקת השכר', 'לא ב-Formy: במערכת השכר, במערכת 101 מאושרת או בטופס הרשמי', 'לא רלוונטי'],
      ],
    },
    figure: 'prefillPhone',
  },
  before: {
    title: 'לפני שמתחילים: מה מעסיק בישראל צריך מעובד חדש, ומה Formy עושה בזה',
    paragraphs: [
      'הטבלה מסכמת את המסמכים של עובד חדש לפי המקורות הרשמיים שבסוף העמוד, ובאיזה מהם Formy יכולה לעזור. היא לא ייעוץ משפטי: חוזה העבודה, ההסכם הקיבוצי וצו ההרחבה שחלים עליכם קובעים את הפרטים, ואותם בודקים עם מי שמכין אצלכם את השכר.',
    ],
    table: {
      caption: 'מסמכי עובד חדש: מה המקורות הרשמיים אומרים, ואיפה זה נעשה',
      headers: ['מסמך', 'מה אומרים המקורות הרשמיים', 'איפה זה נעשה'],
      rows: [
        ['הודעה על תנאי העבודה', 'חוק הודעה לעובד: הודעה בכתב לא יאוחר מ-30 ימים מתחילת העבודה, ו-7 ימים לעובד שעוד לא מלאו לו 18. הסכם עבודה בכתב שכולל את כל הפרטים שהחוק מונה, ונמסר בזמן, ממלא את החובה.', 'בטופס ההסכם ב-Formy. התבנית מרכזת את עיקרי הפרטים שהחוק מונה; עברו עליה מול הרשימה המלאה בחוק'],
        ['טופס 101', 'העובד ממלא אותו כשהוא מתחיל לעבוד ובתחילת כל שנת מס. טופס 101 אלקטרוני ממולא רק במערכת שאישרה רשות המסים, והמעסיק חותם על הקובץ בחתימה אלקטרונית מאושרת.', 'לא ב-Formy. בטופס הרשמי להדפסה, או באחת המערכות שברשימה של רשות המסים'],
        ['ביטוח פנסיוני', 'לפי צו ההרחבה, עובד שכבר מבוטח בביטוח פנסיוני זכאי להפרשות מהיום הראשון. ההפרשות מתבצעות אחרי 3 חודשי עבודה או בתום שנת המס, המוקדם מביניהם, רטרואקטיבית ליום תחילת העבודה. עובד שאינו מבוטח זכאי בתום 6 חודשים.', 'השאלה אם יש לעובד קרן נמצאת בטופס הקליטה. ההצטרפות וההפרשות נעשות במערכת השכר'],
        ['פרטי חשבון בנק', 'נדרשים כדי להעביר את השכר.', 'בטופס הקליטה ב-Formy'],
      ],
    },
    list: [
      'חוק הגנת הפרטיות חל על מה שאתם אוספים, ותיקון 13 לחוק נכנס לתוקף באוגוסט 2025. מי שמבקש מידע אישי צריך לומר אם חובה למסור אותו, למה הוא נאסף, מי יקבל אותו, ואת הזכות לעיין בו ולתקן אותו. בתבנית הקליטה יש פסקה כזו, עם סוגריים שבהם משלימים את הפרטים שלכם.',
      'בתבנית הקליטה אין שדה לתעודת זהות, לכתובת או לתאריך לידה: אלה נמסרים בטופס 101, שם רשות המסים מבקשת גם צילום של תעודת הזהות עם הספח. אל תוסיפו לטופס הקליטה צילום תעודה או פרטי בריאות שאין להם שימוש מוגדר.',
    ],
  },
  stagesTitle: 'שלב אחר שלב',
  stages: [
    {
      id: 'prepare',
      title: 'מכינים שלושה טפסים מהתבניות',
      summary: 'מעתיקים לחשבון את תבנית טופס הקליטה, את תבנית הסכם העבודה ואת תבנית אישור הנהלים, ועוברים על השדות לפני שעובד ראשון רואה אותם.',
      steps: [
        'פותחים את [תבנית טופס הקליטה](/templates/employee-onboarding-form-template), את [תבנית הסכם העבודה](/templates/employment-agreement-form-template) ואת [תבנית אישור קריאת הנהלים](/templates/hr-policy-acknowledgment-form-template), ומשתמשים בכל אחת. כל תבנית הופכת לטופס נפרד בחשבון.',
        'בטופס הקליטה מחליפים את `[שם העסק]` בשם העסק, וכותבים בסוגריים שבטקסט איפה העובד ממלא אצלכם את טופס 101 ולמי מועברים פרטי השכר.',
        'בטופס ההסכם עוברים על כל סעיף עם מי שמלווה אתכם משפטית, ומשווים אותו לרשימת הפרטים בחוק הודעה לעובד. למשל, אם חל עליכם הסכם קיבוצי, החוק מבקש לציין את ארגון העובדים.',
        'יש לכם כבר הסכם עבודה ב-PDF? אפשר להשתמש בו במקום תבנית ההסכם: ב[[editor.settings_button]], בלשונית [[editor.settings_modal.submission]], בחלק [[document_template.settings_title]], מעלים אותו ב[[document_template.add_document]] וממקמים עליו את השדות. כל מי שחותם רואה את העמודים המקוריים.',
      ],
      notes: [
        'למה שלושה טפסים ולא אחד: כל טופס שומר את התגובות שלו ומפיק PDF משלו. טופס הפרטים נשאר בלי חתימה ולכן לא נספר במכסה, וההסכם החתום עומד בפני עצמו.',
        'יש לכם טופס פרטי עובד מודפס או בקובץ Word? במקום תבנית הקליטה אפשר [להפוך אותו לטופס מקוון](/features/paper-form-to-digital). עוברים על הטיוטה מול המקור, ומוחקים ממנה שדות שתבנית הקליטה משאירה בחוץ בכוונה, כמו צילום תעודה.',
      ],
    },
    {
      id: 'details',
      title: 'שולחים לעובד את טופס הפרטים בקישור אישי',
      summary: 'העובד מקבל קישור שבו התפקיד ותאריך ההתחלה כבר כתובים, וממלא בעצמו את הטלפון, חשבון הבנק וקרן הפנסיה, בשלושה עמודים קצרים.',
      steps: [
        'בעורך בוחרים שדה שהמעסיק קובע, למשל התפקיד, ותחת [[editor.field_state.label]] בוחרים [[editor.field_state.disabled]]. השדה יוצג לעובד עם הערך, בלי אפשרות לשנות אותו.',
        'לעובד אחד: בלשונית [[forms.show.nav.share]] לוחצים [[forms.share.url_prefill.cta]], ממלאים רק את מה שצריך להגיע מלא ולוחצים [[forms.share.url_prefill.generate]]. את הקישור שולחים במייל או בהודעה.',
        `לכמה עובדים בבת אחת (מ-${HELP_PLAN_NAMES.lite}): פותחים [[bulk_send.title]], בוחרים [[bulk_send.mode.fill]] ואת טופס הקליטה. ב[[bulk_send.step_recipients.tab_import]] מעלים קובץ CSV, שבו עמודה בשם של שדה ממלאת אותו לכל עובד. [[bulk_send.import.download_template]] נותן קובץ עם העמודות הנכונות.`,
        'העובד פותח את הקישור, ממלא ושולח. התגובה מופיעה בלשונית [[forms.show.nav.submissions]] של טופס הקליטה.',
      ],
      notes: [
        'ערכים בקישור גלויים למי שמקבל אותו, ושדה נעול מונע עריכה בטופס עצמו, לא בכתובת. לכן לא שמים בקישור מספר זהות או שכר, ובודקים את מה שהתקבל לפני שמעבירים אותו לשכר.',
        `בשליחה למילוי (מ-${HELP_PLAN_NAMES.lite}), הקישור של כל עובד תקף 30 ימים, ואין תזכורות אוטומטיות: הכפתור [[bulk_send.remind]] שולח תזכורת למי שעוד לא מילא, לכל היותר פעם ב-24 שעות לכל עובד.`,
      ],
      figures: ['prefillShare'],
      help: '/help/personal-prefilled-link',
    },
    {
      id: 'agreement',
      title: 'העובד חותם על הסכם העבודה, ואחריו המעסיק',
      summary: 'שולחים לעובד את טופס ההסכם עם תנאי ההעסקה שמולאו מראש ונעולים. הוא קורא את כל הסעיפים, משלים את הפרטים שלו וחותם, ואז Formy שולחת את ההסכם למעסיק לחתימה שנייה.',
      steps: [
        'בטופס ההסכם נועלים את השדות של התנאים: התפקיד, תאריך ההתחלה, היקף המשרה, השכר ותקופת הניסיון. את פרטי העובד ואת החתימה משאירים פתוחים. שדה החתימה בתבנית כבר מסומן [[editor.field_state.required]].',
        'בהגדרות הטופס ([[editor.settings_button]]), בלשונית [[editor.settings_modal.submission]], בקטע [[editor.signing.title]], מפעילים [[editor.signing.enable]] ולוחצים [[editor.signing.add_step]]. ב[[editor.signing.step_action]] בוחרים [[editor.signing.action_sign]], וב[[editor.signing.recipient_source]] בוחרים [[editor.signing.mode_fixed]] ואת הכתובת של מי שחותם בשם המעסיק. שומרים ב[[editor.signing.save]].',
        `שולחים לכל עובד קישור עם התנאים שלו, אחד אחד או ב[[bulk_send.mode.fill]] (מ-${HELP_PLAN_NAMES.lite}). העובד רואה את כל הטופס, כולל ההסברים וההצהרה שבסוף, ממלא, חותם ושולח.`,
        'מי שחותם בשם המעסיק מקבל מייל עם קישור אישי. הוא רואה את מה שהעובד מילא, ויכול ללחוץ [[signing.cta_sign]], לבקש [[signing.cta_changes]] או ללחוץ [[signing.cta_decline]].',
      ],
      notes: [
        `חשוב: מי שמקבל מסמך כשלב בסבב החתימות רואה בעמוד החתימה את השדות שמולאו, אבל לא את בלוקי הטקסט של הטופס. לכן העובד ממלא וחותם בטופס עצמו, ולא כשלב בסבב, וכך הוא קורא כל סעיף. גם [[bulk_send.mode.sign]] (מ-${HELP_PLAN_NAMES.lite}) שולחת את המסמך כשלב בסבב, ולכן היא מתאימה כאן רק להסכם ב-PDF מקורי, שהעמודים שלו מוצגים לכל חותם.`,
        'מסמך נספר במכסה פעם אחת, גם כשגם העובד וגם המעסיק חותמים עליו. [[editor.signing.require_otp]] כבויה כברירת מחדל. כשמפעילים אותה, מי שחותם בשלב מקבל קוד, והקוד מוכיח גישה לתיבת המייל או לטלפון, לא זהות.',
      ],
      figures: ['roundSettings'],
      help: '/help/signing-round-signer-order',
    },
    {
      id: 'policy',
      title: 'אישור קריאת הנהלים, בלי חתימה',
      summary: 'טופס אישור הנהלים אוסף את שם העובד, את הנוהל ואת הגרסה שקרא, ותיבת אישור חובה. הוא לא חתימה, ולכן לא נספר במכסה.',
      steps: [
        'בטופס אישור הנהלים כותבים ברשימת המסמכים את הנהלים שלכם, ובשדה הגרסה את מספר הגרסה או את החודש שבו פורסמה.',
        'מוסיפים לטקסט הפתיחה של הטופס קישור לנוהל עצמו, כדי שהעובד יקרא אותו לפני שהוא מסמן.',
        `שולחים את הקישור יחד עם טופס הקליטה, או בשליחה מרוכזת (מ-${HELP_PLAN_NAMES.lite}) לכל העובדים כשנוהל מתעדכן.`,
      ],
      notes: [
        'צריך חתימה של העובד על נוהל מסוים? מוסיפים לטופס שדה [[block.signature]]. מאותו רגע כל אישור נספר כמסמך חתום.',
      ],
    },
    {
      id: 'documents',
      title: 'העובד מעלה מסמכים, והם נשמרים בתיקייה שלו ב-Google Drive',
      summary: `מוסיפים לטופס הקליטה שדה [[block.files]] רק למסמכים שאתם באמת צריכים, ומחברים את הטופס ל-Google Drive (שניהם מ-${HELP_PLAN_NAMES.lite}). כל קובץ מועתק לתיקייה ש-Formy יוצרת, ומ-${HELP_PLAN_NAMES.basic} גם לתת-תיקייה בשם של העובד.`,
      steps: [
        `בעורך מוסיפים שדה [[block.files]] ונותנים לו שם שמסביר מה להעלות, למשל אישור על ניהול חשבון. העלאת קבצים זמינה ממסלול ${HELP_PLAN_NAMES.lite}.`,
        'בלשונית [[forms.show.nav.integrations]] מוסיפים את Google Drive ומחברים את חשבון Google של העסק.',
        'ב[[integrations.google_drive.root_folder]] כותבים למשל `קליטת עובדים`. Formy יוצרת את התיקייה הזו ב-Drive כשמגיע הקובץ הראשון.',
        `ב[[integrations.google_drive.folder_path]] בוחרים את שדות השם, כדי שלכל עובד תהיה תיקייה משלו. זה זמין ממסלול ${HELP_PLAN_NAMES.basic}; בלי זה כל הקבצים נשמרים בתיקיית השורש.`,
        'שולחים תגובת בדיקה עם קובץ ובודקים שהוא הגיע לתיקייה הנכונה.',
      ],
      notes: [
        'ל-Drive עוברים רק קבצים שהועלו ותמונות של חתימות שצוירו בטופס. התשובות עצמן, ה-PDF של התגובה וההסכם החתום לא עוברים, ונשארים ב-Formy.',
        'מחיקת תגובה ב-Formy לא מוחקת את העותק ב-Drive. מי שמקבל גישה לתיקייה ב-Drive רואה את כל הקבצים שבה.',
      ],
      figures: ['driveSettings'],
      help: '/help/connect-google-drive',
    },
    {
      id: 'track',
      title: 'עוקבים, מורידים PDF חתום ומעבירים לשכר',
      summary: 'בכל טופס רואים מי שלח ומי עוד לא. בהסכם רואים את מצב סבב החתימות ומורידים PDF חתום עם תעודת ההשלמה, ואת פרטי הקליטה מייצאים ל-Excel כדי להזין אותם במערכת השכר.',
      steps: [
        'בטופס ההסכם פותחים תגובה ורואים את [[signing.timeline.title]]: מי השלים, למי נשלחה בקשה ומתי. משם אפשר [[signing.timeline.remind]], או [[signing.timeline.reassign]] אם הבקשה נשלחה לכתובת לא נכונה.',
        'מי שלא חתם מקבל תזכורת אוטומטית 72 שעות אחרי ההזמנה, ועוד אחת כל 72 שעות, עד שלוש. הקישור שלו תקף 14 ימים כברירת מחדל.',
        'כשהסבב [[signing.status.completed]], הכפתור [[signing.timeline.download_all]] מוריד קובץ אחד עם כל הגרסאות: ההסכם כפי שהעובד שלח אותו, ואחרי חתימת המעסיק. בטפסים חדשים ה-PDF כולל כברירת מחדל [[editor.form_settings.pdf.include_signature_certificate]].',
        'בטופס הקליטה לוחצים [[editor.export.button]] ובוחרים [[editor.export.formats.xlsx]], כדי לקבל טבלה של כל העובדים החדשים.',
      ],
      notes: [
        `כשהמעסיק חותם והסבב מסתיים, העובד, מי שחתם כשלב בסבב ואתם מקבלים מייל עם ההסכם החתום הסופי ב-PDF מצורף. העובד מקבל אותו בכתובת שכתב בשאלת האימייל של הטופס, ושאלה אחרת בוחרים בהגדרות הסבב, תחת [[editor.signing.round_end_title]]. קובץ גדול מדי לצירוף מגיע כקישור להורדה. בתבנית ההסכם כבר מופעל [[editor.form_settings.pdf.show_on_thank_you]], כך שהעובד יכול להוריד את מה שחתם מיד אחרי השליחה, ו[[editor.field_panel.submission_copy.title]] (מ-${HELP_PLAN_NAMES.lite}) שולחת לו את אותו PDF במייל.`,
        'התאריכים בקובצי הייצוא רשומים לפי שעון UTC. עובד ששלח את הטופס אחרי חצות שעון ישראל עשוי להופיע בקובץ ביום הקודם.',
      ],
      figures: ['roundTimeline'],
      help: '/help/check-signed-document',
    },
  ],
  where: {
    title: 'מה נשמר איפה',
    intro: `השאלה הנפוצה ביותר אחרי ההגדרה היא איפה כל דבר נמצא. כך זה עובד כשטופס הקליטה מחובר ל-Google Drive (מ-${HELP_PLAN_NAMES.lite}):`,
    table: {
      caption: 'איפה נשמר כל פריט בקליטת עובד ב-Formy',
      headers: ['מה', 'ב-Formy', 'ב-Google Drive', 'אצל העובד'],
      rows: [
        ['פרטי העובד, הבנק והפנסיה', 'בתגובה של טופס הקליטה, ובייצוא ל-Excel', 'לא', `PDF של מה ששלח, אם הפעלתם [[editor.field_panel.submission_copy.title]] (מ-${HELP_PLAN_NAMES.lite})`],
        ['ההסכם החתום', 'בתגובה של טופס ההסכם, עם כל הגרסאות ותעודת ההשלמה', 'לא', 'מה שהוא עצמו חתם, להורדה בעמוד התודה, והגרסה עם חתימת המעסיק במייל בסיום הסבב'],
        ['קבצים שהעובד העלה', 'בתגובה, ובייצוא [[editor.export.formats.attachments_zip]]', `כן, בתיקיית השורש, ומ-${HELP_PLAN_NAMES.basic} בתיקייה של העובד`, 'לא'],
        ['החתימה שהעובד צייר', 'בתגובה ובמסמך', 'כן, כקובץ תמונה, אם הטופס עם החתימה מחובר ל-Drive', 'במסמך שהוריד'],
        ['חתימת המעסיק בסבב', 'בגרסה החתומה ובתעודת ההשלמה', 'לא', 'בגרסה הסופית, כשתשלחו אותה'],
        ['אישור קריאת הנהלים', 'בתגובה של טופס האישור', 'לא', 'לא'],
        ['טופס 101', 'לא נאסף ב-Formy', 'לא', 'במערכת של המעסיק, או בעותק המודפס'],
      ],
    },
    notes: [
      'תגובות וקבצים ב-Formy נשמרים ב-AWS בארצות הברית, מוצפנים באחסון, והתעבורה בין הדפדפן ל-Formy מוצפנת. כל חבר בסביבת העבודה רואה את התגובות של כל הטפסים בה: אין הרשאה נפרדת לכל עובד.',
      'בהגדרות הטופס, ב[[editor.form_settings.submission.retention_title]], אפשר לקבוע שתגובות יימחקו אחרי תקופה מסוימת. תגובות חתומות לא נמחקות אוטומטית.',
    ],
  },
  plans: {
    title: 'מסלולים ועלות: כמה עובדים בחודש',
    intro: `טופס הקליטה ואישור הנהלים לא דורשים חתימה, ולא נספרים בשום מסלול. מה שנספר הוא הסכם חתום: מסמך אחד לכל עובד, גם כשגם המעסיק חותם. ב-${HELP_PLAN_NAMES.free} זה עד 5 עובדים חדשים בחודש עם הסכם חתום, כל עוד אין לכם באותו חודש מסמכים חתומים אחרים.`,
    table: {
      caption: 'קליטת עובדים לפי מסלול, לפי טבלת המסלולים של Formy',
      headers: ['מסלול', 'הסכמים חתומים', 'שליחה מרוכזת', 'קבצים ו-Drive', 'תיקייה לכל עובד', 'מחיר'],
      rows: planRows([
        signed,
        includedCell('bulk_send'),
        includedCell('file_upload'),
        includedCell('drive_folder_routing'),
        price,
      ]),
    },
    notes: [
      `תקופת הניסיון של 14 יום היא במסלול ${HELP_PLAN_NAMES.basic}, ושליחה מרוכזת לא כלולה בה. בכל המסלולים סבב חתימות כולל לפחות 3 שלבים, ולכן חתימה של העובד ואחריו של המעסיק מתאימה גם ל-${HELP_PLAN_NAMES.free}.`,
      'מסמך שנשלח לחתימה תופס יחידה מהמכסה כבר כשהוא נשמר, ומשחרר אותה אם החותם דוחה או שהקישור פג. במנוי שנתי, המכסה של 12 החודשים משותפת לכל השנה.',
    ],
  },
  cannotTitle: 'מה התהליך הזה לא עושה',
  cannot: [
    'לא ממלא, שולח או מגיש טופס 101. Formy אינה ברשימת המערכות שאישרה רשות המסים לטופס 101 אלקטרוני, והחתימה ב-Formy אינה חתימה אלקטרונית מאושרת.',
    'לא מחשב שכר, לא מצרף את העובד לקרן הפנסיה ולא מדווח לביטוח הלאומי. את הפרטים מעבירים למערכת השכר.',
    'לא מאחד את המסמכים לתיק עובד אחד ולא שולח קישור אחד לכל הטפסים. כל טופס שומר את התגובות שלו.',
    'לא מגביל צפייה לפי עובד. כל חבר בסביבת העבודה רואה את כל התגובות שבה.',
    'לא שומר את ההסכם החתום או את ה-PDF ב-Google Drive. ל-Drive עוברים רק קבצים ותמונות של חתימות.',
    'לא שולח תזכורות אוטומטיות על טופס למילוי. תזכורות אוטומטיות יש רק לשלבים בסבב החתימות.',
    'לא שולח SMS לעובד בלי הסכמה מתועדת, ולא שולח הודעות וואטסאפ.',
    'לא מספק חתימה אלקטרונית מאושרת. החתימה ב-Formy היא חתימה אלקטרונית רגילה, עם תיעוד ראיות.',
  ],
  templatesIntro: 'כל תבנית נפתחת בתצוגה מקדימה, ואפשר להעתיק אותה לחשבון ולשנות בה כל שדה. מה שכתוב ליד כל תבנית נבדק מול הטופס שלה.',
  templates: [
    { slug: 'employee-onboarding-form-template', title: 'טופס קליטת עובד חדש', role: 'שלושה עמודים: פרטי קשר ותפקיד, חשבון בנק וקרן פנסיה, ואיש קשר לשעת חירום, עם הסבר על השימוש בפרטים. בלי חתימה ובלי שדה קבצים.' },
    { slug: 'employment-agreement-form-template', title: 'הסכם עבודה אישי', role: 'פרטי המעסיק והעובד, תנאי ההעסקה, תנאים סוציאליים והצהרה, ושדה חובה לחתימת העובד.' },
    { slug: 'hr-policy-acknowledgment-form-template', title: 'אישור קריאת נהלים ומדיניות', role: 'בחירת הנוהל והגרסה, תיבת אישור חובה וחתימה לבחירה.' },
    { slug: 'employee-equipment-handover-form-template', title: 'מסירת ציוד לעובד', role: 'הפריט, מספר הנכס ומצבו, תמונות וחתימת עובד לבחירה. תמונות מ-Lite, וחתימה נספרת במכסה.' },
  ],
  faq: [
    {
      question: 'אפשר לקלוט עובד חדש בלי להיפגש איתו בכלל?',
      answer: 'את רוב הקליטה כן: העובד ממלא את הפרטים, חותם על ההסכם ומעלה מסמכים מהטלפון (ממסלול Lite), בקישורים אישיים, והמעסיק חותם אחריו. טופס 101 נעשה מחוץ ל-Formy, במערכת שאישרה רשות המסים או בטופס הרשמי.',
    },
    {
      question: 'אפשר לשלוח טופס 101 דרך Formy?',
      answer: 'לא. טופס 101 אלקטרוני ממולא רק במערכת שאישרה רשות המסים, והמעסיק חותם על הקובץ בחתימה אלקטרונית מאושרת. Formy אינה ברשימת המערכות המאושרות. את הטופס הרשמי להדפסה אפשר להוריד בחינם ב[עמוד טופס 101](/templates/form-101).',
    },
    {
      question: 'תוך כמה זמן צריך לתת לעובד חדש הסכם או הודעה על תנאי העבודה?',
      answer: 'לפי חוק הודעה לעובד, לא יאוחר מ-30 ימים מהיום שהעובד התחיל לעבוד, ו-7 ימים לעובד שעוד לא מלאו לו 18. הסכם עבודה בכתב שכולל את כל הפרטים שהחוק מונה ונמסר בזמן ממלא את החובה. שינוי בתנאים מודיעים בכתב תוך 30 ימים.',
    },
    {
      question: 'העובד צריך לפתוח חשבון או להוריד אפליקציה?',
      answer: 'לא. הוא פותח קישור בדפדפן של הטלפון או של המחשב, ממלא ושולח. גם מי שחותם בשם המעסיק מקבל קישור אישי במייל, בלי חשבון.',
    },
    {
      question: 'מה העובד רואה כשהוא חותם על ההסכם?',
      answer: 'את כל הטופס: הסעיפים, ההסברים, ההצהרה, התנאים שמילאתם מראש בשדות נעולים, והשדות שהוא משלים. הוא מצייר חתימה באצבע או בעכבר, אחרי שהוא מאשר את ההסכמה לחתימה אלקטרונית.',
    },
    {
      question: 'כמה עובדים אפשר לקלוט במסלול החינמי?',
      answer: 'טופס הפרטים ואישור הנהלים לא מוגבלים. הסכם חתום נספר כמסמך אחד, גם כשגם המעסיק חותם, וב-Free יש עד 5 מסמכים חתומים בחודש קלנדרי לכל סביבת העבודה.',
    },
    {
      question: 'איך שולחים את הטפסים לכמה עובדים חדשים בבת אחת?',
      answer: 'בשליחה מרוכזת, ממסלול Lite ולא בתקופת הניסיון: בוחרים "שליחה למילוי" ומעלים קובץ CSV עם עמודה לכל שדה שממלאים מראש. אפשר עד 5,000 נמענים במשלוח ו-200 הזמנות בשעה, ואת מה שנשאר שולחים בכפתור "המשך שליחה".',
    },
    {
      question: 'איפה נשמרים המסמכים שהעובד מעלה?',
      answer: 'בתגובה ב-Formy, ואם הטופס מחובר ל-Google Drive, גם בתיקייה ש-Formy יוצרת ב-Drive שלכם. העלאת קבצים והחיבור ל-Drive זמינים ממסלול Lite, וממסלול Basic אפשר תיקייה נפרדת לכל עובד, לפי השם שמילא.',
    },
    {
      question: 'ההסכם החתום נשמר ב-Google Drive?',
      answer: 'לא. ל-Drive (ממסלול Lite) עוברים רק קבצים שהועלו ותמונות של חתימות. את ההסכם החתום מורידים מהתגובה ב-Formy, עם כל הגרסאות ותעודת ההשלמה.',
    },
    {
      question: 'חתימה אלקטרונית על הסכם עבודה תקפה?',
      answer: 'חוק חתימה אלקטרונית מכיר בחתימה אלקטרונית, ו-Formy מספקת חתימה אלקטרונית רגילה עם תיעוד: מועד, כתובת IP, דפדפן וטביעת SHA-256 של מה שנחתם. היא אינה חתימה אלקטרונית מאושרת. במחלוקת, הצד שקבע את דרך החתימה ומסתמך על החתימה צריך להוכיח שהצד השני חתם, ולכן כדאי לשמור את תעודת ההשלמה. בהסכם רגיש, בדקו עם עורך דין.',
    },
    {
      question: 'מה קורה אם העובד לא ממלא את הטופס?',
      answer: 'בשליחה למילוי (ממסלול Lite ולא בתקופת הניסיון) הקישור תקף 30 ימים, ותזכורת שולחים בכפתור "תזכורת", לכל היותר פעם ב-24 שעות לכל עובד. בשלב של סבב חתימות יש תזכורות אוטומטיות כל 72 שעות, עד שלוש.',
    },
    {
      question: 'כמה אנשים בצוות יכולים לעבוד על הקליטה?',
      answer: 'במסלול Basic יש 3 חברי צוות ובמסלול Pro יש 10, ואפשר להוסיף מושבים. כל חבר בסביבת העבודה רואה את כל התגובות שבה, ולכן כדאי לשמור את טפסי הקליטה בסביבת עבודה שרק אנשי משאבי האנוש והשכר חברים בה.',
    },
  ],
  sources: [
    { label: 'חוק הודעה לעובד ולמועמד לעבודה (תנאי עבודה והליכי מיון וקבלה לעבודה), התשס"ב-2002', url: 'https://www.nevo.co.il/law_html/law00/71702.htm', note: 'נוסח החוק בנבו, עדכני ל-18 בספטמבר 2023: סעיף 1 (30 ימים), סעיף 2(ד) (הסכם עבודה בכתב). נקרא ב-17 באוקטובר 2026' },
    { label: 'הודעה לעובד על תנאי עבודה: טופס לדוגמה', url: 'https://www.gov.il/BlobFolder/generalpage/work-rights-working-conditions-notification/he/workers-rights_admission-to-work_work-rights-working-conditions-notification_Hodaa-Pirot.pdf', note: 'משרד העבודה. נקרא ב-17 באוקטובר 2026' },
    { label: 'כללים והוראות לטופס 101 אלקטרוני לשנת 2026', url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf', note: 'רשות המסים, 12 בינואר 2026, כולל רשימת בתי התוכנה שאושרו. נקרא ב-17 באוקטובר 2026' },
    { label: 'טופס 101: הטופס הרשמי להדפסה', url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf', note: 'רשות המסים, מהדורה 11.2025. נקרא ב-17 באוקטובר 2026' },
    { label: 'צו ההרחבה לביטוח פנסיוני מקיף במשק (נוסח משולב)', url: 'https://www.gov.il/BlobFolder/guide/labor-wage/he/workers-rights_working-conditions_pension_H096.pdf', note: 'ילקוט הפרסומים 6302, 27 בספטמבר 2011, סעיף 6(ה). נקרא ב-17 באוקטובר 2026' },
    { label: 'חוק הגנת הפרטיות (תיקון מס׳ 13), התשפ"ד-2024', url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf', note: 'ספר החוקים 3287, 14 באוגוסט 2024. התחילה שנה מיום הפרסום. נקרא ב-17 באוקטובר 2026' },
    { label: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018', url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf', note: 'ספר החוקים 2696, 28 בפברואר 2018: סעיף 3א (נטל ההוכחה). נקרא ב-17 באוקטובר 2026' },
  ],
  related: [
    { to: '/features/send-for-signature', label: 'שליחה לחתימה ושליחה מרוכזת' },
    { to: '/features/prefilled-links', label: 'קישור אישי עם פרטים ממולאים מראש' },
    { to: '/features/google-drive-integration', label: 'קבצים מטופס לתיקייה ב-Google Drive' },
    { to: '/templates/industries/human_resources_forms', label: 'טפסי משאבי אנוש וגיוס' },
    { to: '/templates/employment-agreement-form-template', label: 'הסכם עבודה אישי: מה חייב לכלול' },
    { to: '/templates/form-101', label: 'טופס 101: הטופס הרשמי להורדה' },
  ],
}
