/**
 * The partner program's published terms, in one place for /partners (the
 * summary) and /partners/terms (the full page). Approved by Tomer Gal (CTO)
 * and published on 2026-10-18 (docs/growth/partner-program.md).
 *
 * The numbers are the ones the monthly statement computes with
 * (api/app/Service/Partners/PartnerStatement.php); a unit test keeps the two
 * equal. Change them only together, and only with new published terms.
 */
import { ltr } from '../../lib/bidi.js'

export const PARTNER_TERMS_EFFECTIVE_DATE = '2026-10-18'
export const PARTNER_TERMS_EFFECTIVE_LABEL = '18 באוקטובר 2026'

export const PARTNER_COMMISSION_PERCENT = 20
export const PARTNER_COMMISSION_MONTHS = 24
export const PARTNER_PAYOUT_THRESHOLD_ILS = 200
export const PARTNER_NOTICE_DAYS = 30

export const PARTNER_TERMS = Object.freeze([
  {
    icon: 'gem',
    title: 'עמלה',
    body: `${PARTNER_COMMISSION_PERCENT}% מכל תשלום שלקוח שהפניתם משלם ל-Formy, בלי מע״מ ובניכוי החזרים, במשך ${PARTNER_COMMISSION_MONTHS} חודשים מיום ההרשמה שלו.`,
  },
  {
    icon: 'link',
    title: 'שיוך הלקוח',
    body: 'הלקוח משויך אליכם כשההרשמה הראשונה שלו נעשית דרך הקישור שלכם, באותה לשונית בדפדפן, גם בהרשמה עם Google. חשבון שכבר קיים לא משויך מחדש.',
  },
  {
    icon: 'calendar',
    title: 'דוח ותשלום',
    body: `ב-1 בכל חודש נשלח לכם דוח. התשלום בהעברה בנקאית כנגד חשבונית מס שלכם, כשהיתרה מגיעה ל-${PARTNER_PAYOUT_THRESHOLD_ILS} ₪ לפחות. סכום קטן יותר עובר לחודש הבא.`,
  },
  {
    icon: 'scales',
    title: 'כללי המלצה',
    body: `גילוי נאות על הקשר המסחרי, וסימון ${ltr('rel="sponsored"')} בקישורים באתרים. בלי מודעות ממומנות על "Formy" או "פורמי", בלי הפניה עצמית ובלי הבטחות מעבר למה שכתוב ב-formy.co.il.`,
  },
  {
    icon: 'clock',
    title: 'סיום',
    body: `כל צד יכול לסיים את השותפות בהודעה של ${PARTNER_NOTICE_DAYS} יום מראש. העמלה שנצברה עד מועד הסיום משולמת.`,
  },
])
