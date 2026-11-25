/**
 * @fileoverview /features/quote-acceptance: a customer approving or signing a
 * price quote that a business prepared in a Formy form ("אישור הצעת מחיר
 * בחתימה דיגיטלית").
 *
 * Capability manifest id `quote-acceptance` (client/data/capability-knowledge/
 * signing.js), built on `signing-flow` and its neighbours. There is no special
 * quote screen in the product: the business fills a form (the price-quote
 * template computes VAT and the total), and a signing round sends each saved
 * quote to the customer's own email for a decision. The free generator at
 * /tools/price-quote-generator makes a PDF in the browser and transfers
 * nothing into a form. docs/features/quote-acceptance.mdx is the procedure.
 *
 * Every number, plan, price and interface label the page states lives in this
 * file, and test/unit/quote-acceptance-page.test.ts pins each one to what it
 * describes: the signing limits to api/config/signing.php and
 * api/config/signature.php, the plans to the plan matrix, every quoted label to
 * client/i18n/lang/he.json, the API's Hebrew mail strings or the template's own
 * form. When the product changes, that test fails before the page says
 * something untrue.
 *
 * Brief and claims ledger: docs/seo/briefs/features/quote-acceptance.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const QUOTE_ACCEPTANCE_PATH = '/features/quote-acceptance'
export const QUOTE_TEMPLATE_SLUG = 'price-quote-form-template'
export const QUOTE_TEMPLATE_PATH = `/templates/${QUOTE_TEMPLATE_SLUG}`
export const QUOTE_GENERATOR_PATH = '/tools/price-quote-generator'

/**
 * The page's capability ids (page provenance), including the ones it says are
 * not available: `payment-field` (payments are off in production) and
 * `morning-invoices` (Basic+ and connected by Morning approval email), so
 * the page is re-checked the day either changes.
 */
export const QUOTE_ACCEPTANCE_CAPABILITIES = Object.freeze([
  'quote-acceptance',
  'signing-flow',
  'signing-reminders-and-returns',
  'signing-otp',
  'signing-certificate-and-evidence',
  'signed-documents-meter',
  'signing-delivery-channels',
  'calculated-fields',
  'templates',
  'response-pdf',
  'email-notifications',
  'form-password',
  'home-screen-shortcut',
  'morning-invoices',
  'payment-field',
])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const QUOTE_ACCEPTANCE_PUBLISHED_AT = '2026-10-17'
export const QUOTE_ACCEPTANCE_VERIFIED_AT = '2026-10-16'
export const QUOTE_ACCEPTANCE_VERIFIED_LABEL = '16 באוקטובר 2026'
export const QUOTE_ACCEPTANCE_MODIFIED_AT = QUOTE_ACCEPTANCE_VERIFIED_AT > QUOTE_ACCEPTANCE_PUBLISHED_AT ? QUOTE_ACCEPTANCE_VERIFIED_AT : QUOTE_ACCEPTANCE_PUBLISHED_AT

/**
 * The signing round's fixed limits, as production runs them (no production
 * override of these settings exists in infra/ or deploy-prod.yml):
 * api/config/signing.php, api/config/signature.php ('otp') and
 * api/app/Http/Requests/Forms/UpdateSigningStepsRequest.php.
 */
export const SIGNING_LIMITS = Object.freeze({
  linkDays: 14, // signing.participant_token_ttl_seconds = 1209600
  expiryHoursMin: 1, // steps.*.expires_after_hours min:1
  expiryHoursMax: 8760, // steps.*.expires_after_hours max:8760
  reminderAfterHours: 72, // signing.reminders.after_hours
  remindersMax: 3, // signing.reminders.max_per_participant
  manualReminderCooldownMinutes: 15, // signing.abuse.remind_cooldown_minutes
  resendsMax: 3, // signing.max_revision_cycles
  participantsPerRound: 20, // steps max:20
  invitationsPerHour: 200, // signing.abuse.max_invitations_per_workspace_per_hour
  otpDigits: 6, // signature.otp.length
  otpMinutes: 10, // signature.otp.ttl_seconds = 600
  otpAttempts: 5, // signature.otp.max_attempts
})

/** The template's own form: 21 questions and five text blocks (client/data/templates/content/price-quote-form-template.json). */
export const QUOTE_TEMPLATE_FIELD_COUNT = 21

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.settings_modal.security': 'אבטחה וגישה',
  'editor.form_settings.security.form_password': 'סיסמת טופס',
  'editor.field_options.prefill': 'ערך ממולא מראש',
  'editor.field_state.disabled': 'מושבת',
  'editor.field_options.generates_auto_increment_id': 'מספר רץ אוטומטי',
  'editor.signing.title': 'סבב חתימות',
  'editor.signing.enable': 'הפעלת סבב חתימות',
  'editor.signing.add_step': 'הוספת שלב',
  'editor.signing.step_label': 'שם השלב',
  'editor.signing.step_action': 'מה נדרש מהם',
  'editor.signing.action_approve': 'אישור',
  'editor.signing.action_sign': 'חתימה',
  'editor.signing.action_cc': 'עותק בלבד',
  'editor.signing.recipient_source': 'מי הנמען',
  'editor.signing.mode_fixed': 'כתובת קבועה',
  'editor.signing.mode_from_field': 'לפי תשובה בטופס',
  'editor.signing.recipient_field': 'שדה המייל',
  'editor.signing.chain_preview': 'סדר הסבב',
  'editor.signing.respondent': 'משיב הטופס',
  'editor.signing.advanced': 'הגדרות מתקדמות',
  'editor.signing.recipient_language': 'שפת ההודעה',
  'editor.signing.language_en': 'אנגלית',
  'editor.signing.expiry_hours': 'פקיעת תוקף אחרי (שעות)',
  'editor.signing.can_request_changes': 'מותר להחזיר לתיקון',
  'editor.signing.require_otp': 'דרישת אימות בקוד חד־פעמי',
  'editor.signing.delivery_channel': 'ערוץ שליחה',
  'editor.signing.channel_sms': 'SMS (וגם מייל)',
  'editor.signing.save': 'שמירת הסבב',
  'editor.signing.round_end_title': 'בסיום הסבב',
  'editor.signing.send_signed_copy': 'שליחת ה-PDF החתום לכל הצדדים',
  'editor.form_settings.pdf.include_signature_certificate': 'צירוף אישור השלמת חתימה אלקטרונית',
  'signing.document_heading': 'פרטי המסמך',
  'signing.cta_sign': 'חתימה ואישור',
  'signing.cta_approve': 'אישור',
  'signing.cta_changes': 'החזרה לתיקון',
  'signing.cta_decline': 'דחייה',
  'signing.comment_label': 'הערה (רשות)',
  'signing.typed_name_label': 'לחלופין, הקלידו את שמכם המלא',
  'signing.timeline.title': 'סבב החתימות',
  'signing.timeline.respondent': 'משיב הטופס',
  'signing.timeline.download_all': 'הורדת כל הגרסאות',
  'signing.signature_heading': 'החתימה שלכם',
  'signing.timeline.remind': 'שליחת תזכורת',
  'signing.timeline.resume': 'שליחה מחדש',
  'signing.timeline.cancel': 'ביטול הסבב',
  'signing.timeline.reassign': 'החלפת נמען',
  'signing.status.in_progress': 'ממתין לחתימה',
  'signing.status.completed': 'הושלם',
  'signing.status.declined': 'נדחה',
  'signing.status.changes_requested': 'הוחזר לתיקון',
  'signing.status.expired': 'פג תוקף',
  'forms.show.nav.submissions': 'תגובות',
  'forms.show.nav.share': 'שיתוף',
  'forms.share.home_screen.title': 'גישה מהירה מהטלפון',
  'forms.submissions.actions.edit': 'עריכה',
  'editor.export.button': 'ייצוא',
  'editor.export.formats.pdf': 'מסמך PDF',
})

/**
 * The emails' own words, from api/resources/lang/he/messages.php
 * (mail.subject.signing_*, mail.signing_invitation.cta_*). The subjects end
 * with the form's title, which the page does not quote.
 */
export const MAIL_LABELS = Object.freeze({
  subjectSign: 'בקשה לחתימה',
  subjectApprove: 'בקשה לאישור',
  ctaSign: 'צפייה וחתימה',
  ctaApprove: 'צפייה ואישור',
  subjectCompleted: 'כל הצדדים חתמו',
  subjectDeclined: 'הסבב נעצר',
})

/**
 * Words the price-quote template's own form uses: its buttons, field names and
 * options (client/data/templates/content/price-quote-form-template.json).
 */
export const TEMPLATE_LABELS = Object.freeze({
  submit: 'שמירת ההצעה',
  refill: 'הכנת הצעה נוספת',
  supplier: 'פרטי העסק',
  number: 'מספר הצעה',
  clientType: 'סוג הלקוח',
  clientName: 'שם הלקוח או החברה',
  email: 'מייל',
  amount: 'המחיר (₪)',
  vatRate: 'שיעור המע״מ',
  vat: 'סכום המע״מ (₪)',
  total: 'סה״כ לתשלום (₪)',
  validUntil: 'ההצעה בתוקף עד',
  subject: 'נושא ההצעה',
  scope: 'מה כלול בהצעה',
  payment: 'תנאי תשלום',
  privateClient: 'לקוח פרטי (המחיר כולל מע״מ)',
  businessClient: 'עסק (המחיר לפני מע״מ)',
  exempt: 'ללא מע״מ (עוסק פטור)',
})

/** The Morning document type a quote form starts with (components/open/integrations/MorningIntegration.vue). */
export const MORNING_QUOTE_TYPE_LABEL = 'הצעת מחיר (10)'

/** One more sentence for the page's provenance note (components/global/ContentProvenanceNote.vue). */
export const PROVENANCE_EXTRA = 'המידע על כלים אחרים נקרא בתיעוד ובמחירונים שלהם באותו יום.'

/** The step name the page suggests, which the decision certificate prints. */
export const CUSTOMER_STEP_NAME = 'הלקוח'

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}
const T = (key) => {
  const label = TEMPLATE_LABELS[key]
  if (!label) throw new Error(`Unknown template label ${key}`)
  return `״${label}״`
}
const M = (key) => {
  const label = MAIL_LABELS[key]
  if (!label) throw new Error(`Unknown mail label ${key}`)
  return `״${label}״`
}

/**
 * Real screenshots of the product, captured from a local run of Formy (the
 * seo-geo-integration trunk build, Basic plan) between 23:54 on 16 October and
 * 00:01 on 17 October 2026; the demo quote was signed at 23:57 on the 16th,
 * which is the date recorded below. Invented demo data: a quote form made
 * from the price-quote template for "העסק של נועה", with a customer step that
 * asks for a signature, and one quote to a business customer (9,500 before
 * VAT, 18%, so 1,710 VAT and 11,210 in total) that the customer signed on a
 * phone. Metadata is stripped. /img/** is cached as
 * immutable, so new bytes need new file names. The editor shot is the page's
 * hero and its primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-16'

/** The demo quote the captures show (נתונים בדויים). */
export const DEMO_QUOTE = Object.freeze({
  formTitle: 'הצעת מחיר מהעסק של נועה',
  customerEmail: 'dana.levi@example.com',
  amount: 9500,
  vat: 1710,
  total: 11210,
})

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  round: Object.freeze({
    webp: '/img/product/quote-acceptance-round-he.webp',
    jpg: '/img/product/quote-acceptance-round-he.jpg',
    width: 1484,
    height: 846,
    alt: `שלב הלקוח בסבב החתימות של טופס הצעת מחיר, בהגדרות הטופס ב-Formy. בשורה ${L('editor.signing.chain_preview')}: ${L('editor.signing.respondent')} ואחריו ״${CUSTOMER_STEP_NAME}״. בשלב 1, ${L('editor.signing.step_label')} הוא ״${CUSTOMER_STEP_NAME}״ ו${L('editor.signing.step_action')} הוא ${L('editor.signing.action_sign')}, עם ההסבר שהשלב הזה הופך את התגובה למסמך חתום שנספר במכסה פעם אחת, גם אם יש כמה חותמים. ב${L('editor.signing.recipient_source')} נבחר ${L('editor.signing.mode_from_field')} ולא ${L('editor.signing.mode_fixed')}, וב${L('editor.signing.recipient_field')} נבחר ${T('email')}.`,
    caption: `שלב הלקוח בסבב החתימות: בהגדרות הטופס, בלשונית ${L('editor.settings_modal.submission')}, בקטע ${L('editor.signing.title')}. כל הצעה נשלחת לכתובת שהוקלדה בשדה ${T('email')} שלה. ${SCREENSHOT_NOTE}`,
  }),
  customer: Object.freeze({
    webp: '/img/product/quote-acceptance-customer-phone-he.webp',
    jpg: '/img/product/quote-acceptance-customer-phone-he.jpg',
    width: 780,
    height: 1668,
    alt: `עמוד החתימה של הלקוח בטלפון, עם הצעת מחיר לדוגמה לצביעת משרד: ${T('subject')} ו${T('scope')}, ${T('amount')} 9500, ${T('vatRate')} 18%, ${T('vat')} 1710 ו${T('total')} 11210, ${T('payment')}, ${T('validUntil')} 15.11.2026, התנאים הנוספים והודעת הפרטיות. בתחתית מתחיל הקטע ${L('signing.signature_heading')}.`,
    caption: `כך הלקוח רואה את ההצעה בטלפון: כל שדה שמולא, כולל סכום המע״מ והסה״כ שהטופס חישב, לקריאה בלבד. מתחת מגיעים החתימה וכפתורי ההחלטה. ${SCREENSHOT_NOTE}`,
  }),
  timeline: Object.freeze({
    webp: '/img/product/quote-acceptance-timeline-he.webp',
    jpg: '/img/product/quote-acceptance-timeline-he.jpg',
    width: 1248,
    height: 336,
    alt: `החלון ${L('signing.timeline.title')} של הצעה שהלקוח חתם עליה, בסטטוס ${L('signing.status.completed')}, עם הכפתור ${L('signing.timeline.download_all')}. ${L('signing.timeline.respondent')} הושלם ב-16.10.2026, 23:57, והשלב ״${CUSTOMER_STEP_NAME}״ של ${DEMO_QUOTE.customerEmail} הושלם באותה דקה.`,
    caption: `אחרי שהלקוח חתם, בחלון ${L('signing.timeline.title')} של התגובה: הסבב ${L('signing.status.completed')}, ולכל שלב מופיע מתי הושלם. ${SCREENSHOT_NOTE}`,
  }),
})

const number = (value) => new Intl.NumberFormat('he-IL').format(value)
const {
  linkDays, expiryHoursMin, expiryHoursMax, reminderAfterHours, remindersMax, manualReminderCooldownMinutes,
  resendsMax, participantsPerRound, invitationsPerHour, otpDigits, otpMinutes, otpAttempts,
} = SIGNING_LIMITS

const TIERS = FALLBACK_PLAN_MATRIX.tiers
const TIER_ORDER = FALLBACK_PLAN_MATRIX.tier_order
const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const SHORT_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited' })

/** The Free plan's monthly signed documents and question cap, from the plan matrix. */
export const FREE_SIGNED_PER_MONTH = TIERS.free.limits.signed_submissions_limit
export const FREE_FIELDS_PER_FORM = TIERS.free.limits.fields_per_form

const priceText = (tier) => {
  const { monthly, yearly } = TIERS[tier].price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${number(monthly)} לחודש, או ₪${number(yearly)} לחודש בחיוב שנתי`
}

const signedText = (tier) => {
  const { signed_submissions_limit: limit, signed_submissions_window: window } = TIERS[tier].limits
  if (limit === null || limit === undefined) return 'ללא הגבלה'
  if (window === 'month') return `${number(limit)} בחודש קלנדרי`
  return `${number(limit)} לחודש חיוב, ${number(limit * 12)} לשנה בחיוב שנתי`
}

const stepsText = (tier) => {
  const steps = TIERS[tier].limits.max_signing_steps
  return steps ? `עד ${number(steps)}` : `עד ${number(participantsPerRound)}`
}

const smsText = (tier) => {
  const credits = TIERS[tier].limits.messaging_credits_per_month
  return credits === null || credits === undefined ? 'בלי מכסה חודשית' : `מתוך ${number(credits)} הודעות SMS בחודש`
}

const extrasText = (tier) => {
  const features = TIERS[tier].features
  const parts = []
  if (features.phone_delivery) parts.push(`הבקשה ללקוח גם ב-SMS למספר עם הרשאה (${smsText(tier)})`)
  if (features.generated_ids) parts.push(`${L('editor.field_options.generates_auto_increment_id')} למספור ההצעות`)
  if (features.email_advanced_recipients) parts.push('עותק אוטומטי במייל לכתובת שבהצעה')
  if (features.morning_integration) parts.push('חיבור ל-Morning באישור מייל מ-Morning')
  return parts.length ? parts.join('; ') : 'הבקשה ללקוח במייל. את מספר ההצעה מקלידים בעצמכם'
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(TIER_ORDER.map((tier) => ({
  tier,
  name: TIER_NAMES[tier],
  price: priceText(tier),
  steps: stepsText(tier),
  signed: signedText(tier),
  approvals: 'ללא הגבלה',
  extras: extrasText(tier),
})))

/**
 * The no-card Basic trial (api/config/formy.php `plan_trial.days`, live
 * `plans.plan_trial`); it withholds phone delivery (`PlanPolicy::TRIAL_WITHHELD_FEATURES`).
 */
export const BASIC_TRIAL_DAYS = 14

/** Under the plan table: how the signed allowance is counted, and the trial's one exception. */
export const PLAN_NOTE = `הצעה שנשלחה לחתימה תופסת יחידה מהמכסה כבר כשהיא נשמרת, ומשחררת אותה אם הלקוח דוחה או שהקישור פג. כשהמכסה נגמרת, הצעה חדשה עם שלב ${L('editor.signing.action_sign')} לא נשמרת ואתם מקבלים על כך מייל, עד שהמכסה מתחדשת או עד שדרוג. הצעות עם שלב ${L('editor.signing.action_approve')} ממשיכות לצאת. בתקופת הניסיון של ${BASIC_TRIAL_DAYS} יום במסלול Basic, SMS לא זמין.`

/** "5 בחודש ב-Free, 25 ב-Lite, 150 ב-Basic ו-500 ב-Pro, ובלי הגבלה ב-Unlimited", from the plan matrix. */
const metered = TIER_ORDER.filter((tier) => TIERS[tier].limits.signed_submissions_limit !== null)
const unlimited = TIER_ORDER.filter((tier) => TIERS[tier].limits.signed_submissions_limit === null)
const meteredParts = metered.map((tier, index) => `${number(TIERS[tier].limits.signed_submissions_limit)}${index === 0 ? ' בחודש' : ''} ב-${SHORT_NAMES[tier]}`)
export const SIGNED_ALLOWANCE_PHRASE = `${meteredParts.slice(0, -1).join(', \u200F')} ו-${meteredParts[meteredParts.length - 1]}${unlimited.length ? `, ובלי הגבלה ב-${unlimited.map((tier) => SHORT_NAMES[tier]).join(' וב-')}` : ''}`

const stepsParts = TIER_ORDER.filter((tier) => TIERS[tier].limits.max_signing_steps !== null)
  .map((tier) => `${number(TIERS[tier].limits.max_signing_steps)} ב-${SHORT_NAMES[tier]}`)
const firstUnlimitedSteps = TIER_ORDER.find((tier) => TIERS[tier].limits.max_signing_steps === null)
/** "עד 3 שלבים ב-Free, 5 ב-Lite ו-10 ב-Basic, ומ-Pro עד 20", from the plan matrix and the round's cap. */
export const STEPS_PHRASE = `עד ${stepsParts[0].replace(' ב-', ' שלבים ב-')}, \u200F${stepsParts.slice(1, -1).join(', \u200F')}${stepsParts.length > 2 ? ' ' : ''}ו-${stepsParts[stepsParts.length - 1]}, ומ-${SHORT_NAMES[firstUnlimitedSteps]} עד ${number(participantsPerRound)}`

export const PAGE = Object.freeze({
  title: 'אישור הצעת מחיר בחתימה דיגיטלית: הלקוח מאשר בקישור',
  description: `ב-Formy ממלאים הצעת מחיר בטופס שמחשב מע״מ, והלקוח מאשר או חותם בקישור אישי. בכל המסלולים: אישור לא נספר במכסה, וב-Free עד ${FREE_SIGNED_PER_MONTH} הצעות חתומות בחודש.`,
  eyebrow: 'יכולות Formy · חתימה ואישורים',
  heading: 'אישור הצעת מחיר בחתימה דיגיטלית: הלקוח מאשר או חותם בקישור אישי',
  breadcrumb: 'אישור הצעת מחיר',
  answer: `אישור הצעת מחיר ב-Formy נעשה בשני שלבים נפרדים. קודם העסק ממלא את ההצעה בטופס, שמחשב את המע״מ ואת הסכום לתשלום, ושומר אותה. אחר כך סבב חתימות שולח ללקוח מייל עם קישור אישי. בקישור הלקוח רואה את ההצעה כפי שנשמרה, בלי אפשרות לשנות בה סכומים, ולפי מה שהגדרתם לוחץ ${L('signing.cta_approve')}, או חותם ולוחץ ${L('signing.cta_sign')}. הוא יכול גם לבחור ${L('signing.cta_changes')} או ${L('signing.cta_decline')}. ההחלטה נשמרת בתגובה עם התאריך והשעה, ומתווספת לסוף ה-PDF של ההצעה.`,
  statement: `נכון ל-${QUOTE_ACCEPTANCE_VERIFIED_LABEL}, Formy (פורמי) מאפשרת אישור של הצעת מחיר בכל המסלולים, כולל Free. שלב ${L('editor.signing.action_approve')} לא נספר במכסה בשום מסלול. שלב ${L('editor.signing.action_sign')} נספר כמסמך חתום אחד לכל הצעה, גם כשחותמים עליה כמה אנשים: ${SIGNED_ALLOWANCE_PHRASE}. Formy לא גובה תשלום ולא מפיקה חשבונית כשהלקוח מאשר.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'מסלול', detail: 'כל המסלולים, כולל Free' },
  { term: 'שלב אישור', detail: 'לא נספר במכסה, בשום מסלול' },
  { term: 'שלב חתימה', detail: `מסמך חתום אחד לכל הצעה. ב-Free עד ${FREE_SIGNED_PER_MONTH} בחודש` },
  { term: 'הלקוח צריך', detail: 'מייל ודפדפן, בטלפון או במחשב. בלי חשבון ובלי אפליקציה' },
  { term: 'תזכורות', detail: `אוטומטיות כל ${reminderAfterHours} שעות, עד ${remindersMax}, ועוד תזכורת ידנית` },
  { term: 'לא כלול', detail: 'גביית תשלום, חשבונית או קבלה' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה' },
  { id: 'howto', label: 'איך מגדירים' },
  { id: 'customer', label: 'מה הלקוח רואה' },
  { id: 'after', label: 'אחרי ההחלטה' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  'הצעת מחיר עוברת שתי ידיים: העסק מכין אותה, והלקוח מחליט. ב-Formy אלה שני שלבים נפרדים. ההכנה היא טופס שהעסק ממלא, ותבנית הצעת המחיר כבר מחשבת בו את המע״מ ואת הסה״כ. ההחלטה היא שלב לקוח בסבב חתימות: אחרי השמירה הלקוח מקבל מייל עם קישור אישי, ושם הוא מאשר, חותם, מחזיר לתיקון או דוחה.',
  'ההפרדה עובדת בשני הכיוונים. הלקוח לא מקבל את טופס ההכנה, שבו אפשר לשנות מחירים, אלא עמוד לקריאה בלבד עם מה שנשמר. ושום דבר שהעסק עושה, לא שמירה, לא PDF ולא שליחת הקישור, לא נחשב כאישור של הלקוח. רק פעולה של הלקוח בקישור האישי שלו משלימה את השלב.',
  'מחולל הצעת המחיר החינמי מפיק PDF בדפדפן, בלי חשבון, אבל הוא לא שומר את ההצעה ולא אוסף אישור. מה שמילאתם בו לא עובר לטופס, ולכן עבודה חוזרת עם אישור של הלקוח מתחילה מתבנית הצעת המחיר.',
])

/** What happens to one quote, in order: the page's at-a-glance flow. */
export const JOURNEY = Object.freeze([
  {
    who: 'העסק',
    what: `ממלא את ההצעה בטופס ולוחץ ${T('submit')}. המע״מ והסה״כ מחושבים בזמן ההקלדה, וההצעה נשמרת ברשימת ה${L('forms.show.nav.submissions')} של הטופס.`,
  },
  {
    who: 'Formy',
    what: `שולחת ללקוח מייל בנושא ${M('subjectSign')} או ${M('subjectApprove')}, ואחריו שם הטופס, עם הכפתור ${M('ctaSign')} או ${M('ctaApprove')} והתאריך שעד אליו הקישור תקף.`,
  },
  {
    who: 'הלקוח',
    what: `פותח את הקישור, קורא את ההצעה ומחליט: ${L('signing.cta_approve')} או ${L('signing.cta_sign')}, ${L('signing.cta_changes')} או ${L('signing.cta_decline')}.`,
  },
  {
    who: 'Formy',
    what: `שומרת את ההחלטה בתגובה, מפיקה מחדש את ה-PDF עם תעודת השלמה, ושולחת ללקוח ולכם מייל ${M('subjectCompleted')} עם ה-PDF החתום, או ${M('subjectDeclined')} אם הלקוח דחה.`,
  },
])

/** The setup procedure: the visible <ol> and the HowTo structured data. */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'פותחים את תבנית הצעת המחיר',
    text: `יוצרים טופס מתבנית הצעת המחיר. היא מחשבת את ${T('vat')} ואת ${T('total')} מתוך ${T('amount')}, ${T('vatRate')} ו${T('clientType')}, ושדה ה${T('email')} של הלקוח הוא שדה חובה. אין בה שדה חתימה, ותבנית לא יכולה לכלול סבב חתימות: את שלב הלקוח מוסיפים בטופס שנוצר ממנה.`,
  },
  {
    name: 'משלימים את פרטי העסק',
    text: `בעורך כותבים את פרטי העסק ב${L('editor.field_options.prefill')} של השדה ${T('supplier')}. השדה ${L('editor.field_state.disabled')}, ולכן כל הצעה יוצאת עם אותם פרטים. כותרת הטופס היא גם הכותרת בראש ה-PDF וגם חלק מנושא המייל ללקוח, ולכן כדאי שיופיע בה שם העסק.`,
  },
  {
    name: 'שמים סיסמה על טופס ההכנה',
    text: `ב${L('editor.settings_button')}, בלשונית ${L('editor.settings_modal.security')}, ממלאים ${L('editor.form_settings.security.form_password')}. טופס ההכנה הוא טופס ציבורי, וכל מי שמחזיק בקישור שלו יכול לשמור הצעה ששולחת בקשת אישור בשם העסק. הסיסמה זמינה בכל המסלולים.`,
  },
  {
    name: 'מפעילים סבב חתימות',
    text: `אחרי שהטופס נשמר פותחים ${L('editor.settings_button')}, לשונית ${L('editor.settings_modal.submission')}, והקטע ${L('editor.signing.title')}. מסמנים ${L('editor.signing.enable')} ולוחצים ${L('editor.signing.add_step')}.`,
  },
  {
    name: 'מגדירים את שלב הלקוח',
    text: `ב${L('editor.signing.step_label')} כותבים ״${CUSTOMER_STEP_NAME}״, השם שיופיע בתעודה. ב${L('editor.signing.step_action')} בוחרים ${L('editor.signing.action_approve')} או ${L('editor.signing.action_sign')}. ב${L('editor.signing.recipient_source')} בוחרים ${L('editor.signing.mode_from_field')}, וב${L('editor.signing.recipient_field')} את ${T('email')}. כך כל הצעה נשלחת ללקוח שלה, ולא לכתובת קבועה.`,
  },
  {
    name: 'מכוונים את השלב (רשות)',
    text: `בשלב עצמו, ${L('editor.signing.require_otp')} כבויה מראש. תחת ${L('editor.signing.advanced')}: ${L('editor.signing.can_request_changes')} מסומן מראש, ונותן ללקוח לבקש שינוי במקום לדחות. ${L('editor.signing.recipient_language')} קובעת אם המייל יוצא בעברית או ב${L('editor.signing.language_en')}. ${L('editor.signing.expiry_hours')} קובע כמה זמן כל קישור עובד, מ-${number(expiryHoursMin)} עד ${number(expiryHoursMax)} שעות; בלי ערך, ${linkDays} יום.`,
  },
  {
    name: 'שומרים את הסבב',
    text: `לוחצים ${L('editor.signing.save')}. לסבב יש כפתור שמירה משלו: שמירת הטופס לא שומרת אותו, ושמירת הסבב לא שומרת שינויים בטופס.`,
  },
  {
    name: 'שולחים הצעת ניסיון',
    text: `ממלאים הצעה עם כתובת מייל שלכם, פותחים את הקישור מהמייל ומאשרים או חותמים כמו לקוח. בודקים את ה-PDF, ומוחקים את הניסיון מרשימת ה${L('forms.show.nav.submissions')}. בשלב ${L('editor.signing.action_approve')} הניסיון לא נספר במכסה; בשלב ${L('editor.signing.action_sign')} הוא נספר.`,
  },
  {
    name: 'ממלאים הצעה לכל לקוח',
    text: `לכל לקוח ממלאים הצעה ולוחצים ${T('submit')}, והמייל יוצא אליו מיד. להצעה הבאה לוחצים ${T('refill')}: הטופס נפתח בלי פרטי ההצעה הקודמת, ועם מה שממולא מראש, כמו פרטי העסק ותאריך היום.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  `${L('editor.signing.action_approve')} מתעד החלטה בלחיצה. ${L('editor.signing.action_sign')} מוסיף חתימה מצוירת או שם מוקלד, והסכמה מפורשת לחתום באופן אלקטרוני. בשניהם נשמרים המייל של הלקוח, מועד ההחלטה וכתובת ה-IP, ורק חתימה נספרת במכסה.`,
  `אפשר להוסיף שלבים לפני הלקוח או אחריו, והם רצים אחד אחרי השני, לפי הסדר: ${STEPS_PHRASE}.`,
  `ב${L('editor.signing.delivery_channel')} אפשר לבחור ${L('editor.signing.channel_sms')}, ממסלול Lite. ה-SMS יוצא רק למספר שבעליו נתן הרשאה מתועדת לקבל SMS, והמייל נשלח בכל מקרה.`,
])

/** What the customer gets and can do, in the order they meet it. */
export const CUSTOMER_VIEW = Object.freeze([
  {
    term: 'המייל',
    detail: `הנושא הוא ${M('subjectSign')} או ${M('subjectApprove')}, ואחריו שם הטופס. במייל הכפתור ${M('ctaSign')} או ${M('ctaApprove')} והתאריך שעד אליו הקישור תקף. הקישור אישי, ולא צריך חשבון או אפליקציה כדי לפתוח אותו.`,
  },
  {
    term: 'ההצעה',
    detail: `תחת ${L('signing.document_heading')} מופיע כל שדה שמילאתם, עם השם והתשובה, כולל סכום המע״מ והסה״כ שחושבו. שדה שנשאר ריק לא מופיע, וגם כותרות החלקים לא. הלקוח לא יכול לערוך שם דבר.`,
  },
  {
    term: 'אישור',
    detail: `בשלב ${L('editor.signing.action_approve')} הלקוח לוחץ ${L('signing.cta_approve')}, ואם הוא רוצה מוסיף ${L('signing.comment_label')}.`,
  },
  {
    term: 'חתימה',
    detail: `בשלב ${L('editor.signing.action_sign')} הלקוח מצייר חתימה באצבע או בעכבר, או מקליד את שמו ב${L('signing.typed_name_label')}. הוא מסמן שהוא מסכים לחתום באופן אלקטרוני, ולוחץ ${L('signing.cta_sign')}.`,
  },
  {
    term: 'בקשת שינוי',
    detail: `${L('signing.cta_changes')} מופיע כשמסומן ${L('editor.signing.can_request_changes')}. הלקוח כותב מה לשנות, והסבב נעצר עד שתתקנו ותשלחו מחדש.`,
  },
  {
    term: 'דחייה',
    detail: `${L('signing.cta_decline')}, עם סיבה, עוצרת את הסבב לכולם, ואי אפשר לבטל אותה.`,
  },
  {
    term: 'קוד חד-פעמי',
    detail: `אם הפעלתם קוד, הלקוח מקבל קוד בן ${otpDigits} ספרות, תקף ${otpMinutes} דקות, עם עד ${otpAttempts} ניסיונות: במייל, או ב-SMS (ממסלול Lite) כשהשלב נשלח ב-SMS ולמספר יש הרשאה. הקוד מראה שמי שפתח את הקישור שולט בתיבת המייל או בטלפון. הוא לא מאמת מי האדם.`,
  },
])

/** Where the decision shows up, and what the owner can do next. */
export const AFTER_ROWS = Object.freeze([
  {
    topic: 'מצב ההצעה',
    how: `בחלון ${L('signing.timeline.title')} של התגובה רואים לכל שלב מתי נשלחה הבקשה, מתי נפתח הקישור ומתי הושלם, ואת מצב ההצעה: ${L('signing.status.in_progress')}, ${L('signing.status.completed')}, ${L('signing.status.declined')}, ${L('signing.status.changes_requested')} או ${L('signing.status.expired')}. גם ברשימת ה${L('forms.show.nav.submissions')} יש עמודת ${L('signing.timeline.title')} עם המצב של כל הצעה, ואפשר לסנן לפיה.`,
  },
  {
    topic: 'מיילים',
    how: `כשהלקוח מאשר או חותם והסבב מסתיים, כל מי שהשתתף בסבב ואתם מקבלים מייל ${M('subjectCompleted')} עם שם הטופס וה-PDF החתום. כשהלקוח דוחה, נשלח מייל ${M('subjectDeclined')} עם הסיבה. על בקשת שינוי לא נשלח מייל, ולכן כדאי לעבור מדי פעם על ההצעות שעוד פתוחות.`,
  },
  {
    topic: 'ה-PDF',
    how: `אחרי כל החלטה ה-PDF של ההצעה נוצר מחדש, ובסופו תעודת השלמה (${L('editor.form_settings.pdf.include_signature_certificate')} מופעל בתבנית מראש): המייל של הלקוח, ההחלטה ומועדה, כתובת ה-IP, ההערה והחתימה אם הייתה, וטביעת אצבע (SHA-256) של נתוני ההצעה. בתעודה מופיע שם השלב, ״${CUSTOMER_STEP_NAME}״, ולא השם שהוקלד בשדה ${T('clientName')}.`,
  },
  {
    topic: 'עותק ללקוח',
    how: `בסוף הסבב Formy מצרפת למייל ${M('subjectCompleted')} של הלקוח, ושלכם, את ה-PDF החתום של ההצעה עם תעודת ההשלמה שבסופו. אם הקובץ גדול מדי לצירוף, במייל יש במקומו קישור להורדה. מעדיפים לשלוח אותו בעצמכם? מכבים את ${L('editor.signing.send_signed_copy')} תחת ${L('editor.signing.round_end_title')} בהגדרות הסבב, ומורידים את ה-PDF מהתגובה, ב${L('editor.export.button')} ואז ${L('editor.export.formats.pdf')}.`,
  },
  {
    topic: 'תזכורות',
    how: `מי שעוד לא ענה מקבל תזכורת אוטומטית ${reminderAfterHours} שעות אחרי הבקשה, ושוב כל ${reminderAfterHours} שעות, עד ${remindersMax} תזכורות. ${L('signing.timeline.remind')} שולח תזכורת מיד, פעם ב-${manualReminderCooldownMinutes} דקות לכל היותר. כל תזכורת שולחת קישור חדש, והקישור הקודם מפסיק לעבוד.`,
  },
  {
    topic: 'תיקון ושליחה מחדש',
    how: `אחרי ${L('signing.cta_changes')} מתקנים את ההצעה בתגובה עצמה, ב${L('forms.submissions.actions.edit')}, ולוחצים ${L('signing.timeline.resume')}. הלקוח מקבל קישור לגרסה החדשה, והחלטות על הגרסה הקודמת לא עוברות אליה. אפשר לשלוח מחדש עד ${resendsMax} פעמים לכל הצעה.`,
  },
  {
    topic: 'כתובת שגויה',
    how: `${L('signing.timeline.reassign')} שולח את הבקשה לכתובת אחרת ומבטל מיד את הקישור הקודם.`,
  },
  {
    topic: 'ביטול',
    how: `${L('signing.timeline.cancel')} מבטל את כל הקישורים הפתוחים, ואי אפשר לשחזר את הסבב. כך סוגרים הצעה שפג תוקפה או שהמחיר בה השתנה, ומכינים הצעה חדשה.`,
  },
])

/** The quote's written validity date and the link's lifetime are two different things. */
export const VALIDITY_NOTE = `תאריך התוקף שכתוב בהצעה, ${T('validUntil')}, לא סוגר את הקישור. כל קישור עובד לפי ${L('editor.signing.expiry_hours')}, וכל תזכורת שולחת קישור חדש לאותו פרק זמן מחדש. אם התאריך עבר והלקוח לא ענה, לוחצים ${L('signing.timeline.cancel')} בחלון ${L('signing.timeline.title')}. בזמן שההצעה אצל הלקוח אי אפשר לערוך אותה: כדי לשנות מחיר, הלקוח מחזיר לתיקון, או שמבטלים את הסבב ומכינים הצעה חדשה.`

/**
 * What the evidence does for the business, read with the Electronic
 * Signature Law (docs/competitive/signature-legal-posture.md: describe the
 * evidence and the burden of proof, never a legal tier).
 */
export const LEGAL_PARAGRAPHS = Object.freeze([
  'לפי סעיף 3א לחוק חתימה אלקטרונית, צד לחוזה שהייתה לו עדיפות בעיצוב אופן החתימה האלקטרונית, ומבקש להסתמך על החתימה של הצד השני, צריך להוכיח שהצד השני הוא שחתם. כשהעסק שולח ללקוח את קישור האישור, העסק הוא הצד הזה, והתיעוד שנשמר בתגובה ובתעודה הוא מה שיעמוד לרשותו.',
  'זו חתימה אלקטרונית רגילה, בלי תעודה של גורם מאשר, ולא חתימה אלקטרונית מאושרת. אם הצעה מחייבת תלוי בתוכן שלה ובנסיבות, לא בכלי שבו אושרה. הסעיפים מחוק החוזים שעליהם בנויה תבנית ההצעה, כמו תוקף ההצעה ומה קורה כשהלקוח שותק, מוסברים בעמוד התבנית. המידע כאן כללי ואינו ייעוץ משפטי.',
])

export const LEGAL_SOURCE = Object.freeze({
  publisher: 'נבו',
  title: 'חוק חתימה אלקטרונית, סעיף 3א',
  edition: 'נוסח עדכני נכון ל-30.9.2026',
  url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
})

export const LIMIT_ROWS = Object.freeze([
  {
    limit: 'תוקף כל קישור ללקוח',
    value: `${linkDays} יום כברירת מחדל. בשלב אפשר לקבוע ${number(expiryHoursMin)} עד ${number(expiryHoursMax)} שעות, וכל תזכורת שולחת קישור חדש לאותו פרק זמן`,
  },
  { limit: 'תזכורות אוטומטיות', value: `כל ${reminderAfterHours} שעות, עד ${remindersMax}, באותו ערוץ שבו נשלחה הבקשה` },
  { limit: 'תזכורת ידנית', value: `${L('signing.timeline.remind')}, פעם ב-${manualReminderCooldownMinutes} דקות לכל היותר` },
  { limit: 'שליחה מחדש אחרי בקשת שינוי', value: `עד ${resendsMax} פעמים לכל הצעה` },
  { limit: 'משתתפים בסבב אחד', value: `עד ${participantsPerRound}, בגבול מספר השלבים של המסלול` },
  { limit: 'הזמנות מהחשבון', value: `עד ${invitationsPerHour} בשעה, לסבבים ולשליחה מרוכזת (ממסלול Lite) יחד` },
  { limit: 'קוד חד-פעמי', value: `${otpDigits} ספרות, תקף ${otpMinutes} דקות, עד ${otpAttempts} ניסיונות` },
  { limit: 'שדות בטופס', value: `עד ${FREE_FIELDS_PER_FORM} במסלול Free, ובלי הגבלה במסלולים בתשלום. בתבנית הצעת המחיר ${QUOTE_TEMPLATE_FIELD_COUNT} שדות` },
])

/** Worked rounds. Each is a setup someone can copy in the editor, and all fit Free's three steps. */
export const EXAMPLES = Object.freeze([
  {
    id: 'approve-only',
    title: 'הלקוח מאשר בלחיצה',
    who: 'נותני שירות שהלקוח שלהם צריך רק לאשר מחיר ותנאים, כמו ניקיון קבוע, תיקון קטן או הדרכה.',
    steps: [`${CUSTOMER_STEP_NAME}: ${L('editor.signing.action_approve')}, ${L('editor.signing.mode_from_field')} לפי ${T('email')}`],
    cost: 'לא נספר במכסה בשום מסלול, גם אם שולחים מאות הצעות בחודש.',
  },
  {
    id: 'manager-then-customer',
    title: 'מנהל מאשר, ואז הלקוח חותם',
    who: 'עסק שבו עובד מכין הצעות, ומישהו צריך לאשר מחיר והנחה לפני שההצעה יוצאת ללקוח.',
    steps: [
      `מנהל: ${L('editor.signing.action_approve')}, ${L('editor.signing.mode_fixed')}`,
      `${CUSTOMER_STEP_NAME}: ${L('editor.signing.action_sign')}, ${L('editor.signing.mode_from_field')} לפי ${T('email')}`,
    ],
    cost: 'מסמך חתום אחד לכל הצעה. ההצעה מגיעה ללקוח רק אחרי האישור של המנהל, ואם המנהל מחזיר אותה לתיקון, היא לא יוצאת.',
  },
  {
    id: 'customer-then-copy',
    title: 'הלקוח חותם, הנהלת החשבונות מקבלת עותק',
    who: 'עסק שמוציא חשבונית או מזמין חומרים רק אחרי שההצעה נחתמה.',
    steps: [
      `${CUSTOMER_STEP_NAME}: ${L('editor.signing.action_sign')}, ${L('editor.signing.mode_from_field')} לפי ${T('email')}`,
      `הנהלת חשבונות: ${L('editor.signing.action_cc')}, ${L('editor.signing.mode_fixed')}`,
    ],
    cost: 'מסמך חתום אחד לכל הצעה. שלב העותק לא נספר, והעותק יוצא רק כשהסבב מגיע אליו, אחרי החתימה.',
  },
])

/** The quote family's other templates, each with the job it does next to the quote. */
export const TEMPLATE_LINKS = Object.freeze([
  {
    to: QUOTE_TEMPLATE_PATH,
    label: 'תבנית לטופס הצעת מחיר',
    description: 'העסק ממלא, המע״מ והסה״כ מחושבים, וה-PDF יורד בעמוד התודה. לתבנית הזו מוסיפים את שלב הלקוח שמתואר כאן.',
  },
  {
    to: '/templates/freelance-service-agreement-form-template',
    label: 'הסכם התקשרות למתן שירותים',
    description: 'אחרי שההצעה אושרה ורוצים הסכם מלא. בהסכם הזה הלקוח ממלא בעצמו וחותם בשדה החתימה שבטופס.',
  },
  {
    to: '/templates/construction-change-order-form-template',
    label: 'הוראת שינוי לפרויקט בנייה ושיפוץ',
    description: 'כשהעבודה כבר התחילה והלקוח מבקש שינוי: רשומה נפרדת לכל שינוי, עם העלות, ההשפעה על לוח הזמנים וההחלטה שנרשמה.',
  },
  {
    to: '/templates/product-inquiry-and-quote-request-form-template',
    label: 'בירור מוצר ובקשת הצעת מחיר',
    description: 'הצד השני של התהליך: הלקוח מבקש מכם הצעה, לפני שאתם מכינים אותה.',
  },
])

/**
 * The calculated-fields templates the page lists after its own (the
 * CapabilityTemplates list), without those that compute something other than
 * a price: a quiz score and a cash count. test/unit/quote-acceptance-page.test.ts
 * fails when a new template joins the calculated-fields list, so a person
 * decides whether it belongs here.
 */
export const CALCULATED_TEMPLATES_EXCLUDED = Object.freeze([
  'disc-survey-form-template',
  'cash-register-reconciliation-form-template',
])
export const CALCULATED_TEMPLATES_TITLE = 'תבניות שהסכום כבר מחושב בהן'
export const CALCULATED_TEMPLATES_INTRO = 'בתבניות האלה הסכום מחושב בזמן המילוי, כך שהלקוח מאשר סכום שהטופס חישב ולא סכום שהוקלד ביד. ליד כל תבנית כתובים השדות המחושבים שבה.'

export const NOT_SUPPORTED = Object.freeze([
  'Formy לא גובה תשלום או מקדמה כשהלקוח מאשר. תשלום בתוך טופס לא זמין כרגע בשירות, ואישור ההצעה הוא החלטה, לא עסקת תשלום.',
  `אישור לא מפיק חשבונית או קבלה, ו-Formy לא מפיקה קבלות. ממסלול Basic יש ב-Formy חיבור ל-Morning (חשבונית ירוקה). אחרי חיבור חשבון Morning באישור מייל מ-Morning, מסמך יופק שם כבר כשההצעה נשמרת, לפני שהלקוח מחליט, ולכן מתחילים בסוג המסמך ״${MORNING_QUOTE_TYPE_LABEL}״, שאינו חשבונית מס.`,
  'הלקוח לא בוחר פריטים או כמויות ולא משנה מחיר בקישור. הוא מאשר, חותם, מחזיר לתיקון או דוחה את מה שנשמר.',
  'תאריך התוקף שכתוב בהצעה לא סוגר את הקישור, ואי אפשר לערוך הצעה בזמן שהיא אצל הלקוח.',
  'Formy לא שולחת את הבקשה בוואטסאפ, ואין כפתור שמעתיק את הקישור האישי של הלקוח. הבקשה יוצאת במייל, וממסלול Lite גם ב-SMS למספר שבעליו נתן הרשאה.',
  'מחולל הצעת המחיר לא מעביר לטופס את מה שמילאתם בו, לא שומר את ההצעה ולא אוסף אישור של הלקוח.',
  'תבנית לא יכולה לכלול סבב חתימות. מוסיפים אותו פעם אחת בכל טופס שנוצר מהתבנית.',
  'זו חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאושרת, וקוד חד-פעמי לא מאמת זהות.',
  `אין לוח מעקב מכירות נפרד: רשימת ה${L('forms.show.nav.submissions')} של הטופס היא רשימת ההצעות, עם המצב של כל אחת.`,
])

/**
 * How other quote and signing tools handle the customer's decision, from each
 * vendor's own documentation and price list as read on the verification date.
 */
export const COMPARISON_READ_AT = QUOTE_ACCEPTANCE_VERIFIED_AT
export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    decide: `קישור אישי במייל, וממסלול Lite גם ב-SMS למספר עם הרשאה. הלקוח לוחץ ${L('signing.cta_approve')} או ${L('signing.cta_sign')}, מחזיר לתיקון או דוחה, ולא משנה סכומים.`,
    after: 'אין גבייה. ממסלול Basic יש חיבור ל-Morning שיכול להפיק מסמך כבר בשמירת ההצעה, אחרי חיבור חשבון Morning באישור מייל מ-Morning.',
    plan: `כל המסלולים. אישור לא נספר במכסה. חתימה: ${FREE_SIGNED_PER_MONTH} בחודש ב-Free, ו-${number(TIERS.lite.limits.signed_submissions_limit)} בחודש ב-Lite, ב-${priceText('lite')}.`,
    sources: [],
  },
  {
    tool: 'Morning (חשבונית ירוקה), הצעת מחיר פלוס',
    decide: 'קישור לעמוד ההצעה במייל, או שיתוף שלו בוואטסאפ. הלקוח מאשר ויכול גם לחתום דיגיטלית. עד האישור אפשר לערוך את ההצעה, והקישור מתעדכן.',
    after: 'עם האישור מופק אוטומטית מסמך הצעת מחיר ונשלח ללקוח, ומשם אפשר להפיק חשבונית מס-קבלה או קבלה בלי למלא שוב את הפרטים.',
    plan: 'שירות בתוספת 20 ש״ח לחודש, לפני מע״מ, ממסלול Basic של Morning (29 ש״ח לחודש בתשלום שנתי, לפני מע״מ).',
    sources: [
      { label: 'Morning: יצירת הצעת מחיר פלוס', url: 'https://www.greeninvoice.co.il/help-center/proposals-plus/' },
      { label: 'Morning: מחירון', url: 'https://www.greeninvoice.co.il/pricing/' },
    ],
  },
  {
    tool: 'PandaDoc',
    decide: 'מסמך עם בלוק הצעת מחיר שהלקוח חותם עליו. ב-Business ומעלה אפשר לתת ללקוח לבחור פריטים אופציונליים ולשנות כמויות.',
    after: 'שלב Collect payment גובה תשלום כחלק מהמסמך: Stripe במסלול Starter, שנפתח בהדרגה, וספקי תשלום נוספים ב-Business ומעלה.',
    plan: 'Free eSign: 5 מסמכים בחודש, עד 2 נמענים במסמך. בניית הצעות מלאה ב-Business, ‏$49 למשתמש לחודש בתשלום שנתי.',
    sources: [
      { label: 'PandaDoc: בלוק הצעת המחיר', url: 'https://support.pandadoc.com/en/articles/9714713-add-and-set-up-quote-builder' },
      { label: 'PandaDoc: בחירות של הלקוח בהצעה', url: 'https://support.pandadoc.com/en/articles/9714719-quote-builder-block-enabling-recipient-options' },
      { label: 'PandaDoc: גביית תשלום', url: 'https://support.pandadoc.com/en/articles/9714741-collecting-payments-with-pandadoc-new-experience' },
      { label: 'PandaDoc: השוואת מסלולים', url: 'https://support.pandadoc.com/en/articles/9715033-compare-subscription-plan-features' },
    ],
  },
  {
    tool: 'Proposify',
    decide: 'חתימה אלקטרונית בכל המסלולים. ב-Interactive quoting הלקוח בוחר תוספות אופציונליות או כמות.',
    after: 'לפי עמוד המחירים, חיבור לכלי CRM, חשבוניות ותשלום.',
    plan: 'מ-$420 למשתמש לשנה (מסלול Build), עם מכסת שליחות חודשית.',
    sources: [
      { label: 'Proposify: מחירים ויכולות', url: 'https://www.proposify.com/pricing' },
    ],
  },
  {
    tool: 'Jotform Sign',
    decide: 'מסמך PDF או תבנית עם תפקידי חותמים, שנשלח במייל או בקישור, עם תזכורות מתיבת Sign Inbox. אפשר לשלב מסמכים בתהליכי אישור.',
    after: 'עמוד המוצר שנקרא לא מתאר גבייה או הפקת חשבונית אחרי החתימה.',
    plan: 'Starter חינם: 10 מסמכים חתומים בחודש. Bronze: ‏100, ב-$39 לחודש או $408 לשנה.',
    sources: [
      { label: 'Jotform Sign: מוצר ומסלולים', url: 'https://www.jotform.com/products/sign/' },
    ],
  },
])

export const COMPARISON_NOTE = 'המידע על כלים אחרים מבוסס על התיעוד והמחירונים שלהם כפי שנקראו ב-16 באוקטובר 2026, לא על בדיקה שלנו בכל מסלול. מוצרים ומחירים משתנים, אז בדקו את המצב העדכני לפני שמחליטים. אם העסק כבר מפיק חשבוניות ב-Morning והאישור צריך להמשיך ישר לחשבונית, הצעת מחיר פלוס של Morning בנויה בדיוק לזה. כשצריך שהלקוח יבחר חבילות או כמויות בתוך ההצעה, PandaDoc ו-Proposify מתעדים את זה, ו-PandaDoc מתעד גם גבייה באותו מסמך. Formy מתאימה כשההצעה היא טופס בעברית עם חישוב מע״מ, כשצריך שלבים לפני הלקוח או אחריו, או כשמספיק אישור בלי חתימה, שלא נספר במכסה.'

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'איך הלקוח מאשר או חותם על הצעת מחיר דיגיטלית?',
    answer: `הלקוח מקבל מייל עם קישור אישי, פותח אותו בטלפון או במחשב, ורואה את פרטי ההצעה כפי שנשמרו. בשלב אישור הוא לוחץ ${L('signing.cta_approve')}. בשלב חתימה הוא מצייר חתימה או מקליד את שמו, מסמן הסכמה ולוחץ ${L('signing.cta_sign')}. הוא לא צריך חשבון ולא אפליקציה.`,
  },
  {
    question: 'מה ההבדל בין אישור לחתימה של הלקוח?',
    answer: `באישור הלקוח לוחץ ${L('signing.cta_approve')}. בחתימה הוא גם חותם בקישור ומסמן שהוא מסכים לחתום באופן אלקטרוני. בשניהם נשמרים המייל שלו, מועד ההחלטה וכתובת ה-IP. אישור לא נספר במכסת המסמכים החתומים בשום מסלול; חתימה נספרת פעם אחת לכל הצעה, גם כשחותמים עליה כמה אנשים.`,
  },
  {
    question: 'יש אפשרות חינמית?',
    answer: `כן. במסלול Free אפשר לשלוח הצעות לאישור בלי שהן ייספרו במכסה, כי שלב ${L('editor.signing.action_approve')} לא נספר בשום מסלול, ולקבל עד ${FREE_SIGNED_PER_MONTH} הצעות חתומות בחודש. למסמך PDF חד-פעמי בלי חשבון יש את מחולל הצעת המחיר, אבל הוא לא אוסף אישור של הלקוח.`,
  },
  {
    question: 'האם הצעת מחיר חתומה מחייבת?',
    answer: 'זה תלוי בתוכן ההצעה ובנסיבות, לא בכלי. הצעה מפורטת שמראה כוונה להתקשר, והלקוח קיבל אותה בזמן, יוצרת בדרך כלל חוזה, וחתימה היא דרך אחת להראות שהלקוח הסכים. Formy שומרת את ההחלטה עם המועד, המייל וכתובת ה-IP. זו חתימה אלקטרונית רגילה, לא חתימה אלקטרונית מאושרת. המידע כללי ואינו ייעוץ משפטי.',
  },
  {
    question: 'אפשר שהמע״מ יחושב אוטומטית?',
    answer: `כן. תבנית הצעת המחיר מחשבת את ${T('vat')} ואת ${T('total')} לפי שיעור של 18%, ומבחינה בין ${T('privateClient')} לבין ${T('businessClient')}. לעוסק פטור יש ${T('exempt')}. השרת מחשב את הסכומים שוב כשההצעה נשמרת.`,
  },
  {
    question: 'הלקוח יכול לשנות סכומים או לבחור פריטים?',
    answer: `לא. בקישור הלקוח רואה את ההצעה לקריאה בלבד. אם הוא רוצה שינוי, הוא בוחר ${L('signing.cta_changes')} וכותב מה לשנות, ואתם מתקנים ושולחים לו גרסה חדשה.`,
  },
  {
    question: 'מה קורה אם הלקוח לא עונה?',
    answer: `בלי תשובה ההצעה נשארת פתוחה ולא נרשם אישור. הלקוח מקבל תזכורת אוטומטית כל ${reminderAfterHours} שעות, עד ${remindersMax} פעמים, ובחלון ${L('signing.timeline.title')} אפשר לשלוח עוד תזכורת. תאריך התוקף שכתוב בהצעה לא סוגר את הקישור, ולכן כשהוא עובר לוחצים ${L('signing.timeline.cancel')}.`,
  },
  {
    question: 'אפשר לשנות הצעה אחרי ששלחתי אותה?',
    answer: `לא בזמן שהיא אצל הלקוח: העריכה חסומה עד שהסבב נגמר. אם הלקוח בחר ${L('signing.cta_changes')}, מתקנים בתגובה ולוחצים ${L('signing.timeline.resume')}, עד ${resendsMax} פעמים לכל הצעה. אם המחיר השתנה בלי שהלקוח ביקש, מבטלים את הסבב ומכינים הצעה חדשה.`,
  },
  {
    question: 'איך שולחים הצעת מחיר מהנייד?',
    answer: `טופס ההכנה עובד בדפדפן של הטלפון. בלשונית ${L('forms.show.nav.share')}, תחת ${L('forms.share.home_screen.title')}, אפשר לשמור אותו כאייקון במסך הבית. ממלאים, לוחצים ${T('submit')}, והמייל יוצא ללקוח. גם הלקוח מאשר או חותם מהטלפון.`,
  },
  {
    question: 'מה קורה עם ההצעה ללקוח הבא?',
    answer: `כל הצעה היא תגובה נפרדת, עם לקוח, סכומים, קישור ו-PDF משלה. ${T('refill')} פותח את הטופס בלי פרטי ההצעה הקודמת, והחלטה של לקוח אחד לא עוברת להצעה של לקוח אחר.`,
  },
  {
    question: 'האם הצעת מחיר שאושרה היא חשבונית?',
    answer: 'לא. הצעת מחיר היא מסמך שלפני העסקה, ו-Formy לא מפיקה חשבונית או קבלה כשהלקוח מאשר. ממסלול Basic יש ב-Formy חיבור ל-Morning (חשבונית ירוקה) שיפיק מסמך כבר בשמירת ההצעה, אחרי חיבור חשבון Morning באישור מייל מ-Morning. משם ממשיכים למסמך החשבונאי המתאים.',
  },
  {
    question: 'אפשר לגבות מקדמה כשהלקוח מאשר?',
    answer: 'לא. Formy לא גובה תשלום עם האישור, ותשלום בתוך טופס לא זמין כרגע בשירות. את המקדמה גובים בנפרד, ואת תנאי התשלום כותבים בהצעה.',
  },
  {
    question: 'אפשר לשלוח את הבקשה ללקוח בוואטסאפ?',
    answer: 'Formy לא שולחת בוואטסאפ, ואין כפתור שמעתיק את הקישור האישי של הלקוח. הבקשה יוצאת במייל, וממסלול Lite אפשר להוסיף SMS למספר שבעליו נתן הרשאה מתועדת. המייל נשלח בכל מקרה.',
  },
  {
    question: 'הלקוח מקבל עותק של ההצעה החתומה?',
    answer: `כן. כשהסבב מסתיים, הלקוח מקבל מייל ${M('subjectCompleted')} עם ה-PDF החתום של ההצעה מצורף, ואתם מקבלים אותו גם. אם הקובץ גדול מדי לצירוף, המייל כולל קישור להורדה במקומו. אפשר לכבות את השליחה בהגדרות הסבב, תחת ${L('editor.signing.round_end_title')}. ממסלול Lite אפשר לשלוח לו גם עותק אוטומטי במייל, אבל העותק הזה יוצא כבר בשמירת ההצעה, לפני ההחלטה.`,
  },
  {
    question: 'הקוד החד-פעמי מאמת את זהות הלקוח?',
    answer: 'לא. הקוד מראה שמי שפתח את הקישור שולט בתיבת המייל, או בטלפון כשהשלב נשלח ב-SMS (ממסלול Lite). הוא לא מוכיח מי האדם, ולא שהוא מוסמך לחתום בשם חברה. הקוד כבוי מראש, ומפעילים אותו בהגדרות השלב.',
  },
  {
    question: 'אפשר להשתמש במחולל הצעת המחיר החינמי כדי שהלקוח יאשר?',
    answer: 'לא. המחולל מפיק PDF בדפדפן, בלי חשבון, אבל לא שומר את ההצעה ולא אוסף אישור, ומה שמילאתם בו לא עובר לטופס. לאישור של לקוח מתחילים מתבנית הצעת המחיר.',
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה' },
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטופס' },
  { to: '/features/approval-workflow', label: 'תהליך אישור מסמכים' },
  { to: '/features/calculated-fields', label: 'שדה מחושב: סכום ומע״מ' },
  { to: '/guides/quote-to-invoice', label: 'מדריך תהליך: מההצעה החתומה לחשבונית מס' },
  { to: '/features/morning-integration', label: 'חיבור טופס למורנינג (חשבונית ירוקה)' },
  { to: '/compare/pandadoc', label: 'Formy מול PandaDoc: הצעות מחיר וחתימה' },
  { to: '/features/pdf-export', label: 'PDF לכל תגובה' },
  { to: QUOTE_GENERATOR_PATH, label: 'מחולל הצעת מחיר חינם' },
  { to: QUOTE_TEMPLATE_PATH, label: 'תבנית הצעת מחיר' },
  { to: '/solutions/field-service-forms', label: 'טפסים לבעלי מקצוע' },
  { to: '/solutions/agency-forms', label: 'טפסים לסוכנויות ופרילנסרים' },
  { to: '/blog/approved-vs-regular-digital-signature', label: 'חתימה מאושרת או רגילה' },
  { to: '/pricing', label: 'מחירים ומה כלול בכל מסלול' },
  { to: '/features', label: 'כל היכולות של Formy' },
])
