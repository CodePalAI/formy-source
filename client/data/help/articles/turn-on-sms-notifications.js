/**
 * /help/turn-on-sms-notifications: an SMS sent after each completed response,
 * to the form owner's team or to the respondent who agreed to it.
 *
 * Sources: SmsIntegration.vue and he.json integrations.sms.* (labels),
 * api/app/Service/Integrations/Sms/SmsIntegrationSettings.php (up to 10 fixed
 * numbers with an attestation that records consent per number, or the
 * respondent's phone field with the approved consent checkbox; 1,000
 * characters), api/app/Integrations/Handlers/SmsIntegration.php and he.json
 * integrations.events.* (what the history says), api/config/messaging.php
 * (100 messages an hour per workspace), api/config/plans.php
 * (messaging_credits_per_month; phone_delivery Lite and above, withheld on
 * trials), the manifest entry sms-notifications, and the live flag
 * messaging.sms (true, Micropay, on 2026-10-17). Checked 2026-10-17.
 */

import { planRows } from '../../../lib/help/plans.js'

export default {
  intro: [
    'ב-Formy התראת SMS שולחת הודעה קצרה כשמתקבלת תגובה מלאה בטופס: לכם ולצוות, למספרים קבועים, או למי שמילא את הטופס, אם סימן שהוא מסכים לקבל SMS. ההודעה נשלחת מהמספר המשותף של Formy.',
    'התראת SMS זמינה ממסלול Lite, ולא בימי הניסיון. כל מסלול כולל מספר הודעות בחודש, וכל נמען צורך הודעה אחת.',
  ],
  before: [
    'המסלול הוא Lite או גבוה ממנו, לא Free ולא תקופת ניסיון.',
    'החליטו למי ההודעה: לכם ולצוות (עד 10 מספרים ניידים), או למי שממלא את הטופס.',
    'אם ההודעה הולכת למי שממלא, הוסיפו לטופס שדה טלפון ותיבת סימון שלא מסומנת מראש, בנוסח המדויק: [[integrations.sms.consent_example]]',
    'ההודעה נועדה לעדכון תפעולי על התגובה, לא לפרסומת. מה אומר על זה חוק התקשורת מוסבר [בעמוד על התראות SMS](/features/sms-notifications).',
  ],
  steps: [
    {
      title: 'מוסיפים התראת SMS לטופס',
      text: 'בעמוד הטופס עוברים ללשונית [[forms.show.nav.integrations]], לוחצים [[forms.integrations.add_button]] ובוחרים [[integrations.sms.name]].',
    },
    {
      title: 'בוחרים למי ההודעה',
      text: 'תחת [[integrations.sms.recipient_mode]] בוחרים [[integrations.sms.mode_fixed]] או [[integrations.sms.mode_respondent]].',
    },
    {
      title: 'למספרים קבועים: מקלידים ומאשרים',
      figure: 'smsFixed',
      text: 'בשדה [[integrations.sms.recipients]] מקלידים עד 10 מספרים ניידים, כל אחד בשורה נפרדת או מופרדים בפסיקים. מסמנים את האישור [[integrations.sms.fixed_consent]]',
      note: 'האישור נשמר לכל מספר, וצריך לסמן אותו מחדש בכל שמירה. ייבוא איש קשר או שכפול טופס אינם הסכמה.',
    },
    {
      title: 'או שולחים למי שמילא את הטופס',
      figure: 'smsRespondent',
      text: 'בוחרים את [[integrations.sms.phone_field]] ואת [[integrations.sms.consent_field]] מתוך שדות הטופס. ההודעה נשלחת רק כשהמשיב סימן את התיבה בתגובה הזו.',
      note: 'אם השדות לא מופיעים לבחירה, מופיע [[integrations.sms.fields_missing_title]]. הוסיפו אותם בעורך ושמרו את הטופס.',
    },
    {
      title: 'כותבים את ההודעה',
      text: 'בשדה [[integrations.sms.message]] כותבים את הטקסט, ועם [[integrations.sms.add_field]] משלבים בו תשובות מהטופס, למשל שם הלקוח. ברירת המחדל היא [[integrations.sms.default_message]]',
      note: 'טקסט רגיל בלבד, עד 1,000 תווים אחרי שהתשובות נכנסות. הודעה ארוכה יותר נדחית, ולא מקוצרת. תשובות משדות מוסתרים, משדות עם הסתרת תווים ומשדות קובץ לא נכנסות להודעה.',
    },
    {
      title: 'שומרים ושולחים תגובת בדיקה',
      figure: 'smsNotSent',
      text: 'לוחצים [[common.save]], שולחים תגובה מלאה לטופס, ופותחים בכרטיס ההתראה את [[integrations.card.events]].',
    },
  ],
  check: [
    'בשורה של התגובה מופיע [[integrations.events.status_accepted]]: [[integrations.events.reasons.sms_accepted]]',
    'הודעה יוצאת רק על תגובה מלאה. תגובה חלקית, או תגובה שלא עמדה בתנאים שקבעתם בהגדרות ההתראה, לא שולחת SMS.',
    'התראות המייל נשארות נפרדות. אם SMS נכשל, לא נשלח מייל במקומו.',
  ],
  problems: [
    {
      problem: 'השורה מסומנת [[integrations.events.status_skipped]] בגלל הסכמה',
      fix: 'מופיע [[integrations.events.reasons.sms_consent_missing]] המשיב לא סימן את תיבת ההסכמה, או שהתיבה לא בנוסח המדויק. במספרים קבועים, ודאו שסימנתם את האישור בשמירה האחרונה.',
    },
    {
      problem: 'מופיע [[integrations.events.reasons.sms_quota_exceeded]]',
      fix: 'נגמרו ההודעות של החודש בסביבת העבודה. ההודעות מתחדשות בתחילת התקופה הבאה, או במעבר למסלול עם יותר הודעות.',
    },
    {
      problem: 'מופיע [[integrations.events.reasons.sms_rate_limited]]',
      fix: 'סביבת עבודה יכולה לשלוח עד 100 הודעות בשעה. הודעה שנחסמה בגלל המגבלה מסומנת כך בהיסטוריה של ההתראה.',
    },
    {
      problem: 'מופיע [[integrations.events.reasons.sms_invalid_phone]]',
      fix: 'המספר בתשובה חסר, לא תקין, או של טלפון קווי. SMS נשלח לנייד בלבד.',
    },
    {
      problem: 'המצב הוא [[integrations.events.status_unknown]]',
      fix: 'ליד המצב כתוב: [[integrations.events.reasons.sms_outcome_unknown]] ההודעה לא תישלח שוב לבד, והיא נשארת מנוכה מהמכסה.',
    },
    {
      problem: 'מופיע [[integrations.events.reasons.sms_plan_required]]',
      fix: 'SMS נשלח רק ממסלול Lite ומעלה, וגם לא בימי הניסיון.',
    },
  ],
  limits: {
    caption: 'הודעות SMS לפי מסלול, לפי טבלת המסלולים של Formy',
    headers: ['מסלול', 'הודעות בחודש'],
    rows: planRows([(tier) => {
      const credits = tier.limits.messaging_credits_per_month
      if (credits === null) return 'ללא תקרה חודשית'
      return credits === 0 ? 'לא כלול' : String(credits)
    }]),
  },
  limitNotes: [
    'כל נמען ייחודי צורך הודעה אחת בכל תגובה. אותה מכסה משמשת גם להזמנות ולתזכורות ב-SMS בסבב חתימות.',
    'עד 10 מספרים קבועים בהתראה, עד 1,000 תווים בהודעה, ועד 100 הודעות בשעה לסביבת עבודה.',
    'ההודעות יוצאות מהמספר המשותף של Formy, 0533531067. אי אפשר לקבוע שם שולח או מספר משלכם.',
  ],
  cannot: [
    'לשלוח וואטסאפ. ב-formy.co.il נשלח SMS בלבד.',
    'לשלוח תזכורות מתוזמנות, למשל יום לפני תור. ההודעה יוצאת רק כשמתקבלת תגובה.',
    'לשלוח לטלפון קווי, או לשלוח הודעה שיווקית.',
    'לשלוח מייל כשה-SMS נכשל.',
  ],
  related: [
    { to: '/help/signing-round-signer-order', label: 'איך מגדירים סבב חתימות עם סדר חותמים' },
    { to: '/help/add-meta-pixel-or-ga4', label: 'איך מוסיפים פיקסל של מטא או Google Analytics לטופס' },
  ],
}
