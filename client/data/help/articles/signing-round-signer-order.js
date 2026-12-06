/**
 * /help/signing-round-signer-order: setting up a signing round in which a
 * response passes from person to person in a fixed order.
 *
 * Sources: SigningFlowBuilder.vue and SigningFlowStepRow.vue (labels,
 * defaults: a new step is an approval, by email, with returns allowed),
 * the manifest entries signing-flow, signing-reminders-and-returns,
 * signing-otp, signing-delivery-channels and signed-documents-meter
 * (client/data/capabilities.js), api/config/plans.php (max_signing_steps,
 * signed_submissions_limit, phone_delivery) and
 * api/app/Services/Messaging/RecipientConsent.php (SMS only to a number with
 * a recorded permission). Checked 2026-10-17.
 *
 * Optional steps and signers who share one mailbox: SigningFlowStepRow.vue
 * and SigningFlowBuilder.vue (the switch, the required-field note, the
 * "(רשות)" suffix), SigningFlowService::initiate()/planSteps() (only a blank
 * answer skips an optional step; any other step without a usable address
 * stops the round before anything is sent), ParticipantSigningController
 * (one code per participant, the name statement, the code texted to the
 * step's own number), SignerIdentityVerifier (SMS falls back to email),
 * SigningTimeline.vue and lib/forms/pdf/buildPdfHtml.js (skipped steps on
 * the timeline and the certificate). Checked 2026-10-23.
 *
 * The email at the end of the round: docs/features/document-signing.mdx
 * ("When the round ends"), SigningFlowBuilder.vue (the "בסיום הסבב" card,
 * both switches on by default, no plan gate), OutcomeRecipients.php (who is a
 * party, who gets the email without the PDF) and DeliverSignedCopiesJob.php
 * (the PDF attached, or a download link over the attachment limit; no PDF on
 * a protected form). Checked 2026-11-10 against the code on branch
 * galtomer-continue-later-and-signed-copies, before it shipped.
 */

import { HELP_PLAN_NAMES, formatCount, planRows } from '../../../lib/help/plans.js'

const steps = (tier) => (tier.limits.max_signing_steps === null ? 'ללא תקרה למסלול (עד 20 משתתפים בסבב שנשמר)' : String(tier.limits.max_signing_steps))
const signed = (tier, key) => {
  const limit = tier.limits.signed_submissions_limit
  if (limit === null) return 'ללא הגבלה'
  return key === 'free' ? `${formatCount(limit)} בחודש קלנדרי` : `${formatCount(limit)} בחודש (במנוי שנתי: מכסה שנתית משותפת)`
}

export default {
  intro: [
    'ב-Formy סבב חתימות מעביר כל תגובה שנשלחה בטופס לאנשים נוספים, אחד אחרי השני ובסדר שקבעתם: מי שצריך לחתום, מי שצריך לאשר, מי שרק מאשר שקרא ומי שמקבל עותק. מגדירים את הסבב פעם אחת בהגדרות הטופס, והוא יוצא לדרך לבד עם כל תגובה חדשה.',
    `הסבב זמין בכל המסלולים. ב-${HELP_PLAN_NAMES.free} אפשר עד 3 שלבים בסבב ועד 5 מסמכים חתומים בחודש. מסמך נספר פעם אחת, לא משנה כמה אנשים חותמים עליו.`,
  ],
  before: [
    'הטופס שמור לפחות פעם אחת. סבב מגדירים על טופס קיים, לא על טופס שעוד לא נשמר.',
    'מי שממלא את הטופס הוא תמיד הראשון בסבב. אם הוא צריך לחתום בעצמו, הוסיפו לטופס שדה חתימה. האנשים שבשלבים הבאים חותמים בדף החתימה שנשלח אליהם, בלי שדה נוסף בטופס.',
    'לכל משתתף צריך כתובת מייל: כתובת קבועה שתקלידו, או שדה מייל בטופס שהמשיב ממלא (למשל, המייל של השוכר בחוזה שכירות).',
    'אם צריך רק שאדם אחד יחתום, לא חייבים סבב: שלחו לו את הטופס עצמו, אפשר גם [כקישור אישי עם פרטים ממולאים](/help/personal-prefilled-link).',
  ],
  steps: [
    {
      title: 'פותחים את הגדרות הסבב',
      text: 'פותחים את הטופס בעורך, לוחצים על [[editor.settings_button]], עוברים ללשונית [[editor.settings_modal.submission]] וגוללים עד החלק [[editor.signing.title]], בתחתית הלשונית.',
    },
    {
      title: 'מפעילים את הסבב',
      text: 'מפעילים את המתג [[editor.signing.enable]]. מתחת למתג מופיע [[editor.signing.chain_preview]], שמתחיל תמיד ב[[editor.signing.respondent]]. כל שלב שתוסיפו יופיע שם, לפי הסדר.',
    },
    {
      title: 'מוסיפים שלב לכל משתתף, לפי הסדר',
      text: 'לוחצים על [[editor.signing.add_step]] פעם אחת לכל אדם. בשדה [[editor.signing.step_label]] כותבים שם שמסביר מי זה, למשל "מנהל ישיר" או "השוכר". השם הזה מופיע תחת [[editor.signing.chain_preview]].',
    },
    {
      title: 'בוחרים מה כל משתתף צריך לעשות',
      text: 'ברשימה [[editor.signing.step_action]] בוחרים [[editor.signing.action_sign]], [[editor.signing.action_approve]], [[editor.signing.action_acknowledge]] או [[editor.signing.action_cc]]. שימו לב: שלב חדש נפתח כ[[editor.signing.action_approve]]. כדי שהמשתתף יחתום, החליפו ל[[editor.signing.action_sign]].',
      note: 'רק שלב של חתימה הופך את התגובה למסמך חתום שנספר במכסה. אישור, אישור קריאה ועותק לא נספרים.',
    },
    {
      title: 'קובעים למי זה נשלח',
      text: 'תחת [[editor.signing.recipient_source]] בוחרים [[editor.signing.mode_fixed]] ומקלידים את הכתובת בשדה [[editor.signing.recipient_email]], או בוחרים [[editor.signing.mode_from_field]] ובוחרים ברשימה [[editor.signing.recipient_field]] את השדה שממנו תילקח הכתובת. כתובת קבועה מתאימה למי שמאשר כל תגובה, כמו מנהל. שדה מהטופס מתאים כשכל תגובה הולכת לאדם אחר.',
      note: 'בשלב [[editor.signing.mode_from_field]] יש גם המתג [[editor.signing.optional_step]], למשל לבעלים שני שלא קיים בכל דירה או להורה שני. אם המשיב השאיר את שדה המייל של השלב ריק, מדלגים על השלב והסבב ממשיך לשלב הבא. ב[[editor.signing.chain_preview]] שלב כזה מסומן [[editor.signing.optional_suffix]]. אם השדה שבחרתם הוא שדה חובה בטופס, מתחת למתג כתוב [[editor.signing.optional_step_required_field]]. כדי לשלוח מרשימה (ממסלול Lite, לא בתקופת הניסיון) מסמך לכל דירה, עם כמה חותמים בכל מסמך, ראו [איך שולחים בשליחה מרוכזת מסמך אחד לכמה חותמים](/help/bulk-send-several-signers-per-document).',
    },
    {
      title: 'בוחרים ערוץ שליחה',
      text: 'בשדה [[editor.signing.delivery_channel]] ברירת המחדל היא [[editor.signing.channel_email]]. [[editor.signing.channel_sms]] זמין ממסלול Lite ולא בתקופת הניסיון, ומבקש [[editor.signing.recipient_phone]] קבוע או שדה טלפון מהטופס. המייל נשלח תמיד, גם כשבוחרים SMS.',
      note: 'ה-SMS מגיע רק למספר שיש עליו אישור רשום לקבלת הודעות בסביבת העבודה שלכם. בלי אישור כזה הבקשה יוצאת במייל בלבד, והעורך לא מציג על כך הודעה.',
    },
    {
      title: 'מחליטים על קוד אימות ועל ההגדרות המתקדמות',
      text: '[[editor.signing.require_otp]] כבויה כברירת מחדל. כשמפעילים אותה, המשתתף מקבל קוד לפני שהוא חותם. תחת [[editor.signing.advanced]] אפשר לקבוע [[editor.signing.recipient_language]], [[editor.signing.expiry_hours]] ואם [[editor.signing.can_request_changes]] (מסומן כברירת מחדל).',
      note: 'הקוד בודק שלמשתתף יש גישה לתיבת המייל או לטלפון. הוא לא מוכיח זהות ולא סמכות לחתום.',
    },
    {
      title: 'מסדרים ושומרים',
      figure: 'roundSettings',
      text: 'בעזרת החצים שליד כל שלב ([[editor.signing.move_up]] ו[[editor.signing.move_down]]) מזיזים שלבים עד שהסדר נכון. בסוף לוחצים על [[editor.signing.save]]. לסבב יש כפתור שמירה משלו: שמירת הטופס לא שומרת אותו.',
      note: 'כשהשמירה מצליחה, ליד הכפתור מופיע [[editor.signing.saved]].',
    },
  ],
  check: [
    'כדי לבדוק, קבעו בשלב הראשון כתובת מייל שלכם ושלחו תגובת בדיקה. יגיע אליכם מייל עם קישור לדף חתימה, ושם תראו את פרטי המסמך ואת הכפתור [[signing.cta_sign]] (בשלב של חתימה) או [[signing.cta_approve]].',
    'תגובת בדיקה שיצאה לחתימה תופסת מקום במכסת המסמכים החתומים. אם אין בה צורך, [[signing.timeline.cancel]] לפני שמישהו חתם מחזיר את המקום.',
    'מצב הסבב של כל תגובה נמצא בלשונית [[forms.show.nav.submissions]]: פותחים את התגובה ורואים את [[signing.timeline.title]], עם מצב לכל משתתף, למשל [[signing.status.in_progress]] או [[signing.status.completed]]. משם אפשר גם [[signing.timeline.remind]], [[signing.timeline.reassign]] או [[signing.timeline.cancel]].',
    'שלב רשות שדולג מופיע ב[[signing.timeline.title]] עם [[signing.timeline.detail.skipped]], ובתעודת ההשלמה הוא רשום תחת [[editor.preview.pdf.certificate.chain.skipped_title]].',
    'כשכל המשתתפים סיימו, הסבב מסומן [[signing.status.completed]]. בטפסים חדשים ה-PDF החתום כולל כברירת מחדל [[editor.preview.pdf.certificate.title]] עם הראיות שנשמרו. האישור הוא מסמך ש-Formy מפיקה, ואינו תעודה דיגיטלית של גורם מאשר. כדי לבדוק אותו בהמשך, ראו [איך בודקים מסמך שנחתם ב-Formy](/help/check-signed-document).',
    'באותו רגע כל מי שהוזמן לסבב, וגם אתם, מקבלים במייל את ה-PDF החתום, או קישור להורדה כשהקובץ גדול מדי לצירוף. [[editor.signing.respondent]] מקבל אותו גם כן, כשיש לו כתובת מייל. את זה קובעים בכרטיס [[editor.signing.round_end_title]] בהגדרות הסבב, במתגים [[editor.signing.send_signed_copy]] ו[[editor.signing.respondent_outcome_email]], ששניהם פועלים מראש בכל המסלולים. מי שה-PDF היה מראה לו שדה שמולא והוסתר ממנו בטופס מקבל את המייל בלי ה-PDF, וכך גם כל הצדדים בטופס עם [[editor.form_settings.privacy.preset_protected_title]].',
  ],
  checkFigures: ['roundTimeline'],
  problems: [
    {
      problem: 'המשתתף לא קיבל את הבקשה',
      fix: 'בדקו את הכתובת בשלב ואת תיקיית הספאם שלו. אם בחרתם SMS, זכרו שה-SMS נשלח רק למספר עם אישור רשום, והמייל נשלח בכל מקרה. אפשר לשלוח שוב בעזרת [[signing.timeline.remind]] מתוך [[signing.timeline.title]] של התגובה.',
    },
    {
      problem: 'הכפתור [[editor.signing.add_step]] לא מוסיף שלב',
      fix: 'הגעתם למספר השלבים של המסלול: 3 ב-Free, ‏5 ב-Lite ו-10 ב-Basic. מעבר לזה צריך מסלול גבוה יותר, ובכל מסלול סבב שנשמר מוגבל ל-20 משתתפים.',
    },
    {
      problem: 'התגובה נשמרה, אבל אף אחד לא קיבל בקשה',
      fix: 'לאחד השלבים לא הייתה כתובת מייל תקינה: שדה מייל שנשאר ריק בשלב שאינו [[editor.signing.optional_step]], או ערך שאינו כתובת מייל. במקרה כזה הסבב לא יוצא לדרך בכלל, כדי שאף משתתף לא יידלג בלי שתדעו. רק שדה ריק בשלב רשות מדלג על השלב. אם יש שלב של אדם שלא תמיד קיים, הפעילו בו [[editor.signing.optional_step]].',
    },
    {
      problem: 'כמה משתתפים בסבב משתמשים באותה כתובת מייל',
      fix: 'זה אפשרי, למשל שני הורים עם תיבת מייל משפחתית אחת. כל אחד מקבל קישור משלו, ובשלב עם [[editor.signing.require_otp]] גם קוד משלו. ב[[signing.timeline.title]] הם מסומנים [[signing.timeline.shared_email]], ובדף החתימה כל אחד ממלא [[signing.statement.heading]]: מקליד את שמו המלא ומסמן [[signing.statement.declare]]. השם שהוקלד הוא הצהרה של החותם, לא הוכחת זהות, ושם שונה מהצפוי נרשם ולא נחסם. אם ערוץ השליחה של השלב הוא SMS, הקוד יוצא ב-SMS למספר של השלב, באותם תנאים של ההזמנה. אחרת הוא מגיע לתיבה המשותפת, ובדף כתוב [[signing.verify.shared_mailbox_note]]',
    },
    {
      problem: 'באפשרות [[editor.signing.mode_from_field]] אין שדות לבחירה',
      fix: 'בטופס אין שדה מייל, ולכן מופיעה ההודעה [[editor.signing.no_email_fields]] הוסיפו לטופס שדה מסוג מייל, שמרו, וחזרו לשלב.',
    },
    {
      problem: 'בשדה [[editor.signing.delivery_channel]] מופיע [[editor.signing.channel_unconfigured]]',
      fix: 'בחרתם ערוץ שלא פעיל ב-Formy כרגע. ב-formy.co.il זה המצב של וואטסאפ: אפשר לבחור אותו, אבל הבקשות יוצאות במייל בלבד. בחרו [[editor.signing.channel_email]], או [[editor.signing.channel_sms]] שזמין ממסלול Lite ולא בתקופת הניסיון.',
    },
    {
      problem: 'משתתף לא חתם, והקישור שלו פג',
      fix: 'קישור לשלב עובד 14 ימים כברירת מחדל, או למספר השעות שקבעתם בשדה [[editor.signing.expiry_hours]] (בין 1 ל-8,760). משתתף שהקישור שלו פג מסומן [[signing.status.expired]].',
    },
    {
      problem: 'התזכורות לא יוצאות לפי השעות שכתבתי',
      fix: 'התזכורות האוטומטיות זהות בכל שלב: הראשונה 72 שעות אחרי ההזמנה, ועוד אחת כל 72 שעות, עד שלוש. השדה [[editor.signing.reminder_hours]] לא משנה את הלוח הזה. אפשר להוסיף תזכורת ידנית עם [[signing.timeline.remind]], פעם ב-15 דקות לכל היותר.',
    },
    {
      problem: 'משתתף החזיר את המסמך או דחה אותו',
      fix: 'אם השלב מאפשר [[editor.signing.can_request_changes]], המשתתף יכול ללחוץ [[signing.cta_changes]]. הסבב עובר למצב [[signing.status.changes_requested]] ומחכה לכם, ולא ממשיך אל הבא בתור. [[signing.cta_decline]] עוצרת את הסבב לכולם, והוא מסומן [[signing.status.declined]].',
    },
    {
      problem: 'מי שמנסה לחתום לא מצליח לשלוח את הטופס',
      fix: 'כנראה נגמרה מכסת המסמכים החתומים. בלשונית [[forms.show.nav.submissions]] מופיע [[forms.submissions.signed_quota.exhausted]]. תגובה שהייתה צורכת מסמך חתום לא נשמרת עד שהמכסה מתחדשת או עד שמשדרגים.',
    },
  ],
  limits: {
    caption: 'סבב חתימות לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'שלבים בסבב', 'מסמכים חתומים'],
    rows: planRows([steps, signed]),
  },
  limitNotes: [
    'הסבב עצמו זמין בכל המסלולים. משלוח ב-SMS זמין ממסלול Lite, לא בתקופת הניסיון, ומנצל קרדיטים של הודעות.',
    'הסבב רץ שלב אחרי שלב. אין שני משתתפים שפועלים באותו זמן, ואין הסתעפויות.',
  ],
  cannot: [
    'לשלוח לשני אנשים באותו זמן. כל שלב מחכה לשלב שלפניו.',
    'לשלוח בקשות חתימה בוואטסאפ מ-formy.co.il.',
    'להגדיר מועד תזכורת משלכם. התזכורות האוטומטיות יוצאות כל 72 שעות, עד שלוש.',
    'להשתמש בסבב על צוואה או מסמך ירושה. כשמטרת המסמך היא [[editor.signing.document_type_will]], העורך לא מאפשר להפעיל סבב.',
    'לספק חתימה אלקטרונית מאושרת. החתימה ב-Formy היא חתימה אלקטרונית רגילה, וקוד האימות לא מוכיח זהות.',
  ],
  related: [
    { to: '/help/check-signed-document', label: 'איך בודקים מסמך שנחתם ב-Formy' },
    { to: '/help/bulk-send-several-signers-per-document', label: 'איך שולחים בשליחה מרוכזת מסמך אחד לכמה חותמים' },
    { to: '/help/personal-prefilled-link', label: 'איך שולחים קישור אישי עם מילוי מראש' },
    { to: '/help/turn-on-sms-notifications', label: 'איך מפעילים התראת SMS על תגובה חדשה' },
    { to: '/help/pdf-to-online-form', label: 'איך מעבירים טופס PDF לטופס מקוון' },
  ],
}
