/**
 * @fileoverview /features/form-access-controls: who can fill a form and until
 * when. A form password, closing at a date and time, a maximum number of
 * responses, closing by hand, what a respondent sees in each state, and the
 * form assistant doing the same on the owner's confirmation.
 *
 * Capability manifest ids `form-password`, `close-form`, `publish-form`,
 * `ai-form-lifecycle`, `responses-view`, `signed-documents-meter`,
 * `editable-submissions`, `repeatable-group` and `duplicate-form`
 * (client/data/capabilities.js and capability-knowledge/); /features directory
 * rows `update-existing-record`, `bulk-send`, `unlimited-responses` and
 * `ai-form-generation` (data/seo/capability-directory.js); `payment-field`
 * (data/seo/page-provenance.js CODE_CAPABILITIES), because the page says that
 * a counted place is not a paid one.
 *
 * Plan gates (api/config/plans.php, the live plan matrix on 2026-10-16): the
 * password, the closing date, the response limit and closing by hand have
 * none (FormDefinitionValidator takes `password`, `closes_at` and
 * `max_submissions_count` with no plan check, and FormCleaner strips none of
 * them). Updating an existing response instead of adding one
 * (`database_fields_update`) and bulk send (`bulk_send`) are Lite and above,
 * and bulk send is withheld from the trial. The protected-questionnaire preset
 * (`protected_questionnaire`), which adds no password, is Basic and above.
 *
 * Every number, plan, limit and interface label the page states lives in this
 * file, and test/unit/form-access-controls-page.test.ts pins each one to what
 * makes it true: the states to the policy, middleware and resource that
 * decide them, the limits to the code that enforces them, every quoted label
 * to client/i18n/lang/he.json or the component that renders it.
 *
 * Brief and claims ledger: docs/seo/briefs/features/form-access-controls.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const FORM_ACCESS_CONTROLS_PATH = '/features/form-access-controls'

/**
 * The capabilities whose state the page's claims depend on (page provenance),
 * including the one it says is off (in-form payments).
 */
export const FORM_ACCESS_CONTROLS_CAPABILITIES = Object.freeze([
  'form-password',
  'close-form',
  'publish-form',
  'ai-form-lifecycle',
  'ai-form-generation',
  'responses-view',
  'update-existing-record',
  'bulk-send',
  'editable-submissions',
  'repeatable-group',
  'duplicate-form',
  'signed-documents-meter',
  'unlimited-responses',
  'templates',
  'payment-field',
])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const FORM_ACCESS_CONTROLS_PUBLISHED_AT = '2026-10-17'
export const FORM_ACCESS_CONTROLS_VERIFIED_AT = '2026-10-16'
export const FORM_ACCESS_CONTROLS_VERIFIED_LABEL = '16 באוקטובר 2026'
export const FORM_ACCESS_CONTROLS_MODIFIED_AT = FORM_ACCESS_CONTROLS_VERIFIED_AT > FORM_ACCESS_CONTROLS_PUBLISHED_AT ? FORM_ACCESS_CONTROLS_VERIFIED_AT : FORM_ACCESS_CONTROLS_PUBLISHED_AT

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = 'ccbb0d428'

/** Plan features the page names, as api/config/plans.php keys them. */
export const PLAN_FEATURES = Object.freeze({
  updateExisting: 'database_fields_update',
  bulkSend: 'bulk_send',
  protectedPreset: 'protected_questionnaire',
  editableSubmissions: 'editable_submissions',
  repeatableGroups: 'repeatable_groups',
})

/** The limits the page states, each pinned by the test to the code that enforces it. */
export const LIMITS = Object.freeze({
  passwordRememberedHours: 7, // pages/forms/[slug]/index.vue: getCurrentFormPasswordCookieOptions(60 * 60 * 7)
  aiPasswordMaxChars: 100, // FormChatLifecycle::MAX_PASSWORD
  aiClosedTextMaxChars: 1000, // FormChatLifecycle::MAX_CLOSED_TEXT
  aiDateOnlyClosesAt: '23:59', // FormChatLifecycle::parseLocal: a date alone closes at 23:59
  minimumLimit: 1, // FormDefinitionValidator: 'max_submissions_count' => 'integer|nullable|min:1'
  trialDays: 14, // config/formy.php plan_trial.days
})

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.security': 'אבטחה וגישה',
  'editor.settings_modal.general': 'כללי',
  'editor.settings_modal.privacy': 'פרטיות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.form_settings.security.access_section': 'גישה לטופס',
  'editor.form_settings.security.availability_section': 'זמינות ומכסות',
  'editor.form_settings.security.form_password': 'סיסמת טופס',
  'editor.form_settings.security.form_password_help': 'השאירו ריק כדי להסיר את ההגנה בסיסמה.',
  'editor.form_settings.security.status_protected': 'מוגן בסיסמה',
  'editor.form_settings.security.closing_date': 'תאריך סגירה',
  'editor.form_settings.security.closed_form_text': 'טקסט טופס סגור',
  'editor.form_settings.security.max_submissions': 'מגבלת מספר תגובות',
  'editor.form_settings.security.max_submissions_help': 'השאירו ריק ללא מגבלה פנימית בטופס. מכסות המסלול עדיין חלות.',
  'editor.form_settings.security.max_reached_text': 'טקסט בהגעה למגבלה',
  'editor.form_settings.information.visibility_section': 'מצב פרסום',
  'editor.form_settings.information.visibility': 'מצב הטופס',
  'editor.form_settings.information.published': 'פורסם',
  'editor.form_settings.information.draft_label': 'טיוטה - לא פתוח לציבור',
  'editor.form_settings.information.closed_label': 'סגור - לא יתקבלו תגובות חדשות',
  'editor.form_settings.privacy.preset_protected_title': 'שאלון מוגן',
  'editor.form_settings.submission.re_fillable': 'טופס לשליחה חוזרת',
  'editor.form_settings.submission.destination_section': 'יעד התגובה',
  'editor.form_settings.submission.action_update': 'עדכון רשומה קיימת',
  'editor.form_settings.submission.properties_to_check': 'שדות לבדיקה בעדכון',
  'editor.form_settings.submission.editable_submissions': 'תגובות ניתנות לעריכה',
  'editor.save.publish_form': 'פרסום טופס',
  'forms.password_label': 'סיסמה',
  'forms.password_protected': 'הטופס הזה מוגן בסיסמה.',
  'forms.invalid_password': 'סיסמה שגויה.',
  'forms.submit': 'שליחה',
  'forms.closed_default': 'הטופס הזה נסגר ואינו מקבל יותר תגובות.',
  'plan_limits.public_form_unavailable': 'הטופס לא זמין כרגע. נסו שוב מאוחר יותר או פנו לבעלי הטופס.',
  'editor.ai_chat.button': 'עוזר AI',
  'editor.ai_chat.requests.lifecycle_title': 'שינוי במצב הטופס — צריך את האישור שלך',
  'editor.ai_chat.requests.closes_at': 'הטופס ייסגר לתגובות חדשות ב-{date} (שעון ישראל)',
  'editor.ai_chat.requests.password_set': 'סיסמה לטופס:',
  'editor.ai_chat.requests.confirm_lifecycle': 'כן, החילו',
  'editor.ai_chat.confirm.decline': 'לא, השאירו כמו שזה',
  'editor.ai_chat.requests.reasons.lifecycle_unvouched_password': 'לא הגדרתי סיסמה שלא נכתבה כאן במפורש. כתבו בהודעה את הסיסמה המדויקת שתרצו.',
  'bulk_send.title': 'שליחה מרוכזת',
  'bulk_send.mode.fill': 'שליחה למילוי',
  'bulk_send.detail.status.completed': 'ענה',
  'forms.submissions.actions.delete': 'מחיקה',
  'dashboard.form_card.menu.duplicate': 'שכפול טופס',
  'workspaces.invite_user.roles.readonly': 'קריאה בלבד',
})

/**
 * Labels written into a component rather than the locale file. The test
 * checks that each file still renders the label.
 */
export const COMPONENT_LABELS = Object.freeze({
  'הטופס הזה עוד לא פתוח למילוי': 'client/components/pages/DraftFormNotice.vue',
  'מוגבל בזמן': 'client/components/open/forms/components/FormStatusBadges.vue',
  'מוגבל במספר תגובות': 'client/components/open/forms/components/FormStatusBadges.vue',
  'הושגה המגבלה': 'client/components/open/forms/components/FormStatusBadges.vue',
  'סגור': 'client/components/open/forms/components/FormStatusBadges.vue',
})

/**
 * The messages a form built in the editor starts with
 * (client/composables/forms/initForm.js); the test reads them from there.
 */
export const DEFAULT_MESSAGES = Object.freeze({
  closed: 'הטופס הזה נסגר על ידי בעלי הטופס ואינו מקבל יותר תגובות.',
  limitReached: 'הטופס הזה הגיע למספר התגובות המרבי ולכן נסגר.',
})

/**
 * What a respondent reads when their send is refused because the form closed
 * or filled while they were answering: FormPolicy::answer refuses, and the
 * API's exception handler words the framework's refusal as
 * messages.auth.forbidden (api/resources/lang/he/messages.php).
 */
export const REFUSED_SEND_MESSAGE = 'אין לך הרשאה לבצע פעולה זו.'

/** The request the page shows the assistant, and the line its card then shows. */
export const AI_EXAMPLE = Object.freeze({
  prompt: 'שההרשמה תיסגר ב-1 בדצמבר בשעה 18:00',
  closesAtLocal: '2026-12-01 18:00',
})
export const AI_EXAMPLE_CARD_LINE = UI_LABELS['editor.ai_chat.requests.closes_at'].replace('{date}', AI_EXAMPLE.closesAtLocal)

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

const C = (label) => {
  if (!COMPONENT_LABELS[label]) throw new Error(`Unknown component label ${label}`)
  return `״${label}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const tiers = FALLBACK_PLAN_MATRIX.tier_order
const feature = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].features[key] === true
const lowestTierWith = (key) => tiers.find((tier) => feature(tier, key))

/** The lowest plan with each related capability (Lite, Lite, Basic today). */
export const UPDATE_EXISTING_TIER = lowestTierWith(PLAN_FEATURES.updateExisting)
export const BULK_SEND_TIER = lowestTierWith(PLAN_FEATURES.bulkSend)
export const PROTECTED_PRESET_TIER = lowestTierWith(PLAN_FEATURES.protectedPreset)
export const EDITABLE_SUBMISSIONS_TIER = lowestTierWith(PLAN_FEATURES.editableSubmissions)
export const REPEATABLE_GROUPS_TIER = lowestTierWith(PLAN_FEATURES.repeatableGroups)
const updatePlan = TIER_NAMES[UPDATE_EXISTING_TIER]
const bulkPlan = TIER_NAMES[BULK_SEND_TIER]
const presetPlan = TIER_NAMES[PROTECTED_PRESET_TIER]
const editablePlan = TIER_NAMES[EDITABLE_SUBMISSIONS_TIER]
const groupsPlan = TIER_NAMES[REPEATABLE_GROUPS_TIER]
const freeSignedDocuments = FALLBACK_PLAN_MATRIX.tiers.free.limits.signed_submissions_limit
const freeAiRequests = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month

const aiQuotaText = (tier) => {
  const quota = FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_generations_per_month
  return quota === null || quota === undefined ? 'ללא מכסה חודשית' : number(quota)
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: TIER_NAMES[tier],
  controls: 'כלול',
  updateExisting: feature(tier, PLAN_FEATURES.updateExisting) ? 'כלול' : 'לא כלול',
  bulkSend: feature(tier, PLAN_FEATURES.bulkSend) ? 'כלול' : 'לא כלול',
  protectedPreset: feature(tier, PLAN_FEATURES.protectedPreset) ? 'כלול' : 'לא כלול',
  ai: aiQuotaText(tier),
})))

export const PAGE = Object.freeze({
  title: 'טופס עם סיסמה, סגירה בתאריך ומגבלת נרשמים',
  description: 'ב-Formy נועלים טופס בסיסמה, קובעים תאריך ושעה שבהם הוא נסגר ומספר תגובות מרבי, וכותבים הודעה למי שמגיע אחרי הסגירה. בכל המסלולים, כולל Free.',
  eyebrow: 'יכולות Formy · ניהול טפסים',
  heading: 'טופס עם סיסמה, תאריך סגירה ומגבלת נרשמים: מי ממלא, ועד מתי',
  breadcrumb: 'סיסמה, סגירה ומגבלת תגובות',
  answer: `בטופס של Formy שלוש הגדרות קובעות מי יכול למלא אותו ועד מתי: ${L('editor.form_settings.security.form_password')}, סיסמה אחת משותפת שבלעדיה לא רואים את השאלות; ${L('editor.form_settings.security.closing_date')}, תאריך ושעה שמהם הטופס לא מקבל תגובות חדשות; ו${L('editor.form_settings.security.max_submissions')}, שסוגרת את הטופס כשמספר התגובות שהושלמו מגיע למספר שקבעתם. שלושתן בהגדרות הטופס, בלשונית ${L('editor.settings_modal.security')}, ולמי שמגיע אחרי הסגירה מוצגת הודעה שאתם כותבים.`,
  statement: `נכון ל-${FORM_ACCESS_CONTROLS_VERIFIED_LABEL}, Formy (פורמי) כוללת סיסמה לטופס, סגירה בתאריך ובשעה, מגבלת מספר תגובות וסגירה ידנית בכל המסלולים, כולל Free. תגובות בלי חתימה לא מוגבלות בכמות באף מסלול, ומסמכים חתומים נספרים במכסה של המסלול (${freeSignedDocuments} בחודש ב-Free). אין ב-Formy פתיחה מתוזמנת של טופס, ואין הגדרה שמגבילה כל אדם לתגובה אחת.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה מגדירים', detail: `בעורך: ${L('editor.settings_button')}, לשונית ${L('editor.settings_modal.security')}. לסגירה מיידית: לשונית ${L('editor.settings_modal.general')}, ${L('editor.form_settings.information.visibility')}` },
  { term: 'סיסמה', detail: 'מילה אחת משותפת לכל מי שמקבל את הקישור. בלעדיה לא רואים את השאלות, והיא לא מזהה מי ממלא' },
  { term: 'תאריך סגירה', detail: 'תאריך ושעה. Formy בודקת אותם כשהטופס נפתח ושוב ברגע השליחה' },
  { term: 'מגבלת תגובות', detail: 'סופרת תגובות שהושלמו, כולל תגובות בדיקה. מחיקת תגובה מפנה מקום' },
  { term: 'הודעה למי שמגיע מאוחר', detail: `${L('editor.form_settings.security.closed_form_text')} ו${L('editor.form_settings.security.max_reached_text')}, עם קישור אם צריך` },
  { term: 'מעוזר ה-AI', detail: 'פרסום, סגירה, תאריך סגירה וסיסמה, רק אחרי שאישרתם בכרטיס' },
  { term: 'מסלול', detail: 'סיסמה, תאריך סגירה, מגבלת תגובות וסגירה ידנית כלולים בכל המסלולים, כולל Free' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'שלוש ההגדרות' },
  { id: 'howto', label: 'איך מגדירים' },
  { id: 'states', label: 'מה הממלא רואה' },
  { id: 'password', label: 'סיסמה' },
  { id: 'deadline', label: 'סגירה בתאריך' },
  { id: 'limit', label: 'מגבלת נרשמים' },
  { id: 'once', label: 'תגובה אחת לאדם' },
  { id: 'ai', label: 'מעוזר ה-AI' },
  { id: 'uses', label: 'דוגמאות' },
  { id: 'templates', label: 'תבניות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_INTRO = 'כל הגדרה עונה על שאלה אחרת: מי יכול לפתוח את הטופס, עד מתי אפשר לשלוח, וכמה תגובות הוא יקבל. אפשר להפעיל אחת, שתיים או את שלושתן יחד, והטופס נסגר במה שקורה קודם: המועד או המגבלה.'

/** The table under "what": one row per control. */
export const CONTROL_ROWS = Object.freeze([
  {
    setting: L('editor.form_settings.security.form_password'),
    does: 'עד שמקלידים את הסיסמה, Formy לא שולחת לדפדפן אף שאלה של הטופס. תגובה בלי הסיסמה הנכונה נדחית בשרת.',
    fits: 'טופס פנימי לעובדים, לחברי ועד, להורים בכיתה או ללקוחות קבועים',
    not: 'לא מזהה מי ממלא, לא מגבילה כמה פעמים, ולא מסתירה את שם הטופס',
  },
  {
    setting: L('editor.form_settings.security.closing_date'),
    does: `מהתאריך והשעה שבחרתם, במקום השאלות מוצגת ההודעה מ${L('editor.form_settings.security.closed_form_text')}, ושליחה נדחית.`,
    fits: 'מועד אחרון להרשמה, להגשת מועמדות, למשוב או להצבעה',
    not: 'לא מציג לממלאים מתי הטופס ייסגר ולא שולח תזכורת',
  },
  {
    setting: L('editor.form_settings.security.max_submissions'),
    does: `כשמספר התגובות שהושלמו מגיע למספר שקבעתם, מוצגת ההודעה מ${L('editor.form_settings.security.max_reached_text')}, והטופס לא מקבל תגובות נוספות.`,
    fits: 'סדנה, הרצאה או אירוע עם מספר מקומות, ו״הראשונים שנרשמים״',
    not: 'לא שומרת מקום, לא סופרת אורחים בתוך תגובה, ולא קשורה לתשלום',
  },
  {
    setting: `${L('editor.form_settings.information.visibility')}: ${L('editor.form_settings.information.closed_label')}`,
    does: `סוגרת את הטופס עכשיו, עד שמחזירים את ${L('editor.form_settings.information.visibility')} ל${L('editor.form_settings.information.published')}.`,
    fits: 'עצירה מיידית, למשל כשהמקומות נגמרו מחוץ לטופס',
    not: 'לא מוחקת תגובות ולא משנה את הקישור',
  },
])

export const SETUP_STEPS = Object.freeze([
  {
    name: `פותחים את ${L('editor.settings_button')} של הטופס`,
    text: `בעורך של הטופס לוחצים ${L('editor.settings_button')} ועוברים ללשונית ${L('editor.settings_modal.security')}. יש בה שני חלקים: ${L('editor.form_settings.security.access_section')} לסיסמה, ו${L('editor.form_settings.security.availability_section')} לתאריך הסגירה ולמגבלת התגובות.`,
  },
  {
    name: 'קובעים סיסמה',
    text: `ב${L('editor.form_settings.security.access_section')} כותבים את הסיסמה בשדה ${L('editor.form_settings.security.form_password')}, וליד כותרת החלק מופיע ${L('editor.form_settings.security.status_protected')}. כדי להסיר את הסיסמה מוחקים אותה, כמו שכתוב מתחת לשדה: ${L('editor.form_settings.security.form_password_help')}`,
  },
  {
    name: 'קובעים תאריך ושעת סגירה',
    text: `ב${L('editor.form_settings.security.availability_section')} בוחרים ב${L('editor.form_settings.security.closing_date')} תאריך ושעה. מיד מתחת נפתח השדה ${L('editor.form_settings.security.closed_form_text')}, ובו כותבים את ההודעה למי שמגיע אחרי הסגירה.`,
  },
  {
    name: 'קובעים מספר תגובות מרבי',
    text: `באותו חלק כותבים מספר ב${L('editor.form_settings.security.max_submissions')}. מתחת נפתח השדה ${L('editor.form_settings.security.max_reached_text')}, להודעה שתוצג כשהטופס מתמלא. שדה ריק פירושו שאין מגבלה.`,
  },
  {
    name: 'בודקים כמו ממלא',
    text: `העורך שומר את השינויים בעצמו, וההגדרות חלות מהשמירה. ברשימת הטפסים מופיע ליד הטופס ${C('מוגבל בזמן')} או ${C('מוגבל במספר תגובות')}. כשאתם מחוברים לחשבון הטופס נפתח לכם בלי סיסמה, ולכן בודקים את הקישור בחלון גלישה בסתר.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  `לסגור עכשיו, בלי תאריך: בלשונית ${L('editor.settings_modal.general')}, בחלק ${L('editor.form_settings.information.visibility_section')}, בוחרים ב${L('editor.form_settings.information.visibility')} את ${L('editor.form_settings.information.closed_label')}. גם שם נפתח השדה ${L('editor.form_settings.security.closed_form_text')}.`,
  `לפתוח מחדש: מוחקים את ${L('editor.form_settings.security.closing_date')} או מזיזים אותו קדימה, מעלים את ${L('editor.form_settings.security.max_submissions')} או מוחקים אותה, ומחזירים את ${L('editor.form_settings.information.visibility')} ל${L('editor.form_settings.information.published')}. הקישור נשאר אותו קישור.`,
  'תאריך שכבר עבר סוגר את הטופס מיד, וכך גם מגבלה ששווה למספר התגובות שכבר יש בטופס או קטנה ממנו.',
])

export const STATES_INTRO = `Formy בודקת את מצב הטופס כשהוא נטען ושוב כשנשלחת תגובה. ההודעות של טופס סגור ושל טופס מלא הן מה שאתם כותבים. בטופס שנבנה בעורך הן מגיעות עם נוסח מוכן, ואפשר לשנות אותו.`

/**
 * What a respondent sees in each state, from FormPolicy::answer,
 * PublicFormController::show, FormResource and OpenCompleteForm.vue.
 */
export const STATE_ROWS = Object.freeze([
  {
    state: `טיוטה: ${L('editor.form_settings.information.draft_label')}`,
    sees: `העמוד ${C('הטופס הזה עוד לא פתוח למילוי')}`,
    send: 'לא',
    exit: `מפרסמים, בכפתור ${L('editor.save.publish_form')} בעורך`,
  },
  {
    state: 'מוגן בסיסמה',
    sees: `שדה ${L('forms.password_label')} עם ההסבר ${L('forms.password_protected')} וכפתור ${L('forms.submit')}, בלי השאלות. סיסמה לא נכונה: ${L('forms.invalid_password')}`,
    send: 'רק אחרי סיסמה נכונה',
    exit: `מקלידים את הסיסמה. הדפדפן זוכר אותה ${LIMITS.passwordRememberedHours} שעות`,
  },
  {
    state: `סגור: ${L('editor.form_settings.information.closed_label')}, או אחרי ${L('editor.form_settings.security.closing_date')}`,
    sees: `ההודעה מ${L('editor.form_settings.security.closed_form_text')}. בטופס חדש היא ״${DEFAULT_MESSAGES.closed}״, וכשהשדה ריק מוצג ${L('forms.closed_default')}`,
    send: 'לא',
    exit: `מחזירים ל${L('editor.form_settings.information.published')}, או מזיזים את התאריך`,
  },
  {
    state: 'הגיע למגבלת התגובות',
    sees: `ההודעה מ${L('editor.form_settings.security.max_reached_text')}. בטופס חדש היא ״${DEFAULT_MESSAGES.limitReached}״`,
    send: 'לא',
    exit: 'מעלים או מוחקים את המגבלה, או מוחקים תגובות',
  },
  {
    state: 'טופס שכל תגובה בו נחתמת, כשמכסת המסמכים החתומים נגמרה',
    sees: L('plan_limits.public_form_unavailable'),
    send: 'לא',
    exit: 'כשהמכסה מתחדשת, או במסלול עם מכסה גדולה יותר',
  },
  {
    state: 'באמצע מילוי, כשהטופס נסגר או התמלא',
    sees: `הטופס עצמו, עד השליחה. השליחה נדחית בהודעה כללית ולא בהודעת הסגירה: ״${REFUSED_SEND_MESSAGE}״`,
    send: 'לא',
    exit: 'אי אפשר לשלוח עד שתפתחו את הטופס מחדש. לכן כדאי לקבוע את שעת הסגירה כמה דקות אחרי המועד שפרסמתם',
  },
])

export const STATE_NOTES = Object.freeze([
  'כשהטופס גם סגור וגם מלא, מוצגת הודעת הסגירה.',
  'מי ששולח את התגובה האחרונה שנכנסת במגבלה רואה את עמוד התודה. מי שמגיע אחריו רואה את ההודעה.',
  `אחרי שהטופס נסגר או התמלא, ממלאים לא יכולים לערוך תגובה ששלחו, גם בקישור העריכה של ${L('editor.form_settings.submission.editable_submissions')} (מ-${editablePlan}). אתם, בעלי הטופס, ממשיכים לראות, לייצא ולערוך את התגובות בטבלת התגובות.`,
  'ההודעות הן טקסט מעוצב: אפשר להדגיש, לכתוב כמה פסקאות ולהוסיף קישור, למשל לטופס רשימת המתנה או לדף יצירת קשר.',
])

export const PASSWORD_FACTS = Object.freeze([
  'עד שמקלידים את הסיסמה, Formy לא שולחת לדפדפן אף שאלה של הטופס. הדפדפן מקבל את שם הטופס, התיאור, הלוגו, תמונת הכותרת והעיצוב, והשרת דוחה בלי הסיסמה הנכונה גם תגובה, גם העלאת קובץ וגם בקשה לקוד אימות.',
  `אחרי סיסמה נכונה, הדפדפן זוכר אותה ${LIMITS.passwordRememberedHours} שעות, ואפשר לרענן או לחזור לטופס בלי להקליד שוב. בדפדפן אחר, או אחרי ${LIMITS.passwordRememberedHours} שעות, מקלידים שוב.`,
  'הסיסמה צריכה להתאים בדיוק: אותיות גדולות וקטנות באנגלית ורווחים נחשבים.',
  'החלפת הסיסמה חלה על כולם מיד, וגם מי שכבר הקליד את הקודמת יתבקש להקליד את החדשה.',
  'חברי סביבת העבודה שמחוברים לחשבון רואים את הטופס בלי סיסמה. כדי לראות אותו כמו ממלא, פותחים את הקישור בחלון גלישה בסתר.',
  `את הסיסמה רואים ומשנים בהגדרות הטופס. חבר צוות בתפקיד ${L('workspaces.invite_user.roles.readonly')} לא רואה אותה.`,
])

export const PASSWORD_CAVEATS = Object.freeze([
  'היא לא מזהה את מי שממלא. כל מי שמחזיק בסיסמה יכול למלא, וגם לשלוח יותר מתגובה אחת.',
  'היא לא מסתירה את שם הטופס: הוא מופיע בלשונית הדפדפן ובתצוגה המקדימה של הקישור, למשל בוואטסאפ. אל תכתבו בשם, בתיאור או בתמונה מה שרק בעלי הסיסמה צריכים לראות.',
  'היא לא קובעת מי מהצוות רואה את התגובות. את זה קובעות ההרשאות בסביבת העבודה.',
  'היא לא נשלחת לממלאים בשבילכם. שלחו אותה בעצמכם, ועדיף בהודעה נפרדת מהקישור, כדי שמי שמקבל את הקישור בהעברה לא יקבל איתו גם את הסיסמה.',
  'אין דרך לבטל גישה לאדם אחד. כשמישהו כבר לא אמור למלא, למשל עובד שעזב, מחליפים את הסיסמה ושולחים את החדשה לכל השאר.',
])

export const PRESET_NOTE = `פריסט ${L('editor.form_settings.privacy.preset_protected_title')}, בלשונית ${L('editor.settings_modal.privacy')}, הוא הגדרה אחרת ולא מוסיף סיסמה. הוא מכבה בטופס שמירת כתובות IP, שמירה אוטומטית, תגובות חלקיות ואנליטיקה, משאיר את תוכן התשובות מחוץ להתראות במייל, ומבקש לקבוע כמה זמן לשמור את התגובות. הוא זמין ממסלול ${presetPlan}, והסיסמה בכל המסלולים. אפשר להפעיל את שניהם יחד.`

export const DEADLINE_POINTS = Object.freeze([
  'הטופס נסגר בדקה שבחרתם. השעה נשמרת לפי אזור הזמן של הדפדפן שבו בחרתם אותה, כך שמי שקובע מישראל קובע לפי שעון ישראל, גם כשהמועד נופל אחרי המעבר בין שעון קיץ לשעון חורף.',
  'Formy בודקת את המועד כשהטופס נפתח ושוב ברגע השליחה. מי שפתח את הטופס לפני הסגירה ושולח אחריה לא יוכל לשלוח, ולכן כדאי לקבוע את שעת הסגירה כמה דקות אחרי המועד שפרסמתם.',
  'הממלאים לא רואים בטופס מתי הוא נסגר, ו-Formy לא שולחת להם תזכורת. כתבו את המועד האחרון בתיאור הטופס, או בהודעה שבה אתם שולחים את הקישור.',
  `ברשימת הטפסים מופיע ליד הטופס ${C('מוגבל בזמן')}, ומעבר עם העכבר מראה את המועד. אחרי המועד מופיע ${C('סגור')}.`,
  'תגובות שהגיעו עד הסגירה נשארות בטבלת התגובות, ואפשר לצפות בהן, לייצא אותן ולערוך אותן.',
  `אין ב-Formy פתיחה מתוזמנת: הטופס פתוח מהרגע שפרסמתם אותו. כדי להתחיל במועד מסוים, משאירים אותו טיוטה ומפרסמים בזמן הזה, או מתזמנים ${L('bulk_send.title')} של הקישור (מ-${bulkPlan}).`,
])

export const LIMIT_POINTS = Object.freeze([
  'נספרות תגובות שהושלמו. מילוי שנשמר באמצע, כתגובה חלקית, לא נספר עד שהוא נשלח.',
  `כל תגובה היא מקום אחד, גם כשיש בה כמה אנשים: הרשמה קבוצתית ברשימת פריטים (מ-${groupsPlan}), או שדה של מספר אורחים, נספרות כתגובה אחת.`,
  'המגבלה סופרת את כל התגובות שבטופס, גם כאלה שהגיעו לפני שקבעתם אותה, וגם תגובות בדיקה. מחקו את תגובות הבדיקה לפני שמפרסמים, או הוסיפו אותן למספר.',
  `מחיקת תגובה מפנה מקום: כשמישהו מבטל, מוחקים את התגובה שלו בטבלת התגובות (${L('forms.submissions.actions.delete')}), והטופס חוזר לקבל תגובות. המחיקה סופית, אז ייצאו את התגובה קודם אם תצטרכו אותה.`,
  'Formy בודקת את המגבלה בשרת ברגע השליחה. אין התחייבות לספירה מדויקת כשכמה אנשים שולחים באותו רגע ממש על המקום האחרון, ולכן כשכל מקום נספר, השאירו מרווח קטן או אשרו את ההרשמות בעצמכם.',
  'מקום שנספר הוא תגובה שנשלחה, לא כרטיס ששולם: גבייה בתוך הטופס כבויה כרגע ב-Formy. כשהמקום מותנה בתשלום, בודקים את התשלום בנפרד.',
  'בבניית טופס חדש עם AI, תיאור שמזכיר מספר מקומות יכול להגדיר את המגבלה בעצמו. בדקו את המספר בהגדרות לפני שמפרסמים.',
])

export const ONCE_INTRO = 'ב-Formy אין הגדרה שמגבילה כל אדם לתגובה אחת. הטופס לא מבקש מהממלאים להתחבר, ולא מזהה אותם לפי עוגייה בדפדפן או לפי כתובת IP, ולכן מי שיש לו את הקישור יכול לשלוח שוב.'

export const REFILL_NOTE = `ההגדרה ${L('editor.form_settings.submission.re_fillable')}, בלשונית ${L('editor.settings_modal.submission')}, רק מוסיפה אחרי השליחה כפתור למילוי נוסף. גם כשההגדרה כבויה, אפשר לפתוח את הקישור שוב ולשלוח.`

/** What comes closest to "one response per person", with its plan. */
export const ONCE_OPTIONS = Object.freeze([
  {
    title: 'עדכון במקום תגובה כפולה',
    text: `בלשונית ${L('editor.settings_modal.submission')}, בחלק ${L('editor.form_settings.submission.destination_section')}, בוחרים ${L('editor.form_settings.submission.action_update')}, וב${L('editor.form_settings.submission.properties_to_check')} שדה כמו אימייל או טלפון. מי ששולח שוב עם אותו ערך מעדכן את התגובה הקודמת שלו, ולא תופס מקום נוסף במגבלה. זה לא אימות: מי שמקליד אימייל של אדם אחר יעדכן את התגובה שלו.`,
    plan: `מ-${updatePlan}`,
  },
  {
    title: 'קישור אישי לכל נמען',
    text: `ב${L('bulk_send.title')}, במצב ${L('bulk_send.mode.fill')}, כל נמען מקבל קישור משלו, ובמסך השליחה מופיע ${L('bulk_send.detail.status.completed')} ליד מי שכבר מילא. הטופס עצמו נשאר פתוח לכל מי שיש לו את הכתובת, והקישור האישי לא חוסם שליחה נוספת.`,
    plan: `מ-${bulkPlan}, לא בתקופת הניסיון`,
  },
  {
    title: 'סיסמה ומגבלה יחד',
    text: 'הסיסמה מצמצמת את מי שיכול למלא, והמגבלה קובעת כמה תגובות ייכנסו בסך הכול. אף אחת מהן לא מבחינה בין אדם לאדם.',
    plan: 'בכל המסלולים',
  },
])

export const AI_INTRO = `${L('editor.ai_chat.button')} שבעורך יכול לפרסם את הטופס או להחזיר אותו לטיוטה, לסגור אותו עכשיו או במועד, גם עם הודעת סגירה חדשה, ולהוסיף או להסיר סיסמה. כותבים לו בעברית, כמו בדוגמה:`

export const AI_POINTS = Object.freeze([
  `העוזר לא משנה את מצב הטופס לבד. מתחת לתשובה מופיע כרטיס ${L('editor.ai_chat.requests.lifecycle_title')} עם מה שישתנה בדיוק, למשל ״${AI_EXAMPLE_CARD_LINE}״. שום דבר לא משתנה עד שלוחצים ${L('editor.ai_chat.requests.confirm_lifecycle')}, ו${L('editor.ai_chat.confirm.decline')} משאיר את הטופס כמו שהיה.`,
  `אחרי האישור השינוי נכנס לעורך וחל מהשמירה של הטופס. פרסום עובר דרך הכפתור ${L('editor.save.publish_form')} של העורך, עם כל הבדיקות שלו.`,
  `את המועד העוזר קובע תמיד לפי שעון ישראל. תאריך בלי שעה נסגר ב-${LIMITS.aiDateOnlyClosesAt} באותו יום, ומועד שכבר עבר העוזר לא קובע.`,
  `את הסיסמה העוזר קובע רק כמו שכתבתם אותה בהודעה, תו אחר תו, עד ${LIMITS.aiPasswordMaxChars} תווים. בלי סיסמה בהודעה הוא שואל איזו סיסמה תרצו, וסיסמה שלא כתבתם לא נקבעת, עם ההסבר ${L('editor.ai_chat.requests.reasons.lifecycle_unvouched_password')} בשיחה השמורה הסיסמה מוסתרת.`,
  `הודעת סגירה שהעוזר כותב היא עד ${number(LIMITS.aiClosedTextMaxChars)} תווים. את ${L('editor.form_settings.security.max_submissions')} העוזר משנה כמו כל עריכה אחרת שלו: השינוי מופיע בעורך, ואפשר לבטל אותו.`,
  `כל הודעה לעוזר נספרת כבקשת AI אחת מהמכסה החודשית של המסלול (${freeAiRequests} ב-Free).`,
])

/** Four uses, each with what to set and where it stops. */
export const USE_CASES = Object.freeze([
  {
    id: 'event',
    title: 'סדנה עם 25 מקומות',
    who: 'מארגני סדנאות, הרצאות, ימי עיון וחוגים',
    setup: `${L('editor.form_settings.security.max_submissions')}: 25. ${L('editor.form_settings.security.closing_date')}: יום לפני הסדנה ב-18:00. ב${L('editor.form_settings.security.max_reached_text')} כותבים שהמקומות נגמרו, ומוסיפים קישור לטופס רשימת המתנה.`,
    limits: 'כל תגובה היא מקום אחד, גם כשנרשמים בה כמה אנשים. ביטול: מוחקים את התגובה והמקום מתפנה. המגבלה לא שומרת מקום ולא קשורה לתשלום.',
  },
  {
    id: 'deadline',
    title: 'הגשת מועמדות עד יום חמישי ב-12:00',
    who: 'קרנות, עמותות, מחלקות גיוס, מכרזים ובתי ספר',
    setup: `${L('editor.form_settings.security.closing_date')}: יום חמישי ב-12:05, כמה דקות אחרי המועד שפורסם. המועד עצמו כתוב בתיאור הטופס, וב${L('editor.form_settings.security.closed_form_text')} כתוב למי פונים אחרי המועד.`,
    limits: 'מי ששולח אחרי 12:05 לא יוכל לשלוח, גם אם פתח את הטופס לפני. תגובה ששלחו אי אפשר לערוך דרך קישור העריכה אחרי הסגירה.',
  },
  {
    id: 'private',
    title: 'טופס פנימי לחברי ועד או לעובדים',
    who: 'ועדי בתים, עמותות, צוותים וכיתות',
    setup: `${L('editor.form_settings.security.form_password')}: מילה שנשלחת בהודעה נפרדת מהקישור. כשצריך לדעת מי ענה, מוסיפים שדה חובה לשם, או שולחים קישור אישי לכל אחד ב${L('bulk_send.title')} (מ-${bulkPlan}).`,
    limits: 'הסיסמה משותפת לכולם ולא מזהה מי מילא. כשמישהו עוזב, מחליפים את הסיסמה ושולחים את החדשה לשאר.',
  },
  {
    id: 'recurring',
    title: 'מפגש שחוזר כל חודש',
    who: 'מארגני מפגשי קהילה, קורסים במחזורים וימי פתוח',
    setup: `${L('dashboard.form_card.menu.duplicate')} יוצר טופס חדש למפגש הבא, עם קישור חדש ובלי התגובות של הקודם. העותק שומר את הסיסמה, את תאריך הסגירה ואת המגבלה של המקור, אז מעדכנים את התאריך לפני ששולחים את הקישור.`,
    limits: 'תאריך סגירה שכבר עבר יסגור גם את העותק מיד. המגבלה בעותק סופרת מאפס, כי התגובות לא מועתקות.',
  },
])

/**
 * Templates whose form comes with its closing messages already written, for
 * the reader to set the date or the limit themselves. The test reads each
 * template's own messages from client/data/templates/content.
 */
export const TEMPLATE_ITEMS = Object.freeze([
  { slug: 'business-event-registration-form-template', label: 'הרשמה לכנס או לאירוע עסקי', use: 'מגבלת מקומות', message: 'limit' },
  { slug: 'employee-performance-appraisal-form-template', label: 'הערכת ביצועים לעובדים', use: 'מועד אחרון לתקופה', message: 'closed' },
  { slug: 'performance-evaluation-form-template', label: 'שאלון הערכה עצמית לעובד', use: 'מועד אחרון לתקופה', message: 'closed' },
  { slug: 'disc-survey-form-template', label: 'שאלון DISC לסדנת צוות', use: 'שאלון שנסגר בסוף הסדנה', message: 'closed' },
  { slug: 'vendor-registration-form-template', label: 'פתיחת ספק חדש', use: 'טופס שנפתח ונסגר לפי הצורך', message: 'closed' },
])

/** The messages those templates come with, as their forms hold them. */
export const TEMPLATE_MESSAGES = Object.freeze({
  'business-event-registration-form-template': 'כל המקומות באירוע נתפסו, וההרשמה נסגרה. אם כבר נרשמתם, ההרשמה שלכם שמורה ואין צורך להירשם שוב.',
  'employee-performance-appraisal-form-template': 'מועד מילוי ההערכות לתקופה הזו הסתיים. הערכות שכבר נשמרו לא נפגעו. לשאלות פנו למי ששלח לכם את הקישור.',
  'performance-evaluation-form-template': 'מועד מילוי ההערכה העצמית לתקופה הזו הסתיים. אם עוד לא מילאתם, פנו למי ששלח לכם את הקישור.',
  'disc-survey-form-template': 'השאלון סגור ואינו מקבל עוד תשובות. אם יש לכם שאלה, פנו למנחה הסדנה.',
  'vendor-registration-form-template': 'הטופס לפתיחת ספק סגור כרגע. ספקים חדשים מוזמנים לפנות לאיש הקשר שלהם בארגון.',
})

export const TEMPLATES_INTRO = `בכל אחת מהתבניות האלה הודעת הסגירה, והודעת ההגעה למגבלה, כבר כתובות לפי מה שהטופס עושה. התאריך והמספר לא קבועים בתבנית: את ${L('editor.form_settings.security.closing_date')} ואת ${L('editor.form_settings.security.max_submissions')} קובעים אחרי שבוחרים בה.`

/**
 * Real screenshots of the product, captured on 2026-10-17 between 00:03 and
 * 00:12 Israel time from a local run of Formy (the seo-geo-integration trunk
 * at be730a3fb, Chromium in Hebrew, 2x), under the coordinator's stack token,
 * with invented demo data: a form made from the business event registration
 * template, renamed, with the password Studio2026, a closing date of
 * 12/12/2026 18:00 and a limit of 25. Metadata is stripped. /img/** is cached
 * as immutable, so new bytes need new file names. The settings tab is the
 * page's hero and its primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-17'
export const DEMO_FORM = Object.freeze({
  template: 'business-event-registration-form-template',
  title: 'הרשמה לסדנת צילום לעסקים',
  closedMessage: 'ההרשמה לאירוע נסגרה. אם כבר נרשמתם, אין צורך להירשם שוב: ההרשמה שלכם שמורה.',
})

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  settings: Object.freeze({
    webp: '/img/product/form-access-controls-settings-he.webp',
    jpg: '/img/product/form-access-controls-settings-he.jpg',
    width: 1200,
    height: 1260,
    alt: `הלשונית ${L('editor.settings_modal.security')} בהגדרות של טופס ב-Formy. בחלק ${L('editor.form_settings.security.access_section')} השדה ${L('editor.form_settings.security.form_password')} מלא בסיסמה Studio2026, וליד הכותרת ${L('editor.form_settings.security.status_protected')}. בחלק ${L('editor.form_settings.security.availability_section')} נקבעו ${L('editor.form_settings.security.closing_date')} 12/12/2026 18:00, ו${L('editor.form_settings.security.max_submissions')} 25, וליד הכותרת התאריך שבו הטופס ייסגר. מתחת לכל אחת מהן ההודעה שלה: ב${L('editor.form_settings.security.closed_form_text')} שההרשמה נסגרה, וב${L('editor.form_settings.security.max_reached_text')} שכל המקומות נתפסו.`,
    caption: `הלשונית שבה קובעים את שלושתן: סיסמה, תאריך ושעת סגירה ומספר תגובות מרבי, ומתחת לתאריך ולמגבלה ההודעה שתוצג אחריהם. ההודעות כאן הן אלה שמגיעות עם תבנית ההרשמה לאירוע עסקי. ${SCREENSHOT_NOTE}`,
  }),
  password: Object.freeze({
    webp: '/img/product/form-access-controls-password-he.webp',
    jpg: '/img/product/form-access-controls-password-he.jpg',
    width: 640,
    height: 525,
    alt: `הטופס כפי שנפתח בטלפון למי שעוד לא הקליד את הסיסמה: השדה ${L('forms.password_label')}, מתחתיו ההסבר ${L('forms.password_protected')} והכפתור ${L('forms.submit')}, בלי אף שאלה של הטופס.`,
    caption: `מה רואה מי שמקבל את הקישור לפני שהקליד את הסיסמה. ${SCREENSHOT_NOTE}`,
  }),
  closed: Object.freeze({
    webp: '/img/product/form-access-controls-closed-he.webp',
    jpg: '/img/product/form-access-controls-closed-he.jpg',
    width: 640,
    height: 427,
    alt: `אותו טופס בטלפון אחרי שנסגר: במקום השאלות מופיעה, ליד סמל של מנעול, ההודעה ״${DEMO_FORM.closedMessage}״`,
    caption: `כך נראה הטופס אחרי שהוא נסגר: ההודעה מ${L('editor.form_settings.security.closed_form_text')}, כאן זו שמגיעה עם תבנית ההרשמה לאירוע. ${SCREENSHOT_NOTE}`,
  }),
})

export const TRIAL_NOTE = `בתקופת הניסיון של ${LIMITS.trialDays} יום, במסלול Basic, ${L('bulk_send.title')} לא כלולה. כל השאר בעמוד כלול בה.`

export const LIMIT_ROWS = Object.freeze([
  { limit: 'סיסמאות לטופס', value: 'אחת, משותפת לכל הממלאים' },
  { limit: 'כמה זמן הדפדפן זוכר סיסמה', value: `${LIMITS.passwordRememberedHours} שעות, באותו דפדפן` },
  { limit: L('editor.form_settings.security.max_submissions'), value: `מספר שלם, ${LIMITS.minimumLimit} ומעלה. שדה ריק: אין מגבלה` },
  { limit: 'מה נספר במגבלה', value: 'תגובות שהושלמו, מאז שהטופס נוצר, כולל תגובות בדיקה' },
  { limit: L('editor.form_settings.security.closing_date'), value: 'תאריך ושעה, לפי אזור הזמן של הדפדפן שבו נקבעו' },
  { limit: 'פתיחה מתוזמנת', value: 'אין' },
  { limit: 'תגובה אחת לאדם', value: `אין. הכי קרוב: עדכון במקום תגובה כפולה, מ-${updatePlan}` },
  { limit: 'סיסמה שעוזר ה-AI קובע', value: `רק כמו שנכתבה בהודעה, עד ${LIMITS.aiPasswordMaxChars} תווים` },
  { limit: 'הודעת סגירה שעוזר ה-AI כותב', value: `עד ${number(LIMITS.aiClosedTextMaxChars)} תווים` },
  { limit: 'מכסת תגובות של המסלול', value: 'אין, באף מסלול. מסמכים חתומים נספרים במכסה' },
])

export const NOT_SUPPORTED = Object.freeze([
  'Formy לא פותחת טופס במועד מתוזמן. הוא פתוח מהרגע שפורסם.',
  'Formy לא מגבילה כל אדם לתגובה אחת, ולא מזהה ממלאים לפי חשבון, עוגייה או כתובת IP.',
  'אין סיסמה נפרדת לכל אדם, אין רשימה של מי מורשה למלא, ואין כניסה עם חשבון Google או Microsoft כדי למלא.',
  'המגבלה לא מנהלת מלאי: היא לא שומרת מקום, לא סופרת אורחים בתוך תגובה, ולא מבטיחה ספירה מדויקת כשכמה אנשים שולחים באותו רגע.',
  'אין רשימת המתנה אוטומטית. כשהטופס מתמלא מוצגת הודעה, ואפשר לשים בה קישור לטופס אחר.',
  'Formy לא מציגה לממלאים ספירה לאחור, כמה מקומות נשארו או מתי הטופס ייסגר.',
  'Formy לא שולחת תזכורת לפני שהטופס נסגר, ולא מודיעה לכם כשהוא נסגר או מתמלא. ברשימת הטפסים מופיע אז ״הושגה המגבלה״ או ״סגור״.',
  'הסיסמה לא מסתירה את שם הטופס, ולא קובעת מי רואה את התגובות אחרי שנשלחו.',
])

/**
 * Other tools, from their own documentation, read on the verification date.
 * Each row says only what the vendor's page states; "לא מתואר" means the
 * pages cited do not describe it, not that the tool lacks it.
 */
export const COMPARISON_READ_AT = FORM_ACCESS_CONTROLS_VERIFIED_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד של הכלי עצמו, כפי שנקרא ב-${FORM_ACCESS_CONTROLS_VERIFIED_LABEL}. ״לא מתואר״ פירושו שהדפים שמצוטטים לא מתארים את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    password: `${L('editor.form_settings.security.form_password')}, בכל המסלולים`,
    closing: `${L('editor.form_settings.security.closing_date')}: תאריך ושעה`,
    opening: 'אין',
    limit: `${L('editor.form_settings.security.max_submissions')}, בכל המסלולים`,
    once: `אין. עדכון במקום תגובה כפולה לפי שדה, מ-${updatePlan}`,
    sources: [],
  },
  {
    tool: 'Google Forms',
    password: 'לא מתוארת בדפי העזרה. אפשר להגביל את הגישה לאנשים, לקבוצות או לדומיין עם חשבון Google',
    closing: '״Set close date or response limit״: תאריך ושעה, והודעה משלכם',
    opening: 'לא מתוארת',
    limit: 'אחרי מספר תגובות. לפי Google, תגובות שנשלחות בדיוק באותו זמן מתקבלות גם מעבר למגבלה',
    once: '״Limit to 1 response״, שמחייב התחברות לחשבון Google',
    sources: [
      { label: 'View & manage form responses', url: 'https://support.google.com/docs/answer/139706?hl=en' },
      { label: 'Publish & share your form', url: 'https://support.google.com/docs/answer/2839588?hl=en' },
    ],
  },
  {
    tool: 'Microsoft Forms',
    password: 'לא מתוארת. אפשר להגביל לאנשים בארגון, או לאנשים מסוימים בו',
    closing: 'Start date ו-End date, והודעה משלכם כשמכבים את Accept responses',
    opening: 'Start date',
    limit: 'לא מתוארת בדפי ההגדרות',
    once: '״One response per person״, רק כשהטופס מוגבל לאנשים בארגון',
    sources: [
      { label: 'Adjust deadlines and settings', url: 'https://support.microsoft.com/en-us/forms/adjust-deadlines-and-settings-for-a-form-or-quiz' },
      { label: 'Choose who can fill out a form', url: 'https://support.microsoft.com/en-us/forms/choose-who-can-fill-out-a-form-or-quiz' },
    ],
  },
  {
    tool: 'Jotform',
    password: 'Password Protection: צריך להקליד סיסמה כדי לראות את הטופס או לשלוח אותו',
    closing: 'Disable on Specific Date: תאריך ושעה, והודעה משלכם. Jotform ממליצה לקבוע את הסגירה חמש שעות לפחות לפני המועד האמיתי',
    opening: 'לא מופיעה באפשרויות Form Status',
    limit: 'Disable at Submission Limit, או תאריך ומגבלה יחד, לפי מה שקורה קודם',
    once: 'Unique Submission: בדיקה לפי עוגייה, או לפי עוגייה וכתובת IP, שחוסמת גם אנשים אחרים באותה רשת',
    sources: [
      { label: 'Password protect a form', url: 'https://www.jotform.com/help/579-how-to-password-protect-a-form/' },
      { label: 'Limit submissions', url: 'https://www.jotform.com/help/137-how-to-limit-submissions-in-a-form/' },
      { label: 'Unique submissions', url: 'https://www.jotform.com/help/64-how-to-set-unique-submissions-on-a-form/' },
    ],
  },
  {
    tool: 'Typeform',
    password: 'אין סיסמה. Typeform מציעה קוד גישה שבונים בלוגיקה, וכותבת שזו לא הגנה מאובטחת',
    closing: 'תאריך סגירה והודעת סגירה משלכם, במסלול Business',
    opening: 'לא מתוארת',
    limit: 'במסלול Business. נספרות תגובות מהרגע ששומרים את ההגדרה, והמגבלה נאכפת ברגע השליחה',
    once: 'לפי עוגייה, או עוגייה וכתובת IP, אחרי תגובה מלאה. לפי דף העזרה, במסלולי Business Pro ו-Growth',
    sources: [
      { label: 'Close your form', url: 'https://help.typeform.com/hc/en-us/articles/360050913591-Close-your-form' },
      { label: 'Protect access to your form', url: 'https://help.typeform.com/hc/en-us/articles/360029294452-Protect-access-to-your-form' },
      { label: 'Prevent duplicate responses', url: 'https://help.typeform.com/hc/en-us/articles/27917825492244-Prevent-duplicate-responses' },
    ],
  },
  {
    tool: 'Tally',
    password: 'Password protect forms, בתוכנית החינמית',
    closing: 'סגירה בתאריך מתוזמן, והודעת סגירה משלכם',
    opening: 'לא מתוארת',
    limit: 'Limit number of submissions. סגירה בתאריך או במגבלה כלולה בתוכנית החינמית',
    once: 'Prevent duplicate submissions לפי שדה שבוחרים, כמו אימייל או Respondent ID',
    sources: [
      { label: 'Form settings', url: 'https://tally.so/help/form-settings' },
      { label: 'Pricing', url: 'https://tally.so/pricing' },
    ],
  },
  {
    tool: 'Fillout',
    password: 'דף כניסה עם סיסמה אחת, ממסלול Starter',
    closing: 'Form expiration date, והודעת סגירה משלכם',
    opening: 'Form open date',
    limit: 'Form submission limit',
    once: 'Limit to 1 submission, עם דף כניסה שמאמת את האימייל בקוד, ממסלול Starter',
    sources: [
      { label: 'Manage form access', url: 'https://www.fillout.com/help/manage-form-access' },
      { label: 'Login page', url: 'https://www.fillout.com/help/login-page' },
    ],
  },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'אפשר לשים סיסמה על טופס?',
    answer: `כן. בהגדרות הטופס, בלשונית ${L('editor.settings_modal.security')}, כותבים סיסמה בשדה ${L('editor.form_settings.security.form_password')}. מי שפותח את הקישור רואה שדה סיסמה, ורק אחרי סיסמה נכונה הוא רואה את השאלות ויכול לשלוח. זה זמין בכל המסלולים, כולל Free.`,
  },
  {
    question: 'מה רואה מי שאין לו את הסיסמה?',
    answer: `שדה ${L('forms.password_label')} עם ההסבר ${L('forms.password_protected')}, וכפתור ${L('forms.submit')}. השאלות לא נשלחות לדפדפן שלו, ותגובה בלי הסיסמה נדחית בשרת. שם הטופס כן מופיע, בלשונית הדפדפן ובתצוגה המקדימה של הקישור.`,
  },
  {
    question: 'סיסמה לטופס מזהה מי מילא אותו?',
    answer: `לא. זו מילה אחת שכל מי שמקבל אותה יכול להקליד, וכמה פעמים שירצה. כשצריך לדעת מי ענה, מבקשים שם בשדה חובה, או שולחים לכל אחד קישור אישי בשליחה מרוכזת (מ-${bulkPlan}, לא בתקופת הניסיון).`,
  },
  {
    question: 'איך סוגרים טופס בתאריך ובשעה מסוימים?',
    answer: `ב${L('editor.settings_modal.security')}, בחלק ${L('editor.form_settings.security.availability_section')}, בוחרים ב${L('editor.form_settings.security.closing_date')} תאריך ושעה, וכותבים ב${L('editor.form_settings.security.closed_form_text')} את ההודעה למי שמגיע אחר כך. השעה היא לפי אזור הזמן של הדפדפן שבו קבעתם אותה, ולמי שקובע מישראל זה שעון ישראל.`,
  },
  {
    question: 'אפשר לקבוע גם מתי הטופס ייפתח?',
    answer: `לא. ב-Formy אין פתיחה מתוזמנת, והטופס פתוח מהרגע שפורסם. משאירים אותו טיוטה ומפרסמים במועד שרוצים, בעצמכם או בבקשה לעוזר ה-AI באותו רגע, או מתזמנים שליחה מרוכזת של הקישור (מ-${bulkPlan}, לא בתקופת הניסיון).`,
  },
  {
    question: 'איך מגבילים את מספר הנרשמים לטופס?',
    answer: `כותבים את מספר המקומות ב${L('editor.form_settings.security.max_submissions')}, בלשונית ${L('editor.settings_modal.security')}, ואת ההודעה למי שמגיע אחרי שהמקומות נגמרו ב${L('editor.form_settings.security.max_reached_text')}. כל תגובה שהושלמה היא מקום אחד, גם כשנרשמו בה כמה אנשים.`,
  },
  {
    question: 'המגבלה סופרת מהרגע שקבעתי אותה?',
    answer: 'לא. היא סופרת את כל התגובות שהושלמו בטופס, גם אלה שהגיעו קודם וגם תגובות בדיקה. מוחקים תגובות בדיקה לפני הפרסום, ומחיקה של תגובה מפנה מקום. מגבלה ששווה למספר התגובות הקיימות או קטנה ממנו סוגרת את הטופס מיד.',
  },
  {
    question: 'מה קורה כשכמה אנשים נרשמים באותו רגע על המקום האחרון?',
    answer: 'Formy בודקת את המגבלה בשרת ברגע השליחה, אבל לא מתחייבת לספירה מדויקת כשכמה תגובות מגיעות באותו רגע ממש. כשכל מקום נספר, השאירו מרווח קטן או אשרו את ההרשמות בעצמכם.',
  },
  {
    question: 'אפשר להגביל כל אדם לתגובה אחת?',
    answer: `לא. Formy לא מזהה ממלאים לפי חשבון, עוגייה או כתובת IP. מ-${updatePlan} אפשר לבחור ${L('editor.form_settings.submission.action_update')} לפי שדה כמו אימייל, כך שמי ששולח שוב עם אותו אימייל מעדכן את התגובה שלו ולא מוסיף חדשה. זה לא אימות זהות.`,
  },
  {
    question: 'מה רואים כשהטופס סגור, ואפשר לשנות את ההודעה?',
    answer: `במקום השאלות מוצגת ההודעה שכתבתם ב${L('editor.form_settings.security.closed_form_text')}, או ב${L('editor.form_settings.security.max_reached_text')} כשהטופס התמלא. בטופס חדש יש נוסח מוכן שאפשר לשנות, ואפשר לשים בהודעה קישור, למשל לרשימת המתנה.`,
  },
  {
    question: 'איך פותחים מחדש טופס שנסגר?',
    answer: `מוחקים את תאריך הסגירה או מזיזים אותו קדימה, מעלים או מוחקים את המגבלה, ומחזירים את ${L('editor.form_settings.information.visibility')} ל${L('editor.form_settings.information.published')}. הקישור לא משתנה, והתגובות הקודמות נשארות.`,
  },
  {
    question: 'מי שנרשם יכול לערוך את התגובה שלו אחרי שהטופס נסגר?',
    answer: `לא. אחרי שהטופס נסגר או התמלא, השרת דוחה גם עריכה דרך קישור העריכה (מ-${editablePlan}). אתם, בעלי הטופס, יכולים לערוך תגובות בטבלת התגובות.`,
  },
  {
    question: 'עוזר ה-AI יכול לסגור את הטופס או לשים עליו סיסמה?',
    answer: `כן, אחרי שאתם מאשרים. הוא מציג כרטיס ${L('editor.ai_chat.requests.lifecycle_title')} עם השינוי המדויק, ושום דבר לא משתנה עד ${L('editor.ai_chat.requests.confirm_lifecycle')}. מועדים לפי שעון ישראל, וסיסמה רק כמו שכתבתם אותה בהודעה.`,
  },
  {
    question: `מה ההבדל בין סיסמה ל${L('editor.form_settings.privacy.preset_protected_title')}?`,
    answer: `הסיסמה קובעת מי יכול לפתוח את הטופס, בכל המסלולים. ${L('editor.form_settings.privacy.preset_protected_title')} הוא פריסט פרטיות, מ-${presetPlan}: הוא מכבה שמירת IP, שמירה אוטומטית, תגובות חלקיות ואנליטיקה, ולא מוסיף סיסמה. אפשר להפעיל את שניהם יחד.`,
  },
  {
    question: 'כמה זה עולה?',
    answer: `סיסמה, תאריך סגירה, מגבלת תגובות וסגירה ידנית כלולים בכל המסלולים, כולל Free, ותגובות בלי חתימה לא מוגבלות בכמות. עדכון במקום תגובה כפולה ו${L('bulk_send.title')} זמינים מ-${bulkPlan}, ו${L('editor.form_settings.privacy.preset_protected_title')} מ-${presetPlan}.`,
  },
  {
    question: 'Google Forms יודע לסגור טופס בתאריך או אחרי מספר תגובות?',
    answer: `כן. לפי דף העזרה של Google, כפי שנקרא ב-${FORM_ACCESS_CONTROLS_VERIFIED_LABEL}, אפשר לקבוע ב-Google Forms תאריך סגירה או מגבלת תגובות בלי תוסף, ו-Google מציינת שתגובות שנשלחות בדיוק באותו זמן מתקבלות גם מעבר למגבלה. סיסמה לטופס לא מתוארת בדפי העזרה שלה.`,
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים ושאלון מוגן' },
  { to: '/features/anti-spam-captcha', label: 'הגנה מספאם ומבוטים בטפסים' },
  { to: '/features/unlimited-responses', label: 'טפסים ללא הגבלת תגובות' },
  { to: '/features/repeatable-items', label: 'רישום קבוצתי: כמה משתתפים בטופס אחד' },
  { to: '/features/prefilled-links', label: 'טופס ממולא מראש וקישור אישי לכל לקוח' },
  { to: '/features/send-for-signature', label: 'שליחה מרוכזת וסבב חתימות' },
  { to: '/solutions/event-registration', label: 'מערכת רישום לאירועים' },
  { to: '/solutions/registration-form-builder', label: 'טופס הרשמה דיגיטלי' },
])
