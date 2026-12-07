/**
 * @fileoverview /features/morning-integration: Formy issues supported Morning
 * (חשבונית ירוקה) documents from completed form submissions, after the
 * workspace admin connects their Morning account by approving Morning's email.
 *
 * Capability manifest id `morning-invoices`. Product facts are pinned by
 * client/test/unit/morning-integration-page.test.ts to the Morning connection
 * flow, integration editor, issuance history, plan matrix and Morning config.
 *
 * Brief and claims ledger: docs/seo/briefs/integrations/_batch-2026-10-17-morning.md,
 * updated by the 2026-10-18 switch-on note in the work request.
 *
 * The allocation-number rules (the 5,000 ₪ threshold from 1.6.2026, Morning's
 * plan, the customer's company number and the 3-month authorisation) were
 * checked on 2026-11-06 against the VAT Law, section 38(א1), the 2025 budget
 * law in ספר החוקים 3384 and Morning's help page; the YMYL registry
 * (client/data/seo/ymyl-sources.js) and
 * docs/seo/decision-log/2026-11-06-helpful-content-quotes-invoices-and-suppliers.md
 * record each read. On 2026-11-07 the connection copy gained the verified
 * email that FORMY-SEC-1c requires before connecting. MORNING_INTEGRATION_VERIFIED_AT
 * stays the day the product claims were last checked;
 * MORNING_INTEGRATION_UPDATED_AT is the last edit.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../../lib/billing/plan-presentation.js'

export const MORNING_INTEGRATION_PATH = '/features/morning-integration'
export const MORNING_PRICING_URL = 'https://www.greeninvoice.co.il/pricing/'
export const MORNING_TAX_AUTHORITY_HELP_URL = 'https://www.greeninvoice.co.il/help-center/tax-auth-comp/'
export const MORNING_DOCUMENT_TYPES_HELP_URL = 'https://www.greeninvoice.co.il/help-center/all-documents-types/'
export const MORNING_API_DOCS_URL = 'https://developers.morning.co/'
export const QUOTE_TO_INVOICE_PATH = '/guides/quote-to-invoice'

export const MORNING_INTEGRATION_CAPABILITIES = Object.freeze([
  'morning-invoices',
])

export const MORNING_INTEGRATION_PUBLISHED_AT = '2026-10-19'
export const MORNING_INTEGRATION_VERIFIED_AT = '2026-11-15'
export const MORNING_INTEGRATION_VERIFIED_LABEL = '15 בנובמבר 2026'
export const MORNING_INTEGRATION_UPDATED_AT = '2026-12-01'
export const MORNING_INTEGRATION_UPDATED_LABEL = '1 בדצמבר 2026'
export const MORNING_PRICE_LIST_READ_AT = '2026-11-06'
export const MORNING_PRICE_LIST_READ_LABEL = '6 בנובמבר 2026'
export const MORNING_PRODUCT_DOCS_READ_AT = '2026-11-07'
export const MORNING_PRODUCT_DOCS_READ_LABEL = '7 בנובמבר 2026'
export const MORNING_TAX_RULES_READ_AT = '2026-11-06'
export const MORNING_TAX_RULES_READ_LABEL = '6 בנובמבר 2026'
export const PRODUCTION_FACTS = Object.freeze({
  partnerCustomersEnabled: true,
  liveEnvironment: 'production',
})

export const FORM_TARGETS = Object.freeze({
  primaryCtaRef: 'features_morning_integration',
  finalCtaRef: 'features_morning_integration_final',
})

export const PLAN_FEATURE = 'morning_integration'
const tiers = FALLBACK_PLAN_MATRIX.tier_order
const firstTierWithMorning = tiers.find((tier) => FALLBACK_PLAN_MATRIX.tiers[tier].features[PLAN_FEATURE] === true)
export const FORMY_MORNING_TIER = firstTierWithMorning
export const FORMY_MORNING_PLAN_LABEL = PLAN_TIER_LABELS[FORMY_MORNING_TIER]
const formyMorningPlanNames = tiers
  .filter((tier) => FALLBACK_PLAN_MATRIX.tiers[tier].features[PLAN_FEATURE] === true)
  .map((tier) => PLAN_TIER_LABELS[tier])
const hebrewList = (items) => {
  if (items.length <= 1) return items[0] || ''
  if (items.length === 2) return `${items[0]} ו${items[1]}`
  return `${items.slice(0, -1).join(', ')} ו${items[items.length - 1]}`
}
export const FORMY_MORNING_PLAN_LIST = hebrewList(formyMorningPlanNames)
export const FORMY_PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: PLAN_TIER_LABELS[tier],
  available: FALLBACK_PLAN_MATRIX.tiers[tier].features[PLAN_FEATURE] === true ? 'כלול' : 'לא כלול',
})))

export const DOCUMENT_TYPES = Object.freeze([
  { value: 10, label: 'הצעת מחיר', ui: 'הצעת מחיר (10)', use: 'כשתגובה היא בקשה להצעה או אישור ראשוני לפני עבודה' },
  { value: 300, label: 'חשבון עסקה', ui: 'חשבון עסקה / פרופורמה (300)', use: 'לפני תשלום, כשהעסק מבקש תשלום במסמך שאינו חשבונית מס' },
  { value: 305, label: 'חשבונית מס', ui: 'חשבונית מס (305)', use: 'רק כשהעסק ורואה החשבון החליטו שזה המסמך הנכון' },
])

export const VAT_OPTIONS = Object.freeze([
  { value: 0, label: 'כרגיל — לפי הגדרות העסק במורנינג' },
  { value: 1, label: 'המסמך כולו פטור ממע״מ' },
  { value: 2, label: 'מעורב — חלק מהשורות חייבות וחלק פטורות' },
])

export const ISSUANCE_STATES = Object.freeze([
  { state: 'pending', label: 'ממתין', meaning: 'ההפקה נרשמה ועוד לא התחילה' },
  { state: 'processing', label: 'בעיבוד', meaning: 'Formy מטפלת בבקשת ההפקה' },
  { state: 'succeeded', label: 'הופק', meaning: 'Formy רשמה תוצאה מוצלחת ומציגה מספר או קישור כשמורנינג החזירה אותם' },
  { state: 'failed_safe', label: 'נכשל — לא נוצר מסמך', meaning: 'אפשר לתקן את הסיבה ולנסות שוב מתוך ההיסטוריה' },
  { state: 'uncertain', label: 'לא ידוע — דורש בדיקה', meaning: 'ייתכן שמסמך נוצר; בודקים מול מורנינג ולא מפיקים שוב מיד' },
  { state: 'review_required', label: 'דורש בדיקה', meaning: 'הופק או אותר משהו שצריך בדיקה אנושית, למשל מספר הקצאה' },
  { state: 'skipped_logic', label: 'דולג — לא עמד בתנאים', meaning: 'התגובה לא התאימה לתנאי האינטגרציה' },
  { state: 'skipped_plan', label: 'דולג — שינוי במסלול', meaning: 'הזכאות במסלול השתנתה; שום דבר לא מופק אוטומטית כשחוזרים למסלול' },
])

export const MORNING_PLAN_ROWS = Object.freeze([
  {
    tier: 'Basic',
    documents: 'עד 20 מסמכים בחודש קלנדרי',
    businesses: 'עסק אחד',
    price: '₪29 לחודש בחיוב שנתי בלבד, ₪348 לשנה לפני מע״מ',
    extras: '₪1 לכל מסמך מעבר למכסה',
  },
  {
    tier: 'Best',
    documents: 'עד 50 מסמכים בחודש קלנדרי',
    businesses: 'עד 2 עסקים',
    price: '₪45 לחודש בחיוב שנתי או ₪54 בחיוב חודשי, לפני מע״מ',
    extras: '₪1 לכל מסמך מעבר למכסה; מסומן במחירון מורנינג כ״המומלץ ביותר״',
  },
])

export const PAGE = Object.freeze({
  title: 'חיבור טופס למורנינג (חשבונית ירוקה)',
  description: `איך Formy מחברת טופס למורנינג באישור מייל (ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה), מפיקה הצעת מחיר, חשבון עסקה או חשבונית מס מכל תגובה שהושלמה, ומה חייבים לבדוק לפני הפעלה.`,
  eyebrow: 'יכולות Formy · הנהלת חשבונות',
  breadcrumb: 'חיבור למורנינג',
  heading: 'חיבור טופס למורנינג (חשבונית ירוקה): מסמך מכל תגובה שעומדת בתנאים',
  answer: 'מחברים ב-Formy חשבון מורנינג קיים, בלי מפתחות ובלי העתקות. אחרי שהחיבור מאושר, טופס יכול להפיק במורנינג הצעת מחיר, חשבון עסקה או חשבונית מס בכל תגובה שהושלמה ועומדת בתנאים שהגדרתם.',
  statement: `נכון ל-${MORNING_INTEGRATION_VERIFIED_LABEL}, החיבור פתוח ללקוחות עם מסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy, ועם חשבון מורנינג קיים במסלול בתשלום. Formy לא פותחת חשבון מורנינג, לא מפיקה קבלות, ולא יכולה לערוך או לבטל מסמך שכבר הופק.`,
})

export const QUICK_FACTS = Object.freeze([
  { term: 'מי מחבר', detail: 'מנהל סביבת העבודה, כשכתובת המייל שלו ב-Formy מאומתת, מקליד את המייל שאיתו נכנסים למורנינג ומאשר מייל שמגיע ממורנינג.' },
  { term: 'אם זה מייל אחר', detail: 'Formy שולחת קודם קוד בן 6 ספרות לאותה כתובת. רק אחרי הקוד נשלחת בקשת האישור למורנינג.' },
  { term: 'מסמכים נתמכים', detail: 'הצעת מחיר 10, חשבון עסקה 300 וחשבונית מס 305. אין קבלות או חשבונית מס־קבלה.' },
  { term: 'מתי זה רץ', detail: 'על כל תגובה שהושלמה ועומדת בתנאי האינטגרציה; זה לא מחכה לסבב חתימות מאוחר יותר.' },
  { term: 'בדיקה לפני הפעלה', detail: 'תצוגה מקדימה דורשת תגובה אחת שהושלמה, ויוצרת PDF לדוגמה בלי ליצור דבר במורנינג.' },
  { term: 'אחרי הפקה', detail: 'היסטוריית ההפקות מציגה מצב, מספר מסמך, קישור, מספר הקצאה כשמורנינג מחזירה אותו, ופעולות בטוחות לפי השרת.' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה עושה' },
  { id: 'connect', label: 'איך מחברים' },
  { id: 'settings', label: 'הגדרת הטופס' },
  { id: 'preview', label: 'תצוגה והפעלה' },
  { id: 'history', label: 'היסטוריה' },
  { id: 'plans', label: 'מסלולים' },
  { id: 'allocation', label: 'מספר הקצאה' },
  { id: 'limits', label: 'מה לא נתמך' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const VALUE_POINTS = Object.freeze([
  {
    title: 'אין מפתחות להעתיק',
    icon: 'i-lucide-mail-check',
    detail: 'החיבור מתחיל ממייל כניסה למורנינג ומסתיים באישור מייל שמורנינג שולחת. Formy שומרת את פרטי החיבור בצד השרת ולא מציגה אותם במסך.',
  },
  {
    title: 'פרטי העסק נשארים במורנינג',
    icon: 'i-lucide-building-2',
    detail: 'אחרי החיבור מוצג ״מחובר״ עם עובדות שמורנינג החזירה, כמו שיעור מע״מ ומספר המסמך הבא. מסמך לדוגמה עוזר לבדוק שזה העסק הנכון.',
  },
  {
    title: 'הפקה לפי תנאים',
    icon: 'i-lucide-filter',
    detail: 'הטופס מפיק רק כשהתגובה הושלמה והתנאים שקבעתם מתקיימים. בלי תנאים, כל תגובה שהושלמה יכולה להפעיל את החיבור.',
  },
  {
    title: 'גבולות שמונעים טעות יקרה',
    icon: 'i-lucide-shield-alert',
    detail: 'סוג המסמך נבחר במפורש, בלי ברירת מחדל, ואת המע״מ, המטבע והשער רואים ומשנים בהגדרות. ההפעלה דורשת אישור כי המסמך אמיתי ואי אפשר לערוך או למחוק אותו מ-Formy.',
  },
])

export const CONNECT_STEPS = Object.freeze([
  {
    title: 'מקלידים את המייל של מורנינג',
    detail: `החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy. בהגדרות סביבת העבודה או מתוך הטופס מזינים את כתובת המייל שאיתה נכנסים למורנינג. אם זו אינה כתובת הכניסה המאומתת ב-Formy, מקבלים אליה קוד בן 6 ספרות. חשבון ב-Formy שכתובת המייל שלו עוד לא אומתה מקבל קודם בקשה לאמת אותה, עם כפתור ״שליחת קוד חדש״.`,
  },
  {
    title: 'מאשרים מייל ממורנינג',
    detail: 'מורנינג שולחת בקשת אישור. לוחצים על האישור במייל; הקישור פתוח עד 3 ימים לפי התיעוד של מורנינג.',
  },
  {
    title: 'בודקים שהעסק נכון',
    detail: 'הכרטיס מציג ״מחובר״, מייל מורנינג, פרטי מע״מ ומספר המסמך הבא כשיש. פותחים ״מסמך לדוגמה״ כדי לראות את פרטי העסק בלי ליצור מסמך אמיתי.',
  },
])

export const SETTINGS_GROUPS = Object.freeze([
  {
    title: 'חיבור וסוג מסמך',
    detail: 'בוחרים את חשבון מורנינג, סוג המסמך ואת הגדרת המע״מ. הטיפול במס הוא החלטה של העסק ורואה החשבון, לא של Formy.',
  },
  {
    title: 'לקוח לפי אימייל',
    detail: 'ממפים אימייל ושם לקוח. Formy מחפשת התאמה מדויקת לפי אימייל; כמה לקוחות עם אותו אימייל מסומנים לבדיקה ולא נדרסים.',
  },
  {
    title: 'שורת הכנסה אחת',
    detail: 'תיאור, כמות ומחיר ליחידה. אין עגלת קניות, שורות חוזרות או ריבוי שורות הכנסה בגרסה הזו.',
  },
  {
    title: 'מטבע ושער',
    detail: 'ברירת המחדל היא ILS. מטבע משדה בטופס חייב להיות קוד כמו ILS, USD או EUR, ולמטבע זר נדרשת אסטרטגיית שער.',
  },
  {
    title: 'מייל ממורנינג',
    detail: 'המתג ״מורנינג תשלח את המסמך ללקוח באימייל״ כבוי כברירת מחדל. אם כרטיס הלקוח במורנינג מוגדר לשלוח, מורנינג עשויה לשלוח גם כשהמתג כבוי.',
  },
])

// Formy's window for Morning on a form, taken by the feature-capture scenes
// (data/seo/feature-captures.json) with no Morning account connected: only
// Formy's own settings, and no document issued.
export const SETTINGS_SCREENSHOT = Object.freeze({
  webp: '/img/product/feature-morning-integration-he.webp',
  jpg: '/img/product/feature-morning-integration-he.jpg',
  width: 1200,
  height: 1177,
  capturedAt: '2026-11-13',
  alt: 'חלון ההגדרות "מורנינג (חשבונית ירוקה)" בטופס ב-Formy. בחלק "סוג המסמך והגדרות מס" נבחר סוג המסמך "חשבון עסקה / פרופורמה (300)", הגדרת המע״מ "כרגיל — לפי הגדרות העסק במורנינג", המתג "המחיר בטופס כולל מע״מ" כבוי ושפת המסמך עברית. בחלק "פרטי הלקוח" אימייל הלקוח ושם הלקוח נלקחים משדות הטופס "אימייל" ו"שם מלא", ומתחת לאימייל ההסבר "נחפש לקוח קיים במורנינג לפי האימייל הזה. אם אין — ייווצר לקוח חדש."',
  caption: 'החלון של Formy להגדרת מורנינג, בלשונית האינטגרציות של הטופס, לפני שחובר חשבון מורנינג: כבר אפשר לבחור את סוג המסמך, המע״מ והשפה, ולקחת את פרטי הלקוח משדות הטופס. שום מסמך לא מופק לפני שהחיבור מאושר והטופס מופעל. צילום מסך מהמוצר, עם נתונים בדויים.',
})

export const PREVIEW_POINTS = Object.freeze([
  'התצוגה המקדימה משתמשת בתגובה שהושלמה בטופס, ובודקת את ההגדרה מול מורנינג בלי ליצור, לעדכן או לשלוח שום דבר.',
  'כשהיא מחזירה PDF לדוגמה, פותחים אותו ובודקים את פרטי העסק, סוג המסמך, שורת ההכנסה והמע״מ.',
  'הפעלה מציגה אזהרה: אחרי הפעלה כל תגובה שעומדת בתנאים מפיקה מסמך אמיתי במורנינג.',
])

export const PLAN_NOTES = Object.freeze([
  `ב-Formy החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה: ${FORMY_MORNING_PLAN_LIST}.`,
  'במורנינג צריך חשבון קיים במסלול בתשלום. החיבור עובד גם על מסלול Basic של מורנינג, ומסלול Best של מורנינג מסומן במחירון כ״המומלץ ביותר״.',
  'כל מסמך ש-Formy מפיקה נוצר בחשבון המורנינג שלכם, ומחירון מורנינג קובע כמה מסמכים כל מסלול מאפשר להפיק בחודש. המספרים בעמוד הזה הם המחירים והמכסות של מורנינג, לא המחירים של Formy.',
])

export const ALLOCATION_RULE = 'מאז 1 ביוני 2026, עסק שקונה מכם יכול לנכות מע״מ תשומות מחשבונית מס שסכומה לפני מע״מ עולה על 5,000 ₪ רק אם יש בה מספר הקצאה מרשות המסים.'

export const ALLOCATION_STEPS = Object.freeze([
  'נרשמים למערכת הדיגיטל של רשות המסים, אם עוד לא נרשמתם.',
  'חברות בע״מ ושותפויות רושמות גם את פרטי התאגיד באזור האישי באתר רשות המסים.',
  'במורנינג נכנסים לתפריט ״רשות המיסים״, ל״חיבור לרשות המיסים״, ולוחצים על ״חיבור לרשות המיסים״. מתחברים לחשבון ברשות המסים ומשלימים את החיבור לפי ההוראות.',
  'ההרשאה תקפה 3 חודשים, ואז צריך לחדש אותה.',
])

export const ALLOCATION_SOURCES = Object.freeze([
  {
    href: 'https://www.nevo.co.il/law_html/law00/72813.htm',
    label: 'חוק מס ערך מוסף, התשל״ו-1975, סעיף 38(א1)',
    edition: 'בנבו, נוסח עדכני ליום 13.07.2026',
  },
  {
    href: 'https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf',
    label: 'חוק להשגת יעדי התקציב וליישום המדיניות הכלכלית לשנת התקציב 2025 (תיקוני חקיקה), התשפ״ה-2025, סעיפים 17 ו-18',
    edition: 'ספר החוקים 3384, באתר הכנסת',
  },
  {
    href: MORNING_TAX_AUTHORITY_HELP_URL,
    label: 'הרשאה לשירותי הדיגיטל של רשות המיסים לחברות בע״מ ושותפויות',
    edition: 'דף העזרה של מורנינג',
  },
])

export const NOT_SUPPORTED = Object.freeze([
  'פתיחת חשבון מורנינג חדש מתוך Formy',
  'קבלות, חשבוניות מס־קבלה, זיכויים או ביטולים',
  'עריכה או מחיקה של מסמך שכבר הופק',
  'הפקה שממתינה להשלמת חתימה מאוחרת או מאמתת שהתקבל תשלום',
  'כמה שורות הכנסה, עגלת קניות או מסמך במטבעות מעורבים',
  'התאמת לקוח לפי טלפון, שם או ח.פ. במקום אימייל',
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/quote-acceptance', label: 'אישור הצעת מחיר', detail: 'איך Formy שולחת הצעה לאישור או חתימה לפני חשבונית.' },
  { to: QUOTE_TO_INVOICE_PATH, label: 'מהצעת מחיר לחשבונית', detail: 'הסבר על מסלול הצעה, חתימה, חשבונית ומספרי הקצאה.' },
  { to: '/features/payment-forms', label: 'טפסי תשלום', detail: 'גבייה בתוך הטופס אינה זמינה כעת: איך שולחים את הלקוח לעמוד התשלום של העסק, ומתי מורנינג מפיקה מסמך בנפרד.' },
  { to: { name: 'integrations', state: { ref: 'features_morning_integration_related' } }, label: 'כל האינטגרציות', detail: 'כל החיבורים של Formy ומה כל אחד עושה.' },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'האם Formy יכולה להפיק חשבונית מס במורנינג אוטומטית?',
    answer: `כן, אם סביבת העבודה במסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy, חשבון מורנינג מחובר, הטופס מוגדר לסוג מסמך 305, והתגובה שהושלמה עומדת בתנאים שהגדרתם. ההפקה רצה על השלמת התגובה, לא על חתימה מאוחרת או אימות תשלום.`,
  },
  {
    question: 'אילו סוגי מסמכים נתמכים?',
    answer: `הגרסה הנוכחית תומכת בהצעת מחיר (10), חשבון עסקה / פרופורמה (300) וחשבונית מס (305). קבלות, חשבוניות מס־קבלה, זיכויים וביטולים אינם נתמכים ב-Formy. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy.`,
  },
  {
    question: 'איזה מסלול מורנינג צריך?',
    answer: `צריך חשבון מורנינג קיים במסלול בתשלום. לפי מחירון מורנינג שנקרא ב-${MORNING_PRICE_LIST_READ_LABEL}, מסלול Basic של מורנינג כולל עד 20 מסמכים בחודש בחיוב שנתי בלבד, ומסלול Best של מורנינג כולל עד 50 ומסומן כ״המומלץ ביותר״; בשניהם מסמך מעבר למכסה עולה ₪1. החיבור עובד גם על מסלול Basic של מורנינג, אבל כדאי לבחור לפי נפח המסמכים והעסקים בחשבון. ב-Formy החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה.`,
  },
  {
    question: 'האם צריך להעתיק API key ממורנינג?',
    answer: `לא. מנהל סביבת העבודה מקליד את המייל שאיתו נכנסים למורנינג, מורנינג שולחת מייל אישור, ואחרי האישור Formy מקבלת את פרטי החיבור בצד השרת. אין מפתח להעתיק או לשמור אצל הלקוח. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy.`,
  },
  {
    question: 'האם המסמך נשלח ללקוח במייל?',
    answer: `רק אם מפעילים את המתג ״מורנינג תשלח את המסמך ללקוח באימייל״, והוא כבוי כברירת מחדל. אם כרטיס לקוח קיים במורנינג כבר מוגדר לשלוח מסמכים במייל, מורנינג עשויה לשלוח לפי ההגדרה שלה גם כשהמתג ב-Formy כבוי. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy.`,
  },
  {
    question: 'מה קורה אם ההפקה לא בטוחה?',
    answer: `היסטוריית ההפקות מסמנת ״לא ידוע — דורש בדיקה״ או ״דורש בדיקה״. במצב כזה לא מפיקים שוב מיד, כי ייתכן שכבר נוצר מסמך. משתמשים בבדיקה מול מורנינג או בקישור ידני למסמך קיים לפי הפעולות שהשרת מציע. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy.`,
  },
  {
    question: 'איך מטפלים במספרי הקצאה?',
    answer: `${ALLOCATION_RULE} מורנינג מבקשת את המספר כשהחשבון שלה מחובר לשירותים הדיגיטליים של רשות המסים, במסלול Basic ומעלה שלה, ורק כשמספר הח.פ. של הלקוח מופיע בחשבונית. ההרשאה של מורנינג מול רשות המסים תקפה 3 חודשים, ואז צריך לחדש אותה. Formy מציגה בהיסטוריית ההפקות את מה שמורנינג החזירה. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy. פירוט המס נמצא במדריך ״מהצעת מחיר לחשבונית״.`,
    link: { to: QUOTE_TO_INVOICE_PATH, label: 'מהצעת מחיר לחשבונית' },
  },
  {
    question: 'אפשר לחבר אותו חשבון מורנינג לכמה סביבות עבודה?',
    answer: `חשבון מורנינג אחד מחזיק חיבור עובד אחד ל-Formy בכל רגע. כדי לחבר אותו לסביבת עבודה אחרת, מנתקים קודם את החיבור הקיים בסביבת העבודה שבה הוא מחובר, ואז שולחים בקשת אישור חדשה. החיבור כלול ממסלול ${FORMY_MORNING_PLAN_LABEL} ומעלה ב-Formy.`,
  },
])

export const CLAIMS_LEDGER = Object.freeze([
  { claim: 'חיבור מורנינג פתוח ללקוחות ב-Formy עם MORNING_PARTNER_CUSTOMERS_ENABLED=true.', source: 'api/config/morning.php partner.customers_enabled והודעת switch-on מ-2026-10-18' },
  { claim: `Plan gate: ${FORMY_MORNING_PLAN_LIST} ב-Formy.`, source: 'api/config/plans.php morning_integration true החל מבייסיק' },
  { claim: 'חיבור נעשה באישור מייל, ואם צריך קוד בן 6 ספרות קודם.', source: 'MorningConnectFlow.vue ו-client/lib/morning/connect-copy.js' },
  { claim: 'חיבור מורנינג דורש כתובת מייל מאומתת ב-Formy; בלי אימות מוצגת ההודעה ״אמתו את המייל כדי לחבר את מורנינג״ עם הכפתור ״שליחת קוד חדש״.', source: 'FORMY-SEC-1c (165d302b6 ב-main): EmailVerificationGate::assertCanConnectMorning ב-MorningPartnerController, useMorningConnect.js ו-MorningRequestHelp.vue, המפתחות account_verification.connect_morning ו-account_verification.resend.cta ב-he.json; שם הכפתור ״שליחת קוד חדש״ מ-a4bc314dc (זרימת הקוד האחת, 26.11)' },
  { claim: 'החיבור מציג מחובר ועובדות עסק כמו מע״מ ומספר מסמך הבא.', source: 'MorningConnectionCard.vue ו-businessFacts() ב-connect-copy.js' },
  { claim: 'מסמך לדוגמה אינו יוצר דבר במורנינג.', source: 'Morning.vue ומדריך מנהל של מורנינג' },
  { claim: 'סוגי מסמך נתמכים 10, 300, 305 בלבד.', source: 'MorningIntegration.vue documentTypes ו-api/config/morning.php allowed_document_types; הקודים כפי שמופיעים בתיעוד ה-API של מורנינג (https://developers.morning.co/, openapi.bundled.json, morning API Documentation 2.0.0), נקרא 2026-11-07' },
  { claim: 'חשבון עסקה מבקש תשלום במסמך שאינו חשבונית מס.', source: 'מרכז העזרה של מורנינג, פירוט סוגי המסמכים (https://www.greeninvoice.co.il/help-center/all-documents-types/, עודכן 2025-09-22), נקרא 2026-11-07: "חשבון עסקה הוא מסמך לא חשבונאי ובו אתם מבקשים מהלקוחות את התשלום"' },
  { claim: 'קישור האישור במייל של מורנינג פתוח עד 3 ימים.', source: 'תיעוד ה-API של מורנינג, POST /partners/users/connection: "The link expires after 3 days", נקרא 2026-11-07' },
  { claim: 'כל מסמך ש-Formy מפיקה נוצר בחשבון המורנינג המחובר, ומחירון מורנינג קובע כמה מסמכים כל מסלול מאפשר בחודש.', source: 'IssueMorningDocuments ו-MorningPayloadBuilder; מחירון מורנינג, נקרא 2026-11-06. אם מסמכים שמופקים דרך ה-API נספרים במכסה: לא כתוב במחירון ולא בתיעוד ה-API, ולכן העמוד לא אומר זאת (ברשימת הבעלים)' },
  { claim: 'לקוח מותאם לפי אימייל, שורת הכנסה אחת, מטבע, ושליחת מייל ממורנינג כבויה כברירת מחדל; כרטיס לקוח במורנינג עשוי לגרום לשליחה גם כשהמתג ב-Formy כבוי.', source: 'client/components/open/integrations/MorningIntegration.vue:445-446' },
  { claim: 'תצוגה מקדימה צריכה תגובה שהושלמה ויוצרת PDF לדוגמה בלי ליצור מסמך.', source: 'MorningIntegration.vue ומדריך מנהל' },
  { claim: 'היסטוריית ההפקות ומצבי issuance.', source: 'MorningIssuanceHistory.vue ומדריך מנהל' },
  { claim: 'Formy לא עורכת או מוחקת מסמך שהופק.', source: 'Morning.vue, docs/morning-integration-admin-guide-he.md, docs/morning-integration-runbook.md' },
  { claim: 'מחירי ומכסות מסלולי Basic/Best של מורנינג, Best מומלץ, ₪1 למסמך נוסף.', source: 'מחירון מורנינג https://www.greeninvoice.co.il/pricing/ נקרא 2026-10-18, ושוב 2026-11-06 בלי שינוי' },
  { claim: 'מאז 1.6.2026 מע״מ תשומות מחשבונית מס שסכומה לפני מע״מ עולה על 5,000 ₪ מנוכה רק כשיש בה מספר הקצאה.', source: 'חוק מע״מ סעיף 38(א1), נבו 72813, נוסח עדכני ליום 13.07.2026, נקרא 2026-11-06; ספר החוקים 3384 סעיפים 17 ו-18 (הסכום 10,000 ₪ עד 31.5.2026), https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf, נקרא 2026-11-06' },
  { claim: 'מספרי הקצאה זמינים כשמורנינג מחוברת לרשות המסים, במסלול Basic ומעלה שלה; ח.פ. הלקוח חובה בחשבונית; ההרשאה תקפה 3 חודשים; שלבי החיבור.', source: 'דף העזרה של מורנינג https://www.greeninvoice.co.il/help-center/tax-auth-comp/ (עודכן 2026-10-11), נקרא 2026-11-06' },
  { claim: 'ח.פ. הלקוח ממופה בעורך תחת ״השלמת פרטי לקוח (אופציונלי)״ לשדה ״ח.פ. / ע.מ.״, ונשלח למורנינג עם פרטי הלקוח; בכרטיס לקוח קיים Formy ממלאת רק שדות ריקים.', source: 'MorningIntegration.vue (השלמת פרטי לקוח, tax_id), MorningPayloadBuilder::buildClient, MorningClientSynchronizer::enrich' },
])
